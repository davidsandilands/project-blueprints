// Gives a fresh simulator a few projects, so the app has something to show the
// first time it opens: two that follow their blueprints and one that has drifted.

import { buildPlan } from '../shared/planner';
import type { ProjectRequest } from '../shared/types';
import { applyPlan } from './engine';
import type { Simulator } from './simulator';
import type { BlueprintStore } from './store';

const DEMO_PROJECTS: ProjectRequest[] = [
  { blueprintKey: 'customer-facing-service', name: 'Checkout', key: 'checkout', requesterEmail: 'priya@example.com' },
  { blueprintKey: 'customer-facing-service', name: 'Payments API', key: 'payments-api', requesterEmail: 'tomasz@example.com' },
  { blueprintKey: 'internal-tool', name: 'Staff rota', key: 'staff-rota', requesterEmail: 'amara@example.com' },
];

const DRIFTED_PROJECT = 'payments-api';

export async function seedDemoProjects(simulator: Simulator, store: BlueprintStore): Promise<void> {
  const delay = simulator.delayMs;
  simulator.delayMs = 0;
  try {
    for (const request of DEMO_PROJECTS) {
      const blueprint = store.get(request.blueprintKey);
      if (!blueprint) continue; // The starter blueprint was deleted; skip its demo project.
      for await (const event of applyPlan(simulator, buildPlan(blueprint, request))) {
        if (event.type === 'finished' && !event.ok) return;
      }
    }
    // Two hand-made changes: production stops being critical, and a Hotfix environment appears.
    simulator.makeManualChange(DRIFTED_PROJECT);
    simulator.makeManualChange(DRIFTED_PROJECT);
  } finally {
    simulator.delayMs = delay;
  }
}
