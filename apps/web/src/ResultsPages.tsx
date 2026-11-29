import { useState } from 'react';
import { App, Button, Card, Dropdown, Empty, Select, Space, Table, Tabs, Tag, Tooltip } from 'antd';
import {
  ApartmentOutlined,
  CalculatorOutlined,
  CheckCircleOutlined,
  DownloadOutlined,
  FileTextOutlined,
  HistoryOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { ComponentResult, ObjectResult } from '@alrosa/core';
import { api, download, post } from './api';
import { BrandMark } from './BrandMark';
import {
  FreshTag,
  NeedPeriod,
  Notices,
  PageTitle,
  StatusText,
  canActAs,
  useAction,
  useVersions,
  useWorkspace,
} from './common';
import { COMPONENT_LABELS, format, formatQuantity, costDocument, type Calculation } from './types';
export function Metrics({ calculation }: { calculation: Calculation }) {
  const t = calculation.result.totals;
  return (
    <div className="metrics">
      {[
        { label: 'Прямые затраты', value: t.directCosts, icon: <FileTextOutlined /> },
        { label: 'Косвенные затраты', value: t.allocatedCosts, icon: <ApartmentOutlined /> },
        { label: 'Стоимость выпуска', value: t.finalOutput, icon: <BrandMark />, total: true },
      ].map(({ label, value, icon, total }) => (
        <Card key={label} className={total ? 'metric-total' : undefined}>
          <div className="metric-heading">
            <span className="metric-icon" aria-hidden="true">
              {icon}
            </span>
            <div className="metric-label">{label}</div>
          </div>
          <div className="metric-value">{format(value)}</div>
          <div className="metric-unit">рублей</div>
        </Card>
      ))}
    </div>
  );
}
export function CalculatePage() {
  const w = useWorkspace();
  const versions = useVersions();
  const action = useAction();
  const latest = versions.data?.[0];
  return (
    <>
      <PageTitle
        title="Проверка калькуляции"
        action={
          canActAs(w.user, 'ECONOMIST') && (
            <Button
              aria-label="Рассчитать новую версию"
              type="primary"
              icon={<CalculatorOutlined />}
              loading={action.busy}
              disabled={!w.periodId}
              onClick={() =>
                void action.run(async () => {
                  await post(`/periods/${w.periodId}/calculate`);
                  await w.reload();
                }, 'Новая версия сохранена. Проверьте протокол.')
              }
            >
              Рассчитать новую версию
            </Button>
          )
        }
      />
      <NeedPeriod>
        {latest ? (
          <>
            <Card
              title={
                <Space>
                  Протокол версии {latest.version}
                  <FreshTag fresh={latest.fresh} active={latest.active} />
                </Space>
              }
              extra={<Link to={`/results?v=${latest.id}`}>Открыть калькуляцию →</Link>}
            >
              <Notices diagnostics={latest.result.diagnostics} />
            </Card>
            {latest.result.ok && <Metrics calculation={latest} />}
          </>
        ) : (
          <Card>
            <Empty description="Расчётов пока нет. Добавьте исходные данные и запустите новую версию." />
          </Card>
        )}
      </NeedPeriod>
    </>
  );
}
function ComponentTable({ row }: { row: ObjectResult }) {
  return (
    <Table<ComponentResult>
      rowKey="component"
      size="small"
      pagination={false}
      dataSource={row.components}
      columns={[
        { title: 'Группа затрат', render: (_, group) => COMPONENT_LABELS[group.component] },
        { title: 'Сумма, руб.', align: 'right', render: (_, group) => format(group.amount) },
      ]}
    />
  );
}
interface Comparison {
  objectCode: string;
  from: string;
  to: string;
  delta: string;
  percent: string | null;
}
function ComparisonPanel({ versions, selected }: { versions: Calculation[]; selected: Calculation }) {
  const [leftId, setLeftId] = useState('');
  const left = versions.find((v) => v.id === leftId)?.id ?? versions.find((v) => v.id !== selected.id)?.id;
  const comparison = useQuery({
    queryKey: ['comparison', left, selected.id],
    queryFn: () => api<Comparison[]>(`/calculations/${left}/compare/${selected.id}`),
    enabled: Boolean(left),
  });
  if (versions.length < 2) return <Empty description="Для сравнения нужны две версии одного периода." />;
  return (
    <>
      <Space wrap>
        <span>Сравнить с версией</span>
        <Select
          value={left}
          style={{ minWidth: 200 }}
          onChange={setLeftId}
          options={versions
            .filter((v) => v.id !== selected.id)
            .map((v) => ({ value: v.id, label: `Версия ${v.version}` }))}
        />
        <span>→ версия {selected.version}</span>
      </Space>
      <Table<Comparison>
        rowKey={(r) => r.objectCode}
        loading={comparison.isPending}
        dataSource={comparison.data}
        columns={[
          { title: 'Объект', dataIndex: 'objectCode' },
          { title: 'Было, руб.', render: (_, r) => format(r.from) },
          { title: 'Стало, руб.', render: (_, r) => format(r.to) },
          { title: 'Разница, руб.', render: (_, r) => format(r.delta) },
          { title: 'Изменение, %', render: (_, r) => format(r.percent) },
        ]}
      />
    </>
  );
}
export function ResultsPage() {
  const w = useWorkspace();
  const versions = useVersions();
  const [params, setParams] = useSearchParams();
  const action = useAction();
  const selected = versions.data?.find((v) => v.id === params.get('v')) ?? versions.data?.[0];
  const detail = useQuery({
    queryKey: ['calculation', selected?.id],
    queryFn: () => api<Calculation>(`/calculations/${selected!.id}`),
    enabled: Boolean(selected),
  });
  const c = detail.data;
  const result = c?.result;
  const exportMenu = {
    items: ['xlsx', 'csv', 'json'].map((key) => ({ key, label: `Скачать ${key.toUpperCase()}` })),
    onClick: ({ key }: { key: string }) =>
      void action.run(() =>
        download(
          `/calculations/${c!.id}/export/${key}`,
          `costing-${w.data?.period.month}-v${c!.version}.${key}`,
        ),
      ),
  };
  const columns = [
    {
      title: 'Объект',
      key: 'object',
      render: (_: unknown, row: ObjectResult) => <Tag>{row.objectCode}</Tag>,
    },
    {
      title: 'Выпуск, карат',
      key: 'completed',
      align: 'right' as const,
      render: (_: unknown, r: ObjectResult) => formatQuantity(r.completed),
    },
    {
      title: 'Стоимость выпуска, руб.',
      key: 'cost',
      align: 'right' as const,
      render: (_: unknown, r: ObjectResult) => <strong className="amount">{format(r.completedCost)}</strong>,
    },
    {
      title: 'Руб./карат',
      key: 'unit',
      align: 'right' as const,
      render: (_: unknown, r: ObjectResult) => format(r.unitCost, 6),
    },
  ];
  return (
    <>
      <PageTitle
        title="Калькуляция и версии"
        action={
          c && (
            <Dropdown menu={exportMenu} trigger={['click']}>
              <Button aria-label="Экспорт" icon={<DownloadOutlined />}>
                Экспорт
              </Button>
            </Dropdown>
          )
        }
      />
      <NeedPeriod>
        {!selected ? (
          <Empty description="Сначала выполните расчёт." />
        ) : !c || !result ? (
          <Card loading />
        ) : (
          <>
            <Card className="version-toolbar">
              <Space wrap>
                <Select
                  aria-label="Версия расчёта"
                  value={selected.id}
                  onChange={(id) => setParams({ v: id })}
                  style={{ minWidth: 190 }}
                  options={versions.data?.map((v) => ({
                    value: v.id,
                    label: `Версия ${v.version} - ${v.status === 'APPROVED' ? 'утверждена' : 'рассчитана'}`,
                  }))}
                />
                <FreshTag fresh={c.fresh} active={c.active} />
              </Space>
              <Space wrap>
                <Button
                  aria-label="Воспроизвести"
                  disabled={!c.reproducible}
                  icon={<HistoryOutlined />}
                  loading={action.busy}
                  onClick={() =>
                    void action.run(async () => {
                      const r = await api<{ matches: boolean }>(`/calculations/${c.id}/reproduce`);
                      if (!r.matches) throw new Error('Результат не совпал с сохранённой версией.');
                    }, 'Расчёт воспроизведён. Результат полностью совпал.')
                  }
                >
                  Воспроизвести
                </Button>
                {canActAs(w.user, 'APPROVER') && (
                  <Tooltip
                    title={
                      !c.fresh
                        ? 'Создайте новый расчёт на актуальных данных.'
                        : !result.ok
                          ? 'Исправьте ошибки расчёта.'
                          : ''
                    }
                  >
                    <Button
                      aria-label="Утвердить версию"
                      type="primary"
                      icon={<CheckCircleOutlined />}
                      disabled={!c.fresh || !result.ok || c.status === 'APPROVED'}
                      loading={action.busy}
                      onClick={() =>
                        void action.run(async () => {
                          await post(`/calculations/${c.id}/approve`);
                          await w.reload();
                        }, 'Версия утверждена.')
                      }
                    >
                      Утвердить версию
                    </Button>
                  </Tooltip>
                )}
              </Space>
            </Card>
            {!c.fresh && (
              <StatusText tone="warning">
                Эта версия больше не отражает текущие данные или правила. Исторический результат сохранён. Для
                нового утверждения выполните пересчёт.
              </StatusText>
            )}
            <Metrics calculation={c} />
            <Card>
              <Tabs
                items={[
                  {
                    key: 'calculation',
                    label: 'Калькуляция',
                    children: (
                      <>
                        <Table<ObjectResult>
                          rowKey={(r) => r.objectCode}
                          columns={columns}
                          dataSource={result.rows}
                          scroll={{ x: 740 }}
                          pagination={false}
                          expandable={{ expandedRowRender: (row) => <ComponentTable row={row} /> }}
                        />
                        <p className="help">
                          Раскройте строку для просмотра состава затрат. Во вкладке «Распределение» показаны
                          базы, суммы и источники.
                        </p>
                        <Notices diagnostics={result.diagnostics} />
                      </>
                    ),
                  },
                  {
                    key: 'allocation',
                    label: 'Распределение',
                    children: (
                      <Table
                        rowKey={(_, i) => String(i)}
                        dataSource={result.allocations}
                        scroll={{ x: 1000 }}
                        columns={[
                          { title: 'Объект', dataIndex: 'objectCode' },
                          { title: 'Статья', dataIndex: 'articleCode' },
                          {
                            title: 'Способ',
                            render: (_, r) => (r.kind === 'DIRECT' ? 'Прямое отнесение' : r.ruleCode),
                          },
                          { title: 'База', render: (_, r) => formatQuantity(r.baseValue) },
                          { title: 'Сумма, руб.', render: (_, r) => format(r.amount) },
                          {
                            title: 'Источники',
                            render: (_, row) =>
                              row.sourceIds
                                .map((id) =>
                                  costDocument(c.snapshot?.costs.find((cost) => cost.sourceId === id)),
                                )
                                .join(', '),
                          },
                        ]}
                      />
                    ),
                  },
                  {
                    key: 'inputs',
                    label: 'Исходные документы',
                    children: (
                      <Table
                        rowKey="sourceId"
                        dataSource={c.snapshot?.costs}
                        columns={[
                          { title: 'Документ', render: (_, row) => costDocument(row) },
                          { title: 'Статья', dataIndex: 'articleCode' },
                          { title: 'Объект / правило', render: (_, r) => r.objectCode ?? r.ruleCode },
                          { title: 'Сумма, руб.', render: (_, r) => format(r.amount) },
                        ]}
                      />
                    ),
                  },
                  {
                    key: 'comparison',
                    label: 'Сравнение',
                    children: <ComparisonPanel versions={versions.data ?? []} selected={c} />,
                  },
                  {
                    key: 'history',
                    label: 'История',
                    children: (
                      <Table
                        rowKey="id"
                        dataSource={versions.data}
                        columns={[
                          { title: 'Версия', dataIndex: 'version' },
                          {
                            title: 'Создана',
                            render: (_, r) => new Date(r.createdAt).toLocaleString('ru-RU'),
                          },
                          {
                            title: 'Статус',
                            render: (_, r) =>
                              r.status === 'APPROVED' ? 'Утверждена' : r.result.ok ? 'Рассчитана' : 'Ошибки',
                          },
                          {
                            title: 'Актуальность',
                            render: (_, r) => <FreshTag fresh={r.fresh} active={r.active} />,
                          },
                          {
                            title: '',
                            render: (_, r) => <Button onClick={() => setParams({ v: r.id })}>Открыть</Button>,
                          },
                        ]}
                      />
                    ),
                  },
                ]}
              />
            </Card>
          </>
        )}
      </NeedPeriod>
    </>
  );
}
