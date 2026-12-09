// Self-service: choose a blueprint, name the project, and watch it get set up.
// The name, the key and who is asking are the only things a person may decide.

import { Button, LinkButton, Radio, RadioGroup } from '@launchpad-ui/components';
import { Icon } from '@launchpad-ui/icons';
import { type FormEvent, useEffect, useState } from 'react';

import { slugify } from '../../shared/naming';
import { buildPlan } from '../../shared/planner';
import { toTerraform } from '../../shared/terraform';
import type { Blueprint, Plan, ProjectRequest, RunEvent, StepCheck } from '../../shared/types';
import { checkProjectRequest } from '../../shared/validate';
import { api, errorMessages } from '../api';
import {
  BlueprintSummary,
  Card,
  Field,
  LoadError,
  Loading,
  Notice,
  PageHeader,
  StepList,
  type StepRun,
  Tag,
  TerraformDialog,
  plural,
} from '../components';
import { type Persona, navigate, paths, useLoad } from '../hooks';

type Phase = 'idle' | 'running' | 'succeeded' | 'failed';

interface Run {
  blueprint: Blueprint;
  request: ProjectRequest;
  plan: Plan;
  steps: Record<string, StepRun>;
  projectUrl?: string;
  message?: string;
}

const INTERRUPTED = 'The connection closed before the project was finished. Create it again to carry on from where it stopped.';

function outcomeSummary(run: Run): string {
  const results = Object.values(run.steps).flatMap((step) => (step.state === 'done' ? [step.result.outcome] : []));
  const made = results.filter((outcome) => outcome !== 'unchanged').length;
  const kept = results.length - made;
  const parts = [`${plural(made, 'step')} made changes`];
  if (kept > 0) parts.push(`${kept} found everything already in place`);
  return `${parts.join(' and ')}.`;
}

