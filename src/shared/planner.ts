// The planner is the heart of the prototype: a pure function from
// (blueprint, the few things a person may choose) to an ordered list of steps.
//
// Everything else reads this one plan. The backends apply it, the drift check
// compares live state against it, and the Terraform export prints it.

import { PROJECT_ATTRIBUTE, compilePolicy } from './capabilities';
import { MANAGED_TAG, blueprintTag, projectTeamKey, roleTemplateKey } from './naming';
import type { ApprovalRules, Blueprint, Plan, PlanStep, ProjectRequest } from './types';

export function buildPlan(blueprint: Blueprint, request: ProjectRequest): Plan {
  const projectKey = request.key.trim();
  const projectName = request.name.trim();
  const requester = request.requesterEmail?.trim().toLowerCase() ?? '';
  const steps: PlanStep[] = [];

  // 1. Roles. Shared by every project from this blueprint, so usually already in place.
  for (const role of blueprint.roles) {
    const key = roleTemplateKey(blueprint.key, role.key);
    steps.push({
      id: `role:${key}`,
      kind: 'role',
      role: {
        key,
        name: `${blueprint.name}: ${role.name}`,
        description: `Managed by the "${blueprint.name}" blueprint. ${role.description}`.trim(),
        policy: compilePolicy(role.capabilities),
      },
    });
  }

  // 2. The project and all of its environments, in a single call.
  const hasConvention = blueprint.flagKeyConvention.case !== null || blueprint.flagKeyConvention.prefix !== '';
  steps.push({
    id: `project:${projectKey}`,
    kind: 'project',
    project: {
      key: projectKey,
      name: projectName,
      tags: [...new Set([...blueprint.projectTags, MANAGED_TAG, blueprintTag(blueprint.key)])].sort(),
      flagKeyConvention: hasConvention ? { ...blueprint.flagKeyConvention } : null,
      environments: blueprint.environments.map((env) => ({
        key: env.key,
        name: env.name,
        color: env.color,
        critical: env.critical,
        requireComments: env.requireComments,
        confirmChanges: env.confirmChanges,
      })),
    },
  });

  // 3. Approval settings. The API does not accept these when an environment is created.
  for (const env of blueprint.environments) {
    if (!env.approvals.required) continue;
    steps.push({
      id: `approvals:${projectKey}:${env.key}`,
      kind: 'approvals',
      approvals: {
        projectKey,
        environmentKey: env.key,
        environmentName: env.name,
        rules: { ...env.approvals },
      },
    });
  }

  // 4. Teams. One set per project, binding the shared roles to this project's key.
  for (const team of blueprint.teams) {
    const key = projectTeamKey(projectKey, team.key);
    steps.push({
      id: `team:${key}`,
      kind: 'team',
      team: {
        key,
        name: `${projectName}: ${team.name}`,
        description: `Created from the "${blueprint.name}" blueprint. ${team.description}`.trim(),
        roleKeys: team.roles.map((roleKey) => roleTemplateKey(blueprint.key, roleKey)),
        roleAttributes: { [PROJECT_ATTRIBUTE]: [projectKey] },
        memberEmails: requester && blueprint.creatorTeam === team.key ? [requester] : [],
      },
    });
  }

  return {
    blueprint: { key: blueprint.key, name: blueprint.name, version: blueprint.version },
    project: { key: projectKey, name: projectName },
    steps,
  };
}

export function describeApprovals(rules: ApprovalRules): string {
  if (!rules.required) return 'No approvals required';
  const count = rules.minApprovals === 1 ? '1 approval' : `${rules.minApprovals} approvals`;
  return rules.allowSelfReview
    ? `${count} required before a change is applied`
    : `${count} required, and not from the person who asked`;
}

/** A plain-language title and detail lines for one step, shared by the UI and the server log. */
export function describeStep(step: PlanStep): { title: string; details: string[] } {
  switch (step.kind) {
    case 'role':
      return {
        title: `Role "${step.role.name}"`,
        details: [`Shared by every project from this blueprint and scoped to each one by its project key`],
      };
    case 'project':
      return {
        title: `Project "${step.project.name}" with ${count(step.project.environments.length, 'environment')}`,
        details: step.project.environments.map((env) => {
          const traits = [
            env.critical ? 'critical' : null,
            env.requireComments ? 'comments required' : null,
            env.confirmChanges ? 'confirmation required' : null,
          ].filter(Boolean);
          return traits.length > 0 ? `${env.name}: ${traits.join(', ')}` : env.name;
        }),
      };
    case 'approvals':
      return {
        title: `Approvals in ${step.approvals.environmentName}`,
        details: [describeApprovals(step.approvals.rules)],
      };
    case 'team':
      return {
        title: `Team "${step.team.name}"`,
        details: [
          `${count(step.team.roleKeys.length, 'role')}, limited to this project`,
          ...(step.team.memberEmails.length > 0 ? [`Adds ${step.team.memberEmails.join(', ')}`] : []),
        ],
      };
  }
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}
