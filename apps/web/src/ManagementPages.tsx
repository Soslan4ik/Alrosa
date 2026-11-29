import { useState } from 'react';
import { Button, Card, Popconfirm, Space, Table, Tabs, Tag } from 'antd';
import type { TableColumnsType } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, post } from './api';
import { Editor, PageTitle, canActAs, refOptions, useAction, useWorkspace, type Field } from './common';
import { COMPONENT_LABELS, ROLE_LABELS, type Period, type User } from './types';
export function PeriodsPage() {
  const w = useWorkspace();
  const navigate = useNavigate();
  const fields: Field[] = [
    { name: 'month', label: 'Месяц', placeholder: '2026-05', help: 'Формат ГГГГ-ММ.' },
  ];
  const columns: TableColumnsType<Period> = [
    { title: 'Период', dataIndex: 'month', render: (v) => <strong className="mono">{v}</strong> },
    { title: 'Редакция данных', dataIndex: 'revision' },
    { title: 'Версий', render: (_, r) => r._count?.calculations ?? 0 },
    {
      title: 'Утверждение',
      render: (_, r) => (
        <Tag color={r.approval ? 'green' : 'default'}>
          {r.approval ? 'Есть утверждённая версия' : 'Ещё не утверждён'}
        </Tag>
      ),
    },
    {
      title: '',
      render: (_, r) => (
        <Button
          type={w.periodId === r.id ? 'primary' : 'default'}
          onClick={() => {
            w.setPeriodId(r.id);
            navigate('/calculate');
          }}
        >
          {w.periodId === r.id ? 'Открыть расчёт' : 'Выбрать'}
        </Button>
      ),
    },
  ];
  return (
    <>
      <PageTitle
        title="Расчётные периоды"
        action={
          canActAs(w.user, 'ECONOMIST') && (
            <Editor
              title="Создать период"
              fields={fields}
              onSubmit={async (v) => {
                const p = await post<Period>('/periods', v);
                w.setPeriodId(p.id);
                await w.reload();
              }}
            />
          )
        }
      />
      <Card title="Календарь калькуляций">
        <Table
          rowKey="id"
          columns={columns}
          dataSource={w.periods}
          scroll={{ x: 950 }}
          rowClassName={(r) => (r.id === w.periodId ? 'selected-row' : '')}
        />
      </Card>
    </>
  );
}
interface CatalogRow {
  id: string;
  code: string;
  name: string;
  extra?: string;
  values: Record<string, unknown>;
}
export function CataloguesPage() {
  const w = useWorkspace();
  const [tab, setTab] = useState('objects');
  const base: Field[] = [{ name: 'name', label: 'Наименование' }];
  const definitions: { key: string; label: string; fields: Field[]; rows: CatalogRow[] }[] = [
    {
      key: 'divisions',
      label: 'Подразделения',
      fields: base,
      rows: (w.refs?.divisions ?? []).map((r) => ({ ...r, values: { name: r.name } })),
    },
    {
      key: 'objects',
      label: 'Объекты',
      fields: [
        ...base,
        { name: 'divisionCode', label: 'Подразделение', options: refOptions(w.refs?.divisions) },
      ],
      rows: (w.refs?.objects ?? []).map((r) => ({
        ...r,
        extra: r.division.name,
        values: { name: r.name, divisionCode: r.division.code },
      })),
    },
    {
      key: 'articles',
      label: 'Статьи затрат',
      fields: [
        ...base,
        {
          name: 'component',
          label: 'Группа затрат',
          options: [
            { value: 'MATERIALS', label: 'Материалы' },
            { value: 'CONVERSION', label: 'Обработка' },
          ],
        },
      ],
      rows: (w.refs?.articles ?? []).map((r) => ({
        ...r,
        extra: COMPONENT_LABELS[r.component],
        values: { name: r.name, component: r.component },
      })),
    },
    {
      key: 'baseTypes',
      label: 'Виды баз',
      fields: [...base, { name: 'unit', label: 'Единица измерения' }],
      rows: (w.refs?.baseTypes ?? []).map((r) => ({
        ...r,
        extra: r.unit,
        values: { name: r.name, unit: r.unit },
      })),
    },
  ];
  const current = definitions.find((d) => d.key === tab)!;
  const save = async (v: Record<string, unknown>) => {
    await post(`/catalogues/${current.key}`, v);
    await w.reload();
  };
  const columns: TableColumnsType<CatalogRow> = [
    { title: 'Код', dataIndex: 'code', render: (v) => <Tag>{v}</Tag>, width: 130 },
    { title: 'Наименование', dataIndex: 'name' },
    { title: 'Характеристика', dataIndex: 'extra' },
  ];
  if (w.user.role === 'ADMIN')
    columns.push({
      title: '',
      width: 140,
      render: (_, r) => (
        <Editor
          title="Изменить запись"
          trigger="Изменить"
          fields={current.fields}
          initial={r.values}
          onSubmit={(v) => save({ ...v, code: r.code })}
        />
      ),
    });
  return (
    <>
      <PageTitle
        title="Справочники"
        action={
          w.user.role === 'ADMIN' && (
            <Editor key={tab} title="Добавить запись" fields={current.fields} onSubmit={save} />
          )
        }
      />
      <Card>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={definitions.map((d) => ({ key: d.key, label: d.label }))}
        />
        <Table rowKey="id" columns={columns} dataSource={current.rows} scroll={{ x: 650 }} />
      </Card>
    </>
  );
}
export function UsersPage() {
  const w = useWorkspace();
  const action = useAction();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users') });
  const fields: Field[] = [
    { name: 'email', label: 'Email' },
    { name: 'name', label: 'Имя' },
    { name: 'password', label: 'Пароль', password: true, help: 'Не менее 12 символов.' },
    {
      name: 'role',
      label: 'Роль',
      options: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
    },
  ];
  return (
    <>
      <PageTitle
        title="Пользователи и доступ"
        action={
          <Editor
            title="Создать пользователя"
            fields={fields}
            onSubmit={async (v) => {
              await post('/users', v);
              await w.reload();
            }}
          />
        }
      />
      <Card>
        <Table
          rowKey="id"
          dataSource={users.data}
          columns={[
            { title: 'Пользователь', dataIndex: 'name' },
            { title: 'Email', dataIndex: 'email' },
            { title: 'Роль', render: (_, r) => ROLE_LABELS[r.role] },
            {
              title: 'Состояние',
              render: (_, r) => (
                <Tag color={r.active ? 'green' : 'default'}>{r.active ? 'Активен' : 'Отключён'}</Tag>
              ),
            },
            {
              title: '',
              render: (_, r) => (
                <Popconfirm
                  title={r.active ? 'Отключить пользователя?' : 'Включить пользователя?'}
                  onConfirm={() =>
                    action.run(async () => {
                      await api(`/users/${r.id}`, {
                        method: 'PUT',
                        body: JSON.stringify({ active: !r.active, role: r.role }),
                      });
                      await w.reload();
                    }, 'Права обновлены.')
                  }
                >
                  <Button disabled={r.id === w.user.id}>{r.active ? 'Отключить' : 'Включить'}</Button>
                </Popconfirm>
              ),
            },
          ]}
          scroll={{ x: 800 }}
        />
      </Card>
    </>
  );
}
export function AuditPage() {
  const query = useQuery({
    queryKey: ['audit'],
    queryFn: () =>
      api<
        { id: string; action: string; entityId: string; createdAt: string; actor: { name: string } | null }[]
      >('/audit'),
  });
  return (
    <>
      <PageTitle title="Журнал аудита" />
      <Card>
        <Table
          rowKey="id"
          loading={query.isPending}
          dataSource={query.data}
          columns={[
            { title: 'Время', render: (_, r) => new Date(r.createdAt).toLocaleString('ru-RU') },
            { title: 'Пользователь', render: (_, r) => r.actor?.name ?? 'Система' },
            { title: 'Операция', dataIndex: 'action' },
            { title: 'Запись', dataIndex: 'entityId', render: (v) => <span className="mono help">{v}</span> },
          ]}
          scroll={{ x: 850 }}
        />
      </Card>
    </>
  );
}
