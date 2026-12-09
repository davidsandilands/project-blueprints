// Where blueprints are kept. In the product this would be a LaunchDarkly resource;
// here it is a JSON file, seeded with starter blueprints on first run.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { DEFAULT_BLUEPRINT_KEY, SEED_BLUEPRINTS } from '../shared/seed';
import type { Blueprint, BlueprintInput } from '../shared/types';

export class StoreError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
  }
}

function seed(): Blueprint[] {
  const now = new Date().toISOString();
  return SEED_BLUEPRINTS.map((input) => ({
    ...structuredClone(input),
    version: 1,
    isDefault: input.key === DEFAULT_BLUEPRINT_KEY,
    updatedAt: now,
  }));
}

export class BlueprintStore {
  private readonly filePath: string | undefined;
  private blueprints: Blueprint[];

  /** Leave out the path to keep blueprints in memory only. */
  constructor(filePath?: string) {
    this.filePath = filePath;
    this.blueprints = this.load();
  }

  private load(): Blueprint[] {
    if (this.filePath && existsSync(this.filePath)) {
      try {
        const saved = JSON.parse(readFileSync(this.filePath, 'utf8')) as Blueprint[];
        if (Array.isArray(saved)) return saved;
      } catch {
        // Fall through to the starter set.
      }
    }
    return seed();
  }

  private save(): void {
    if (!this.filePath) return;
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.blueprints, null, 2));
  }

  list(): Blueprint[] {
    return structuredClone(this.blueprints);
  }

  get(key: string): Blueprint | null {
    const blueprint = this.blueprints.find((b) => b.key === key);
    return blueprint ? structuredClone(blueprint) : null;
  }

  create(input: BlueprintInput): Blueprint {
    if (this.blueprints.some((b) => b.key === input.key)) {
      throw new StoreError(`A blueprint with the key "${input.key}" already exists.`, 409);
    }
    const blueprint: Blueprint = {
      ...structuredClone(input),
      version: 1,
      // The first blueprint is the default, so there is always one to offer.
      isDefault: this.blueprints.length === 0,
      updatedAt: new Date().toISOString(),
    };
    this.blueprints.push(blueprint);
    this.save();
    return structuredClone(blueprint);
  }

  /** The key identifies the blueprint (it is in every project's tags), so it never changes. */
  update(key: string, input: BlueprintInput): Blueprint {
    const index = this.blueprints.findIndex((b) => b.key === key);
    const existing = this.blueprints[index];
    if (!existing) throw new StoreError(`There is no blueprint with the key "${key}".`, 404);
    const blueprint: Blueprint = {
      ...structuredClone(input),
      key,
      version: existing.version + 1,
      isDefault: existing.isDefault,
      updatedAt: new Date().toISOString(),
    };
    this.blueprints[index] = blueprint;
    this.save();
    return structuredClone(blueprint);
  }

  setDefault(key: string): Blueprint[] {
    if (!this.blueprints.some((b) => b.key === key)) {
      throw new StoreError(`There is no blueprint with the key "${key}".`, 404);
    }
    for (const blueprint of this.blueprints) blueprint.isDefault = blueprint.key === key;
    this.save();
    return this.list();
  }

  remove(key: string): void {
    const index = this.blueprints.findIndex((b) => b.key === key);
    const existing = this.blueprints[index];
    if (!existing) throw new StoreError(`There is no blueprint with the key "${key}".`, 404);
    this.blueprints.splice(index, 1);
    const first = this.blueprints[0];
    if (existing.isDefault && first) first.isDefault = true;
    this.save();
  }
}
