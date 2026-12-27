import { lazy, Suspense, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { App as AntApp, ConfigProvider, Layout, Menu, Segmented, Spin, Typography } from 'antd';
import zhTW from 'antd/locale/zh_TW';
import enUS from 'antd/locale/en_US';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { lang, setLang, t } from './i18n';

/** Loads a page's code the first time it is visited, so start-up only pays for what it shows. */
const page = <M,>(load: () => Promise<M>, name: keyof M) => lazy(async () => ({ default: (await load())[name] as ComponentType }));
const dashboard = () => import('./pages/Dashboard'), projects = () => import('./pages/Projects'), scanner = () => import('./pages/Scanner'),
  runs = () => import('./pages/Runs'), issues = () => import('./pages/Issues'), visual = () => import('./pages/Visual'), system = () => import('./pages/System');
const Dashboard = page(dashboard, 'Dashboard'), Projects = page(projects, 'Projects'), ProjectDetail = page(projects, 'ProjectDetail'),
  ScannerPage = page(scanner, 'ScannerPage'), RouteExplorer = page(scanner, 'RouteExplorer'),
  Runner = page(runs, 'Runner'), RunResults = page(runs, 'RunResults'), History = page(runs, 'History'),
  Issues = page(issues, 'Issues'), IssueDetail = page(issues, 'IssueDetail'), Visual = page(visual, 'Visual'), Baselines = page(visual, 'Baselines'),
  Reports = page(system, 'Reports'), Settings = page(system, 'Settings'), Diagnostics = page(system, 'Diagnostics');

const nav: [string, string][] = [
  ['/', 'Dashboard'], ['/projects', t('專案管理')], ['/scanner', t('專案掃描')], ['/routes', t('路由探索')], ['/runner', t('執行測試')],
  ['/history', t('測試紀錄')], ['/issues', t('問題管理')], ['/visual', t('視覺回歸')], ['/baselines', t('Baseline 管理')],
  ['/reports', t('報告')], ['/settings', t('系統設定')], ['/diagnostics', t('系統診斷')],
];

function Shell() {
  const { pathname } = useLocation();
  const selected = pathname.startsWith('/runs') ? '/history' : '/' + pathname.split('/')[1];
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Sider theme="light" breakpoint="lg" collapsedWidth={0} width={200}>
        <Typography.Title level={4} style={{ padding: '16px 20px', margin: 0 }}>VisualGuard</Typography.Title>
        <div style={{ padding: '0 20px 12px' }}>
          {/* Each language is named in itself so it can be found whichever one is active. */}
          <Segmented aria-label="Language / 語言" size="small" value={lang} onChange={value => setLang(value as typeof lang)}
            options={[{ value: 'zh-TW', label: '繁體中文' }, { value: 'en', label: 'English' }]} />
        </div>
        <nav aria-label={t('主要導覽')}>
          <Menu mode="inline" selectedKeys={[selected]} items={nav.map(([path, text]) => ({ key: path, label: <Link to={path}>{text}</Link> }))} />
        </nav>
      </Layout.Sider>
      <Layout.Content style={{ padding: 24, minWidth: 0 }}>
        <Suspense fallback={<div style={{ textAlign: 'center', padding: 48 }}><Spin size="large" /></div>}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id" element={<ProjectDetail />} />
          <Route path="/scanner/:id?" element={<ScannerPage />} />
          <Route path="/routes/:id?" element={<RouteExplorer />} />
          <Route path="/runner/:id?" element={<Runner />} />
          <Route path="/runs/:id" element={<RunResults />} />
          <Route path="/history" element={<History />} />
          <Route path="/issues" element={<Issues />} />
          <Route path="/issues/:id" element={<IssueDetail />} />
          <Route path="/visual" element={<Visual />} />
          <Route path="/baselines" element={<Baselines />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/diagnostics" element={<Diagnostics />} />
          <Route path="*" element={<Typography.Title level={4}>{t('找不到頁面')}</Typography.Title>} />
        </Routes>
        </Suspense>
      </Layout.Content>
    </Layout>
  );
}

createRoot(document.getElementById('root')!).render(
  <ConfigProvider locale={lang === 'en' ? enUS : zhTW}>
    <AntApp><BrowserRouter><Shell /></BrowserRouter></AntApp>
  </ConfigProvider>,
);
