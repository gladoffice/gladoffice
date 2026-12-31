// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import {
  createI18n,
  format,
  htmlDir,
  htmlLang,
  isApplePlatform,
  isLang,
  isRtlLang,
  joinList,
  LANGS,
  macShortcutsToWin,
  normalizeLang,
  platformShortcuts,
  type Params,
} from '../src/index'

describe('normalizeLang', () => {
  it('maps zh variants to zh', () => {
    expect(normalizeLang('zh')).toBe('zh')
    expect(normalizeLang('zh-CN')).toBe('zh')
    expect(normalizeLang('zh-Hans-CN')).toBe('zh')
  })

  it('maps traditional-script zh variants to zh-TW', () => {
    expect(normalizeLang('zh-TW')).toBe('zh-TW')
    expect(normalizeLang('ZH-TW')).toBe('zh-TW')
    expect(normalizeLang('zh-Hant')).toBe('zh-TW')
    expect(normalizeLang('zh-Hant-TW')).toBe('zh-TW')
    expect(normalizeLang('zh-HK')).toBe('zh-TW')
    expect(normalizeLang('zh-MO')).toBe('zh-TW')
  })

  it('maps ja/ko variants to ja/ko', () => {
    expect(normalizeLang('ja')).toBe('ja')
    expect(normalizeLang('ja-JP')).toBe('ja')
    expect(normalizeLang('ko')).toBe('ko')
    expect(normalizeLang('KO-KR')).toBe('ko')
  })

  it('maps the newly added languages', () => {
    expect(normalizeLang('fr')).toBe('fr')
    expect(normalizeLang('fr-CA')).toBe('fr')
    expect(normalizeLang('de-DE')).toBe('de')
    expect(normalizeLang('es-419')).toBe('es')
    expect(normalizeLang('th-TH')).toBe('th')
    expect(normalizeLang('id-ID')).toBe('id')
    expect(normalizeLang('in-ID')).toBe('id')
    expect(normalizeLang('ru-RU')).toBe('ru')
    expect(normalizeLang('ar-SA')).toBe('ar')
    expect(normalizeLang('pt-BR')).toBe('pt')
    expect(normalizeLang('pt-PT')).toBe('pt')
    expect(normalizeLang('it-IT')).toBe('it')
    expect(normalizeLang('pl-PL')).toBe('pl')
    expect(normalizeLang('cs-CZ')).toBe('cs')
    expect(normalizeLang('nl-NL')).toBe('nl')
    expect(normalizeLang('ms-MY')).toBe('ms')
    expect(normalizeLang('he-IL')).toBe('he')
    expect(normalizeLang('iw-IL')).toBe('he')
    expect(normalizeLang('hi-IN')).toBe('hi')
  })

  it('maps everything else (and missing) to en', () => {
    expect(normalizeLang('en-US')).toBe('en')
    expect(normalizeLang('en_US')).toBe('en')
    expect(normalizeLang('sv-SE')).toBe('en')
    expect(normalizeLang('')).toBe('en')
    expect(normalizeLang(undefined)).toBe('en')
    expect(normalizeLang(null)).toBe('en')
  })

  it('requires a BCP-47 boundary after the language code', () => {
    expect(normalizeLang('deleted')).toBe('en')
    expect(normalizeLang('french')).toBe('en')
    expect(normalizeLang('thread')).toBe('en')
    expect(normalizeLang('italian')).toBe('en')
    expect(normalizeLang('hebrew')).toBe('en')
    expect(normalizeLang('de')).toBe('de')
    expect(normalizeLang('de-DE')).toBe('de')
    expect(normalizeLang('de_DE')).toBe('de')
    expect(normalizeLang('es-419')).toBe('es')
  })
})

