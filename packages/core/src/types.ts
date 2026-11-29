export type Mode = 'BASIC_V1';
export type Component = 'MATERIALS' | 'CONVERSION';
export type Money = string;
export interface ObjectRef {
  code: string;
  name: string;
  divisionCode: string;
}
export interface ArticleRef {
  code: string;
  name: string;
  component: Component;
}
export interface CostInput {
  sourceId: string;
  document?: string | null;
  articleCode: string;
  amount: Money;
  objectCode?: string;
  ruleCode?: string;
  correctionOf?: string;
}
export interface RuleInput {
  code: string;
  name: string;
  articleCode: string;
  baseCode: string;
  objectCodes: string[];
}
export interface BaseInput {
  objectCode: string;
  baseCode: string;
  value: string;
}
export interface ProductionInput {
  objectCode: string;
  completed: string;
}
export interface Snapshot {
  schemaVersion: 2;
  mode: Mode;
  month: string;
  objects: ObjectRef[];
  articles: ArticleRef[];
  costs: CostInput[];
  rules: RuleInput[];
  bases: BaseInput[];
  production: ProductionInput[];
  baseTypes?: { code: string; name: string; unit: string }[];
}
export interface Diagnostic {
  code: string;
  message: string;
  path?: string;
  severity: 'ERROR' | 'INFO';
}
export interface Allocation {
  kind: 'DIRECT' | 'ALLOCATED';
  objectCode: string;
  articleCode: string;
  component: Component;
  amount: Money;
  sourceIds: string[];
  ruleCode?: string;
  baseValue?: string;
}
export interface ComponentResult {
  component: Component;
  amount: Money;
}
export interface ObjectResult {
  objectCode: string;
  completed: string;
  components: ComponentResult[];
  direct: Money;
  allocated: Money;
  completedCost: Money;
  unitCost: string | null;
}
export interface CalculationResult {
  ok: boolean;
  algorithmVersion: string;
  mode: Mode;
  month: string;
  diagnostics: Diagnostic[];
  allocations: Allocation[];
  rows: ObjectResult[];
  totals: {
    ownCosts: Money;
    directCosts: Money;
    allocatedCosts: Money;
    finalOutput: Money;
    difference: Money;
  };
}
