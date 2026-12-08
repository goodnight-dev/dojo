import { defineConfig } from 'tsdown';

export default defineConfig({
  clean: true,
  entry: ['src/cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
});
