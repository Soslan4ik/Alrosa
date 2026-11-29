import { isDeepStrictEqual } from 'node:util';
import { ALGORITHM_VERSION, type Snapshot } from '@alrosa/core';
import { Database, Tx } from './db';
import { getCatalogues, type Catalogues } from './catalogues';
const byCode = <T extends { code: string }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
export function referenceProjection(snapshot: Snapshot, refs?: Catalogues) {
  const articleCodes = new Set(snapshot.costs.map((c) => c.articleCode));
  const objectCodes = new Set(snapshot.objects.map((o) => o.code));
  const ruleCodes = new Set(snapshot.rules.map((r) => r.code));
  const baseCodes = new Set(snapshot.rules.map((r) => r.baseCode));
  return {
    objects: byCode(
      refs
        ? refs.objects
            .filter((o) => objectCodes.has(o.code))
            .map((o) => ({ code: o.code, name: o.name, divisionCode: o.division.code }))
        : snapshot.objects,
    ),
    articles: byCode(
      (refs?.articles ?? snapshot.articles)
        .filter((a) => articleCodes.has(a.code))
        .map((a) => ({ code: a.code, name: a.name, component: a.component })),
    ),
    rules: byCode(
      refs
        ? refs.rules
            .filter((r) => ruleCodes.has(r.code))
            .map((r) => ({
              code: r.code,
              name: r.name,
              articleCode: r.article.code,
              baseCode: r.baseType.code,
              objectCodes: r.targets.map((t) => t.object.code).sort(),
            }))
        : snapshot.rules,
    ),
    baseTypes: byCode(
      (refs?.baseTypes ?? snapshot.baseTypes ?? [])
        .filter((b) => baseCodes.has(b.code))
        .map((b) => ({ code: b.code, name: b.name, unit: b.unit })),
    ),
  };
}
export async function isFresh(tx: Tx | Database, id: string, seen = new Set<string>()): Promise<boolean> {
  if (seen.has(id)) return false;
  seen.add(id);
  const c = await tx.calculation.findUnique({
    where: { id },
    include: {
      period: true,
      dependencies: { include: { dependency: { include: { activeApproval: true } } } },
    },
  });
  const config = await tx.configuration.findUnique({ where: { id: 1 } });
  if (
    !c ||
    c.mode !== 'BASIC_V1' ||
    c.algorithmVersion !== ALGORITHM_VERSION ||
    !config ||
    c.sourceRevision !== c.period.revision
  )
    return false;
  if (c.configRevision !== config.revision) {
    const snapshot = c.snapshot as unknown as Snapshot;
    if (
      !isDeepStrictEqual(
        referenceProjection(snapshot),
        referenceProjection(snapshot, await getCatalogues(tx)),
      )
    )
      return false;
  }
  for (const dep of c.dependencies)
    if (!dep.dependency.activeApproval || !(await isFresh(tx, dep.dependencyId, new Set(seen)))) return false;
  return true;
}