describe('isLang', () => {
  it('accepts only supported languages', () => {
    expect(isLang('zh')).toBe(true)
    expect(isLang('en')).toBe(true)
    expect(isLang('ja')).toBe(true)
    expect(isLang('ko')).toBe(true)
    expect(isLang('fr')).toBe(true)
    expect(isLang('de')).toBe(true)
    expect(isLang('es')).toBe(true)
    expect(isLang('th')).toBe(true)
    expect(isLang('id')).toBe(true)
    expect(isLang('ru')).toBe(true)
    expect(isLang('ar')).toBe(true)
    expect(isLang('pt')).toBe(true)
    expect(isLang('it')).toBe(true)
    expect(isLang('pl')).toBe(true)
    expect(isLang('cs')).toBe(true)
    expect(isLang('nl')).toBe(true)
    expect(isLang('ms')).toBe(true)
    expect(isLang('he')).toBe(true)
    expect(isLang('hi')).toBe(true)
    expect(isLang('zh-TW')).toBe(true)
    expect(isLang('zh-CN')).toBe(false)
    expect(isLang(42)).toBe(false)
  })
})

describe('htmlLang', () => {
  it('maps every supported language to a BCP-47 tag', () => {
    expect(htmlLang('zh')).toBe('zh-CN')
    expect(htmlLang('en')).toBe('en-US')
    expect(htmlLang('ja')).toBe('ja-JP')
    expect(htmlLang('ko')).toBe('ko-KR')
    expect(htmlLang('zh-TW')).toBe('zh-TW')
    for (const lang of LANGS) expect(htmlLang(lang)).toMatch(/^[a-z]{2}-[A-Z]{2}$/)
  })
})

describe('format', () => {
  it('picks plural forms by the language and formats their numbers', () => {
    const en =
      '{n, plural, one {# template} other {# templates}} ({s, plural, one {# style} other {# styles}})'
    expect(format(en, { n: 1, s: 1106 }, 'en')).toBe('1 template (1,106 styles)')
    expect(format(en, { n: 10102, s: 2 })).toBe('10,102 templates (2 styles)')
    const ru = '{n, plural, one {# шаблон} few {# шаблона} many {# шаблонов} other {# шаблона}}'
    expect(format(ru, { n: 10102 }, 'ru')).toBe('10\u00a0102 шаблона')
    expect(format(ru, { n: 1106 }, 'ru')).toBe('1\u00a0106 шаблонов')
    expect(format(ru, { n: 21 }, 'ru')).toBe('21 шаблон')
    expect(format('{n, plural, =0 {none} other {# left}}', { n: 0 }, 'fr')).toBe('none')
    expect(format('{n, plural, other {# left}}', { n: 1.5 }, 'fr')).toBe('1,5 left')
    expect(format('{n, plural, other {# left}} {x}', {})).toBe('{n, plural, other {# left}} {x}')
  })

  it('fills placeholders and keeps unknown ones', () => {
    expect(format('已选 {n} 项', { n: 3 })).toBe('已选 3 项')
    expect(format('{a} and {b}', { a: 'x' })).toBe('x and {b}')
    expect(format('no params')).toBe('no params')
  })

  it('leaves the placeholder in place for a nullish param value', () => {
    // hasOwn is true for a key explicitly set to undefined/null, and
    // String(undefined) is the literal text "undefined"
    expect(format('Deleted {n} files', { n: undefined } as unknown as Params)).toBe(
      'Deleted {n} files',
    )
    expect(format('Deleted {n} files', { n: null } as unknown as Params)).toBe('Deleted {n} files')
  })

  it('does not leak prototype properties into placeholders', () => {
    expect(format('{toString}', {})).toBe('{toString}')
    expect(format('{constructor} and {valueOf}', {})).toBe('{constructor} and {valueOf}')
    expect(format('{n}', { n: 1 })).toBe('1')
  })
})

