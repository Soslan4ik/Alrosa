import EmbeddedPostgres from 'embedded-postgres';
import { browserCheck } from './browser-check.mjs';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
const run = (command, args, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', env });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(command + ' exited with ' + code)),
    );
  });
let server;
try {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    mkdirSync('.local', { recursive: true });
    const databaseDir = mkdtempSync(resolve('.local/api-test-'));
    const probe = createServer();
    await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    const password = randomBytes(24).toString('hex');
    server = new EmbeddedPostgres({
      databaseDir,
      port,
      user: 'alrosa',
      password,
      persistent: false,
      authMethod: 'scram-sha-256',
      postgresFlags: ['-h', '127.0.0.1'],
      initdbFlags: ['--encoding=UTF8', '--locale=C'],
      onLog: () => {},
      onError: () => {},
    });
    await server.initialise();
    await server.start();
    await server.createDatabase('alrosa_test');
    url = 'postgresql://alrosa:' + password + '@127.0.0.1:' + port + '/alrosa_test';
  }
  if (!/^\/?[a-z0-9_]*_test[a-z0-9_]*$/i.test(new URL(url).pathname))
    throw new Error('TEST_DATABASE_URL must name a dedicated *_test database.');
  const env = {
    ...process.env,
    DATABASE_URL: url,
    TEST_DATABASE_URL: url,
    SESSION_SECRET: randomBytes(48).toString('hex'),
    SEED_PASSWORD: process.env.TEST_SEED_PASSWORD ?? 'AlrosaTest2026!',
  };
  await run('npm', ['run', 'db:migrate'], env);
  await run('npm', ['run', 'db:seed'], env);
  await run(
    'npm',
    ['exec', '--', 'tsx', '--tsconfig', 'apps/api/tsconfig.json', 'scripts/test-fixtures.ts'],
    env,
  );
  if (process.env.TEST_BROWSER === '1') await browserCheck(env);
  else {
    await run('npm', ['run', 'test', '-w', '@alrosa/api'], env);
    await run('node', ['scripts/check-backup.mjs'], env);
  }
} finally {
  if (server) await server.stop();
}
