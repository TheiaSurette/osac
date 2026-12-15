import { useMemo, type PropsWithChildren } from 'react';
import { FulfillmentDirectoryContext } from '../pages/organizations/tenantDirectory';
import { createConsoleTransport } from '../api/connect/transport';
import { type ApiRouting, guardApiRouting } from './apiRouting';
import { FulfillmentTransportContext } from './fulfillmentTransport';

interface Props extends PropsWithChildren {
  checkSession?: () => void;
  routing: ApiRouting;
}

const FulfillmentTransportProvider = ({ children, checkSession, routing }: Props) => {
  const transport = useMemo(
    () =>
      createConsoleTransport({
        baseUrl: `${window.location.origin}/api/fulfillment`,
        checkSession,
        guards: [guardApiRouting(routing, 'fulfillment')],
      }),
    [checkSession, routing],
  );
  const directory = useMemo(
    () =>
      routing.tenants === 'fulfillment'
        ? { transport, tenantOrganizationIds: routing.tenantOrganizationIds }
        : undefined,
    [routing, transport],
  );
  return (
    <FulfillmentTransportContext.Provider value={transport}>
      <FulfillmentDirectoryContext.Provider value={directory}>{children}</FulfillmentDirectoryContext.Provider>
    </FulfillmentTransportContext.Provider>
  );
};

export default FulfillmentTransportProvider;
