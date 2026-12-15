import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { useBackgroundWrites } from '../notifications/useBackgroundWrites';
import { useNotifications } from '../notifications/useNotifications';
import AIGridContextProvider from './AIGridContextProvider';
import AIGridRoutes from './AIGridRoutes';

const modelsUrl = '/extensions/ai-grid/models';
const modelsRpc = '/api/fulfillment/osac.public.v1.Models';

const consolePrefix = '/api/plugin/ai-grid-provider-console';
const userPath = `${consolePrefix}/api/v1/user`;

const setup = (
  path: string,
  isProviderAdmin: boolean,
  reply: (path: string) => Response,
  children?: React.ReactNode,
) => {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const requestPath = new URL(url, window.location.origin).pathname;
    if (requestPath === userPath) {
      return Response.json({ data: { username: 'tester', groups: [], isProviderAdmin } });
    }
    requests.push(requestPath);
    return reply(requestPath);
  });
  render(
    <MemoryRouter initialEntries={['/clusters', path]} initialIndex={1}>
      <AIGridContextProvider>
        <CurrentLocation />
        <BackButton />
        {children}
        <Routes>
          <Route path="/extensions/ai-grid/*" element={<AIGridRoutes />} />
          <Route path="/clusters" element={<h1>OSAC clusters</h1>} />
        </Routes>
      </AIGridContextProvider>
    </MemoryRouter>,
  );
  return requests;
};

const CurrentLocation = () => {
  const { pathname, search, hash } = useLocation();
  return (
    <output aria-label="Current path">
      {pathname}
      {search}
      {hash}
    </output>
  );
};

const BackButton = () => {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Browser Back</button>;
};
const unexpectedRequest = (path: string): never => {
  throw new Error(`Unexpected request to ${path}`);
};

beforeEach(() => {
  vi.stubEnv('VITE_AI_GRID_FULFILLMENT_MODELS', '1');
});

afterEach(() => {
  cleanup();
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
  expect(modelLink).toHaveAttribute('href', `${modelsUrl}/view/draft-model`);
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
  vi.stubEnv('VITE_AI_GRID_FULFILLMENT_MODELS', undefined);
  const requests = setup(modelsUrl, true, (path) => {
    if (path === listPath) return Response.json({ items: [{ id: 'fake-model' }] });
    if (path === `${consolePrefix}/ai_grid.v1.Clusters/List`) return Response.json({ items: [] });
    if (path === `${consolePrefix}/api/v1/config`) return Response.json({ data: { fakeBackend: true } });
    return unexpectedRequest(path);
  });

  expect(await screen.findByRole('link', { name: 'fake-model' })).toBeVisible();
  expect(requests).toContain(listPath);
  expect(requests).not.toContain(`${modelsRpc}/List`);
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

it.each(['/extensions/ai-grid/organizations', `${modelsUrl}/deploy`, `${modelsUrl}/edit/draft-model`])(
  'shows not found at %s without redirecting or making a Models request',
  async (path) => {
    const requests = setup(path, true, unexpectedRequest);

    expect(await screen.findByText('Page not found')).toBeVisible();
    expect(screen.getByLabelText('Current path')).toHaveTextContent(path);
    expect(requests).toEqual([]);
    expect(screen.getByRole('link', { name: 'Go to Overview' })).toHaveAttribute(
      'href',
      '/extensions/ai-grid/overview',
    );
  },
);

const modelReply = (id: string) => (path: string) => {
  if (path === `${consolePrefix}/api/v1/config`) return Response.json({ data: { fakeBackend: true } });
  if (path === `${consolePrefix}/ai_grid.v1.Models/Get`) return Response.json({ object: { id } });
  if (path === `${consolePrefix}/ai_grid.v1.Clusters/List`) return Response.json({ items: [] });
  if (path === `${consolePrefix}/ai_grid.v1.Models/ListLocations`) return Response.json({ items: [] });
  return unexpectedRequest(path);
};

it.each(['deploy', 'view', 'edit'])('loads a direct link to view model %s', async (id) => {
  vi.stubEnv('VITE_AI_GRID_FULFILLMENT_MODELS', undefined);
  const path = `${modelsUrl}/view/${id}`;
  setup(path, true, modelReply(id));

  expect(await screen.findByRole('heading', { level: 1, name: id })).toBeVisible();
  expect(screen.getByLabelText('Current path').textContent).toBe(path);
});

it.each(['deploy', 'view', 'edit'])('loads a direct link to edit model %s', async (id) => {
  vi.stubEnv('VITE_AI_GRID_FULFILLMENT_MODELS', undefined);
  const path = `${modelsUrl}/edit/${id}`;
  setup(path, true, modelReply(id));

  expect(await screen.findByRole('heading', { level: 1, name: 'Edit model' })).toBeVisible();
  expect(screen.getByRole('link', { name: id })).toHaveAttribute('href', `${modelsUrl}/view/${id}`);
  expect(screen.getByLabelText('Current path').textContent).toBe(path);
});

it('opens the creation wizard at the canonical deploy path', async () => {
  vi.stubEnv('VITE_AI_GRID_FULFILLMENT_MODELS', undefined);
  setup(`${modelsUrl}/deploy`, true, modelReply('deploy'));

  expect(await screen.findByRole('heading', { level: 1, name: 'Deploy model' })).toBeVisible();
  expect(screen.getByLabelText('Current path').textContent).toBe(`${modelsUrl}/deploy`);
});

it.each([
  ['/extensions/ai-grid', '/extensions/ai-grid/overview'],
  [`${modelsUrl}/granite`, `${modelsUrl}/view/granite`],
  [`${modelsUrl}/granite/edit`, `${modelsUrl}/edit/granite`],
  [`${modelsUrl}/deploy/edit`, `${modelsUrl}/edit/deploy`],
])('replaces the bookmark %s and preserves its URL suffix', async (legacy, canonical) => {
  const suffix = '?filter=one%20two&filter=three#details';
  setup(`${legacy}${suffix}`, true, (path) => {
    if (path === `${modelsRpc}/Get`) return Response.json({ object: { id: 'granite' } });
    return modelReply('granite')(path);
  });

  await waitFor(() => expect(screen.getByLabelText('Current path').textContent).toBe(`${canonical}${suffix}`));
  await userEvent.click(screen.getByRole('button', { name: 'Browser Back' }));
  expect(await screen.findByRole('heading', { name: 'OSAC clusters' })).toBeVisible();
  expect(screen.getByLabelText('Current path').textContent).toBe('/clusters');
});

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

const SaveDeployModel = () => {
  const { submitWrite } = useBackgroundWrites();
  return (
    <button
      onClick={() =>
        void submitWrite({ subject: 'model', op: 'create', id: 'deploy', name: 'deploy' }, async () => undefined)
      }
    >
      Save deploy model
    </button>
  );
};

it('links a write notification for the model named deploy to its details', async () => {
  vi.stubEnv('VITE_AI_GRID_FULFILLMENT_MODELS', undefined);
  setup('/extensions/ai-grid/organizations', true, modelReply('deploy'), <SaveDeployModel />);
  await screen.findByText('Page not found');
  await userEvent.click(screen.getByRole('button', { name: 'Save deploy model' }));

  await userEvent.click(await screen.findByRole('button', { name: 'View model' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'deploy' })).toBeVisible();
  expect(screen.getByLabelText('Current path').textContent).toBe(`${modelsUrl}/view/deploy`);
});
