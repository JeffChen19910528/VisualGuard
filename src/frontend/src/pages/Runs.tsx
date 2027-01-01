import { useMemo, useState } from 'react';
import { Alert, Button, Card, Descriptions, Drawer, Form, Popconfirm, Progress, Select, Space, Table } from 'antd';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useLoad } from '../api';
import { ActionButton, Choices, DataTable, Loaded, NeedProject, Page, ProjectPicker, Severity, Shot, Status, useAction } from '../ui';
import { appViewports, isActiveRun as active, label, platformLabel, time } from '../util';
import { t } from '../i18n';

export function Runner() {
  const { id } = useParams();
  const navigate = useNavigate();
  const routes = useLoad<any[]>(id ? `/projects/${id}/routes` : null);
  const settings = useLoad('/settings');
  const project = useLoad(id ? `/projects/${id}` : null);
  const { busy, run } = useAction();
  return (
    <Page title={t('執行測試')} extra={<ProjectPicker base="/runner" projectId={id} />}>
      {!id ? <NeedProject /> : <Loaded state={project}>{(p: any) => <Loaded state={settings}>{(s: any) => <Loaded state={routes}>{list => {
        const isApp = p.platform !== 'web';
        const viewports: any[] = isApp ? appViewports[p.platform] : s.settings.viewports;
        const usable = list.filter(r => r.enabled && !r.dynamic);
        const skipped = list.length - usable.length;
        return (
          <Card key={id}>
            <Form layout="vertical" initialValues={{ browsers: s.settings.browsers, viewports: viewports.map(v => v.name), routeIds: [] }}
              onFinish={values => run(async () => {
                const result = await api(`/projects/${id}/runs`, 'POST', { routeIds: values.routeIds, browsers: values.browsers, viewports: viewports.filter(v => values.viewports.includes(v.name)) });
                navigate(`/runs/${result.id}`);
              })}>
              <Form.Item name="routeIds" label={t('{0}（不選則測試全部 {1} 個啟用項目{2}）', isApp ? t('畫面') : t('路由'), usable.length, usable.length ? '' : isApp ? t('；目前只測試啟動畫面 /') : t('；目前沒有路由，只測試 /'))}>
                <Select mode="multiple" allowClear optionFilterProp="label" options={usable.map(r => ({ value: r.id, label: r.path }))} />
              </Form.Item>
              {isApp
                ? <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('{0}：畫面路徑如「/設定/關於」代表依序點擊這兩個名稱的控制項。不適用的檢查會標為「略過」，不算通過。', platformLabel[p.platform])} />
                : <Form.Item name="browsers" label={t('瀏覽器（是否已安裝請見系統診斷）')} rules={[{ required: true, message: t('請選擇瀏覽器') }]}>
                  <Choices options={['chromium', 'firefox', 'webkit']} />
                </Form.Item>}
              <Form.Item name="viewports" label={t('解析度')} rules={[{ required: true, message: t('請選擇解析度') }]}>
                <Choices options={viewports.map(v => ({ value: v.name, label: v.name === 'Device' ? t('裝置實際螢幕') : `${v.name} ${v.width}×${v.height}` }))} />
              </Form.Item>
              {skipped > 0 && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('{0} 個停用或動態路由不會測試，也不會算作通過。', skipped)} />}
              <Button type="primary" htmlType="submit" loading={busy}>{t('開始測試')}</Button>
            </Form>
          </Card>
        );
      }}</Loaded>}</Loaded>}</Loaded>}
    </Page>
  );
}

function CaseDrawer({ caseId, onClose }: { caseId: number; onClose(): void }) {
  const state = useLoad(`/cases/${caseId}`);
  return (
    <Drawer open width="min(900px, 100%)" title={t('測試案例')} onClose={onClose}>
      <Loaded state={state}>{({ testCase: c, issues }: any) => (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Descriptions size="small" column={1}>
            <Descriptions.Item label="URL">{c.url}</Descriptions.Item>
            <Descriptions.Item label={t('頁面標題')}>{c.title || '—'}</Descriptions.Item>
            <Descriptions.Item label={t('環境')}>{t('{0} {1}，{2} {3}×{4} @{5}x', c.browser, c.browserVersion, c.viewport, c.width, c.height, c.dpr)}</Descriptions.Item>
            <Descriptions.Item label={t('狀態')}><Status value={c.status} />{c.error}</Descriptions.Item>
            {c.notes.length > 0 && <Descriptions.Item label={t('備註')}>{c.notes.join(t('；'))}</Descriptions.Item>}
          </Descriptions>
          <Shot path={c.screenshot} alt={t('整頁截圖')} width={520} />
          <h4>{t('問題')}</h4>
          {issues.length === 0 ? <p>{t('此案例沒有回報問題。')}</p> : <ul>{issues.map((i: any) => <li key={i.id}><Severity value={i.severity} /><Link to={`/issues/${i.id}`}>{i.title}</Link> {i.selector}</li>)}</ul>}
          <h4>{t('各項檢查')}</h4>
          <DataTable<any> rows={c.results} rowKey={r => r.id} columns={[
            { title: t('規則'), value: r => r.ruleId }, { title: t('結果'), value: r => r.outcome, render: r => <Status value={r.outcome} /> }, { title: t('原因'), value: r => r.note ?? '' },
          ]} />
        </Space>
      )}</Loaded>
    </Drawer>
  );
}

