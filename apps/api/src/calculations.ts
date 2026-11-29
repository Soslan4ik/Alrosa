import { isDeepStrictEqual } from 'node:util';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { ALGORITHM_VERSION, calculate, type CalculationResult, type Snapshot } from '@alrosa/core';
import { Database, Tx, audit, json, lockConfig } from './db';
import { AuthRequest, Roles } from './auth';
import { Id, parse } from './inputs';
import { getCatalogues, storageScope } from './catalogues';
import { isFresh } from './freshness';
import { displayResult, displaySnapshot } from './history';
@Injectable()
export class CalculationsService {
  constructor(readonly db: Database) {}
  async fresh(tx: Tx | Database, id: string): Promise<boolean> {
    return isFresh(tx, id);
  }
  async snapshot(tx: Tx, periodId: string): Promise<Snapshot> {
    const period = await tx.period.findUnique({ where: { id: periodId } });
    if (!period || period.mode !== 'BASIC_V1')
      throw new NotFoundException('Период базовой модели не найден.');
    const refs = await getCatalogues(tx);
    const scope = await storageScope(tx);
    const costs = await tx.costEntry.findMany({
      where: { periodId },
      include: { article: true, object: true, rule: true, correctionOf: true },
      orderBy: { sourceId: 'asc' },
    });
    const production = await tx.production.findMany({
      where: { periodId },
      include: { object: true },
      orderBy: { object: { code: 'asc' } },
    });
    const bases = await tx.baseValue.findMany({
      where: { periodId },
      include: { object: true, baseType: true },
    });
    if (
      [...costs, ...production, ...bases].some((row) => row.stageId !== scope.id) ||
      production.some((row) => !row.ending.isZero())
    )
      throw new BadRequestException('Исходные данные относятся к прежней расширенной модели.');
    const usedRuleIds = new Set(costs.flatMap((c) => (c.ruleId ? [c.ruleId] : [])));
    const rules = refs.rules.filter((rule) => usedRuleIds.has(rule.id));
    const objectCodes = new Set([
      ...costs.flatMap((c) => (c.object ? [c.object.code] : [])),
      ...production.map((p) => p.object.code),
      ...bases.map((b) => b.object.code),
      ...rules.flatMap((rule) => rule.targets.map((t) => t.object.code)),
    ]);
    return {
      schemaVersion: 2,
      mode: 'BASIC_V1',
      month: period.month,
      baseTypes: refs.baseTypes.map((b) => ({ code: b.code, name: b.name, unit: b.unit })),
      objects: refs.objects
        .filter((o) => objectCodes.has(o.code))
        .map((o) => ({
          code: o.code,
          name: o.name,
          divisionCode: o.division.code,
        })),
      articles: refs.articles.map((a) => ({ code: a.code, name: a.name, component: a.component })),
      costs: costs.map((c) => ({
        sourceId: c.sourceId,
        document: c.document,
        articleCode: c.article.code,
        amount: c.amount.toFixed(2),
        ...(c.object ? { objectCode: c.object.code } : {}),
        ...(c.rule ? { ruleCode: c.rule.code } : {}),
        ...(c.correctionOf ? { correctionOf: c.correctionOf.sourceId } : {}),
      })),
      rules: rules.map((rule) => ({
        code: rule.code,
        name: rule.name,
        articleCode: rule.article.code,
        baseCode: rule.baseType.code,
        objectCodes: rule.targets.map((t) => t.object.code).sort(),
      })),
      bases: bases.map((b) => ({
        objectCode: b.object.code,
        baseCode: b.baseType.code,
        value: b.value.toFixed(6),
      })),
      production: production.map((p) => ({ objectCode: p.object.code, completed: p.completed.toFixed(6) })),
    };
  }
  async run(periodId: string, actorId: string) {
    return this.db.atomic(async (tx) => {
      const configRevision = await lockConfig(tx);
      const period = await tx.period.update({
        where: { id: periodId },
        data: { revision: { increment: 0 } },
      });
      const snapshot = await this.snapshot(tx, periodId);
      const result = calculate(snapshot);
      const latest = await tx.calculation.findFirst({ where: { periodId }, orderBy: { version: 'desc' } });
      const saved = await tx.calculation.create({
        data: {
          periodId,
          version: (latest?.version ?? 0) + 1,
          mode: period.mode,
          algorithmVersion: ALGORITHM_VERSION,
          sourceRevision: period.revision,
          configRevision,
          snapshot: json(snapshot),
          result: json(result),
          createdById: actorId,
        },
      });
      await audit(tx, actorId, 'CALCULATE', saved.id, { periodId, version: saved.version, ok: result.ok });
      return { ...saved, fresh: true, active: false };
    });
  }
  async list(periodId: string) {
    const rows = await this.db.calculation.findMany({
      where: { periodId, mode: 'BASIC_V1' },
      orderBy: { version: 'desc' },
      select: {
        id: true,
        version: true,
        mode: true,
        status: true,
        algorithmVersion: true,
        sourceRevision: true,
        createdAt: true,
        approvedAt: true,
        result: true,
        activeApproval: true,
      },
    });
    return Promise.all(
      rows.map(async (c) => ({
        ...c,
        result: displayResult(c.result),
        reproducible: c.algorithmVersion === ALGORITHM_VERSION,
        fresh: await this.fresh(this.db, c.id),
        active: Boolean(c.activeApproval),
      })),
    );
  }
  async get(id: string) {
    const c = await this.db.calculation.findUnique({
      where: { id },
      include: {
        period: true,
        activeApproval: true,
        createdBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        dependencies: true,
      },
    });
    if (!c || c.mode !== 'BASIC_V1') throw new NotFoundException('Версия базовой модели не найдена.');
    return {
      ...c,
      reproducible: c.algorithmVersion === ALGORITHM_VERSION,
      result: displayResult(c.result),
      snapshot: displaySnapshot(c.snapshot),
      fresh: await this.fresh(this.db, id),
      active: Boolean(c.activeApproval),
    };
  }
  async approve(id: string, actorId: string) {
    return this.db.atomic(async (tx) => {
      await lockConfig(tx);
      const c = await tx.calculation.findUnique({ where: { id }, include: { period: true } });
      if (!c || c.mode !== 'BASIC_V1') throw new NotFoundException('Версия базовой модели не найдена.');
      await tx.period.update({ where: { id: c.periodId }, data: { revision: { increment: 0 } } });
      if (!(await this.fresh(tx, id)))
        throw new ConflictException('Данные или правила изменились. Создайте новый расчёт.');
      if (!(c.result as unknown as CalculationResult).ok)
        throw new BadRequestException('Нельзя утвердить расчёт с ошибками.');
      if (c.status === 'APPROVED') {
        const active = await tx.approval.findUnique({ where: { periodId: c.periodId } });
        if (active?.calculationId === c.id) return { ok: true };
        throw new ConflictException(
          'Историческую утверждённую версию нельзя вернуть как новую. Создайте новый расчёт.',
        );
      }
      await tx.calculation.update({
        where: { id },
        data: { status: 'APPROVED', approvedById: actorId, approvedAt: new Date() },
      });
      await tx.approval.upsert({
        where: { periodId: c.periodId },
        create: { periodId: c.periodId, calculationId: id },
        update: { calculationId: id },
      });
      await audit(tx, actorId, 'APPROVE', id, { periodId: c.periodId, version: c.version });
      return { ok: true };
    });
  }
  async reproduce(id: string) {
    const c = await this.get(id);
    if (c.algorithmVersion !== ALGORITHM_VERSION)
      throw new ConflictException('Версия алгоритма не поддерживается этим выпуском приложения.');
    const actual = calculate(c.snapshot as unknown as Snapshot);
    return { matches: isDeepStrictEqual(actual, c.result), result: actual };
  }
  async compare(leftId: string, rightId: string) {
    const [left, right] = await Promise.all([this.get(leftId), this.get(rightId)]);
    if (left.periodId !== right.periodId || left.mode !== right.mode)
      throw new BadRequestException('Сравниваются версии одного периода.');
    const a = (left.result as unknown as CalculationResult).rows;
    const b = (right.result as unknown as CalculationResult).rows;
    const keys = [...new Set([...a, ...b].map((r) => r.objectCode))].sort();
    return keys.map((k) => {
      const x = a.find((r) => r.objectCode === k);
      const y = b.find((r) => r.objectCode === k);
      const from = x?.completedCost ?? '0.00';
      const to = y?.completedCost ?? '0.00';
      const delta = new Decimal(to).sub(from);
      return {
        objectCode: x?.objectCode ?? y!.objectCode,
        from,
        to,
        delta: delta.toFixed(2),
        percent: new Decimal(from).isZero() ? null : delta.div(from).mul(100).toFixed(2),
      };
    });
  }
}
@Controller()
export class CalculationsController {
  constructor(private readonly service: CalculationsService) {}
  @Get('periods/:id/calculations') list(@Param('id') id: string) {
    return this.service.list(parse(Id, id));
  }
  @Roles('ECONOMIST')
  @Post('periods/:id/calculate')
  run(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.service.run(parse(Id, id), req.actor.id);
  }
  @Get('calculations/:id') get(@Param('id') id: string) {
    return this.service.get(parse(Id, id));
  }
  @Roles('APPROVER') @Post('calculations/:id/approve') approve(
    @Param('id') id: string,
    @Req() req: AuthRequest,
  ) {
    return this.service.approve(parse(Id, id), req.actor.id);
  }
  @Get('calculations/:id/reproduce') reproduce(@Param('id') id: string) {
    return this.service.reproduce(parse(Id, id));
  }
  @Get('calculations/:id/compare/:other') compare(@Param('id') id: string, @Param('other') other: string) {
    return this.service.compare(parse(Id, id), parse(Id, other));
  }
}
