import { createContext, useContext, useMemo } from 'react';
import type { Transport } from '@connectrpc/connect';
import { createConsoleTransport } from '../api/connect/transport';
import { useConsoleSession } from '../context/useConsoleSession';

/**
 * Tests inject their fake transport through BackendProvider, and it serves the Fulfillment services
 * on the same router (fakeClients); this override carries it to useFulfillmentTransport. BackendProvider
 * leaves it null in the browser, where the real `/api/fulfillment` transport below is used.
 */
export const FulfillmentTransportOverride = createContext<Transport | null>(null);

/** Connect transport to OSAC Fulfillment (`/api/fulfillment`), not the AI Grid BFF. */
export const useFulfillmentTransport = () => {
  const { checkSession } = useConsoleSession();
  const override = useContext(FulfillmentTransportOverride);
  return useMemo(
    () => override ?? createConsoleTransport({ baseUrl: `${window.location.origin}/api/fulfillment`, checkSession }),
    [override, checkSession],
  );
};
