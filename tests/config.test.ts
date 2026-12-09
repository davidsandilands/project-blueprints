import { describe, expect, it } from 'vitest';

import { readConfig } from '../src/server/config';

describe('readConfig', () => {
  it('runs the simulator on this machine when nothing is set', () => {
    expect(readConfig({})).toMatchObject({
      backend: 'simulator',
      host: '127.0.0.1',
      port: 5273,
      ldBaseUrl: 'https://app.launchdarkly.com',
      production: false,
    });
  });

  it('needs a token before it will talk to LaunchDarkly', () => {
    expect(() => readConfig({ BLUEPRINTS_BACKEND: 'launchdarkly' })).toThrow(/LD_API_TOKEN must be set/);
    expect(readConfig({ BLUEPRINTS_BACKEND: 'launchdarkly', LD_API_TOKEN: ' made-up-token ' }).ldToken).toBe('made-up-token');
  });

  it('refuses a 1Password reference that nothing has filled in', () => {
    expect(() => readConfig({ BLUEPRINTS_BACKEND: 'launchdarkly', LD_API_TOKEN: 'op://Vault/Item/Field' })).toThrow(/npm run dev:op/);
  });

  it('does not mind an unfilled reference while running the simulator', () => {
    expect(readConfig({ LD_API_TOKEN: 'op://Vault/Item/Field' }).backend).toBe('simulator');
  });

  it('refuses a backend it does not know', () => {
    expect(() => readConfig({ BLUEPRINTS_BACKEND: 'terraform' })).toThrow(/must be "simulator" or "launchdarkly"/);
  });
});
