import { SEED_BLUEPRINTS } from '../src/shared/seed';
import type { Blueprint, RunEvent } from '../src/shared/types';

/** One of the starter blueprints, as the store would hold it. */
export function starter(key: string): Blueprint {
  const input = SEED_BLUEPRINTS.find((b) => b.key === key);
  if (!input) throw new Error(`No starter blueprint called "${key}".`);
  return { ...structuredClone(input), version: 1, isDefault: false, updatedAt: '2026-01-01T00:00:00.000Z' };
}

export async function collect(events: AsyncGenerator<RunEvent>): Promise<RunEvent[]> {
  const all: RunEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

/** The outcome of each finished step, in order. */
export function outcomes(events: RunEvent[]): string[] {
  return events.flatMap((event) => (event.type === 'step' && event.state === 'done' ? [event.result.outcome] : []));
}
