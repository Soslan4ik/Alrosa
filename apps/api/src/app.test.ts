import 'reflect-metadata';
import request from 'supertest';
import ExcelJS from 'exceljs';
import type { INestApplication } from '@nestjs/common';
import { createApp } from './app';
import { Database } from './db';
import { parse as parseCsv } from 'csv-parse/sync';
import type { CalculationResult } from '@alrosa/core';
const base = '/api/v1';
const suite = process.env.TEST_DATABASE_URL ? describe : describe.skip;
suite('PostgreSQL-backed API', () => {
  let app: INestApplication;
  let db: Database;
  let econ: ReturnType<typeof request.agent>;
  let head: ReturnType<typeof request.agent>;
  let admin: ReturnType<typeof request.agent>;
  let periods: { id: string; month: string }[];
  let basicId: string;
  let approvedId: string;
  const post = (agent: ReturnType<typeof request.agent>, path: string) =>
    agent.post(base + path).set('X-Alrosa-Request', '1');
  const period = (month: string) => periods.find((p) => p.month === month)!.id;
  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    app = await createApp(true);
    await app.init();
    db = app.get(Database);
    async function login(email: string) {
      const agent = request.agent(app.getHttpServer());
      await post(agent, '/auth/login').send({ email, password: process.env.SEED_PASSWORD }).expect(201);
      return agent;
    }
    econ = await login('eco@alrosa.ru');
    head = await login('dir@alrosa.ru');
    admin = await login('admin@alrosa.ru');
    periods = (await econ.get(base + '/periods').expect(200)).body as typeof periods;
    basicId = period('2026-01');
  }, 30000);
  afterAll(async () => {
    if (app) await app.close();
  });
  test('health, session and role boundaries', async () => {
    await request(app.getHttpServer())
      .get(base + '/health')
      .expect(200);
    await request(app.getHttpServer())
      .get(base + '/periods')
      .expect(401);
    await econ
      .post(base + '/periods')
      .send({})
      .expect(403);
    await post(econ, '/catalogues/divisions').send({ code: 'NO', name: 'No' }).expect(403);
    await post(head, '/periods/' + basicId + '/costs')
      .send({})
      .expect(403);
    const me = await econ.get(base + '/auth/me').expect(200);
    expect(me.body.role).toBe('ECONOMIST');
    expect(me.body.passwordHash).toBeUndefined();
  });
  test('basic result and immutable approval', async () => {
    const response = await post(econ, '/periods/' + basicId + '/calculate').expect(201);
    const result = response.body.result as CalculationResult;
    expect(result.rows.map((r) => r.completedCost)).toEqual(['1000000.00', '500000.00']);
    approvedId = response.body.id as string;
    await post(econ, '/calculations/' + approvedId + '/approve').expect(403);
    await post(head, '/calculations/' + approvedId + '/approve').expect(201);
    const saved = await head.get(base + '/calculations/' + approvedId).expect(200);
    expect(saved.body.active).toBe(true);
    const repeated = await head.get(base + '/calculations/' + approvedId + '/reproduce').expect(200);
    expect(repeated.body.matches).toBe(true);
    await expect(
      db.$executeRaw`UPDATE "Calculation" SET result = '{}'::jsonb WHERE id = ${approvedId}::uuid`,
    ).rejects.toThrow();
    await expect(db.$executeRaw`DELETE FROM "Calculation" WHERE id = ${approvedId}::uuid`).rejects.toThrow();
    expect((await head.get(base + '/calculations/' + approvedId)).body.result).toEqual(result);
  });
  test('manual entry changes inputs once and preserves an approved version', async () => {
    const row = {
      sourceId: 'MANUAL-NEW',
      articleCode: 'MAT',
      amount: '0.01',
      objectCode: 'A',
    };
    const before = await db.costEntry.count({ where: { periodId: basicId } });
    await post(econ, '/periods/' + basicId + '/costs')
      .send(row)
      .expect(201);
    await post(econ, '/periods/' + basicId + '/costs')
      .send(row)
      .expect(400);
    expect(await db.costEntry.count({ where: { periodId: basicId } })).toBe(before + 1);
    const saved = (await head.get(base + '/calculations/' + approvedId)).body;
    expect(saved.fresh).toBe(false);
    expect(saved.result.rows[0].completedCost).toBe('1000000.00');
    await post(head, '/calculations/' + approvedId + '/approve').expect(409);
  });
  test('import, commit and template endpoints are unavailable and cannot write data', async () => {
    const before = { batches: await db.importBatch.count(), costs: await db.costEntry.count() };
    for (const kind of ['COSTS', 'PRODUCTION', 'BASES', 'OPENINGS']) {
      await post(econ, '/periods/' + basicId + '/imports/' + kind + '/preview')
        .attach('file', Buffer.from('sourceId;amount\nNEW;1.00\n'), 'data.csv')
        .expect(404);
      for (const format of ['csv', 'xlsx'])
        await econ.get(base + '/templates/' + kind + '/' + format).expect(404);
    }
    await post(econ, '/imports/00000000-0000-4000-8000-000000000001/commit').expect(404);
    expect(await db.importBatch.count()).toBe(before.batches);
    expect(await db.costEntry.count()).toBe(before.costs);
  });
  test('all three report formats are generated from the saved version', async () => {
    const json = await head.get(base + '/calculations/' + approvedId + '/export/json').expect(200);
    expect(json.body.Паспорт['Методика расчёта']).toBe('Базовая модель');
    expect(json.body.Паспорт.Статус).toBe('Утверждена');
    expect(json.body.Калькуляция[0]).toEqual({
      Объект: 'Объект A',
      'Выпуск, карат': '1000.000000',
      'Стоимость выпуска, руб.': '1000000.00',
      'Себестоимость, руб./карат': '1000.000000',
    });
    expect(JSON.stringify(json.body)).not.toMatch(
      /BASIC_V1|MATERIALS|CONVERSION|ALLOCATED|BALANCE_OK|snapshotHash|createdById|objectCode/,
    );
    const csv = await head.get(base + '/calculations/' + approvedId + '/export/csv').expect(200);
    const csvRows = parseCsv(csv.text, { bom: true, delimiter: ';' }) as string[][];
    expect(csvRows[0]).toEqual([
      'Объект',
      'Выпуск, карат',
      'Стоимость выпуска, руб.',
      'Себестоимость, руб./карат',
    ]);
    expect(csvRows[1]!.slice(0, 3)).toEqual(['Объект A', '1000.000000', '1000000.00']);
    const xlsx = await head
      .get(base + '/calculations/' + approvedId + '/export/xlsx')
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(xlsx.body as never);
    expect(workbook.worksheets.map((s) => s.name)).toEqual([
      'Паспорт',
      'Итоги',
      'Калькуляция',
      'Группы затрат',
      'Распределение',
      'Проверки',
    ]);
    expect(workbook.getWorksheet('Калькуляция')!.getCell('C2').value).toBe('1000000.00');
    expect(workbook.getWorksheet('Калькуляция')!.getCell('A2').value).toBe('Объект A');
    expect(workbook.getWorksheet('Группы затрат')!.getCell('B2').value).toBe('Материалы');
    expect(workbook.getWorksheet('Распределение')!.getCell('A2').value).toBe('Прямые');
    expect(workbook.getWorksheet('Паспорт')!.getCell('B5').value).toBe('Утверждена');
    expect(workbook.getWorksheet('Проверки')!.getCell('A2').value).toBe('Информация');
    for (const sheet of workbook.worksheets)
      sheet.eachRow((row) =>
        row.eachCell((cell) => {
          expect(String(cell.value)).not.toMatch(
            /BASIC_V1|MATERIALS|CONVERSION|ALLOCATED|BALANCE_OK|snapshotHash|createdById|objectCode/,
          );
        }),
      );
    await head.get(base + '/calculations/' + approvedId + '/export/unknown').expect(400);
  });
  test('reports retain saved names after a catalogue is renamed', async () => {
    const object = await db.costObject.findUniqueOrThrow({ where: { code: 'A' } });
    await db.costObject.update({ where: { id: object.id }, data: { name: 'Новое название объекта' } });
    try {
      const report = await head.get(base + '/calculations/' + approvedId + '/export/json').expect(200);
      expect(report.body.Калькуляция[0].Объект).toBe('Объект A');
    } finally {
      await db.costObject.update({ where: { id: object.id }, data: { name: object.name } });
    }
  });
  test('legacy storage position is not a required calculation input', async () => {
    const scope = await db.stage.findFirstOrThrow({ orderBy: { position: 'asc' } });
    await db.stage.update({ where: { id: scope.id }, data: { position: 7 } });
    try {
      const calculation = await post(econ, '/periods/' + basicId + '/calculate').expect(201);
      expect(calculation.body.result.ok).toBe(true);
      expect(calculation.body.result.totals.finalOutput).toBe('1500000.01');
      const refs = (await econ.get(base + '/catalogues').expect(200)).body;
      expect(refs.rules.some((rule: { code: string }) => rule.code === 'R1')).toBe(true);
      expect(refs.stages).toBeUndefined();
    } finally {
      await db.stage.update({ where: { id: scope.id }, data: { position: scope.position } });
    }
  });
  test('only basic periods and inputs are available; archived records are preserved', async () => {
    for (const mode of ['WIP_WA_V1', 'CHAIN_WA_V1'])
      await post(econ, '/periods').send({ month: '1901-01', mode }).expect(400);
    await post(admin, '/catalogues/stages').send({ code: 'NEW', name: 'Новый', position: 2 }).expect(400);
    await post(econ, '/periods/' + basicId + '/openings')
      .send({})
      .expect(404);
    const refs = (await econ.get(base + '/catalogues').expect(200)).body;
    expect(refs.stages).toBeUndefined();
    const data = (await econ.get(base + '/periods/' + basicId + '/data').expect(200)).body;
    expect(data.openings).toBeUndefined();
    expect(data.production[0].stage).toBeUndefined();
    expect(data.production[0].ending).toBeUndefined();
    const legacy = await db.period.create({ data: { month: '1902-01', mode: 'WIP_WA_V1' } });
    const before = legacy.revision;
    await econ.get(base + '/periods/' + legacy.id + '/data').expect(404);
    await post(econ, '/periods/' + legacy.id + '/calculate').expect(404);
    await post(econ, '/periods/' + legacy.id + '/production')
      .send({ objectCode: 'A', completed: '1' })
      .expect(404);
    const periods = (await econ.get(base + '/periods').expect(200)).body as { id: string }[];
    expect(periods.some((period) => period.id === legacy.id)).toBe(false);
    expect((await db.period.findUniqueOrThrow({ where: { id: legacy.id } })).revision).toBe(before);
    const report = await head.get(base + '/calculations/' + approvedId + '/export/json').expect(200);
    expect(JSON.stringify(report.body)).not.toMatch(/НЗП|[Пп]ередел|[Ээ]квивалент/);
  });
  test('zero allocation base blocks successful result and approval', async () => {
    for (const objectCode of ['A', 'B'])
      await post(econ, '/periods/' + basicId + '/bases')
        .send({ objectCode, baseCode: 'HOURS', value: '0' })
        .expect(201);
    const response = (await post(econ, '/periods/' + basicId + '/calculate').expect(201)).body;
    expect(response.result.ok).toBe(false);
    expect(response.result.rows).toEqual([]);
    expect(response.result.diagnostics[0].code).toBe('ZERO_BASE');
    expect((await head.get(base + '/calculations/' + response.id + '/reproduce')).body.matches).toBe(true);
    await post(head, '/calculations/' + response.id + '/approve').expect(400);
  });
  test('validation rejects numeric JSON, removed fields and unknown properties', async () => {
    await post(econ, '/periods/' + basicId + '/bases')
      .send({ objectCode: 'A', baseCode: 'HOURS', value: '100000000000000' })
      .expect(400);
    await post(econ, '/periods/' + basicId + '/bases')
      .send({ objectCode: 'A', baseCode: 'HOURS', value: 10 })
      .expect(400);
    await post(econ, '/periods/' + basicId + '/production')
      .send({ objectCode: 'A', completed: '1000', ending: '1' })
      .expect(400);
    await post(econ, '/periods').send({ month: '2026-13', mode: 'BASIC_V1' }).expect(400);
    await post(econ, '/periods').send({ month: '2027-01', mode: 'BASIC_V1', unexpected: true }).expect(400);
  });
  test('unrelated reference additions preserve freshness; used units invalidate it', async () => {
    const march = period('2026-03');
    const versions = (await econ.get(base + '/periods/' + march + '/calculations')).body;
    const id = versions[0].id;
    expect((await head.get(base + '/calculations/' + id)).body.fresh).toBe(true);
    await post(admin, '/catalogues/divisions')
      .send({ code: 'UNUSED', name: 'Unrelated division' })
      .expect(201);
    expect((await head.get(base + '/calculations/' + id)).body.fresh).toBe(true);
    const basic = (await post(econ, '/periods/' + basicId + '/calculate')).body;
    await post(admin, '/catalogues/baseTypes')
      .send({ code: 'HOURS', name: 'Machine hours', unit: 'minute' })
      .expect(201);
    expect((await head.get(base + '/calculations/' + basic.id)).body.fresh).toBe(false);
    expect((await head.get(base + '/calculations/' + id)).body.fresh).toBe(true);
  });
  test.each([
    { kind: 'divisions', prefix: 'DIV', fields: {} },
    { kind: 'objects', prefix: 'OBJ', fields: { divisionCode: 'D1' } },
    { kind: 'articles', prefix: 'ART', fields: { component: 'MATERIALS' } },
    { kind: 'baseTypes', prefix: 'BASE', fields: { unit: 'час' } },
  ])('$kind assigns a code and preserves it when edited', async ({ kind, prefix, fields }) => {
    const created = await post(admin, '/catalogues/' + kind)
      .send({ name: 'Новая запись', ...fields })
      .expect(201);
    expect(created.body.code).toMatch(new RegExp('^' + prefix + '-\\d{4,}$'));
    const updated = await post(admin, '/catalogues/' + kind)
      .send({ code: created.body.code, name: 'Изменённая запись', ...fields })
      .expect(201);
    expect(updated.body.id).toBe(created.body.id);
    expect(updated.body.code).toBe(created.body.code);
    expect(updated.body.name).toBe('Изменённая запись');
    const rows = (await admin.get(base + '/catalogues').expect(200)).body[kind] as { code: string }[];
    expect(rows.filter((row) => row.code === created.body.code)).toHaveLength(1);
  });
  test('automatic codes skip existing codes and concurrent creates stay distinct', async () => {
    const existing = await post(admin, '/catalogues/divisions')
      .send({ code: 'DIV-0002', name: 'Существующая запись' })
      .expect(201);
    const created = await Promise.all(
      ['Первая запись', 'Вторая запись'].map((name) =>
        post(admin, '/catalogues/divisions').send({ name }).expect(201),
      ),
    );
    expect(new Set(created.map((response) => response.body.code)).size).toBe(2);
    expect(created.every((response) => response.body.code !== existing.body.code)).toBe(true);
    const rows = (await admin.get(base + '/catalogues').expect(200)).body.divisions as {
      id: string;
      name: string;
    }[];
    expect(rows.find((row) => row.id === existing.body.id)?.name).toBe('Существующая запись');
    await post(admin, '/catalogues/divisions').send({ name: 'Ошибка', unexpected: true }).expect(400);
    await post(admin, '/catalogues/divisions').send({ name: 'Ошибка', code: '' }).expect(400);
  });
  test('administrator can enter data, calculate and approve without changing roles', async () => {
    const input = { month: '1900-01' };
    await admin
      .post(base + '/periods')
      .send(input)
      .expect(403);
    await request(app.getHttpServer())
      .post(base + '/periods')
      .set('X-Alrosa-Request', '1')
      .send(input)
      .expect(401);
    const created = await post(admin, '/periods').send(input).expect(201);
    const path = '/periods/' + created.body.id;
    await post(admin, path + '/production')
      .send({
        objectCode: 'A',
        completed: '1',
      })
      .expect(201);
    await post(admin, path + '/bases')
      .send({
        objectCode: 'A',
        baseCode: 'HOURS',
        value: '1',
      })
      .expect(201);
    const cost = {
      sourceId: 'ADMIN-COST',
      articleCode: 'MAT',
      objectCode: 'A',
      amount: '100.00',
    };
    await post(admin, path + '/costs')
      .send(cost)
      .expect(201);
    const spare = await post(admin, path + '/costs')
      .send({ ...cost, sourceId: 'ADMIN-DELETE', amount: '1.00' })
      .expect(201);
    await admin
      .delete(base + path + '/costs/' + spare.body.id)
      .set('X-Alrosa-Request', '1')
      .expect(200);
    const calculation = await post(admin, path + '/calculate').expect(201);
    expect(calculation.body.result.ok).toBe(true);
    expect(calculation.body.result.rows[0].completedCost).toBe('100.00');
    await post(admin, '/calculations/' + calculation.body.id + '/approve').expect(201);
    const saved = await admin.get(base + '/calculations/' + calculation.body.id).expect(200);
    expect(saved.body.active).toBe(true);
    expect(saved.body.status).toBe('APPROVED');
    const actor = await admin.get(base + '/auth/me').expect(200);
    expect(actor.body.role).toBe('ADMIN');
    const stored = await db.calculation.findUniqueOrThrow({ where: { id: calculation.body.id } });
    expect(stored.createdById).toBe(actor.body.id);
    expect(stored.approvedById).toBe(actor.body.id);
    expect(
      (await admin.get(base + '/calculations/' + calculation.body.id + '/reproduce').expect(200)).body
        .matches,
    ).toBe(true);
    await admin.get(base + '/calculations/' + calculation.body.id + '/export/json').expect(200);
    await admin.get(base + '/users').expect(200);
    await econ.get(base + '/users').expect(403);
    await head.get(base + '/users').expect(403);
    await post(head, '/periods').send({ month: '1900-02', mode: 'BASIC_V1' }).expect(403);
    await post(admin, path + '/costs')
      .send({ ...cost, sourceId: 'ADMIN-REVISION', amount: '1.00' })
      .expect(201);
    await post(admin, '/calculations/' + calculation.body.id + '/approve').expect(409);
  });
  test('optional documents and cost editing preserve row identity and saved calculations', async () => {
    const createdPeriod = (await post(econ, '/periods').send({ month: '2088-01' }).expect(201)).body;
    const path = '/periods/' + createdPeriod.id;
    const input = { articleCode: 'MAT', objectCode: 'A', amount: '100.00' };
    const created = (
      await post(econ, path + '/costs')
        .send(input)
        .expect(201)
    ).body;
    expect(created.document).toBeNull();
    const blank = (
      await post(econ, path + '/costs')
        .send({ ...input, amount: '0.00', document: '   ' })
        .expect(201)
    ).body;
    expect(blank.document).toBeNull();
    expect(blank.sourceId).not.toBe(created.sourceId);
    for (let i = 0; i < 2; i++)
      await post(econ, path + '/costs')
        .send({ ...input, amount: '0.00', document: 'Счёт № 42' })
        .expect(201);
    await post(econ, path + '/production')
      .send({ objectCode: 'A', completed: '1' })
      .expect(201);
    const calculation = (await post(econ, path + '/calculate').expect(201)).body;
    expect(calculation.result.rows[0].completedCost).toBe('100.00');
    await post(head, '/calculations/' + calculation.id + '/approve').expect(201);
    const edit = { ...input, document: 'Акт № 7', amount: '125.50' };
    const endpoint = base + path + '/costs/' + created.id;
    await econ.put(endpoint).send(edit).expect(403);
    await head.put(endpoint).set('X-Alrosa-Request', '1').send(edit).expect(403);
    const updated = (await econ.put(endpoint).set('X-Alrosa-Request', '1').send(edit).expect(200)).body;
    expect(updated.id).toBe(created.id);
    expect(updated.sourceId).toBe(created.sourceId);
    expect(updated.document).toBe('Акт № 7');
    expect(await db.costEntry.count({ where: { periodId: createdPeriod.id } })).toBe(4);
    const history = (await head.get(base + '/calculations/' + calculation.id).expect(200)).body;
    expect(history.fresh).toBe(false);
    expect(history.result.rows[0].completedCost).toBe('100.00');
    expect(
      history.snapshot.costs.find((row: { sourceId: string }) => row.sourceId === created.sourceId).document,
    ).toBeNull();
    const next = (await post(econ, path + '/calculate').expect(201)).body;
    expect(next.result.rows[0].completedCost).toBe('125.50');
    const report = (await head.get(base + '/calculations/' + next.id + '/export/json').expect(200)).body;
    expect(
      report.Распределение.some((row: Record<string, string>) => row['Исходные документы'] === 'Акт № 7'),
    ).toBe(true);
    await admin
      .put(endpoint)
      .set('X-Alrosa-Request', '1')
      .send({ ...edit, document: '' })
      .expect(200);
    expect((await db.costEntry.findUniqueOrThrow({ where: { id: created.id } })).document).toBeNull();
    const savedReport = (await head.get(base + '/calculations/' + next.id + '/export/json').expect(200)).body;
    expect(savedReport.Распределение).toEqual(report.Распределение);
    await econ
      .put(endpoint)
      .set('X-Alrosa-Request', '1')
      .send({ ...edit, sourceId: 'REPLACEMENT' })
      .expect(400);
    await econ
      .put(base + '/periods/' + basicId + '/costs/' + created.id)
      .set('X-Alrosa-Request', '1')
      .send(edit)
      .expect(404);
    await econ
      .put(endpoint)
      .set('X-Alrosa-Request', '1')
      .send({ articleCode: 'CONV', ruleCode: 'R1', amount: '125.50' })
      .expect(200);
    const indirect = await db.costEntry.findUniqueOrThrow({ where: { id: created.id } });
    expect(indirect.objectId).toBeNull();
    expect(indirect.ruleId).not.toBeNull();
    expect(await db.auditEvent.count({ where: { action: 'UPDATE_COSTS', entityId: created.id } })).toBe(3);
  });
  test('editing costs preserves correction references and rejects inconsistent totals atomically', async () => {
    const p = (await post(econ, '/periods').send({ month: '2088-02' }).expect(201)).body;
    const path = '/periods/' + p.id;
    const input = { articleCode: 'MAT', objectCode: 'A', amount: '100.00' };
    const original = (
      await post(econ, path + '/costs')
        .send(input)
        .expect(201)
    ).body;
    const correction = (
      await post(econ, path + '/costs')
        .send({ ...input, amount: '-25.00', correctionOf: original.sourceId })
        .expect(201)
    ).body;
    const update = (id: string, value: unknown) =>
      econ
        .put(base + path + '/costs/' + id)
        .set('X-Alrosa-Request', '1')
        .send(value as object);
    const before = await db.period.findUniqueOrThrow({ where: { id: p.id } });
    await update(original.id, { ...input, amount: '20.00' }).expect(400);
    await update(original.id, { ...input, objectCode: 'B' }).expect(400);
    expect((await db.period.findUniqueOrThrow({ where: { id: p.id } })).revision).toBe(before.revision);
    expect((await db.costEntry.findUniqueOrThrow({ where: { id: original.id } })).amount.toFixed(2)).toBe(
      '100.00',
    );
    await update(original.id, { ...input, amount: '200.00', document: 'Изменённый документ' }).expect(200);
    await update(correction.id, { ...input, amount: '-150.00', correctionOf: original.sourceId }).expect(200);
    const saved = await db.costEntry.findUniqueOrThrow({ where: { id: correction.id } });
    expect(saved.correctionOfId).toBe(original.id);
    expect(saved.sourceId).toBe(correction.sourceId);
    await update(correction.id, { ...input, amount: '-300.00', correctionOf: original.sourceId }).expect(400);
    await update(correction.id, { ...input, amount: '-1.00', correctionOf: correction.sourceId }).expect(400);
    await update(original.id, { ...input, amount: '100.00' }).expect(400);
  });
  test('session logout and audit are persistent', async () => {
    const events = await head.get(base + '/audit').expect(200);
    expect(events.body.some((e: { action: string }) => e.action === 'APPROVE')).toBe(true);
    await post(econ, '/auth/logout').expect(201);
    await econ.get(base + '/auth/me').expect(401);
  });
});
