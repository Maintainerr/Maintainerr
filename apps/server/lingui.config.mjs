import { defineConfig } from '@lingui/cli';
import { createBabelExtractor } from '@lingui/cli/api/extractors/babel';
import uiConfig, { localesIn } from '../ui/lingui.config.mjs';

// The notification texts, apart from the interface's because only the server
// shows them. The format is the interface's.
export default defineConfig({
  ...uiConfig,
  locales: localesIn(
    new URL('src/modules/notifications/locales', import.meta.url),
  ),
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
