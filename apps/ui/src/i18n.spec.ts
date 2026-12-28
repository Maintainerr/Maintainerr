import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectLocale, SUPPORTED_LOCALES } from './i18n'

describe('i18n', () => {
  afterEach(() => vi.restoreAllMocks())

  it('offers the catalogs in their own language, English first', () => {
    expect(Object.entries(SUPPORTED_LOCALES)[0]).toEqual(['en', 'English'])
    expect(SUPPORTED_LOCALES).toMatchObject({
      sv: 'Svenska',
      'zh-Hant': '繁體中文',
    })
  })

  it.each([
    [['zh-TW'], 'zh-Hant'],
    [['nb-NO'], 'nb'],
    [['*', 'sv'], 'sv'],
  ])('picks for a browser in %j the language %s', (tags, locale) => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(tags)

    expect(detectLocale()).toBe(locale)
  })

  // English, until Weblate adds a catalog for it.
  it('does not take Traditional for Simplified Chinese', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['zh-CN'])

    expect(detectLocale()).not.toBe('zh-Hant')
  })
})
