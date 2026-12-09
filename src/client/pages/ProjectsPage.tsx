// Every project made from a blueprint, and whether it still matches it.

import { Button, IconButton, Menu, MenuItem, MenuTrigger, Popover } from '@launchpad-ui/components';
import { Icon, type IconProps } from '@launchpad-ui/icons';
import { useState } from 'react';

import { buildPlan } from '../../shared/planner';
import { toTerraform } from '../../shared/terraform';
import type { Blueprint, DriftFinding, ProjectReport } from '../../shared/types';
import { api, errorMessages } from '../api';
import { EnvironmentChip, LoadError, Loading, PageHeader, StatusTag, TerraformDialog, joinList, notify, plural } from '../components';
import { type Persona, navigate, paths, useLoad } from '../hooks';

const FINDING_ICON: Record<DriftFinding['kind'], NonNullable<IconProps['name']>> = {
  missing: 'minus-circle',
  changed: 'edit',
  extra: 'add-circle',
};

function summarise(reports: ProjectReport[]): string {
  const count = (status: ProjectReport['status']): number => reports.filter((report) => report.status === status).length;
  const parts = [
    count('following') > 0 ? `${count('following')} following ${count('following') === 1 ? 'its' : 'their'} blueprint` : null,
    count('drifted') > 0 ? `${count('drifted')} drifted` : null,
    count('unlinked') > 0 ? `${count('unlinked')} without a blueprint` : null,
  ].filter((part): part is string => part !== null);
  return `${plural(reports.length, 'project')}: ${joinList(parts)}.`;
}

function ProjectDetails({ report, blueprint }: { report: ProjectReport; blueprint: Blueprint | undefined }) {
  if (report.status === 'unlinked') {
    return (
      <p className="muted">
        This project was created from a blueprint with the key <code>{report.blueprintKey ?? 'unknown'}</code>, which no longer exists. There
        is nothing to compare it with.
      </p>
    );
  }
  if (report.status === 'following') {
    return (
      <p className="muted">
        <Icon name="check-circle" size="small" className="icon-success" /> Matches the {report.blueprintName} blueprint
        {blueprint ? ` (version ${blueprint.version})` : ''}: its environments, teams and roles are all as the blueprint sets them.
      </p>
    );
  }
  return (
    <>
      <p className="details-title">
        {plural(report.findings.length, 'difference')} from the {report.blueprintName} blueprint
      </p>
      <ul className="findings">
        {report.findings.map((finding) => (
          <li key={`${finding.resource}:${finding.key}:${finding.message}`}>
            <Icon name={FINDING_ICON[finding.kind]} size="small" className="icon-warning" />
            {finding.message}
          </li>
        ))}
      </ul>
      <p className="muted">Differences are reported, not corrected. Nothing in the project has been changed.</p>
    </>
  );
}