/** The same route in every tested viewport, side by side. */
function ViewportComparison({ cases }: { cases: any[] }) {
  const [key, setKey] = useState<string>();
  // Grouped once per result set, so choosing a route does not scan every case again.
  const groups = useMemo(() => {
    const byRoute = new Map<string, any[]>();
    for (const item of cases) {
      const name = `${item.testCase.route} · ${item.testCase.browser}`;
      const group = byRoute.get(name);
      if (group) group.push(item); else byRoute.set(name, [item]);
    }
    for (const group of byRoute.values()) group.sort((a, b) => b.testCase.width - a.testCase.width);
    return byRoute;
  }, [cases]);
  const shown = (key && groups.get(key)) || [];
  return (
    <Card size="small" title={t('解析度並排比較')}>
      <Select allowClear showSearch aria-label={t('比較解析度的路由')} placeholder={t('選擇路由')} style={{ width: 320 }} value={key} onChange={setKey} options={[...groups.keys()].map(g => ({ value: g, label: g }))} />
      {key && <div style={{ display: 'flex', gap: 16, overflowX: 'auto', marginTop: 12, alignItems: 'flex-start' }} tabIndex={0} role="region" aria-label={t('各解析度截圖')}>
        {shown.map(c => (
          <figure key={c.testCase.id} style={{ margin: 0 }}>
            <figcaption>{t('{0} {1}×{2}，失敗檢查 {3}', c.testCase.viewport, c.testCase.width, c.testCase.height, c.failedChecks)}</figcaption>
            <Shot path={c.testCase.screenshot} alt={t('{0} 版面', c.testCase.viewport)} width={Math.max(140, Math.round(c.testCase.width / 4))} />
          </figure>
        ))}
      </div>}
    </Card>
  );
}

export function RunResults() {
  const { id } = useParams();
  const navigate = useNavigate();
  const state = useLoad(`/runs/${id}`, d => active(d.run.status));
  const status: string | undefined = state.data?.run.status;
  const cases = useLoad<any[]>(`/runs/${id}/cases`, () => !status || active(status));
  const [selected, setSelected] = useState<number | null>(null);
  return (
    <Page title={t('測試結果 #{0}', id)} extra={state.data && <>
      {active(status!) && <ActionButton danger action={async () => { await api(`/runs/${id}/cancel`, 'POST'); state.reload(); }} success={t('已要求停止')}>{t('停止測試')}</ActionButton>}
      {state.data.run.kind === 'Test' && !active(status!) && <>
        <Popconfirm title={t('把本次所有成功載入的截圖設為 Baseline？')} okText={t('建立')} cancelText={t('取消')} onConfirm={async () => { await api(`/runs/${id}/baselines`, 'POST'); navigate('/baselines'); }}>
          <Button>{t('全部設為 Baseline')}</Button>
        </Popconfirm>
        <Button onClick={() => navigate(`/issues?runId=${id}`)}>{t('本次問題')}</Button>
      </>}
      {state.data.run.kind === 'Discovery' && !active(status!) && <Button type="primary" onClick={() => navigate(`/routes/${state.data.run.projectId}`)}>{t('查看路由')}</Button>}
    </>}>
      <Loaded state={state}>{(d: any) => {
        const config = JSON.parse(d.run.configJson);
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            <Card size="small">
              <Descriptions size="small" column={{ xs: 1, md: 3 }}>
                <Descriptions.Item label={t('專案')}><Link to={`/projects/${d.run.projectId}`}>{d.projectName}</Link></Descriptions.Item>
                <Descriptions.Item label={t('狀態')}><span data-testid="run-status"><Status value={d.run.status} /></span></Descriptions.Item>
                <Descriptions.Item label={t('開始')}>{time(d.run.startedAt)}</Descriptions.Item>
                <Descriptions.Item label={t('結束')}>{time(d.run.finishedAt)}</Descriptions.Item>
                <Descriptions.Item label={t('目標')}>{config.target}</Descriptions.Item>
                <Descriptions.Item label={t('問題數')}>{d.issueCount}</Descriptions.Item>
              </Descriptions>
              {active(d.run.status) && <><Progress percent={d.run.total ? Math.round((d.run.progress / d.run.total) * 100) : 0} status="active" /><div>{d.run.message}</div></>}
              {d.run.kind === 'Discovery' ? <div>{d.run.message}</div> : <>
                <div>{t('案例 {0}：無缺陷 {1}、有缺陷 {2}、未完成 {3}', d.summary.total, d.summary.passed, d.summary.failed, d.summary.notCompleted)}</div>
                <div>{t('檢查：{0}', ['Passed', 'Failed', 'NotAssessed', 'Blocked', 'Skipped'].map(o => `${label(o)} ${d.checks[o] ?? 0}`).join('　'))}</div>
              </>}
              {config.skippedRoutes.length > 0 && <div>{t('未測試路由：{0}', config.skippedRoutes.join(', '))}</div>}
            </Card>
            {d.run.error && <Alert type="error" showIcon message={d.run.error} />}
            {d.run.kind === 'Test' && (cases.data?.length ?? 0) > 0 && <ViewportComparison cases={cases.data!} />}
            {d.run.kind === 'Test' && (
              <DataTable<any> rows={cases.data ?? []} rowKey={r => r.testCase.id} empty={active(d.run.status) ? t('測試進行中…') : t('沒有案例')} columns={[
                { title: t('路由'), value: r => r.testCase.route, render: r => <Button type="link" onClick={() => setSelected(r.testCase.id)}>{r.testCase.route}</Button> },
                { title: t('瀏覽器'), value: r => r.testCase.browser }, { title: t('解析度'), value: r => r.testCase.viewport },
                { title: t('狀態'), value: r => r.testCase.status, render: r => <Status value={r.testCase.status} /> },
                { title: t('失敗檢查'), value: r => r.failedChecks },
                { title: t('視覺比對'), value: r => r.visual?.status ?? '', render: r => r.visual ? <Status value={r.visual.status} /> : '—' },
                { title: t('操作'), value: () => '', render: r => <Space>
                  <Button size="small" onClick={() => setSelected(r.testCase.id)}>{t('詳情')}</Button>
                  {r.testCase.status === 'Completed' && <ActionButton size="small" action={() => api(`/cases/${r.testCase.id}/baseline`, 'POST')} success={t('已設為 Baseline')}>{t('設為 Baseline')}</ActionButton>}
                </Space> },
              ]} />
            )}
          </Space>
        );
      }}</Loaded>
      {selected && <CaseDrawer caseId={selected} onClose={() => setSelected(null)} />}
    </Page>
  );
}

