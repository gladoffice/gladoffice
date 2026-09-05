import { describe, expect, it } from 'vitest'
import { getLocaleMap, getRegisteredLocales } from '.'
import { en } from './en'

const PLACEHOLDER = /\{([a-zA-Z][\w]*)\}/g

function placeholders(value: string): string[] {
  return [...value.matchAll(PLACEHOLDER)].map((match) => match[1]).sort()
}

// Keys whose translation is legitimately identical to English: the product name,
// language endonyms, format/unit tokens, keyboard keys, and French words that are
// spelled exactly like their English counterparts.
const SHARED_UNTRANSLATED = [
  'app.name',
  'locale.en',
  'locale.fr',
  'locale.zh-CN',
  'export.lottie',
  'export.video.mp4',
  'export.video.gif',
  'export.video.scaleOption',
  'export.size.bytes',
  'export.size.kilobytes',
  'export.size.megabytes',
  'timeline.secondsShort',
  'timeline.fpsShort',
  'timeline.keyframeTitle',
  'props.x',
  'props.y',
  'props.rotationShort',
  'props.scaleXShort',
  'props.skewXShort',
  'props.scaleYShort',
  'shortcuts.keys.open',
  'shortcuts.keys.escape',
  'shortcuts.keys.undo',
  'shortcuts.keys.redo',
  'shortcuts.keys.save',
  'shortcuts.keys.saveAs',
  'shortcuts.keys.copy',
  'shortcuts.keys.paste',
  'shortcuts.keys.duplicate',
  'shortcuts.keys.group',
  'shortcuts.keys.ungroup',
  'shortcuts.keys.convertToPath',
  'shortcuts.keys.delete',
  'shortcuts.keys.deleteAnchors',
  'shortcuts.keys.selectAllAnchors',
  'shortcuts.keys.select',
  'shortcuts.keys.node',
  'shortcuts.keys.rectangle',
  'shortcuts.keys.ellipse',
  'shortcuts.keys.line',
  'shortcuts.keys.polygon',
  'shortcuts.keys.pen',
  'shortcuts.keys.text',
  'shortcuts.keys.hand',
  'shortcuts.keys.toggleMode',
  'shortcuts.keys.playPause',
  'shortcuts.keys.previousFrame',
  'shortcuts.keys.nextFrame',
  'shortcuts.keys.start',
  'shortcuts.keys.end',
  'shortcuts.keys.finishPath',
]

const UNTRANSLATED_BY_LOCALE: Record<string, string[]> = {
  'zh-CN': SHARED_UNTRANSLATED,
  fr: [
    ...SHARED_UNTRANSLATED,
    'mode.design',
    'tool.rectangle',
    'tool.ellipse',
    'tool.tooltip',
    'props.heightShort',
    'props.rectangle',
    'props.ellipse',
    'props.type.rect',
    'props.type.ellipse',
    'props.type.image',
    'color.alpha',
    'color.hex',
    'export.video.backgroundTransparent',
    'color.pointAxis',
    'timeline.property.x',
    'timeline.property.y',
    'timeline.property.rotation',
    'timeline.pauseShortcut',
    'toast.notifications',
    'shortcuts.action',
  ],
}

const englishKeys = Object.keys(en).sort()
const translatedLocales = getRegisteredLocales().filter((locale) => locale !== 'en')

describe('locale parity', () => {
  it('registers English plus every translated locale', () => {
    expect(getRegisteredLocales()).toEqual(['en', 'fr', 'zh-CN'])
  })

  it('covers every registered locale with an allow-list', () => {
    expect(Object.keys(UNTRANSLATED_BY_LOCALE).sort()).toEqual([...translatedLocales].sort())
  })

  describe.each(translatedLocales)('%s', (locale) => {
    const map = getLocaleMap(locale) ?? {}
    const allowed = new Set(UNTRANSLATED_BY_LOCALE[locale] ?? [])

    it('has exactly the English key set', () => {
      expect(Object.keys(map).sort()).toEqual(englishKeys)
    })

    it('keeps the interpolation placeholders of every key', () => {
      const mismatched = englishKeys.filter((key) => (
        placeholders(map[key] ?? '').join(',') !== placeholders(en[key as keyof typeof en]).join(',')
      ))
      expect(mismatched).toEqual([])
    })

    it('has no empty value', () => {
      expect(englishKeys.filter((key) => (map[key] ?? '').trim() === '')).toEqual([])
    })

    it('only repeats the English wording for allow-listed keys', () => {
      const untranslated = englishKeys.filter((key) => (
        map[key] === en[key as keyof typeof en] && !allowed.has(key)
      ))
      expect(untranslated).toEqual([])
    })

    it('has no stale allow-list entry', () => {
      const stale = [...allowed].filter((key) => map[key] !== en[key as keyof typeof en])
      expect(stale).toEqual([])
    })
  })
})
