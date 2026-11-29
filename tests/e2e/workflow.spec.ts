import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const password = process.env.SEED_PASSWORD ?? 'AlrosaDemo2026!';
async function login(page: Page, email = 'eco@alrosa.ru') {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Расчётные периоды', exact: true })).toBeVisible();
}
async function choosePeriod(page: Page, month: string, route: string) {
  const periods = (await (await page.request.get('/api/v1/periods')).json()) as {
    id: string;
    month: string;
  }[];
  await page.evaluate(
    (id) => localStorage.setItem('alrosa-period', id),
    periods.find((p) => p.month === month)!.id,
  );
  await page.goto(route);
  await expect(page.locator('.topbar')).toContainText(month);
}
async function select(page: Page, label: string, option: string) {
  await page.getByLabel(label, { exact: true }).click();
  await page.locator('.ant-select-item-option').filter({ hasText: option }).first().click();
}
test('eight basic-model screens with external network blocked', async ({ page, context, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const external: string[] = [];
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL!).origin) return route.continue();
    external.push(url.origin);
    return route.abort();
  });
  await login(page);
  await expect(page.locator('.milestones')).toHaveCount(0);
  await expect(page.getByText('Незавершённое производство', { exact: true })).toHaveCount(0);
  for (const [route, heading] of [
    ['/periods', 'Расчётные периоды'],
    ['/catalogues', 'Справочники'],
    ['/costs', 'Производственные затраты'],
    ['/production', 'Выпуск продукции'],
    ['/bases', 'Базы распределения'],
    ['/rules', 'Правила распределения'],
    ['/calculate', 'Проверка калькуляции'],
    ['/results', 'Калькуляция и версии'],
  ]) {
    await choosePeriod(page, '2026-01', route!);
    await expect(page.getByRole('heading', { name: heading!, exact: true })).toBeVisible();
    await expect(page.locator('.ant-spin-spinning')).toHaveCount(0);
    await expect(page.locator('.ant-spin-blur')).toHaveCount(0);
    await expect(page.locator('.ant-alert')).toHaveCount(0);
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await expect(page.locator('.result-footer')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/НЗП|передел|эквивалентный/i);
    await expect(page.getByText('Импорт с предварительной проверкой', { exact: true })).toHaveCount(0);
    const cards = await page.locator('.ant-card').evaluateAll((items) =>
      items.every((item) => {
        const style = getComputedStyle(item);
        return (
          style.backgroundColor === 'rgb(255, 255, 255)' &&
          [
            style.borderTopWidth,
            style.borderRightWidth,
            style.borderBottomWidth,
            style.borderLeftWidth,
          ].every((width) => width === '0px')
        );
      }),
    );
    expect(cards).toBe(true);
    expect(await page.locator('body').innerText()).not.toContain('\u00b7');
    if (route === '/results')
      await expect(
        page.locator('.metrics .ant-card').filter({ hasText: 'Стоимость выпуска' }).locator('.metric-value'),
      ).toHaveText('1\u00a0500\u00a0000,00');
  }
  await page.getByRole('button', { name: 'Воспроизвести', exact: true }).click();
  await expect(page.getByText('Расчёт воспроизведён. Результат полностью совпал.')).toBeVisible();
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
for (const role of ['ECONOMIST', 'ADMIN'] as const) {
  test(`${role} can enter a full example and finish approval`, async ({ page }) => {
    await login(page, role === 'ADMIN' ? 'admin@alrosa.ru' : 'eco@alrosa.ru');
    const periods = (await (await page.request.get('/api/v1/periods')).json()) as { month: string }[];
    const month = Array.from(
      { length: 1200 },
      (_, i) => String(2100 + Math.floor(i / 12)) + '-' + String((i % 12) + 1).padStart(2, '0'),
    ).find((m) => !periods.some((p) => p.month === m))!;
    await page.getByRole('button', { name: 'Создать период', exact: true }).click();
    await page.getByLabel('Месяц', { exact: true }).fill(month);
    await expect(page.getByLabel('Режим калькуляции', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.locator('.ant-modal')).toHaveCount(0);
    await expect(page.locator('.topbar')).toContainText(month);
    await page.goto('/costs');
    for (const row of [
      { source: 'E2E-A', amount: '800000.00', article: 'MAT', object: 'A', rule: '' },
      { source: 'E2E-B', amount: '400000.00', article: 'MAT', object: 'B', rule: '' },
      { source: 'E2E-P', amount: '300000.00', article: 'CONV', object: '', rule: 'R1' },
    ]) {
      await page.getByRole('button', { name: 'Добавить затраты', exact: true }).click();
      await page.getByLabel('Документ', { exact: true }).fill(row.source);
      await select(page, 'Статья затрат', row.article);
      await page.getByLabel('Сумма, руб.', { exact: true }).fill(row.amount);
      if (row.object) await select(page, 'Объект калькуляции', row.object + ' -');
      else await select(page, 'Правило распределения', row.rule);
      await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await expect(page.locator('.ant-modal')).toHaveCount(0);
    }
    await page.goto('/production');
    for (const [code, quantity] of [
      ['A', '1000'],
      ['B', '500'],
    ]) {
      await page.getByRole('button', { name: 'Добавить выпуск', exact: true }).click();
      await select(page, 'Объект калькуляции', code + ' -');
      await page.getByLabel('Выпуск, карат', { exact: true }).fill(quantity!);
      await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await expect(page.locator('.ant-modal')).toHaveCount(0);
    }
    await page.goto('/bases');
    for (const [code, value] of [
      ['A', '200'],
      ['B', '100'],
    ]) {
      await page.getByRole('button', { name: 'Добавить базу', exact: true }).click();
      await select(page, 'Объект калькуляции', code + ' -');
      await select(page, 'Вид базы', 'HOURS');
      await page.getByLabel('Значение базы', { exact: true }).fill(value!);
      await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await expect(page.locator('.ant-modal')).toHaveCount(0);
    }
    await page.goto('/calculate');
    await page.getByRole('button', { name: 'Рассчитать новую версию', exact: true }).click();
    await expect(page.getByText('Баланс затрат и стоимости выпуска соблюдён.')).toBeVisible();
    await page.goto('/results');
    await expect(page.locator('.amount').filter({ hasText: '1\u00a0000\u00a0000,00' })).toBeVisible();
    if (role === 'ECONOMIST') {
      await expect(page.getByRole('button', { name: 'Утвердить версию', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Выйти', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeVisible();
      await login(page, 'dir@alrosa.ru');
      await page.goto('/results');
    }
    await page.getByRole('button', { name: 'Утвердить версию', exact: true }).click();
    await expect(page.getByText('Версия утверждена.', { exact: true })).toBeVisible();
    await expect(page.getByText('Действующая версия').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Утвердить версию', exact: true })).toBeDisabled();
    await page.goto('/costs');
    await expect(page.getByRole('button', { name: 'Добавить затраты', exact: true })).toHaveCount(
      role === 'ADMIN' ? 1 : 0,
    );
  });
}
test('narrow viewport has no page-level horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto('/results');
  await expect(page.getByRole('heading', { name: 'Калькуляция и версии', exact: true })).toBeVisible();
  const width = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(width.scroll).toBeLessThanOrEqual(width.client + 1);
  await page.goto('/calculate');
  await expect(page.getByRole('button', { name: 'Рассчитать новую версию', exact: true })).toBeVisible();
  await page.request.post('/api/v1/auth/logout', { headers: { 'X-Alrosa-Request': '1' } });
  await page.getByRole('button', { name: 'Рассчитать новую версию', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeVisible();
});

test('catalogue forms assign codes automatically and keep them on edit', async ({ page }) => {
  await login(page, 'admin@alrosa.ru');
  await page.goto('/catalogues');
  await page.getByRole('tab', { name: 'Подразделения', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить запись', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox')).toHaveCount(1);
  await expect(dialog.getByLabel(/код/i)).toHaveCount(0);
  await dialog.getByLabel('Наименование', { exact: true }).fill('Новое подразделение');
  const createdResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/catalogues/divisions') && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const created = (await (await createdResponse).json()) as { id: string; code: string };
  expect(created.code).toMatch(/^DIV-\d{4,}$/);
  await expect(dialog).toHaveCount(0);
  const row = page.locator('.ant-table-row').filter({ hasText: 'Новое подразделение' });
  await expect(row).toContainText(created.code);
  await row.getByRole('button', { name: 'Изменить', exact: true }).click();
  await expect(dialog.getByRole('textbox')).toHaveCount(1);
  await expect(dialog.getByLabel(/код/i)).toHaveCount(0);
  await dialog.getByLabel('Наименование', { exact: true }).fill('Обновлённое подразделение');
  const editedResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/catalogues/divisions') && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  const edited = (await (await editedResponse).json()) as { id: string; code: string };
  expect(edited.id).toBe(created.id);
  expect(edited.code).toBe(created.code);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.ant-table-row').filter({ hasText: 'Обновлённое подразделение' })).toContainText(
    created.code,
  );
});

test('breadcrumb menu navigates on desktop and mobile; report export stays available', async ({ page }) => {
  await login(page);
  await expect(page.locator('.sidebar-bottom')).toHaveCount(0);
  await expect(page.locator('.topbar')).not.toContainText('Экономист');
  await expect(page.locator('.sidebar')).not.toContainText('импорт');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.getByRole('button', { name: 'Выбрать раздел', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Пользователи', exact: true })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Правила', exact: true }).click();
    await expect(page).toHaveURL(/\/rules$/);
    await expect(page.getByRole('heading', { name: 'Правила распределения', exact: true })).toBeVisible();
    await expect(page.getByText('Пропорциональное распределение', { exact: true })).toHaveCount(0);
    const dimensions = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client + 1);
  }
  await choosePeriod(page, '2026-01', '/results');
  await page.getByRole('button', { name: 'Экспорт', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Скачать CSV', exact: true }).click();
  const file = await downloaded;
  const content = await readFile((await file.path())!, 'utf8');
  expect(content).toContain('Стоимость выпуска, руб.');
  expect(content).toContain('Объект A');
  expect(content).not.toContain('objectCode');
});

test('an archived selection clears when there are no basic periods', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('alrosa-period', '00000000-0000-4000-8000-000000000001'),
  );
  await page.route('**/api/v1/periods', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.continue(),
  );
  await login(page);
  await expect(page.getByText('Период базовой модели не найден.', { exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('alrosa-period'))).toBe('');
  await page.goto('/production');
  await expect(page.getByRole('button', { name: 'Добавить выпуск', exact: true })).toBeDisabled();
});

test('costs can be entered without a document and edited through the form', async ({ page }) => {
  await login(page);
  const response = await page.request.post('/api/v1/periods', {
    headers: { 'X-Alrosa-Request': '1' },
    data: { month: '2092-01' },
  });
  expect(response.ok()).toBe(true);
  const period = (await response.json()) as { id: string };
  await page.evaluate((id) => localStorage.setItem('alrosa-period', id), period.id);
  await page.goto('/costs');
  await page.getByRole('button', { name: 'Добавить затраты', exact: true }).click();
  await select(page, 'Статья затрат', 'MAT');
  await select(page, 'Объект калькуляции', 'A -');
  await page.getByLabel('Сумма, руб.', { exact: true }).fill('100.00');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const row = page.locator('.ant-table-row');
  await expect(row).toHaveCount(1);
  await expect(row.getByRole('cell', { name: '—', exact: true })).toBeVisible();
  const before = (await (await page.request.get(`/api/v1/periods/${period.id}/data`)).json()) as {
    costs: { id: string; sourceId: string }[];
  };
  await row.getByRole('button', { name: 'Изменить затраты', exact: true }).click();
  await page.getByLabel('Документ', { exact: true }).fill('Счёт № 42');
  await page.getByLabel('Сумма, руб.', { exact: true }).fill('125.50');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toContainText('Счёт № 42');
  await expect(row).toContainText('125,50');
  await row.getByRole('button', { name: 'Изменить затраты', exact: true }).click();
  await page.getByLabel('Документ', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row.getByRole('cell', { name: '—', exact: true })).toBeVisible();
  const after = (await (await page.request.get(`/api/v1/periods/${period.id}/data`)).json()) as {
    costs: { id: string; sourceId: string; document: null }[];
  };
  expect(after.costs[0]!.id).toBe(before.costs[0]!.id);
  expect(after.costs[0]!.sourceId).toBe(before.costs[0]!.sourceId);
  expect(after.costs[0]!.document).toBeNull();
});
test('output and bases display exact fractional values without trailing zero padding', async ({ page }) => {
  await login(page);
  const created = await page.request.post('/api/v1/periods', {
    headers: { 'X-Alrosa-Request': '1' },
    data: { month: '2092-02' },
  });
  const period = (await created.json()) as { id: string };
  for (const [kind, data] of [
    ['production', { objectCode: 'A', completed: '1000.125000' }],
    ['production', { objectCode: 'B', completed: '500.000000' }],
    ['bases', { objectCode: 'A', baseCode: 'HOURS', value: '200.500000' }],
    ['bases', { objectCode: 'B', baseCode: 'HOURS', value: '100.000000' }],
    ['costs', { objectCode: 'A', articleCode: 'MAT', amount: '20.00' }],
    ['costs', { objectCode: 'B', articleCode: 'MAT', amount: '10.00' }],
  ] as const) {
    const response = await page.request.post(`/api/v1/periods/${period.id}/${kind}`, {
      headers: { 'X-Alrosa-Request': '1' },
      data,
    });
    expect(response.ok()).toBe(true);
  }
  await page.evaluate((id) => localStorage.setItem('alrosa-period', id), period.id);
  await page.goto('/production');
  const a = page.locator('.ant-table-row').filter({ has: page.getByText('A', { exact: true }) });
  await expect(a.getByRole('cell', { name: '1\u00a0000,125', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '500', exact: true })).toBeVisible();
  await a.getByRole('button', { name: 'Изменить выпуск', exact: true }).click();
  await expect(page.getByLabel('Выпуск, карат', { exact: true })).toHaveValue('1000.125');
  await page.getByLabel('Выпуск, карат', { exact: true }).fill('0.000001');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(a.getByRole('cell', { name: '0,000001', exact: true })).toBeVisible();
  await page.goto('/bases');
  await expect(page.getByRole('cell', { name: '200,5', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '100', exact: true })).toBeVisible();
  const base = page.locator('.ant-table-row').filter({ has: page.getByText('A', { exact: true }) });
  await base.getByRole('button', { name: 'Изменить базу', exact: true }).click();
  await expect(page.getByLabel('Значение базы', { exact: true })).toHaveValue('200.5');
  await page.getByLabel('Значение базы', { exact: true }).fill('12345678901234.123456');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    base.getByRole('cell', { name: '12\u00a0345\u00a0678\u00a0901\u00a0234,123456', exact: true }),
  ).toBeVisible();
  await page.goto('/calculate');
  await page.getByRole('button', { name: 'Рассчитать новую версию', exact: true }).click();
  await expect(page.getByText('Баланс затрат и стоимости выпуска соблюдён.')).toBeVisible();
  await page.goto('/results');
  await expect(page.getByRole('cell', { name: '0,000001', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '500', exact: true })).toBeVisible();
  await expect(page.getByText(/Снимок входов сохранён/)).toHaveCount(0);
});
