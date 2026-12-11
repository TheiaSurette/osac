import { createRouterTransport, type Interceptor, type ServiceImpl, type Transport } from '@connectrpc/connect';
import {
  create,
  fromJsonString,
  toJsonString,
  type DescMessage,
  type DescService,
  type MessageShape,
} from '@bufbuild/protobuf';
import { AiGrid, Clusters, createConsoleClients, Tenants, Models, Subscriptions, type ConsoleClients } from './clients';
import { Subscriptions as FulfillmentSubscriptions } from '../../gen-fulfillment/osac/public/v1/subscriptions_service_pb';
import { Models as FulfillmentModels } from '../../gen-fulfillment/osac/public/v1/models_service_pb';
import { Tenants as FulfillmentTenants } from '../../gen-fulfillment/osac/public/v1/tenants_service_pb';

/**
 * Rehydrates a message into a sibling schema with the same fields: the ai_grid and fulfillment
 * protos keep the same field names and numbers (different type namespaces), so a JSON round trip
 * converts a fixture of one into the other, nested messages included.
 */
export const reparse = <To extends DescMessage, From extends DescMessage>(
  to: To,
  from: From,
  message: MessageShape<From>,
): MessageShape<To> => fromJsonString<To>(to, toJsonString<From>(from, message), { ignoreUnknownFields: true });

/** An answer of a BFF impl — a plain object or a Message — as the fulfillment message. */
const asFulfillment = async <To extends DescMessage, From extends DescMessage>(
  to: To,
  from: From,
  answer: unknown,
): Promise<MessageShape<To>> => reparse(to, from, create(from, answer as never)) as MessageShape<To>;

/**
 * The methods a test implements, per service. A method left out answers Unimplemented, as an RPC
 * the backend doesn't have yet does: a page shows it as not available.
 */
export type FakeBackend = {
  aiGrid?: Partial<ServiceImpl<typeof AiGrid>>;
  clusters?: Partial<ServiceImpl<typeof Clusters>>;
  tenants?: Partial<ServiceImpl<typeof Tenants>>;
  models?: Partial<ServiceImpl<typeof Models>>;
  subscriptions?: Partial<ServiceImpl<typeof Subscriptions>>;
  /** OSAC Fulfillment Models (`osac.public.v1`); used by the plugin Models cutover. */
  fulfillmentModels?: Partial<ServiceImpl<typeof FulfillmentModels>>;
  /** OSAC Fulfillment Subscriptions (`osac.public.v1`). */
  fulfillmentSubscriptions?: Partial<ServiceImpl<typeof FulfillmentSubscriptions>>;
  /** OSAC Fulfillment Tenants (`osac.public.v1`): the pages' organization reads. */
  fulfillmentTenants?: Partial<ServiceImpl<typeof FulfillmentTenants>>;
};

/**
 * A BFF impl answering on its Fulfillment twin instead: pages read (and write) Subscriptions and
 * read Tenants through OSAC Fulfillment (`osac.public.v1`), whose messages share the ai_grid API's
 * field names, so requests and answers cross between them with reparse. A method the BFF impl
 * leaves out is left out here too (Unimplemented), and a throws-`before` fake still throws through
 * the wrap; the impl sees the ai_grid request, as it does behind the BFF's own service.
 * Only methods the Fulfillment service has are wrapped; extra BFF methods drop off.
 */
const fulfillmentOf = <BffDesc extends DescService, FulfillmentDesc extends DescService>(
  bffService: BffDesc,
  fulfillmentService: FulfillmentDesc,
  impl: Record<string, ((request: unknown, context: unknown) => unknown) | undefined> | undefined,
): Record<string, (request: never, context: never) => Promise<unknown>> => {
  const wrapped: Record<string, (request: never, context: never) => Promise<unknown>> = {};
  for (const method of fulfillmentService.methods) {
    const bff = bffService.methods.find((m) => m.localName === method.localName);
    const fn = impl?.[method.localName];
    if (!bff || !fn) continue;
    wrapped[method.localName] = async (request: never, context: never) => {
      // The impl speaks the ai_grid messages: the request crosses into them (reparse) before it
      // runs, and its answer crosses back to the fulfillment message.
      const bffRequest = reparse(bff.input, method.input, request);
      const answer = await fn(bffRequest as never, context);
      return asFulfillment(method.output, bff.output, answer);
    };
  }
  return wrapped;
};

/**
 * Typed clients over an in-memory backend (createRouterTransport): requests and answers go through
 * the same serialization as over the wire, with no server and no fetch. `interceptors` runs on the
 * client side, so a test can check the console's own (sessionCheck) against a fake's errors.
 */
export const fakeClients = (
  backend: FakeBackend,
  { interceptors = [] }: { interceptors?: Interceptor[] } = {},
): { transport: Transport; clients: ConsoleClients } => {
  const fTenants =
    backend.fulfillmentTenants ??
    (backend.tenants
      ? (fulfillmentOf(Tenants, FulfillmentTenants, backend.tenants as never) as FakeBackend['fulfillmentTenants'])
      : undefined);
  const fSubscriptions =
    backend.fulfillmentSubscriptions ??
    (backend.subscriptions
      ? (fulfillmentOf(
          Subscriptions,
          FulfillmentSubscriptions,
          backend.subscriptions as never,
        ) as FakeBackend['fulfillmentSubscriptions'])
      : undefined);
  const fModels =
    backend.fulfillmentModels ??
    (backend.models
      ? (fulfillmentOf(Models, FulfillmentModels, backend.models as never) as FakeBackend['fulfillmentModels'])
      : undefined);
  const transport = createRouterTransport(
    ({ service }) => {
      service(AiGrid, backend.aiGrid ?? {});
      service(Clusters, backend.clusters ?? {});
      service(Tenants, backend.tenants ?? {});
      service(Models, backend.models ?? {});
      service(Subscriptions, backend.subscriptions ?? {});
      service(FulfillmentModels, fModels ?? {});
      service(FulfillmentSubscriptions, fSubscriptions ?? {});
      service(FulfillmentTenants, fTenants ?? {});
    },
    // JSON, as the console's own transport sends; createRouterTransport defaults to binary.
    { transport: { interceptors, useBinaryFormat: false } },
  );
  return { transport, clients: createConsoleClients(transport) };
};
