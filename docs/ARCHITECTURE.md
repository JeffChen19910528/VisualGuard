# 架構

```
瀏覽器 (React + Ant Design)
   │ REST /api（loopback、token、CSRF 檢查）
ASP.NET Core 10 ── SQLite (EF Core) ── data/ 檔案（screenshots, baselines, reports, backups）
   │ 子程序：job JSON 檔 → stdout JSON lines（不開任何 worker 連接埠）
Node.js worker ── Playwright (Chromium/Firefox/WebKit) + axe-core + pixelmatch
   └─ 內建 forward proxy：瀏覽器所有連線都經過它，套用網路政策
```

| 位置 | 內容 |
| --- | --- |
| `src/backend/VisualGuard.Api` | `Endpoints/` 只處理 HTTP；`Services/` 放商業邏輯（`Projects/`、`Runs/`、`Issues/`、`Reports/`）；`Domain/` 是共用值集合。相依關係集中在 `Services/ServiceRegistration.cs`。`Rules/rules.json` 是規則目錄（啟動時同步到資料庫，保留使用者的啟用與嚴重程度設定）。 |
| `src/worker/src` | `runner.ts` 排程；`testcase.ts` 執行單一案例；`checks/` 每類檢查一個模組；`domchecks.ts` 在頁面內執行的規則；`pool.ts`、`matrix.ts`（應用程式平台共用的路由 × 解析度流程）、`viewportcompare.ts`、`evidence.ts`；`crawl.ts` 路由探索；`proxy.ts`/`netpolicy.ts` 網路防護；`diff.ts` 影像比對。 |
| `src/frontend/src` | 介面；建置輸出到後端的 `wwwroot`。 |

## 應用程式平台
`Job.platform` 決定 worker 走哪條路：`web`（瀏覽器）、`electron`（Playwright `_electron`，沿用全部網頁規則與 proxy），或 `windows` / `android` / `ios`（`src/worker/src/native/`）。原生平台各實作一個 `AppDriver`（開啟、擷取控制項樹與截圖、點擊、查當機），並在 `native/drivers.ts` 註冊；規則在共用的 `tree.ts`。後端沿用同一套 Run → Case → Result → Issue 模型，「瀏覽器」欄位存平台名稱、「路由」存畫面路徑。

## 語系
原文與資料庫內容是繁體中文。前端用 `t()` 搭配 `i18n/en.json`；後端在輸出端翻譯：API 字串經 `LocalizedStringConverter`、報告經 `Translator.Report`，範本來自 `Localization/en.json`。使用者輸入與被測目標的欄位標記 `VerbatimStringConverter`。

## 重要設計

- **單一佇列**：一次只執行一個測試。服務重啟時未完成的測試標為 `Interrupted`。
- **測試內平行**：以「路由 × 瀏覽器」為單位平行執行（最多 4 個，依 CPU 核心數），同一單位內的解析度依序執行。每個平行槽有自己的瀏覽器與 proxy，結果按原順序寫入。對 URL 目標的同時請求會因此增加，記憶體用量也較高。
- **瀏覽器介面**：後端透過 `IBrowserWorker` 使用 worker；報告格式透過 `IReportRenderer` 擴充。
- **結果模型**：`TestRun` → `TestCase`（路由 × 瀏覽器 × 解析度）→ `TestResult`（每條規則一筆：Passed / Failed / NotAssessed / Blocked / Skipped）。只有 Passed 算通過。
- **問題合併**：指紋 = 規則 + 路由 + 瀏覽器 + 解析度 + selector（執行期錯誤再加訊息）。每次出現寫入 `IssueOccurrence`。已修正的問題再次出現會變為 `Reopened`。
- **重新驗證**：只有該規則確實重新執行且未再發現，才標為 `Fixed`。
- **穩定化**：固定時間與亂數、關閉動畫、等待字型與網路靜止、可設定遮罩與忽略矩形。
- **檔案**：資料庫只存 `screenshots/…` 形式的相對鍵值；變更儲存位置時複製既有檔案。
- **Migration**：啟動時自動套用；升級前先把資料庫複製到 `data/backups`。新增 Migration：`dotnet ef migrations add <名稱> --project src/backend/VisualGuard.Api -o Data/Migrations`。

## 新增一條規則

1. 在 `rules.json` 加入定義。
2. 在 `domchecks.ts`（頁面內，必須自包含）或 `checks/` 產生 finding。
3. 把 ID 加入 `checks/rules.ts` 的 `RUN_RULES`。
4. 在 `fixtures/demo-site` 加入觸發案例與測試。
