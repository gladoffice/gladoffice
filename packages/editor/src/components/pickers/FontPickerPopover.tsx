import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Check, Search } from 'lucide-react'
import { Popover, usePopover } from '../ui'
import {
  FONT_CATEGORIES,
  FEATURED_FONTS,
  fontInfo,
  searchFonts,
  type FontInfo,
} from '../../fonts/catalog'
import { ensureFont, ensurePreviewFont } from '../../fonts/loader'
import { fontAvailability } from '../../fonts/catalog'

const ROW_HEIGHT = 38
const LIST_HEIGHT = 332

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
  return (
    <Popover
      width={300}
      trigger={(open) => (
        <button
          type="button"
          title="Font family"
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
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [scrollTop, setScrollTop] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const items = useMemo(() => {
    const results = searchFonts(query, category, 2000)
    if (query.trim() || category !== 'all') return results
    // no filter: surface a curated set first, then everything by popularity
    const featured = FEATURED_FONTS.map((f) => fontInfo(f)).filter(
      (f): f is FontInfo => !!f,
    )
    const featuredSet = new Set(featured.map((f) => f.f))
    return [...featured, ...results.filter((f) => !featuredSet.has(f.f))]
  }, [query, category])

  const total = items.length
  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4)
  const end = Math.min(total, start + Math.ceil(LIST_HEIGHT / ROW_HEIGHT) + 8)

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
              setScrollTop(0)
              scrollRef.current?.scrollTo({ top: 0 })
            }}
            placeholder={`Search ${total.toLocaleString()} fonts…`}
            className="w-full bg-transparent py-1.5 text-sm outline-none placeholder:text-ink-400"
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {FONT_CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setCategory(c.id)
                setScrollTop(0)
                scrollRef.current?.scrollTo({ top: 0 })
              }}
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                category === c.id
                  ? 'bg-brand-600 text-white'
                  : 'bg-ink-100 text-ink-500 hover:bg-ink-200'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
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
            <div className="p-6 text-center text-sm text-ink-400">No fonts match</div>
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
  useEffect(() => {
    ensurePreviewFont(font.f)
  }, [font.f])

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
      {selected && <Check size={14} className="shrink-0 text-brand-600" />}
    </button>
  )
}
