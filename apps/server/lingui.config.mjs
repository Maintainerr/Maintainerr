import { defineConfig } from '@lingui/cli';
import { createBabelExtractor } from '@lingui/cli/api/extractors/babel';
import uiConfig from '../ui/lingui.config.mjs';

// The notification texts, apart from the interface's because only the server
// shows them. Languages and format are the interface's.
export default defineConfig({
  ...uiConfig,
  catalogs: [
    {
      path: '<rootDir>/src/modules/notifications/locales/{locale}',
      include: ['src/modules/notifications'],
      exclude: ['**/*.spec.ts'],
    },
  ],
  extractors: [
    createBabelExtractor({ parserOptions: { tsExperimentalDecorators: true } }),
  ],
});
