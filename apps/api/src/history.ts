import type { CalculationResult, Component, Snapshot } from '@alrosa/core';
import Decimal from 'decimal.js';
export function displayResult(raw: unknown): CalculationResult {
  const value = raw as CalculationResult;
  if (value.totals.directCosts !== undefined) return value;
  type LegacyRow = Omit<CalculationResult['rows'][number], 'components'> & {
    components: { component: string; current: string }[];
  };
  const rows = (value.rows as unknown as LegacyRow[]).map((row) => ({
    objectCode: row.objectCode,
    completed: row.completed,
    direct: row.direct,
    allocated: row.allocated,
    completedCost: row.completedCost,
    unitCost: row.unitCost,
    components: row.components
      .filter((c) => c.component === 'MATERIALS' || c.component === 'CONVERSION')
      .map((c) => ({ component: c.component as Component, amount: c.current })),
  }));
  return {
    ok: value.ok,
    algorithmVersion: value.algorithmVersion,
    mode: 'BASIC_V1',
    month: value.month,
    rows,
    diagnostics: value.diagnostics,
    allocations: value.allocations.map((a) => ({
      kind: a.kind,
      objectCode: a.objectCode,
      articleCode: a.articleCode,
      component: a.component,
      amount: a.amount,
      sourceIds: a.sourceIds,
      ...(a.ruleCode ? { ruleCode: a.ruleCode } : {}),
      ...(a.baseValue ? { baseValue: a.baseValue } : {}),
    })),
    totals: {
      ownCosts: value.totals.ownCosts,
      finalOutput: value.totals.finalOutput,
      difference: value.totals.difference,
      directCosts: rows.reduce((sum, row) => sum.add(row.direct), new Decimal(0)).toFixed(2),
      allocatedCosts: rows.reduce((sum, row) => sum.add(row.allocated), new Decimal(0)).toFixed(2),
    },
  };
}
export function displaySnapshot(raw: unknown): Snapshot {
  const value = raw as Snapshot;
  return {
    schemaVersion: 2,
    mode: 'BASIC_V1',
    month: value.month,
    objects: value.objects,
    articles: value.articles,
    costs: value.costs.map((c) => ({
      sourceId: c.sourceId,
      ...(c.document !== undefined ? { document: c.document } : {}),
      articleCode: c.articleCode,
      amount: c.amount,
      ...(c.objectCode ? { objectCode: c.objectCode } : {}),
      ...(c.ruleCode ? { ruleCode: c.ruleCode } : {}),
      ...(c.correctionOf ? { correctionOf: c.correctionOf } : {}),
    })),
    rules: value.rules.map((rule) => ({
      code: rule.code,
      name: rule.name,
      articleCode: rule.articleCode,
      baseCode: rule.baseCode,
      objectCodes: rule.objectCodes,
    })),
    bases: value.bases.map((b) => ({ objectCode: b.objectCode, baseCode: b.baseCode, value: b.value })),
    production: value.production.map((p) => ({ objectCode: p.objectCode, completed: p.completed })),
    ...(value.baseTypes ? { baseTypes: value.baseTypes } : {}),
  };
}
