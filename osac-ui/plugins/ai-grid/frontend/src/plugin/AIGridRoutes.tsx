import { lazy, Suspense, useMemo, type PropsWithChildren } from 'react';
import { Alert, PageSection } from '@patternfly/react-core';
import { TransportProvider } from '@connectrpc/connect-query';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ServiceError } from '../api/ConsoleService';
import { createConsoleTransport } from '../api/connect/transport';
import { ByParams } from '../components/ByParams';
import { NoticeToast } from '../components/NoticeToast';
import { PageErrorBoundary } from '../components/PageErrorBoundary';
import { PageLoading } from '../components/PageLoading';
import { ErrorState } from '../components/states/ErrorState';
import { FullPageState } from '../components/states/FullPageState';
import { NotFoundState } from '../components/states/NotFoundState';
import { useConsoleSession } from '../context/useConsoleSession';
import { useBackgroundWrites } from '../notifications/useBackgroundWrites';
import { CatalogPagesContext } from '../pages/catalogPages';
import { ClusterPagesContext } from '../pages/clusters/clusterPages';
import { type ApiRouting, guardApiRouting, parseApiRouting } from './apiRouting';
import FulfillmentTransportProvider from './FulfillmentTransportProvider';
import { pluginModelPaths, pluginModelRoutes, pluginSectionPath, pluginSections } from './pluginPaths';
import { PLUGIN_API_PREFIX, PLUGIN_PERSES_API, pluginConsoleService } from './pluginConsoleService';

const OVERVIEW_PATH = pluginSectionPath('overview');
const clusterPages = { listPath: pluginSectionPath('clusters'), title: 'Grid clusters', showSkeleton: true };

const catalogPages = {
  ...pluginModelPaths,
  modelsPath: pluginSectionPath('models'),
  modelMapPath: OVERVIEW_PATH,
  subscriptionsPath: pluginSectionPath('subscriptions'),
  showSkeleton: true,
};

const ModelsPage = lazy(() => import('../pages/models/ModelsPage').then((m) => ({ default: m.ModelsPage })));
const ModelWizard = lazy(() => import('../pages/models/ModelWizard').then((m) => ({ default: m.ModelWizard })));
const ModelEditPage = lazy(() => import('../pages/models/ModelEditPage').then((m) => ({ default: m.ModelEditPage })));
const ModelDetailsPage = lazy(() =>
  import('../pages/models/ModelDetailsPage').then((m) => ({ default: m.ModelDetailsPage })),
);
const FulfillmentModelsPage = import.meta.env.DEV
  ? lazy(() => import('./fulfillment-models/FulfillmentModelsPage').then((m) => ({ default: m.FulfillmentModelsPage })))
  : ModelsPage;
const FulfillmentModelDetailsPage = import.meta.env.DEV
  ? lazy(() =>
      import('./fulfillment-models/FulfillmentModelDetailsPage').then((m) => ({
        default: m.FulfillmentModelDetailsPage,
      })),
    )
  : ModelDetailsPage;
const SubscriptionsPage = lazy(() =>
  import('../pages/subscriptions/SubscriptionsPage').then((m) => ({ default: m.SubscriptionsPage })),
);
const CreateSubscriptionPage = lazy(() =>
  import('../pages/subscriptions/CreateSubscriptionPage').then((m) => ({ default: m.CreateSubscriptionPage })),
);
const EditSubscriptionPage = lazy(() =>
  import('../pages/subscriptions/EditSubscriptionPage').then((m) => ({ default: m.EditSubscriptionPage })),
);
const ViewSubscriptionPage = lazy(() =>
  import('../pages/subscriptions/ViewSubscriptionPage').then((m) => ({ default: m.ViewSubscriptionPage })),
);
const MonitoringPage = lazy(() =>
  import('../pages/monitoring/MonitoringPage').then((m) => ({ default: m.MonitoringPage })),
);
const OverviewPage = lazy(() => import('./OverviewPage').then((m) => ({ default: m.OverviewPage })));
const ClusterOverviewPage = import.meta.env.DEV
  ? lazy(() => import('./OverviewPage').then((m) => ({ default: m.ClusterOverviewPage })))
  : OverviewPage;
const ClustersPage = lazy(() => import('../pages/clusters/ClustersPage').then((m) => ({ default: m.ClustersPage })));
const ClusterDetailsPage = lazy(() =>
  import('../pages/clusters/ClusterDetailsPage').then((m) => ({ default: m.ClusterDetailsPage })),
);

const PluginNotFound = () => (
  <PageSection isFilled>
    <NotFoundState what="Page" headingLevel="h1" listPath={OVERVIEW_PATH} listLabel="Overview" />
  </PageSection>
);

const PluginRedirect = ({ to }: { to: string }) => {
  const { search, hash, state } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} state={state} replace />;
};

const LegacyModelRedirect = ({ pathFor }: { pathFor: (id: string) => string }) => {
  const { id } = useParams<'id'>();
  return id ? <PluginRedirect to={pathFor(id)} /> : <PluginNotFound />;
};

const ProviderAdminRoutes = () => {
  const { user, userLoaded, userError, checkSession } = useConsoleSession();

  if (!userLoaded) {
    return <PageLoading label="Checking AI grid access" />;
  }
  if (!user) {
    const expired = userError instanceof ServiceError && userError.isUnauthenticated;
    return (
      <PageSection>
        <ErrorState
          title={expired ? 'Session expired' : 'Unable to check AI grid access'}
          headingLevel="h1"
          retryLabel={expired ? 'Reload' : 'Retry'}
          onRetry={expired ? () => window.location.reload() : () => checkSession?.()}
        >
          {expired ? 'Reload OSAC to sign in again.' : userError?.message}
        </ErrorState>
      </PageSection>
    );
  }
  if (!user.isProviderAdmin) {
    return <FullPageState title="No access">AI grid requires Cloud Provider Admin access.</FullPageState>;
  }
  return <ConfiguredRoutes key={user.username} />;
};

