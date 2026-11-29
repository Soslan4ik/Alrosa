import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { App as AntApp, ConfigProvider, Spin } from 'antd';
import ruRU from 'antd/locale/ru_RU';
import { api } from './api';
import { Login } from './Login';
import { Workspace } from './Workspace';
import type { User } from './types';
import '@fontsource-variable/rubik';
import './styles.css';
const accent = '#345EF3';
const accentText = '#2448c8';
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
function Root() {
  useEffect(() => {
    const expired = () => {
      client.setQueryData(['session'], null);
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
    };
    window.addEventListener('alrosa-session-expired', expired);
    return () => window.removeEventListener('alrosa-session-expired', expired);
  }, []);
  const session = useQuery({ queryKey: ['session'], queryFn: () => api<User | null>('/auth/me') });
  if (session.isPending)
    return (
      <div className="loading">
        <Spin size="large" />
      </div>
    );
  return session.data ? <Workspace user={session.data} /> : <Login />;
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider
      locale={ruRU}
      theme={{
        cssVar: { key: 'alrosa' },
        token: {
          colorPrimary: accent,
          colorPrimaryHover: '#284fdb',
          colorPrimaryActive: '#2344bf',
          colorPrimaryBg: '#edf2ff',
          colorPrimaryBgHover: '#e1e9ff',
          colorPrimaryBorder: '#c2d0ff',
          colorPrimaryText: accentText,
          colorInfo: accent,
          colorLink: accentText,
          colorLinkHover: '#1b3ba9',
          colorSuccess: '#16714e',
          colorBgLayout: '#f4f6fb',
          colorText: '#18243d',
          colorTextSecondary: '#53617b',
          colorTextPlaceholder: '#65728a',
          colorBorder: '#d5ddec',
          colorBorderSecondary: '#e4e9f3',
          borderRadius: 9,
          borderRadiusLG: 14,
          controlHeight: 38,
          controlHeightLG: 48,
          controlOutline: '#345ef330',
          fontFamily: "'Rubik Variable', sans-serif",
          fontSize: 14,
        },
        components: {
          Button: { fontWeight: 500, primaryShadow: '0 2px 4px #233fbf24' },
          Table: {
            headerBg: '#f5f7fc',
            headerColor: '#45536d',
            headerSplitColor: 'transparent',
            rowHoverBg: '#f6f8ff',
            borderColor: '#e4e9f3',
            cellPaddingBlock: 12,
            cellPaddingInline: 14,
          },
          Card: { bodyPadding: 20, headerPadding: 20, headerHeight: 56, headerFontSize: 16 },
          Layout: { headerBg: '#ffffff', lightSiderBg: '#ffffff' },
          Modal: { titleFontSize: 20 },
          Tabs: { itemColor: '#53617b', itemSelectedColor: accentText, itemHoverColor: accentText },
        },
      }}
    >
      <AntApp>
        <QueryClientProvider client={client}>
          <BrowserRouter>
            <Root />
          </BrowserRouter>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
);
