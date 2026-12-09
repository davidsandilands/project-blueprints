// Runs a plan against a backend. All of the judgement lives here, so the
// simulator and the real API cannot disagree about what "create a project" means.
//
// Every step is safe to repeat: it creates what is missing and leaves alone what
// is already right. That is what lets a run that failed halfway be started again.

import { PROJECT_ATTRIBUTE, policiesEqual } from '../shared/capabilities';
import { findDrift } from '../shared/drift';
import { MANAGED_TAG, blueprintKeyFromTags, blueprintTag } from '../shared/naming';
import { buildPlan } from '../shared/planner';
import type {
  ApprovalSpec,
  Blueprint,
  LiveProject,
  LiveRole,
  LiveTeam,
  Plan,
  PlanStep,
  ProjectReport,
  RunEvent,
  StepCheck,
  StepResult,
  TeamSpec,
} from '../shared/types';
import { type Backend, BackendError } from './backend';

function madeFromBlueprint(project: LiveProject, plan: Plan): boolean {
  return project.tags.includes(MANAGED_TAG) && project.tags.includes(blueprintTag(plan.blueprint.key));
}

function teamMatches(team: LiveTeam, spec: TeamSpec): boolean {
  const sameRoles = [...team.roleKeys].sort().join(',') === [...spec.roleKeys].sort().join(',');
  const wanted = spec.roleAttributes[PROJECT_ATTRIBUTE] ?? [];
  const actual = team.roleAttributes[PROJECT_ATTRIBUTE] ?? [];
  return sameRoles && wanted.every((key) => actual.includes(key));
}

function approvalsInPlace(project: LiveProject | null, spec: ApprovalSpec): boolean {
  const approvals = project?.environments.find((env) => env.key === spec.environmentKey)?.approvals;
  return (
    approvals?.required === true &&
    approvals.minApprovals === spec.rules.minApprovals &&
    approvals.allowSelfReview === spec.rules.allowSelfReview
  );
}

function keyTaken(key: string): string {
  return `The key "${key}" is already used by another project. Choose a different key.`;
}

function teamTaken(key: string): string {
  return `A team with the key "${key}" already exists and is set up differently. Choose a different project key.`;
}

/** Says what applying each step would do right now, without changing anything. */
export async function checkPlan(backend: Backend, plan: Plan): Promise<StepCheck[]> {
  const project = await backend.getProject(plan.project.key);

  return Promise.all(
    plan.steps.map(async (step): Promise<StepCheck> => {
      const check = (action: StepCheck['action'], note: string): StepCheck => ({ stepId: step.id, action, note });

      switch (step.kind) {
        case 'role': {
          const role = await backend.getRole(step.role.key);
          if (!role) return check('create', 'Will be created');
          return policiesEqual(role.policy, step.role.policy)
            ? check('none', 'Already in place')
            : check('update', 'Will be brought in line with the blueprint');
        }
        case 'project': {
          if (!project) return check('create', 'Will be created');
          return madeFromBlueprint(project, plan)
            ? check('none', 'Already created from this blueprint')
            : check('blocked', keyTaken(step.project.key));
        }
        case 'approvals':
          return approvalsInPlace(project, step.approvals) ? check('none', 'Already in place') : check('create', 'Will be switched on');
        case 'team': {
          const team = await backend.getTeam(step.team.key);
          if (!team) return check('create', 'Will be created');
          return teamMatches(team, step.team) ? check('none', 'Already in place') : check('blocked', teamTaken(step.team.key));
        }
      }
    }),
  );
}

async function applyStep(backend: Backend, step: PlanStep, plan: Plan): Promise<StepResult> {
  const result = (outcome: StepResult['outcome'], note: string): StepResult => ({ stepId: step.id, outcome, note });

  switch (step.kind) {
    case 'role': {
      const role = await backend.getRole(step.role.key);
      if (!role) {
        await backend.createRole(step.role);
        return result('created', 'Created');
      }
      if (policiesEqual(role.policy, step.role.policy)) return result('unchanged', 'Already in place');
      await backend.updateRolePolicy(step.role);
      return result('updated', 'Brought in line with the blueprint');
    }
    case 'project': {
      const project = await backend.getProject(step.project.key);
      if (!project) {
        await backend.createProject(step.project);
        return result('created', 'Created');
      }
      if (madeFromBlueprint(project, plan)) return result('unchanged', 'Already created from this blueprint');
      throw new BackendError(keyTaken(step.project.key), 409);
    }
    case 'approvals': {
      const project = await backend.getProject(step.approvals.projectKey);
      if (approvalsInPlace(project, step.approvals)) return result('unchanged', 'Already in place');
      await backend.setApprovals(step.approvals);
      return result('created', 'Switched on');
    }
    case 'team': {
      const team = await backend.getTeam(step.team.key);
      if (!team) {
        const { unknownEmails } = await backend.createTeam(step.team);
        return unknownEmails.length > 0
          ? result('created', `Created without ${unknownEmails.join(', ')}: no member has that email address`)
          : result('created', 'Created');
      }
      if (teamMatches(team, step.team)) return result('unchanged', 'Already in place');
      throw new BackendError(teamTaken(step.team.key), 409);
    }
  }
}

