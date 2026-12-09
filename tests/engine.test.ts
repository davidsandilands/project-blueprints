import { describe, expect, it } from 'vitest';

import { buildPlan } from '../src/shared/planner';
import { seedDemoProjects } from '../src/server/demo';
import { applyPlan, checkPlan, reportProject, reportProjects, syncExistingRoles } from '../src/server/engine';
import { Simulator } from '../src/server/simulator';
import { BlueprintStore } from '../src/server/store';
import { collect, outcomes, starter } from './helpers';

const blueprint = starter('customer-facing-service');
const request = { blueprintKey: blueprint.key, name: 'Checkout', key: 'checkout', requesterEmail: 'sam@example.com' };

describe('creating a project from a blueprint', () => {
  it('creates everything in the plan and reports each step', async () => {
    const simulator = new Simulator();
    const plan = buildPlan(blueprint, request);
    const events = await collect(applyPlan(simulator, plan));

    expect(outcomes(events)).toEqual(Array(plan.steps.length).fill('created'));
    expect(events.at(-1)).toMatchObject({ type: 'finished', ok: true });

    const project = await simulator.getProject('checkout');
    expect(project?.environments.map((e) => e.key)).toEqual(['production', 'dev', 'uat']);
    expect(project?.environments[0]).toMatchObject({ critical: true, approvals: { required: true, minApprovals: 1 } });
    expect(await simulator.getTeam('checkout-lead')).toMatchObject({ memberCount: 1, roleAttributes: { projectKey: ['checkout'] } });
  });

  it('says in advance what each step will do', async () => {
    const simulator = new Simulator();
    const plan = buildPlan(blueprint, request);
    expect((await checkPlan(simulator, plan)).every((c) => c.action === 'create')).toBe(true);

    await collect(applyPlan(simulator, plan));
    expect((await checkPlan(simulator, plan)).every((c) => c.action === 'none')).toBe(true);
  });

  it('is safe to run twice', async () => {
    const simulator = new Simulator();
    const plan = buildPlan(blueprint, request);
    await collect(applyPlan(simulator, plan));
    const again = await collect(applyPlan(simulator, plan));
    expect(outcomes(again)).toEqual(Array(plan.steps.length).fill('unchanged'));
  });

  it('reuses the roles for a second project instead of creating more', async () => {
    const simulator = new Simulator();
    await collect(applyPlan(simulator, buildPlan(blueprint, request)));
    const second = await collect(applyPlan(simulator, buildPlan(blueprint, { ...request, name: 'Search', key: 'search' })));
    expect(outcomes(second).slice(0, 3)).toEqual(['unchanged', 'unchanged', 'unchanged']);
    expect(outcomes(second).slice(3)).toEqual(['created', 'created', 'created', 'created', 'created']);
  });

  it('refuses to take over a project it did not create', async () => {
    const simulator = new Simulator();
    await simulator.createProject({ key: 'checkout', name: 'Someone else', tags: [], flagKeyConvention: null, environments: [] });
    const plan = buildPlan(blueprint, request);

    const checks = await checkPlan(simulator, plan);
    expect(checks.find((c) => c.stepId === 'project:checkout')).toMatchObject({ action: 'blocked' });

    const events = await collect(applyPlan(simulator, plan));
    expect(events.at(-1)).toMatchObject({ type: 'finished', ok: false });
    expect(events.some((e) => e.type === 'step' && e.state === 'failed' && e.message.includes('already used'))).toBe(true);
    // Nothing after the failed step was attempted.
    expect(await simulator.getTeam('checkout-dev')).toBeNull();
    expect((await simulator.getProject('checkout'))?.name).toBe('Someone else');
  });
});

describe('compliance', () => {
  it('reports a freshly created project as following its blueprint', async () => {
    const simulator = new Simulator();
    await collect(applyPlan(simulator, buildPlan(blueprint, request)));
    const report = await reportProject(simulator, (await simulator.getProject('checkout'))!, [blueprint]);
    expect(report).toMatchObject({ status: 'following', findings: [], blueprintName: 'Customer-facing service' });
  });

  it('notices each kind of change made by hand', async () => {
    const simulator = new Simulator();
    await collect(applyPlan(simulator, buildPlan(blueprint, request)));

    const changes = [1, 2, 3, 4].map(() => simulator.makeManualChange('checkout'));
    expect(changes).toEqual([
      'Unmarked Production as critical.',
      'Added a Hotfix environment.',
      'Turned off approvals in Production.',
      'Deleted the team "Checkout: Developers".',
    ]);

    const report = await reportProject(simulator, (await simulator.getProject('checkout'))!, [blueprint]);
    expect(report.status).toBe('drifted');
    expect(report.findings.map((f) => f.message)).toEqual([
      'Production is not marked critical.',
      'Production does not require approvals.',
      'The Hotfix environment is not part of the blueprint.',
      'The team "Checkout: Developers" is missing.',
    ]);
  });

  it('marks a project as unlinked when its blueprint is gone', async () => {
    const simulator = new Simulator();
    await collect(applyPlan(simulator, buildPlan(blueprint, request)));
    const [report] = await reportProjects(simulator, []);
    expect(report).toMatchObject({ status: 'unlinked', blueprintKey: 'customer-facing-service', blueprintName: null });
  });

  it('applies a change to a blueprint role to every project at once', async () => {
    const simulator = new Simulator();
    await collect(applyPlan(simulator, buildPlan(blueprint, request)));
    await collect(applyPlan(simulator, buildPlan(blueprint, { ...request, name: 'Search', key: 'search' })));

    const changed = structuredClone(blueprint);
    changed.roles[0]!.capabilities.push('experiments.manage');

    // Until the roles are synced, both projects are out of line with the new blueprint.
    let reports = await reportProjects(simulator, [changed]);
    expect(reports.map((r) => r.status)).toEqual(['drifted', 'drifted']);

    expect(await syncExistingRoles(simulator, changed)).toBe(1);
    reports = await reportProjects(simulator, [changed]);
    expect(reports.map((r) => r.status)).toEqual(['following', 'following']);
  });
});

describe('the demo data', () => {
  it('starts the simulator with two compliant projects and one that has drifted', async () => {
    const simulator = new Simulator();
    const store = new BlueprintStore();
    await seedDemoProjects(simulator, store);

    const reports = await reportProjects(simulator, store.list());
    expect(reports.map((r) => [r.project.name, r.status])).toEqual([
      ['Checkout', 'following'],
      ['Payments API', 'drifted'],
      ['Staff rota', 'following'],
    ]);
  });
});

describe('the blueprint store', () => {
  it('starts with the starter blueprints and exactly one default', () => {
    const store = new BlueprintStore();
    expect(store.list().map((b) => b.key)).toEqual(['customer-facing-service', 'internal-tool', 'mobile-app']);
    expect(store.list().filter((b) => b.isDefault).map((b) => b.key)).toEqual(['customer-facing-service']);
  });

  it('bumps the version on every change and never changes the key', () => {
    const store = new BlueprintStore();
    const updated = store.update('internal-tool', { ...starter('internal-tool'), key: 'renamed', name: 'Back-office tool' });
    expect(updated).toMatchObject({ key: 'internal-tool', name: 'Back-office tool', version: 2 });
  });

  it('keeps a default when the default is deleted', () => {
    const store = new BlueprintStore();
    store.remove('customer-facing-service');
    expect(store.list().filter((b) => b.isDefault).map((b) => b.key)).toEqual(['internal-tool']);
  });
});
