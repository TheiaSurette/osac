import type { Transport } from '@connectrpc/connect';
import { createContext, useContext } from 'react';
import { useModelReadTransport } from '../models/modelReadTransport';

export const SubscriptionReadTransportContext = createContext<Transport | undefined>(undefined);
export const useSubscriptionReadTransport = () => useContext(SubscriptionReadTransportContext);

export const useSharedCatalogSource = () => {
  const models = useModelReadTransport();
  const subscriptions = useSubscriptionReadTransport();
  return !!models === !!subscriptions;
};

export const mixedModelDeletionReason = 'Model deletion requires Models and Subscriptions to use the same service.';
