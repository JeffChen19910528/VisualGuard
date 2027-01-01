import { useState } from 'react';
import { Button, Card, Descriptions, Popconfirm, Space, Tag } from 'antd';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useLoad } from '../api';
import { ActionButton, DataTable, Loaded, Page, Severity, Status } from '../ui';
import { ProjectForm } from './ProjectForm';
import { isActiveRun, platformLabel, severities, time } from '../util';
import { t } from '../i18n';

export function Projects() {
  const state = useLoad<any[]>('/projects');
  const [editing, setEditing] = useState<any>(null);
  return (
    <Page title={t('專案管理')} extra={<Button type="primary" onClick={() => setEditing({})}>{t('新增專案')}</Button>}>
      <Loaded state={state}>{rows => (
        <DataTable<any> rows={rows} rowKey={r => r.project.id} empty={t('尚無專案')} columns={[
          { title: t('名稱'), value: r => r.project.name, render: r => <Link to={`/projects/${r.project.id}`}>{r.project.name}</Link> },
          { title: t('對象'), value: r => platformLabel[r.project.platform] },
          { title: t('來源'), value: r => r.project.sourceType === 'App' ? r.project.appId || r.project.appPath : r.project.sourceType === 'Folder' ? r.project.rootPath : r.project.baseUrl },
          { title: t('未結案問題'), value: r => Object.values<number>(r.openIssues).reduce((a, b) => a + b, 0) },
          { title: t('最近測試'), value: r => r.lastRun?.createdAt, render: r => r.lastRun ? <Link to={`/runs/${r.lastRun.id}`}>#{r.lastRun.id} {time(r.lastRun.createdAt)}</Link> : '—' },
          { title: t('操作'), value: () => '', render: r => (
            <Space>
              <Button size="small" onClick={() => setEditing(r.project)}>{t('編輯')}</Button>
              <Popconfirm title={t('刪除專案？')} description={t('會刪除 VisualGuard 內的紀錄與證據，不會動到專案原始碼。')} okText={t('刪除')} cancelText={t('取消')} onConfirm={async () => { await api(`/projects/${r.project.id}`, 'DELETE'); state.reload(); }}>
                <Button size="small" danger>{t('刪除')}</Button>
              </Popconfirm>
            </Space>) },
        ]} />
      )}</Loaded>
      {editing && <ProjectForm project={editing.id ? editing : undefined} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); state.reload(); }} />}
    </Page>
  );
}

export function ProjectDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const project = useLoad(`/projects/${id}`);
  const runs = useLoad<any[]>(`/runs?projectId=${id}`, list => list.some(r => isActiveRun(r.run.status)));
  const scans = useLoad<any[]>(`/projects/${id}/scans`);
  const issues = useLoad<any[]>(`/issues?projectId=${id}`);
  const [editing, setEditing] = useState(false);
  const open = (issues.data ?? []).filter(i => ['New', 'Confirmed', 'Reopened'].includes(i.issue.status));
  return (
    <Page title={project.data?.name ?? t('專案')} extra={<>
      <Button onClick={() => setEditing(true)} disabled={!project.data}>{t('編輯')}</Button>
      {project.data?.sourceType === 'Folder' && <ActionButton action={async () => { await api(`/projects/${id}/scan`, 'POST'); scans.reload(); issues.reload(); }} success={t('掃描完成')}>{t('掃描原始碼')}</ActionButton>}
      {project.data?.sourceType !== 'App' && <ActionButton action={async () => { const run = await api(`/projects/${id}/discover`, 'POST'); navigate(`/runs/${run.id}`); }}>{t('探索路由')}</ActionButton>}
      <Button type="primary" onClick={() => navigate(`/runner/${id}`)}>{t('執行測試')}</Button>
    </>}>
      <Loaded state={project}>{(p: any) => (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Card size="small">
            <Descriptions column={{ xs: 1, md: 2 }} size="small">
              <Descriptions.Item label={t('對象')}>{platformLabel[p.platform]}</Descriptions.Item>
              <Descriptions.Item label={t('來源')}>{p.sourceType === 'App' ? [p.appId, p.appPath].filter(Boolean).join('　') : p.sourceType === 'Folder' ? p.rootPath : p.baseUrl}</Descriptions.Item>
              <Descriptions.Item label={t('說明')}>{p.description || '—'}</Descriptions.Item>
              <Descriptions.Item label={t('測試方式')}>{p.sourceType === 'App' ? t('啟動應用程式') : p.startApproved ? `npm run ${p.startScript}` : p.baseUrl ? p.baseUrl : t('唯讀靜態伺服器')}</Descriptions.Item>
              <Descriptions.Item label={t('建立時間')}>{time(p.createdAt)}</Descriptions.Item>
              <Descriptions.Item label={t('網路')}>{p.allowLocalhost && <Tag>localhost</Tag>}{p.allowPrivateNetwork && <Tag>{t('私有網段')}</Tag>}{!p.allowLocalhost && !p.allowPrivateNetwork && t('預設限制')}</Descriptions.Item>
              <Descriptions.Item label={t('未結案')}>{severities.map(s => <span key={s}><Severity value={s} />{open.filter(i => i.issue.severity === s).length} </span>)}</Descriptions.Item>
            </Descriptions>
            <Space wrap><Link to={`/scanner/${id}`}>{t('掃描結果')}</Link><Link to={`/routes/${id}`}>{t('路由清單')}</Link><Link to={`/issues?projectId=${id}`}>{t('問題清單')}</Link><Link to="/reports">{t('產生報告')}</Link></Space>
          </Card>
          <Card size="small" title={t('測試歷史')}>
            <DataTable<any> rows={runs.data ?? []} rowKey={r => r.run.id} empty={t('尚未測試')} columns={[
              { title: t('編號'), value: r => r.run.id, render: r => <Link to={`/runs/${r.run.id}`}>#{r.run.id}</Link> },
              { title: t('類型'), value: r => r.run.kind === 'Test' ? t('測試') : t('路由探索') },
              { title: t('狀態'), value: r => r.run.status, render: r => <Status value={r.run.status} /> },
              { title: t('案例'), value: r => r.summary.total }, { title: t('有缺陷'), value: r => r.summary.failed },
              { title: t('時間'), value: r => r.run.createdAt, render: r => time(r.run.createdAt) },
            ]} />
          </Card>
          <Card size="small" title={t('掃描紀錄')}>
            <DataTable<any> rows={scans.data ?? []} rowKey={s => s.id} empty={t('尚未掃描')} columns={[
              { title: t('時間'), value: s => s.startedAt, render: s => time(s.startedAt) }, { title: t('狀態'), value: s => s.status, render: s => <Status value={s.status} /> },
              { title: t('框架'), value: s => s.framework }, { title: t('檔案數'), value: s => s.fileCount }, { title: t('錯誤'), value: s => s.error ?? '' },
            ]} />
          </Card>
          {editing && <ProjectForm project={p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); project.reload(); }} />}
        </Space>
      )}</Loaded>
    </Page>
  );
}
