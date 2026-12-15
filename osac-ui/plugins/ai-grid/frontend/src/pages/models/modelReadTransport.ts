import type { Transport } from '@connectrpc/connect';
import { createContext, useContext } from 'react';

export const ModelReadTransportContext = createContext<Transport | undefined>(undefined);

export const useModelReadTransport = () => useContext(ModelReadTransportContext);
