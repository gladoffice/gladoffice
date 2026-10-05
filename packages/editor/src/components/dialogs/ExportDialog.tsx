import { useState } from 'react'
import { Check, ClipboardCopy, FileBox, FileImage, FileText, Image } from 'lucide-react'
import { Modal, Segmented, toast } from '../ui'
import { useT } from '../../i18n'
import { useEditor } from '../../store/editorStore'
import { rasterizePage } from '../../export/rasterize'
import { exportPdf } from '../../export/pdf'
import { downloadBlob, safeFileName, serializeDoc } from '../../export/oab'
import { useUi } from '../uiState'
import type { Page } from '../../types'
import { pageHeight } from '../../utils/pages'

type Format = 'png' | 'jpeg' | 'pdf' | 'oab'
type Scale = '1' | '2' | '3'
type Range = 'current' | 'all'

const FORMATS: { id: Format; title: string; caption: string; icon: typeof Image }[] = [
  { id: 'png', title: 'PNG', caption: 'Best for sharing', icon: Image },
  { id: 'jpeg', title: 'JPG', caption: 'Smaller file', icon: FileImage },
  { id: 'pdf', title: 'PDF', caption: 'Print & multi-page', icon: FileText },
  { id: 'oab', title: 'Project file', caption: 'Re-editable .oab', icon: FileBox },
]

/** the page as exported: optionally without its background */
function exportPage(page: Page, transparent: boolean): Page {
  return transparent ? { ...page, background: 'transparent' } : page
}

const canCopyImage =
  typeof navigator !== 'undefined' &&
  !!navigator.clipboard &&
  typeof window !== 'undefined' &&
  'ClipboardItem' in window

