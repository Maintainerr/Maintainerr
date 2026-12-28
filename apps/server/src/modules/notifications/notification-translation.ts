import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compileIcu, parsePo } from 'pofile-ts';

const CATALOG_DIR = path.join(__dirname, 'locales');
const catalogs = new Map<string, Map<string, string>>();
let catalogFiles: string[];

const readCatalog = (locale: string): Map<string, string> => {
  const { items } = parsePo(
    readFileSync(path.join(CATALOG_DIR, `${locale}.po`), 'utf8'),
  );
  return new Map(items.map(({ msgid, msgstr }) => [msgid, msgstr[0]]));
};

/**
 * A notification text, an ICU message marked with an i18n comment, in the
 * language of the `locale` setting. What is not translated stays English.
 */
export const translateNotification = (
  locale: string,
  message: string,
  values: Record<string, string | number> = {},
): string => {
  // Looked up in the folder, as the setting is free text.
  catalogFiles ??= readdirSync(CATALOG_DIR);
  const language = catalogFiles.includes(`${locale}.po`) ? locale : 'en';
  const catalog = catalogs.get(language) ?? readCatalog(language);
  catalogs.set(language, catalog);

  const translation = catalog.get(message);

  // A string, as no value here is a function that fills in a tag.
  return compileIcu(translation || message, {
    locale: translation ? language : 'en',
  })(values) as string;
};
