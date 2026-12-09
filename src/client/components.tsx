// Pieces shared by more than one screen.

import {
  Alert,
  AlertText,
  Button,
  ButtonGroup,
  Dialog,
  FieldError,
  Heading,
  IconButton,
  Input,
  Label,
  Modal,
  ModalOverlay,
  ProgressBar,
  Text,
  TextField,
  tagStyles,
  toastQueue,
} from '@launchpad-ui/components';
import { Icon, type IconProps } from '@launchpad-ui/icons';
import { type ReactNode, useState } from 'react';

import { capabilityLabel } from '../shared/capabilities';
import { describeStep } from '../shared/planner';
import type { Blueprint, BlueprintEnvironment, PlanStep, ProjectStatus, StepCheck, StepResult } from '../shared/types';

type IconName = NonNullable<IconProps['name']>;

const listFormat = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' });
const dateFormat = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });

export function joinList(items: string[]): string {
  return listFormat.format(items);
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** A short message in the corner of the screen. */
export function notify(status: 'success' | 'error' | 'info', title: string, description?: string): void {
  toastQueue.add({ title, description, status }, { timeout: status === 'error' ? 9000 : 5000 });
}

// ---------------------------------------------------------------------------
// Small display pieces
// ---------------------------------------------------------------------------

type TagVariant = 'default' | 'success' | 'warning' | 'error' | 'info';

export function Tag({ variant = 'default', children }: { variant?: TagVariant; children: ReactNode }) {
  return <span className={tagStyles({ size: 'small', variant, className: 'tag' })}>{children}</span>;
}

const STATUS: Record<ProjectStatus, { label: string; variant: TagVariant }> = {
  following: { label: 'Following', variant: 'success' },
  drifted: { label: 'Drifted', variant: 'warning' },
  unlinked: { label: 'No blueprint', variant: 'default' },
};

export function StatusTag({ status }: { status: ProjectStatus }) {
  const { label, variant } = STATUS[status];
  return <Tag variant={variant}>{label}</Tag>;
}

export function EnvironmentChip({ env }: { env: { name: string; color: string; critical: boolean } }) {
  return (
    <span className="env-chip">
      <span className="env-dot" style={{ backgroundColor: `#${env.color}` }} aria-hidden="true" />
      {env.name}
      {env.critical && <span className="env-critical">Critical</span>}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  back,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="page-header">
      <div className="page-heading">
        {back && (
          <a className="back-link" href={back.href}>
            <Icon name="chevron-left" size="small" />
            {back.label}
          </a>
        )}
        <Heading size="large">{title}</Heading>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Card({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className ? `card ${className}` : 'card'}>
      {(title || actions) && (
        <div className="card-header">
          <div>
            {title && <h2 className="card-title">{title}</h2>}
            {description && <p className="card-description">{description}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Notice({
  status,
  title,
  children,
  actions,
}: {
  status: 'info' | 'warning' | 'error' | 'success' | 'neutral';
  title?: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Alert status={status}>
      {title && <Heading size="small">{title}</Heading>}
      {children && <AlertText>{children}</AlertText>}
      {actions && <ButtonGroup>{actions}</ButtonGroup>}
    </Alert>
  );
}

/** A labelled text input with a hint underneath, which an error replaces. */
export function Field({
  label,
  value,
  onChange,
  description,
  error,
  mono,
  className,
  placeholder,
  ...field
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  description?: ReactNode;
  error?: string | null;
  /** Shows the value in a monospace font, for keys. */
  mono?: boolean;
  className?: string;
  placeholder?: string;
  isDisabled?: boolean;
  isReadOnly?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  inputMode?: 'text' | 'email';
  autoComplete?: string;
}) {
  return (
    <TextField {...field} className={className ? `field ${className}` : 'field'} value={value} onChange={onChange} isInvalid={Boolean(error)}>
      <Label>{label}</Label>
      <Input className={mono ? 'mono' : undefined} placeholder={placeholder} />
      {error ? <FieldError>{error}</FieldError> : description ? <Text slot="description">{description}</Text> : null}
    </TextField>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="loading">
      <ProgressBar isIndeterminate aria-label={label} />
      <span>{label}</span>
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Notice status="error" title="That did not load" actions={<Button onPress={onRetry}>Try again</Button>}>
      {message}
    </Notice>
  );
}

// ---------------------------------------------------------------------------
// The steps of a plan, before, during and after it runs
// ---------------------------------------------------------------------------

export type StepRun = { state: 'running' } | { state: 'done'; result: StepResult } | { state: 'failed'; message: string };

/** preview: nothing has run. running: in progress. stopped: the run ended, in success or failure. */
export type RunPhase = 'preview' | 'running' | 'stopped';

interface StepView {
  icon: IconName | 'spinner';
  tone: 'pending' | 'done' | 'quiet' | 'change' | 'error';
  note: string;
}

function viewStep(check: StepCheck | undefined, run: StepRun | undefined, phase: RunPhase): StepView {
  if (run?.state === 'running') return { icon: 'spinner', tone: 'pending', note: 'Working on it' };
  if (run?.state === 'failed') return { icon: 'alert-rhombus', tone: 'error', note: run.message };
  if (run?.state === 'done') {
    return run.result.outcome === 'unchanged'
      ? { icon: 'check-circle-outline', tone: 'quiet', note: run.result.note }
      : { icon: 'check-circle', tone: 'done', note: run.result.note };
  }
  if (phase === 'running') return { icon: 'circle-dashed', tone: 'pending', note: 'Waiting' };
  if (phase === 'stopped') return { icon: 'circle-dashed', tone: 'pending', note: 'Not run' };

  switch (check?.action) {
    case 'create':
      return { icon: 'circle-dashed', tone: 'pending', note: check.note };
    case 'update':
      return { icon: 'sync', tone: 'change', note: check.note };
    case 'none':
      return { icon: 'check-circle-outline', tone: 'quiet', note: check.note };
    case 'blocked':
      return { icon: 'alert-rhombus', tone: 'error', note: check.note };
    default:
      return { icon: 'circle-dashed', tone: 'pending', note: '' };
  }
}

export function StepList({
  steps,
  checks,
  runs,
  phase,
}: {
  steps: PlanStep[];
  /** What each step would do right now, from the server's dry run. */
  checks?: StepCheck[];
  runs?: Record<string, StepRun>;
  phase: RunPhase;
}) {
  return (
    <ol className="steps">
      {steps.map((step) => {
        const { title, details } = describeStep(step);
        const view = viewStep(
          checks?.find((check) => check.stepId === step.id),
          runs?.[step.id],
          phase,
        );
        return (
          <li key={step.id} className={`step step-${view.tone}`}>
            <span className="step-icon">
              {view.icon === 'spinner' ? <ProgressBar isIndeterminate aria-label="Working" /> : <Icon name={view.icon} size="small" />}
            </span>
            <div className="step-body">
              <span className="step-title">{title}</span>
              {details.map((detail) => (
                <span className="step-detail" key={detail}>
                  {detail}
                </span>
              ))}
            </div>
            {view.note && <span className="step-note">{view.note}</span>}
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// What a blueprint sets, in words
// ---------------------------------------------------------------------------

export function environmentChecks(env: BlueprintEnvironment): string {
  const needs: string[] = [];
  if (env.approvals.required) needs.push(plural(env.approvals.minApprovals, 'approval'));
  if (env.requireComments) needs.push('a comment');
  if (env.confirmChanges) needs.push('confirmation');
  return needs.length === 0 ? 'No extra checks on changes' : `Changes need ${joinList(needs)}`;
}

export function BlueprintSummary({ blueprint }: { blueprint: Blueprint }) {
  const roleName = (key: string): string => blueprint.roles.find((role) => role.key === key)?.name ?? key;
  const { case: keyCase, prefix } = blueprint.flagKeyConvention;
  const convention = [keyCase, prefix ? `prefix "${prefix}"` : null].filter(Boolean).join(', ');

  return (
    <div className="summary">
      <div className="summary-group">
        <h3>Environments</h3>
        <ul>
          {blueprint.environments.map((env) => (
            <li key={env.key}>
              <EnvironmentChip env={env} />
              <span className="muted">{environmentChecks(env)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="summary-group">
        <h3>Teams</h3>
        <ul>
          {blueprint.teams.map((team) => (
            <li key={team.key}>
              <span className="summary-name">
                {team.name}
                {blueprint.creatorTeam === team.key && <Tag variant="info">Creator joins</Tag>}
              </span>
              <span className="muted">
                {team.roles.length === 0 ? 'No roles' : `${joinList(team.roles.map(roleName))} ${team.roles.length === 1 ? 'role' : 'roles'}`}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="summary-group">
        <h3>Roles</h3>
        <ul>
          {blueprint.roles.map((role) => (
            <li key={role.key}>
              <span className="summary-name">{role.name}</span>
              <span className="muted">
                {role.capabilities.length === 0 ? 'Can see the project and nothing more' : role.capabilities.map(capabilityLabel).join('. ')}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {(convention !== '' || blueprint.projectTags.length > 0) && (
        <div className="summary-group">
          <h3>Also set</h3>
          <ul>
            {convention !== '' && (
              <li>
                <span className="summary-name">Flag keys</span>
                <span className="muted">Must follow {convention}</span>
              </li>
            )}
            {blueprint.projectTags.length > 0 && (
              <li>
                <span className="summary-name">Tags</span>
                <span className="muted">{blueprint.projectTags.join(', ')}</span>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

export function TerraformDialog({
  title,
  hcl,
  fileName,
  onClose,
}: {
  title: string;
  hcl: string;
  fileName: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(hcl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      notify('error', 'Could not copy', 'Select the text and copy it instead.');
    }
  };

  const download = (): void => {
    const url = URL.createObjectURL(new Blob([hcl], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ModalOverlay
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal size="large">
        <Dialog>
          <div slot="header">
            <Heading slot="title">{title}</Heading>
            <IconButton aria-label="Close" icon="cancel" variant="minimal" size="small" onPress={onClose} />
            <Text slot="subtitle">
              The same resources this app creates through the API, written for the LaunchDarkly Terraform provider. It is an export: this app
              never runs Terraform.
            </Text>
          </div>
          <div slot="body">
            <pre className="code-block" tabIndex={0}>
              <code>{hcl}</code>
            </pre>
          </div>
          <div slot="footer">
            <Button onPress={download}>Download {fileName}</Button>
            <Button variant="primary" onPress={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ModalOverlay
      isOpen
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <Modal size="small">
        <Dialog role="alertdialog">
          <div slot="header">
            <Heading slot="title">{title}</Heading>
          </div>
          <div slot="body" className="dialog-text">
            {children}
          </div>
          <div slot="footer">
            <Button onPress={onCancel}>Cancel</Button>
            <Button variant="destructive" onPress={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
