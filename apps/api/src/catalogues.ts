import { Database, Tx } from './db';
export async function getCatalogues(tx: Tx | Database) {
  const divisions = await tx.division.findMany({ orderBy: { code: 'asc' } });
  const objects = await tx.costObject.findMany({ include: { division: true }, orderBy: { code: 'asc' } });
  const articles = await tx.costArticle.findMany({ orderBy: { code: 'asc' } });
  const baseTypes = await tx.baseType.findMany({ orderBy: { code: 'asc' } });
  const scope = await tx.stage.findFirst({ orderBy: { position: 'asc' } });
  const rules = await tx.allocationRule.findMany({
    where: { stageId: scope?.id ?? '00000000-0000-0000-0000-000000000000' },
    include: { article: true, baseType: true, targets: { include: { object: true } } },
    orderBy: { code: 'asc' },
  });
  return { divisions, objects, articles, baseTypes, rules };
}
export type Catalogues = Awaited<ReturnType<typeof getCatalogues>>;

export async function storageScope(tx: Tx) {
  const existing = await tx.stage.findFirst({ orderBy: { position: 'asc' } });
  return existing ?? tx.stage.create({ data: { code: 'S1', name: 'Общий расчёт', position: 1 } });
}
