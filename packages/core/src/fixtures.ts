import type { Snapshot } from './types';
const materials = { code: 'MAT', name: 'Материалы', component: 'MATERIALS' as const };
const conversion = { code: 'CONV', name: 'Обработка', component: 'CONVERSION' as const };
export function basicFixture(): Snapshot {
  return {
    schemaVersion: 2,
    month: '2026-01',
    mode: 'BASIC_V1',
    objects: [
      { code: 'A', name: 'Объект А', divisionCode: 'D1' },
      { code: 'B', name: 'Объект Б', divisionCode: 'D1' },
    ],
    articles: [materials, conversion],
    costs: [
      { sourceId: 'DOC-A', objectCode: 'A', articleCode: 'MAT', amount: '800000.00' },
      { sourceId: 'DOC-B', objectCode: 'B', articleCode: 'MAT', amount: '400000.00' },
      { sourceId: 'POOL', ruleCode: 'R1', articleCode: 'CONV', amount: '300000.00' },
    ],
    rules: [
      {
        code: 'R1',
        name: 'По машино-часам',
        articleCode: 'CONV',
        baseCode: 'HOURS',
        objectCodes: ['A', 'B'],
      },
    ],
    bases: [
      { objectCode: 'A', baseCode: 'HOURS', value: '200' },
      { objectCode: 'B', baseCode: 'HOURS', value: '100' },
    ],
    production: [
      {
        objectCode: 'A',
        completed: '1000',
      },
      {
        objectCode: 'B',
        completed: '500',
      },
    ],
  };
}
