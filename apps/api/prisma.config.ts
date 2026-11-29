import { config } from 'dotenv';
import { resolve } from 'node:path';
import { defineConfig } from 'prisma/config';
config({ path: resolve(__dirname, '../../.env'), quiet: true });
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://alrosa:alrosa_local_only@127.0.0.1:5432/alrosa',
  },
});
