import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: 'http://127.0.0.1:4173/asystent-rozmowy-kwalifikacyjnej/', browserName: 'chromium' },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/asystent-rozmowy-kwalifikacyjnej/',
    timeout: 120000, reuseExistingServer: false,
  },
})
