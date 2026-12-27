import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compileIcu, extractVariables, parsePo } from 'pofile-ts';

const CATALOG_DIR = path.join(__dirname, 'locales');

// A quote beside a placeholder is ICU's escape: '{name}' prints {name} and
// drops the value. The catalog gate cannot see that, as the name is still there.
// A count per plural category, as the quote can be in only one of the forms.
it.each(readdirSync(CATALOG_DIR))(
  'fills in every placeholder of %s',
  (file) => {
    const { items } = parsePo(
      readFileSync(path.join(CATALOG_DIR, file), 'utf8'),
    );
    const texts = items.flatMap(({ msgid, msgstr }) => [msgid, msgstr[0]]);
    expect(texts.length).toBeGreaterThan(0);

    const broken = texts.filter((text) => {
      const names = extractVariables(text);
      const locale = path.basename(file, '.po');
      return [0, 1, 2, 3, 7, 11, 100].some((count) => {
        const values = Object.fromEntries(names.map((name) => [name, count]));
        return String(compileIcu(text, { locale })(values)).includes('{');
      });
    });

    expect(broken).toEqual([]);
  },
);