describe('macShortcutsToWin', () => {
  it('shortcut key names follow the UI language', () => {
    expect(macShortcutsToWin('⇧⌘Z / Ctrl+Shift+Z', 'fr')).toBe('Ctrl+Maj+Z / Ctrl+Maj+Z')
    expect(macShortcutsToWin('⇧⌘Z / Ctrl+Shift+Z', 'de')).toBe('Strg+Umschalt+Z / Strg+Umschalt+Z')
    expect(macShortcutsToWin('⇧⌘Z', 'es')).toBe('Ctrl+Mayús+Z')
    expect(macShortcutsToWin('⇧⌘Z', 'it')).toBe('Ctrl+Maiusc+Z')
    expect(macShortcutsToWin('⌘⏎ / Esc', 'fr')).toBe('Ctrl+Entrée / Échap')
    expect(macShortcutsToWin('Ctrl+Enter', 'de')).toBe('Strg+Eingabetaste')
    expect(macShortcutsToWin('Ctrl+Shift+Z', 'en')).toBe('Ctrl+Shift+Z')
    expect(macShortcutsToWin('⇧Tab', 'fr')).toBe('Maj+Tab')
  })

  it('Mac shortcut glyphs stay unchanged in every language', () => {
    for (const lang of LANGS) {
      expect(platformShortcuts('⌥⇧⌘Z / ⌘⏎', lang, true)).toBe('⌥⇧⌘Z / ⌘⏎')
    }
  })

  it('shortcut localization leaves prose and interpolated values alone', () => {
    expect(macShortcutsToWin('Enter a name. Delete the file. Shift the view.', 'de')).toBe(
      'Enter a name. Delete the file. Shift the view.',
    )
    const template = 'Saved {name} (⇧⌘S)'
    expect(format(platformShortcuts(template, 'de', false), { name: 'Ctrl+Shift+Z ⇧.xlsx' })).toBe(
      'Saved Ctrl+Shift+Z ⇧.xlsx (Strg+Umschalt+S)',
    )
  })

  it('rewrites single-modifier chords', () => {
    expect(macShortcutsToWin('剪切 (⌘X)')).toBe('剪切 (Ctrl+X)')
    expect(macShortcutsToWin('Save (⌘S).')).toBe('Save (Ctrl+S).')
    expect(macShortcutsToWin('⌘1')).toBe('Ctrl+1')
  })

  it('rewrites multi-modifier chords in Ctrl, Alt, Shift order', () => {
    expect(macShortcutsToWin('⇧⌘G')).toBe('Ctrl+Shift+G')
    expect(macShortcutsToWin('⌘⇧V')).toBe('Ctrl+Shift+V')
    expect(macShortcutsToWin('⌥⌘I')).toBe('Ctrl+Alt+I')
    expect(macShortcutsToWin('⌥⇧⌘Z')).toBe('Ctrl+Alt+Shift+Z')
  })

  it('dedupes command and control into one Ctrl', () => {
    expect(macShortcutsToWin('⌃⌘F')).toBe('Ctrl+F')
  })

  it('handles function keys, arrows and named keys', () => {
    expect(macShortcutsToWin('⇧F5')).toBe('Shift+F5')
    expect(macShortcutsToWin('⌘⇧↑')).toBe('Ctrl+Shift+↑')
    expect(macShortcutsToWin('⌘⇧⌫')).toBe('Ctrl+Shift+Backspace')
    expect(macShortcutsToWin('⌫')).toBe('Backspace')
    expect(macShortcutsToWin('⌦')).toBe('Delete')
    expect(macShortcutsToWin('⏎')).toBe('Enter')
    expect(macShortcutsToWin('↩')).toBe('Enter')
    expect(macShortcutsToWin('␣')).toBe('Space')
  })

  it('keeps the Ctrl side of dual-platform listings', () => {
    expect(macShortcutsToWin('⌘/Ctrl+Enter 发送')).toBe('Ctrl+Enter 发送')
    expect(macShortcutsToWin('⌘/Strg+Eingabetaste')).toBe('Strg+Eingabetaste')
  })

  it('rewrites modifier+word combos and bare modifiers', () => {
    expect(macShortcutsToWin('⌘+Click to follow')).toBe('Ctrl+Click to follow')
    expect(macShortcutsToWin('按住 ⌘ 并单击')).toBe('按住 Ctrl 并单击')
  })

  it('keeps a chord embedded before non-Latin text intact', () => {
    expect(macShortcutsToWin('⌘S로 저장')).toBe('Ctrl+S로 저장')
  })

  it('leaves strings without Mac symbols untouched', () => {
    const plain = 'Ctrl+S saves the file'
    expect(macShortcutsToWin(plain)).toBe(plain)
    expect(macShortcutsToWin('文件')).toBe('文件')
  })
})

