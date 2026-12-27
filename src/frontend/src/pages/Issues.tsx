import { useState } from 'react';
import { Alert, Button, Card, Descriptions, Input, Select, Space } from 'antd';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useLoad } from '../api';
import { ActionButton, DataTable, Loaded, Page, Severity, Shot, Status, useAction } from '../ui';
import { label, severities, time } from '../util';
import { t } from '../i18n';

const statuses = ['New', 'Confirmed', 'AcceptedRisk', 'Fixed', 'FalsePositive', 'Reopened'];
const sources = ['DOM Rule', 'CSS Rule', 'Visual Diff', 'axe-core', 'Browser Runtime', 'Static Source Scan'];

export function Issues() {
  const [params] = useSearchParams();
  const query = new URLSearchParams([...params].filter(([k]) => k === 'projectId' || k === 'runId')).toString();
  const state = useLoad<any[]>(`/issues?${query}`);
  const [filters, setFilters] = useState<Record<string, string | undefined>>({});
  const select = (key: string, placeholder: string, options: string[]) => (
    <Select key={key} allowClear placeholder={placeholder} aria-label={placeholder} style={{ width: 160 }} value={filters[key]}
      onChange={v => setFilters(f => ({ ...f, [key]: v }))} options={options.map(o => ({ value: o, label: label(o) }))} />
  );
  return (
    <Page title={t('問題管理')} extra={query && <Link to="/issues">{t('顯示全部問題')}</Link>}>
      <Loaded state={state}>{rows => {
        const shown = rows.filter(r => Object.entries(filters).every(([k, v]) => !v || r.issue[k] === v));
        return (
          <DataTable<any> rows={shown} rowKey={r => r.issue.id} empty={t('沒有符合的問題')}
            toolbar={[select('severity', t('嚴重程度'), [...severities]), select('status', t('狀態'), statuses), select('source', t('來源'), sources), select('category', t('分類'), [...new Set(rows.map(r => r.issue.category as string))])]}
            columns={[
              { title: t('問題'), value: r => r.issue.title, render: r => <Link to={`/issues/${r.issue.id}`}>{r.issue.title}</Link> },
              { title: t('嚴重程度'), value: r => r.issue.severity, render: r => <Severity value={r.issue.severity} /> },
              { title: t('狀態'), value: r => r.issue.status, render: r => <Status value={r.issue.status} /> },
              { title: t('分類'), value: r => r.issue.category }, { title: t('來源'), value: r => r.issue.source }, { title: t('專案'), value: r => r.projectName },
              { title: t('路由'), value: r => r.issue.route }, { title: t('解析度'), value: r => r.issue.viewport }, { title: t('瀏覽器'), value: r => r.issue.browser },
              { title: t('最後發現'), value: r => r.issue.lastSeen, render: r => time(r.issue.lastSeen) },
            ]} />
        );
      }}</Loaded>
    </Page>
  );
}

