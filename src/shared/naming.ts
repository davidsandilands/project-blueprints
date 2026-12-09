// How blueprint concepts turn into resource keys and tags. Everything the tool
// creates is recognisable from its key or tags, so it never touches anything else.

/** Every project created from a blueprint carries this tag. */
export const MANAGED_TAG = 'project-blueprints';

const BLUEPRINT_TAG_PREFIX = 'blueprint-';
const ROLE_KEY_PREFIX = 'bp-';

/** The tag that records which blueprint a project follows. The link lives in LaunchDarkly, not in a side database. */
export function blueprintTag(blueprintKey: string): string {
  return `${BLUEPRINT_TAG_PREFIX}${blueprintKey}`;
}

export function blueprintKeyFromTags(tags: string[]): string | null {
  const tag = tags.find((t) => t.startsWith(BLUEPRINT_TAG_PREFIX));
  return tag ? tag.slice(BLUEPRINT_TAG_PREFIX.length) : null;
}

/**
 * Roles belong to the blueprint, not to a project: one role is shared by every
 * project made from the blueprint and scoped to each by a role attribute.
 */
export function roleTemplateKey(blueprintKey: string, roleKey: string): string {
  return `${ROLE_KEY_PREFIX}${blueprintKey}-${roleKey}`;
}

/** Teams belong to the project. */
export function projectTeamKey(projectKey: string, teamKey: string): string {
  return `${projectKey}-${teamKey}`;
}

/** Lower-case letters, digits and dashes. Stricter than LaunchDarkly requires, and valid everywhere it is used. */
export const KEY_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
export const KEY_MAX_LENGTH = 40;

export function isValidKey(key: string): boolean {
  return key.length <= KEY_MAX_LENGTH && KEY_PATTERN.test(key);
}

/** Turns a display name into a key: "Checkout & Payments" becomes "checkout-payments". */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, KEY_MAX_LENGTH)
    .replace(/-+$/, '');
}