describe('platformShortcuts', () => {
  it('the shortcut formatter writes the Mac, Windows and Linux forms', () => {
    // Mac: the glyphs as written, in ⌃⌥⇧⌘ order with no "+", a hyphen before a mouse word
    expect(platformShortcuts('Save as (⇧⌘S)', 'en', true)).toBe('Save as (⇧⌘S)')
    expect(platformShortcuts('⌃⌥⇧⌘K', 'en', true)).toBe('⌃⌥⇧⌘K')
    expect(platformShortcuts('⌥-drag to copy', 'en', true)).toBe('⌥-drag to copy')
    // Windows and Linux (one form: no Apple keyboard): Ctrl, Alt, Shift order and "+"
    for (const system of ['Win32', 'Linux x86_64']) {
      expect(isApplePlatform(undefined, system)).toBe(false)
      expect(platformShortcuts('Save as (⇧⌘S)', 'en', false)).toBe('Save as (Ctrl+Shift+S)')
      expect(platformShortcuts('⌃⌥⇧⌘K', 'en', false)).toBe('Ctrl+Alt+Shift+K')
      expect(platformShortcuts('⌥-drag to copy', 'en', false)).toBe('Alt+drag to copy')
    }
    expect(isApplePlatform(undefined, 'MacIntel')).toBe(true)
    // the UI language's key names off the Mac, the glyphs unchanged on it
    expect(platformShortcuts('⇧-click, ⌘⏎', 'de', false)).toBe('Umschalt+click, Strg+Eingabetaste')
    expect(platformShortcuts('⇧-click, ⌘⏎', 'de', true)).toBe('⇧-click, ⌘⏎')
    // a minus key stays a key
    // the minus and plus keys stay keys
    expect(platformShortcuts('⌘= / ⌘- / ⌘+', 'en', false)).toBe('Ctrl+= / Ctrl+- / Ctrl++')
  })
})

describe('shortcut rewrite order', () => {
  it('rewrites the template before interpolation so values keep their glyphs', () => {
    const template = 'Saved {name} (⌘S)'
    const params = { name: 'Plan ⇧Final.xlsx' }
    expect(format(macShortcutsToWin(template), params)).toBe('Saved Plan ⇧Final.xlsx (Ctrl+S)')
    expect(macShortcutsToWin(format(template, params))).toBe('Saved Plan Shift+Final.xlsx (Ctrl+S)')
  })
})

describe('createI18n', () => {
  const dicts = {
    zh: { hello: '你好 {name}', plain: '文件' },
    en: { hello: 'Hello {name}', plain: 'Files' },
    ja: { hello: 'こんにちは {name}', plain: 'ファイル' },
    ko: { hello: '안녕하세요 {name}', plain: '파일' },
    fr: { hello: 'Bonjour {name}', plain: 'Fichiers' },
    de: { hello: 'Hallo {name}', plain: 'Dateien' },
    es: { hello: 'Hola {name}', plain: 'Archivos' },
    th: { hello: 'สวัสดี {name}', plain: 'ไฟล์' },
    id: { hello: 'Halo {name}', plain: 'Berkas' },
    ru: { hello: 'Привет, {name}', plain: 'Файлы' },
    ar: { hello: 'مرحباً {name}', plain: 'الملفات' },
    pt: { hello: 'Olá {name}', plain: 'Arquivos' },
    it: { hello: 'Ciao {name}', plain: 'File' },
    pl: { hello: 'Cześć {name}', plain: 'Pliki' },
    cs: { hello: 'Ahoj {name}', plain: 'Soubory' },
    nl: { hello: 'Hallo {name}', plain: 'Bestanden' },
    ms: { hello: 'Helo {name}', plain: 'Fail' },
    he: { hello: 'שלום {name}', plain: 'קבצים' },
    hi: { hello: 'नमस्ते {name}', plain: 'फ़ाइलें' },
    'zh-TW': { hello: '你好 {name}', plain: '檔案' },
    vi: { hello: 'Xin chao {name}', plain: 'Tep' },
  }
  const t = createI18n(dicts)

  it('dictionary plurals use the selected language', () => {
    const entry = { ...dicts.en, plain: '{n, plural, few {# A} other {# B}}' }
    const label = createI18n({ ...dicts, ru: entry, pl: entry })
    for (const lang of ['ru', 'pl'] as const) expect(label(lang, 'plain', { n: 2 })).toBe('2 A')
  })

  it('translates per language with interpolation', () => {
    expect(t('zh', 'hello', { name: '世界' })).toBe('你好 世界')
    expect(t('en', 'hello', { name: 'world' })).toBe('Hello world')
    expect(t('ja', 'hello', { name: '世界' })).toBe('こんにちは 世界')
    expect(t('ko', 'plain')).toBe('파일')
    expect(t('en', 'plain')).toBe('Files')
    expect(t('fr', 'hello', { name: 'monde' })).toBe('Bonjour monde')
    expect(t('ru', 'plain')).toBe('Файлы')
    expect(t('ar', 'plain')).toBe('الملفات')
    expect(t('pt', 'hello', { name: 'mundo' })).toBe('Olá mundo')
    expect(t('he', 'plain')).toBe('קבצים')
    expect(t('cs', 'plain')).toBe('Soubory')
    expect(t('zh-TW', 'plain')).toBe('檔案')
  })

  it('a partial dictionary falls back to the English string', () => {
    // a shard that predates a key: the type says complete, the runtime object is not
    const partial = createI18n({ ...dicts, fr: {} as (typeof dicts)['fr'] })
    expect(partial('fr', 'plain')).toBe('Files')
  })
})

