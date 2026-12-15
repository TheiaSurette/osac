# AI Grid provider console

AI Grid provides Overview, Monitoring, Grid clusters, Models, and Subscriptions
as an OSAC UI plugin. The OSAC proxy forwards the signed-in user's requests to
the plugin BFF, which verifies the OSAC access token and requires an OSAC admin.
The AI Grid provider backend runs alongside the BFF and listens on pod loopback.

This port starts from [console PR #203](https://github.com/ai-grid-cloud/ai-grid-provider-console/pull/203).
The frontend keeps its own pnpm lockfile and Perses patches. The Go BFF uses its
own module.

## Build

From this directory, build the plugin image and push it to a registry the cluster
can pull from.

```sh
podman build -t quay.io/example/ai-grid-provider-console:dev .
```

## Register

Deploy the [AI Grid chart](charts/ai-grid-provider-console) with the plugin image,
the provider backend prerequisites, and the issuer and client ID used by OSAC UI.
Set `console.plugin.enabled` to `true`, `console.plugin.oidcIssuerUrl` to the OSAC
issuer URL, and `console.plugin.oidcClientId` to the OSAC UI client ID.

Add the remote to the OSAC installer's `ui.plugins` values. Use the actual AI Grid
Route and Service hostnames.

```yaml
ui:
  plugins:
    - id: ai-grid-provider-console
      url: https://ai-grid.example.com/plugins/ai-grid-provider-console/
      backend:
        url: https://ai-grid-provider-console.ai-grid.svc:8443
```

Include the Service certificate issuer in the OSAC proxy's configured Fulfillment
TLS trust bundle. See the [OSAC plugin guide](../../docs/plugins.md#plugin-backend-routes)
for the proxy configuration and [local development](../../docs/plugins.md#run-a-plugin-locally)
for `PLUGINS_CONFIG`. For local registration, use
`plugins/ai-grid/frontend/plugins.ai-grid.dev.yaml` from `osac-ui/` and run
`corepack pnpm dev:plugin` from this plugin's `frontend/` directory.

Perses dashboards require the OSAC host to provide a style nonce and allow fonts
from the remote origin in its content security policy.

## Public Fulfillment Models in development

Set `VITE_AI_GRID_FULFILLMENT_MODELS=1` when running the plugin development server
in OSAC. The read-only Models list and details call the same-origin
`/api/fulfillment` Connect proxy using the signed-in OSAC session.

From `frontend/`, run `pnpm run generate:fulfillment` to regenerate the public
Models, Subscriptions and Tenants bindings at `.fulfillment-api-version`.
`pnpm run check:fulfillment` checks regeneration and compares the pinned
descriptor against `.fulfillment-api-compatibility-version`. The initial
compatibility baseline is the revised draft from
[OSAC #2543](https://github.com/osac-project/osac/pull/2543), where
`MODEL_PHASE_FAILED` is 3 and `MODEL_PHASE_PARTIALLY_AVAILABLE` is 4.
The earlier draft used `MODEL_PHASE_PARTIAL` at 3 and
`MODEL_PHASE_FAILED` at 4. Before activation, update the generator pin to the
merged revision and run the descriptor check and plugin tests against that pin.

## Validate

From this directory:

```sh
(cd frontend && corepack pnpm install --frozen-lockfile)
(cd frontend && corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test)
(cd frontend && corepack pnpm build:plugin)
(cd bff && GOWORK=off go test ./... && GOWORK=off go vet ./...)
helm lint charts/ai-grid-provider-console \
  --set console.plugin.enabled=true \
  --set console.plugin.oidcIssuerUrl=https://keycloak.example.com/realms/osac \
  --set console.plugin.oidcClientId=osac-ui
```
