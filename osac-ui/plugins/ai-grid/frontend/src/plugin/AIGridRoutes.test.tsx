import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { focusManager } from '@tanstack/react-query';

import { useNotifications } from '../notifications/useNotifications';
import { watchesKey } from '../notifications/storageKeys';
import AIGridContextProvider from './AIGridContextProvider';
import AIGridRoutes from './AIGridRoutes';

const modelsUrl = '/extensions/ai-grid/models';
const modelsRpc = '/api/fulfillment/osac.public.v1.Models';

const consolePrefix = '/api/plugin/ai-grid-provider-console';
const userPath = `${consolePrefix}/api/v1/user`;
const configPath = `${consolePrefix}/api/v1/provider-config`;
const clustersList = `${consolePrefix}/ai_grid.v1.Clusters/List`;
let apiRouting: string | undefined;

const setup = (
  path: string,
  isProviderAdmin: boolean,
  reply: (path: string, init?: RequestInit, search?: URLSearchParams) => Response | Promise<Response>,
  children?: React.ReactNode,
  observeConfig = false,
) => {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const { pathname: requestPath, searchParams } = new URL(url, window.location.origin);
    if (requestPath === userPath) {
      return Response.json({ data: { username: 'tester', groups: [], isProviderAdmin } });
    }
    if (requestPath === configPath && !observeConfig) return Response.json({ data: { fakeBackend: true, apiRouting } });
    requests.push(requestPath);
    return reply(requestPath, init, searchParams);
  });
  render(
    <MemoryRouter initialEntries={[path]}>
      <AIGridContextProvider>
        <CurrentLocation />
        {children}
        <Routes>
          <Route path="/extensions/ai-grid/*" element={<AIGridRoutes />} />
        </Routes>
      </AIGridContextProvider>
    </MemoryRouter>,
  );
  return requests;
};

const CurrentLocation = () => <output aria-label="Current path">{useLocation().pathname}</output>;
const unexpectedRequest = (path: string): never => {
  throw new Error(`Unexpected request to ${path}`);
};

