import { createContext, useContext, useState, type ReactNode } from 'react';
import { App, Button, Empty, Form, Input, InputNumber, Modal, Select, Space, Tag, Typography } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from './api';
import type { Catalogues, Period, PeriodData, User } from './types';
export interface Workspace {
  user: User;
  periodId: string;
  setPeriodId: (id: string) => void;
  periods: Period[];
  refs: Catalogues | undefined;
  data: PeriodData | undefined;
  loading: boolean;
  reload: () => Promise<void>;
}
export const WorkspaceContext = createContext<Workspace | null>(null);
export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('Workspace missing');
  return value;
}
export function canActAs(user: Pick<User, 'role'>, role: User['role']): boolean {
  return user.role === 'ADMIN' || user.role === role;
}
export function useAction() {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  async function run<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
    setBusy(true);
    try {
      const result = await fn();
      if (success) void message.success(success);
      return result;
    } catch (error) {
      void message.error(error instanceof Error ? error.message : 'Не удалось выполнить операцию.', 7);
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy };
}
export interface Field {
  name: string;
  label: string;
  required?: boolean;
  options?: { value: string; label: string }[];
  multiple?: boolean;
  integer?: boolean;
  password?: boolean;
  disabled?: boolean;
  initial?: string | number | string[];
  placeholder?: string;
  help?: string;
}
export function Editor({
  title,
  fields,
  onSubmit,
  initial,
  trigger,
  disabled,
}: {
  title: string;
  fields: Field[];
  onSubmit: (values: Record<string, unknown>) => Promise<unknown>;
  initial?: Record<string, unknown>;
  trigger?: ReactNode;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const action = useAction();
  return (
    <>
      <Button
        aria-label={typeof trigger === 'string' ? trigger : title}
        icon={!trigger ? <PlusOutlined /> : undefined}
        type={!trigger ? 'primary' : 'default'}
        disabled={disabled}
        onClick={() => {
          form.resetFields();
          form.setFieldsValue({
            ...Object.fromEntries(
              fields.filter((f) => f.initial !== undefined).map((f) => [f.name, f.initial]),
            ),
            ...initial,
          });
          setOpen(true);
        }}
      >
        {trigger ?? title}
      </Button>
      <Modal
        title={title}
        open={open}
        footer={null}
        onCancel={() => setOpen(false)}
        width={720}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) =>
            void action.run(async () => {
              const clean = Object.fromEntries(
                Object.entries(values).filter(([, v]) => v !== undefined && v !== ''),
              );
              await onSubmit(clean);
              setOpen(false);
            }, 'Данные сохранены.')
          }
        >
          <div className="form-grid">
            {fields.map((f) => (
              <Form.Item
                key={f.name}
                name={f.name}
                label={f.label}
                extra={f.help}
                rules={f.required === false ? [] : [{ required: true, message: 'Заполните поле.' }]}
              >
                {f.options ? (
                  <Select
                    disabled={f.disabled}
                    mode={f.multiple ? 'multiple' : undefined}
                    options={f.options}
                    allowClear={f.required === false}
                    showSearch
                    optionFilterProp="label"
                  />
                ) : f.integer ? (
                  <InputNumber min={1} max={100} precision={0} style={{ width: '100%' }} />
                ) : f.password ? (
                  <Input.Password autoComplete="new-password" />
                ) : (
                  <Input disabled={f.disabled} placeholder={f.placeholder} autoComplete="off" />
                )}
              </Form.Item>
            ))}
          </div>
          <Space>
            <Button type="primary" htmlType="submit" loading={action.busy}>
              Сохранить
            </Button>
            <Button onClick={() => setOpen(false)}>Отмена</Button>
          </Space>
        </Form>
      </Modal>
    </>
  );
}
export function PageTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <header className="page-heading">
      <Typography.Title level={1}>{title}</Typography.Title>
      {action && <div className="page-heading-action">{action}</div>}
    </header>
  );
}
export function NeedPeriod({ children }: { children: ReactNode }) {
  const { periodId } = useWorkspace();
  return periodId ? children : <Empty description="Выберите или создайте расчётный период." />;
}
export function FreshTag({ fresh, active }: { fresh: boolean; active?: boolean }) {
  return (
    <Tag color={!fresh ? 'orange' : active ? 'green' : 'blue'}>
      {!fresh ? 'Нужен пересчёт' : active ? 'Действующая версия' : 'Актуальна'}
    </Tag>
  );
}
export function refName(item: { code: string; name: string }): string {
  return item.name;
}
export const refOptions = (items: { code: string; name: string }[] = []) =>
  items.map((x) => ({ value: x.code, label: `${x.code} - ${refName(x)}` }));
export function useVersions() {
  const { periodId } = useWorkspace();
  return useQuery({
    queryKey: ['calculations', periodId],
    queryFn: () => api<import('./types').Calculation[]>(`/periods/${periodId}/calculations`),
    enabled: Boolean(periodId),
  });
}
export function StatusText({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'error' | 'warning';
}) {
  return (
    <div className={`status-text status-text-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
export function Notices({ diagnostics }: { diagnostics: import('@alrosa/core').Diagnostic[] }) {
  return (
    <div className="diagnostics">
      {diagnostics.map((d, i) => (
        <StatusText key={`${d.code}-${i}`} tone={d.severity === 'ERROR' ? 'error' : 'neutral'}>
          <span>{d.message}</span>
          {d.path && <span className="mono">{d.path.replaceAll('\u0000', ' / ')}</span>}
        </StatusText>
      ))}
    </div>
  );
}
