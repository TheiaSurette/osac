import { useMemo, type PropsWithChildren } from 'react';
import { createConsoleTransport } from '../api/connect/transport';
import { FulfillmentTransportContext } from './fulfillmentTransport';

interface Props extends PropsWithChildren {
  checkSession: () => void;
}

const FulfillmentTransportProvider = ({ children, checkSession }: Props) => {
  const transport = useMemo(
    () => createConsoleTransport({ baseUrl: `${window.location.origin}/api/fulfillment`, checkSession }),
    [checkSession],
  );
  return <FulfillmentTransportContext.Provider value={transport}>{children}</FulfillmentTransportContext.Provider>;
};

export default FulfillmentTransportProvider;
