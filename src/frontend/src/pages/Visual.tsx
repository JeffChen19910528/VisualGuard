import { useState } from 'react';
import { Button, Card, Drawer, InputNumber, Modal, Popconfirm, Space, Tag, Typography } from 'antd';
import { Link } from 'react-router-dom';
import { api, useLoad } from '../api';
import { ActionButton, DataTable, Loaded, Page, Shot, Status, useAction } from '../ui';
import { time } from '../util';
import { t } from '../i18n';

const columns = { display: 'flex', gap: 12, flexWrap: 'wrap' as const, alignItems: 'flex-start' };

export function Visual() {
  const state = useLoad<any[]>('/visual-diffs');
  const [selected, setSelected] = useState<any>(null);
  return (
    <Page title={t('視覺回歸')}>
      <Typography.Paragraph type="secondary">{t('建立 Baseline 後再次執行測試，就會在這裡看到比對結果。紫紅色區塊是忽略區域。')}</Typography.Paragraph>
      <Loaded state={state}>{rows => (
        <DataTable<any> rows={rows} rowKey={r => r.diff.id} empty={t('尚無比對結果')} columns={[
          { title: t('測試'), value: r => r.runId, render: r => <Link to={`/runs/${r.runId}`}>#{r.runId}</Link> },
          { title: t('專案'), value: r => r.projectName }, { title: t('路由'), value: r => r.route }, { title: t('瀏覽器'), value: r => r.browser }, { title: t('解析度'), value: r => r.viewport },
          { title: t('結果'), value: r => r.diff.status, render: r => <Status value={r.diff.status} /> },
          { title: t('差異 %'), value: r => r.diff.diffRatio, render: r => (r.diff.diffRatio * 100).toFixed(3) },
          { title: t('差異像素'), value: r => r.diff.diffPixels }, { title: t('時間'), value: r => r.finishedAt, render: r => time(r.finishedAt) },
          { title: t('操作'), value: () => '', render: r => <Button size="small" onClick={() => setSelected(r)}>{t('檢視差異')}</Button> },
        ]} />
      )}</Loaded>
      {selected && (
        <Drawer open width="100%" title={`${selected.route} · ${selected.viewport}`} onClose={() => setSelected(null)}>
          <p>{t('差異 {0}%（{1} 像素）', (selected.diff.diffRatio * 100).toFixed(3), selected.diff.diffPixels)}</p>
          <p>{t('差異區域：')}{JSON.parse(selected.diff.regionsJson).map((r: any, i: number) => <Tag key={i}>x{r.x} y{r.y} {r.width}×{r.height}</Tag>)}</p>
          <div style={columns}>
            <figure><figcaption>Baseline</figcaption><Shot path={selected.baselinePath} alt={t('Baseline 截圖')} /></figure>
            <figure><figcaption>{t('本次')}</figcaption><Shot path={selected.screenshot} alt={t('本次截圖')} /></figure>
            <figure><figcaption>{t('差異標示')}</figcaption><Shot path={selected.diff.diffPath} alt={t('差異圖')} /></figure>
          </div>
        </Drawer>
      )}
    </Page>
  );
}

function RectEditor({ baseline, onClose }: { baseline: any; onClose(saved: boolean): void }) {
  const [rects, setRects] = useState<any[]>(JSON.parse(baseline.rectsJson));
  const { busy, run } = useAction();
  return (
    <Modal open title={t('忽略區域（截圖像素座標）')} onCancel={() => onClose(false)} okText={t('儲存')} cancelText={t('取消')} confirmLoading={busy}
      onOk={() => run(async () => { await api(`/baselines/${baseline.id}`, 'PUT', { rects }); onClose(true); }, t('忽略區域已儲存'))}>
      <Shot path={baseline.path} alt={t('Baseline 截圖')} width={440} />
      {rects.map((rect, i) => (
        <Space key={i} style={{ marginTop: 8, display: 'flex' }} wrap>
          {(['x', 'y', 'width', 'height'] as const).map(k => <InputNumber key={k} addonBefore={k} style={{ width: 120 }} min={k === 'x' || k === 'y' ? 0 : 1} value={rect[k]}
            onChange={v => setRects(list => list.map((r, j) => (j === i ? { ...r, [k]: v ?? 0 } : r)))} />)}
          <Button danger onClick={() => setRects(list => list.filter((_, j) => j !== i))}>{t('移除')}</Button>
        </Space>
      ))}
      <Button style={{ marginTop: 8 }} onClick={() => setRects(list => [...list, { x: 0, y: 0, width: 100, height: 40 }])}>{t('新增區域')}</Button>
    </Modal>
  );
}

export function Baselines() {
  const state = useLoad<any[]>('/baselines');
  const [editing, setEditing] = useState<any>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [threshold, setThreshold] = useState(0.1);
  const [result, setResult] = useState<any>(null);
  const { busy, run } = useAction();
  return (
    <Page title={t('Baseline 管理')} extra={<>
      <InputNumber addonBefore={t('容忍度')} aria-label={t('比對容忍度')} min={0} max={1} step={0.05} value={threshold} onChange={v => setThreshold(v ?? 0.1)} />
      <Button type="primary" disabled={picked.length !== 2} loading={busy} onClick={() => run(async () => {
        const [a, b] = [...picked].sort((x, y) => x - y);
        setResult(await api('/compare', 'POST', { before: `baseline:${a}`, after: `baseline:${b}`, threshold }));
      })}>{t('比較兩個版本')}</Button>
    </>}>
      <Loaded state={state}>{rows => (
        <DataTable<any> rows={rows} rowKey={r => r.baseline.id} empty={t('尚無 Baseline。請在測試結果頁建立。')}
          rowSelection={{ selectedRowKeys: picked, onChange: keys => setPicked(keys.slice(-2) as number[]), hideSelectAll: true, getCheckboxProps: r => ({ 'aria-label': t('選取 Baseline {0}', r.baseline.id) } as object) }}
          columns={[
            { title: t('專案'), value: r => r.projectName }, { title: t('路由'), value: r => r.baseline.route }, { title: t('瀏覽器'), value: r => r.baseline.browser },
            { title: t('解析度'), value: r => r.baseline.viewport }, { title: t('版本'), value: r => r.baseline.version },
            { title: t('使用中'), value: r => r.baseline.active, render: r => r.baseline.active ? <Tag color="green">{t('使用中')}</Tag> : <Tag>{t('歷史')}</Tag> },
            { title: t('建立時間'), value: r => r.baseline.createdAt, render: r => time(r.baseline.createdAt) },
            { title: t('截圖'), value: () => '', render: r => <Shot path={r.baseline.path} alt="Baseline" width={90} /> },
            { title: t('操作'), value: () => '', render: r => <Space>
              {!r.baseline.active && <ActionButton size="small" action={async () => { await api(`/baselines/${r.baseline.id}`, 'PUT', { active: true }); state.reload(); }} success={t('已啟用')}>{t('使用此版本')}</ActionButton>}
              <Button size="small" onClick={() => setEditing(r.baseline)}>{t('忽略區域')}</Button>
              <Popconfirm title={t('刪除此 Baseline？')} okText={t('刪除')} cancelText={t('取消')} onConfirm={async () => { await api(`/baselines/${r.baseline.id}`, 'DELETE'); state.reload(); }}>
                <Button size="small" danger>{t('刪除')}</Button>
              </Popconfirm>
            </Space> },
          ]} />
      )}</Loaded>
      {result && <Card title={t('比較結果：差異 {0}%（{1} 像素）', (result.diffRatio * 100).toFixed(3), result.diffPixels)} style={{ marginTop: 16 }}><Shot path={result.diffPath} alt={t('版本差異圖')} width={480} /></Card>}
      {editing && <RectEditor baseline={editing} onClose={saved => { setEditing(null); if (saved) state.reload(); }} />}
    </Page>
  );
}
