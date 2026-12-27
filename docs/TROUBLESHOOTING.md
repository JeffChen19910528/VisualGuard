# 故障排除

先執行 `.\scripts\diagnostics.ps1`，或介面的「系統診斷」。記錄檔在 `data\logs\`。

| 現象 | 處理 |
| --- | --- |
| 無法執行 .ps1 | `powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1` |
| 「未授權」 | 再執行一次 `start.ps1`，它會開啟含 token 的網址 |
| 連接埠被占用 | `start.ps1 -Port 5300` |
| 案例顯示「未評估：瀏覽器無法啟動」 | 重跑 `install.ps1`，或 `cd src\worker; npx playwright install` |
| 「目標是本機位址」 | 專案中勾選「允許 localhost」 |
| 頁面樣式跑掉、備註顯示封鎖請求 | 把該來源加入「額外允許的來源」 |
| SPA 子路由 404 | 靜態模式沒有 fallback；改用啟動腳本或開發伺服器 URL |
| 視覺比對一直有差異 | 為動態內容加遮罩或忽略區域，或調高容忍度 |
| 超過執行時間上限 | 系統設定提高上限，或減少路由/解析度 |
| 安裝時 npm/NuGet 失敗 | 安裝階段需要網路；公司 proxy 請設定 npm 與 NuGet |
| 資料庫損壞 | 停止服務，把 `data\backups` 的 `pre-migration-*.db` 或備份 zip 內的資料庫複製回 `data\visualguard.db` |
| 磁碟空間不足 | 截圖不會自動清除；刪除不需要的專案，或手動清除舊備份 |
