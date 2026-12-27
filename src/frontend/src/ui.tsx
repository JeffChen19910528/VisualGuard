import { useMemo, useState, type ReactNode } from 'react';
import { Alert, App, Button, Card, Checkbox, Empty, Image, Input, Select, Space, Spin, Table, Tag, Typography, type TableProps } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useLoad } from './api';
import { compareValues, fileUrl, filterRows, label, severityColor, statusColor } from './util';
import { t } from './i18n';

export const Severity = ({ value }: { value: string }) => <Tag color={severityColor[value]}>{value}</Tag>;
export const Status = ({ value }: { value: string }) => <Tag color={statusColor[value]}>{label(value)}</Tag>;

export function Page({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <>
      <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 16 }} wrap>
        <Typography.Title level={3} style={{ margin: 0 }}>{title}</Typography.Title>
        <Space wrap>{extra}</Space>
      </Space>
      {children}
    </>
  );
}

export function Loaded<T>({ state, children }: { state: { data?: T; error: string; loading: boolean; reload(): void }; children: (data: T) => ReactNode }) {
  if (state.error) return <Alert type="error" showIcon message={t('載入失敗')} description={state.error} action={<Button onClick={state.reload}>{t('重試')}</Button>} />;
  if (state.loading || state.data === undefined) return <div style={{ textAlign: 'center', padding: 48 }}><Spin size="large" /></div>;
  return <>{children(state.data)}</>;
}

/** Runs an action with a loading flag and visible success or failure feedback. */
export function useAction() {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try { await action(); if (success) message.success(success); return true; }
    catch (e) { message.error((e as Error).message, 6); return false; }
    finally { setBusy(false); }
  };
  return { busy, run };
}

export function ActionButton({ action, success, children, ...props }: { action: () => Promise<unknown>; success?: string; children: ReactNode } & Omit<React.ComponentProps<typeof Button>, 'onClick'>) {
  const { busy, run } = useAction();
  return <Button {...props} loading={busy} onClick={() => run(action, success)}>{children}</Button>;
}

type Column<T> = { title: string; value: (row: T) => unknown; render?: (row: T) => ReactNode; width?: number };

/** Table with search, column sorting and pagination. */
export function DataTable<T extends object>({ rows, columns, rowKey, empty = t('尚無資料'), toolbar, ...rest }:
  { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => React.Key; empty?: string; toolbar?: ReactNode } & Omit<TableProps<T>, 'columns' | 'dataSource' | 'rowKey'>) {
  const [query, setQuery] = useState('');
  const visible = useMemo(() => filterRows(rows, query), [rows, query]);
  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space wrap>
        <Input.Search allowClear placeholder={t('搜尋')} aria-label={t('搜尋表格')} value={query} onChange={e => setQuery(e.target.value)} style={{ width: 260 }} />
        {toolbar}
      </Space>
      <Table<T>
        size="small" scroll={{ x: 'max-content' }} rowKey={rowKey} dataSource={visible}
        locale={{ emptyText: <Empty description={empty} /> }}
        pagination={{ defaultPageSize: 15, showSizeChanger: true, showTotal: n => t('共 {0} 筆', n) }}
        columns={columns.map((column, i) => ({
          key: i, title: column.title, width: column.width,
          sorter: (a: T, b: T) => compareValues(column.value(a), column.value(b)),
          render: (_: unknown, row: T) => (column.render ? column.render(row) : String(column.value(row) ?? '')),
        }))}
        {...rest}
      />
    </Space>
  );
}

export function Shot({ path, alt, width = 320 }: { path?: string | null; alt: string; width?: number }) {
  if (!path) return <Typography.Text type="secondary">{t('無截圖')}</Typography.Text>;
  return <Image src={fileUrl(path)} alt={alt} width={width} style={{ border: '1px solid #ddd', maxHeight: 420, objectFit: 'contain', objectPosition: 'top' }} />;
}

/** Project selector bound to the URL, shared by the per-project tools. */
export function ProjectPicker({ base, projectId }: { base: string; projectId?: string }) {
  const navigate = useNavigate();
  const projects = useLoad<any[]>('/projects');
  return (
    <Select
      style={{ width: 280 }} placeholder={t('選擇專案')} aria-label={t('選擇專案')} loading={projects.loading} showSearch optionFilterProp="label"
      value={projectId ? Number(projectId) : undefined}
      onChange={id => navigate(`${base}/${id}`)}
      options={(projects.data ?? []).map(p => ({ value: p.project.id, label: p.project.name }))}
    />
  );
}

export const NeedProject = () => <Card><Empty description={t('請先在右上角選擇專案')} /></Card>;

/** Ant Design puts aria-required on wrapper elements where ARIA forbids it; validation messages still apply. */
const withoutAriaRequired = <P extends object>(Component: (props: P) => ReactNode) =>
  (props: P & { 'aria-required'?: unknown }) => {
    const rest = { ...props };
    delete rest['aria-required'];
    return <Component {...(rest as P)} />;
  };
export const Choices = withoutAriaRequired((props: React.ComponentProps<typeof Checkbox.Group>) => <Checkbox.Group {...props} />);
export const Picker = withoutAriaRequired((props: React.ComponentProps<typeof Select>) => <Select {...props} />);
