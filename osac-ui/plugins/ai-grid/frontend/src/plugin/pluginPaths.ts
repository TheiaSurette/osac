import { generatePath, matchPath, parsePath } from 'react-router-dom';
import { SUBSCRIPTION_NOTIFICATION_SOURCE } from '../notifications/fulfillmentSubscriptionWatch';
import { MODEL_NOTIFICATION_SOURCE } from '../notifications/fulfillmentModelWatch';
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
  modelViewPath: (id: string) => generatePath(`${AI_GRID_PATH}/${pluginModelRoutes.view}`, { id }),
  modelEditPath: (id: string) => generatePath(`${AI_GRID_PATH}/${pluginModelRoutes.edit}`, { id }),
};

const otherActionRoutes = [
  ...Object.values(pluginSections).map((section) => `/${section}`),
  `/${pluginSections.clusters}/:name`,
  `/${pluginSections.subscriptions}/create`,
  `/${pluginSections.subscriptions}/view/:id`,
  `/${pluginSections.subscriptions}/edit/:id`,
];

export const pluginActionPath = ({ to, modelView }: NotificationLink) => {
  const { pathname = '', search = '', hash = '' } = parsePath(to);
  const mounted = pathname.startsWith(`${AI_GRID_PATH}/`);
  const relative = mounted ? pathname.slice(AI_GRID_PATH.length) : pathname;
  const sourceKey = matchPath('/models/*', relative)
    ? MODEL_NOTIFICATION_SOURCE
    : matchPath('/subscriptions/*', relative)
      ? SUBSCRIPTION_NOTIFICATION_SOURCE
      : undefined;
  const source =
    sourceKey && !new URLSearchParams(search).has(sourceKey) ? `${search ? '&' : '?'}${sourceKey}=provider` : '';
  const suffix = `${search}${source}${hash}`;

  if (matchPath(`/${pluginModelRoutes.deploy}`, relative)) {
    return `${modelView === true ? pluginModelPaths.modelViewPath('deploy') : pluginModelPaths.modelDeployPath}${suffix}`;
  }

  const canonicalModel = [pluginModelRoutes.view, pluginModelRoutes.edit].some((route) =>
    matchPath(`/${route}`, relative),
  );
  // Mounted model links already written in the new format keep their canonical meaning.
  if (!mounted || !canonicalModel) {
    const legacyEdit = /^\/models\/([^/]+)\/edit\/?$/.exec(relative)?.[1];
    if (legacyEdit) return `${AI_GRID_PATH}/${pluginModelRoutes.edit.replace(':id', () => legacyEdit)}${suffix}`;

    const legacyView = /^\/models\/([^/]+)\/?$/.exec(relative)?.[1];
    if (legacyView) return `${AI_GRID_PATH}/${pluginModelRoutes.view.replace(':id', () => legacyView)}${suffix}`;
  }

  if (canonicalModel || otherActionRoutes.some((route) => matchPath(route, relative))) {
    return `${AI_GRID_PATH}${relative}${suffix}`;
  }

  return undefined;
};

export const storedPluginActionPath = (action: NotificationLink) => {
  // Older notifications had only a label and the legacy URL to distinguish model actions.
  const to =
    action.title === 'Edit model' && matchPath(`${AI_GRID_PATH}/models/view/edit`, parsePath(action.to).pathname ?? '')
      ? action.to.slice(AI_GRID_PATH.length)
      : action.to;
  return pluginActionPath({ ...action, to, modelView: action.title === 'View model' ? true : action.modelView });
};
