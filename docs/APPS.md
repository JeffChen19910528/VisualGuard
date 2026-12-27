# 測試應用程式與 App

除了網頁，VisualGuard 也能測試 Windows 桌面程式、Electron 程式、Android App 與 iOS App。新增專案時在「測試對象」選擇平台。

**測試應用程式就是執行它。** 建立專案時必須勾選授權與核准，請只測試你信任的程式，並使用測試資料。

| 平台 | VisualGuard 執行於 | 另外需要 | 專案欄位 |
| --- | --- | --- | --- |
| Windows 桌面程式 | Windows | 無（使用內建 UI Automation） | `.exe` 路徑 |
| Electron | Windows / Linux / macOS | 專案已自行安裝 `electron`，或打包後的執行檔 | 專案資料夾或執行檔 |
| Android | Windows / Linux / macOS | Android SDK platform-tools（`adb`，設定 `ANDROID_HOME`）與一台模擬器或裝置 | 套件名稱，可附 `.apk` |
| iOS | 僅 macOS | Xcode 模擬器、Appium 與 XCUITest driver（本機） | Bundle ID，可附模擬器用 `.app` |

## 畫面路徑
應用程式沒有網址，「路由」改用畫面路徑：`/` 是啟動畫面；`/設定/關於` 表示依序點擊名稱為「設定」與「關於」的控制項。名稱看起來會刪除、付款或登出的步驟會被拒絕。沒有自動探索，路徑需手動新增。

## 檢查內容
| 平台 | 規則 |
| --- | --- |
| Windows / Android / iOS | 超出畫面 `LAY-002`、重疊 `LAY-003`、缺少名稱 `A11Y-001`、欄位缺少標籤 `A11Y-002`、載入失敗 `RUN-001`、當機 `RUN-002`、跨尺寸控制項消失 `RSP-001`、視覺回歸 `VIS-001`；Android / iOS 另有觸控目標過小 `LAY-007` |
| Electron | 與網頁相同的 DOM 與 axe 規則；主視窗內容經過網路 proxy |

該平台無法判斷的規則一律記為「略過：不適用於此平台」，不會算通過。

## 注意事項
- **Android**：安裝 APK 時會自動授予執行期權限（`adb install -r -g`）。測試中會關閉系統動畫、結束時還原。建議使用模擬器。截圖中的狀態列與導覽列以色塊遮蔽。
- **Windows**：測試時視窗會出現在桌面上，請不要同時操作它；需要已登入的互動式桌面，不能在服務帳號或鎖定畫面下執行。
- **Electron**：在 Linux 以 root 執行或系統禁止使用者命名空間時，需設定環境變數 `VISUALGUARD_ELECTRON_NO_SANDBOX=1`（會停用 Electron 沙箱）。沒有桌面環境時用 `xvfb-run` 啟動 VisualGuard。
- **iOS**：先啟動模擬器與 `appium --address 127.0.0.1`。Appium 與 driver 需事先安裝，VisualGuard 不會自行下載：`npm i -g appium && appium driver install xcuitest`。若 `xcrun simctl` 找不到，先執行 `sudo xcode-select -s /Applications/Xcode.app`。第一次建立工作階段會建置 WebDriverAgent，需數分鐘。
  自行建置給 Appium 用的 `.app` 時，`Info.plist` 必須有 `CFBundleSupportedPlatforms`（模擬器為 `iPhoneSimulator`），否則 Appium 會拒絕安裝。

## 內建 Fixture 與自我檢查
`fixtures/` 下的 `windows-app`、`electron-app`、`android-app`、`ios-app` 都刻意放了缺陷。建置後可直接驗證環境：

```bash
dotnet build fixtures/windows-app            # Windows
(cd fixtures/electron-app && npm install)    # 需要網路
bash fixtures/android-app/build.sh           # 需要 ANDROID_HOME（含 build-tools、platforms）與 JDK
bash fixtures/ios-app/build.sh               # macOS + Xcode
(cd src/worker && npm ci && npm run build)
node tests/platform/smoke.mjs android        # windows | electron | android | ios
```
