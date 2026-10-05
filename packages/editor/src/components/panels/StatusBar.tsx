import { GalleryHorizontal, Globe, Keyboard, Minus, Plus } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { LOCALES, useLocale, useT, type Locale } from '../../i18n'
import { IconBtn } from '../ui'
import { useUi } from '../uiState'
import { pageHeight } from '../../utils/pages'

/** Slim footer: page indicator + locale switcher + zoom controls. */

export function StatusBar() {
  const t = useT()
  const [locale, setLocale] = useLocale()
  const pageIndex = useEditor((s) => s.pageIndex)
  const pageCount = useEditor((s) => s.doc.pages.length)
  const width = useEditor((s) => s.doc.width)
  const height = useEditor((s) => pageHeight(s.doc, s.doc.pages[s.pageIndex]))
  const zoom = useEditor((s) => s.zoom)
  const requestZoom = useEditor((s) => s.requestZoom)
  const requestFit = useEditor((s) => s.requestFit)
  const pagesCollapsed = useUi((s) => s.pagesCollapsed)
  const togglePages = useUi((s) => s.togglePages)
  const openDialog = useUi((s) => s.openDialog)

  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t border-ink-100 bg-white px-3 text-xs text-ink-500">
      <button
        type="button"
        onClick={togglePages}
        aria-pressed={!pagesCollapsed}
        title={pagesCollapsed ? t('Show pages') : t('Hide pages')}
        className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 font-medium transition-colors hover:bg-ink-100 ${
          pagesCollapsed ? 'text-ink-500' : 'text-brand-600'
        }`}
      >
        <GalleryHorizontal size={14} />
        {t('Page')} {pageIndex + 1} / {pageCount}
      </button>
      <span className="hidden text-ink-300 sm:inline">·</span>
      <span className="hidden sm:inline">
        {width} × {height} px
      </span>

      <div className="ml-auto hidden items-center gap-1 sm:flex">
        <IconBtn
          label={t('Keyboard shortcuts (?)')}
          onClick={() => openDialog('shortcuts')}
          className="h-7 w-7"
        >
          <Keyboard size={14} />
        </IconBtn>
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

      <div className="ml-auto flex items-center gap-1 sm:ml-0">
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
