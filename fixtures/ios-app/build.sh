#!/usr/bin/env bash
# Builds VisualGuardDemo.app for the iOS simulator (macOS with Xcode only).
set -euo pipefail
cd "$(dirname "$0")"
app=VisualGuardDemo.app
rm -rf "$app" && mkdir -p "$app"
# main.swift holds the top-level UIApplicationMain call, so it is compiled without -parse-as-library.
xcrun -sdk iphonesimulator swiftc -target "$(uname -m)-apple-ios16.0-simulator" -module-name VisualGuardDemo main.swift -o "$app/VisualGuardDemo"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>org.visualguard.demo</string>
  <key>CFBundleExecutable</key><string>VisualGuardDemo</string>
  <key>CFBundleName</key><string>VisualGuardDemo</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSRequiresIPhoneOS</key><true/>
  <key>CFBundleSupportedPlatforms</key><array><string>iPhoneSimulator</string></array>
  <key>DTPlatformName</key><string>iphonesimulator</string>
  <key>MinimumOSVersion</key><string>16.0</string>
  <key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array>
  <key>UILaunchScreen</key><dict/>
</dict></plist>
PLIST
echo "built $(pwd)/$app"
