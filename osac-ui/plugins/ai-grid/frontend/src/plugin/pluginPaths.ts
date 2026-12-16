import { parsePath } from 'react-router-dom';
import { MODEL_NOTIFICATION_SOURCE } from '../notifications/fulfillmentModelWatch';
import type { NotificationLink } from '../notifications/useNotifications';

export const AI_GRID_PATH = '/extensions/ai-grid';

export const pinPluginModelAction = (action: NotificationLink): NotificationLink => {
  const { pathname, search = '', hash = '' } = parsePath(action.to);
  const modelsPath = `${AI_GRID_PATH}/models`;
  if (
    (pathname !== modelsPath && !pathname?.startsWith(`${modelsPath}/`)) ||
    new URLSearchParams(search).has(MODEL_NOTIFICATION_SOURCE)
  ) {
    return action;
  }
  const source = `${search ? '&' : '?'}${MODEL_NOTIFICATION_SOURCE}=provider`;
  return { ...action, to: `${pathname}${search}${source}${hash}` };
};
