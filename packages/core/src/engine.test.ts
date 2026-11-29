import { apportion, calculate } from './engine';
import { basicFixture } from './fixtures';

describe('базовая калькуляция', () => {
  test('контрольный пример: 1 000 000 и 500 000 рублей', () => {
    const r = calculate(basicFixture());
    expect(r.ok).toBe(true);
    expect(r.rows.map((x) => x.completedCost)).toEqual(['1000000.00', '500000.00']);
    expect(r.rows.map((x) => x.unitCost)).toEqual(['1000.000000', '1000.000000']);
    expect(r.totals).toEqual({
      ownCosts: '1500000.00',
      directCosts: '1200000.00',
      allocatedCosts: '300000.00',
      finalOutput: '1500000.00',
      difference: '0.00',
    });
  });
  test('порядок строк не влияет на суммы', () => {
    const s = basicFixture();
    s.costs.reverse();
    s.bases.reverse();
    s.objects.reverse();
    expect(calculate(s).rows).toEqual(calculate(basicFixture()).rows);
  });
  test('копейка при равных базах отнесена по коду', () => {
    expect(
      apportion('0.01', [
        { code: 'B', weight: '1' },
        { code: 'A', weight: '1' },
        { code: 'C', weight: '1' },
      ]),
    ).toEqual([
      { code: 'A', amount: '0.01' },
      { code: 'B', amount: '0.00' },
      { code: 'C', amount: '0.00' },
    ]);
  });
  test('большие числа не проходят через number', () => {
    const snapshot = basicFixture();
    snapshot.production[0]!.completed = '100000000000000';
    expect(calculate(snapshot).diagnostics[0]?.code).toBe('DECIMAL_RANGE');
    const p = apportion('900719925474099.99', [
      { code: 'A', weight: '1' },
      { code: 'B', weight: '2' },
    ]);
    expect(p.map((x) => x.amount)).toEqual(['300239975158033.33', '600479950316066.66']);
  });
  test.each(['0', '-1', 'NaN', '1e3', '0.0000001'])('ошибочная база %s', (value) => {
    const s = basicFixture();
    s.bases.forEach((b) => {
      b.value = value;
    });
    expect(calculate(s).ok).toBe(false);
  });
  test('повтор исходного документа блокируется', () => {
    const s = basicFixture();
    s.costs.push({ ...s.costs[0]! });
    expect(calculate(s).diagnostics[0]?.code).toBe('DUPLICATE');
  });
  test('привязанная отрицательная корректировка уменьшает затраты', () => {
    const s = basicFixture();
    s.costs.push({ ...s.costs[0]!, sourceId: 'FIX', amount: '-100.00', correctionOf: 'DOC-A' });
    expect(calculate(s).rows[0]?.completedCost).toBe('999900.00');
    s.costs[3]!.amount = '-900000.00';
    expect(calculate(s).diagnostics[0]?.code).toBe('EXCESS_CORRECTION');
  });
  test('пустой выпуск при затратах блокируется', () => {
    const s = basicFixture();
    s.production[0]!.completed = '0';
    const r = calculate(s);
    expect(r.ok).toBe(false);
    expect(r.rows).toEqual([]);
  });
});
describe('границы базовой модели', () => {
  test('старый режим не исполняется как базовый', () => {
    const s = basicFixture();
    Object.assign(s, { mode: 'WIP_WA_V1' });
    expect(calculate(s).diagnostics[0]?.code).toBe('MODE');
  });
  test('нет выпуска и затрат — единичная себестоимость не определена', () => {
    const s = basicFixture();
    s.costs = [];
    s.rules = [];
    s.bases = [];
    s.production.forEach((p) => {
      p.completed = '0';
    });
    const result = calculate(s);
    expect(result.ok).toBe(true);
    expect(result.rows.every((row) => row.unitCost === null)).toBe(true);
  });
  test('неизменность входного снимка', () => {
    const s = basicFixture();
    const before = JSON.stringify(s);
    calculate(s);
    expect(JSON.stringify(s)).toBe(before);
  });
});
