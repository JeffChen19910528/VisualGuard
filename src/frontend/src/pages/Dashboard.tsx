import { Alert, Card, Col, Row, Space, Statistic } from 'antd';
import { Link } from 'react-router-dom';
import { useLoad } from '../api';
import { DataTable, Loaded, Page, Severity, Status } from '../ui';
import { label, severities, time } from '../util';
import { t } from '../i18n';

export function Dashboard() {
  const state = useLoad('/dashboard');
  return (
    <Page title="Dashboard">
      <Loaded state={state}>{(d: any) => {
        const stats: [string, number][] = [[t('專案總數'), d.projects], [t('測試執行'), d.runs], [t('無缺陷案例'), d.casesPassed], [t('有缺陷案例'), d.casesFailed],
          [t('未完成案例'), d.casesNotCompleted], [t('問題總數'), d.issues], [t('未結案問題'), d.openIssues]];
        const peak = Math.max(1, ...d.trend.map((point: any) => point.issues));
        return (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            {d.projects === 0 && <Alert type="info" showIcon message={<>{t('尚未建立專案。')}<Link to="/projects">{t('新增第一個專案')}</Link></>} />}
            <Row gutter={[12, 12]}>{stats.map(([title, value]) => <Col key={title} xs={12} md={8} xl={6}><Card size="small"><Statistic title={title} value={value} /></Card></Col>)}</Row>
            <Card size="small" title={t('未結案問題（依嚴重程度）')}>
              <Space size="large" wrap>{severities.map(s => <span key={s}><Severity value={s} /> <strong data-testid={`sev-${s}`}>{d.bySeverity[s]}</strong></span>)}</Space>
              <div style={{ marginTop: 12 }}>{t('檢查結果：{0}', ['Passed', 'Failed', 'NotAssessed', 'Blocked', 'Skipped'].map(o => `${label(o)} ${d.checks[o] ?? 0}`).join('　'))}</div>
            </Card>
            <Card size="small" title={t('問題趨勢（最近 20 次測試的問題數）')}>
              {d.trend.length === 0 ? t('尚無測試資料') : (
                <div role="img" aria-label={t('問題趨勢：{0}', d.trend.map((point: any) => t('測試 {0} 有 {1} 個問題', point.runId, point.issues)).join(t('，')))} style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 140, overflowX: 'auto' }}>
                  {d.trend.map((point: any) => (
                    <Link key={point.runId} to={`/runs/${point.runId}`} title={t('{0} #{1}：{2}', point.projectName, point.runId, point.issues)} style={{ textAlign: 'center', minWidth: 34 }}>
                      <div>{point.issues}</div>
                      <div style={{ height: (point.issues / peak) * 90 + 2, background: '#1677ff' }} />
                      <div style={{ fontSize: 11 }}>#{point.runId}</div>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
            <Card size="small" title={t('各專案未結案問題')}>
              <DataTable<any> rows={d.projectQuality} rowKey={p => p.id} columns={[
                { title: t('專案'), value: p => p.name, render: p => <Link to={`/projects/${p.id}`}>{p.name}</Link> },
                ...severities.map(s => ({ title: s, value: (p: any) => p.open[s] })),
              ]} />
            </Card>
            <Card size="small" title={t('最近測試')}>
              <DataTable<any> rows={d.recentRuns} rowKey={r => r.id} empty={t('尚無測試紀錄')} columns={[
                { title: t('編號'), value: r => r.id, render: r => <Link to={`/runs/${r.id}`}>#{r.id}</Link> },
                { title: t('專案'), value: r => r.projectName }, { title: t('狀態'), value: r => r.status, render: r => <Status value={r.status} /> },
                { title: t('時間'), value: r => r.createdAt, render: r => time(r.createdAt) },
              ]} />
            </Card>
            <Card size="small" title={t('最近發現的問題')}>
              <DataTable<any> rows={d.recentIssues} rowKey={i => i.id} empty={t('尚未發現問題')} columns={[
                { title: t('問題'), value: i => i.title, render: i => <Link to={`/issues/${i.id}`}>{i.title}</Link> },
                { title: t('嚴重程度'), value: i => i.severity, render: i => <Severity value={i.severity} /> },
                { title: t('路由'), value: i => i.route }, { title: t('解析度'), value: i => i.viewport }, { title: t('首次發現'), value: i => i.firstSeen, render: i => time(i.firstSeen) },
              ]} />
            </Card>
          </Space>
        );
      }}</Loaded>
    </Page>
  );
}
