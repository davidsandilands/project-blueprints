// The browser's side of the HTTP API in src/server/routes.ts.

import type { BackendInfo, Blueprint, BlueprintInput, Plan, ProjectReport, ProjectRequest, RunEvent, StepCheck } from '../shared/types';

export class ApiError extends Error {
  readonly errors: string[];

  constructor(errors: string[]) {
    super(errors.join(' '));
    this.name = 'ApiError';
    this.errors = errors;
  }
}

/** The messages to show for anything a request can throw. */
export function errorMessages(error: unknown): string[] {
  if (error instanceof ApiError) return error.errors;
  return [error instanceof Error && error.message ? error.message : 'Something went wrong.'];
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(['Could not reach the server. Check that it is still running.']);
  }
  if (response.ok) return response;

  // The server answers every failure with { errors: [...] }.
  let errors: string[] = [];
  try {
    const data = (await response.json()) as { errors?: unknown };
    if (Array.isArray(data.errors)) errors = data.errors.map(String);
  } catch {
    // Not JSON. Fall back to the status.
  }
  throw new ApiError(errors.length > 0 ? errors : [`The server answered with an error (${response.status}).`]);
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await send(method, path, body);
  return (await response.json()) as T;
}

export interface SavedBlueprint {
  blueprint: Blueprint;
  /** How many existing roles were brought in line with the saved blueprint. */
  rolesUpdated: number;
}

export interface PlanCheck {
  plan: Plan;
  checks: StepCheck[];
}

/**
 * Creates a project. The server answers with one JSON object per line as each
 * step runs, so progress can be shown as it happens.
 */
async function createProject(request: ProjectRequest, onEvent: (event: RunEvent) => void): Promise<void> {
  const response = await send('POST', '/projects', request);
  if (!response.body) throw new ApiError(['The server sent nothing back.']);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  const emit = (final: boolean): void => {
    const lines = buffered.split('\n');
    // The last piece is an unfinished line until the stream ends.
    buffered = final ? '' : (lines.pop() ?? '');
    for (const line of lines) {
      if (line.trim() !== '') onEvent(JSON.parse(line) as RunEvent);
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffered += decoder.decode(value, { stream: true });
    emit(false);
  }
  buffered += decoder.decode();
  emit(true);
}

export const api = {
  getBackend: () => json<BackendInfo>('GET', '/backend'),

  listBlueprints: () => json<Blueprint[]>('GET', '/blueprints'),
  createBlueprint: (input: BlueprintInput) => json<SavedBlueprint>('POST', '/blueprints', input),
  updateBlueprint: (key: string, input: BlueprintInput) => json<SavedBlueprint>('PUT', `/blueprints/${encodeURIComponent(key)}`, input),
  setDefaultBlueprint: (key: string) => json<Blueprint[]>('POST', `/blueprints/${encodeURIComponent(key)}/default`),
  deleteBlueprint: async (key: string): Promise<void> => {
    await send('DELETE', `/blueprints/${encodeURIComponent(key)}`);
  },

  listProjects: () => json<ProjectReport[]>('GET', '/projects'),
  checkPlan: (request: ProjectRequest) => json<PlanCheck>('POST', '/plan', request),
  createProject,

  // Simulator only.
  resetSimulator: async (): Promise<void> => {
    await send('POST', '/simulator/reset');
  },
  makeManualChange: (projectKey: string) => json<{ change: string | null }>('POST', '/simulator/manual-change', { projectKey }),
};
