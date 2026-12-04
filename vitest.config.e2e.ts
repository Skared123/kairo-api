import { defineConfig } from 'vitest/config';
import { testDatabaseUrl } from './test/test-env.js';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Builds the app and migrates the test database once before the suite (decision 013).
    globalSetup: ['./test/global-setup.ts'],
    // The app reads these before .env, so every e2e test talks to the test database, and to the fake Claude API of
    // test/fake-anthropic.ts with a fake key: no test can reach Claude, even with a real key in .env (decision 050).
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl(),
      ANTHROPIC_API_KEY: 'sk-ant-fake-key-for-tests',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:4199',
      ANTHROPIC_MODEL: 'claude-opus-5-5',
      // The fake job boards of test/fake-job-boards.ts: no test reads a real board (decision 062).
      RADAR_GREENHOUSE_URL: 'http://127.0.0.1:4198/greenhouse',
      RADAR_LEVER_URL: 'http://127.0.0.1:4198/lever',
      RADAR_LEVER_EU_URL: 'http://127.0.0.1:4198/lever-eu',
      RADAR_ASHBY_URL: 'http://127.0.0.1:4198/ashby',
      // The daily check stays off: tests call RadarScheduler.checkDueUsers() themselves.
      RADAR_AUTO_CHECK: 'false',
    },
    // Test files share one database, so they run one after another.
    fileParallelism: false,
  },
});
