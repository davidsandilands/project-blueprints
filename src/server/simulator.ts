// A stand-in LaunchDarkly account. It keeps projects, roles and teams in memory
// (and optionally in a JSON file) and behaves like the real API where it matters:
// keys must be unique, and approval settings arrive after a project is created.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { MANAGED_TAG } from '../shared/naming';
import type { ApprovalSpec, BackendInfo, LiveProject, LiveRole, LiveTeam, ProjectSpec, RoleSpec, TeamSpec } from '../shared/types';
import { type Backend, BackendError } from './backend';

interface SimulatedTeam extends LiveTeam {
  members: string[];
}

interface SimulatorState {
  projects: Record<string, LiveProject>;
  roles: Record<string, LiveRole>;
  teams: Record<string, SimulatedTeam>;
}

export interface SimulatorOptions {
  /** Where to keep state between restarts. Leave out to keep it in memory only. */
  filePath?: string;
  /** Pause before each write, so progress is visible in a demo. */
  delayMs?: number;
}

function emptyState(): SimulatorState {
  return { projects: {}, roles: {}, teams: {} };
}

export class Simulator implements Backend {
  readonly kind = 'simulator' as const;
  delayMs: number;
  private readonly filePath: string | undefined;
  private state: SimulatorState;

  constructor(options: SimulatorOptions = {}) {
    this.filePath = options.filePath;
    this.delayMs = options.delayMs ?? 0;
    this.state = this.load();
  }

  private load(): SimulatorState {
    if (this.filePath && existsSync(this.filePath)) {
      try {
        return { ...emptyState(), ...(JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<SimulatorState>) };
      } catch {
        // A corrupt file is not worth failing over; start again.
      }
    }
    return emptyState();
  }

  private save(): void {
    if (!this.filePath) return;
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.state, null, 2));
  }

  private async pause(): Promise<void> {
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
  }

  isEmpty(): boolean {
    return Object.keys(this.state.projects).length === 0;
  }

  reset(): void {
    this.state = emptyState();
    this.save();
  }

  async info(): Promise<BackendInfo> {
    return {
      kind: 'simulator',
      label: 'Simulator',
      detail: 'A stand-in account. Nothing here touches LaunchDarkly.',
    };
  }

  async getProject(key: string): Promise<LiveProject | null> {
    const project = this.state.projects[key];
    return project ? structuredClone(project) : null;
  }

  async listManagedProjects(): Promise<LiveProject[]> {
    return Object.values(this.state.projects)
      .filter((project) => project.tags.includes(MANAGED_TAG))
      .map((project) => structuredClone(project));
  }

  async createProject(spec: ProjectSpec): Promise<LiveProject> {
    await this.pause();
    if (this.state.projects[spec.key]) {
      throw new BackendError(`A project with the key "${spec.key}" already exists.`, 409);
    }
    const project: LiveProject = {
      key: spec.key,
      name: spec.name,
      tags: [...spec.tags],
      environments: spec.environments.map((env) => ({
        ...env,
        approvals: { required: false, minApprovals: 1, allowSelfReview: false },
      })),
    };
    this.state.projects[spec.key] = project;
    this.save();
    return structuredClone(project);
  }

  async setApprovals(spec: ApprovalSpec): Promise<void> {
    await this.pause();
    const env = this.state.projects[spec.projectKey]?.environments.find((e) => e.key === spec.environmentKey);
    if (!env) {
      throw new BackendError(`There is no "${spec.environmentKey}" environment in the project "${spec.projectKey}".`, 404);
    }
    env.approvals = { ...spec.rules };
    this.save();
  }

  async getRole(key: string): Promise<LiveRole | null> {
    const role = this.state.roles[key];
    return role ? structuredClone(role) : null;
  }

  async createRole(spec: RoleSpec): Promise<void> {
    await this.pause();
    if (this.state.roles[spec.key]) {
      throw new BackendError(`A role with the key "${spec.key}" already exists.`, 409);
    }
    this.state.roles[spec.key] = { key: spec.key, name: spec.name, policy: structuredClone(spec.policy) };
    this.save();
  }

  async updateRolePolicy(spec: RoleSpec): Promise<void> {
    await this.pause();
    const role = this.state.roles[spec.key];
    if (!role) throw new BackendError(`There is no role with the key "${spec.key}".`, 404);
    role.policy = structuredClone(spec.policy);
    this.save();
  }

  async getTeam(key: string): Promise<LiveTeam | null> {
    const team = this.state.teams[key];
    if (!team) return null;
    const { members, ...rest } = structuredClone(team);
    return { ...rest, memberCount: members.length };
  }

  async createTeam(spec: TeamSpec): Promise<{ unknownEmails: string[] }> {
    await this.pause();
    if (this.state.teams[spec.key]) {
      throw new BackendError(`A team with the key "${spec.key}" already exists.`, 409);
    }
    this.state.teams[spec.key] = {
      key: spec.key,
      name: spec.name,
      roleKeys: [...spec.roleKeys],
      roleAttributes: structuredClone(spec.roleAttributes),
      memberCount: spec.memberEmails.length,
      // The simulator accepts any email address as a member.
      members: [...spec.memberEmails],
    };
    this.save();
    return { unknownEmails: [] };
  }

  /**
   * Stands in for someone changing a project by hand in LaunchDarkly, so the
   * drift check has something to find. Each call makes a different change and
   * returns a sentence describing it, or null when there is nothing left to change.
   */
  makeManualChange(projectKey: string): string | null {
    const project = this.state.projects[projectKey];
    if (!project) return null;

    const critical = project.environments.find((env) => env.critical);
    if (critical) {
      critical.critical = false;
      this.save();
      return `Unmarked ${critical.name} as critical.`;
    }

    if (!project.environments.some((env) => env.key === 'hotfix')) {
      project.environments.push({
        key: 'hotfix',
        name: 'Hotfix',
        color: 'FF35A2',
        critical: false,
        requireComments: false,
        confirmChanges: false,
        approvals: { required: false, minApprovals: 1, allowSelfReview: false },
      });
      this.save();
      return 'Added a Hotfix environment.';
    }

    const approved = project.environments.find((env) => env.approvals?.required);
    if (approved?.approvals) {
      approved.approvals.required = false;
      this.save();
      return `Turned off approvals in ${approved.name}.`;
    }

    const team = Object.values(this.state.teams).find((t) => t.key.startsWith(`${projectKey}-`));
    if (team) {
      delete this.state.teams[team.key];
      this.save();
      return `Deleted the team "${team.name}".`;
    }

    return null;
  }
}