beforeEach(() => {
  apiRouting = '{"models":"fulfillment"}';
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  focusManager.setFocused(undefined);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  ['MODEL_PHASE_FAILED', 3, 'Failed'],
  ['MODEL_PHASE_PARTIALLY_AVAILABLE', 4, 'Partially ready'],
])('renders %s on the Fulfillment list and detail pages', async (jsonPhase, wireNumber, label) => {
  const model = {
    id: 'draft-model',
    spec: { model: { uri: 'hf://example/model' }, baseRefs: ['default'] },
    status: { placement: { selectedClusters: ['site-a'] } },
  };
  const requests = setup(modelsUrl, true, (path) => {
    if (path === `${modelsRpc}/List`) {
      return Response.json({ items: [{ ...model, status: { ...model.status, phase: jsonPhase } }] });
    }
    if (path === `${modelsRpc}/Get`) {
      return Response.json({ object: { ...model, status: { ...model.status, phase: wireNumber } } });
    }
    return unexpectedRequest(path);
  });

  const modelLink = await screen.findByRole('link', { name: 'draft-model' });
  expect(screen.getByRole('cell', { name: label })).toBeVisible();
  expect(screen.getByRole('cell', { name: 'site-a' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Deploy model' })).toBeNull();
  await userEvent.click(modelLink);
  expect(await screen.findByText('hf://example/model')).toBeVisible();
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull();
  expect(requests).toEqual([`${modelsRpc}/List`, `${modelsRpc}/Get`]);
});

it('uses the existing AI Grid Models API by default', async () => {
  const listPath = `${consolePrefix}/ai_grid.v1.Models/List`;
  apiRouting = undefined;
  const requests = setup(modelsUrl, true, (path) => {
    if (path === listPath) return Response.json({ items: [{ id: 'fake-model' }] });
    if (path === `${consolePrefix}/ai_grid.v1.Clusters/List`) return Response.json({ items: [] });
    if (path === `${consolePrefix}/api/v1/provider-config`) return Response.json({ data: { fakeBackend: true } });
    return unexpectedRequest(path);
  });

  expect(await screen.findByRole('link', { name: 'fake-model' })).toBeVisible();
  expect(requests).toContain(listPath);
  expect(requests).not.toContain(`${modelsRpc}/List`);
});

it('selects Models at runtime without a build-time setting', async () => {
  apiRouting = undefined;
  const requests = setup(
    modelsUrl,
    true,
    (path) => {
      if (path === configPath) return Response.json({ data: { apiRouting: '{"models":"fulfillment"}' } });
      if (path === `${modelsRpc}/List`) return Response.json({ items: [{ id: 'runtime-model' }] });
      return unexpectedRequest(path);
    },
    undefined,
    true,
  );

  expect(await screen.findByRole('link', { name: 'runtime-model' })).toBeVisible();
  expect(requests).toEqual([`${consolePrefix}/api/v1/provider-config`, `${modelsRpc}/List`]);
});

it.each(['{"models":"other"}', '{"clusters":"fulfillment"}', '{"perses":"fulfillment"}'])(
  'rejects unusable API routing %s before a model request',
  async (routing) => {
    apiRouting = routing;
    const requests = setup(modelsUrl, true, unexpectedRequest);
    expect(await screen.findByRole('heading', { name: 'Unable to load AI grid API configuration' })).toBeVisible();
    expect(requests).toEqual([]);
  },
);

it('reconciles a provider operation and rolls back a paused Models switch before a single versioned write', async () => {
  const user = userEvent.setup();
  const provider = `${consolePrefix}/ai_grid.v1.Models`;
  let routing = { models: 'fulfillment', writesPaused: ['models'] };
  const writes: string[] = [];
  const providerReads: string[] = [];
  let finishReadback: () => void = () => undefined;
  const unsettled = new Promise<void>((resolve) => {
    finishReadback = resolve;
  });
  let exists = true;
  window.sessionStorage.setItem(
    watchesKey('tester'),
    JSON.stringify([
      {
        key: 'legacy-write',
        subject: 'model',
        op: 'create',
        id: 'pending-model',
        name: 'Pending model',
        stage: 'sent',
        since: Date.now(),
      },
    ]),
  );
  const pendingModel = { id: 'pending-model', metadata: { name: 'pending-model', version: 2 } };
  const providerModel = { id: 'widget', metadata: { name: 'widget', version: 17 } };
  const requests = setup(
    modelsUrl,
    true,
    async (path, init, search) => {
      if (path === configPath) return Response.json({ data: { apiRouting: JSON.stringify(routing) } });
      if (path === `${modelsRpc}/List`) return Response.json({ items: [{ id: 'fulfillment-only' }] });
      if (path === `${provider}/Get`) {
        const { id } = JSON.parse(search?.get('message') ?? (await new Response(init?.body).text())) as { id: string };
        providerReads.push(id);
        if (id === pendingModel.id) {
          await unsettled;
          return Response.json({ object: pendingModel });
        }
        if (id === providerModel.id) return Response.json({ object: providerModel });
        return unexpectedRequest(`${path} for ${id}`);
      }
      if (path === `${provider}/List`) return Response.json({ items: exists ? [providerModel] : [] });
      if (path === `${provider}/Delete`) {
        writes.push(await new Response(init?.body).text());
        exists = false;
        return Response.json({});
      }
      if (path === `${consolePrefix}/ai_grid.v1.Clusters/List`) return Response.json({ items: [] });
      if (path === `${consolePrefix}/ai_grid.v1.Subscriptions/List`) return Response.json({ items: [] });
      return unexpectedRequest(path);
    },
    undefined,
    true,
  );

  expect(await screen.findByRole('link', { name: 'fulfillment-only' })).toBeVisible();
  expect(screen.getByText('Writes are paused for models')).toBeVisible();
  await waitFor(() => expect(providerReads).toEqual(['pending-model']));
  expect(requests).not.toContain(`${modelsRpc}/Get`);
  expect(writes).toEqual([]);

  routing = { models: 'provider', writesPaused: [] };
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await user.click(await screen.findByRole('link', { name: 'widget' }));
  expect(screen.queryByRole('link', { name: 'fulfillment-only' })).toBeNull();
  expect(await screen.findByRole('heading', { name: 'widget', level: 1 })).toBeVisible();
  await user.click(await screen.findByRole('button', { name: 'Actions for widget' }));
  await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete model?' });
  await user.type(within(dialog).getByLabelText('Type widget to confirm deletion:'), 'widget');
  const remove = within(dialog).getByRole('button', { name: 'Delete' });
  await waitFor(() => expect(remove).toBeEnabled());
  expect(window.sessionStorage.getItem(watchesKey('tester'))).toContain('"stage":"readback"');
  await user.click(remove);
  try {
    expect(writes).toEqual([]);
    expect(await screen.findByText('An earlier operation must be reconciled before writing to models.')).toBeVisible();
    expect(writes).toEqual([]);
    expect(providerReads).toContain('widget');
  } finally {
    finishReadback();
  }
  expect(await screen.findByText('Model Pending model saved to Git')).toBeVisible();
  await waitFor(() => expect(remove).toBeEnabled());
  await user.click(remove);
  expect(await screen.findByText('Model widget deleted from Git')).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes.map((body) => JSON.parse(body))).toEqual([{ id: 'widget', resourceVersion: 17 }]);
  expect(requests).not.toContain(`${modelsRpc}/Delete`);
});

it('keeps writes blocked after an operator cannot verify a pending outcome at its origin', async () => {
  const provider = `${consolePrefix}/ai_grid.v1.Models`;
  let deny = true;
  window.sessionStorage.setItem(
    watchesKey('tester'),
    JSON.stringify([
      {
        key: 'uncertain-write',
        subject: 'model',
        op: 'create',
        id: 'previous-model',
        name: 'Previous model',
        stage: 'readback',
        since: 0,
      },
    ]),
  );
  const requests = setup(modelsUrl, true, (path) => {
    if (path === clustersList) return Response.json({ items: [] });
    if (path === `${provider}/Get` && deny) {
      return Response.json({ code: 'permission_denied', message: 'Outcome visibility denied' }, { status: 403 });
    }
    if (path === `${provider}/List`) {
      return Response.json({ items: [{ id: 'widget', metadata: { name: 'widget', version: 17 } }] });
    }
    if (path === `${provider}/Get`) {
      return Response.json({ object: { id: 'widget', metadata: { name: 'widget', version: 17 } } });
    }
    if (path === `${consolePrefix}/ai_grid.v1.Subscriptions/List`) return Response.json({ items: [] });
    if (path === clustersList) return Response.json({ items: [] });
    return unexpectedRequest(path);
  });
  await waitFor(() => {
    expect(window.sessionStorage.getItem(watchesKey('tester'))).toContain('"unconfirmed":true');
  });
  deny = false;
  await userEvent.click(await screen.findByRole('link', { name: 'widget' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Actions for widget' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete model?' });
  await userEvent.type(within(dialog).getByLabelText('Type widget to confirm deletion:'), 'widget');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('An earlier operation must be reconciled before writing to models.')).toBeVisible();
  expect(requests).not.toContain(`${provider}/Delete`);
  expect(requests).not.toContain(`${modelsRpc}/Get`);
});

it('shows Fulfillment permission denial without falling back to AI Grid Models', async () => {
  const requests = setup(modelsUrl, true, (path) => {
    if (path === `${modelsRpc}/List`) {
      return Response.json({ code: 'permission_denied', message: 'Cloud Provider Admin required' }, { status: 403 });
    }
    return unexpectedRequest(path);
  });

  expect(await screen.findByRole('heading', { name: 'No access' })).toBeVisible();
  expect(requests).toEqual([`${modelsRpc}/List`]);
});

it('shows Fulfillment detail denial without falling back to AI Grid Models', async () => {
  const requests = setup(modelsUrl, true, (path) => {
    if (path === `${modelsRpc}/List`) return Response.json({ items: [{ id: 'draft-model' }] });
    if (path === `${modelsRpc}/Get`) {
      return Response.json({ code: 'permission_denied', message: 'Cloud Provider Admin required' }, { status: 403 });
    }
    return unexpectedRequest(path);
  });

  await userEvent.click(await screen.findByRole('link', { name: 'draft-model' }));
  expect(await screen.findByRole('heading', { name: 'No access' })).toBeVisible();
  expect(requests).toEqual([`${modelsRpc}/List`, `${modelsRpc}/Get`]);
});

it('denies a tenant user before any Models request', async () => {
  const requests = setup(modelsUrl, false, unexpectedRequest);

  expect(await screen.findByRole('heading', { name: 'No access' })).toBeVisible();
  expect(requests).toEqual([]);
});

it.each(['/extensions/ai-grid/organizations', `${modelsUrl}/deploy`, `${modelsUrl}/draft-model/edit`])(
  'shows not found at %s without redirecting or making a Models request',
  async (path) => {
    const requests = setup(path, true, unexpectedRequest);

    expect(await screen.findByText('Page not found')).toBeVisible();
    expect(screen.getByLabelText('Current path')).toHaveTextContent(path);
    expect(requests).toEqual([]);
  },
);

it('keeps the invalid coordinates help link inside the AI grid plugin', async () => {
  const cluster = {
    id: 'site-a',
    metadata: { name: 'site-a', labels: { 'ai-grid/enabled': 'true', 'ai-grid/role': 'inference' } },
    status: { aiGridMember: true, location: { problem: 'Invalid annotation' } },
  };
  setup('/extensions/ai-grid/clusters', true, (path) => {
    if (path === `${consolePrefix}/ai_grid.v1.Clusters/List`) return Response.json({ items: [cluster] });
    if (path === `${consolePrefix}/ai_grid.v1.Clusters/Get`) return Response.json({ object: cluster });
    return unexpectedRequest(path);
  });

  await userEvent.click(await screen.findByRole('button', { name: 'Actions for site-a' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit AI grid cluster' });
  const help = within(dialog).getByRole('link', { name: 'View cluster details' });
  expect(help).toHaveAttribute('href', '/extensions/ai-grid/clusters/site-a');
  await userEvent.click(help);
  await waitFor(() =>
    expect(screen.getByLabelText('Current path')).toHaveTextContent('/extensions/ai-grid/clusters/site-a'),
  );
});

const RaiseWriteResults = () => {
  const { notify } = useNotifications();
  return (
    <button
      onClick={() => {
        [
          'Model saved to Git',
          'Subscription saved to Git',
          'Cluster added',
          'Unable to confirm model deletion',
        ].forEach((title) => notify({ title, variant: 'warning' }));
      }}
    >
      Raise write results
    </button>
  );
};

it('opens notification history from toast overflow and the persistent badge', async () => {
  setup('/extensions/ai-grid/organizations', true, unexpectedRequest, <RaiseWriteResults />);
  const badge = await screen.findByRole('button', { name: 'AI grid notifications' });
  await userEvent.click(screen.getByRole('button', { name: 'Raise write results' }));
  await userEvent.click(screen.getByRole('button', { name: 'View 1 more notification' }));

  const dialog = screen.getByRole('dialog', { name: 'AI grid notifications' });
  expect(within(dialog).getByText('Model saved to Git')).toBeVisible();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Close notifications' }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  await userEvent.click(badge);
  expect(
    within(screen.getByRole('dialog', { name: 'AI grid notifications' })).getByText('Model saved to Git'),
  ).toBeVisible();
});
