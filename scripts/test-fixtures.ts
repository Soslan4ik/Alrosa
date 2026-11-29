import { basicFixture } from '@alrosa/core';
import { Database } from '../apps/api/src/db';
import { DataService } from '../apps/api/src/data';
import { CalculationsService } from '../apps/api/src/calculations';

async function prepareTestData(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    url !== process.env.DATABASE_URL ||
    !/^\/?[a-z0-9_]*_test[a-z0-9_]*$/i.test(new URL(url).pathname)
  )
    throw new Error('Контрольные примеры разрешены только в отдельной TEST_DATABASE_URL с именем *_test.');
  const db = new Database();
  await db.$connect();
  try {
    const economist = await db.user.findUniqueOrThrow({ where: { email: 'eco@alrosa.ru' } });
    const approver = await db.user.findUniqueOrThrow({ where: { email: 'dir@alrosa.ru' } });
    const division = await db.division.upsert({
      where: { code: 'D1' },
      create: { code: 'D1', name: 'Подразделение 1' },
      update: {},
    });
    for (const code of ['A', 'B'])
      await db.costObject.upsert({
        where: { code },
        create: { code, name: `Объект ${code}`, divisionId: division.id },
        update: {},
      });
    await db.stage.upsert({
      where: { position: 1 },
      create: { code: 'S1', name: 'Общий расчёт', position: 1 },
      update: {},
    });
    for (const article of basicFixture().articles)
      await db.costArticle.upsert({ where: { code: article.code }, create: article, update: {} });
    const base = await db.baseType.upsert({
      where: { code: 'HOURS' },
      create: { code: 'HOURS', name: 'Машино-часы', unit: 'час' },
      update: {},
    });
    const stage = await db.stage.findUniqueOrThrow({ where: { code: 'S1' } });
    const article = await db.costArticle.findUniqueOrThrow({ where: { code: 'CONV' } });
    const existingRule = await db.allocationRule.findUnique({ where: { code: 'R1' } });
    if (!existingRule) {
      const objects = await db.costObject.findMany({ where: { code: { in: ['A', 'B'] } } });
      await db.allocationRule.create({
        data: {
          code: 'R1',
          name: 'Распределение по машино-часам',
          stageId: stage.id,
          articleId: article.id,
          baseTypeId: base.id,
          targets: { create: objects.map((o) => ({ objectId: o.id })) },
        },
      });
    }
    const next = basicFixture();
    next.month = '2026-03';
    next.objects = [next.objects[0]!];
    next.rules = [];
    next.bases = [];
    next.production = [{ objectCode: 'A', completed: '1' }];
    next.costs = [{ sourceId: 'MARCH-A', articleCode: 'MAT', objectCode: 'A', amount: '100.00' }];
    const data = new DataService(db);
    const calc = new CalculationsService(db);
    for (const fixture of [basicFixture(), next]) {
      if (await db.period.findUnique({ where: { month: fixture.month } })) continue;
      const period = await db.period.create({ data: { month: fixture.month, mode: fixture.mode } });
      for (const row of fixture.costs) await data.save(period.id, 'COSTS', row, economist.id);
      for (const row of fixture.bases) await data.save(period.id, 'BASES', row, economist.id);
      for (const row of fixture.production) await data.save(period.id, 'PRODUCTION', row, economist.id);
      const result = await calc.run(period.id, economist.id);
      if (!(result.result as unknown as { ok: boolean }).ok)
        throw new Error(`Не прошёл контрольный пример ${fixture.month}: ${JSON.stringify(result.result)}`);
      await calc.approve(result.id, approver.id);
      console.log(`Контрольный пример ${fixture.month}: сохранён и проверен.`);
    }
  } finally {
    await db.$disconnect();
  }
}

void prepareTestData().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
