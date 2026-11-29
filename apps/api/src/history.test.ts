import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { displayResult, displaySnapshot } from './history';
const fixtures = resolve(__dirname, '../../../tests/fixtures/legacy-basic');
describe('исторические базовые версии', () => {
  test('проекция сохраняет суммы и не изменяет записанный результат', () => {
    const stored = JSON.parse(readFileSync(resolve(fixtures, 'actual.json'), 'utf8')) as unknown;
    const before = JSON.stringify(stored);
    const result = displayResult(stored);
    expect(result.rows.map((row) => row.completedCost)).toEqual(['1000000.00', '500000.00']);
    expect(result.totals.directCosts).toBe('1200000.00');
    expect(result.totals.allocatedCosts).toBe('300000.00');
    expect(result.rows[0]!.components[0]!.amount).toBe('800000.00');
    expect(JSON.stringify(result)).not.toMatch(
      /stageCode|openingCost|endingCost|equivalentUnits|TRANSFERRED/,
    );
    expect(JSON.stringify(stored)).toBe(before);
  });
  test('проекция снимка сохраняет входные суммы без аналитик старой модели', () => {
    const stored = JSON.parse(readFileSync(resolve(fixtures, 'snapshot.json'), 'utf8')) as unknown;
    const before = JSON.stringify(stored);
    const snapshot = displaySnapshot(stored);
    expect(snapshot.schemaVersion).toBe(2);
    expect(snapshot.production.map((row) => row.completed)).toEqual(['1000.000000', '500.000000']);
    expect(snapshot.costs.map((row) => row.amount)).toEqual(['800000.00', '400000.00', '300000.00']);
    expect(JSON.stringify(snapshot)).not.toMatch(/stageCode|stages|opening|completion|dependencies/i);
    expect(JSON.stringify(stored)).toBe(before);
  });
});
