import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { openSync, closeSync } from 'node:fs';
export async function browserCheck(env) {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const log = openSync('.local/e2e-server.log', 'w', 0o600);
  const server = spawn('node', ['apps/api/dist/main.js'], {
    env: { ...env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', log, log],
  });
  const url = 'http://127.0.0.1:' + port;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error('E2E server exited. See .local/e2e-server.log.');
      try {
        ready = (await fetch(url + '/api/v1/health')).ok;
      } catch {}
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (!ready) throw new Error('E2E server did not start. See .local/e2e-server.log.');
    await new Promise((resolve, reject) => {
      const test = spawn('npm', ['exec', '--', 'playwright', 'test'], {
        env: { ...env, E2E_BASE_URL: url },
        stdio: 'inherit',
      });
      test.on('error', reject);
      test.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('Browser tests failed.'))));
    });
  } finally {
    server.kill('SIGTERM');
    await new Promise((resolve) => (server.exitCode !== null ? resolve() : server.once('exit', resolve)));
    closeSync(log);
  }
}