export function IssueDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const state = useLoad(`/issues/${id}`);
  const [note, setNote] = useState<string>();
  const { busy, run } = useAction();
  const update = (body: object, success: string) => run(async () => { await api(`/issues/${id}`, 'PUT', body); state.reload(); }, success);
  return (
    <Page title={t('問題 #{0}', id)} extra={<Link to="/issues">{t('返回清單')}</Link>}>
      <Loaded state={state}>{({ issue: i, rule, occurrences, projectName }: any) => (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Card size="small" title={<><Severity value={i.severity} />{i.title}</>}>
            <Space wrap style={{ marginBottom: 12 }}>
              <Select aria-label={t('問題狀態')} style={{ width: 200 }} value={i.status} disabled={busy} onChange={status => update({ status }, t('狀態已更新'))} options={statuses.map(s => ({ value: s, label: label(s) }))} />
              <Button disabled={busy} onClick={() => update({ status: 'AcceptedRisk' }, t('已忽略'))}>{t('忽略問題')}</Button>
              <Button disabled={busy} onClick={() => update({ status: 'Fixed' }, t('已標記修正'))}>{t('標記已修正')}</Button>
              {i.source !== 'Static Source Scan' && <ActionButton type="primary" action={async () => { const r = await api(`/issues/${id}/verify`, 'POST'); navigate(`/runs/${r.id}`); }}>{t('重新驗證')}</ActionButton>}
            </Space>
            {i.verificationNote && <Alert type="info" showIcon message={i.verificationNote} style={{ marginBottom: 12 }} />}
            <Descriptions size="small" column={{ xs: 1, md: 2 }} bordered>
              <Descriptions.Item label={t('說明')} span={2}>{i.description}</Descriptions.Item>
              <Descriptions.Item label={t('規則')}>{t('{0}（{1}）', i.ruleId, i.source)}</Descriptions.Item>
              <Descriptions.Item label={t('信心')}>{t('{0}：{1}', i.confidence, i.confidenceReason)}</Descriptions.Item>
              <Descriptions.Item label={t('專案')}>{projectName}</Descriptions.Item>
              <Descriptions.Item label={t('路由')}>{i.route}</Descriptions.Item>
              <Descriptions.Item label="URL" span={2}>{i.url || '—'}</Descriptions.Item>
              <Descriptions.Item label={t('瀏覽器')}>{i.browser}</Descriptions.Item>
              <Descriptions.Item label={t('解析度')}>{i.viewport} {i.width > 0 && `${i.width}×${i.height} @${i.dpr}x`}</Descriptions.Item>
              <Descriptions.Item label="Selector" span={2}><code>{i.selector || t('無（頁面層級）')}</code></Descriptions.Item>
              <Descriptions.Item label={t('首次發現')}>{time(i.firstSeen)}</Descriptions.Item>
              <Descriptions.Item label={t('最後發現')}>{t('{0}（出現 {1} 次）', time(i.lastSeen), i.occurrenceCount)}</Descriptions.Item>
            </Descriptions>
          </Card>
          <Card size="small" title={t('截圖證據')}><Shot path={i.screenshot} alt={t('{0} 的截圖證據', i.title)} width={480} /></Card>
          <Card size="small" title={t('量測與 DOM 資訊')}><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(JSON.parse(i.measurementsJson), null, 2)}</pre></Card>
          {rule && <Card size="small" title={t('影響、偵測方式與修正建議')}>
            <p>{rule.description}</p>
            <p><strong>{t('偵測邏輯：')}</strong>{rule.detectionLogic}</p>
            <p><strong>{t('修正建議：')}</strong>{rule.remediation}</p>
            <p><strong>{t('參考（需網路時自行開啟）：')}</strong><code>{rule.reference}</code></p>
            <p><strong>{t('重現步驟：')}</strong>{t('以 {0}、{1}×{2} 開啟路由 {3}，檢查 {4}。修正後按「重新驗證」。', i.browser, i.width, i.height, i.route, i.selector || t('整個頁面'))}</p>
          </Card>}
          <Card size="small" title={t('備註')}>
            <Input.TextArea rows={3} aria-label={t('問題備註')} value={note ?? i.note} onChange={e => setNote(e.target.value)} />
            <Button style={{ marginTop: 8 }} disabled={busy || note === undefined} onClick={() => update({ note }, t('備註已儲存'))}>{t('儲存備註')}</Button>
          </Card>
          <Card size="small" title={t('出現紀錄')}>
            <DataTable<any> rows={occurrences} rowKey={o => o.id} empty={t('來自靜態掃描，沒有執行紀錄')} columns={[
              { title: t('時間'), value: o => o.seenAt, render: o => time(o.seenAt) },
              { title: t('測試'), value: o => o.testRunId, render: o => <Link to={`/runs/${o.testRunId}`}>#{o.testRunId}</Link> },
              { title: t('訊息'), value: o => o.message },
              { title: t('證據'), value: () => '', render: o => <Shot path={o.screenshot} alt={t('歷史證據')} width={120} /> },
            ]} />
          </Card>
        </Space>
      )}</Loaded>
    </Page>
  );
}
