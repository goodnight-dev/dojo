import type { UserConfig } from 'tsdown';

import { defineConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  clean: true,
  entry: ['src/cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
});

export default config;