export function ExportDialog() {
  const t = useT()
  const open = useUi((s) => s.dialog === 'export')
  const openDialog = useUi((s) => s.openDialog)
  const onClose = () => openDialog(null)
  const doc = useEditor((s) => s.doc)
  const pageIndex = useEditor((s) => s.pageIndex)

  const [format, setFormat] = useState<Format>('png')
  const [scale, setScale] = useState<Scale>('2')
  const [range, setRange] = useState<Range>('current')
  const [transparent, setTransparent] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)

  const multiPage = doc.pages.length > 1
  const currentH = pageHeight(doc, doc.pages[pageIndex])

  const pickFormat = (f: Format) => {
    setFormat(f)
    // PDFs are usually the whole document
    if (f === 'pdf' && multiPage) setRange('all')
  }

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    setProgress(null)
    try {
      const name = safeFileName(doc.name)
      const sc = parseInt(scale, 10)
      const clear = transparent && format === 'png'

      if (format === 'oab') {
        downloadBlob(new Blob([serializeDoc(doc)], { type: 'application/json' }), `${name}.oab`)
      } else if (format === 'pdf') {
        const blob = await exportPdf(doc, {
          pageIndexes: range === 'current' ? [pageIndex] : undefined,
          scale: sc,
          onProgress: (done, total) => setProgress(`${t('Exporting page')} ${done}/${total}…`),
        })
        downloadBlob(blob, `${name}.pdf`)
      } else {
        const ext = format === 'jpeg' ? '.jpg' : '.png'
        if (range === 'all' && multiPage) {
          for (let i = 0; i < doc.pages.length; i++) {
            setProgress(`${t('Exporting page')} ${i + 1}/${doc.pages.length}…`)
            const blob = await rasterizePage(
              exportPage(doc.pages[i], clear),
              doc.width,
              pageHeight(doc, doc.pages[i]),
              {
                scale: sc,
                format,
              },
            )
            downloadBlob(blob, `${name}-${i + 1}${ext}`)
            // give the browser room to start each download
            if (i < doc.pages.length - 1) await new Promise((r) => setTimeout(r, 300))
          }
        } else {
          const blob = await rasterizePage(
            exportPage(doc.pages[pageIndex], clear),
            doc.width,
            pageHeight(doc, doc.pages[pageIndex]),
            {
              scale: sc,
              format,
            },
          )
          downloadBlob(blob, `${name}${ext}`)
        }
      }
      toast(t('Exported'))
      onClose()
    } catch (err) {
      console.error(err)
      toast(t('Export failed') + ': ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setExporting(false)
      setProgress(null)
    }
  }

  const copyToClipboard = async () => {
    if (exporting) return
    setExporting(true)
    try {
      // ClipboardItem accepts a promise, which keeps the user activation alive
      // in Safari while the page renders
      const blob = rasterizePage(
        exportPage(doc.pages[pageIndex], transparent),
        doc.width,
        pageHeight(doc, doc.pages[pageIndex]),
        { scale: parseInt(scale, 10), format: 'png' },
      )
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      toast(t('Copied — paste it anywhere'))
      onClose()
    } catch (err) {
      console.error(err)
      toast(t('Could not copy the image'))
    } finally {
      setExporting(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t('Export')}>
      <div className="grid grid-cols-2 gap-2">
        {FORMATS.map((f) => {
          const Icon = f.icon
          const selected = format === f.id
          return (
            <button
              key={f.id}
              type="button"
              title={t(`Export as ${f.title}`)}
              onClick={() => pickFormat(f.id)}
              className={`rounded-xl border p-3 text-left transition-colors ${
                selected ? 'border-brand-500 bg-brand-50/50' : 'border-ink-200 hover:border-ink-300'
              }`}
            >
              <div className="flex items-center gap-2">
                <Icon size={15} className={selected ? 'text-brand-600' : 'text-ink-400'} />
                <span className="text-[13px] font-semibold text-ink-900">{t(f.title)}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-ink-400">{t(f.caption)}</div>
            </button>
          )
        })}
      </div>

      {format !== 'oab' && (
        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs font-medium text-ink-700">{t('Quality')}</span>
          <Segmented<Scale>
            options={[
              { value: '1', label: '1x', title: `${doc.width} × ${currentH}px` },
              { value: '2', label: '2x', title: `${doc.width * 2} × ${currentH * 2}px` },
              { value: '3', label: '3x', title: `${doc.width * 3} × ${currentH * 3}px` },
            ]}
            value={scale}
            onChange={setScale}
          />
        </div>
      )}

      {format === 'png' && (
        <label className="mt-3 flex cursor-pointer select-none items-center justify-between">
          <span className="text-xs font-medium text-ink-700">{t('Transparent background')}</span>
          <input
            type="checkbox"
            className="sr-only"
            checked={transparent}
            onChange={(e) => setTransparent(e.target.checked)}
          />
          <span
            aria-hidden
            className={`flex h-[18px] w-[18px] items-center justify-center rounded-md border transition-colors ${
              transparent
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-ink-300 bg-white text-transparent'
            }`}
          >
            <Check size={12} strokeWidth={3} />
          </span>
        </label>
      )}

      {format !== 'oab' && multiPage && (
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs font-medium text-ink-700">{t('Pages')}</span>
          <Segmented<Range>
            options={[
              { value: 'current', label: t('Current page') },
              { value: 'all', label: `${t('All')} (${doc.pages.length})` },
            ]}
            value={range}
            onChange={setRange}
          />
        </div>
      )}

      <button
        type="button"
        disabled={exporting}
        onClick={handleExport}
        className="mt-4 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700 disabled:cursor-default disabled:opacity-60"
      >
        {exporting ? (progress ?? t('Exporting…')) : t('Export')}
      </button>
      {canCopyImage && format !== 'oab' && format !== 'pdf' && (
        <button
          type="button"
          disabled={exporting}
          onClick={() => void copyToClipboard()}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-ink-200 py-2 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 disabled:opacity-60"
        >
          <ClipboardCopy size={14} />
          {t('Copy this page as an image')}
        </button>
      )}
    </Modal>
  )
}
