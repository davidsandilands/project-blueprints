// The real thing: the LaunchDarkly REST API (https://launchdarkly.com/docs/api).
//
// It only ever creates projects, roles and teams, sets approval settings on the
// environments of projects made from a blueprint, and updates the policy of roles
// it owns. It never deletes anything.

import { MANAGED_TAG } from '../shared/naming';
import type {
  ApprovalSpec,
  BackendInfo,
  LiveEnvironment,
  LiveProject,
  LiveRole,
  LiveTeam,
  PolicyStatement,
  ProjectSpec,
  RoleSpec,
  TeamSpec,
} from '../shared/types';
import { type Backend, BackendError } from './backend';

/** Pinned so response shapes do not change underneath the prototype. */
const API_VERSION = '20240415';
const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_PAGES = 10;

export interface LaunchDarklyOptions {
  token: string;
  /** Defaults to the commercial instance. Change for federal or EU. */
  baseUrl?: string;
  /** Injected in tests. */
  fetch?: typeof fetch;
}

// Only the fields the prototype reads.
interface ApiEnvironment {
  key: string;
  name: string;
  color: string;
  critical?: boolean;
  requireComments?: boolean;
  confirmChanges?: boolean;
  approvalSettings?: { required?: boolean; minNumApprovals?: number; canReviewOwnRequest?: boolean };
}

interface ApiProject {
  key: string;
  name: string;
  tags?: string[];
  // An array from "create project", a paginated collection from "get project".
  environments?: ApiEnvironment[] | { items?: ApiEnvironment[] };
}

interface ApiRole {
  key: string;
  name: string;
  policy?: { effect: 'allow' | 'deny'; actions?: string[]; resources?: string[] }[];
}

interface ApiTeam {
  key: string;
  name: string;
  roles?: { items?: { key?: string }[] };
  roleAttributes?: Record<string, string[]>;
  members?: { totalCount?: number };
}

interface ApiPage<T> {
  items?: T[];
  _links?: { next?: { href?: string } };
}

function toLiveEnvironment(env: ApiEnvironment): LiveEnvironment {
  const settings = env.approvalSettings;
  return {
    key: env.key,
    name: env.name,
    color: env.color,
    critical: env.critical === true,
    requireComments: env.requireComments === true,
    confirmChanges: env.confirmChanges === true,
    // Absent when approvals are not available on the account.
    approvals: settings
      ? {
          required: settings.required === true,
          minApprovals: settings.minNumApprovals ?? 1,
          allowSelfReview: settings.canReviewOwnRequest === true,
        }
      : null,
  };
}

export class LaunchDarklyBackend implements Backend {
  readonly kind = 'launchdarkly' as const;
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly fetch: typeof fetch;

