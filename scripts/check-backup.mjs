import { Client } from 'pg';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { config } from 'dotenv';
import { calculate, ALGORITHM_VERSION } from '../packages/core/dist/index.js';
import { backup, restore, TABLES } from './backup.mjs';
config({ quiet: true });
const source = process.env.DATABASE_URL;
if (!source) throw new Error('DATABASE_URL is required.');
const targetUrl = new URL(source);
const database = 'alrosa_restore_test_' + Date.now();
targetUrl.pathname = '/' + database;
const admin = new Client({ connectionString: source });
await admin.connect();
mkdirSync('.local', { recursive: true });
const folder = mkdtempSync(resolve('.local/restore-check-'));
const file = resolve(folder, 'backup.json');
let created = false;
try {
  const counts = await backup(source, file);
  const captured = JSON.parse(readFileSync(file, 'utf8')).tables;
  const normalize = (rows) =>
    JSON.parse(
      JSON.stringify(
        rows.map((row) =>
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
              key,
              Buffer.isBuffer(value) ? { byteaHex: value.toString('hex') } : value,
            ]),
          ),
        ),
      ),
    ).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  await admin.query('CREATE DATABASE "' + database + '"');
  created = true;
  await new Promise((resolve, reject) => {
    const child = spawn('npm', ['run', 'db:migrate'], {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: targetUrl.toString() },
    });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('Migration failed'))));
  });
  await restore(targetUrl.toString(), file);
  const target = new Client({ connectionString: targetUrl.toString() });
  await target.connect();
  try {
    for (const table of TABLES) {
      const result = await target.query('SELECT count(*) AS count FROM "' + table + '"');
      if (Number(result.rows[0].count) !== counts[table]) throw new Error('Row count mismatch: ' + table);
      const restored = (await target.query('SELECT * FROM \"' + table + '\"')).rows;
      if (!isDeepStrictEqual(normalize(restored), normalize(captured[table])))
        throw new Error('Restored column values differ: ' + table);
    }
    const rows = (await target.query('SELECT snapshot, result, \"algorithmVersion\" FROM "Calculation"'))
      .rows;
    const supported = rows.filter((row) => row.algorithmVersion === ALGORITHM_VERSION);
    for (const row of supported)
      if (!isDeepStrictEqual(calculate(row.snapshot), row.result))
        throw new Error('Restored calculation does not reproduce.');
    await restore(targetUrl.toString(), file).then(
      () => {
        throw new Error('Nonempty database was accepted');
      },
      (e) => {
        if (!e.message.includes('empty migrated')) throw e;
      },
    );
    console.log(
      'RESTORE VERIFIED:',
      TABLES.length,
      'tables;',
      supported.length,
      'current calculations reproduced; all columns including timestamps/bytes matched; nonempty target protected.',
    );
  } finally {
    await target.end();
  }
} finally {
  if (created) await admin.query('DROP DATABASE "' + database + '" WITH (FORCE)');
  await admin.end();
  rmSync(folder, { recursive: true, force: true });
}
