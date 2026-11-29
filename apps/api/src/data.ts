import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { Database, Tx, audit, lockConfig } from './db';
import { AuthRequest, Roles, hashPassword } from './auth';
import {
  BaseSchema,
  Code,
  CostSchema,
  CostUpdateSchema,
  Id,
  PeriodSchema,
  ProductionSchema,
  ReferenceSchemas,
  RowKind,
  RowSchemas,
  RuleSchema,
  UserSchema,
  parse,
} from './inputs';
import type { Prisma } from './generated/prisma/client';
export { getCatalogues } from './catalogues';
import { getCatalogues, storageScope, type Catalogues } from './catalogues';
const lookup = (rows: { id: string; code: string }[], code: string, label: string): string => {
  const item = rows.find((r) => r.code === code);
  if (!item) throw new BadRequestException(`Не найден ${label}: ${code}.`);
  return item.id;
};
const REFERENCE_PREFIXES = {
  divisions: 'DIV',
  objects: 'OBJ',
  articles: 'ART',
  baseTypes: 'BASE',
} as const;
function nextReferenceCode(rows: { code: string }[], prefix: string): string {
  const codes = new Set(rows.map((row) => row.code));
  let sequence = 1;
  while (codes.has(`${prefix}-${String(sequence).padStart(4, '0')}`)) sequence++;
  return `${prefix}-${String(sequence).padStart(4, '0')}`;
}
type Prepared =
  | { kind: 'COSTS'; data: Prisma.CostEntryUncheckedCreateInput }
  | { kind: 'PRODUCTION'; data: Prisma.ProductionUncheckedCreateInput }
  | { kind: 'BASES'; data: Prisma.BaseValueUncheckedCreateInput };
