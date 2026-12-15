import { fromJson, toJson } from '@bufbuild/protobuf';
import { Code, ConnectError, type Transport } from '@connectrpc/connect';
import { callUnaryMethod } from '@connectrpc/connect-query';
import {
  create,
  delete$,
  get,
  update,
} from '../../gen-fulfillment/osac/public/v1/subscriptions_service-Subscriptions_connectquery';
import { get as getTenant } from '../../gen-fulfillment/osac/public/v1/tenants_service-Tenants_connectquery';
import { SubscriptionSchema as PublicSubscriptionSchema } from '../../gen-fulfillment/osac/public/v1/subscription_type_pb';
import { SubscriptionSchema, type Subscription } from '../../gen/ai_grid/v1/subscription_type_pb';
import type { BackgroundWritesValue } from '../../notifications/useBackgroundWrites';
import {
  holdsSent,
  sentSubscriptionFields,
  subscriptionFields,
  type WriteFields,
} from '../../notifications/writeFields';

const verifySubscriptionTenant = async (
  transport: Transport,
  tenantOrganizationIds: Readonly<Record<string, string>>,
  id: string,
  signal: AbortSignal,
) => {
  if (!id || !Object.hasOwn(tenantOrganizationIds, id)) {
    throw new ConnectError('Choose a verified OSAC tenant with an organization mapping.', Code.FailedPrecondition);
  }
  const { object } = await callUnaryMethod(transport, getTenant, { id }, { signal });
  if (object?.id !== id) {
    throw new ConnectError(`Unable to verify OSAC tenant ${id}.`, Code.FailedPrecondition);
  }
};

const toPublic = (subscription: Subscription) =>
  fromJson(PublicSubscriptionSchema, toJson(SubscriptionSchema, subscription));

export const loadFulfillmentSubscription = async (transport: Transport, id: string) => {
  const { object } = await callUnaryMethod(transport, get, { id });
  if (!object || object.id !== id) {
    throw new ConnectError(`Unable to verify subscription ${id}.`, Code.DataLoss);
  }
  return fromJson(SubscriptionSchema, toJson(PublicSubscriptionSchema, object), { ignoreUnknownFields: true });
};

const unknownOutcome = (id: string, cause?: unknown) =>
  new ConnectError(`Unable to confirm the write for subscription ${id}.`, Code.Unavailable, undefined, [], cause);

const persist = async (id: string, send: () => Promise<object>) => {
  try {
    await send();
  } catch (cause) {
    // The public API can fail while enriching a response after the write lands.
    if (ConnectError.from(cause).code === Code.Internal) throw unknownOutcome(id, cause);
    throw cause;
  }
};

const verifySaved = async (transport: Transport, id: string, expected: WriteFields, minimumVersion: number) => {
  try {
    const saved = await loadFulfillmentSubscription(transport, id);
    if ((saved.metadata?.version ?? 0) >= minimumVersion && holdsSent(expected, subscriptionFields(saved))) return;
  } catch (cause) {
    throw unknownOutcome(id, cause);
  }
  throw unknownOutcome(id);
};

const versionOf = ({ id, metadata }: Subscription) => {
  if (!metadata?.version || metadata.version < 1) {
    throw new ConnectError(`Subscription ${id} has no current version.`, Code.FailedPrecondition);
  }
  return metadata.version;
};

export const fulfillmentSubscriptionWrites = (
  transport: Transport,
  mappings: Readonly<Record<string, string>>,
  submitWrite: BackgroundWritesValue['submitWrite'],
) => {
  const verifyTenant = (object: Subscription, signal: AbortSignal) =>
    verifySubscriptionTenant(transport, mappings, object.spec?.organization?.id ?? '', signal);

  return {
    create: async (object: Subscription, name: string, signal: AbortSignal, draft?: unknown, organization?: string) => {
      await verifyTenant(object, signal);
      signal.throwIfAborted();
      const expected = sentSubscriptionFields(object);
      return submitWrite(
        {
          subject: 'subscription',
          op: 'create',
          origin: 'fulfillment',
          id: object.id,
          name,
          expected,
          draft,
          organization,
        },
        async () => {
          await persist(object.id, () => callUnaryMethod(transport, create, { object: toPublic(object) }));
          await verifySaved(transport, object.id, expected, 1);
        },
      );
    },
    update: async (object: Subscription, paths: string[], name: string, signal: AbortSignal) => {
      const version = versionOf(object);
      if (!paths.length) throw new ConnectError('No subscription changes to save.', Code.InvalidArgument);
      await verifyTenant(object, signal);
      signal.throwIfAborted();
      const expected = sentSubscriptionFields(object, paths);
      const publicObject = toPublic(object);
      // Write only the changed values, even for subfields of spec. Keep the tenant ID for the
      // authorization check above; it is immutable and does not belong in the mutation payload.
      return submitWrite(
        { subject: 'subscription', op: 'update', origin: 'fulfillment', id: object.id, name, version, expected },
        async () => {
          const spec = publicObject.spec;
          await persist(object.id, () =>
            callUnaryMethod(transport, update, {
              object: {
                id: object.id,
                metadata: {
                  name: object.id,
                  version,
                  ...(paths.includes('metadata.annotations') && { annotations: publicObject.metadata?.annotations }),
                },
                spec: paths.some((path) => path.startsWith('spec.'))
                  ? {
                      ...(paths.includes('spec.owner') && { owner: spec?.owner }),
                      ...(paths.includes('spec.model_refs') && { modelRefs: spec?.modelRefs }),
                      ...(paths.includes('spec.priority') && { priority: spec?.priority }),
                      ...(paths.includes('spec.inference_priority') && { inferencePriority: spec?.inferencePriority }),
                    }
                  : undefined,
              },
              updateMask: { paths },
              lock: true,
            }),
          );
          await verifySaved(transport, object.id, expected, version);
        },
      );
    },
    delete: async (object: Subscription, name: string, signal: AbortSignal) => {
      const version = versionOf(object);
      await verifyTenant(object, signal);
      signal.throwIfAborted();
      return submitWrite(
        { subject: 'subscription', op: 'delete', origin: 'fulfillment', id: object.id, name, version },
        async () => {
          await persist(object.id, () =>
            callUnaryMethod(transport, delete$, { id: object.id, resourceVersion: version }),
          );
          try {
            const saved = await loadFulfillmentSubscription(transport, object.id);
            if (saved.metadata?.deletionTimestamp) return;
          } catch (cause) {
            if (ConnectError.from(cause).code === Code.NotFound) return;
            throw unknownOutcome(object.id, cause);
          }
          throw unknownOutcome(object.id);
        },
      );
    },
    reload: (id: string) => loadFulfillmentSubscription(transport, id),
  };
};
