// Validation shared by the editor (for inline feedback) and the server (as the gate).

import { isCapabilityId } from './capabilities';
import { KEY_MAX_LENGTH, isValidKey } from './naming';
import { FLAG_KEY_CASES } from './types';
import type { BlueprintEnvironment, BlueprintInput, BlueprintRole, BlueprintTeam, FlagKeyCase, ProjectRequest } from './types';

const TAG_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const COLOR_PATTERN = /^[0-9a-fA-F]{6}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KEY_RULE = `lower-case letters, numbers and dashes, up to ${KEY_MAX_LENGTH} characters`;

/** Colors offered for environments, taken from the LaunchDarkly palette. */
export const ENVIRONMENT_COLORS: { value: string; label: string }[] = [
  { value: '417505', label: 'Green' },
  { value: 'FF9D29', label: 'Orange' },
  { value: '405BFF', label: 'Blue' },
  { value: 'A34FDE', label: 'Purple' },
  { value: 'FF35A2', label: 'Pink' },
  { value: '3DD6F5', label: 'Cyan' },
  { value: '6C727A', label: 'Gray' },
];

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function items(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Coerces untrusted JSON into the blueprint shape. Pair with validateBlueprint. */
export function normaliseBlueprintInput(raw: unknown): BlueprintInput {
  const source = record(raw);
  const convention = record(source.flagKeyConvention);
  const conventionCase = text(convention.case);

  const environments: BlueprintEnvironment[] = items(source.environments).map((item) => {
    const env = record(item);
    const approvals = record(env.approvals);
    return {
      key: text(env.key),
      name: text(env.name),
      color: text(env.color).replace(/^#/, '').toUpperCase(),
      critical: env.critical === true,
      requireComments: env.requireComments === true,
      confirmChanges: env.confirmChanges === true,
      approvals: {
        required: approvals.required === true,
        minApprovals: typeof approvals.minApprovals === 'number' ? approvals.minApprovals : 1,
        allowSelfReview: approvals.allowSelfReview === true,
      },
    };
  });

  const roles: BlueprintRole[] = items(source.roles).map((item) => {
    const role = record(item);
    return {
      key: text(role.key),
      name: text(role.name),
      description: text(role.description),
      // Unknown capabilities are kept so validation can name them.
      capabilities: items(role.capabilities).filter((c): c is string => typeof c === 'string') as BlueprintRole['capabilities'],
    };
  });

  const teams: BlueprintTeam[] = items(source.teams).map((item) => {
    const team = record(item);
    return {
      key: text(team.key),
      name: text(team.name),
      description: text(team.description),
      roles: items(team.roles).filter((r): r is string => typeof r === 'string'),
    };
  });

  const creatorTeam = text(source.creatorTeam);

  return {
    key: text(source.key),
    name: text(source.name),
    description: text(source.description),
    projectTags: [...new Set(items(source.projectTags).map(text).filter(Boolean))],
    flagKeyConvention: {
      case: conventionCase === '' ? null : (conventionCase as FlagKeyCase),
      prefix: text(convention.prefix),
    },
    environments,
    roles,
    teams,
    creatorTeam: creatorTeam === '' ? null : creatorTeam,
  };
}

function duplicates(keys: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const key of keys) {
    if (key === '') continue;
    if (seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  return [...repeated];
}

/** Returns one message per problem. An empty list means the blueprint is valid. */
export function validateBlueprint(input: BlueprintInput): string[] {
  const errors: string[] = [];

  if (input.name === '') errors.push('Give the blueprint a name.');
  if (input.name.length > 60) errors.push('Keep the blueprint name under 60 characters.');
  if (!isValidKey(input.key)) errors.push(`The blueprint key needs ${KEY_RULE}.`);
  if (input.description.length > 300) errors.push('Keep the description under 300 characters.');

  for (const tag of input.projectTags) {
    if (!TAG_PATTERN.test(tag)) errors.push(`The tag "${tag}" can only use letters, numbers, periods, underscores and dashes.`);
  }

  const { case: keyCase, prefix } = input.flagKeyConvention;
  if (keyCase !== null && !FLAG_KEY_CASES.includes(keyCase)) errors.push(`"${keyCase}" is not a flag key style LaunchDarkly supports.`);
  if (prefix.length > 20 || (prefix !== '' && !/^[A-Za-z0-9._-]+$/.test(prefix))) {
    errors.push('The flag key prefix can use letters, numbers, periods, underscores and dashes, up to 20 characters.');
  }

  if (input.environments.length === 0) errors.push('A blueprint needs at least one environment.');
  input.environments.forEach((env, index) => {
    const label = env.name || `Environment ${index + 1}`;
    if (env.name === '') errors.push(`Environment ${index + 1} needs a name.`);
    if (!isValidKey(env.key)) errors.push(`The key for ${label} needs ${KEY_RULE}.`);
    if (!COLOR_PATTERN.test(env.color)) errors.push(`${label} needs a six-digit hex color.`);
    if (!Number.isInteger(env.approvals.minApprovals) || env.approvals.minApprovals < 1 || env.approvals.minApprovals > 5) {
      errors.push(`${label} can ask for between 1 and 5 approvals.`);
    }
  });
  for (const key of duplicates(input.environments.map((env) => env.key))) {
    errors.push(`Two environments share the key "${key}".`);
  }

  input.roles.forEach((role, index) => {
    const label = role.name || `Role ${index + 1}`;
    if (role.name === '') errors.push(`Role ${index + 1} needs a name.`);
    if (!isValidKey(role.key)) errors.push(`The key for ${label} needs ${KEY_RULE}.`);
    for (const capability of role.capabilities) {
      if (!isCapabilityId(capability)) errors.push(`${label} lists an unknown capability: "${capability}".`);
    }
  });
  for (const key of duplicates(input.roles.map((role) => role.key))) {
    errors.push(`Two roles share the key "${key}".`);
  }

  const roleKeys = new Set(input.roles.map((role) => role.key));
  input.teams.forEach((team, index) => {
    const label = team.name || `Team ${index + 1}`;
    if (team.name === '') errors.push(`Team ${index + 1} needs a name.`);
    if (!isValidKey(team.key)) errors.push(`The key for ${label} needs ${KEY_RULE}.`);
    if (team.roles.length === 0) errors.push(`${label} needs at least one role, or its members get no access.`);
    for (const roleKey of team.roles) {
      if (!roleKeys.has(roleKey)) errors.push(`${label} uses a role this blueprint does not define: "${roleKey}".`);
    }
  });
  for (const key of duplicates(input.teams.map((team) => team.key))) {
    errors.push(`Two teams share the key "${key}".`);
  }

  if (input.creatorTeam !== null && !input.teams.some((team) => team.key === input.creatorTeam)) {
    errors.push('The team a project creator joins must be one of the teams in this blueprint.');
  }

  return errors;
}

/** At most one message for each thing a person creating a project gets to choose. */
export interface ProjectRequestProblems {
  name?: string;
  key?: string;
  requesterEmail?: string;
}

/** Checks a project request field by field, so a form can put each message beside its input. */
export function checkProjectRequest(request: ProjectRequest): ProjectRequestProblems {
  const problems: ProjectRequestProblems = {};
  const name = request.name.trim();
  if (name === '') problems.name = 'Give the project a name.';
  else if (name.length > 60) problems.name = 'Keep the project name under 60 characters.';
  if (!isValidKey(request.key.trim())) problems.key = `The project key needs ${KEY_RULE}.`;
  const email = request.requesterEmail?.trim() ?? '';
  if (email !== '' && !EMAIL_PATTERN.test(email)) problems.requesterEmail = 'That email address does not look right.';
  return problems;
}

/** The same checks as one list. An empty list means the request is valid. */
export function validateProjectRequest(request: ProjectRequest): string[] {
  return Object.values(checkProjectRequest(request));
}