describe('isRtlLang', () => {
  it('flags the right-to-left UI languages', () => {
    expect(isRtlLang('ar')).toBe(true)
    expect(isRtlLang('ar-SA')).toBe(true)
    expect(isRtlLang('he')).toBe(true)
  })

  it('leaves left-to-right languages and junk alone', () => {
    expect(isRtlLang('zh')).toBe(false)
    expect(isRtlLang('en')).toBe(false)
    expect(isRtlLang('zh-TW')).toBe(false)
    expect(isRtlLang('fa')).toBe(false) // not in LANGS today
    expect(isRtlLang(undefined)).toBe(false)
    expect(isRtlLang('')).toBe(false)
  })
})

describe('htmlDir', () => {
  it('agrees with isRtlLang on every shipped language', () => {
    // the two functions exist so bootstraps write `dir` in one place; if they
    // ever disagree, a language silently lays out the wrong way in one app
    for (const lang of LANGS) expect(htmlDir(lang)).toBe(isRtlLang(lang) ? 'rtl' : 'ltr')
  })

  it('maps the right-to-left languages and nothing else', () => {
    expect(htmlDir('ar')).toBe('rtl')
    expect(htmlDir('he')).toBe('rtl')
    for (const lang of ['en', 'zh', 'zh-TW', 'ja', 'th', 'he'.toUpperCase()]) {
      expect(htmlDir(lang)).toBe('ltr')
    }
    expect(htmlDir(undefined)).toBe('ltr')
    expect(htmlDir(null)).toBe('ltr')
    expect(htmlDir('')).toBe('ltr')
  })
})

describe('joinList', () => {
  it("joins with the language's own list separator, without its final and", () => {
    expect(joinList(['colors', 'fonts', 'corners'], 'en')).toBe('colors, fonts, corners')
    expect(joinList(['颜色', '字体'], 'zh')).toBe('颜色、字体')
    expect(joinList(['色', 'フォント'], 'ja')).toBe('色、フォント')
    expect(joinList(['الألوان', 'الخطوط'], 'ar')).toBe('الألوان والخطوط')
    expect(joinList(['one'], 'en')).toBe('one')
  })
})

describe('isApplePlatform', () => {
  it('counts every Apple keyboard platform', () => {
    for (const platform of ['MacIntel', 'macOS', 'iPhone', 'iPad', 'iPod touch', 'iOS'])
      expect(isApplePlatform(platform), platform).toBe(true)
  })

  it('leaves Windows, Linux, Android and ChromeOS on Ctrl', () => {
    for (const platform of [
      'Win32',
      'Windows',
      'Linux x86_64',
      'Linux',
      'Android',
      'Chrome OS',
      'CrOS',
      '',
    ])
      expect(isApplePlatform(platform), platform).toBe(false)
  })

  it('prefers the user-agent data platform and falls back to navigator.platform, then Node', () => {
    expect(isApplePlatform(undefined, 'MacIntel')).toBe(true)
    expect(isApplePlatform('Windows', 'MacIntel')).toBe(false)
    expect(isApplePlatform('', 'iPad')).toBe(true)
    expect(isApplePlatform(undefined, undefined, 'darwin')).toBe(true)
    expect(isApplePlatform(undefined, undefined, 'linux')).toBe(false)
    expect(isApplePlatform()).toBe(false)
  })
})
