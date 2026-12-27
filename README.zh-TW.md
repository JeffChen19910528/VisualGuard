# VisualGuard — Offline UI Testing & Quality Assurance Platform

[English](README.md) ｜ **繁體中文**

本機執行的 UI 品質檢測工具（網頁、Windows 桌面程式、Electron、Android、iOS；可在 Windows、Linux、macOS 安裝）：掃描專案、探索路由、用 Chromium / Firefox / WebKit 在多種解析度測試、偵測版面與無障礙問題、做截圖視覺回歸、管理問題並匯出報告。不使用任何 AI、雲端服務或遙測。

## 需求

| 項目 | 版本 |
| --- | --- |
| 作業系統 | Windows 10 / 11、Linux（以 Ubuntu 24.04 測試）、macOS |
| .NET | 10 SDK（從原始碼建置）；只執行離線套件時需 ASP.NET Core 10 Runtime |
| Node.js | 22.12 以上（LTS） |
| 磁碟 | 約 2 GB（含三個瀏覽器），另加截圖空間 |

## 安裝、啟動、停止

```powershell
# 若系統不允許執行腳本，可改用：powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
.\scripts\install.ps1        # 唯一需要網路的步驟
.\scripts\start.ps1          # 啟動並開啟瀏覽器（預設 http://127.0.0.1:5290/）
.\scripts\stop.ps1
.\scripts\diagnostics.ps1
```

`start.ps1` 會用含一次性設定參數的網址開啟 Dashboard（`?token=...`），之後以 cookie 維持登入。若看到「未授權」，再執行一次 `start.ps1`。換連接埠：`.\scripts\start.ps1 -Port 5300`。

### Linux / macOS

```bash
bash scripts/install.sh          # 唯一需要網路的步驟
bash scripts/start.sh            # --port 5300、--no-browser
bash scripts/stop.sh
bash scripts/diagnostics.sh
```

Linux 若瀏覽器無法啟動，需安裝系統函式庫：`cd src/worker && sudo npx playwright install-deps`。

macOS 注意事項：

- `node -v` 需為 22.12 以上；使用 nvm 時，先執行 `nvm use 26`（或其他新版本）再執行腳本。
- 測試 iOS 前，先把開發工具指向 Xcode：`sudo xcode-select -s /Applications/Xcode.app`（否則找不到 `xcrun simctl`）。
- Playwright 1.66 的 Firefox 在 macOS 27.2 無法啟動（「Could not find profile folder」），請改用 Chromium 與 WebKit。

## 測試應用程式與 App
支援的平台、所需工具與畫面路徑寫法見 [docs/APPS.md](docs/APPS.md)。

## 語言
介面、檢查訊息、報告與腳本支援**繁體中文**與**英文**。

- 介面：左側選單上方切換「繁體中文 / English」；首次開啟依瀏覽器語言決定。切換後，以前的測試紀錄也會以所選語言顯示，已產生的報告檔不會改變。
- API：加上 `X-VisualGuard-Lang: en` 標頭（未指定時為繁體中文）。
- 腳本：依作業系統語言決定，或設定 `VISUALGUARD_LANG=en`／`zh-TW`。
- 專案名稱、備註、被測頁面的內容與 axe 說明保持原文。

## 第一個測試（使用內建 Fixture）

1. **專案管理 → 新增專案**：名稱任意，資料夾填 `<安裝路徑>\fixtures\demo-site`。
2. **專案掃描**：選專案 → 開始掃描。
3. **路由探索**：自動探索（或手動新增路由）。
4. **執行測試**：選瀏覽器與解析度 → 開始測試。
5. 在結果頁按「詳情」看截圖與各項檢查；到**問題管理**處理問題。
6. 回結果頁按「全部設為 Baseline」，修改頁面後再測一次，到**視覺回歸**檢視差異。
7. **報告**：產生 HTML / JSON / CSV / Markdown。

## 測試自己的專案

| 情境 | 設定方式 |
| --- | --- |
| 靜態 HTML | 填專案資料夾即可。VisualGuard 以唯讀靜態伺服器提供檔案。 |
| 已建置的 React / Vue / Angular | 先自行建置，「靜態輸出子資料夾」填 `dist` 或 `build`（掃描會自動建議）。沒有 SPA fallback：子路由請用啟動腳本或開發伺服器。 |
| 自己啟動的開發伺服器 | 填「開發伺服器 URL」，勾「允許 localhost」與授權確認。 |
| 由 VisualGuard 啟動 | 進階設定填 `package.json` 的 script 名稱與 localhost 網址，勾「允許 localhost」並**核准**。腳本以你的使用者權限執行，請先檢查內容。 |
| 遠端網站 | 來源類型選「網址」，確認你有權測試。私有網段需另外勾選。 |
| 需要登入 | 自行用 `npx playwright codegen --save-storage=state.json <網址>` 登入一次，把檔案路徑填入「登入狀態」。VisualGuard 不猜密碼、不繞過驗證。 |

注意：測試時瀏覽器**只能連到目標與你列出的額外來源**。頁面引用的 CDN 字型、外部 API 會被擋下（案例備註會列出），畫面可能與正式環境不同；需要時加入「額外允許的來源」。

## 開發與測試

```powershell
dotnet test tests\VisualGuard.Tests                                  # 單元、安全、整合（需先建置 worker）
dotnet test tests\VisualGuard.Tests --filter "Category=Security"
cd src\worker;   npm test; npm run lint                              # worker（含三個瀏覽器的安全測試）
cd src\frontend; npm test; npm run lint; npm run build
cd tests\e2e;    npm ci; npm test                                    # 操作真實介面；需先執行 install.ps1，使用 5299 埠
node tests\i18n\check.mjs                                           # 中文字串是否都有英文翻譯
dotnet format VisualGuard.slnx --verify-no-changes --exclude src/backend/VisualGuard.Api/Data/Migrations
```

## 文件

[架構](docs/ARCHITECTURE.md)、[應用程式與 App](docs/APPS.md)、[資安](docs/SECURITY.md)、[離線部署](docs/OFFLINE.md)、[故障排除](docs/TROUBLESHOOTING.md)、[實作狀態與限制](docs/IMPLEMENTATION_STATUS.md)。