export function History() {
  const state = useLoad<any[]>('/runs', list => list.some(r => active(r.run.status)));
  const [picked, setPicked] = useState<number[]>([]);
  const [comparison, setComparison] = useState<any>(null);
  const { busy, run } = useAction();
  const compare = () => run(async () => {
    const [a, b] = [...picked].sort((x, y) => x - y);
    setComparison({ a, b, ...(await api(`/runs/compare?a=${a}&b=${b}`)) });
  });
  return (
    <Page title={t('測試紀錄')} extra={<Button type="primary" disabled={picked.length !== 2} loading={busy} onClick={compare}>{t('比較所選兩次')}</Button>}>
      <Loaded state={state}>{rows => (
        <DataTable<any> rows={rows} rowKey={r => r.run.id} empty={t('尚無測試紀錄')}
          rowSelection={{ selectedRowKeys: picked, onChange: keys => setPicked(keys.slice(-2) as number[]), hideSelectAll: true, getCheckboxProps: r => ({ disabled: r.run.kind !== 'Test', 'aria-label': t('選取測試 {0}', r.run.id) }) }}
          columns={[
            { title: t('編號'), value: r => r.run.id, render: r => <Link to={`/runs/${r.run.id}`}>#{r.run.id}</Link> },
            { title: t('專案'), value: r => r.projectName }, { title: t('類型'), value: r => r.run.kind === 'Test' ? t('測試') : t('路由探索') },
            { title: t('狀態'), value: r => r.run.status, render: r => <Status value={r.run.status} /> },
            { title: t('案例'), value: r => r.summary.total }, { title: t('有缺陷'), value: r => r.summary.failed }, { title: t('未完成'), value: r => r.summary.notCompleted },
            { title: t('建立時間'), value: r => r.run.createdAt, render: r => time(r.run.createdAt) },
          ]} />
      )}</Loaded>
      {comparison && (
        <Card title={`#${comparison.a} → #${comparison.b}`} style={{ marginTop: 16 }}>
          {([['added', t('新增')], ['resolved', t('已消失（同一檢查已重新執行）')], ['notAssessed', t('無法判定（新測試未執行該檢查）')], ['persisting', t('持續存在')]] as const).map(([key, title]) => (
            <div key={key}>
              <h4>{t('{0}：{1}', title, comparison[key].length)}</h4>
              {comparison[key].length > 0 && <Table size="small" rowKey="id" dataSource={comparison[key]} pagination={{ pageSize: 8 }} columns={[
                { title: t('問題'), render: (_: unknown, i: any) => <Link to={`/issues/${i.id}`}>{i.title}</Link> },
                { title: t('路由'), dataIndex: 'route' }, { title: t('解析度'), dataIndex: 'viewport' }, { title: t('瀏覽器'), dataIndex: 'browser' },
              ]} />}
            </div>
          ))}
        </Card>
      )}
    </Page>
  );
}
