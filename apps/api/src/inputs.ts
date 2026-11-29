import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import Decimal from 'decimal.js';
export const Code = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/, 'Код: латинские буквы, цифры, точка, дефис или подчёркивание.');
export const Id = z.uuid();
export const Text = z.string().trim().min(1).max(200);
export const ModeSchema = z.literal('BASIC_V1');
export const RoleSchema = z.enum(['ADMIN', 'ECONOMIST', 'APPROVER']);
export function DecimalString(scale: number, signed = false) {
  return z
    .string()
    .trim()
    .regex(signed ? /^-?\d+(\.\d+)?$/ : /^\d+(\.\d+)?$/, 'Требуется десятичная строка с точкой.')
    .refine((v) => {
      try {
        const d = new Decimal(v);
        return d.isFinite() && d.abs().lt('1000000000000000000') && d.decimalPlaces() <= scale;
      } catch {
        return false;
      }
    }, `Не более ${scale} знаков после запятой, значение меньше 10^18.`);
}
export const MoneySchema = DecimalString(2);
export const QtySchema = DecimalString(6).refine(
  (v) => new Decimal(v).lt('100000000000000'),
  'Количество или база должны помещаться в Decimal(20,6).',
);
export const LoginSchema = z
  .object({
    email: z
      .email()
      .max(200)
      .transform((v) => v.toLowerCase()),
    password: z.string().min(1).max(200),
  })
  .strict();
export const UserSchema = z
  .object({
    email: z
      .email()
      .max(200)
      .transform((v) => v.toLowerCase()),
    name: Text,
    password: z.string().min(12).max(200),
    role: RoleSchema,
  })
  .strict();
export const PeriodSchema = z
  .object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), mode: ModeSchema.default('BASIC_V1') })
  .strict();
const Ref = { code: Code, name: Text };
export const ReferenceSchemas = {
  divisions: z.object(Ref).strict(),
  objects: z.object({ ...Ref, divisionCode: Code }).strict(),
  articles: z.object({ ...Ref, component: z.enum(['MATERIALS', 'CONVERSION']) }).strict(),
  baseTypes: z.object({ ...Ref, unit: Text }).strict(),
};
export const RuleSchema = z
  .object({
    ...Ref,
    articleCode: Code,
    baseCode: Code,
    objectCodes: z
      .array(Code)
      .min(1)
      .max(100)
      .refine((v) => new Set(v).size === v.length, 'Повтор получателя.'),
  })
  .strict();
const CostFields = {
  document: z.string().trim().max(200).nullable().optional(),
  articleCode: Code,
  amount: DecimalString(2, true),
  objectCode: Code.optional(),
  ruleCode: Code.optional(),
  correctionOf: Code.optional(),
};
export const CostSchema = z
  .object({ sourceId: Code.optional(), ...CostFields })
  .strict()
  .refine((v) => Boolean(v.objectCode) !== Boolean(v.ruleCode), 'Укажите объект или правило.')
  .refine(
    (v) => new Decimal(v.amount).isNegative() === Boolean(v.correctionOf),
    'Отрицательная корректировка требует ссылки на исходную запись.',
  );
export const CostUpdateSchema = z
  .object(CostFields)
  .strict()
  .refine((v) => Boolean(v.objectCode) !== Boolean(v.ruleCode), 'Укажите объект или правило.')
  .refine(
    (v) => new Decimal(v.amount).isNegative() === Boolean(v.correctionOf),
    'Отрицательная корректировка требует ссылки на исходную запись.',
  );
export const ProductionSchema = z.object({ objectCode: Code, completed: QtySchema }).strict();
export const BaseSchema = z.object({ objectCode: Code, baseCode: Code, value: QtySchema }).strict();
export const RowSchemas = { COSTS: CostSchema, PRODUCTION: ProductionSchema, BASES: BaseSchema };
export type RowKind = keyof typeof RowSchemas;
export function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException({
      message: 'Проверьте входные данные.',
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  return parsed.data;
}
