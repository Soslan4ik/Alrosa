import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Button, Dropdown, Layout, Select, Tooltip } from 'antd';
import {
  CalendarOutlined,
  CalculatorOutlined,
  DatabaseOutlined,
  FileDoneOutlined,
  FundProjectionScreenOutlined,
  DownOutlined,
  FileTextOutlined,
  LogoutOutlined,
  PercentageOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { api, post } from './api';
import { BrandMark } from './BrandMark';
import { StatusText, WorkspaceContext, useAction } from './common';
import { AuditPage, CataloguesPage, PeriodsPage, UsersPage } from './ManagementPages';
import { BasesPage, CostsPage, ProductionPage, RulesPage } from './InputPages';
import { CalculatePage, ResultsPage } from './ResultsPages';
import { type Catalogues, type Period, type PeriodData, type User } from './types';
export function Workspace({ user }: { user: User }) {
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const action = useAction();
  const [periodId, setSelected] = useState(() => localStorage.getItem('alrosa-period') ?? '');
  const periods = useQuery({ queryKey: ['periods'], queryFn: () => api<Period[]>('/periods') });
  const refs = useQuery({ queryKey: ['catalogues'], queryFn: () => api<Catalogues>('/catalogues') });
  const data = useQuery({
    queryKey: ['data', periodId],
    queryFn: () => api<PeriodData>('/periods/' + periodId + '/data'),
    enabled: Boolean(periodId),
  });
  const setPeriodId = (id: string) => {
    setSelected(id);
    localStorage.setItem('alrosa-period', id);
  };
  useEffect(() => {
    if (periods.data && !periods.data.some((p) => p.id === periodId)) setPeriodId(periods.data[0]?.id ?? '');
  }, [periods.data]);
  const reload = () => client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
  const navigation = [
    {
      label: 'Рабочее пространство',
      items: [
        { path: '/periods', title: 'Расчётные периоды', icon: <CalendarOutlined /> },
        { path: '/catalogues', title: 'Справочники', icon: <DatabaseOutlined /> },
      ],
    },
    {
      label: 'Исходные данные',
      items: [
        { path: '/costs', title: 'Затраты', icon: <FileTextOutlined /> },
        { path: '/production', title: 'Выпуск продукции', icon: <FundProjectionScreenOutlined /> },
        { path: '/bases', title: 'Базы распределения', icon: <PercentageOutlined /> },
        { path: '/rules', title: 'Правила', icon: <SettingOutlined /> },
      ],
    },
    {
      label: 'Калькуляция',
      items: [
        { path: '/calculate', title: 'Расчёт и проверки', icon: <CalculatorOutlined /> },
        { path: '/results', title: 'Калькуляция и версии', icon: <FileDoneOutlined /> },
      ],
    },
    {
      label: 'Управление',
      items: [
        { path: '/audit', title: 'Журнал аудита', icon: <SafetyCertificateOutlined /> },
        ...(user.role === 'ADMIN' ? [{ path: '/users', title: 'Пользователи', icon: <TeamOutlined /> }] : []),
      ],
    },
  ];
  const menu = navigation.flatMap(({ items }) => items);
  const chosen = periods.data?.find((p) => p.id === periodId);
  const error = periods.error ?? refs.error ?? data.error;
  return (
    <WorkspaceContext.Provider
      value={{
        user,
        periodId,
        setPeriodId,
        periods: periods.data ?? [],
        refs: refs.data,
        data: data.data,
        loading: periods.isPending || refs.isPending || (Boolean(periodId) && data.isPending),
        reload,
      }}
    >
      <Layout className="shell">
        <Layout.Sider width={242} breakpoint="lg" collapsedWidth={68} theme="light" className="sidebar">
          <div className="brand">
            <span className="brand-mark">
              <BrandMark />
            </span>
            <span className="brand-name">Alrosa</span>
          </div>
          <nav className="sidebar-nav" aria-label="Разделы приложения">
            {navigation.map(({ label, items }) => (
              <div className="nav-group" key={label}>
                <div className="sidebar-caption">{label}</div>
                {items.map((item) => (
                  <NavLink
                    to={item.path}
                    key={item.path}
                    className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
                    aria-label={item.title}
                    title={item.title}
                  >
                    {item.icon}
                    <span className="nav-label">{item.title}</span>
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
        </Layout.Sider>
        <Layout className="workspace">
          <Layout.Header className="topbar">
            <nav className="breadcrumb" aria-label="Хлебные крошки">
              <span className="brand-mark compact-mark">
                <BrandMark />
              </span>
              <span className="breadcrumb-root">Калькуляция себестоимости</span>
              <span className="breadcrumb-separator" aria-hidden="true">
                /
              </span>
              <Dropdown
                trigger={['click']}
                menu={{
                  items: menu.map((item) => ({
                    key: item.path,
                    label: item.title,
                    icon: <span aria-hidden="true">{item.icon}</span>,
                  })),
                  selectedKeys: [location.pathname],
                  onClick: ({ key }) => navigate(key),
                }}
              >
                <Button type="text" className="breadcrumb-button" aria-label="Выбрать раздел">
                  {menu.find((item) => item.path === location.pathname)?.title ?? 'Выбрать раздел'}
                  <DownOutlined />
                </Button>
              </Dropdown>
            </nav>
            <div className="topbar-controls">
              <span className="period-label" aria-hidden="true">
                Период
              </span>
              <Select
                className="period-select"
                aria-label="Расчётный период"
                prefix={<CalendarOutlined aria-hidden="true" />}
                placeholder="Выберите период"
                value={chosen?.id}
                onChange={setPeriodId}
                options={periods.data?.map((p) => ({
                  value: p.id,
                  label: p.month,
                }))}
              />
              <Tooltip title={'Выйти: ' + user.name}>
                <Button
                  className="logout-button"
                  icon={<LogoutOutlined />}
                  aria-label="Выйти"
                  onClick={() =>
                    void action.run(async () => {
                      await post('/auth/logout');
                      await client.cancelQueries();
                      client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
                      client.setQueryData(['session'], null);
                    })
                  }
                />
              </Tooltip>
            </div>
          </Layout.Header>
          <Layout.Content key={location.pathname} className="content">
            {error && (
              <StatusText tone="error">
                <span>{error.message}</span>
                <Button onClick={() => void reload()}>Повторить</Button>
              </StatusText>
            )}
            <Routes>
              <Route path="/periods" element={<PeriodsPage />} />
              <Route path="/catalogues" element={<CataloguesPage />} />
              <Route path="/costs" element={<CostsPage />} />
              <Route path="/production" element={<ProductionPage />} />
              <Route path="/bases" element={<BasesPage />} />
              <Route path="/rules" element={<RulesPage />} />
              <Route path="/calculate" element={<CalculatePage />} />
              <Route path="/results" element={<ResultsPage />} />
              <Route path="/audit" element={<AuditPage />} />
              {user.role === 'ADMIN' && <Route path="/users" element={<UsersPage />} />}
              <Route path="*" element={<Navigate to="/periods" replace />} />
            </Routes>
          </Layout.Content>
          <Layout.Footer className="footer">
            <span>Alrosa</span>
            <span>Версия 0.3.0</span>
          </Layout.Footer>
        </Layout>
      </Layout>
    </WorkspaceContext.Provider>
  );
}
