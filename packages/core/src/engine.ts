import Decimal from 'decimal.js';
import type { Allocation, CalculationResult, Component, Snapshot } from './types';
const D = Decimal.clone({ precision: 64, rounding: Decimal.ROUND_HALF_UP });
const ZERO = new D(0);
const COMPONENTS: Component[] = ['MATERIALS', 'CONVERSION'];
export const ALGORITHM_VERSION = 'alrosa-costing/2.0.0';
class InputError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly path?: string,
  ) {
    super(message);
  }
}
const fail = (code: string, message: string, path?: string): never => {
  throw new InputError(code, message, path);
};
function decimal(value: string, path: string, scale: number, signed = false): Decimal {
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))
    fail('DECIMAL_FORMAT', 'Требуется десятичная строка без экспоненты.', path);
  const d = new D(value);
  if (
    !d.isFinite() ||
    (!signed && d.isNegative()) ||
    d.decimalPlaces() > scale ||
    d.abs().gte(scale === 6 ? '100000000000000' : '1000000000000000000')
  ) {
    fail('DECIMAL_RANGE', `Недопустимая точность или диапазон: ${value}.`, path);
  }
  return d;
}
const money = (value: Decimal.Value): string => new D(value).toFixed(2);
const qty = (value: Decimal.Value): string => new D(value).toFixed(6);
const sum = (values: Decimal.Value[]): Decimal => values.reduce<Decimal>((a, v) => a.add(v), new D(0));
const compareCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
function unique(values: string[], path: string): void {
  if (new Set(values).size !== values.length) fail('DUPLICATE', 'Повторяющийся идентификатор.', path);
}

export function apportion(
  amount: string,
  recipients: { code: string; weight: string }[],
): { code: string; amount: string }[] {
  const total = decimal(amount, 'amount', 2);
  unique(
    recipients.map((r) => r.code),
    'recipients',
  );
  if (!recipients.length) fail('NO_RECIPIENTS', 'Не заданы получатели распределения.');
  const weights = recipients.map((r) => ({ code: r.code, weight: decimal(r.weight, r.code, 12) }));
  const denominator = sum(weights.map((r) => r.weight));
  if (denominator.isZero()) {
    if (!total.isZero()) fail('ZERO_BASE', 'Сумма базы равна нулю при ненулевой сумме затрат.');
    return weights.map((r) => ({ code: r.code, amount: '0.00' }));
  }
  const cents = total.mul(100);
  const parts = weights.map((r) => {
    const numerator = cents.mul(r.weight);
    return { code: r.code, cents: numerator.divToInt(denominator), remainder: numerator.mod(denominator) };
  });
  let remaining = cents.sub(sum(parts.map((r) => r.cents))).toNumber();
  const ranked = [...parts].sort(
    (a, b) => b.remainder.comparedTo(a.remainder) || compareCode(a.code, b.code),
  );
  for (const part of ranked) {
    if (remaining-- <= 0) break;
    part.cents = part.cents.add(1);
  }
  return parts
    .sort((a, b) => compareCode(a.code, b.code))
    .map((r) => ({ code: r.code, amount: money(r.cents.div(100)) }));
}

