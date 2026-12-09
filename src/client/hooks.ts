import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { errorMessages } from './api';

// ---------------------------------------------------------------------------
// Routing. The app has four screens, so the address after the # is enough.
// ---------------------------------------------------------------------------

export type Route =
  | { page: 'projects' }
  | { page: 'new-project'; blueprintKey: string | null }
  | { page: 'blueprints' }
  /** `key` is null when creating a blueprint. */
  | { page: 'blueprint-editor'; key: string | null }
  | { page: 'not-found' };

export function parseRoute(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?');
  let parts: string[];
  try {
    parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return { page: 'not-found' };
  }
  const [section, second, third] = parts;

  if (section === undefined) return { page: 'projects' };
  if (section === 'projects') {
    if (parts.length === 1) return { page: 'projects' };
    if (parts.length === 2 && second === 'new') {
      return { page: 'new-project', blueprintKey: new URLSearchParams(query).get('blueprint') };
    }
  }
  if (section === 'blueprints') {
    if (parts.length === 1) return { page: 'blueprints' };
    if (parts.length === 2 && second === 'new') return { page: 'blueprint-editor', key: null };
    if (parts.length === 3 && second === 'edit' && third) return { page: 'blueprint-editor', key: third };
  }
  return { page: 'not-found' };
}

export const paths = {
  projects: '#/projects',
  newProject: (blueprintKey?: string) => (blueprintKey ? `#/projects/new?blueprint=${encodeURIComponent(blueprintKey)}` : '#/projects/new'),
  blueprints: '#/blueprints',
  newBlueprint: '#/blueprints/new',
  editBlueprint: (key: string) => `#/blueprints/edit/${encodeURIComponent(key)}`,
};

export function navigate(to: string): void {
  window.location.hash = to;
}

function onHashChange(callback: () => void): () => void {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  return useMemo(() => parseRoute(hash), [hash]);
}

// ---------------------------------------------------------------------------
// Loading data
// ---------------------------------------------------------------------------

export interface Loaded<T> {
  data: T | undefined;
  /** Set when the latest attempt failed. Earlier data is kept. */
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
}

/** Calls `load` once on mount and again on `reload`. Pass a function that does not change between renders. */
export function useLoad<T>(load: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<{ data: T | undefined; error: string | null; loading: boolean }>({
    data: undefined,
    error: null,
    loading: true,
  });
  // Only the most recent request may set state, so a slow answer never overwrites a newer one.
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setState((current) => ({ ...current, loading: true }));
    try {
      const data = await load();
      if (request === latest.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (request === latest.current) {
        setState((current) => ({ ...current, error: errorMessages(error).join(' '), loading: false }));
      }
    }
  }, [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { ...state, reload };
}

// ---------------------------------------------------------------------------
// Who is looking. The product would know this from the signed-in member; the
// prototype lets you switch, so one person can show both sides.
// ---------------------------------------------------------------------------

export type Persona = 'admin' | 'developer';

const PERSONA_KEY = 'project-blueprints.persona';

export function usePersona(): [Persona, (persona: Persona) => void] {
  const [persona, setPersona] = useState<Persona>(() => {
    try {
      return window.localStorage.getItem(PERSONA_KEY) === 'developer' ? 'developer' : 'admin';
    } catch {
      return 'admin';
    }
  });

  const change = useCallback((next: Persona) => {
    setPersona(next);
    try {
      window.localStorage.setItem(PERSONA_KEY, next);
    } catch {
      // Private browsing. The choice just will not survive a reload.
    }
  }, []);

  return [persona, change];
}
