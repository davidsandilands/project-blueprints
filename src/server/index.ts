// One process, one port: the API under /api and the UI everywhere else.

import { createServer } from 'node:http';
import { join, resolve } from 'node:path';

import express from 'express';

import type { Backend } from './backend';
import { loadConfig } from './config';
import { seedDemoProjects } from './demo';
import { guardApi, listensLocally } from './guard';
import { LaunchDarklyBackend } from './launchdarkly';
import { createApi } from './routes';
import { Simulator } from './simulator';
import { BlueprintStore } from './store';

const config = loadConfig();

const store = new BlueprintStore(join(config.dataDir, 'blueprints.json'));

// The only place that chooses a backend. Everything else works through the interface.
const simulator =
  config.backend === 'simulator'
    ? new Simulator({ filePath: join(config.dataDir, 'simulator.json'), delayMs: config.simulatorDelayMs })
    : null;
const backend: Backend = simulator ?? new LaunchDarklyBackend({ token: config.ldToken, baseUrl: config.ldBaseUrl });

if (simulator?.isEmpty()) {
  await seedDemoProjects(simulator, store);
}

const app = express();
const server = createServer(app);

app.use('/api', guardApi({ localOnly: listensLocally(config.host) }));

app.use(express.json({ limit: '1mb' }));
app.use('/api', createApi({ store, backend, simulator }));

if (config.production) {
  const built = resolve('dist/client');
  app.use(express.static(built));
  app.use((_req, res) => res.sendFile(join(built, 'index.html')));
} else {
  // In development Vite serves the UI through this same server, hot reload included.
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: { server } },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

server.listen(config.port, config.host, () => {
  const target = config.backend === 'simulator' ? 'the simulator' : `LaunchDarkly at ${config.ldBaseUrl}`;
  const shown = config.host === '127.0.0.1' ? 'localhost' : config.host;
  console.log(`Project Blueprints is running at http://${shown}:${config.port} against ${target}.`);
});
