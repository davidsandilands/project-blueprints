// Where a platform admin sees and manages the standard setups on offer.

import { Button, IconButton, Menu, MenuItem, MenuTrigger, Popover } from '@launchpad-ui/components';
import { Icon } from '@launchpad-ui/icons';
import { useState } from 'react';

import { buildPlan } from '../../shared/planner';
import { toTerraform } from '../../shared/terraform';
import type { Blueprint } from '../../shared/types';
import { api, errorMessages } from '../api';
import {
  ConfirmDialog,
  EnvironmentChip,
  LoadError,
  Loading,
  Notice,
  PageHeader,
  Tag,
  TerraformDialog,
  formatDate,
  joinList,
  notify,
  plural,
} from '../components';
import { navigate, paths, useLoad } from '../hooks';

export function BlueprintsPage() {
  const blueprints = useLoad(api.listBlueprints);
  const projects = useLoad(api.listProjects);
  const [terraformFor, setTerraformFor] = useState<Blueprint | null>(null);
  const [deleting, setDeleting] = useState<Blueprint | null>(null);

  const usedBy = (blueprint: Blueprint): number | null =>
    projects.data ? projects.data.filter((report) => report.blueprintKey === blueprint.key).length : null;

  const makeDefault = async (blueprint: Blueprint): Promise<void> => {
    try {
      await api.setDefaultBlueprint(blueprint.key);
      await blueprints.reload();
      notify('success', `${blueprint.name} is now the default`, 'It is the blueprint chosen first when someone creates a project.');
    } catch (error) {
      notify('error', 'That did not work', errorMessages(error).join(' '));
    }
  };

  const remove = async (blueprint: Blueprint): Promise<void> => {
    setDeleting(null);
    try {
      await api.deleteBlueprint(blueprint.key);
      await Promise.all([blueprints.reload(), projects.reload()]);
      notify('success', `Deleted ${blueprint.name}`);
    } catch (error) {
      notify('error', 'That did not work', errorMessages(error).join(' '));
    }
  };

  const createButton = (
    <Button variant="primary" onPress={() => navigate(paths.newBlueprint)}>
      Create blueprint
    </Button>
  );
  const deletingUse = deleting ? (usedBy(deleting) ?? 0) : 0;

  return (
    <>
      <PageHeader
        title="Blueprints"
        description="The standard project setups your teams can create for themselves."
        actions={createButton}
      />

      <Notice status="info" title="How a blueprint keeps projects standard">
        Someone creating a project chooses a blueprint, a name and a key. The environments, teams and roles come from the blueprint, and the
        roles it creates do not allow changing them. If a project is changed some other way, it shows as drifted.
      </Notice>

      {blueprints.error && <LoadError message={blueprints.error} onRetry={() => void blueprints.reload()} />}
      {!blueprints.data && blueprints.loading && <Loading label="Loading blueprints" />}

      {blueprints.data && blueprints.data.length === 0 && (
        <div className="empty">
          <Icon name="layout-structured" size="large" variant="subtle" />
          <h2>No blueprints yet</h2>
          <p>Until there is a blueprint, nobody can create a project here.</p>
          {createButton}
        </div>
      )}

      <div className="blueprint-grid">
        {blueprints.data?.map((blueprint) => {
          const used = usedBy(blueprint);
          return (
            <article className="card blueprint" key={blueprint.key}>
              <div className="card-header">
                <div>
                  <h2 className="card-title">
                    {blueprint.name}
                    {blueprint.isDefault && <Tag variant="info">Default</Tag>}
                  </h2>
                  {blueprint.description && <p className="card-description">{blueprint.description}</p>}
                </div>
                <MenuTrigger>
                  <IconButton aria-label={`More actions for ${blueprint.name}`} icon="more-vert" size="small" variant="minimal" />
                  <Popover placement="bottom end">
                    <Menu
                      disabledKeys={blueprint.isDefault ? ['default'] : []}
                      onAction={(action) => {
                        if (action === 'default') void makeDefault(blueprint);
                        if (action === 'terraform') setTerraformFor(blueprint);
                        if (action === 'delete') setDeleting(blueprint);
                      }}
                    >
                      <MenuItem id="default">Make default</MenuItem>
                      <MenuItem id="terraform">Preview as Terraform</MenuItem>
                      <MenuItem id="delete" variant="destructive">
                        Delete
                      </MenuItem>
                    </Menu>
                  </Popover>
                </MenuTrigger>
              </div>

              <dl className="facts">
                <div>
                  <dt>Environments</dt>
                  <dd className="env-list">
                    {blueprint.environments.map((env) => (
                      <EnvironmentChip key={env.key} env={env} />
                    ))}
                  </dd>
                </div>
                <div>
                  <dt>Teams</dt>
                  <dd>{blueprint.teams.length === 0 ? 'None' : joinList(blueprint.teams.map((team) => team.name))}</dd>
                </div>
                <div>
                  <dt>Roles</dt>
                  <dd>{blueprint.roles.length === 0 ? 'None' : joinList(blueprint.roles.map((role) => role.name))}</dd>
                </div>
              </dl>

              <div className="blueprint-footer">
                <span className="muted">
                  {used === null ? '' : used === 0 ? 'Not used yet. ' : `Used by ${plural(used, 'project')}. `}
                  Version {blueprint.version}, saved {formatDate(blueprint.updatedAt)}.
                </span>
                <span className="blueprint-actions">
                  <Button size="small" onPress={() => navigate(paths.newProject(blueprint.key))}>
                    Create project
                  </Button>
                  <Button size="small" onPress={() => navigate(paths.editBlueprint(blueprint.key))}>
                    Edit
                  </Button>
                </span>
              </div>
            </article>
          );
        })}
      </div>

      {terraformFor && (
        <TerraformDialog
          title={`${terraformFor.name} as Terraform`}
          fileName={`${terraformFor.key}-example.tf`}
          hcl={toTerraform(buildPlan(terraformFor, { blueprintKey: terraformFor.key, name: 'Example project', key: 'example-project' }))}
          onClose={() => setTerraformFor(null)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          confirmLabel="Delete blueprint"
          onConfirm={() => void remove(deleting)}
          onCancel={() => setDeleting(null)}
        >
          <p>Nobody will be able to create projects from this blueprint any more.</p>
          {deletingUse > 0 ? (
            <p>
              {plural(deletingUse, 'project')} {deletingUse === 1 ? 'was' : 'were'} created from it. {deletingUse === 1 ? 'It stays' : 'They stay'}{' '}
              exactly as {deletingUse === 1 ? 'it is' : 'they are'}, with {deletingUse === 1 ? 'its' : 'their'} teams and roles, but will no longer
              be checked against a blueprint.
            </p>
          ) : (
            <p>No projects were created from it, so nothing else changes.</p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
