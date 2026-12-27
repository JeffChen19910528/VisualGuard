# 離線運作與部署

安裝完成後，VisualGuard 本身不連線任何外部服務：沒有遙測、更新檢查、CDN 或遠端字型。瀏覽器流量全部經過 worker 的 proxy，只放行你指定的測試目標。

## 製作離線套件
在可上網的電腦：

```powershell
.\scripts\install.ps1
.\scripts\prepare-offline.ps1 -Destination D:\vg-offline
```

同時下載 **Node.js 22 LTS** 與 **ASP.NET Core 10 Runtime** 的 Windows 安裝檔。

## 在離線電腦
1. 安裝兩個執行環境。
2. 複製套件資料夾。
3. `.\scripts\install.ps1`（偵測到離線套件時只檢查環境，不下載）。
4. `.\scripts\start.ps1`。

套件內的 `browsers\` 會自動作為 Playwright 瀏覽器位置。

## Linux / macOS
改用 `bash scripts/install.sh`、`bash scripts/prepare-offline.sh <空資料夾>`。套件只能用在相同作業系統與 CPU 架構的電腦。

## 應用程式測試的離線需求
Android SDK、模擬器映像、Appium 與 Xcode 不在離線套件內，需自行預先安裝。目標應用程式本身是否連網不受 VisualGuard 控制。

## 驗證方式
`tests/e2e` 在完整操作期間取樣整棵程序樹的 TCP 連線，要求沒有任何非 loopback 位址；worker 測試確認三個瀏覽器無法連到目標以外的主機。取樣式監看可能漏掉極短的連線；若需要正式證明，請在實體斷網的電腦執行 `npm test`。

## 解除安裝
執行 `stop.ps1` 後刪除安裝資料夾（資料在 `data\`，想保留請先備份）。Playwright 瀏覽器位於 `%LOCALAPPDATA%\ms-playwright`，可能與其他工具共用。
