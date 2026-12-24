import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: 'tests/app', workers: 3, fullyParallel: true, timeout: 45_000, reporter: 'list' })
