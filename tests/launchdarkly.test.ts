// The real backend cannot be exercised without an account, so these tests run it
// against a small fake of the LaunchDarkly REST API. The fake answers in the shapes
// the API documents: environments come back as an array from "create project" and
// as a page from "get project", team roles as a page of { key }, and so on.

import { describe, expect, it } from 'vitest';

import { BackendError } from '../src/server/backend';
import { applyPlan, checkPlan, reportProject } from '../src/server/engine';
import { LaunchDarklyBackend } from '../src/server/launchdarkly';
import { buildPlan } from '../src/shared/planner';
import { collect, outcomes, starter } from './helpers';

type Json = Record<string, any>;

interface Call {
  method: string;
  path: string;
  body: any;
  headers: Record<string, string>;
}

class FakeLaunchDarkly {
  calls: Call[] = [];
  projects = new Map<string, Json>();
  roles = new Map<string, Json>();
  teams = new Map<string, Json>();
  members: Json[] = [{ _id: 'member-1', email: 'sam@example.com' }];
  /** Responses to hand out before normal handling, for error cases. */
  queued: { status: number; body?: unknown; headers?: Record<string, string> }[] = [];

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    this.calls.push({ method, path: url.pathname + url.search, body, headers: (init?.headers ?? {}) as Record<string, string> });

    const queued = this.queued.shift();
    if (queued) {
      return new Response(queued.body === undefined ? null : JSON.stringify(queued.body), { status: queued.status, headers: queued.headers });
    }
    const [status, payload] = this.handle(method, url, body);
    return new Response(payload === undefined ? null : JSON.stringify(payload), { status });
  };

  private handle(method: string, url: URL, body: any): [number, unknown?] {
    const [, , resource, key, sub, subKey] = url.pathname.split('/').filter(Boolean);
    const missing: [number, unknown] = [404, { code: 'not_found', message: 'Unknown resource' }];

    if (resource === 'caller-identity') return [200, { tokenName: 'sandbox', accountId: 'abc' }];

    if (resource === 'projects') {
      if (method === 'POST') {
        if (this.projects.has(body.key)) return [409, { code: 'conflict', message: 'Project key already exists' }];
        const project = {
          key: body.key,
          name: body.name,
          tags: body.tags ?? [],
          environments: body.environments.map((env: Json) => ({
            ...env,
            approvalSettings: { required: false, minNumApprovals: 1, canReviewOwnRequest: false },
          })),
        };
        this.projects.set(body.key, project);
        return [201, project];
      }
      if (method === 'GET' && !key) {
        const tag = url.searchParams.get('filter')?.replace('tags:', '');
        const items = [...this.projects.values()]
          .filter((project) => !tag || project.tags.includes(tag))
          .map((project) => ({ ...project, environments: { items: project.environments } }));
        return [200, { items }];
      }
      const project = key ? this.projects.get(key) : undefined;
      if (!project) return missing;
      if (method === 'GET') return [200, { ...project, environments: { items: project.environments, totalCount: project.environments.length } }];
      if (method === 'PATCH' && sub === 'environments') {
        const env = project.environments.find((e: Json) => e.key === subKey);
        if (!env) return missing;
        for (const op of body) env.approvalSettings[op.path.replace('/approvalSettings/', '')] = op.value;
        return [200, env];
      }
    }

    if (resource === 'roles') {
      if (method === 'POST') {
        this.roles.set(body.key, body);
        return [201, body];
      }
      const role = key ? this.roles.get(key) : undefined;
      if (!role) return missing;
      if (method === 'GET') return [200, role];
      if (method === 'PATCH') {
        for (const op of body) role[op.path.slice(1)] = op.value;
        return [200, role];
      }
    }

    if (resource === 'teams') {
      if (method === 'POST') {
        this.teams.set(body.key, body);
        return [201, body];
      }
      const team = key ? this.teams.get(key) : undefined;
      if (!team) return missing;
      return [
        200,
        {
          key: team.key,
          name: team.name,
          roles: { items: team.customRoleKeys.map((roleKey: string) => ({ key: roleKey })) },
          roleAttributes: team.roleAttributes,
          members: { totalCount: (team.memberIDs ?? []).length },
        },
      ];
    }

    if (resource === 'members') {
      const emails = (url.searchParams.get('filter') ?? '').replace('email:', '').split('|');
      return [200, { items: this.members.filter((member) => emails.includes(member.email)) }];
    }

    return missing;
  }
}

