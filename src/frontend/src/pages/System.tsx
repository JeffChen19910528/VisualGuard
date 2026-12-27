import { useState } from 'react';
import { Alert, Button, Card, Form, Input, InputNumber, Popconfirm, Select, Space, Switch, Tabs } from 'antd';
import { api, useLoad } from '../api';
import { ActionButton, Choices, DataTable, Loaded, Page, Picker, Severity, Status, useAction } from '../ui';
import { label, severities, time } from '../util';
import { t } from '../i18n';

const reportTypes = [['quality', t('專案品質')], ['run', t('測試結果')], ['issues', t('UI 問題')], ['accessibility', t('無障礙')], ['visual', t('視覺回歸')], ['history', t('測試歷史')]];

export function Reports() {
  const state = useLoad<any[]>('/reports');
  const projects = useLoad<any[]>('/projects');
  const runs = useLoad<any[]>('/runs');
  const [form] = Form.useForm();
  const projectId = Form.useWatch('projectId', form);
  const { busy, run } = useAction();
  return (
    <Page title={t('報告')}>
      <Card size="small" style={{ marginBottom: 16 }}>
        <Form form={form} layout="inline" initialValues={{ type: 'quality', format: 'html' }}
          onFinish={values => run(async () => { await api('/reports', 'POST', values); state.reload(); }, t('報告已產生'))}>
          <Form.Item name="projectId" label={t('專案')} rules={[{ required: true, message: t('請選擇專案') }]}>
            <Picker style={{ width: 220 }} onChange={() => form.setFieldValue('runId', undefined)} options={(projects.data ?? []).map(p => ({ value: p.project.id, label: p.project.name }))} />
          </Form.Item>
          <Form.Item name="type" label={t('類型')}><Select style={{ width: 140 }} options={reportTypes.map(([value, text]) => ({ value, label: text }))} /></Form.Item>
          <Form.Item name="runId" label={t('測試（選填）')}><Select allowClear style={{ width: 130 }} options={(runs.data ?? []).filter(r => r.run.projectId === projectId && r.run.kind === 'Test').map(r => ({ value: r.run.id, label: `#${r.run.id}` }))} /></Form.Item>
          <Form.Item name="format" label={t('格式')}><Select style={{ width: 100 }} options={['html', 'json', 'csv', 'md'].map(v => ({ value: v, label: v.toUpperCase() }))} /></Form.Item>
          <Button type="primary" htmlType="submit" loading={busy}>{t('產生報告')}</Button>
        </Form>
      </Card>
      <Loaded state={state}>{rows => (
        <DataTable<any> rows={rows} rowKey={r => r.report.id} empty={t('尚無報告')} columns={[
          { title: t('專案'), value: r => r.projectName }, { title: t('類型'), value: r => reportTypes.find(pair => pair[0] === r.report.type)?.[1] ?? r.report.type },
          { title: t('格式'), value: r => r.report.format.toUpperCase() }, { title: t('測試'), value: r => r.report.testRunId ?? '' },
          { title: t('大小 KB'), value: r => Math.ceil(r.report.size / 1024) }, { title: t('時間'), value: r => r.report.createdAt, render: r => time(r.report.createdAt) },
          { title: t('操作'), value: () => '', render: r => <Space>
            <Button size="small" href={`/api/reports/${r.report.id}/download`} download>{t('下載')}</Button>
            <Popconfirm title={t('刪除報告？')} okText={t('刪除')} cancelText={t('取消')} onConfirm={async () => { await api(`/reports/${r.report.id}`, 'DELETE'); state.reload(); }}><Button size="small" danger>{t('刪除')}</Button></Popconfirm>
          </Space> },
        ]} />
      )}</Loaded>
    </Page>
  );
}

function General() {
  const state = useLoad('/settings');
  const { busy, run } = useAction();
  return (
    <Loaded state={state}>{(d: any) => (
      <Form layout="vertical" initialValues={d.settings} onFinish={values => run(async () => { await api('/settings', 'PUT', values); state.reload(); }, t('設定已儲存'))}>
        <Form.Item name="browsers" label={t('預設瀏覽器')} rules={[{ required: true, message: t('請至少選一個') }]}><Choices options={['chromium', 'firefox', 'webkit']} /></Form.Item>
        <Form.List name="viewports">{(fields, { add, remove }) => (
          <Card size="small" title={t('預設解析度')} style={{ marginBottom: 16 }}>
            {fields.map(field => (
              <Space key={field.key} wrap align="baseline">
                <Form.Item name={[field.name, 'name']} label={t('名稱')} rules={[{ required: true, message: t('必填') }]}><Input style={{ width: 130 }} /></Form.Item>
                <Form.Item name={[field.name, 'width']} label={t('寬')} rules={[{ required: true, message: t('必填') }]}><InputNumber min={200} max={3840} /></Form.Item>
                <Form.Item name={[field.name, 'height']} label={t('高')} rules={[{ required: true, message: t('必填') }]}><InputNumber min={200} max={2400} /></Form.Item>
                <Form.Item name={[field.name, 'dpr']} label={t('縮放')}><InputNumber min={1} max={3} /></Form.Item>
                <Form.Item name={[field.name, 'touch']} label={t('觸控')} valuePropName="checked"><Switch /></Form.Item>
                <Button danger onClick={() => remove(field.name)} disabled={fields.length === 1}>{t('移除')}</Button>
              </Space>
            ))}
            <Button onClick={() => add({ name: '', width: 1024, height: 768, dpr: 1, touch: false })}>{t('新增解析度')}</Button>
          </Card>
        )}</Form.List>
        <Space wrap>
          <Form.Item name="timeoutMs" label={t('單頁逾時（毫秒）')}><InputNumber min={3000} max={120000} step={1000} /></Form.Item>
          <Form.Item name="runTimeoutMinutes" label={t('整次測試上限（分鐘）')}><InputNumber min={1} max={240} /></Form.Item>
        </Space>
        {(['screenshotDir', 'baselineDir', 'reportDir'] as const).map((key, i) => (
          <Form.Item key={key} name={key} label={[t('截圖儲存位置'), t('Baseline 儲存位置'), t('報告儲存位置')][i]} extra={t('目前：{0}（留空使用預設）', d.effective[['screenshots', 'baselines', 'reports'][i]])}><Input /></Form.Item>
        ))}
        <Space wrap>
          <Form.Item name="pixelThreshold" label={t('新專案預設色差容忍 0–1')}><InputNumber min={0} max={1} step={0.05} /></Form.Item>
          <Form.Item name="maxDiffRatio" label={t('新專案預設可接受差異比例 0–1')}><InputNumber min={0} max={1} step={0.001} /></Form.Item>
        </Space>
        <Button type="primary" htmlType="submit" loading={busy}>{t('儲存設定')}</Button>
      </Form>
    )}</Loaded>
  );
}