  constructor(options: LaunchDarklyOptions) {
    this.token = options.token;
    this.baseUrl = (options.baseUrl ?? 'https://app.launchdarkly.com').replace(/\/+$/, '');
    // Wrapped so the global fetch is never called with this object as its receiver.
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init));
  }

  /** Returns null for a 404 when `missingIsNull` is set; throws BackendError for any other failure. */
  private async request<T>(method: string, path: string, options: { body?: unknown; missingIsNull?: boolean } = {}): Promise<T | null> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: this.token,
          'LD-API-Version': API_VERSION,
          'User-Agent': 'project-blueprints-prototype',
          ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });

      if (response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
        const seconds = Number(response.headers.get('Retry-After'));
        await new Promise((resolve) => setTimeout(resolve, Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 5) * 1000 : 1000));
        continue;
      }

      if (response.status === 404 && options.missingIsNull) return null;

      const text = await response.text();
      let data: unknown = null;
      try {
        data = text === '' ? null : JSON.parse(text);
      } catch {
        // Leave data null; the status line is all we have.
      }

      if (!response.ok) {
        const reason = (data as { message?: string } | null)?.message ?? response.statusText ?? 'no reason given';
        throw new BackendError(`LaunchDarkly turned down the request (${response.status}): ${reason}`, response.status);
      }
      return data as T | null;
    }
  }

  private toLiveProject(project: ApiProject): LiveProject {
    const environments = Array.isArray(project.environments) ? project.environments : (project.environments?.items ?? []);
    return {
      key: project.key,
      name: project.name,
      tags: project.tags ?? [],
      environments: environments.map(toLiveEnvironment),
      url: `${this.baseUrl}/projects/${encodeURIComponent(project.key)}/flags`,
    };
  }

  async info(): Promise<BackendInfo> {
    const caller = await this.request<{ tokenName?: string; accountId?: string }>('GET', '/api/v2/caller-identity');
    const host = new URL(this.baseUrl).host;
    return {
      kind: 'launchdarkly',
      label: 'LaunchDarkly',
      detail: caller?.tokenName ? `Connected to ${host} with the token "${caller.tokenName}".` : `Connected to ${host}.`,
    };
  }

  async getProject(key: string): Promise<LiveProject | null> {
    // Environments are only returned when asked for, and come back one page at a
    // time. The first page is plenty for a blueprint-sized project.
    const project = await this.request<ApiProject>('GET', `/api/v2/projects/${encodeURIComponent(key)}?expand=environments`, { missingIsNull: true });
    return project ? this.toLiveProject(project) : null;
  }

  async listManagedProjects(): Promise<LiveProject[]> {
    const projects: LiveProject[] = [];
    let path: string | undefined = `/api/v2/projects?filter=${encodeURIComponent(`tags:${MANAGED_TAG}`)}&expand=environments&limit=100`;
    for (let page = 0; path && page < MAX_PAGES; page++) {
      const result: ApiPage<ApiProject> | null = await this.request<ApiPage<ApiProject>>('GET', path);
      for (const project of result?.items ?? []) projects.push(this.toLiveProject(project));
      path = result?._links?.next?.href;
    }
    return projects;
  }

  async createProject(spec: ProjectSpec): Promise<LiveProject> {
    const created = await this.request<ApiProject>('POST', '/api/v2/projects', {
      body: {
        key: spec.key,
        name: spec.name,
        tags: spec.tags,
        // Naming the environments here stops LaunchDarkly adding its default pair.
        environments: spec.environments.map((env) => ({
          key: env.key,
          name: env.name,
          color: env.color,
          critical: env.critical,
          requireComments: env.requireComments,
          confirmChanges: env.confirmChanges,
        })),
        ...(spec.flagKeyConvention
          ? {
              namingConvention: {
                ...(spec.flagKeyConvention.case ? { case: spec.flagKeyConvention.case } : {}),
                ...(spec.flagKeyConvention.prefix ? { prefix: spec.flagKeyConvention.prefix } : {}),
              },
            }
          : {}),
      },
    });
    if (!created) throw new BackendError('LaunchDarkly created the project but sent nothing back.');
    return this.toLiveProject(created);
  }

  async setApprovals(spec: ApprovalSpec): Promise<void> {
    // Approval settings cannot be sent when an environment is created, so they
    // are patched on afterwards.
    await this.request('PATCH', `/api/v2/projects/${encodeURIComponent(spec.projectKey)}/environments/${encodeURIComponent(spec.environmentKey)}`, {
      body: [
        { op: 'replace', path: '/approvalSettings/required', value: spec.rules.required },
        { op: 'replace', path: '/approvalSettings/minNumApprovals', value: spec.rules.minApprovals },
        { op: 'replace', path: '/approvalSettings/canReviewOwnRequest', value: spec.rules.allowSelfReview },
      ],
    });
  }

  async getRole(key: string): Promise<LiveRole | null> {
    const role = await this.request<ApiRole>('GET', `/api/v2/roles/${encodeURIComponent(key)}`, { missingIsNull: true });
    if (!role) return null;
    const policy: PolicyStatement[] = (role.policy ?? []).map((statement) => ({
      effect: statement.effect,
      actions: statement.actions ?? [],
      resources: statement.resources ?? [],
    }));
    return { key: role.key, name: role.name, policy };
  }

  async createRole(spec: RoleSpec): Promise<void> {
    await this.request('POST', '/api/v2/roles', {
      body: {
        key: spec.key,
        name: spec.name,
        description: spec.description,
        policy: spec.policy,
        // The role grants only what its policy says, with no read access on top.
        basePermissions: 'no_access',
      },
    });
  }

  async updateRolePolicy(spec: RoleSpec): Promise<void> {
    await this.request('PATCH', `/api/v2/roles/${encodeURIComponent(spec.key)}`, {
      body: [{ op: 'replace', path: '/policy', value: spec.policy }],
    });
  }

  async getTeam(key: string): Promise<LiveTeam | null> {
    const team = await this.request<ApiTeam>('GET', `/api/v2/teams/${encodeURIComponent(key)}?expand=roles,roleAttributes,members`, { missingIsNull: true });
    if (!team) return null;
    return {
      key: team.key,
      name: team.name,
      roleKeys: (team.roles?.items ?? []).map((role) => role.key).filter((roleKey): roleKey is string => typeof roleKey === 'string'),
      roleAttributes: team.roleAttributes ?? {},
      memberCount: team.members?.totalCount ?? 0,
    };
  }

  async createTeam(spec: TeamSpec): Promise<{ unknownEmails: string[] }> {
    const memberIds: string[] = [];
    const unknownEmails: string[] = [];
    const emails = spec.memberEmails.map((email) => email.toLowerCase());
    if (emails.length > 0) {
      const filter = encodeURIComponent(`email:${emails.join('|')}`);
      const found = await this.request<ApiPage<{ _id: string; email: string }>>('GET', `/api/v2/members?filter=${filter}`);
      for (const email of emails) {
        const member = found?.items?.find((m) => m.email.toLowerCase() === email);
        if (member) memberIds.push(member._id);
        else unknownEmails.push(email);
      }
    }

    await this.request('POST', '/api/v2/teams', {
      body: {
        key: spec.key,
        name: spec.name,
        description: spec.description,
        customRoleKeys: spec.roleKeys,
        roleAttributes: spec.roleAttributes,
        ...(memberIds.length > 0 ? { memberIDs: memberIds } : {}),
      },
    });
    return { unknownEmails };
  }
}
