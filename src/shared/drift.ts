// A blueprint is complete: it leaves nothing about a project undecided. That makes
// compliance a comparison, not a judgement call. This module does the comparing.

import { PROJECT_ATTRIBUTE, policiesEqual } from './capabilities';
import type { ApprovalRules, DriftFinding, LiveProject, LiveRole, LiveTeam, Plan } from './types';

export interface LiveSnapshot {
  project: LiveProject;
  /** Keyed by team key. Null means the team does not exist. */
  teams: Record<string, LiveTeam | null>;
  /** Keyed by role key. Null means the role does not exist. */
  roles: Record<string, LiveRole | null>;
}

function approvals(count: number): string {
  return count === 1 ? '1 approval' : `${count} approvals`;
}

/**
 * Compares what the blueprint says a project should be (its plan) with what is
 * really there. An empty result means the project follows its blueprint.
 *
 * The messages say how the two differ, not which one changed: a project drifts
 * when someone changes it by hand, and also when its blueprint is edited.
 */
export function findDrift(plan: Plan, live: LiveSnapshot): DriftFinding[] {
  const findings: DriftFinding[] = [];

  const expectedApprovals = new Map<string, ApprovalRules>();
  for (const step of plan.steps) {
    if (step.kind === 'approvals') expectedApprovals.set(step.approvals.environmentKey, step.approvals.rules);
  }

  for (const step of plan.steps) {
    if (step.kind === 'project') {
      for (const tag of step.project.tags) {
        if (!live.project.tags.includes(tag)) {
          findings.push({ kind: 'changed', resource: 'project', key: live.project.key, message: `The project does not have the "${tag}" tag.` });
        }
      }

      const liveEnvs = new Map(live.project.environments.map((env) => [env.key, env]));
      for (const expected of step.project.environments) {
        const actual = liveEnvs.get(expected.key);
        if (!actual) {
          findings.push({ kind: 'missing', resource: 'environment', key: expected.key, message: `The ${expected.name} environment is missing.` });
          continue;
        }
        const changed = (message: string) =>
          findings.push({ kind: 'changed', resource: 'environment', key: expected.key, message });

        if (expected.critical !== actual.critical) {
          changed(expected.critical ? `${expected.name} is not marked critical.` : `${expected.name} is marked critical, which the blueprint does not ask for.`);
        }
        if (expected.requireComments !== actual.requireComments) {
          changed(expected.requireComments ? `${expected.name} does not require a comment on changes.` : `${expected.name} requires a comment on changes, which the blueprint does not ask for.`);
        }
        if (expected.confirmChanges !== actual.confirmChanges) {
          changed(expected.confirmChanges ? `${expected.name} does not ask for confirmation of changes.` : `${expected.name} asks for confirmation of changes, which the blueprint does not ask for.`);
        }

        // Skip when the backend cannot tell us (approvals unavailable on the account).
        if (actual.approvals) {
          const wanted = expectedApprovals.get(expected.key);
          if (wanted && !actual.approvals.required) {
            changed(`${expected.name} does not require approvals.`);
          } else if (!wanted && actual.approvals.required) {
            changed(`${expected.name} requires approvals, which the blueprint does not ask for.`);
          } else if (wanted && actual.approvals.required) {
            if (wanted.minApprovals !== actual.approvals.minApprovals) {
              changed(`${expected.name} asks for ${approvals(actual.approvals.minApprovals)}; the blueprint asks for ${wanted.minApprovals}.`);
            }
            if (wanted.allowSelfReview !== actual.approvals.allowSelfReview) {
              changed(wanted.allowSelfReview ? `${expected.name} stops people approving their own changes, which the blueprint allows.` : `${expected.name} lets people approve their own changes, which the blueprint does not allow.`);
            }
          }
        }
      }

      const expectedKeys = new Set(step.project.environments.map((env) => env.key));
      for (const actual of live.project.environments) {
        if (!expectedKeys.has(actual.key)) {
          findings.push({ kind: 'extra', resource: 'environment', key: actual.key, message: `The ${actual.name} environment is not part of the blueprint.` });
        }
      }
    }

    if (step.kind === 'role') {
      const actual = live.roles[step.role.key];
      if (!actual) {
        findings.push({ kind: 'missing', resource: 'role', key: step.role.key, message: `The role "${step.role.name}" is missing.` });
      } else if (!policiesEqual(step.role.policy, actual.policy)) {
        findings.push({ kind: 'changed', resource: 'role', key: step.role.key, message: `The role "${step.role.name}" grants different access than the blueprint defines.` });
      }
    }

    if (step.kind === 'team') {
      const actual = live.teams[step.team.key];
      if (!actual) {
        findings.push({ kind: 'missing', resource: 'team', key: step.team.key, message: `The team "${step.team.name}" is missing.` });
        continue;
      }
      const wantedRoles = [...step.team.roleKeys].sort().join(',');
      const actualRoles = [...actual.roleKeys].sort().join(',');
      if (wantedRoles !== actualRoles) {
        findings.push({ kind: 'changed', resource: 'team', key: step.team.key, message: `The team "${actual.name}" has different roles than the blueprint gives it.` });
      }
      const scopedTo = actual.roleAttributes[PROJECT_ATTRIBUTE] ?? [];
      const wantedScope = step.team.roleAttributes[PROJECT_ATTRIBUTE] ?? [];
      if (wantedScope.some((key) => !scopedTo.includes(key))) {
        findings.push({ kind: 'changed', resource: 'team', key: step.team.key, message: `The team "${actual.name}" does not have access to this project.` });
      } else if (scopedTo.length > wantedScope.length) {
        findings.push({ kind: 'changed', resource: 'team', key: step.team.key, message: `The team "${actual.name}" has access beyond this project.` });
      }
    }
  }

  return findings;
}
