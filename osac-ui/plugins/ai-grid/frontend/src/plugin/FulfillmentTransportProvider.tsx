import { useMemo, type PropsWithChildren } from 'react';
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
  return <FulfillmentTransportContext.Provider value={transport}>{children}</FulfillmentTransportContext.Provider>;
};

export default FulfillmentTransportProvider;
