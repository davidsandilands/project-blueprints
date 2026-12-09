// The API has no sign-in of its own, and in LaunchDarkly mode it acts with a real
// API token. These checks stop other websites from using it through the browser of
// whoever is running the app.

import type { RequestHandler } from 'express';

const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True for the names a browser on this machine uses to reach this machine. */
function isLocalName(hostname: string): boolean {
  return LOCAL_NAMES.has(hostname) || hostname.endsWith('.localhost');
}

/** True when the app listens only on this machine, which is the default. */
export function listensLocally(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/** The name part of a Host header, without the port. */
function hostnameOf(host: string | undefined): string | null {
  if (!host) return null;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null; // Not a web address ("null", for example), so not one of this app's pages.
  }
}

export function guardApi(options: { localOnly: boolean }): RequestHandler {
  return (req, res, next) => {
    // 1. Another site can point its own name at this machine, and its pages would
    //    then look to the browser like this app. So, when the app is local, only
    //    answer to the names this machine goes by.
    if (options.localOnly) {
      const name = hostnameOf(req.get('host'));
      if (name === null || !isLocalName(name)) {
        res.status(403).json({ errors: ['This app only answers to localhost.'] });
        return;
      }
    }

    // 2. A browser names the page a request came from. Changes are only accepted
    //    from this app's own pages. Scripts and curl send no Origin and are let through.
    const origin = req.get('origin');
    if (req.method !== 'GET' && origin !== undefined && hostOf(origin) !== req.get('host')) {
      res.status(403).json({ errors: ['Changes can only be made from this app.'] });
      return;
    }

    next();
  };
}
