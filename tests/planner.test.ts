import { describe, expect, it } from 'vitest';

import { compilePolicy, policiesEqual } from '../src/shared/capabilities';
import { slugify } from '../src/shared/naming';
import { buildPlan } from '../src/shared/planner';
import type { PlanStep } from '../src/shared/types';
import { normaliseBlueprintInput, validateBlueprint, validateProjectRequest } from '../src/shared/validate';
import { starter } from './helpers';

type Step<K extends PlanStep['kind']> = Extract<PlanStep, { kind: K }>;

describe('buildPlan', () => {
  const blueprint = starter('customer-facing-service');
  const plan = buildPlan(blueprint, {
    blueprintKey: blueprint.key,
    name: '  Checkout ',
    key: 'checkout',
    requesterEmail: 'Sam@Example.com',
  });
  const project = plan.steps.find((s): s is Step<'project'> => s.kind === 'project')!.project;
  const teams = plan.steps.filter((s): s is Step<'team'> => s.kind === 'team').map((s) => s.team);
  const roles = plan.steps.filter((s): s is Step<'role'> => s.kind === 'role').map((s) => s.role);

  it('orders the work: roles, then the project, then approvals, then teams', () => {
    expect(plan.steps.map((s) => s.kind)).toEqual(['role', 'role', 'role', 'project', 'approvals', 'team', 'team', 'team']);
  });

  it('creates every environment the blueprint defines, with its settings', () => {
    expect(project.name).toBe('Checkout');
    expect(project.environments.map((e) => e.key)).toEqual(['production', 'dev', 'uat']);
    expect(project.environments[0]).toMatchObject({ critical: true, requireComments: true, confirmChanges: true });
    expect(project.environments[1]).toMatchObject({ critical: false, requireComments: false });
  });

  it('tags the project so it can be traced back to its blueprint', () => {
    expect(project.tags).toEqual(['blueprint-customer-facing-service', 'customer-facing', 'project-blueprints']);
  });

  it('only sets approvals where the blueprint requires them', () => {
    const approvals = plan.steps.filter((s): s is Step<'approvals'> => s.kind === 'approvals');
    expect(approvals).toHaveLength(1);
    expect(approvals[0]!.approvals).toMatchObject({
      projectKey: 'checkout',
      environmentKey: 'production',
      rules: { required: true, minApprovals: 1, allowSelfReview: false },
    });
  });

  it('gives each project its own teams, bound to shared roles by the project key', () => {
    expect(teams.map((t) => t.key)).toEqual(['checkout-dev', 'checkout-product', 'checkout-lead']);
    expect(teams[0]).toMatchObject({
      name: 'Checkout: Developers',
      roleKeys: ['bp-customer-facing-service-dev'],
      roleAttributes: { projectKey: ['checkout'] },
    });
    // Role keys carry the blueprint's key, never the project's.
    expect(roles.map((r) => r.key)).toEqual([
      'bp-customer-facing-service-dev',
      'bp-customer-facing-service-product',
      'bp-customer-facing-service-lead',
    ]);
  });

  it('adds the person creating the project to the creator team only', () => {
    expect(teams.map((t) => t.memberEmails)).toEqual([[], [], ['sam@example.com']]);
  });

  it('gives two projects from one blueprint identical roles', () => {
    const other = buildPlan(blueprint, { blueprintKey: blueprint.key, name: 'Search', key: 'search' });
    const otherRoles = other.steps.filter((s): s is Step<'role'> => s.kind === 'role').map((s) => s.role);
    expect(otherRoles).toEqual(roles);
  });
});

describe('compilePolicy', () => {
  it('always lets a role view its project', () => {
    expect(compilePolicy([])[0]).toEqual({ effect: 'allow', actions: ['viewProject'], resources: ['proj/${roleAttribute/projectKey}'] });
  });

  it('never names a project: every statement is scoped by the role attribute', () => {
    const policy = compilePolicy(['flags.manage.other', 'flags.manage.critical', 'approvals.review', 'segments.manage', 'experiments.manage', 'metrics.manage']);
    for (const statement of policy) {
      for (const resource of statement.resources) expect(resource).toMatch(/^proj\/\$\{roleAttribute\/projectKey\}/);
    }
  });

  it('follows the critical marking instead of naming environments', () => {
    const [, other, critical] = compilePolicy(['flags.manage.other', 'flags.request.critical']);
    expect(other!.resources).toEqual(['proj/${roleAttribute/projectKey}:env/*;{critical:false}:flag/*']);
    expect(critical).toEqual({ effect: 'allow', actions: ['createApprovalRequest'], resources: ['proj/${roleAttribute/projectKey}:env/*;{critical:true}:flag/*'] });
  });

  it('denies bypassing approvals unless the blueprint grants it', () => {
    const denied = compilePolicy(['flags.manage.critical']).at(-1);
    expect(denied).toMatchObject({ effect: 'deny', actions: ['bypassRequiredApproval'] });
    expect(compilePolicy(['flags.manage.critical', 'approvals.bypass']).some((s) => s.effect === 'deny')).toBe(false);
  });

  it('treats policies as equal whatever order their statements are in', () => {
    const policy = compilePolicy(['flags.manage.other', 'segments.manage']);
    expect(policiesEqual(policy, [...policy].reverse())).toBe(true);
    expect(policiesEqual(policy, compilePolicy(['flags.manage.other']))).toBe(false);
  });
});

describe('validation', () => {
  it('accepts every starter blueprint', () => {
    for (const key of ['customer-facing-service', 'internal-tool', 'mobile-app']) {
      expect(validateBlueprint(normaliseBlueprintInput(starter(key)))).toEqual([]);
    }
  });

  it('explains what is wrong with a blueprint in plain terms', () => {
    const broken = normaliseBlueprintInput({
      key: 'Not A Key',
      name: '',
      environments: [],
      roles: [{ key: 'dev', name: 'Developer', capabilities: ['flags.fly'] }],
      teams: [{ key: 'dev', name: 'Developers', roles: ['ghost'] }],
      creatorTeam: 'nobody',
    });
    const errors = validateBlueprint(broken);
    expect(errors).toContain('Give the blueprint a name.');
    expect(errors).toContain('A blueprint needs at least one environment.');
    expect(errors).toContain('Developer lists an unknown capability: "flags.fly".');
    expect(errors).toContain('Developers uses a role this blueprint does not define: "ghost".');
    expect(errors).toContain('The team a project creator joins must be one of the teams in this blueprint.');
    expect(errors.some((e) => e.startsWith('The blueprint key needs'))).toBe(true);
  });

  it('checks the few things a person creating a project chooses', () => {
    expect(validateProjectRequest({ blueprintKey: 'x', name: 'Checkout', key: 'checkout' })).toEqual([]);
    expect(validateProjectRequest({ blueprintKey: 'x', name: '', key: 'Check Out', requesterEmail: 'nope' })).toHaveLength(3);
  });

  it('turns names into keys', () => {
    expect(slugify('Checkout & Payments')).toBe('checkout-payments');
    expect(slugify('  Café Münster  ')).toBe('cafe-munster');
  });
});
