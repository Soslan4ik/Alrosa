import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from './generated/prisma/client';
import { config } from 'dotenv';
import { resolve } from 'node:path';
config({ path: resolve(__dirname, '../../../.env'), quiet: true });
export type Tx = Prisma.TransactionClient;
export const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
@Injectable()
export class Database extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({
        connectionString:
          process.env.DATABASE_URL ?? 'postgresql://alrosa:alrosa_local_only@127.0.0.1:5432/alrosa',
      }),
    });
  }
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
  async atomic<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.$transaction(fn, { isolationLevel: 'Serializable', timeout: 20000 });
      } catch (e) {
        if (attempt >= 2 || !(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2034')
          throw e;
      }
    }
  }
}
export async function lockConfig(tx: Tx): Promise<number> {
  const config = await tx.configuration.upsert({
    where: { id: 1 },
    create: { id: 1 },
    update: { revision: { increment: 0 } },
  });
  return config.revision;
}
export async function audit(
  tx: Tx,
  actorId: string,
  action: string,
  entityId: string,
  details: unknown,
): Promise<void> {
  await tx.auditEvent.create({ data: { actorId, action, entityId, details: json(details) } });
}
