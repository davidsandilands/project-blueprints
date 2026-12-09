// Shared vocabulary for the whole prototype. Everything here is plain data so the
// same types flow through the planner, both backends, the API and the UI.

import type { CapabilityId } from './capabilities';

// ---------------------------------------------------------------------------
// Blueprint: what a platform admin defines
// ---------------------------------------------------------------------------

/** Flag key casing rules LaunchDarkly can enforce on a project. */
export const FLAG_KEY_CASES = ['camelCase', 'upperCamelCase', 'snakeCase', 'kebabCase', 'constantCase'] as const;
export type FlagKeyCase = (typeof FLAG_KEY_CASES)[number];

export interface FlagKeyConvention {
  case: FlagKeyCase | null;
  prefix: string;
}

export interface ApprovalRules {
  required: boolean;
  /** 1 to 5, the range LaunchDarkly accepts. */
  minApprovals: number;
  /** Whether the person who asked for a change may approve it themselves. */
  allowSelfReview: boolean;
}

export interface BlueprintEnvironment {
  key: string;
  name: string;
  /** Six hex digits without a leading '#', which is how the LaunchDarkly API takes it. */
  color: string;
  critical: boolean;
  requireComments: boolean;
  confirmChanges: boolean;
  approvals: ApprovalRules;
}

export interface BlueprintRole {
  key: string;
  name: string;
  description: string;
  capabilities: CapabilityId[];
}

export interface BlueprintTeam {
  key: string;
  name: string;
  description: string;
  /** Keys of roles defined in the same blueprint. */
  roles: string[];
}

/** The fields an admin edits. */
export interface BlueprintInput {
  key: string;
  name: string;
  description: string;
  projectTags: string[];
  flagKeyConvention: FlagKeyConvention;
  environments: BlueprintEnvironment[];
  roles: BlueprintRole[];
  teams: BlueprintTeam[];
  /** The team a project's creator is added to, so they can use what they made. */
  creatorTeam: string | null;
}

export interface Blueprint extends BlueprintInput {
  /** Goes up by one on every saved change. */
  version: number;
  isDefault: boolean;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Plan: what creating one project from a blueprint will do
// ---------------------------------------------------------------------------

/** The only things a person creating a project gets to decide. */
export interface ProjectRequest {
  blueprintKey: string;
  name: string;
  key: string;
  requesterEmail?: string;
}

export interface PolicyStatement {
  effect: 'allow' | 'deny';
  actions: string[];
  resources: string[];
}

export interface RoleSpec {
  key: string;
  name: string;
  description: string;
  policy: PolicyStatement[];
}

export interface EnvironmentSpec {
  key: string;
  name: string;
  color: string;
  critical: boolean;
  requireComments: boolean;
  confirmChanges: boolean;
}

export interface ProjectSpec {
  key: string;
  name: string;
  tags: string[];
  flagKeyConvention: FlagKeyConvention | null;
  environments: EnvironmentSpec[];
}

export interface ApprovalSpec {
  projectKey: string;
  environmentKey: string;
  environmentName: string;
  rules: ApprovalRules;
}

export interface TeamSpec {
  key: string;
  name: string;
  description: string;
  roleKeys: string[];
  /** Fills in the `${roleAttribute/...}` placeholders in the team's roles. */
  roleAttributes: Record<string, string[]>;
  memberEmails: string[];
}

export type PlanStep =
  | { id: string; kind: 'role'; role: RoleSpec }
  | { id: string; kind: 'project'; project: ProjectSpec }
  | { id: string; kind: 'approvals'; approvals: ApprovalSpec }
  | { id: string; kind: 'team'; team: TeamSpec };

export interface Plan {
  blueprint: { key: string; name: string; version: number };
  project: { key: string; name: string };
  steps: PlanStep[];
}

// ---------------------------------------------------------------------------
// Live state: what a backend reports back
// ---------------------------------------------------------------------------

export interface LiveEnvironment {
  key: string;
  name: string;
  color: string;
  critical: boolean;
  requireComments: boolean;
  confirmChanges: boolean;
  /** Null when the backend does not report approval settings. */
  approvals: ApprovalRules | null;
}

export interface LiveProject {
  key: string;
  name: string;
  tags: string[];
  environments: LiveEnvironment[];
  /** Link to the project in LaunchDarkly, when there is one. */
  url?: string;
}

export interface LiveRole {
  key: string;
  name: string;
  policy: PolicyStatement[];
}

export interface LiveTeam {
  key: string;
  name: string;
  roleKeys: string[];
  roleAttributes: Record<string, string[]>;
  memberCount: number;
}

export interface BackendInfo {
  kind: 'simulator' | 'launchdarkly';
  /** Short name for the badge, e.g. "Simulator". */
  label: string;
  /** One line saying what the app is connected to. */
  detail: string;
}

// ---------------------------------------------------------------------------
// Checking and applying a plan
// ---------------------------------------------------------------------------

/** What applying a step would do right now. */
export type StepAction = 'create' | 'update' | 'none' | 'blocked';

export interface StepCheck {
  stepId: string;
  action: StepAction;
  note: string;
}

export type StepOutcome = 'created' | 'updated' | 'unchanged';

export interface StepResult {
  stepId: string;
  outcome: StepOutcome;
  note: string;
}

/** One line of the stream the server sends while it creates a project. */
export type RunEvent =
  | { type: 'step'; stepId: string; state: 'running' }
  | { type: 'step'; stepId: string; state: 'done'; result: StepResult }
  | { type: 'step'; stepId: string; state: 'failed'; message: string }
  | { type: 'finished'; ok: boolean; projectUrl?: string; message?: string };

// ---------------------------------------------------------------------------
// Compliance: does a project still match its blueprint?
// ---------------------------------------------------------------------------

export interface DriftFinding {
  kind: 'missing' | 'changed' | 'extra';
  resource: 'project' | 'environment' | 'team' | 'role';
  key: string;
  message: string;
}

/**
 * following: matches its blueprint exactly.
 * drifted:   was created from a blueprint and no longer matches it.
 * unlinked:  tagged as blueprint-managed, but the blueprint no longer exists.
 */
export type ProjectStatus = 'following' | 'drifted' | 'unlinked';

export interface ProjectReport {
  project: LiveProject;
  blueprintKey: string | null;
  blueprintName: string | null;
  status: ProjectStatus;
  findings: DriftFinding[];
}
