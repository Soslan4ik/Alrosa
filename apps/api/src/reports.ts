import type { CalculationResult, Component, Snapshot } from '@alrosa/core';

interface ReportInput {
  snapshot: unknown;
  result: unknown;
  version: number;
  status: 'CALCULATED' | 'APPROVED';
  fresh: boolean;
  active: boolean;
  createdAt: Date;
  createdBy: { name: string };
  approvedAt: Date | null;
  approvedBy: { name: string } | null;
}
const components: Record<Component, string> = {
  MATERIALS: 'Материалы',
  CONVERSION: 'Обработка',
};
export const REPORT_COLUMNS = {
  Калькуляция: ['Объект', 'Выпуск, карат', 'Стоимость выпуска, руб.', 'Себестоимость, руб./карат'],
  'Группы затрат': ['Объект', 'Группа затрат', 'Текущие затраты, руб.', 'Стоимость выпуска, руб.'],
  Распределение: [
    'Вид затрат',
    'Объект',
    'Статья затрат',
    'Правило распределения',
    'База распределения',
    'Значение базы',
    'Единица базы',
    'Сумма, руб.',
    'Исходные документы',
  ],
  Проверки: ['Уровень', 'Описание'],
} as const;
type ReportRow = Record<string, string>;
export type HumanReport = {
  Паспорт: ReportRow;
  Итоги: ReportRow;
} & Record<keyof typeof REPORT_COLUMNS, ReportRow[]>;
const dateText = (value: Date): string => value.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });

export function buildReport(calculation: ReportInput): HumanReport {
  const snapshot = calculation.snapshot as Snapshot;
  const result = calculation.result as CalculationResult;
  const name = (rows: { code: string; name: string }[], code?: string): string =>
    code ? (rows.find((row) => row.code === code)?.name ?? code) : '-';
  const documentName = (sourceId: string): string => {
    const cost = snapshot.costs.find((row) => row.sourceId === sourceId);
    return cost?.document === undefined ? sourceId : cost.document || 'Без документа';
  };
  return {
    Паспорт: {
      'Расчётный период': snapshot.month,
      Версия: String(calculation.version),
      'Методика расчёта': 'Базовая модель',
      Статус: calculation.status === 'APPROVED' ? 'Утверждена' : 'Рассчитана',
      Актуальна: calculation.fresh ? 'Да' : 'Нет',
      'Действующее утверждение': calculation.active ? 'Да' : 'Нет',
      'Дата расчёта (Москва)': dateText(calculation.createdAt),
      'Автор расчёта': calculation.createdBy.name,
      Утвердил: calculation.approvedBy?.name ?? 'Не утверждена',
      'Дата утверждения (Москва)': calculation.approvedAt
        ? dateText(calculation.approvedAt)
        : 'Не утверждена',
      'Результат проверки': result.ok ? 'Балансы соблюдены' : 'Есть ошибки',
    },
    Итоги: {
      'Прямые затраты, руб.': result.totals.directCosts,
      'Распределённые косвенные затраты, руб.': result.totals.allocatedCosts,
      'Всего затрат, руб.': result.totals.ownCosts,
      'Конечный выпуск, руб.': result.totals.finalOutput,
      'Разница баланса, руб.': result.totals.difference,
    },
    Калькуляция: result.rows.map((row) => ({
      Объект: name(snapshot.objects, row.objectCode),
      'Выпуск, карат': row.completed,
      'Стоимость выпуска, руб.': row.completedCost,
      'Себестоимость, руб./карат': row.unitCost ?? 'Не определяется',
    })),
    'Группы затрат': result.rows.flatMap((row) =>
      row.components.map((group) => ({
        Объект: name(snapshot.objects, row.objectCode),
        'Группа затрат': components[group.component],
        'Текущие затраты, руб.': group.amount,
        'Стоимость выпуска, руб.': group.amount,
      })),
    ),
    Распределение: result.allocations.map((allocation) => {
      const rule = snapshot.rules.find((row) => row.code === allocation.ruleCode);
      const base = snapshot.baseTypes?.find((row) => row.code === rule?.baseCode);
      return {
        'Вид затрат': allocation.kind === 'DIRECT' ? 'Прямые' : 'Распределённые косвенные',
        Объект: name(snapshot.objects, allocation.objectCode),
        'Статья затрат': name(snapshot.articles, allocation.articleCode),
        'Правило распределения': name(snapshot.rules, allocation.ruleCode),
        'База распределения': base?.name ?? rule?.baseCode ?? '-',
        'Значение базы': allocation.baseValue ?? '-',
        'Единица базы': base?.unit ?? '-',
        'Сумма, руб.': allocation.amount,
        'Исходные документы': allocation.sourceIds.map(documentName).join(', '),
      };
    }),
    Проверки: result.diagnostics.map((diagnostic) => ({
      Уровень: diagnostic.severity === 'ERROR' ? 'Ошибка' : 'Информация',
      Описание: diagnostic.message,
    })),
  };
}
export function reportTables(report: HumanReport) {
  return (Object.keys(REPORT_COLUMNS) as (keyof typeof REPORT_COLUMNS)[]).map((title) => {
    const headers = [...REPORT_COLUMNS[title]];
    return { title, headers, rows: report[title].map((row) => headers.map((header) => row[header] ?? '')) };
  });
}
export function csvTable(headers: string[], rows: string[][]): string {
  const cell = (value: string): string => {
    const text = /^\s*[=+@-]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? "'" + value : value;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return '\ufeff' + [headers, ...rows].map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';
}
