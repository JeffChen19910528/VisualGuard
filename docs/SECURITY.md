# 資安

## 威脅模型
本機單一使用者工具。主要風險：惡意網頁攻擊本機 API、被測頁面存取內網、惡意專案內容、敏感資料進入紀錄與報告。

## 防護

| 風險 | 作法 | 測試 |
| --- | --- | --- |
| 區網存取 API | 只監聽 loopback | — |
| DNS rebinding 攻擊 API | 檢查 Host 標頭 | `ApiSecurityTests` |
| CSRF / 未授權 | 每次安裝產生的 token、SameSite=Strict cookie、自訂標頭、Origin 檢查 | `ApiSecurityTests` |
| SSRF（含重新導向、rebinding） | 儲存時檢查 URL；執行時 proxy 逐連線解析、檢查每個位址並連到已檢查的 IP；僅允許目標來源 | `SecurityUnitTests`、`worker.test.ts` |
| 雲端 metadata | 任何設定下都封鎖 | 同上 |
| 路徑穿越 | 正規化並限制在受管理資料夾；靜態伺服器拒絕隱藏檔、`..`、ADS、跳出根目錄的連結 | 同上 |
| 指令注入 | 不經 shell；只能執行 `npm run <名稱>`，名稱限英數與 `:_-`，需明確核准 | 同上 |
| 破壞性操作 | 不送出表單；爬蟲略過登出/刪除/付款類連結；探索只點摺疊與分頁控制項 | `worker.test.ts`、整合測試 |
| 報告注入 | HTML 全部編碼並附 CSP；下載回應加 `sandbox`；CSV 防公式注入 | `Csv_cells_cannot_start_formulas` |
| 敏感資料 | URL 密鑰參數在報告中遮蔽；console 訊息遮蔽 token/password；表單值不寫入 axe 片段；封鎖紀錄不含查詢字串 | 整合測試 |
| 失控執行 | 單頁逾時、整次上限、案例上限 600、探索頁數/深度上限、可取消並終止程序樹 | 整合測試 |

## 應用程式目標
| 風險 | 作法 | 測試 |
| --- | --- | --- |
| 未經同意執行程式 | 需授權確認與核准；只接受本機絕對路徑，拒絕 UNC 與 VisualGuard 資料夾 | `AppTargetTests` |
| 參數注入到 `adb` | 套件名稱與裝置序號限定字元；不經本機 shell | `AppTargetTests` |
| 破壞性點擊 | 只點畫面路徑指定的控制項，拒絕看起來會刪除／付款／登出的名稱 | `native.test.ts` |
| 遠端 Appium | 只接受 loopback 位址 | `AppTargetTests` |

**應用程式的網路不受限制。** Windows、Android、iOS 目標以及 Electron 主行程可以連到任何地方；proxy 只涵蓋網頁與 Electron 視窗內容。敏感環境請在隔離的虛擬機或斷網狀態測試。

## 仍需注意
- **截圖是原始畫面**，可能含個人資料。請用遮罩選擇器，並把 `data/` 與匯出的報告當敏感資料保管。
- 資料庫與 `data/api-token` 未加密，依賴作業系統的使用者權限。同一台電腦上能讀取你檔案的程式就能讀取它們。
- storageState 檔案含登入 cookie，請自行保管；VisualGuard 只讀取、不複製。
- 啟動腳本等同執行該專案的程式碼，只核准你信任的專案。該程序本身的網路行為不受 VisualGuard 限制。
- 「破壞性」判斷靠關鍵字，無法保證涵蓋所有網站；請用測試環境，不要用正式資料。