export function calculate(snapshot: Snapshot): CalculationResult {
  const result: CalculationResult = {
    ok: false,
    algorithmVersion: ALGORITHM_VERSION,
    mode: 'BASIC_V1',
    month: snapshot.month,
    diagnostics: [],
    allocations: [],
    rows: [],
    totals: {
      ownCosts: '0.00',
      directCosts: '0.00',
      allocatedCosts: '0.00',
      finalOutput: '0.00',
      difference: '0.00',
    },
  };
  try {
    if (snapshot.mode !== 'BASIC_V1') fail('MODE', 'Доступна только базовая модель калькуляции.');
    if (snapshot.schemaVersion !== 2 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(snapshot.month))
      fail('SNAPSHOT', 'Некорректный снимок данных или месяц.');
    unique(
      snapshot.objects.map((o) => o.code),
      'objects',
    );
    unique(
      snapshot.articles.map((a) => a.code),
      'articles',
    );
    unique(
      snapshot.costs.map((c) => c.sourceId),
      'costs',
    );
    unique(
      snapshot.rules.map((r) => r.code),
      'rules',
    );
    unique(
      snapshot.bases.map((b) => `${b.objectCode}\u0000${b.baseCode}`),
      'bases',
    );
    unique(
      snapshot.production.map((p) => p.objectCode),
      'production',
    );
    if (!snapshot.objects.length) fail('EMPTY_SCOPE', 'Не заданы объекты калькуляции.');
    const objects = new Set(snapshot.objects.map((o) => o.code));
    const articles = new Map(snapshot.articles.map((a) => [a.code, a]));
    const rules = new Map(snapshot.rules.map((r) => [r.code, r]));
    const production = new Map(snapshot.production.map((p) => [p.objectCode, p]));
    const sources = new Map(snapshot.costs.map((c) => [c.sourceId, c]));
    const accumulated = new Map<string, Record<Component, Decimal>>();
    const directTotals = new Map<string, Decimal>();
    const allocatedTotals = new Map<string, Decimal>();
    const add = (allocation: Allocation): void => {
      const k = allocation.objectCode;
      const bucket = accumulated.get(k) ?? {
        MATERIALS: new D(0),
        CONVERSION: new D(0),
      };
      bucket[allocation.component] = bucket[allocation.component].add(allocation.amount);
      accumulated.set(k, bucket);
      const totals = allocation.kind === 'DIRECT' ? directTotals : allocatedTotals;
      totals.set(k, (totals.get(k) ?? ZERO).add(allocation.amount));
      result.allocations.push(allocation);
    };
    for (const b of snapshot.bases) {
      if (!objects.has(b.objectCode)) fail('BASE_REFERENCE', 'База ссылается на неизвестный объект.');
      decimal(b.value, `bases.${b.baseCode}.${b.objectCode}`, 6);
    }
    for (const rule of snapshot.rules) {
      if (!articles.has(rule.articleCode))
        fail('RULE_REFERENCE', 'Правило ссылается на неизвестную статью.', rule.code);
      unique(rule.objectCodes, `rules.${rule.code}`);
      if (!rule.objectCodes.length || rule.objectCodes.some((o) => !objects.has(o)))
        fail('RULE_TARGET', 'У правила нет допустимых получателей.', rule.code);
    }
    for (const cost of snapshot.costs) {
      const amount = decimal(cost.amount, `costs.${cost.sourceId}`, 2, true);
      const article = articles.get(cost.articleCode);
      if (!article) fail('COST_REFERENCE', 'Неизвестная статья.', cost.sourceId);
      if (!article || !['MATERIALS', 'CONVERSION'].includes(article.component))
        fail('COMPONENT', 'Неизвестная группа затрат.', cost.sourceId);
      if (Boolean(cost.objectCode) === Boolean(cost.ruleCode))
        fail('COST_TARGET', 'Укажите объект прямых затрат или правило косвенных.', cost.sourceId);
      if (amount.isNegative()) {
        const original = cost.correctionOf ? sources.get(cost.correctionOf) : undefined;
        if (
          !original ||
          original.correctionOf ||
          new D(original.amount).isNegative() ||
          original.sourceId === cost.sourceId ||
          original.articleCode !== cost.articleCode ||
          original.objectCode !== cost.objectCode ||
          original.ruleCode !== cost.ruleCode
        ) {
          fail(
            'CORRECTION',
            'Отрицательная корректировка требует исходной записи с теми же аналитиками.',
            cost.sourceId,
          );
        }
      } else if (cost.correctionOf)
        fail('CORRECTION', 'Корректировка должна уменьшать исходную сумму.', cost.sourceId);
      if (cost.objectCode) {
        if (!objects.has(cost.objectCode)) fail('COST_OBJECT', 'Неизвестный объект затрат.', cost.sourceId);
        add({
          kind: 'DIRECT',
          objectCode: cost.objectCode,
          articleCode: cost.articleCode,
          component: article!.component,
          amount: money(amount),
          sourceIds: [cost.sourceId],
        });
      } else {
        const rule = rules.get(cost.ruleCode!);
        if (!rule || rule.articleCode !== cost.articleCode)
          fail('COST_RULE', 'Статья не совпадает с правилом.', cost.sourceId);
      }
    }
    for (const original of snapshot.costs.filter((c) => !c.correctionOf)) {
      const net = sum(
        snapshot.costs
          .filter((c) => c.sourceId === original.sourceId || c.correctionOf === original.sourceId)
          .map((c) => c.amount),
      );
      if (net.isNegative())
        fail('EXCESS_CORRECTION', 'Корректировки превышают исходную сумму.', original.sourceId);
    }
    for (const rule of snapshot.rules) {
      const pool = snapshot.costs.filter((c) => c.ruleCode === rule.code);
      if (!pool.length) continue;
      const amount = sum(pool.map((c) => c.amount));
      const weights = rule.objectCodes.map((code) => {
        const b = snapshot.bases.find((b) => b.objectCode === code && b.baseCode === rule.baseCode);
        if (!b) fail('MISSING_BASE', `Не задана база ${rule.baseCode} для ${code}.`, rule.code);
        return { code, weight: b!.value };
      });
      for (const part of apportion(money(amount), weights)) {
        add({
          kind: 'ALLOCATED',
          objectCode: part.code,
          articleCode: rule.articleCode,
          component: articles.get(rule.articleCode)!.component,
          amount: part.amount,
          ruleCode: rule.code,
          sourceIds: pool.map((c) => c.sourceId),
          baseValue: weights.find((w) => w.code === part.code)!.weight,
        });
      }
    }
    for (const object of [...snapshot.objects].sort((a, b) => compareCode(a.code, b.code))) {
      const p = production.get(object.code);
      if (!p) fail('MISSING_PRODUCTION', `Не задан выпуск: ${object.code}.`);
      const completed = decimal(p!.completed, `${object.code}.completed`, 6);
      const current = accumulated.get(object.code) ?? { MATERIALS: ZERO, CONVERSION: ZERO };
      const components = COMPONENTS.map((component) => {
        if (current[component].isNegative())
          fail('NEGATIVE_COST', 'Итоговая стоимость группы отрицательна.', object.code);
        return { component, amount: money(current[component]) };
      });
      const completedCost = sum(components.map((c) => c.amount));
      if (completed.isZero() && !completedCost.isZero())
        fail('ZERO_OUTPUT', 'Ненулевые затраты при нулевом выпуске. Проверьте исходные данные.', object.code);
      result.rows.push({
        objectCode: object.code,
        completed: qty(completed),
        components,
        direct: money(directTotals.get(object.code) ?? ZERO),
        allocated: money(allocatedTotals.get(object.code) ?? ZERO),
        completedCost: money(completedCost),
        unitCost: completed.isZero() ? null : completedCost.div(completed).toFixed(6),
      });
      if (completed.isZero())
        result.diagnostics.push({
          code: 'NO_OUTPUT',
          message: `Нет выпуска ${object.code}; стоимость единицы не определяется.`,
          severity: 'INFO',
        });
    }
    if (snapshot.production.some((p) => !objects.has(p.objectCode)))
      fail('PRODUCTION_SCOPE', 'Выпуск ссылается на объект вне расчёта.');
    const ownCosts = sum(snapshot.costs.map((c) => c.amount));
    const finalOutput = sum(result.rows.map((row) => row.completedCost));
    const difference = ownCosts.sub(finalOutput);
    if (!difference.isZero()) fail('COST_BALANCE', 'Не сошёлся стоимостный баланс.');
    result.totals = {
      ownCosts: money(ownCosts),
      directCosts: money(sum([...directTotals.values()])),
      allocatedCosts: money(sum([...allocatedTotals.values()])),
      finalOutput: money(finalOutput),
      difference: money(difference),
    };
    result.ok = true;
    result.diagnostics.push({
      code: 'BALANCE_OK',
      message: 'Баланс затрат и стоимости выпуска соблюдён.',
      severity: 'INFO',
    });
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    result.diagnostics.push({
      code: error.code,
      message: error.message,
      ...(error.path === undefined ? {} : { path: error.path }),
      severity: 'ERROR',
    });
    result.allocations = [];
    result.rows = [];
  }
  return result;
}
