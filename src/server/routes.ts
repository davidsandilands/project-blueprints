// The HTTP API the UI talks to. Thin on purpose: it validates, then hands over to
// the store, the planner and the engine.

import { type ErrorRequestHandler, Router } from 'express';

import { buildPlan } from '../shared/planner';
import type { Blueprint, ProjectRequest } from '../shared/types';
import { normaliseBlueprintInput, validateBlueprint, validateProjectRequest } from '../shared/validate';
import { type Backend, BackendError } from './backend';
import { seedDemoProjects } from './demo';
import { applyPlan, checkPlan, reportProjects, syncExistingRoles } from './engine';
import type { Simulator } from './simulator';
import { type BlueprintStore, StoreError } from './store';

export interface ApiDependencies {
  store: BlueprintStore;
  backend: Backend;
  /** Set when the backend is the simulator, to enable the demo-only endpoints. */
  simulator: Simulator | null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readProjectRequest(body: unknown): ProjectRequest {
  const source = (body ?? {}) as Record<string, unknown>;
  const email = text(source.requesterEmail);
  return {
    blueprintKey: text(source.blueprintKey),
    name: text(source.name),
    key: text(source.key),
    ...(email ? { requesterEmail: email } : {}),
  };
}

export function createApi({ store, backend, simulator }: ApiDependencies): Router {
  const api = Router();

  /** Resolves a request to its blueprint, or answers with the problems and returns null. */
  function resolve(body: unknown, respond: (status: number, errors: string[]) => void): { request: ProjectRequest; blueprint: Blueprint } | null {
    const request = readProjectRequest(body);
    const blueprint = store.get(request.blueprintKey);
    if (!blueprint) {
      respond(400, ['Choose a blueprint.']);
      return null;
    }
    const errors = validateProjectRequest(request);
    if (errors.length > 0) {
      respond(400, errors);
      return null;
    }
    return { request, blueprint };
  }

  api.get('/backend', async (_req, res) => {
    res.json(await backend.info());
  });

  // --- Blueprints (platform admins) ---------------------------------------

  api.get('/blueprints', (_req, res) => {
    res.json(store.list());
  });

  api.post('/blueprints', (req, res) => {
    const input = normaliseBlueprintInput(req.body);
    const errors = validateBlueprint(input);
    if (errors.length > 0) {
      res.status(400).json({ errors });
      return;
    }
    res.status(201).json({ blueprint: store.create(input), rolesUpdated: 0 });
  });

  api.put('/blueprints/:key', async (req, res) => {
    const input = { ...normaliseBlueprintInput(req.body), key: req.params.key };
    const errors = validateBlueprint(input);
    if (errors.length > 0) {
      res.status(400).json({ errors });
      return;
    }
    const blueprint = store.update(req.params.key, input);
    // Roles are shared by every project from the blueprint, so updating the ones
    // that exist makes the change take effect everywhere at once.
    const rolesUpdated = await syncExistingRoles(backend, blueprint);
    res.json({ blueprint, rolesUpdated });
  });

  api.post('/blueprints/:key/default', (req, res) => {
    res.json(store.setDefault(req.params.key));
  });

  api.delete('/blueprints/:key', (req, res) => {
    store.remove(req.params.key);
    res.status(204).end();
  });

  // --- Projects (everyone) ------------------------------------------------

  api.get('/projects', async (_req, res) => {
    res.json(await reportProjects(backend, store.list()));
  });

  /** A dry run: the plan for a request, and what each step would do right now. */
  api.post('/plan', async (req, res) => {
    const resolved = resolve(req.body, (status, errors) => res.status(status).json({ errors }));
    if (!resolved) return;
    const plan = buildPlan(resolved.blueprint, resolved.request);
    res.json({ plan, checks: await checkPlan(backend, plan) });
  });

  /** Creates the project, streaming one JSON object per line as each step runs. */
  api.post('/projects', async (req, res) => {
    const resolved = resolve(req.body, (status, errors) => res.status(status).json({ errors }));
    if (!resolved) return;
    const plan = buildPlan(resolved.blueprint, resolved.request);

    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    // Keep going even if the browser goes away, so a run is never left half done
    // just because a tab closed.
    for await (const event of applyPlan(backend, plan)) {
      res.write(`${JSON.stringify(event)}\n`);
    }
    res.end();
  });

  // --- Simulator only: controls for demos ---------------------------------

  api.post('/simulator/reset', async (_req, res) => {
    if (!simulator) {
      res.status(404).json({ errors: ['Only available with the simulator.'] });
      return;
    }
    simulator.reset();
    await seedDemoProjects(simulator, store);
    res.status(204).end();
  });

  api.post('/simulator/manual-change', (req, res) => {
    if (!simulator) {
      res.status(404).json({ errors: ['Only available with the simulator.'] });
      return;
    }
    const change = simulator.makeManualChange(text((req.body as Record<string, unknown> | undefined)?.projectKey));
    res.json({ change });
  });

  api.use((_req, res) => {
    res.status(404).json({ errors: ['There is nothing at that address.'] });
  });

  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    const status = error instanceof StoreError ? error.status : error instanceof BackendError ? 502 : 500;
    const message = error instanceof Error ? error.message : 'Something went wrong.';
    if (status === 500) console.error(error);
    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(status).json({ errors: [message] });
  };
  api.use(onError);

  return api;
}
