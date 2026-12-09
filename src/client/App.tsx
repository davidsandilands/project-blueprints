// The shell: navigation on the left, one screen on the right.

import { Button, ToastRegion, ToggleButton, ToggleButtonGroup } from '@launchpad-ui/components';
import { Icon, type IconProps } from '@launchpad-ui/icons';
import { type ReactNode, useEffect, useState } from 'react';

import { api, errorMessages } from './api';
import { ConfirmDialog, Tag, notify } from './components';
import { type Route, navigate, paths, useLoad, usePersona, useRoute } from './hooks';
import { BlueprintEditorPage } from './pages/BlueprintEditorPage';
import { BlueprintsPage } from './pages/BlueprintsPage';
import { NewProjectPage } from './pages/NewProjectPage';
import { ProjectsPage } from './pages/ProjectsPage';

const TITLES: Record<Route['page'], string> = {
  projects: 'Projects',
  'new-project': 'Create project',
  blueprints: 'Blueprints',
  'blueprint-editor': 'Blueprint',
  'not-found': 'Not found',
};

function AdminOnly({ onSwitch }: { onSwitch: () => void }) {
  return (
    <div className="empty">
      <Icon name="lock" size="large" variant="subtle" />
      <h2>Only platform admins manage blueprints</h2>
      <p>You can create projects from the blueprints on offer, but not change what they set up.</p>
      <div className="form-actions">
        <Button variant="primary" onPress={() => navigate(paths.projects)}>
          Go to projects
        </Button>
        <Button onPress={onSwitch}>View as a platform admin</Button>
      </div>
    </div>
  );
}

export function App() {
  const route = useRoute();
  const [persona, setPersona] = usePersona();
  const backend = useLoad(api.getBackend);
  // Raised to make the screen on show load its data again.
  const [generation, setGeneration] = useState(0);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const admin = persona === 'admin';
  const simulator = backend.data?.kind === 'simulator';

  useEffect(() => {
    document.title = `${TITLES[route.page]} | Project Blueprints`;
  }, [route.page]);

  const reset = async (): Promise<void> => {
    setConfirmingReset(false);
    try {
      await api.resetSimulator();
      setGeneration((current) => current + 1);
      notify('success', 'Simulator reset', 'The example projects are back as they started.');
    } catch (error) {
      notify('error', 'The simulator was not reset', errorMessages(error).join(' '));
    }
  };

  const links: { href: string; label: string; icon: NonNullable<IconProps['name']>; current: boolean }[] = [
    { href: paths.projects, label: 'Projects', icon: 'folders', current: route.page === 'projects' || route.page === 'new-project' },
  ];
  if (admin) {
    links.push({
      href: paths.blueprints,
      label: 'Blueprints',
      icon: 'layout-structured',
      current: route.page === 'blueprints' || route.page === 'blueprint-editor',
    });
  }

  let screen: ReactNode;
  switch (route.page) {
    case 'projects':
      screen = <ProjectsPage key={generation} persona={persona} simulator={simulator} />;
      break;
    case 'new-project':
      screen = <NewProjectPage key={generation} persona={persona} simulator={simulator} initialBlueprintKey={route.blueprintKey} />;
      break;
    case 'blueprints':
      screen = admin ? <BlueprintsPage key={generation} /> : <AdminOnly onSwitch={() => setPersona('admin')} />;
      break;
    case 'blueprint-editor':
      screen = admin ? (
        <BlueprintEditorPage key={`${generation}:${route.key ?? ''}`} blueprintKey={route.key} />
      ) : (
        <AdminOnly onSwitch={() => setPersona('admin')} />
      );
      break;
    case 'not-found':
      screen = (
        <div className="empty">
          <h2>There is nothing at this address</h2>
          <Button variant="primary" onPress={() => navigate(paths.projects)}>
            Go to projects
          </Button>
        </div>
      );
      break;
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          {/* The official lockup. Both dimensions are set to keep its 6.456:1 shape. */}
          <img src="/logo-ld-black.png" alt="LaunchDarkly" width={155} height={24} />
          <span className="brand-product">
            Project Blueprints
            <Tag>Prototype</Tag>
          </span>
        </div>

        <nav className="nav" aria-label="Main">
          {links.map((link) => (
            <a key={link.href} href={link.href} aria-current={link.current ? 'page' : undefined}>
              <Icon name={link.icon} size="small" />
              {link.label}
            </a>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-block">
            <span className="sidebar-label" id="persona-label">
              Viewing as
            </span>
            <ToggleButtonGroup
              aria-labelledby="persona-label"
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[persona]}
              onSelectionChange={(keys) => {
                const [next] = [...keys];
                if (next === 'admin' || next === 'developer') setPersona(next);
              }}
            >
              <ToggleButton id="admin" size="small">
                Platform admin
              </ToggleButton>
              <ToggleButton id="developer" size="small">
                Developer
              </ToggleButton>
            </ToggleButtonGroup>
            <span className="sidebar-note">
              {admin ? 'Defines blueprints and sees every project.' : 'Creates projects from the blueprints on offer.'}
            </span>
          </div>

          <div className="sidebar-block">
            <span className="sidebar-label">Connected to</span>
            {backend.data ? (
              <>
                <span className="backend-name">
                  <Icon name={simulator ? 'sandbox' : 'plug-connect'} size="small" />
                  {backend.data.label}
                </span>
                <span className="sidebar-note">{backend.data.detail}</span>
                {simulator && (
                  <Button size="small" onPress={() => setConfirmingReset(true)}>
                    Reset simulator
                  </Button>
                )}
              </>
            ) : (
              <span className="sidebar-note">{backend.error ?? 'Checking'}</span>
            )}
          </div>
        </div>
      </aside>

      <main className="main">{screen}</main>

      <ToastRegion />

      {confirmingReset && (
        <ConfirmDialog
          title="Reset the simulator?"
          confirmLabel="Reset simulator"
          onConfirm={() => void reset()}
          onCancel={() => setConfirmingReset(false)}
        >
          <p>This removes every simulated project, team and role, then puts back the three example projects.</p>
          <p>Your blueprints are kept.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
