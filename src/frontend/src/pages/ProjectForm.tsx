import { Alert, Checkbox, Collapse, Form, Input, InputNumber, Modal, Radio, Space } from 'antd';
import { api } from '../api';
import { useAction } from '../ui';
import { lines, platformLabel } from '../util';
import { t } from '../i18n';

const listFields = ['extraOrigins', 'maskSelectors', 'scrollSelectors'] as const;
// Tolerance is left empty on new projects so the system setting applies.
const defaults = { platform: 'web', sourceType: 'Folder', maxPages: 50, maxDepth: 3 };

const appPaths: Record<string, { label: string; placeholder: string; required: boolean }> = {
  windows: { label: t('執行檔路徑 (.exe)'), placeholder: 'C:\\apps\\MyApp\\MyApp.exe', required: true },
  electron: { label: t('Electron 專案資料夾或打包後的執行檔'), placeholder: '/home/me/my-electron-app', required: true },
  android: { label: t('APK 路徑（裝置上已安裝可留空）'), placeholder: '/path/app-debug.apk', required: false },
  ios: { label: t('模擬器 .app 路徑（已安裝可留空）'), placeholder: '/path/MyApp.app', required: false },
};

function AppFields({ platform }: { platform: string }) {
  const path = appPaths[platform];
  const mobile = platform === 'android' || platform === 'ios';
  return <>
    <Form.Item key={platform} name="appPath" label={path.label} rules={path.required ? [{ required: true, message: t('請輸入路徑') }] : []}><Input placeholder={path.placeholder} /></Form.Item>
    {mobile && <>
      <Form.Item name="appId" label={platform === 'android' ? t('套件名稱（可加 /Activity）') : 'Bundle ID'} rules={[{ required: true, message: t('請輸入識別名稱') }]}><Input placeholder="com.example.app" /></Form.Item>
      <Form.Item name="deviceId" label={t('裝置序號（只有一台時可留空）')}><Input /></Form.Item>
    </>}
    {platform === 'ios' && <Form.Item name="appiumUrl" label={t('Appium 網址（預設 http://127.0.0.1:4723）')}><Input /></Form.Item>}
    <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('測試會啟動（行動裝置上會安裝）這個應用程式，請只測試您信任的程式，並使用測試帳號與測試資料。')} />
    <Form.Item name="startApproved" valuePropName="checked"><Checkbox>{t('我核准 VisualGuard 執行此應用程式')}</Checkbox></Form.Item>
  </>;
}