const RouteTransports = ({ children, routing }: PropsWithChildren<{ routing: ApiRouting }>) => {
  const { checkSession } = useConsoleSession();
  const { hasUnconfirmedWrite } = useBackgroundWrites();
  const transport = useMemo(
    () =>
      createConsoleTransport({
        checkSession,
        baseUrl: `${window.location.origin}${PLUGIN_API_PREFIX}`,
        guards: [guardApiRouting(routing, 'provider', hasUnconfirmedWrite)],
      }),
    [checkSession, routing, hasUnconfirmedWrite],
  );
  return (
    <TransportProvider transport={transport}>
      <FulfillmentTransportProvider checkSession={checkSession} routing={routing}>
        {children}
      </FulfillmentTransportProvider>
    </TransportProvider>
  );
};

const ConfiguredRoutes = () => {
  const { config, configError, reloadConfig } = useConsoleSession();
  const { pathname } = useLocation();
  const result = useMemo(() => {
    try {
      return { routing: parseApiRouting(config?.apiRouting) };
    } catch (error) {
      return { error };
    }
  }, [config?.apiRouting]);
  if (!config && !configError) return <PageLoading label="Loading AI grid configuration" />;

  const { routing } = result;
  if (configError || !routing) {
    const error = configError ?? result.error;
    return (
      <PageSection>
        <ErrorState
          title="Unable to load AI grid API configuration"
          headingLevel="h1"
          onRetry={() => void reloadConfig?.()}
        >
          {error instanceof Error ? error.message : 'Check the AI grid API configuration.'}
        </ErrorState>
      </PageSection>
    );
  }
  const fulfillmentModelsEnabled = routing.models === 'fulfillment';

  return (
    <RouteTransports routing={routing} key={JSON.stringify(routing)}>
      {routing.writesPaused.length > 0 && (
        <Alert isInline variant="warning" title={`Writes are paused for ${routing.writesPaused.join(', ')}`} />
      )}
      <ClusterPagesContext.Provider value={clusterPages}>
        <CatalogPagesContext.Provider value={catalogPages}>
          <NoticeToast />
          <PageErrorBoundary resetKey={pathname}>
            <Suspense fallback={<PageLoading label="Loading page" />}>
              <Routes>
                <Route index element={<PluginRedirect to={OVERVIEW_PATH} />} />
                <Route
                  path={pluginSections.overview}
                  element={fulfillmentModelsEnabled ? <ClusterOverviewPage /> : <OverviewPage />}
                />
                <Route
                  path={pluginSections.monitoring}
                  element={<MonitoringPage service={pluginConsoleService} persesApiPrefix={PLUGIN_PERSES_API} />}
                />
                <Route path={pluginSections.clusters} element={<ClustersPage />} />
                <Route
                  path={`${pluginSections.clusters}/:name`}
                  element={
                    <ByParams>
                      <ClusterDetailsPage />
                    </ByParams>
                  }
                />
                {fulfillmentModelsEnabled ? (
                  <>
                    <Route path={pluginSections.models} element={<FulfillmentModelsPage />} />
                    <Route path={pluginModelRoutes.deploy} element={<PluginNotFound />} />
                    <Route path={pluginModelRoutes.edit} element={<PluginNotFound />} />
                    <Route
                      path={pluginModelRoutes.view}
                      element={
                        <ByParams>
                          <FulfillmentModelDetailsPage />
                        </ByParams>
                      }
                    />
                  </>
                ) : (
                  <>
                    <Route path={pluginSections.models} element={<ModelsPage />} />
                    <Route path={pluginModelRoutes.deploy} element={<ModelWizard />} />
                    <Route
                      path={pluginModelRoutes.view}
                      element={
                        <ByParams>
                          <ModelDetailsPage />
                        </ByParams>
                      }
                    />
                    <Route
                      path={pluginModelRoutes.edit}
                      element={
                        <ByParams>
                          <ModelEditPage />
                        </ByParams>
                      }
                    />
                  </>
                )}
                <Route path={pluginSections.subscriptions} element={<SubscriptionsPage />} />
                <Route path={`${pluginSections.subscriptions}/create`} element={<CreateSubscriptionPage />} />
                <Route
                  path={`${pluginSections.subscriptions}/edit/:id`}
                  element={
                    <ByParams>
                      <EditSubscriptionPage />
                    </ByParams>
                  }
                />
                <Route
                  path={`${pluginSections.subscriptions}/view/:id`}
                  element={
                    <ByParams>
                      <ViewSubscriptionPage />
                    </ByParams>
                  }
                />
                <Route
                  path={`${pluginSections.models}/*`}
                  element={
                    <Routes>
                      <Route path=":id" element={<LegacyModelRedirect pathFor={pluginModelPaths.modelViewPath} />} />
                      <Route
                        path=":id/edit"
                        element={<LegacyModelRedirect pathFor={pluginModelPaths.modelEditPath} />}
                      />
                      <Route path="*" element={<PluginNotFound />} />
                    </Routes>
                  }
                />
                <Route path="*" element={<PluginNotFound />} />
              </Routes>
            </Suspense>
          </PageErrorBoundary>
        </CatalogPagesContext.Provider>
      </ClusterPagesContext.Provider>
    </RouteTransports>
  );
};

export default ProviderAdminRoutes;
