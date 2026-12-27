import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.', testMatch: 'ui.spec.ts', workers: 1, timeout: 240000, expect: { timeout: 20000 },
  globalSetup: './global-setup.ts',
  use: { baseURL: 'http://127.0.0.1:5299', actionTimeout: 30000, locale: 'zh-TW', viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  reporter: 'list',
});
