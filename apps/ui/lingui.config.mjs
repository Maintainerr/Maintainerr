import { defineConfig } from '@lingui/cli'
import { formatter } from '@lingui/format-po'
import { readdirSync } from 'node:fs'

// A language is a catalog on disk: Weblate adds the file and nothing else
// lists it.
export const localesIn = (folder) =>
  readdirSync(folder)
    .filter((file) => file.endsWith('.po'))
    .map((file) => file.slice(0, -'.po'.length))

// Catalogs are PO so Weblate can show translators the source file, line and
// any developer comment. Extraction is scoped to src: nothing outside it is
// ever offered for translation.
export default defineConfig({
  sourceLocale: 'en',
  locales: localesIn(new URL('src/locales', import.meta.url)),
  catalogs: [
    {
      path: '<rootDir>/src/locales/{locale}',
      include: ['src'],
      exclude: ['**/*.spec.ts', '**/*.spec.tsx', 'src/test-utils/**'],
    },
  ],
  compileNamespace: 'es',
  // File references without line numbers. With them, editing anything above a
  // translatable string rewrites that reference in every catalog, so
  // unrelated PRs churn the whole catalog set and collide with Weblate's own
  // commits. Translators still get the file path, which is the useful half.
  format: formatter({ lineNumbers: false }),
})
