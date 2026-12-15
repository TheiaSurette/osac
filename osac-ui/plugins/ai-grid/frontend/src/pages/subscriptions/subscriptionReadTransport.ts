import type { Transport } from '@connectrpc/connect';
import { createContext, useContext } from 'react';

export const SubscriptionReadTransportContext = createContext<Transport | undefined>(undefined);
export const useSubscriptionReadTransport = () => useContext(SubscriptionReadTransportContext);
