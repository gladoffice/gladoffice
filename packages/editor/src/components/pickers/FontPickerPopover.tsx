import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Check, Search } from 'lucide-react'
import { Popover, usePopover } from '../ui'
import {
  FONT_CATEGORIES,
  FEATURED_FONTS,
  SCRIPT_FILTERS,
  fontInfo,
  isCjkScript,
  searchFonts,
  supportsCjk,
  type FontInfo,
} from '../../fonts/catalog'
import { CJK_STYLE_LABELS, type CjkStyle } from '../../fonts/cjkStyles'
import { ensureFont, ensurePreviewFont } from '../../fonts/loader'
import { fontAvailability } from '../../fonts/catalog'
import { useLocale, useT } from '../../i18n'

const ROW_HEIGHT = 38
const LIST_HEIGHT = 332

/** Representative glyphs so CJK families preview in their own shapes. */
const CJK_PREVIEW_TEXT = '永字八法体験한글'

/** Short per-script sample rendered next to the family name (avoids tofu). */
function cjkSample(info: FontInfo): string | undefined {
  if (info.s.some((s) => s.includes('chinese'))) return '永字八法'
  if (info.s.includes('japanese')) return '永字体験'
  if (info.s.includes('korean')) return '한글'
  return undefined
}

/**
 * Searchable, virtualized picker over the full Google Fonts catalog
 * (~1900 families). Each visible row lazily loads a tiny subset font so the
 * family name previews in its own face without downloading everything.
 */
export function FontPickerPopover({
  value,
  onChange,
}: {
  value: string
  onChange: (family: string) => void
}) {
  const t = useT()
  return (
    <Popover
      width={300}
      trigger={(open) => (
        <button
          type="button"
          title={t('Font family')}
          className={`flex h-8 w-44 items-center justify-between gap-1 rounded-lg border border-ink-200 bg-white px-2.5 text-sm text-ink-800 hover:border-ink-300 ${
            open ? 'ring-2 ring-brand-300' : ''
          }`}
        >
          <span className="truncate" style={{ fontFamily: `'${value}', sans-serif` }}>
            {value}
          </span>
          <ChevronDown size={14} className="shrink-0 text-ink-400" />
        </button>
      )}
    >
      <FontList value={value} onChange={onChange} />
    </Popover>
  )
}

function FontList({ value, onChange }: { value: string; onChange: (f: string) => void }) {
  const { close } = usePopover()
  const t = useT()
  const [locale] = useLocale()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [script, setScript] = useState('all')
  const [cjkStyle, setCjkStyle] = useState<CjkStyle | 'all'>('all')
  const [scrollTop, setScrollTop] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const cjkMode = isCjkScript(script)

  const resetScroll = () => {
    setScrollTop(0)
    scrollRef.current?.scrollTo({ top: 0 })
  }

  const items = useMemo(() => {
    const results = searchFonts(query, cjkMode ? 'all' : category, {
      limit: 2000,
      script: script === 'all' ? undefined : script,
      cjkStyle: cjkMode && cjkStyle !== 'all' ? cjkStyle : undefined,
    })
    if (query.trim() || category !== 'all' || script !== 'all') return results
    // no filter: surface a curated set first, then everything by popularity
    const featured = FEATURED_FONTS.map((f) => fontInfo(f)).filter(
      (f): f is FontInfo => !!f,
    )
    const featuredSet = new Set(featured.map((f) => f.f))
    return [...featured, ...results.filter((f) => !featuredSet.has(f.f))]
  }, [query, category, script, cjkStyle, cjkMode])

  const total = items.length
  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4)
  const end = Math.min(total, start + Math.ceil(LIST_HEIGHT / ROW_HEIGHT) + 8)

  const chipClass = (active: boolean) =>
    `rounded-full px-2 py-0.5 text-[11px] font-semibold ${
      active ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-500 hover:bg-ink-200'
    }`

  return (
    <div className="flex flex-col">
      <div className="border-b border-ink-100 p-2.5 pb-2">
        <div className="flex items-center gap-1.5 rounded-lg border border-ink-200 px-2 focus-within:border-brand-400">
          <Search size={13} className="text-ink-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              resetScroll()
            }}
            placeholder={`${t('Search')} ${total.toLocaleString()} ${t('fonts…')}`}
            className="w-full bg-transparent py-1.5 text-sm outline-none placeholder:text-ink-400"
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {cjkMode ? (
            <>
              <button
                onClick={() => {
                  setCjkStyle('all')
                  resetScroll()
                }}
                className={chipClass(cjkStyle === 'all')}
              >
                {t('All')}
              </button>
              {(Object.keys(CJK_STYLE_LABELS) as CjkStyle[]).map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    setCjkStyle(s)
                    resetScroll()
                  }}
                  className={chipClass(cjkStyle === s)}
                >
                  {CJK_STYLE_LABELS[s][locale]}
                </button>
              ))}
            </>
          ) : (
            FONT_CATEGORIES.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  setCategory(c.id)
                  resetScroll()
                }}
                className={chipClass(category === c.id)}
              >
                {t(c.label)}
              </button>
            ))
          )}
        </div>
        <select
          value={script}
          onChange={(e) => {
            setScript(e.target.value)
            if (!isCjkScript(e.target.value)) setCjkStyle('all')
            resetScroll()
          }}
          aria-label={t('Filter by script')}
          className="mt-2 w-full cursor-pointer rounded-md border border-ink-200 bg-white px-1.5 py-1 text-xs text-ink-600 outline-none hover:border-ink-300 focus:border-brand-400"
        >
          {SCRIPT_FILTERS.map((s) => (
            <option key={s.id} value={s.id}>
              {t(s.label)}
            </option>
          ))}
        </select>
      </div>

      <div
        ref={scrollRef}
        className="oab-scroll overflow-y-auto"
        style={{ height: LIST_HEIGHT }}
        onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
      >
        <div style={{ height: total * ROW_HEIGHT, position: 'relative' }}>
          {items.slice(start, end).map((f, i) => (
            <FontRow
              key={f.f}
              font={f}
              top={(start + i) * ROW_HEIGHT}
              selected={f.f === value}
              onPick={() => {
                ensureFont(f.f, fontAvailability(f.f))
                onChange(f.f)
                close()
              }}
            />
          ))}
          {total === 0 && (
            <div className="p-6 text-center text-sm text-ink-400">{t('No fonts match')}</div>
          )}
        </div>
      </div>
    </div>
  )
}

function FontRow({
  font,
  top,
  selected,
  onPick,
}: {
  font: FontInfo
  top: number
  selected: boolean
  onPick: () => void
}) {
  const cjk = supportsCjk(font)
  useEffect(() => {
    ensurePreviewFont(font.f, cjk ? CJK_PREVIEW_TEXT : undefined)
  }, [font.f, cjk])

  return (
    <button
      type="button"
      onClick={onPick}
      className={`absolute left-0 flex w-full items-center justify-between px-3 text-left hover:bg-brand-50 ${
        selected ? 'bg-brand-50' : ''
      }`}
      style={{ top, height: ROW_HEIGHT }}
    >
      <span
        className="truncate text-[15px] text-ink-800"
        style={{ fontFamily: `'${font.f}', sans-serif` }}
      >
        {font.f}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {cjk && (
          <span
            className="text-[14px] text-ink-500"
            style={{ fontFamily: `'${font.f}', sans-serif` }}
          >
            {cjkSample(font)}
          </span>
        )}
        {selected && <Check size={14} className="text-brand-600" />}
      </span>
    </button>
  )
}
