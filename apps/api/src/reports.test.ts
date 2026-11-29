import { parse as parseCsv } from 'csv-parse/sync';
import { csvTable } from './reports';

describe('CSV report encoding', () => {
  test('names with delimiters, quotes and line breaks round-trip with exact amounts', () => {
    const headers = ['Объект', 'Сумма, руб.'];
    const rows = [
      ['Участок "А"; цех\nСевер', '100000000000000000.01'],
      ['Объект Б', '-12.50'],
    ];
    expect(parseCsv(csvTable(headers, rows), { bom: true, delimiter: ';' })).toEqual([headers, ...rows]);
  });
  test('spreadsheet expressions in names stay text', () => {
    const values = ['=1+1', '  +SUM(A1)', '-SUM(A1)', '@SUM(A1)'];
    const parsed = parseCsv(
      csvTable(
        ['Название'],
        values.map((value) => [value]),
      ),
      { bom: true, delimiter: ';' },
    ) as string[][];
    expect(parsed.slice(1).map((row) => row[0])).toEqual(values.map((value) => "'" + value));
  });
});
