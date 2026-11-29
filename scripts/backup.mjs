import { Client, types } from 'pg';
types.setTypeParser(1114, (value) => value);
import { config } from 'dotenv';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
config({ quiet: true });
export const TABLES = [
  'Configuration',
  'User',
  'Session',
  'Division',
  'CostObject',
  'Stage',
  'CostArticle',
  'BaseType',
  'Period',
  'AllocationRule',
  'RuleTarget',
  'CostEntry',
  'Production',
  'OpeningBalance',
  'BaseValue',
  'Calculation',
  'CalculationDependency',
  'Approval',
  'ImportBatch',
  'AuditEvent',
];
const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
const migrations = async (client) =>
  (
    await client.query(
      'SELECT migration_name, checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    )
  ).rows;
export async function backup(url, file) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tables = {};
    for (const table of TABLES) {
      const result = await client.query(
        'SELECT * FROM ' +
          quote(table) +
          (table === 'CostEntry' ? ' ORDER BY "correctionOfId" NULLS FIRST, id' : ''),
      );
      tables[table] = result.rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => [k, Buffer.isBuffer(v) ? { byteaHex: v.toString('hex') } : v]),
        ),
      );
    }
    const document = {
      format: 'alrosa-costing-backup/1',
      createdAt: new Date().toISOString(),
      migrations: await migrations(client),
      tables,
    };
    await client.query('COMMIT');
    mkdirSync(dirname(resolve(file)), { recursive: true });
    writeFileSync(file, JSON.stringify(document), { mode: 0o600 });
    return Object.fromEntries(TABLES.map((t) => [t, tables[t].length]));
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    await client.end();
  }
}
export async function restore(url, file) {
  const document = JSON.parse(readFileSync(file, 'utf8'));
  if (
    document.format !== 'alrosa-costing-backup/1' ||
    JSON.stringify(Object.keys(document.tables).sort()) !== JSON.stringify([...TABLES].sort())
  )
    throw new Error('Unsupported backup format or table set.');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    if (JSON.stringify(await migrations(client)) !== JSON.stringify(document.migrations))
      throw new Error('Apply the exact application migrations before restore.');
    for (const table of TABLES) {
      const count = await client.query('SELECT count(*) AS count FROM ' + quote(table));
      if (count.rows[0].count !== '0')
        throw new Error('Restore requires an empty migrated database. Nothing has been removed.');
    }
    for (const table of TABLES) {
      const metadata = await client.query(
        'SELECT column_name, data_type FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2',
        ['public', table],
      );
      const allowed = new Set(metadata.rows.map((r) => r.column_name));
      const jsonColumns = new Set(
        metadata.rows.filter((r) => ['json', 'jsonb'].includes(r.data_type)).map((r) => r.column_name),
      );
      if (!Array.isArray(document.tables[table])) throw new Error('Invalid table data.');
      for (const row of document.tables[table]) {
        const columns = Object.keys(row);
        if (!columns.length || columns.some((c) => !allowed.has(c)))
          throw new Error('Unexpected column in backup.');
        const values = columns.map((c) =>
          table === 'ImportBatch' && c === 'content'
            ? Buffer.from(row[c].byteaHex, 'hex')
            : jsonColumns.has(c)
              ? JSON.stringify(row[c])
              : row[c],
        );
        const query =
          'INSERT INTO ' +
          quote(table) +
          '(' +
          columns.map(quote).join(',') +
          ') VALUES (' +
          values.map((_, i) => '$' + (i + 1)).join(',') +
          ')';
        await client.query(query, values);
      }
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    await client.end();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, file] = process.argv.slice(2);
  if (!process.env.DATABASE_URL || !file || !['backup', 'restore'].includes(command))
    throw new Error('Usage: node scripts/backup.mjs backup|restore file.json; DATABASE_URL is required.');
  if (command === 'backup') {
    const counts = await backup(process.env.DATABASE_URL, file);
    console.log('Backup created:', file, JSON.stringify(counts));
  } else {
    await restore(process.env.DATABASE_URL, file);
    console.log('Restored into the empty migrated database.');
  }
}
