import { useState } from 'react';
import { Alert, Card, Collapse, Descriptions, Empty, Input, Popconfirm, Button, Space, Switch, Tag } from 'antd';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useLoad } from '../api';
import { ActionButton, DataTable, Loaded, NeedProject, Page, ProjectPicker, Status, useAction } from '../ui';
import { time } from '../util';
import { t } from '../i18n';

export function ScannerPage() {
  const { id } = useParams();
  const scans = useLoad<any[]>(id ? `/projects/${id}/scans` : null);
  return (
    <Page title={t('專案掃描')} extra={<>
      <ProjectPicker base="/scanner" projectId={id} />
      {id && <ActionButton type="primary" action={async () => { const scan = await api(`/projects/${id}/scan`, 'POST'); scans.reload(); if (scan.status === 'Failed') throw new Error(scan.error); }} success={t('掃描完成')}>{t('開始掃描')}</ActionButton>}
    </>}>
      {!id ? <NeedProject /> : <Loaded state={scans}>{list => {
        if (!list.length) return <Card><Empty description={t('尚未掃描。按「開始掃描」以唯讀方式分析原始碼。')} /></Card>;
        const scan = list[0], s = JSON.parse(scan.summaryJson);
        if (scan.status === 'Failed') return <Alert type="error" showIcon message={t('最近一次掃描失敗')} description={scan.error} />;
        const listBlock = (items: string[]) => <ul style={{ maxHeight: 260, overflow: 'auto' }}>{items.map(x => <li key={x}>{x}</li>)}</ul>;
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            {s.warnings.map((w: string) => <Alert key={w} type="warning" showIcon message={w} />)}
            <Card size="small">
              <Descriptions size="small" column={{ xs: 1, md: 3 }}>
                <Descriptions.Item label={t('掃描時間')}>{time(scan.finishedAt)}</Descriptions.Item>
                <Descriptions.Item label={t('框架')}>{s.framework}</Descriptions.Item>
                <Descriptions.Item label={t('檔案數')}>{s.fileCount}</Descriptions.Item>
                <Descriptions.Item label={t('元件')}>{s.components.length}</Descriptions.Item>
                <Descriptions.Item label={t('靜態資源')}>{s.assetCount}</Descriptions.Item>
                <Descriptions.Item label={t('建議輸出目錄')}>{s.suggestedServeSubdir || t('專案根目錄')}</Descriptions.Item>
              </Descriptions>
              <div>{t('檔案類型：')}{Object.entries(s.filesByType).map(([k, v]) => <Tag key={k}>{k} {String(v)}</Tag>)}</div>
            </Card>
            <Collapse items={[
              { key: 'routes', label: t('可能的路由（{0}）', s.routes.length), children: listBlock(s.routes.map((r: any) => `${r.path}${r.dynamic ? t('（動態，需手動指定實際值）') : ''}`)) },
              { key: 'entry', label: t('頁面入口（{0}）', s.entryPoints.length), children: listBlock(s.entryPoints) },
              { key: 'components', label: t('元件（{0}）', s.components.length), children: listBlock(s.components) },
              { key: 'dirs', label: t('目錄（{0}）', s.directories.length), children: listBlock(s.directories) },
              { key: 'pkg', label: 'package.json', children: <><p>{t('Scripts：{0}', s.scripts.join(', ') || t('無'))}</p><p>{t('依賴：{0}', s.dependencies.join(', ') || t('無'))}</p></> },
            ]} />
            <Card size="small" title={t('靜態原始碼提醒（僅供參考，同時列入問題清單）')}>
              <DataTable<any> rows={s.findings} rowKey={f => `${f.ruleId}:${f.file}:${f.line}:${f.message}`} empty={t('沒有發現')} columns={[
                { title: t('規則'), value: f => f.ruleId }, { title: t('檔案'), value: f => f.file }, { title: t('行'), value: f => f.line }, { title: t('說明'), value: f => f.message },
              ]} />
            </Card>
          </Space>
        );
      }}</Loaded>}
    </Page>
  );
}

export function RouteExplorer() {
  const { id } = useParams();
  const navigate = useNavigate();
  const routes = useLoad<any[]>(id ? `/projects/${id}/routes` : null);
  const [path, setPath] = useState('');
  const { busy, run } = useAction();
  const add = () => run(async () => { await api(`/projects/${id}/routes`, 'POST', { path }); setPath(''); routes.reload(); }, t('已新增路由'));
  return (
    <Page title={t('路由探索')} extra={<>
      <ProjectPicker base="/routes" projectId={id} />
      {id && <ActionButton type="primary" action={async () => { const r = await api(`/projects/${id}/discover`, 'POST'); navigate(`/runs/${r.id}`); }}>{t('自動探索')}</ActionButton>}
    </>}>
      {!id ? <NeedProject /> : <Loaded state={routes}>{rows => (
        <DataTable<any> rows={rows} rowKey={r => r.id} empty={t('尚無路由。可自動探索、掃描原始碼，或手動新增。')}
          toolbar={<Space.Compact><Input placeholder="/about" aria-label={t('新路由')} value={path} onChange={e => setPath(e.target.value)} onPressEnter={add} /><Button loading={busy} disabled={!path.trim()} onClick={add}>{t('手動新增')}</Button></Space.Compact>}
          columns={[
            { title: t('路由'), value: r => r.path, render: r => <>{r.path} {r.dynamic && <Tag>{t('動態')}</Tag>}</> },
            { title: t('標題'), value: r => r.title }, { title: t('來源'), value: r => r.source },
            { title: t('載入狀態'), value: r => r.loadStatus, render: r => <Status value={r.loadStatus} /> },
            { title: 'HTTP', value: r => r.httpStatus ?? '' }, { title: t('錯誤'), value: r => r.error ?? '' },
            { title: t('最後檢查'), value: r => r.lastSeenAt, render: r => time(r.lastSeenAt) },
            { title: t('納入測試'), value: r => r.enabled, render: r => <Switch aria-label={t('納入 {0}', r.path)} checked={r.enabled} disabled={r.dynamic} onChange={enabled => run(async () => { await api(`/routes/${r.id}`, 'PUT', { enabled }); routes.reload(); })} /> },
            { title: t('操作'), value: () => '', render: r => (
              <Popconfirm title={t('刪除此路由？')} okText={t('刪除')} cancelText={t('取消')} onConfirm={() => run(async () => { await api(`/routes/${r.id}`, 'DELETE'); routes.reload(); }, t('已刪除'))}>
                <Button size="small" danger>{t('刪除')}</Button>
              </Popconfirm>) },
          ]} />
      )}</Loaded>}
      {id && <p><Link to={`/runner/${id}`}>{t('前往執行測試 →')}</Link></p>}
    </Page>
  );
}