export interface InputContext {
  refs: Catalogues;
  period: { id: string; mode: string };
  scopeId: string;
  costs: {
    id: string;
    sourceId: string;
    document: string | null;
    articleId: string;
    stageId: string;
    objectId: string | null;
    ruleId: string | null;
    correctionOfId: string | null;
    amount: string;
  }[];
}
export async function inputContext(tx: Tx, periodId: string): Promise<InputContext> {
  const period = await tx.period.findUnique({ where: { id: periodId } });
  if (!period || period.mode !== 'BASIC_V1') throw new NotFoundException('Период базовой модели не найден.');
  const refs = await getCatalogues(tx);
  const costs = await tx.costEntry.findMany({ where: { periodId } });
  const scope = await storageScope(tx);
  return {
    refs,
    period,
    scopeId: scope.id,
    costs: costs.map((c) => ({ ...c, amount: c.amount.toFixed(2) })),
  };
}
export function prepareRow(kind: RowKind, raw: unknown, ctx: InputContext): Prepared {
  const { refs, period } = ctx;
  const value = parse(RowSchemas[kind], raw);
  const stageId = ctx.scopeId;
  if (kind === 'COSTS') {
    const r = parse(CostSchema, raw);
    const sourceId = r.sourceId ?? 'C-' + randomUUID();
    if (ctx.costs.some((c) => c.sourceId === sourceId))
      throw new BadRequestException('Строка с таким идентификатором уже существует.');
    const articleId = lookup(refs.articles, r.articleCode, 'статья');
    const objectId = r.objectCode ? lookup(refs.objects, r.objectCode, 'объект') : null;
    const ruleId = r.ruleCode ? lookup(refs.rules, r.ruleCode, 'правило') : null;
    if (ruleId) {
      const rule = refs.rules.find((x) => x.id === ruleId)!;
      if (rule.articleId !== articleId || rule.stageId !== stageId)
        throw new BadRequestException('Статья не совпадает с правилом.');
    }
    const original = r.correctionOf ? ctx.costs.find((c) => c.sourceId === r.correctionOf) : undefined;
    if (
      r.correctionOf &&
      (!original ||
        original.correctionOfId ||
        original.articleId !== articleId ||
        original.stageId !== stageId ||
        original.objectId !== objectId ||
        original.ruleId !== ruleId)
    )
      throw new BadRequestException('Не найдена исходная запись корректировки с теми же аналитиками.');
    if (original) {
      const net = ctx.costs
        .filter((c) => c.id === original.id || c.correctionOfId === original.id)
        .reduce((a, c) => a.add(c.amount), new Decimal(r.amount));
      if (net.isNegative()) throw new BadRequestException('Корректировки превышают исходную сумму.');
    }
    const data = {
      id: randomUUID(),
      sourceId,
      document: r.document === undefined ? (r.sourceId ?? null) : r.document || null,
      periodId: period.id,
      articleId,
      stageId,
      objectId,
      ruleId,
      amount: r.amount,
      correctionOfId: original?.id ?? null,
    };
    ctx.costs.push({ ...data, amount: r.amount });
    return { kind, data };
  }
  const objectId = lookup(refs.objects, value.objectCode!, 'объект');
  if (kind === 'PRODUCTION') {
    const r = parse(ProductionSchema, raw);
    return {
      kind,
      data: {
        periodId: period.id,
        objectId,
        stageId,
        started: r.completed,
        completed: r.completed,
        ending: '0',
        materialCompletion: '0',
        conversionCompletion: '0',
      },
    };
  }
  if (kind === 'BASES') {
    const r = parse(BaseSchema, raw);
    return {
      kind,
      data: {
        periodId: period.id,
        objectId,
        stageId,
        baseTypeId: lookup(refs.baseTypes, r.baseCode, 'вид базы'),
        value: r.value,
      },
    };
  }
  throw new BadRequestException('Неизвестный тип данных.');
}
export async function applyPrepared(tx: Tx, row: Prepared): Promise<unknown> {
  const d = row.data;
  switch (row.kind) {
    case 'COSTS':
      return tx.costEntry.create({ data: row.data });
    case 'PRODUCTION':
      return tx.production.upsert({
        where: {
          periodId_objectId_stageId: {
            periodId: row.data.periodId,
            objectId: row.data.objectId,
            stageId: row.data.stageId,
          },
        },
        create: row.data,
        update: row.data,
      });
    case 'BASES':
      return tx.baseValue.upsert({
        where: {
          periodId_objectId_stageId_baseTypeId: {
            periodId: row.data.periodId,
            objectId: row.data.objectId,
            stageId: row.data.stageId,
            baseTypeId: row.data.baseTypeId,
          },
        },
        create: row.data,
        update: row.data,
      });
  }
}
@Injectable()
export class DataService {
  constructor(readonly db: Database) {}
  async save(periodId: string, kind: RowKind, raw: unknown, actorId: string): Promise<unknown> {
    return this.db.atomic(async (tx) => {
      await lockConfig(tx);
      await tx.period.update({ where: { id: periodId }, data: { revision: { increment: 1 } } });
      const ctx = await inputContext(tx, periodId);
      const row = prepareRow(kind, raw, ctx);
      const saved = await applyPrepared(tx, row);
      await audit(tx, actorId, `SAVE_${kind}`, periodId, raw);
      return saved;
    });
  }
  async updateCost(periodId: string, rowId: string, raw: unknown, actorId: string) {
    const input = parse(CostUpdateSchema, raw);
    return this.db.atomic(async (tx) => {
      await lockConfig(tx);
      await tx.period.update({ where: { id: periodId }, data: { revision: { increment: 1 } } });
      const ctx = await inputContext(tx, periodId);
      const current = ctx.costs.find((cost) => cost.id === rowId);
      if (!current) throw new NotFoundException('Строка затрат не найдена в этом периоде.');
      const prepared = prepareRow(
        'COSTS',
        {
          ...input,
          sourceId: current.sourceId,
          document: input.document ?? null,
        },
        { ...ctx, costs: ctx.costs.filter((cost) => cost.id !== rowId) },
      );
      if (prepared.kind !== 'COSTS') throw new BadRequestException('Неверный тип исходных данных.');
      const { id: _newId, ...data } = prepared.data;
      const corrections = ctx.costs.filter((cost) => cost.correctionOfId === rowId);
      if (
        corrections.some(
          (cost) =>
            data.correctionOfId ||
            cost.articleId !== data.articleId ||
            cost.stageId !== data.stageId ||
            cost.objectId !== data.objectId ||
            cost.ruleId !== data.ruleId,
        )
      )
        throw new BadRequestException(
          'У строки есть корректировки. Их статья и объект или правило должны совпадать с исходной строкой.',
        );
      const net = corrections.reduce(
        (total, cost) => total.add(cost.amount),
        new Decimal(data.amount.toString()),
      );
      if (corrections.length && net.isNegative())
        throw new BadRequestException('Корректировки превышают изменённую исходную сумму.');
      const saved = await tx.costEntry.update({ where: { id: rowId }, data });
      await audit(tx, actorId, 'UPDATE_COSTS', rowId, { periodId, before: current, after: saved });
      return saved;
    });
  }
  async rows(periodId: string) {
    const period = await this.db.period.findUnique({ where: { id: periodId } });
    if (!period || period.mode !== 'BASIC_V1')
      throw new NotFoundException('Период базовой модели не найден.');
    const [costs, production, bases] = await Promise.all([
      this.db.costEntry.findMany({
        where: { periodId },
        select: {
          id: true,
          sourceId: true,
          document: true,
          amount: true,
          article: true,
          object: true,
          rule: { select: { code: true, name: true } },
          correctionOf: { select: { sourceId: true, document: true } },
        },
        orderBy: { sourceId: 'asc' },
      }),
      this.db.production.findMany({
        where: { periodId },
        select: { id: true, object: true, completed: true },
        orderBy: { object: { code: 'asc' } },
      }),
      this.db.baseValue.findMany({
        where: { periodId },
        select: { id: true, object: true, baseType: true, value: true },
      }),
    ]);
    return { period, costs, production, bases };
  }
}
@Controller()
export class CatalogController {
  constructor(private readonly db: Database) {}
  @Get('catalogues') catalogues() {
    return getCatalogues(this.db).then((refs) => ({
      ...refs,
      rules: refs.rules.map(({ stageId: _scope, ...rule }) => rule),
    }));
  }
  @Roles('ADMIN')
  @Post('catalogues/:kind')
  async save(@Param('kind') kind: string, @Body() body: unknown, @Req() req: AuthRequest) {
    if (!Object.hasOwn(ReferenceSchemas, kind)) throw new BadRequestException('Неизвестный справочник.');
    const catalogKind = kind as keyof typeof ReferenceSchemas;
    const input = parse(z.object({ code: Code.optional() }).passthrough(), body);
    return this.db.atomic(async (tx) => {
      await lockConfig(tx);
      const refs = await getCatalogues(tx);
      const value = {
        ...input,
        code: input.code ?? nextReferenceCode(refs[catalogKind], REFERENCE_PREFIXES[catalogKind]),
      };
      let result: unknown;
      if (kind === 'divisions') {
        const r = parse(ReferenceSchemas.divisions, value);
        result = await tx.division.upsert({ where: { code: r.code }, create: r, update: { name: r.name } });
      } else if (kind === 'objects') {
        const r = parse(ReferenceSchemas.objects, value);
        const data = {
          code: r.code,
          name: r.name,
          divisionId: lookup(refs.divisions, r.divisionCode, 'подразделение'),
        };
        result = await tx.costObject.upsert({ where: { code: r.code }, create: data, update: data });
      } else if (kind === 'articles') {
        const r = parse(ReferenceSchemas.articles, value);
        result = await tx.costArticle.upsert({ where: { code: r.code }, create: r, update: r });
      } else {
        const r = parse(ReferenceSchemas.baseTypes, value);
        result = await tx.baseType.upsert({ where: { code: r.code }, create: r, update: r });
      }
      await tx.configuration.update({ where: { id: 1 }, data: { revision: { increment: 1 } } });
      await audit(tx, req.actor.id, 'SAVE_CATALOGUE', kind, value);
      return result;
    });
  }
  @Roles('ADMIN')
  @Post('rules')
  async rule(@Body() body: unknown, @Req() req: AuthRequest) {
    const r = parse(RuleSchema, body);
    return this.db.atomic(async (tx) => {
      await lockConfig(tx);
      const refs = await getCatalogues(tx);
      const data = {
        code: r.code,
        name: r.name,
        stageId: (await storageScope(tx)).id,
        articleId: lookup(refs.articles, r.articleCode, 'статья'),
        baseTypeId: lookup(refs.baseTypes, r.baseCode, 'база'),
      };
      const rule = await tx.allocationRule.upsert({ where: { code: r.code }, create: data, update: data });
      await tx.ruleTarget.deleteMany({ where: { ruleId: rule.id } });
      await tx.ruleTarget.createMany({
        data: r.objectCodes.map((code) => ({
          ruleId: rule.id,
          objectId: lookup(refs.objects, code, 'объект'),
        })),
      });
      await tx.configuration.update({ where: { id: 1 }, data: { revision: { increment: 1 } } });
      await audit(tx, req.actor.id, 'SAVE_RULE', rule.id, r);
      return rule;
    });
  }
  @Roles('ADMIN') @Get('users') users() {
    return this.db.user.findMany({
      select: { id: true, email: true, name: true, role: true, active: true },
      orderBy: { email: 'asc' },
    });
  }
  @Roles('ADMIN') @Post('users') async user(@Body() body: unknown, @Req() req: AuthRequest) {
    const r = parse(UserSchema, body);
    return this.db.atomic(async (tx) => {
      const user = await tx.user.create({
        data: { email: r.email, name: r.name, role: r.role, passwordHash: hashPassword(r.password) },
        select: { id: true, email: true, name: true, role: true, active: true },
      });
      await audit(tx, req.actor.id, 'CREATE_USER', user.id, { email: r.email, role: r.role });
      return user;
    });
  }
  @Roles('ADMIN') @Put('users/:id') async updateUser(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
  ) {
    parse(Id, id);
    const input = parse(
      z.object({ active: z.boolean(), role: z.enum(['ADMIN', 'ECONOMIST', 'APPROVER']) }).strict(),
      body,
    );
    if (id === req.actor.id && (!input.active || input.role !== 'ADMIN'))
      throw new BadRequestException('Нельзя отключить или понизить собственную административную запись.');
    return this.db.atomic(async (tx) => {
      const saved = await tx.user.update({
        where: { id },
        data: input,
        select: { id: true, email: true, name: true, role: true, active: true },
      });
      await tx.session.deleteMany({ where: { userId: id } });
      await audit(tx, req.actor.id, 'UPDATE_USER', id, input);
      return saved;
    });
  }
  @Get('audit') audit() {
    return this.db.auditEvent.findMany({
      take: 100,
      orderBy: { createdAt: 'desc' },
      include: { actor: { select: { name: true, email: true } } },
    });
  }
}
@Controller('periods')
export class PeriodController {
  constructor(private readonly service: DataService) {}
  @Get() list() {
    return this.service.db.period.findMany({
      where: { mode: 'BASIC_V1' },
      orderBy: { month: 'desc' },
      include: { _count: { select: { calculations: true } }, approval: true },
    });
  }
  @Roles('ECONOMIST') @Post() async create(@Body() body: unknown, @Req() req: AuthRequest) {
    const r = parse(PeriodSchema, body);
    return this.service.db.atomic(async (tx) => {
      await lockConfig(tx);
      const period = await tx.period.create({ data: r });
      await audit(tx, req.actor.id, 'CREATE_PERIOD', period.id, r);
      return period;
    });
  }
  @Get(':id/data') data(@Param('id') id: string) {
    return this.service.rows(parse(Id, id));
  }
  @Roles('ECONOMIST') @Post(':id/costs') cost(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
  ) {
    return this.service.save(parse(Id, id), 'COSTS', body, req.actor.id);
  }
  @Roles('ECONOMIST')
  @Put(':id/costs/:rowId')
  updateCost(
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
  ) {
    return this.service.updateCost(parse(Id, id), parse(Id, rowId), body, req.actor.id);
  }
  @Roles('ECONOMIST') @Post(':id/production') production(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
  ) {
    return this.service.save(parse(Id, id), 'PRODUCTION', body, req.actor.id);
  }
  @Roles('ECONOMIST') @Post(':id/bases') base(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
  ) {
    return this.service.save(parse(Id, id), 'BASES', body, req.actor.id);
  }
  @Roles('ECONOMIST') @Delete(':id/:kind/:rowId') async remove(
    @Param('id') id: string,
    @Param('kind') kind: string,
    @Param('rowId') rowId: string,
    @Req() req: AuthRequest,
  ) {
    parse(Id, id);
    parse(Id, rowId);
    return this.service.db.atomic(async (tx) => {
      await lockConfig(tx);
      await inputContext(tx, id);
      await tx.period.update({ where: { id }, data: { revision: { increment: 1 } } });
      const where = { id: rowId, periodId: id };
      let count: number;
      if (kind === 'costs') count = (await tx.costEntry.deleteMany({ where })).count;
      else if (kind === 'production') count = (await tx.production.deleteMany({ where })).count;
      else if (kind === 'bases') count = (await tx.baseValue.deleteMany({ where })).count;
      else throw new BadRequestException('Неизвестный тип данных.');
      if (!count) throw new NotFoundException('Строка не найдена.');
      await audit(tx, req.actor.id, `DELETE_${kind}`, rowId, { periodId: id });
      return { ok: true };
    });
  }
}
