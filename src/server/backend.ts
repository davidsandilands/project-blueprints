// The seam between the product idea and wherever projects really live.
//
// A backend only knows how to read and write individual resources. Deciding what
// to create, checking for conflicts and spotting drift all happen above this line
// (see engine.ts), so the simulator and the real API behave identically.

import type { ApprovalSpec, BackendInfo, LiveProject, LiveRole, LiveTeam, ProjectSpec, RoleSpec, TeamSpec } from '../shared/types';

export interface Backend {
  readonly kind: BackendInfo['kind'];
  info(): Promise<BackendInfo>;

  getProject(key: string): Promise<LiveProject | null>;
  /** Every project carrying the managed tag. */
  listManagedProjects(): Promise<LiveProject[]>;
  createProject(spec: ProjectSpec): Promise<LiveProject>;
  setApprovals(spec: ApprovalSpec): Promise<void>;

  getRole(key: string): Promise<LiveRole | null>;
  createRole(spec: RoleSpec): Promise<void>;
  updateRolePolicy(spec: RoleSpec): Promise<void>;

  getTeam(key: string): Promise<LiveTeam | null>;
  /** Creates the team even if some members cannot be found, and reports which. */
  createTeam(spec: TeamSpec): Promise<{ unknownEmails: string[] }>;
}

export class BackendError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'BackendError';
    this.status = status;
  }
}
