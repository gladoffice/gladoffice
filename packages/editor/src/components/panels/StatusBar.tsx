import { Globe, Minus, Plus } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { LOCALES, useLocale, useT, type Locale } from '../../i18n'
import { IconBtn } from '../ui'

/** Slim footer: page indicator + locale switcher + zoom controls. */

export function StatusBar() {
  const t = useT()
  const [locale, setLocale] = useLocale()
  const pageIndex = useEditor((s) => s.pageIndex)
  const pageCount = useEditor((s) => s.doc.pages.length)
  const width = useEditor((s) => s.doc.width)
  const height = useEditor((s) => s.doc.height)
  const zoom = useEditor((s) => s.zoom)
  const requestZoom = useEditor((s) => s.requestZoom)
  const requestFit = useEditor((s) => s.requestFit)

  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t border-ink-100 bg-white px-3 text-xs text-ink-500">
      <span className="font-medium">
        {t('Page')} {pageIndex + 1} / {pageCount}
      </span>
      <span className="text-ink-300">·</span>
      <span>
        {width} × {height} px
      </span>

      <div className="ml-auto flex items-center gap-1">
        <Globe size={13} className="shrink-0 text-ink-400" aria-hidden />
        <select
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale)}
          title={t('Language')}
          aria-label={t('Language')}
          className="cursor-pointer rounded-md border border-transparent bg-transparent px-1 py-0.5 text-xs text-ink-600 outline-none transition-colors hover:border-ink-200 hover:bg-ink-50"
        >
          {LOCALES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1">
        <IconBtn label={t('Zoom out')} onClick={() => requestZoom(1 / 1.2)} className="h-7 w-7">
          <Minus size={14} />
        </IconBtn>
        <button
          type="button"
          title={t('Reset zoom to 100%')}
          onClick={() => requestZoom(1 / zoom)}
          className="w-14 rounded-md py-1 text-center font-semibold text-ink-700 transition-colors hover:bg-ink-100"
        >
          {Math.round(zoom * 100)}%
        </button>
        <IconBtn label={t('Zoom in')} onClick={() => requestZoom(1.2)} className="h-7 w-7">
          <Plus size={14} />
        </IconBtn>
        <button
          type="button"
          title={t('Fit page to screen')}
          onClick={() => requestFit()}
          className="rounded-md px-2 py-1 font-medium text-ink-700 transition-colors hover:bg-ink-100"
        >
          {t('Fit')}
        </button>
      </div>
    </div>
  )
}
