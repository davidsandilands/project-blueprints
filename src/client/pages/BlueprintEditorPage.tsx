// Where a platform admin defines a blueprint: the environments, roles and teams
// every project made from it will get.

import { Button, Checkbox, CheckboxGroup, IconButton, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from '@launchpad-ui/components';
import { Icon } from '@launchpad-ui/icons';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { type CapabilityId, capabilityGroups, compilePolicy } from '../../shared/capabilities';
import { slugify } from '../../shared/naming';
import { type Blueprint, type BlueprintEnvironment, type BlueprintInput, FLAG_KEY_CASES, type FlagKeyCase } from '../../shared/types';
import { ENVIRONMENT_COLORS, normaliseBlueprintInput, validateBlueprint } from '../../shared/validate';
import { api, errorMessages } from '../api';
import { Card, Field, LoadError, Loading, Notice, PageHeader, notify, plural } from '../components';
import { navigate, paths, useLoad } from '../hooks';

// ---------------------------------------------------------------------------
// The form's own shape. Roles and teams refer to each other by a local id, not
// by key, so that retyping a key never breaks or redirects a link between them.
// ---------------------------------------------------------------------------

interface Keyed {
  id: string;
  key: string;
  /** True while the key follows the name, which it does for items added in this sitting. */
  autoKey: boolean;
  name: string;
}

type EnvironmentDraft = Keyed & Omit<BlueprintEnvironment, 'key' | 'name'>;

interface RoleDraft extends Keyed {
  description: string;
  capabilities: CapabilityId[];
}

interface TeamDraft extends Keyed {
  description: string;
  roleIds: string[];
}

interface Draft {
  key: string;
  autoKey: boolean;
  name: string;
  description: string;
  /** Comma separated, as typed. */
  tags: string;
  flagKeyCase: FlagKeyCase | null;
  flagKeyPrefix: string;
  environments: EnvironmentDraft[];
  roles: RoleDraft[];
  teams: TeamDraft[];
  creatorTeamId: string | null;
}

let lastId = 0;
function newId(): string {
  lastId += 1;
  return `item-${lastId}`;
}

const NO_APPROVALS = { required: false, minApprovals: 1, allowSelfReview: false };

/** What a new blueprint starts with: enough to save as it is, and to show how the parts fit. */
const STARTER: BlueprintInput = {
  key: '',
  name: '',
  description: '',
  projectTags: [],
  flagKeyConvention: { case: null, prefix: '' },
  environments: [
    {
      key: 'production',
      name: 'Production',
      color: '417505',
      critical: true,
      requireComments: true,
      confirmChanges: true,
      approvals: { required: true, minApprovals: 1, allowSelfReview: false },
    },
    { key: 'test', name: 'Test', color: 'FF9D29', critical: false, requireComments: false, confirmChanges: false, approvals: NO_APPROVALS },
  ],
  roles: [
    {
      key: 'maintainer',
      name: 'Maintainer',
      description: 'Builds and tests flags, and asks for production changes.',
      capabilities: ['flags.manage.other', 'flags.request.critical', 'segments.manage'],
    },
  ],
  teams: [{ key: 'maintainers', name: 'Maintainers', description: 'The people who build and run it.', roles: ['maintainer'] }],
  creatorTeam: 'maintainers',
};

function toDraft(blueprint: BlueprintInput, isNew: boolean): Draft {
  const roles: RoleDraft[] = blueprint.roles.map((role) => ({ ...role, id: newId(), autoKey: false }));
  const teams: TeamDraft[] = blueprint.teams.map((team) => ({
    id: newId(),
    key: team.key,
    autoKey: false,
    name: team.name,
    description: team.description,
    roleIds: team.roles.flatMap((roleKey) => roles.find((role) => role.key === roleKey)?.id ?? []),
  }));
  return {
    key: blueprint.key,
    autoKey: isNew,
    name: blueprint.name,
    description: blueprint.description,
    tags: blueprint.projectTags.join(', '),
    flagKeyCase: blueprint.flagKeyConvention.case,
    flagKeyPrefix: blueprint.flagKeyConvention.prefix,
    environments: blueprint.environments.map((env) => ({ ...env, approvals: { ...env.approvals }, id: newId(), autoKey: false })),
    roles,
    teams,
    creatorTeamId: teams.find((team) => team.key === blueprint.creatorTeam)?.id ?? null,
  };
}

function toInput(draft: Draft): BlueprintInput {
  // Normalising trims everything and drops the fields only the form uses.
  return normaliseBlueprintInput({
    key: draft.key,
    name: draft.name,
    description: draft.description,
    projectTags: draft.tags.split(','),
    flagKeyConvention: { case: draft.flagKeyCase ?? '', prefix: draft.flagKeyPrefix },
    environments: draft.environments,
    roles: draft.roles,
    teams: draft.teams.map((team) => ({
      key: team.key,
      name: team.name,
      description: team.description,
      roles: team.roleIds.flatMap((id) => draft.roles.find((role) => role.id === id)?.key ?? []),
    })),
    creatorTeam: draft.teams.find((team) => team.id === draft.creatorTeamId)?.key ?? '',
  });
}

function withName<T extends Keyed>(item: T, name: string): T {
  return item.autoKey ? { ...item, name, key: slugify(name) } : { ...item, name };
}

function withKey<T extends Keyed>(item: T, key: string): T {
  return { ...item, key: key.toLowerCase().replace(/\s+/g, '-'), autoKey: false };
}

// ---------------------------------------------------------------------------
// Form pieces
// ---------------------------------------------------------------------------

function Choice({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  options: { value: string; label: ReactNode; text: string }[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <Select
      className={className ? `field ${className}` : 'field'}
      selectedKey={value}
      onSelectionChange={(selected) => {
        if (selected !== null) onChange(String(selected));
      }}
    >
      <Label>{label}</Label>
      <Button>
        <SelectValue />
        <Icon name="chevron-down" size="small" />
      </Button>
      <Popover>
        <ListBox>
          {options.map((option) => (
            <ListBoxItem key={option.value} id={option.value} textValue={option.text}>
              {option.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
}

function ItemHeader<T extends Keyed>({
  item,
  noun,
  onChange,
  onRemove,
  canRemove = true,
  lead,
}: {
  item: T;
  noun: string;
  onChange: (next: T) => void;
  onRemove: () => void;
  canRemove?: boolean;
  /** Something to show before the name, such as a color picker. */
  lead?: ReactNode;
}) {
  return (
    <div className="item-header">
      {lead}
      <Field label="Name" value={item.name} onChange={(name) => onChange(withName(item, name))} className="item-name" />
      <Field label="Key" value={item.key} onChange={(key) => onChange(withKey(item, key))} mono className="item-key" />
      <IconButton
        aria-label={item.name ? `Remove the ${item.name} ${noun}` : `Remove this ${noun}`}
        icon="delete"
        variant="minimal"
        isDisabled={!canRemove}
        onPress={onRemove}
      />
    </div>
  );
}

function EnvironmentEditor({
  env,
  onChange,
  onRemove,
  canRemove,
}: {
  env: EnvironmentDraft;
  onChange: (next: EnvironmentDraft) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  // A color saved some other way than through this form still needs to be offered.
  const colors = ENVIRONMENT_COLORS.some((color) => color.value === env.color)
    ? ENVIRONMENT_COLORS
    : [...ENVIRONMENT_COLORS, { value: env.color, label: `#${env.color}` }];
  const setApprovals = (patch: Partial<EnvironmentDraft['approvals']>): void => onChange({ ...env, approvals: { ...env.approvals, ...patch } });

  return (
    <div className="item">
      <ItemHeader
        item={env}
        noun="environment"
        onChange={onChange}
        onRemove={onRemove}
        canRemove={canRemove}
        lead={
          <Choice
            label="Color"
            className="item-color"
            value={env.color}
            onChange={(color) => onChange({ ...env, color })}
            options={colors.map((color) => ({
              value: color.value,
              text: color.label,
              label: (
                <span className="color-option">
                  <span className="env-dot" style={{ backgroundColor: `#${color.value}` }} aria-hidden="true" />
                  {color.label}
                </span>
              ),
            }))}
          />
        }
      />
      <div className="item-options">
        <Checkbox isSelected={env.critical} onChange={(critical) => onChange({ ...env, critical })}>
          Critical
        </Checkbox>
        <Checkbox isSelected={env.requireComments} onChange={(requireComments) => onChange({ ...env, requireComments })}>
          Changes need a comment
        </Checkbox>
        <Checkbox isSelected={env.confirmChanges} onChange={(confirmChanges) => onChange({ ...env, confirmChanges })}>
          Changes need confirmation
        </Checkbox>
        <Checkbox isSelected={env.approvals.required} onChange={(required) => setApprovals({ required })}>
          Changes need approval
        </Checkbox>
      </div>
      {env.approvals.required && (
        <div className="item-approvals">
          <Choice
            label="Approvals needed"
            className="item-count"
            value={String(env.approvals.minApprovals)}
            onChange={(count) => setApprovals({ minApprovals: Number(count) })}
            options={[1, 2, 3, 4, 5].map((count) => ({ value: String(count), text: String(count), label: String(count) }))}
          />
          <Checkbox isSelected={env.approvals.allowSelfReview} onChange={(allowSelfReview) => setApprovals({ allowSelfReview })}>
            The person asking may approve their own change
          </Checkbox>
        </div>
      )}
    </div>
  );
}

function RoleEditor({ role, onChange, onRemove }: { role: RoleDraft; onChange: (next: RoleDraft) => void; onRemove: () => void }) {
  return (
    <div className="item">
      <ItemHeader item={role} noun="role" onChange={onChange} onRemove={onRemove} />
      <Field label="Description" value={role.description} onChange={(description) => onChange({ ...role, description })} />
      <CheckboxGroup
        className="capabilities"
        aria-label={role.name ? `What the ${role.name} role can do` : 'What this role can do'}
        value={role.capabilities}
        onChange={(capabilities) => onChange({ ...role, capabilities: capabilities as CapabilityId[] })}
      >
        {capabilityGroups().map(({ group, capabilities }) => (
          <div className="capability-group" key={group}>
            <span className="capability-group-name">{group}</span>
            {capabilities.map((capability) => (
              <Checkbox key={capability.id} value={capability.id}>
                {capability.label}
              </Checkbox>
            ))}
          </div>
        ))}
      </CheckboxGroup>
      <details className="policy">
        <summary>Show the policy this creates</summary>
        <pre className="code-block" tabIndex={0}>
          <code>{JSON.stringify(compilePolicy(role.capabilities), null, 2)}</code>
        </pre>
      </details>
    </div>
  );
}

function TeamEditor({
  team,
  roles,
  onChange,
  onRemove,
}: {
  team: TeamDraft;
  roles: RoleDraft[];
  onChange: (next: TeamDraft) => void;
  onRemove: () => void;
}) {
  return (
    <div className="item">
      <ItemHeader item={team} noun="team" onChange={onChange} onRemove={onRemove} />
      <Field label="Description" value={team.description} onChange={(description) => onChange({ ...team, description })} />
      {roles.length === 0 ? (
        <p className="muted">Add a role above to give this team access.</p>
      ) : (
        <CheckboxGroup
          className="team-roles"
          aria-label={team.name ? `Roles for the ${team.name} team` : 'Roles for this team'}
          value={team.roleIds}
          onChange={(roleIds) => onChange({ ...team, roleIds })}
        >
          <span className="capability-group-name">Roles</span>
          <div className="team-role-options">
            {roles.map((role) => (
              <Checkbox key={role.id} value={role.id}>
                {role.name || 'Unnamed role'}
              </Checkbox>
            ))}
          </div>
        </CheckboxGroup>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------

const NO_CASE = 'none';
const NOBODY = 'nobody';

function BlueprintForm({ existing, usedBy }: { existing: Blueprint | null; usedBy: number }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(existing ?? STARTER, existing === null));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const errorsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (errors.length > 0) errorsRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [errors]);

  const change = (patch: Partial<Draft>): void => setDraft((current) => ({ ...current, ...patch }));
  const replaceAt = <T,>(items: T[], index: number, next: T): T[] => items.map((item, i) => (i === index ? next : item));

  const addEnvironment = (): void => {
    const used = new Set(draft.environments.map((env) => env.color));
    const color = ENVIRONMENT_COLORS.find((option) => !used.has(option.value))?.value ?? ENVIRONMENT_COLORS[0]!.value;
    change({
      environments: [
        ...draft.environments,
        { id: newId(), key: '', autoKey: true, name: '', color, critical: false, requireComments: false, confirmChanges: false, approvals: NO_APPROVALS },
      ],
    });
  };

  const addRole = (): void => {
    change({ roles: [...draft.roles, { id: newId(), key: '', autoKey: true, name: '', description: '', capabilities: [] }] });
  };

  const removeRole = (id: string): void => {
    change({
      roles: draft.roles.filter((role) => role.id !== id),
      teams: draft.teams.map((team) => ({ ...team, roleIds: team.roleIds.filter((roleId) => roleId !== id) })),
    });
  };

  const addTeam = (): void => {
    change({ teams: [...draft.teams, { id: newId(), key: '', autoKey: true, name: '', description: '', roleIds: [] }] });
  };

  const removeTeam = (id: string): void => {
    change({
      teams: draft.teams.filter((team) => team.id !== id),
      creatorTeamId: draft.creatorTeamId === id ? null : draft.creatorTeamId,
    });
  };

  const save = async (): Promise<void> => {
    const input = toInput(draft);
    const problems = validateBlueprint(input);
    if (problems.length > 0) {
      setErrors(problems);
      return;
    }
    setSaving(true);
    try {
      const saved = existing ? await api.updateBlueprint(existing.key, input) : await api.createBlueprint(input);
      notify(
        'success',
        `Saved ${saved.blueprint.name}`,
        saved.rolesUpdated > 0
          ? `${plural(saved.rolesUpdated, 'role')} updated, for every project that follows this blueprint.`
          : undefined,
      );
      navigate(paths.blueprints);
    } catch (error) {
      setErrors(errorMessages(error));
      setSaving(false);
    }
  };

  return (
    <div className="stack editor">
      {existing && usedBy > 0 && (
        <Notice status="info" title={`${plural(usedBy, 'project')} ${usedBy === 1 ? 'follows' : 'follow'} this blueprint`}>
          Changes to what a role can do reach {usedBy === 1 ? 'that project' : 'those projects'} as soon as you save. Other changes do not
          alter existing projects, which will show as drifted instead.
        </Notice>
      )}

      {errors.length > 0 && (
        <div ref={errorsRef}>
          <Notice status="error" title="This blueprint cannot be saved yet">
            <ul className="error-list">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </Notice>
        </div>
      )}

      <Card title="Basics">
        <div className="fields">
          <div className="field-row">
            <Field
              label="Name"
              value={draft.name}
              onChange={(name) => change(draft.autoKey ? { name, key: slugify(name) } : { name })}
              placeholder="Customer-facing service"
              autoFocus={existing === null}
            />
            <Field
              label="Key"
              value={draft.key}
              onChange={(key) => change({ key: key.toLowerCase().replace(/\s+/g, '-'), autoKey: false })}
              mono
              isReadOnly={existing !== null}
              description={existing ? 'The key of a saved blueprint cannot be changed.' : 'Used to name the roles this blueprint creates.'}
            />
          </div>
          <Field
            label="Description"
            value={draft.description}
            onChange={(description) => change({ description })}
            className="field-wide"
            description="Shown to people choosing a blueprint, so say when to use this one."
          />
          <div className="field-row">
            <Field
              label="Project tags"
              value={draft.tags}
              onChange={(tags) => change({ tags })}
              description="Separate tags with commas. Projects are also tagged with the blueprint they follow."
            />
            <Choice
              label="Flag key style"
              value={draft.flagKeyCase ?? NO_CASE}
              onChange={(value) => change({ flagKeyCase: value === NO_CASE ? null : (value as FlagKeyCase) })}
              options={[
                { value: NO_CASE, text: 'Any', label: 'Any' },
                ...FLAG_KEY_CASES.map((style) => ({ value: style, text: style, label: style })),
              ]}
            />
            <Field
              label="Flag key prefix"
              value={draft.flagKeyPrefix}
              onChange={(flagKeyPrefix) => change({ flagKeyPrefix })}
              mono
              className="field-narrow"
            />
          </div>
        </div>
      </Card>

      <Card
        title="Environments"
        description="Every project gets exactly these. Marking one critical is what the role options below refer to."
        actions={
          <Button size="small" onPress={addEnvironment}>
            <Icon name="add" size="small" />
            Add environment
          </Button>
        }
      >
        <div className="items">
          {draft.environments.map((env, index) => (
            <EnvironmentEditor
              key={env.id}
              env={env}
              canRemove={draft.environments.length > 1}
              onChange={(next) => change({ environments: replaceAt(draft.environments, index, next) })}
              onRemove={() => change({ environments: draft.environments.filter((item) => item.id !== env.id) })}
            />
          ))}
        </div>
      </Card>

      <Card
        title="Roles"
        description="A role is created once and shared by every project from this blueprint. Each project's teams can only use it on their own project. Every role can view its project, and none can bypass required approvals unless you allow it."
        actions={
          <Button size="small" onPress={addRole}>
            <Icon name="add" size="small" />
            Add role
          </Button>
        }
      >
        <div className="items">
          {draft.roles.length === 0 && <p className="muted">No roles yet. Without one, a project's teams have no access to it.</p>}
          {draft.roles.map((role, index) => (
            <RoleEditor
              key={role.id}
              role={role}
              onChange={(next) => change({ roles: replaceAt(draft.roles, index, next) })}
              onRemove={() => removeRole(role.id)}
            />
          ))}
        </div>
      </Card>

      <Card
        title="Teams"
        description="Each project gets its own set of these teams, named after the project."
        actions={
          <Button size="small" onPress={addTeam}>
            <Icon name="add" size="small" />
            Add team
          </Button>
        }
      >
        <div className="items">
          {draft.teams.length === 0 && <p className="muted">No teams yet. Without one, nobody is given access to a new project.</p>}
          {draft.teams.map((team, index) => (
            <TeamEditor
              key={team.id}
              team={team}
              roles={draft.roles}
              onChange={(next) => change({ teams: replaceAt(draft.teams, index, next) })}
              onRemove={() => removeTeam(team.id)}
            />
          ))}
        </div>
        {draft.teams.length > 0 && (
          <Choice
            label="Add the person who creates a project to"
            className="creator-team"
            value={draft.creatorTeamId ?? NOBODY}
            onChange={(value) => change({ creatorTeamId: value === NOBODY ? null : value })}
            options={[
              { value: NOBODY, text: 'No team', label: 'No team' },
              ...draft.teams.map((team) => ({ value: team.id, text: team.name || 'Unnamed team', label: team.name || 'Unnamed team' })),
            ]}
          />
        )}
      </Card>

      <div className="form-actions save-bar">
        <Button variant="primary" isPending={saving} onPress={() => void save()}>
          {existing ? 'Save changes' : 'Create blueprint'}
        </Button>
        <Button isDisabled={saving} onPress={() => navigate(paths.blueprints)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** `blueprintKey` is null when creating a blueprint. */
export function BlueprintEditorPage({ blueprintKey }: { blueprintKey: string | null }) {
  const blueprints = useLoad(api.listBlueprints);
  const projects = useLoad(api.listProjects);
  const existing = blueprintKey === null ? null : blueprints.data?.find((blueprint) => blueprint.key === blueprintKey);

  const header = (
    <PageHeader
      title={blueprintKey === null ? 'Create blueprint' : existing ? `Edit ${existing.name}` : 'Edit blueprint'}
      description="Define the environments, roles and teams that every project from this blueprint will get."
      back={{ href: paths.blueprints, label: 'Blueprints' }}
    />
  );

  if (blueprintKey !== null && !blueprints.data) {
    return (
      <>
        {header}
        {blueprints.error ? <LoadError message={blueprints.error} onRetry={() => void blueprints.reload()} /> : <Loading label="Loading the blueprint" />}
      </>
    );
  }

  if (existing === undefined) {
    return (
      <>
        {header}
        <Notice status="error" title="That blueprint does not exist">
          There is no blueprint with the key "{blueprintKey}". It may have been deleted.
        </Notice>
      </>
    );
  }

  const usedBy = existing && projects.data ? projects.data.filter((report) => report.blueprintKey === existing.key).length : 0;

  return (
    <>
      {header}
      <BlueprintForm key={existing ? `${existing.key}:${existing.version}` : 'new'} existing={existing} usedBy={usedBy} />
    </>
  );
}
