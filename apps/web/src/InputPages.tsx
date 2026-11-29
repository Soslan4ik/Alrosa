import { useState } from 'react';
import { Button, Card, Popconfirm, Space, Table, Tag } from 'antd';
import type { TableColumnsType } from 'antd';
import { DeleteOutlined, EditOutlined } from '@ant-design/icons';
import { api, post } from './api';
import {
  Editor,
  NeedPeriod,
  PageTitle,
  canActAs,
  refOptions,
  useAction,
  useWorkspace,
  type Field,
} from './common';
import {
  COMPONENT_LABELS,
  format,
  formatQuantity,
  trimDecimal,
  costDocument,
  type BaseValue,
  type Cost,
  type Production,
  type Rule,
} from './types';
const amountField = (name: string, label: string, initial = '0'): Field => ({
  name,
  label,
  initial,
  placeholder: '0.00',
});
function useInputs() {
  const workspace = useWorkspace();
  const action = useAction();
  const objectField: Field = {
    name: 'objectCode',
    label: 'Объект калькуляции',
    options: refOptions(workspace.refs?.objects),
  };
  const save = async (kind: string, value: Record<string, unknown>) => {
    await post(`/periods/${workspace.periodId}/${kind}`, value);
    await workspace.reload();
  };
  const remove = (kind: string, id: string) => (
    <Popconfirm
      title="Удалить исходную строку?"
      description="Сохранённые версии останутся в истории."
      onConfirm={() =>
        action.run(async () => {
          await api(`/periods/${workspace.periodId}/${kind}/${id}`, { method: 'DELETE' });
          await workspace.reload();
        }, 'Строка удалена.')
      }
    >
      <Button type="text" danger icon={<DeleteOutlined />} aria-label="Удалить строку" />
    </Popconfirm>
  );
  return {
    ...workspace,
    objectField,
    save,
    remove,
    editable: canActAs(workspace.user, 'ECONOMIST'),
  };
}
export function CostsPage() {
  const w = useInputs();
  const fields: Field[] = [
    { name: 'document', label: 'Документ', required: false, placeholder: 'Номер или наименование' },
    { name: 'articleCode', label: 'Статья затрат', options: refOptions(w.refs?.articles) },
    amountField('amount', 'Сумма, руб.'),
    { ...w.objectField, required: false, help: 'Для прямых затрат. Для косвенных укажите правило.' },
    { name: 'ruleCode', label: 'Правило распределения', options: refOptions(w.refs?.rules), required: false },
    {
      name: 'correctionOf',
      label: 'Исходная запись корректировки',
      options: (w.data?.costs ?? [])
        .filter((cost) => !cost.correctionOf && !cost.amount.startsWith('-'))
        .map((cost, index) => ({
          value: cost.sourceId,
          label: `${costDocument(cost)} - ${cost.article.name}, ${format(cost.amount)} руб. (строка ${index + 1})`,
        })),
      required: false,
      help: 'Обязательно при отрицательной сумме.',
    },
  ];
  const columns: TableColumnsType<Cost> = [
    { title: 'Документ', dataIndex: 'document', render: (value) => value || '—' },
    { title: 'Статья', render: (_, r) => r.article.name },
    {
      title: 'Объект / правило',
      render: (_, r) => (r.object ? <Tag>{r.object.code}</Tag> : <Tag color="blue">{r.rule?.code}</Tag>),
    },
    {
      title: 'Сумма, руб.',
      align: 'right',
      render: (_, r) => (
        <span className={`amount ${r.amount.startsWith('-') ? 'negative' : ''}`}>{format(r.amount)}</span>
      ),
    },
    { title: 'Корректировка', render: (_, row) => costDocument(row.correctionOf ?? undefined) },
  ];
  if (w.editable)
    columns.push({
      title: '',
      width: 110,
      render: (_, row) => (
        <Space>
          <Editor
            title="Изменить затраты"
            trigger={<EditOutlined />}
            fields={fields}
            initial={{
              document: row.document ?? '',
              articleCode: row.article.code,
              amount: row.amount,
              objectCode: row.object?.code,
              ruleCode: row.rule?.code,
              correctionOf: row.correctionOf?.sourceId,
            }}
            onSubmit={async (values) => {
              await api(`/periods/${w.periodId}/costs/${row.id}`, {
                method: 'PUT',
                body: JSON.stringify(values),
              });
              await w.reload();
            }}
          />
          {w.remove('costs', row.id)}
        </Space>
      ),
    });
  return (
    <>
      <PageTitle
        title="Производственные затраты"
        action={
          w.editable && (
            <Editor
              title="Добавить затраты"
              fields={fields}
              onSubmit={(v) => w.save('costs', v)}
              disabled={!w.periodId}
            />
          )
        }
      />
      <NeedPeriod>
        <Card>
          <Table
            rowKey="id"
            loading={w.loading}
            columns={columns}
            dataSource={w.data?.costs}
            scroll={{ x: 850 }}
            locale={{ emptyText: 'Затраты ещё не добавлены.' }}
          />
        </Card>
      </NeedPeriod>
    </>
  );
}
export function ProductionPage() {
  const w = useInputs();
  const fields: Field[] = [w.objectField, amountField('completed', 'Выпуск, карат')];
  const columns: TableColumnsType<Production> = [
    { title: 'Объект', render: (_, row) => row.object.code },
    { title: 'Выпуск, карат', align: 'right', render: (_, row) => formatQuantity(row.completed) },
  ];
  if (w.editable)
    columns.push({
      title: '',
      render: (_, row) => (
        <Space>
          <Editor
            title="Изменить выпуск"
            trigger={<EditOutlined />}
            fields={fields}
            initial={{ objectCode: row.object.code, completed: trimDecimal(row.completed) }}
            onSubmit={(value) => w.save('production', value)}
          />
          {w.remove('production', row.id)}
        </Space>
      ),
    });
  return (
    <>
      <PageTitle
        title="Выпуск продукции"
        action={
          w.editable && (
            <Editor
              title="Добавить выпуск"
              fields={fields}
              onSubmit={(value) => w.save('production', value)}
              disabled={!w.periodId}
            />
          )
        }
      />
      <NeedPeriod>
        <Card>
          <Table
            rowKey="id"
            loading={w.loading}
            columns={columns}
            dataSource={w.data?.production}
            locale={{ emptyText: 'Выпуск ещё не добавлен.' }}
          />
        </Card>
      </NeedPeriod>
    </>
  );
}
export function BasesPage() {
  const w = useInputs();
  const fields: Field[] = [
    w.objectField,
    { name: 'baseCode', label: 'Вид базы', options: refOptions(w.refs?.baseTypes) },
    amountField('value', 'Значение базы'),
  ];
  const columns: TableColumnsType<BaseValue> = [
    { title: 'Объект', render: (_, r) => <Tag>{r.object.code}</Tag> },
    { title: 'База', render: (_, r) => r.baseType.name },
    {
      title: 'Значение',
      align: 'right',
      render: (_, r) => <span className="amount">{formatQuantity(r.value)}</span>,
    },
    { title: 'Единица', render: (_, r) => r.baseType.unit },
  ];
  if (w.editable)
    columns.push({
      title: '',
      render: (_, r) => (
        <Space>
          <Editor
            title="Изменить базу"
            trigger={<EditOutlined />}
            fields={fields}
            initial={{
              objectCode: r.object.code,
              baseCode: r.baseType.code,
              value: trimDecimal(r.value),
            }}
            onSubmit={(v) => w.save('bases', v)}
          />
          {w.remove('bases', r.id)}
        </Space>
      ),
    });
  return (
    <>
      <PageTitle
        title="Базы распределения"
        action={
          w.editable && (
            <Editor
              title="Добавить базу"
              fields={fields}
              onSubmit={(v) => w.save('bases', v)}
              disabled={!w.periodId}
            />
          )
        }
      />
      <NeedPeriod>
        <Card>
          <Table rowKey="id" columns={columns} dataSource={w.data?.bases} scroll={{ x: 700 }} />
        </Card>
      </NeedPeriod>
    </>
  );
}
export function RulesPage() {
  const w = useWorkspace();
  const fields: Field[] = [
    { name: 'code', label: 'Код правила' },
    { name: 'name', label: 'Наименование' },
    { name: 'articleCode', label: 'Статья косвенных затрат', options: refOptions(w.refs?.articles) },
    { name: 'baseCode', label: 'База распределения', options: refOptions(w.refs?.baseTypes) },
    {
      name: 'objectCodes',
      label: 'Допустимые получатели',
      options: refOptions(w.refs?.objects),
      multiple: true,
    },
  ];
  const save = async (v: Record<string, unknown>) => {
    await post('/rules', v);
    await w.reload();
  };
  const columns: TableColumnsType<Rule> = [
    {
      title: 'Правило',
      render: (_, r) => (
        <>
          <strong>{r.code}</strong>
          <div className="help">{r.name}</div>
        </>
      ),
    },
    { title: 'Статья', render: (_, r) => r.article.name },
    { title: 'База', render: (_, r) => r.baseType.name },
    {
      title: 'Объекты',
      render: (_, r) => r.targets.map((t) => <Tag key={t.object.code}>{t.object.code}</Tag>),
    },
  ];
  if (w.user.role === 'ADMIN')
    columns.push({
      title: '',
      render: (_, r) => (
        <Editor
          title="Изменить правило"
          trigger="Изменить"
          fields={fields.map((f) => (f.name === 'code' ? { ...f, disabled: true } : f))}
          initial={{
            code: r.code,
            name: r.name,
            articleCode: r.article.code,
            baseCode: r.baseType.code,
            objectCodes: r.targets.map((t) => t.object.code),
          }}
          onSubmit={save}
        />
      ),
    });
  return (
    <>
      <PageTitle
        title="Правила распределения"
        action={
          w.user.role === 'ADMIN' && <Editor title="Добавить правило" fields={fields} onSubmit={save} />
        }
      />
      <Card>
        <Table rowKey="id" columns={columns} dataSource={w.refs?.rules} scroll={{ x: 850 }} />
      </Card>
    </>
  );
}
