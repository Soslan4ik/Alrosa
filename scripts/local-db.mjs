import EmbeddedPostgres from 'embedded-postgres';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';
config({ quiet: true });
const url = new URL(
  process.env.DATABASE_URL ?? 'postgresql://alrosa:alrosa_local_only@127.0.0.1:5432/alrosa',
);
if (!['127.0.0.1', 'localhost'].includes(url.hostname))
  throw new Error('Локальный запуск разрешён только для адреса loopback.');
const databaseDir = resolve('.local/postgres');
mkdirSync(resolve('.local'), { recursive: true });
const server = new EmbeddedPostgres({
  databaseDir,
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  port: Number(url.port || 5432),
  persistent: true,
  authMethod: 'scram-sha-256',
  postgresFlags: ['-h', '127.0.0.1'],
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});
if (!existsSync(resolve(databaseDir, 'PG_VERSION'))) await server.initialise();
await server.start();
const client = server.getPgClient('postgres');
await client.connect();
const database = url.pathname.slice(1);
if (!/^[a-z][a-z0-9_]{0,50}$/.test(database)) throw new Error('Некорректное имя локальной БД.');
const found = await client.query('SELECT 1 FROM pg_database WHERE datname=$1', [database]);
if (!found.rowCount) await server.createDatabase(database);
console.log('Локальная PostgreSQL:', (await client.query('SHOW server_version')).rows[0].server_version);
await client.end();
console.log(`База готова на 127.0.0.1:${url.port || '5432'}. Оставьте этот процесс запущенным.`);
const timer = setInterval(() => {}, 60_000);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  await server.stop();
  process.exit(0);
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