/** Applies a plan one step at a time, reporting as it goes. Stops at the first failure. */
export async function* applyPlan(backend: Backend, plan: Plan): AsyncGenerator<RunEvent> {
  for (const step of plan.steps) {
    yield { type: 'step', stepId: step.id, state: 'running' };
    try {
      const result = await applyStep(backend, step, plan);
      yield { type: 'step', stepId: step.id, state: 'done', result };
    } catch (error) {
      yield { type: 'step', stepId: step.id, state: 'failed', message: error instanceof Error ? error.message : String(error) };
      yield {
        type: 'finished',
        ok: false,
        message: 'Stopped at the first problem. Steps that finished were left in place, so you can fix the problem and create the project again to carry on from here.',
      };
      return;
    }
  }
  const project = await backend.getProject(plan.project.key);
  yield { type: 'finished', ok: true, projectUrl: project?.url };
}

/** Compares one managed project with the blueprint it was made from. */
export async function reportProject(
  backend: Backend,
  project: LiveProject,
  blueprints: Blueprint[],
  roleCache: Map<string, Promise<LiveRole | null>> = new Map(),
): Promise<ProjectReport> {
  const blueprintKey = blueprintKeyFromTags(project.tags);
  const blueprint = blueprints.find((b) => b.key === blueprintKey);
  if (!blueprint) {
    return { project, blueprintKey, blueprintName: null, status: 'unlinked', findings: [] };
  }

  // The plan for this project is, by definition, what the project should look like.
  const plan = buildPlan(blueprint, { blueprintKey: blueprint.key, name: project.name, key: project.key });

  const teams: Record<string, LiveTeam | null> = {};
  const roles: Record<string, LiveRole | null> = {};
  await Promise.all(
    plan.steps.map(async (step) => {
      if (step.kind === 'team') {
        teams[step.team.key] = await backend.getTeam(step.team.key);
      } else if (step.kind === 'role') {
        // Roles are shared across projects, so look each one up once per report.
        let lookup = roleCache.get(step.role.key);
        if (!lookup) {
          lookup = backend.getRole(step.role.key);
          roleCache.set(step.role.key, lookup);
        }
        roles[step.role.key] = await lookup;
      }
    }),
  );

  const findings = findDrift(plan, { project, teams, roles });
  return {
    project,
    blueprintKey: blueprint.key,
    blueprintName: blueprint.name,
    status: findings.length === 0 ? 'following' : 'drifted',
    findings,
  };
}

export async function reportProjects(backend: Backend, blueprints: Blueprint[]): Promise<ProjectReport[]> {
  const projects = await backend.listManagedProjects();
  const roleCache = new Map<string, Promise<LiveRole | null>>();
  const reports = await Promise.all(projects.map((project) => reportProject(backend, project, blueprints, roleCache)));
  return reports.sort((a, b) => a.project.name.localeCompare(b.project.name));
}

/**
 * After a blueprint changes, brings the roles that already exist in line with it.
 * Because roles are shared, this one update reaches every project made from the
 * blueprint. Roles that do not exist yet are left for the next project to create.
 */
export async function syncExistingRoles(backend: Backend, blueprint: Blueprint): Promise<number> {
  const plan = buildPlan(blueprint, { blueprintKey: blueprint.key, name: 'unused', key: 'unused' });
  let updated = 0;
  for (const step of plan.steps) {
    if (step.kind !== 'role') continue;
    const role = await backend.getRole(step.role.key);
    if (role && !policiesEqual(role.policy, step.role.policy)) {
      await backend.updateRolePolicy(step.role);
      updated++;
    }
  }
  return updated;
}