export function ProjectForm({ project, onClose, onSaved }: { project?: any; onClose(): void; onSaved(p: any): void }) {
  const [form] = Form.useForm();
  const source = Form.useWatch('sourceType', form) ?? project?.sourceType ?? 'Folder';
  const platform: string = Form.useWatch('platform', form) ?? project?.platform ?? 'web';
  const isApp = platform !== 'web';
  const { busy, run } = useAction();
  const initial = project ? { ...project, ...Object.fromEntries(listFields.map(f => [f, project[f].join('\n')])) } : defaults;

  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    const body = { ...values, ...Object.fromEntries(listFields.map(f => [f, lines(values[f])])) };
    await run(async () => onSaved(await api(project ? `/projects/${project.id}` : '/projects', project ? 'PUT' : 'POST', body)), t('專案已儲存'));
  };

  return (
    <Modal open title={project ? t('編輯專案') : t('新增專案')} width={680} onCancel={onClose} onOk={submit} okText={t('儲存')} cancelText={t('取消')} confirmLoading={busy} maskClosable={false}>
      <Form form={form} layout="vertical" initialValues={initial} preserve>
        <Form.Item name="name" label={t('專案名稱')} rules={[{ required: true, whitespace: true, max: 100, message: t('請輸入 1–100 字的名稱') }]}><Input /></Form.Item>
        <Form.Item name="description" label={t('說明')}><Input.TextArea rows={2} /></Form.Item>
        <Form.Item name="platform" label={t('測試對象')}>
          <Radio.Group options={Object.entries(platformLabel).map(([value, label]) => ({ value, label }))} />
        </Form.Item>
        {isApp && <AppFields platform={platform} />}
        {!isApp && <><Form.Item name="sourceType" label={t('來源類型')}>
          <Radio.Group options={[{ value: 'Folder', label: t('本機專案資料夾') }, { value: 'Url', label: t('網址') }]} />
        </Form.Item>
        {source === 'Folder' && <>
          <Form.Item name="rootPath" label={t('專案資料夾（絕對路徑，唯讀）')} rules={[{ required: true, message: t('請輸入資料夾路徑') }]}><Input placeholder="C:\projects\my-site" /></Form.Item>
          <Form.Item name="serveSubdir" label={t('靜態輸出子資料夾（例如 dist；留空使用根目錄）')}><Input /></Form.Item>
        </>}
        <Form.Item name="baseUrl" label={source === 'Url' ? t('目標 URL') : t('開發伺服器 URL（選填，填寫後改測此網址）')} rules={source === 'Url' ? [{ required: true, message: t('請輸入 URL') }] : []}>
          <Input placeholder="http://localhost:3000/" />
        </Form.Item></>}
        <Form.Item name="authorizationConfirmed" valuePropName="checked"><Checkbox>{t('我確認擁有或已獲授權測試此目標（測試網址時必填）')}</Checkbox></Form.Item>
        {!isApp && <><Form.Item name="allowLocalhost" valuePropName="checked" style={{ marginBottom: 0 }}><Checkbox>{t('允許連線 localhost')}</Checkbox></Form.Item>
        <Form.Item name="allowPrivateNetwork" valuePropName="checked"><Checkbox>{t('允許私有網段（10.x、172.16.x、192.168.x）')}</Checkbox></Form.Item></>}
        <Collapse items={[{ key: 'advanced', label: t('進階設定'), forceRender: true, children: <>
          {!isApp && source === 'Folder' && <>
            <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('啟動腳本會在專案資料夾執行 npm run，只有勾選核准後才會執行。請先檢查 package.json 中該腳本的內容。')} />
            <Form.Item name="startScript" label={t('package.json script 名稱')}><Input placeholder="dev" /></Form.Item>
            <Form.Item name="startUrl" label={t('啟動後的 localhost 網址')}><Input placeholder="http://localhost:5173/" /></Form.Item>
            <Form.Item name="startApproved" valuePropName="checked"><Checkbox>{t('我已檢查並核准執行此啟動腳本')}</Checkbox></Form.Item>
          </>}
          <Form.Item name="extraOrigins" label={t('額外允許的來源（每行一個，例如 API 主機）')}><Input.TextArea rows={2} /></Form.Item>
          <Form.Item name="maskSelectors" label={t('截圖遮罩選擇器（每行一個，用於動態內容）')}><Input.TextArea rows={2} /></Form.Item>
          <Form.Item name="scrollSelectors" label={t('允許水平捲動的區域選擇器（每行一個）')}><Input.TextArea rows={2} /></Form.Item>
          <Form.Item name="storageStatePath" label={t('登入狀態 storageState .json 路徑（選填）')}><Input /></Form.Item>
          <Form.Item name="explore" valuePropName="checked"><Checkbox>{t('安全探索：點擊分頁、摺疊區等非破壞性控制項')}</Checkbox></Form.Item>
          <Space wrap>
            <Form.Item name="maxPages" label={t('探索頁數上限')}><InputNumber min={1} max={200} /></Form.Item>
            <Form.Item name="maxDepth" label={t('探索深度')}><InputNumber min={0} max={6} /></Form.Item>
            <Form.Item name="pixelThreshold" label={t('像素色差容忍 0–1')}><InputNumber min={0} max={1} step={0.05} /></Form.Item>
            <Form.Item name="maxDiffRatio" label={t('可接受差異比例 0–1')}><InputNumber min={0} max={1} step={0.001} /></Form.Item>
          </Space>
        </> }]} />
      </Form>
    </Modal>
  );
}