function setup() {
  const api = new FakeLaunchDarkly();
  const backend = new LaunchDarklyBackend({ token: 'api-test-token', baseUrl: 'https://ld.test/', fetch: api.fetch });
  return { api, backend };
}

const blueprint = starter('customer-facing-service');
const request = { blueprintKey: blueprint.key, name: 'Checkout', key: 'checkout', requesterEmail: 'sam@example.com' };

describe('LaunchDarklyBackend', () => {
  it('sends the token and a pinned API version with every call', async () => {
    const { api, backend } = setup();
    await backend.info();
    expect(api.calls[0]).toMatchObject({ method: 'GET', path: '/api/v2/caller-identity' });
    expect(api.calls[0]!.headers).toMatchObject({ Authorization: 'api-test-token', 'LD-API-Version': '20240415' });
  });

  it('creates a project and all of its environments in one call', async () => {
    const { api, backend } = setup();
    const plan = buildPlan(blueprint, request);
    const spec = plan.steps.flatMap((s) => (s.kind === 'project' ? [s.project] : []))[0]!;
    const project = await backend.createProject(spec);

    const call = api.calls.at(-1)!;
    expect(call).toMatchObject({ method: 'POST', path: '/api/v2/projects' });
    expect(call.body).toMatchObject({
      key: 'checkout',
      name: 'Checkout',
      tags: ['blueprint-customer-facing-service', 'customer-facing', 'project-blueprints'],
      namingConvention: { case: 'kebabCase' },
    });
    expect(call.body.environments[0]).toEqual({
      key: 'production',
      name: 'Production',
      color: '417505',
      critical: true,
      requireComments: true,
      confirmChanges: true,
    });
    expect(project.url).toBe('https://ld.test/projects/checkout/flags');
    expect(project.environments).toHaveLength(3);
  });

  it('patches approval settings on after the environment exists', async () => {
    const { api, backend } = setup();
    await backend.createProject({ key: 'checkout', name: 'Checkout', tags: [], flagKeyConvention: null, environments: [{ key: 'production', name: 'Production', color: '417505', critical: true, requireComments: true, confirmChanges: true }] });
    await backend.setApprovals({ projectKey: 'checkout', environmentKey: 'production', environmentName: 'Production', rules: { required: true, minApprovals: 2, allowSelfReview: false } });

    expect(api.calls.at(-1)).toMatchObject({
      method: 'PATCH',
      path: '/api/v2/projects/checkout/environments/production',
      body: [
        { op: 'replace', path: '/approvalSettings/required', value: true },
        { op: 'replace', path: '/approvalSettings/minNumApprovals', value: 2 },
        { op: 'replace', path: '/approvalSettings/canReviewOwnRequest', value: false },
      ],
    });
    expect((await backend.getProject('checkout'))?.environments[0]?.approvals).toEqual({ required: true, minApprovals: 2, allowSelfReview: false });
  });

  it('creates roles that grant nothing beyond their policy, and updates only the policy', async () => {
    const { api, backend } = setup();
    const role = { key: 'bp-x-dev', name: 'X: Developer', description: 'd', policy: [{ effect: 'allow' as const, actions: ['viewProject'], resources: ['proj/${roleAttribute/projectKey}'] }] };
    await backend.createRole(role);
    expect(api.calls.at(-1)!.body).toEqual({ ...role, basePermissions: 'no_access' });

    await backend.updateRolePolicy({ ...role, policy: [] });
    expect(api.calls.at(-1)).toMatchObject({ method: 'PATCH', path: '/api/v2/roles/bp-x-dev', body: [{ op: 'replace', path: '/policy', value: [] }] });
    expect((await backend.getRole('bp-x-dev'))?.policy).toEqual([]);
  });

  it('adds members it can find by email and reports the ones it cannot', async () => {
    const { api, backend } = setup();
    const result = await backend.createTeam({
      key: 'checkout-lead',
      name: 'Checkout: Leads',
      description: 'd',
      roleKeys: ['bp-x-lead'],
      roleAttributes: { projectKey: ['checkout'] },
      memberEmails: ['Sam@Example.com', 'nobody@example.com'],
    });

    expect(result.unknownEmails).toEqual(['nobody@example.com']);
    // Emails are lower-cased before the lookup, so capitalisation never causes a miss.
    expect(api.calls.at(-2)!.path).toBe(`/api/v2/members?filter=${encodeURIComponent('email:sam@example.com|nobody@example.com')}`);
    expect(api.calls.at(-1)!.body).toEqual({
      key: 'checkout-lead',
      name: 'Checkout: Leads',
      description: 'd',
      customRoleKeys: ['bp-x-lead'],
      roleAttributes: { projectKey: ['checkout'] },
      memberIDs: ['member-1'],
    });
    expect(await backend.getTeam('checkout-lead')).toEqual({
      key: 'checkout-lead',
      name: 'Checkout: Leads',
      roleKeys: ['bp-x-lead'],
      roleAttributes: { projectKey: ['checkout'] },
      memberCount: 1,
    });
  });

  it('answers null for things that do not exist', async () => {
    const { backend } = setup();
    expect(await backend.getProject('nope')).toBeNull();
    expect(await backend.getRole('nope')).toBeNull();
    expect(await backend.getTeam('nope')).toBeNull();
  });

  it('lists only the projects it manages', async () => {
    const { api, backend } = setup();
    api.projects.set('legacy', { key: 'legacy', name: 'Legacy', tags: [], environments: [] });
    api.projects.set('checkout', { key: 'checkout', name: 'Checkout', tags: ['project-blueprints'], environments: [] });

    expect((await backend.listManagedProjects()).map((p) => p.key)).toEqual(['checkout']);
    expect(api.calls.at(-1)!.path).toBe('/api/v2/projects?filter=tags%3Aproject-blueprints&expand=environments&limit=100');
  });

  it('turns a refusal into a message a person can act on', async () => {
    const { api, backend } = setup();
    api.queued.push({ status: 403, body: { code: 'forbidden', message: 'Access to the requested resource was denied' } });
    const error = await backend.getProject('checkout').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackendError);
    expect((error as BackendError).status).toBe(403);
    expect((error as BackendError).message).toBe('LaunchDarkly turned down the request (403): Access to the requested resource was denied');
  });

  it('waits and tries again when rate limited', async () => {
    const { api, backend } = setup();
    api.queued.push({ status: 429, body: { message: 'slow down' }, headers: { 'Retry-After': '0.01' } });
    expect((await backend.info()).label).toBe('LaunchDarkly');
    expect(api.calls).toHaveLength(2);
  });
});

