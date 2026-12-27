# VisualGuard — Offline UI Testing & Quality Assurance Platform

**English** ｜ [繁體中文](README.zh-TW.md)

A UI quality testing tool that runs entirely on your machine. It tests web pages, Windows desktop programs, Electron apps, Android apps and iOS apps, and installs on Windows, Linux and macOS. For web projects it scans the source, discovers routes, runs Chromium / Firefox / WebKit across many viewports, detects layout and accessibility defects, compares screenshots for visual regressions, tracks issues and exports reports. No AI, no cloud service, no telemetry.

## Requirements

| Item | Version |
| --- | --- |
| Operating system | Windows 10 / 11, Linux (tested on Ubuntu 24.04), macOS |
| .NET | 10 SDK to build from source; an offline package only needs the ASP.NET Core 10 runtime |
| Node.js | 22.12 or newer (LTS) |
| Disk | about 2 GB including three browsers, plus screenshots |

## Install, start, stop

Windows:

```powershell
# If scripts are blocked: powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
.\scripts\install.ps1        # the only step that needs the network
.\scripts\start.ps1          # starts and opens the browser (default http://127.0.0.1:5290/)
.\scripts\stop.ps1
.\scripts\diagnostics.ps1
```

Linux / macOS:

```bash
bash scripts/install.sh       # the only step that needs the network
bash scripts/start.sh         # --port 5300, --no-browser
bash scripts/stop.sh
bash scripts/diagnostics.sh
```

On Linux, if a browser will not start, install the system libraries: `cd src/worker && sudo npx playwright install-deps`.

On macOS:

- `node -v` must report 22.12 or newer. With nvm, run `nvm use 26` (or another new version) before the scripts.
- For iOS, point the developer tools at Xcode once: `sudo xcode-select -s /Applications/Xcode.app` (otherwise `xcrun simctl` is not found).
- Firefox from Playwright 1.66 does not start on macOS 27.2 ("Could not find profile folder"); use Chromium and WebKit there.

The start script opens the dashboard with a `?token=...` address; a cookie keeps you signed in afterwards. If you see "Unauthorised", run the start script again.

## Languages

The interface, check messages, reports and scripts are available in **English** and **Traditional Chinese**.

- Dashboard: switch with "繁體中文 / English" above the menu; the first visit follows the browser language. Earlier test records are shown in the chosen language too; report files already generated do not change.
- API: send `X-VisualGuard-Lang: en` (Traditional Chinese when absent).
- Scripts: follow the system language, or set `VISUALGUARD_LANG=en` / `zh-TW`.
- Project names, notes, content of the tested page and axe descriptions stay as they are.

## First test (built-in fixture)

1. **Projects → New project**: any name; folder `<install path>/fixtures/demo-site`.
2. **Project scan**: select the project → Start scan.
3. **Route explorer**: discover automatically, or add routes by hand.
4. **Run tests**: choose browsers and viewports → Start test.
5. Choose **Details** on the result page for screenshots and checks; handle findings under **Issues**.
6. Choose **Set all as baseline**, change the page, test again and open **Visual regression**.
7. **Reports**: create HTML / JSON / CSV / Markdown.

## Testing your own project

| Situation | Setup |
| --- | --- |
| Static HTML | Give the project folder. VisualGuard serves it with a read-only static server. |
| Built React / Vue / Angular | Build it yourself and set the static output subfolder to `dist` or `build`. There is no SPA fallback: for sub-routes use a start script or dev server. |
| Dev server you started | Enter its URL, tick "Allow connections to localhost" and confirm authorisation. |
| Started by VisualGuard | In advanced settings give the `package.json` script name and localhost URL, allow localhost and **approve** it. The script runs with your user rights, so read it first. |
| Remote site | Choose source type URL and confirm you may test it. Private networks need a separate tick. |
| Sign-in required | Sign in once with `npx playwright codegen --save-storage=state.json <url>` and enter the file path. VisualGuard does not guess passwords or bypass authentication. |

While testing, browsers can **only reach the target and the extra origins you list**. CDN fonts and external APIs are blocked (noted on each case), so a page may look different from production.

## Testing applications and apps

| Platform | VisualGuard runs on | Also needed |
| --- | --- | --- |
| Windows desktop program | Windows | nothing (built-in UI Automation) |
| Electron | Windows / Linux / macOS | `electron` already installed in the project, or a packaged executable |
| Android app | Windows / Linux / macOS | `adb` (set `ANDROID_HOME`) and an emulator or device |
| iOS app | macOS only | Xcode simulator and a local Appium with the XCUITest driver (verified: Appium 4.1, XCUITest 13.15, iOS 26.5 simulator) |

Testing an application **runs it**, so it needs your approval, and its own network traffic is not restricted. Routes are screen paths: `/Settings/About` clicks the controls named "Settings" then "About". Fewer rules apply than for web pages; the rest are reported as Skipped, never as passed. Details (in Chinese): [docs/APPS.md](docs/APPS.md). Current verification status and limits: [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md).

## Development and tests

```powershell
dotnet test tests\VisualGuard.Tests                                  # unit, security, integration (build the worker first)
cd src\worker;   npm test; npm run lint
cd src\frontend; npm test; npm run lint; npm run build
cd tests\e2e;    npm ci; npm test                                    # drives the real UI; run the install script first, uses port 5299
node tests\i18n\check.mjs                                           # every Chinese string has an English translation
node tests\platform\smoke.mjs windows                               # also electron | android | ios; build fixtures first
dotnet format VisualGuard.slnx --verify-no-changes --exclude src/backend/VisualGuard.Api/Data/Migrations
```

Source strings are written in Traditional Chinese. Add the English to `src/frontend/src/i18n/en.json` (interface) or `src/backend/VisualGuard.Api/Localization/en.json` (service, worker, rules).

## Documentation (Traditional Chinese)

[Architecture](docs/ARCHITECTURE.md), [apps](docs/APPS.md), [security](docs/SECURITY.md), [offline deployment](docs/OFFLINE.md), [troubleshooting](docs/TROUBLESHOOTING.md), [status and limits](docs/IMPLEMENTATION_STATUS.md).