function RuleSettings() {
  const state = useLoad<any[]>('/rules');
  const { run } = useAction();
  const update = (id: string, body: object) => run(async () => { await api(`/rules/${id}`, 'PUT', body); state.reload(); }, t('規則已更新'));
  return (
    <Loaded state={state}>{rows => (
      <DataTable<any> rows={rows} rowKey={r => r.id} expandable={{ expandedRowRender: r => <><p>{r.description}</p><p>{t('偵測：{0}', r.detectionLogic)}</p><p>{t('建議：{0}', r.remediation)}</p><p>{t('參考：')}<code>{r.reference}</code></p></> }}
        columns={[
          { title: 'Rule ID', value: r => r.id }, { title: t('名稱'), value: r => r.name }, { title: t('分類'), value: r => r.category },
          { title: t('嚴重程度'), value: r => r.severity, render: r => <Select size="small" style={{ width: 110 }} aria-label={t('{0} 嚴重程度', r.id)} value={r.severity} onChange={severity => update(r.id, { severity })} options={severities.map(s => ({ value: s, label: <Severity value={s} /> }))} /> },
          { title: t('啟用'), value: r => r.enabled, render: r => <Switch aria-label={t('啟用 {0}', r.id)} checked={r.enabled} onChange={enabled => update(r.id, { enabled })} /> },
        ]} />
    )}</Loaded>
  );
}

function Backups() {
  const state = useLoad<any[]>('/backups');
  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Alert type="info" showIcon message={t('備份包含資料庫、截圖、Baseline 與報告。還原前會先自動備份目前狀態。')} />
      <ActionButton type="primary" action={async () => { await api('/backups', 'POST'); state.reload(); }} success={t('備份完成')}>{t('建立備份')}</ActionButton>
      <Loaded state={state}>{rows => (
        <DataTable<any> rows={rows} rowKey={r => r.name} empty={t('尚無備份')} columns={[
          { title: t('檔名'), value: r => r.name }, { title: t('大小 KB'), value: r => Math.ceil(r.size / 1024) }, { title: t('時間'), value: r => r.createdAt, render: r => time(r.createdAt) },
          { title: t('操作'), value: () => '', render: r => (
            <Popconfirm title={t('還原此備份？')} description={t('目前資料會被備份內容取代。')} okText={t('還原')} cancelText={t('取消')} onConfirm={async () => { await api(`/backups/${r.name}/restore`, 'POST'); window.location.assign('/'); }}>
              <Button size="small" danger>{t('還原')}</Button>
            </Popconfirm>) },
        ]} />
      )}</Loaded>
    </Space>
  );
}

export function Settings() {
  return (
    <Page title={t('系統設定')}>
      <Tabs items={[{ key: 'general', label: t('一般'), children: <General /> }, { key: 'rules', label: t('規則'), children: <RuleSettings /> }, { key: 'backup', label: t('備份與還原'), children: <Backups /> }]} />
    </Page>
  );
}

export function Diagnostics() {
  const [requested, setRequested] = useState(0);
  const state = useLoad<any[]>(`/diagnostics?n=${requested}`);
  return (
    <Page title={t('系統診斷')} extra={<Button onClick={() => setRequested(n => n + 1)} loading={state.loading}>{t('重新檢查')}</Button>}>
      <Loaded state={state}>{rows => (
        <DataTable<any> rows={rows} rowKey={r => r.name} columns={[
          { title: t('項目'), value: r => r.name }, { title: t('狀態'), value: r => r.status, render: r => <Status value={r.status} /> }, { title: t('詳細'), value: r => r.detail },
        ]} />
      )}</Loaded>
      <p>{t('{0}：瀏覽器未安裝時，對應測試會標示為「{1}」，不會算作通過。', label('Warning'), label('NotAssessed'))}</p>
    </Page>
  );
}