export function NewProjectPage({
  persona,
  simulator,
  initialBlueprintKey,
}: {
  persona: Persona;
  simulator: boolean;
  initialBlueprintKey: string | null;
}) {
  const blueprints = useLoad(api.listBlueprints);
  const [chosenKey, setChosenKey] = useState<string | null>(initialBlueprintKey);
  const [name, setName] = useState('');
  // Null while the key follows the name. A string once the person has typed their own.
  const [customKey, setCustomKey] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [run, setRun] = useState<Run | null>(null);
  const [preflight, setPreflight] = useState<{ signature: string; checks: StepCheck[] } | null>(null);
  const [showTerraform, setShowTerraform] = useState(false);

  const list = blueprints.data ?? [];
  const blueprint = list.find((b) => b.key === chosenKey) ?? list.find((b) => b.isDefault) ?? list[0];
  const key = customKey ?? slugify(name);
  const requesterEmail = blueprint?.creatorTeam ? email.trim() : '';

  const request: ProjectRequest | null = blueprint
    ? { blueprintKey: blueprint.key, name: name.trim(), key, ...(requesterEmail ? { requesterEmail } : {}) }
    : null;
  const problems = request ? checkProjectRequest(request) : {};
  const valid = request !== null && Object.keys(problems).length === 0;
  // Everything the request is built from, so a dry run can be matched to the form it was for.
  const signature = blueprint ? [blueprint.key, blueprint.version, name.trim(), key, requesterEmail].join('\n') : '';

  // Ask the server what creating this project would do right now, a moment after typing stops.
  useEffect(() => {
    if (!request || !valid || phase !== 'idle') return;
    let current = true;
    const timer = window.setTimeout(() => {
      api.checkPlan(request).then(
        (result) => {
          if (current) setPreflight({ signature, checks: result.checks });
        },
        () => {
          // The dry run is a courtesy. Creating the project reports any real problem.
        },
      );
    }, 300);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
    // `signature` stands for `request`, which is a new object on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, valid, phase]);

  const checks = valid && preflight?.signature === signature ? preflight.checks : undefined;
  const blocked = checks?.find((check) => check.action === 'blocked');
  // Creating a project twice is safe, but worth saying, in case the name was chosen by accident.
  const alreadyExists = checks?.some((check) => check.stepId === `project:${key}` && check.action === 'none') ?? false;

  const start = async (target: { blueprint: Blueprint; request: ProjectRequest }): Promise<void> => {
    const plan = buildPlan(target.blueprint, target.request);
    // A fresh run each time, so nothing from an earlier attempt is left showing.
    setRun({ blueprint: target.blueprint, request: target.request, plan, steps: {} });
    setPhase('running');

    const outcome: { finished?: Extract<RunEvent, { type: 'finished' }> } = {};
    try {
      await api.createProject(target.request, (event) => {
        if (event.type === 'finished') {
          outcome.finished = event;
          return;
        }
        const step: StepRun =
          event.state === 'running'
            ? { state: 'running' }
            : event.state === 'done'
              ? { state: 'done', result: event.result }
              : { state: 'failed', message: event.message };
        setRun((current) => current && { ...current, steps: { ...current.steps, [event.stepId]: step } });
      });
    } catch (error) {
      setRun((current) => current && { ...current, message: errorMessages(error).join(' ') });
      setPhase('failed');
      return;
    }

    const { finished } = outcome;
    if (finished?.ok) {
      setRun((current) => current && { ...current, projectUrl: finished.projectUrl });
      setPhase('succeeded');
    } else {
      setRun((current) => current && { ...current, message: finished?.message ?? INTERRUPTED });
      setPhase('failed');
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setAttempted(true);
    if (blueprint && request && valid && !blocked) void start({ blueprint, request });
  };

  const startAgain = (): void => {
    setName('');
    setCustomKey(null);
    setAttempted(false);
    setPreflight(null);
    setRun(null);
    setPhase('idle');
  };

  const header = (
    <PageHeader
      title="Create project"
      description="Choose a blueprint and name your project. The blueprint sets up everything else."
      back={{ href: paths.projects, label: 'Projects' }}
    />
  );

  if (!blueprints.data) {
    return (
      <>
        {header}
        {blueprints.error ? <LoadError message={blueprints.error} onRetry={() => void blueprints.reload()} /> : <Loading label="Loading blueprints" />}
      </>
    );
  }

  if (!blueprint) {
    return (
      <>
        {header}
        <div className="empty">
          <Icon name="layout-structured" size="large" variant="subtle" />
          <h2>There are no blueprints yet</h2>
          <p>Projects are created from blueprints, so a platform admin needs to add one first.</p>
          {persona === 'admin' && (
            <Button variant="primary" onPress={() => navigate(paths.newBlueprint)}>
              Create blueprint
            </Button>
          )}
        </div>
      </>
    );
  }

  const shown = run?.blueprint ?? blueprint;
  const creatorTeam = blueprint.teams.find((team) => team.key === blueprint.creatorTeam);
  // Before anything is typed, the steps are shown with stand-in names.
  const preview = buildPlan(blueprint, {
    blueprintKey: blueprint.key,
    name: name.trim() || 'Your project',
    key: key || 'your-project',
    ...(requesterEmail ? { requesterEmail } : {}),
  });

  return (
    <>
      {header}
      <div className="split">
        <div className="split-main">
          {phase === 'idle' || !run ? (
            <form className="stack" onSubmit={submit} noValidate>
              <Card title="Blueprint" description="Each blueprint is a standard setup your platform team has approved.">
                <RadioGroup aria-label="Blueprint" className="options" value={blueprint.key} onChange={setChosenKey}>
                  {list.map((option) => (
                    <Radio key={option.key} value={option.key} className="option">
                      <span className="option-body">
                        <span className="option-title">
                          {option.name}
                          {option.isDefault && <Tag>Default</Tag>}
                        </span>
                        {option.description && <span className="option-description">{option.description}</span>}
                        <span className="option-meta">
                          {plural(option.environments.length, 'environment')}, {plural(option.teams.length, 'team')},{' '}
                          {plural(option.roles.length, 'role')}
                        </span>
                      </span>
                    </Radio>
                  ))}
                </RadioGroup>
              </Card>

              <Card title="Your project" description="These are the only things you choose.">
                <div className="fields">
                  <Field
                    label="Name"
                    value={name}
                    onChange={setName}
                    placeholder="Checkout"
                    autoFocus
                    error={attempted ? problems.name : null}
                  />
                  <Field
                    label="Key"
                    value={key}
                    onChange={(value) => setCustomKey(value.toLowerCase().replace(/\s+/g, '-'))}
                    mono
                    error={blocked?.note ?? (attempted || (customKey !== null && customKey !== '') ? problems.key : null)}
                    description={
                      alreadyExists
                        ? 'A project with this key already exists and follows this blueprint. Creating it again only fills in anything that is missing.'
                        : 'Used in code and in web addresses. It cannot be changed later.'
                    }
                  />
                  {creatorTeam && (
                    <Field
                      label="Your email (optional)"
                      value={email}
                      onChange={setEmail}
                      inputMode="email"
                      autoComplete="email"
                      error={attempted ? problems.requesterEmail : null}
                      description={
                        simulator
                          ? `Adds you to the ${creatorTeam.name} team. The simulator accepts any address.`
                          : `Adds you to the ${creatorTeam.name} team. It has to be the address of a member of the LaunchDarkly account.`
                      }
                    />
                  )}
                </div>
              </Card>

              <Card
                title="What happens when you create it"
                description="Each step creates what is missing and leaves alone what is already right, so it is safe to run again."
              >
                <StepList steps={preview.steps} checks={checks} phase="preview" />
              </Card>

              <div className="form-actions">
                <Button type="submit" variant="primary" isDisabled={Boolean(blocked)}>
                  Create project
                </Button>
                <Button onPress={() => navigate(paths.projects)}>Cancel</Button>
              </div>
            </form>
          ) : (
            <div className="stack">
              {/* The outcome goes above the steps, so it is in view however long the list is. */}
              {phase === 'succeeded' && (
                <Notice status="success" title={`${run.request.name} is ready`}>
                  {outcomeSummary(run)} The project now follows the {run.blueprint.name} blueprint.
                </Notice>
              )}
              {phase === 'failed' && (
                <Notice status="error" title={`${run.request.name} was not finished`}>
                  {run.message}
                </Notice>
              )}

              {phase === 'succeeded' && (
                <div className="form-actions">
                  <Button variant="primary" onPress={() => navigate(paths.projects)}>
                    View projects
                  </Button>
                  {run.projectUrl && (
                    <LinkButton href={run.projectUrl} target="_blank" rel="noreferrer">
                      Open in LaunchDarkly
                    </LinkButton>
                  )}
                  <Button onPress={() => setShowTerraform(true)}>View as Terraform</Button>
                  <Button variant="minimal" onPress={startAgain}>
                    Create another
                  </Button>
                </div>
              )}
              {phase === 'failed' && (
                <div className="form-actions">
                  <Button variant="primary" onPress={() => void start(run)}>
                    Try again
                  </Button>
                  <Button
                    onPress={() => {
                      setRun(null);
                      setPhase('idle');
                    }}
                  >
                    Change the details
                  </Button>
                </div>
              )}

              <Card
                title={phase === 'running' ? `Creating ${run.request.name}` : 'What was done'}
                description={`From the ${run.blueprint.name} blueprint, with the key ${run.request.key}.`}
              >
                <StepList steps={run.plan.steps} runs={run.steps} phase={phase === 'running' ? 'running' : 'stopped'} />
              </Card>
            </div>
          )}
        </div>

        <aside className="split-side">
          <Card className="locked">
            <div className="locked-header">
              <span className="locked-icon">
                <Icon name="lock" size="small" />
              </span>
              <div>
                <h2 className="card-title">Set by the blueprint</h2>
                <p className="card-description">Every {shown.name} project gets this setup. None of it can be changed here.</p>
              </div>
            </div>
            <BlueprintSummary blueprint={shown} />
            {persona === 'admin' ? (
              <a href={paths.editBlueprint(shown.key)}>Edit this blueprint</a>
            ) : (
              <p className="muted">Need something different? Ask a platform admin to change this blueprint or add another.</p>
            )}
          </Card>
        </aside>
      </div>

      {showTerraform && run && (
        <TerraformDialog
          title={`${run.request.name} as Terraform`}
          fileName={`${run.request.key}.tf`}
          hcl={toTerraform(run.plan)}
          onClose={() => setShowTerraform(false)}
        />
      )}
    </>
  );
}
