import { i18n } from '@lingui/core'

export const SOURCE_LOCALE = 'en'

const catalogs = import.meta.glob<typeof import('*.po')>('./locales/*.po')

// Display names stay in their own language: someone looking for Swedish scans
// the list for "Svenska", not "Swedish".
const displayName = (locale: string): string => {
  const name = new Intl.DisplayNames(locale, { type: 'language' }).of(locale)!
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1)
}

// Every catalog on disk, English first, then alphabetical.
export const SUPPORTED_LOCALES: Record<string, string> = {
  [SOURCE_LOCALE]: displayName(SOURCE_LOCALE),
  ...Object.fromEntries(
    Object.keys(catalogs)
      .map((file) => file.slice('./locales/'.length, -'.po'.length))
      .map((locale) => [locale, displayName(locale)])
      .sort(([, a], [, b]) => a.localeCompare(b, SOURCE_LOCALE)),
  ),
}

const STORAGE_KEY = 'maintainerr.locale'

export const isSupportedLocale = (value: string | null | undefined): boolean =>
  value != null && Object.hasOwn(SUPPORTED_LOCALES, value)

// Stored choice wins, then the browser's preference list, then English.
export const detectLocale = (): string => {
  const stored = window.localStorage.getItem(STORAGE_KEY)
  if (isSupportedLocale(stored)) {
    return stored as string
  }

  for (const tag of window.navigator.languages ?? []) {
    try {
      // The script finds zh-Hant for a browser that asks for zh-TW.
      const { language, script } = new Intl.Locale(tag).maximize()
      const match = [tag, `${language}-${script}`, language].find(
        isSupportedLocale,
      )
      if (match) {
        return match
      }
    } catch {
      // Not a language tag, which would keep the app from starting.
    }
  }

  return SOURCE_LOCALE
}

export const storeLocale = (locale: string): void => {
  window.localStorage.setItem(STORAGE_KEY, locale)
}

// Called once before the first render, then again on every switch. Activating
// a catalog re-renders the components that *consume* the i18n context, not the
// whole tree - React reuses the untouched children element. A component that
// displays translated text must therefore call `useLingui()`, or it keeps the
// language it mounted with.
export const loadCatalog = async (locale: string): Promise<void> => {
  const { messages } = await catalogs[`./locales/${locale}.po`]()
  i18n.loadAndActivate({ locale, messages })
  // index.html ships lang="en". Without this every other locale would render
  // Swedish or Polish text while still declaring English, so a screen reader
  // picks the wrong voice and the browser offers to translate the page.
  // Weblate's language filter keeps right-to-left languages out, so `dir` needs
  // no handling.
  document.documentElement.lang = locale
}
