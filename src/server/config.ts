// Settings come from the environment, with a .env file as a convenience.

import { resolve } from 'node:path';

export interface Config {
  /** The address to listen on. This machine only, unless HOST says otherwise. */
  host: string;
  port: number;
  backend: 'simulator' | 'launchdarkly';
  ldToken: string;
  ldBaseUrl: string;
  simulatorDelayMs: number;
  dataDir: string;
  production: boolean;
}

function number(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/** Works out the settings from a set of environment variables. Throws when they do not add up. */
export function readConfig(env: Record<string, string | undefined>): Config {
  const backend = (env.BLUEPRINTS_BACKEND ?? 'simulator').trim().toLowerCase();
  if (backend !== 'simulator' && backend !== 'launchdarkly') {
    throw new Error(`BLUEPRINTS_BACKEND must be "simulator" or "launchdarkly", not "${backend}".`);
  }

  const ldToken = (env.LD_API_TOKEN ?? '').trim();
  if (backend === 'launchdarkly' && ldToken === '') {
    throw new Error('BLUEPRINTS_BACKEND is "launchdarkly", so LD_API_TOKEN must be set. Use a token from a sandbox account.');
  }
  // A 1Password reference points at the token; it is not the token. Only 1Password can follow it.
  if (backend === 'launchdarkly' && ldToken.startsWith('op://')) {
    throw new Error('LD_API_TOKEN is a 1Password reference, so 1Password has to fill it in. Start the app with "npm run dev:op".');
  }

  return {
    host: (env.HOST ?? '').trim() || '127.0.0.1',
    port: number(env.PORT, 5273),
    backend,
    ldToken,
    ldBaseUrl: (env.LD_BASE_URL ?? '').trim() || 'https://app.launchdarkly.com',
    simulatorDelayMs: number(env.SIMULATOR_DELAY_MS, 450),
    dataDir: resolve(env.BLUEPRINTS_DATA_DIR ?? 'data'),
    production: env.NODE_ENV === 'production',
  };
}

export function loadConfig(): Config {
  try {
    // Values already in the environment win over the file, which is what lets
    // 1Password supply the token in place of the reference written in .env.
    process.loadEnvFile();
  } catch {
    // No .env file. That is fine: the defaults run the simulator.
  }
  return readConfig(process.env);
}
