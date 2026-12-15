import { generatePath, matchPath } from 'react-router-dom';
import type { NotificationLink } from '../notifications/useNotifications';

export const AI_GRID_PATH = '/extensions/ai-grid';

export const pluginSections = {
  overview: 'overview',
  monitoring: 'monitoring',
  clusters: 'clusters',
  models: 'models',
  subscriptions: 'subscriptions',
} as const;

export const pluginSectionPath = (section: keyof typeof pluginSections) => `${AI_GRID_PATH}/${pluginSections[section]}`;

export const pluginModelRoutes = {
  deploy: `${pluginSections.models}/deploy`,
  view: `${pluginSections.models}/view/:id`,
  edit: `${pluginSections.models}/edit/:id`,
} as const;

export const pluginModelPaths = {
  modelDeployPath: `${AI_GRID_PATH}/${pluginModelRoutes.deploy}`,
  modelViewPath: (id: string) =>
    generatePath(`${AI_GRID_PATH}/${pluginModelRoutes.view}`, { id: encodeURIComponent(id) }),
  modelEditPath: (id: string) =>
    generatePath(`${AI_GRID_PATH}/${pluginModelRoutes.edit}`, { id: encodeURIComponent(id) }),
};

// The shared write notifications build standalone links. Only model actions differ under the plugin mount.
export const pluginWriteActionPath = ({ title, to }: NotificationLink) => {
  const { pathname, search, hash } = new URL(to, 'https://local.invalid');
  const edit = matchPath('/models/:id/edit', pathname)?.params.id;
  if (edit !== undefined) return `${pluginModelPaths.modelEditPath(decodeURIComponent(edit))}${search}${hash}`;

  const view = matchPath('/models/:id', pathname)?.params.id;
  // Standalone view links for a model named deploy share the creation path.
  if (view !== undefined && (view !== 'deploy' || title === 'View model')) {
    return `${pluginModelPaths.modelViewPath(decodeURIComponent(view))}${search}${hash}`;
  }

  return `${AI_GRID_PATH}${to}`;
};
