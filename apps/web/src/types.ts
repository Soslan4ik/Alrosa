import type { CalculationResult, Mode, Snapshot } from '@alrosa/core';
export interface User {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'ECONOMIST' | 'APPROVER';
  active?: boolean;
}
export interface Ref {
  id: string;
  code: string;
  name: string;
}
export interface Division extends Ref {}
export interface CostObject extends Ref {
  division: Division;
  divisionId: string;
}
export interface Article extends Ref {
  component: 'MATERIALS' | 'CONVERSION';
}
export interface BaseType extends Ref {
  unit: string;
}
export interface Rule extends Ref {
  article: Article;
  baseType: BaseType;
  targets: { object: CostObject }[];
}
export interface Catalogues {
  divisions: Division[];
  objects: CostObject[];
  articles: Article[];
  baseTypes: BaseType[];
  rules: Rule[];
}
export interface Period {
  id: string;
  month: string;
  mode: Mode;
  revision: number;
  _count?: { calculations: number };
  approval?: { calculationId: string } | null;
}
export interface Cost {
  id: string;
  sourceId: string;
  document: string | null;
  amount: string;
  object: CostObject | null;
  rule: Rule | null;
  article: Article;
  correctionOf: { sourceId: string; document: string | null } | null;
}
export interface Production {
  id: string;
  object: CostObject;
  completed: string;
}
export interface BaseValue {
  id: string;
  object: CostObject;
  baseType: BaseType;
  value: string;
}
export interface PeriodData {
  period: Period;
  costs: Cost[];
  production: Production[];
  bases: BaseValue[];
}
export interface Calculation {
  id: string;
  version: number;
  mode: Mode;
  status: 'CALCULATED' | 'APPROVED';
  fresh: boolean;
  active: boolean;
  createdAt: string;
  approvedAt: string | null;
  algorithmVersion: string;
  reproducible: boolean;
  result: CalculationResult;
  snapshot?: Snapshot;
  period?: Period;
  createdBy?: { name: string };
  approvedBy?: { name: string } | null;
}
export const ROLE_LABELS = { ADMIN: 'Администратор', ECONOMIST: 'Экономист', APPROVER: 'Руководитель' };
export const COMPONENT_LABELS = {
  MATERIALS: 'Материалы',
  CONVERSION: 'Обработка',
};
export const format = (value: string | undefined | null, digits = 2): string => {
  if (value == null) return '-';
  const [whole, fraction = ''] = value.split('.');
  return `${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}${digits ? ',' + fraction.padEnd(digits, '0').slice(0, digits) : ''}`;
};

export const trimDecimal = (value: string): string =>
  value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
export const formatQuantity = (value: string | undefined | null): string => {
  if (value == null) return '-';
  const [whole, fraction] = trimDecimal(value).split('.');
  return whole!.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + (fraction ? ',' + fraction : '');
};
export const costDocument = (cost?: { sourceId: string; document?: string | null }): string =>
  cost ? (cost.document === undefined ? cost.sourceId : cost.document || 'Без документа') : '-';
