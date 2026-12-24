import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: 'tests/app', workers: 1, timeout: 45_000, reporter: 'list' })