export function ProjectsPage({ persona, simulator }: { persona: Persona; simulator: boolean }) {
  const projects = useLoad(api.listProjects);
  const blueprints = useLoad(api.listBlueprints);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [terraformFor, setTerraformFor] = useState<string | null>(null);

  const toggle = (key: string): void => {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const blueprintFor = (report: ProjectReport): Blueprint | undefined =>
    blueprints.data?.find((blueprint) => blueprint.key === report.blueprintKey);

  const makeManualChange = async (report: ProjectReport): Promise<void> => {
    try {
      const { change } = await api.makeManualChange(report.project.key);
      if (change === null) {
        notify('info', 'Nothing left to change', `Every kind of manual change has already been made to ${report.project.name}.`);
        return;
      }
      notify('info', `Changed ${report.project.name} by hand`, change);
      setOpen((current) => new Set(current).add(report.project.key));
      await projects.reload();
    } catch (error) {
      notify('error', 'That did not work', errorMessages(error).join(' '));
    }
  };

  const terraformReport = projects.data?.find((report) => report.project.key === terraformFor);
  const terraformBlueprint = terraformReport ? blueprintFor(terraformReport) : undefined;

  const createButton = (
    <Button variant="primary" onPress={() => navigate(paths.newProject())}>
      Create project
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Projects"
        description="Projects created from a blueprint, and whether each one still matches it."
        actions={createButton}
      />

      {projects.error && <LoadError message={projects.error} onRetry={() => void projects.reload()} />}
      {!projects.data && projects.loading && <Loading label="Loading projects" />}

      {projects.data && projects.data.length === 0 && (
        <div className="empty">
          <Icon name="folders" size="large" variant="subtle" />
          <h2>No projects yet</h2>
          <p>Choose a blueprint, give your project a name, and it is set up for you.</p>
          {createButton}
        </div>
      )}

      {projects.data && projects.data.length > 0 && (
        <>
          <p className="list-summary">{summarise(projects.data)}</p>
          <div className="project-list" role="table" aria-label="Projects">
            <div className="project-row project-head" role="row">
              <span role="columnheader" aria-label="Details" />
              <span role="columnheader">Project</span>
              <span role="columnheader">Blueprint</span>
              <span role="columnheader">Environments</span>
              <span role="columnheader">Status</span>
              <span role="columnheader" aria-label="Actions" />
            </div>

            {projects.data.map((report) => {
              const { project } = report;
              const blueprint = blueprintFor(report);
              const isOpen = open.has(project.key);
              const detailsId = `details-${project.key}`;
              return (
                <div className="project" key={project.key} role="rowgroup">
                  <div className="project-row" role="row">
                    <span role="cell">
                      <IconButton
                        aria-label={isOpen ? `Hide details for ${project.name}` : `Show details for ${project.name}`}
                        aria-expanded={isOpen}
                        aria-controls={detailsId}
                        icon={isOpen ? 'chevron-down' : 'chevron-right'}
                        size="small"
                        variant="minimal"
                        onPress={() => toggle(project.key)}
                      />
                    </span>
                    <span className="project-name" role="cell">
                      <strong>{project.name}</strong>
                      <code>{project.key}</code>
                    </span>
                    <span role="cell">
                      {report.blueprintName === null ? (
                        <span className="muted">Deleted</span>
                      ) : persona === 'admin' && report.blueprintKey ? (
                        <a href={paths.editBlueprint(report.blueprintKey)}>{report.blueprintName}</a>
                      ) : (
                        report.blueprintName
                      )}
                    </span>
                    <span className="env-list" role="cell">
                      {project.environments.map((env) => (
                        <EnvironmentChip key={env.key} env={env} />
                      ))}
                    </span>
                    <span className="project-status" role="cell">
                      <StatusTag status={report.status} />
                      {report.status === 'drifted' && !isOpen && (
                        <button type="button" className="link-button" onClick={() => toggle(project.key)}>
                          {plural(report.findings.length, 'difference')}
                        </button>
                      )}
                    </span>
                    <span role="cell">
                      <MenuTrigger>
                        <IconButton aria-label={`Actions for ${project.name}`} icon="more-vert" size="small" variant="minimal" />
                        <Popover placement="bottom end">
                          <Menu
                            onAction={(action) => {
                              if (action === 'terraform') setTerraformFor(project.key);
                              if (action === 'manual-change') void makeManualChange(report);
                            }}
                          >
                            {blueprint && <MenuItem id="terraform">View as Terraform</MenuItem>}
                            {project.url && (
                              <MenuItem id="open" href={project.url} target="_blank" rel="noreferrer">
                                Open in LaunchDarkly
                              </MenuItem>
                            )}
                            {simulator && <MenuItem id="manual-change">Simulate a manual change</MenuItem>}
                          </Menu>
                        </Popover>
                      </MenuTrigger>
                    </span>
                  </div>
                  {isOpen && (
                    <div className="project-details" id={detailsId} role="row">
                      <div role="cell">
                        <ProjectDetails report={report} blueprint={blueprint} />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {terraformReport && terraformBlueprint && (
        <TerraformDialog
          title={`${terraformReport.project.name} as Terraform`}
          fileName={`${terraformReport.project.key}.tf`}
          hcl={toTerraform(
            buildPlan(terraformBlueprint, {
              blueprintKey: terraformBlueprint.key,
              name: terraformReport.project.name,
              key: terraformReport.project.key,
            }),
          )}
          onClose={() => setTerraformFor(null)}
        />
      )}
    </>
  );
}
