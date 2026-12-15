import { useMemo, type PropsWithChildren } from 'react';
import { createConsoleTransport } from '../api/connect/transport';
import { ModelReadTransportContext, ModelWriteTransportContext } from '../pages/models/modelReadTransport';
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
  return (
    <FulfillmentTransportContext.Provider value={transport}>
      <ModelReadTransportContext.Provider value={routing.models === 'fulfillment' ? transport : undefined}>
        <ModelWriteTransportContext.Provider value={routing.models === 'fulfillment' ? transport : undefined}>
          {children}
        </ModelWriteTransportContext.Provider>
      </ModelReadTransportContext.Provider>
    </FulfillmentTransportContext.Provider>
  );
};

export default FulfillmentTransportProvider;