describe('the engine against the LaunchDarkly API', () => {
  it('creates a project that then reads back as following its blueprint', async () => {
    const { api, backend } = setup();
    const plan = buildPlan(blueprint, request);

    const events = await collect(applyPlan(backend, plan));
    expect(outcomes(events)).toEqual(Array(plan.steps.length).fill('created'));
    expect(events.at(-1)).toMatchObject({ type: 'finished', ok: true, projectUrl: 'https://ld.test/projects/checkout/flags' });

    // Writes happen in dependency order: roles, project, approvals, teams.
    const writes = api.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
    expect(writes).toEqual([
      'POST /api/v2/roles',
      'POST /api/v2/roles',
      'POST /api/v2/roles',
      'POST /api/v2/projects',
      'PATCH /api/v2/projects/checkout/environments/production',
      'POST /api/v2/teams',
      'POST /api/v2/teams',
      'POST /api/v2/teams',
    ]);

    const project = await backend.getProject('checkout');
    const report = await reportProject(backend, project!, [blueprint]);
    expect(report).toMatchObject({ status: 'following', findings: [] });
  });

  it('makes no writes when everything is already in place', async () => {
    const { api, backend } = setup();
    const plan = buildPlan(blueprint, request);
    await collect(applyPlan(backend, plan));

    api.calls = [];
    expect((await checkPlan(backend, plan)).every((c) => c.action === 'none')).toBe(true);
    expect(outcomes(await collect(applyPlan(backend, plan)))).toEqual(Array(plan.steps.length).fill('unchanged'));
    expect(api.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('stops without touching a project that someone else owns', async () => {
    const { api, backend } = setup();
    api.projects.set('checkout', { key: 'checkout', name: 'Hand-made', tags: [], environments: [] });

    const events = await collect(applyPlan(backend, buildPlan(blueprint, request)));
    expect(events.at(-1)).toMatchObject({ type: 'finished', ok: false });
    expect(api.calls.some((c) => c.method === 'POST' && c.path === '/api/v2/projects')).toBe(false);
    expect(api.teams.size).toBe(0);
  });
});
