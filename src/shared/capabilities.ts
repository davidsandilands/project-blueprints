// A blueprint role is a set of capabilities. Each capability compiles to LaunchDarkly
// policy statements, so admins pick from plain-language options instead of writing JSON.
//
// Every statement is scoped with a role attribute rather than a literal project key.
// That is what lets one role serve every project made from a blueprint: the role is
// created once, and each project's teams fill in their own project key.
//
// These are starter policies. Review them before pointing the prototype at a real account.

import type { PolicyStatement } from './types';

/** The role attribute every blueprint role is scoped by. A team sets it to its project's key. */
export const PROJECT_ATTRIBUTE = 'projectKey';

const PROJECT = 'proj/${roleAttribute/' + PROJECT_ATTRIBUTE + '}';
const EVERY_ENV = `${PROJECT}:env/*`;
// Property-based selectors mean roles follow the blueprint's "critical" marking
// instead of naming environments one by one.
const CRITICAL_ENVS = `${PROJECT}:env/*;{critical:true}`;
const OTHER_ENVS = `${PROJECT}:env/*;{critical:false}`;

function allow(actions: string[], ...resources: string[]): PolicyStatement {
  return { effect: 'allow', actions, resources };
}

function deny(actions: string[], ...resources: string[]): PolicyStatement {
  return { effect: 'deny', actions, resources };
}

interface Capability {
  id: string;
  group: string;
  label: string;
  statements: PolicyStatement[];
}

export const CAPABILITIES = [
  {
    id: 'flags.manage.other',
    group: 'Flags',
    label: 'Manage flags in non-critical environments',
    statements: [allow(['*'], `${OTHER_ENVS}:flag/*`)],
  },
  {
    id: 'flags.manage.critical',
    group: 'Flags',
    label: 'Manage flags in critical environments',
    statements: [allow(['*'], `${CRITICAL_ENVS}:flag/*`)],
  },
  {
    id: 'flags.request.critical',
    group: 'Flags',
    label: 'Request flag changes in critical environments',
    statements: [allow(['createApprovalRequest'], `${CRITICAL_ENVS}:flag/*`)],
  },
  {
    id: 'approvals.review',
    group: 'Approvals',
    label: 'Review and apply approval requests',
    statements: [allow(['reviewApprovalRequest', 'applyApprovalRequest'], `${EVERY_ENV}:flag/*`)],
  },
  {
    // Has no statements of its own: leaving it out adds a deny. See compilePolicy.
    id: 'approvals.bypass',
    group: 'Approvals',
    label: 'Bypass required approvals',
    statements: [],
  },
  {
    id: 'segments.manage',
    group: 'Segments',
    label: 'Manage segments',
    statements: [allow(['*'], `${EVERY_ENV}:segment/*`)],
  },
  {
    id: 'experiments.manage',
    group: 'Experiments and metrics',
    label: 'Run experiments',
    statements: [allow(['*'], `${EVERY_ENV}:experiment/*`)],
  },
  {
    id: 'metrics.manage',
    group: 'Experiments and metrics',
    label: 'Manage metrics',
    statements: [allow(['*'], `${PROJECT}:metric/*`)],
  },
] as const satisfies readonly Capability[];

export type CapabilityId = (typeof CAPABILITIES)[number]['id'];

const CAPABILITY_IDS = new Set<string>(CAPABILITIES.map((c) => c.id));

export function isCapabilityId(value: unknown): value is CapabilityId {
  return typeof value === 'string' && CAPABILITY_IDS.has(value);
}

export function capabilityLabel(id: CapabilityId): string {
  return CAPABILITIES.find((c) => c.id === id)?.label ?? id;
}

/** Capability groups in display order, for the role editor. */
export function capabilityGroups(): { group: string; capabilities: { id: CapabilityId; label: string }[] }[] {
  const groups: { group: string; capabilities: { id: CapabilityId; label: string }[] }[] = [];
  for (const capability of CAPABILITIES) {
    let entry = groups.find((g) => g.group === capability.group);
    if (!entry) {
      entry = { group: capability.group, capabilities: [] };
      groups.push(entry);
    }
    entry.capabilities.push({ id: capability.id, label: capability.label });
  }
  return groups;
}

/**
 * Turns a role's capabilities into a LaunchDarkly policy.
 *
 * Every role can view its project. No role can bypass required approvals unless
 * the blueprint says so, even when a broader "manage flags" capability would
 * otherwise include it.
 */
export function compilePolicy(capabilities: readonly CapabilityId[]): PolicyStatement[] {
  const chosen = new Set<string>(capabilities);
  const policy: PolicyStatement[] = [allow(['viewProject'], PROJECT)];
  for (const capability of CAPABILITIES) {
    if (!chosen.has(capability.id)) continue;
    for (const statement of capability.statements) {
      policy.push({ effect: statement.effect, actions: [...statement.actions], resources: [...statement.resources] });
    }
  }
  if (!chosen.has('approvals.bypass')) {
    policy.push(deny(['bypassRequiredApproval'], `${EVERY_ENV}:flag/*`));
  }
  return policy;
}

function normalise(policy: readonly PolicyStatement[]): string[] {
  return policy
    .map((s) =>
      JSON.stringify({
        effect: s.effect,
        actions: [...(s.actions ?? [])].sort(),
        resources: [...(s.resources ?? [])].sort(),
      }),
    )
    .sort();
}

/** Statement order does not matter in LaunchDarkly (deny always wins), so compare as sets. */
export function policiesEqual(a: readonly PolicyStatement[], b: readonly PolicyStatement[]): boolean {
  const left = normalise(a);
  const right = normalise(b);
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
