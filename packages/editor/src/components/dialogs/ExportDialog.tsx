import { useState } from 'react'
import { FileBox, FileImage, FileText, Image } from 'lucide-react'
import { Modal, Segmented, toast } from '../ui'
import { useT } from '../../i18n'
import { useEditor } from '../../store/editorStore'
import { rasterizePage } from '../../export/rasterize'
import { exportPdf } from '../../export/pdf'
import { downloadBlob, safeFileName, serializeDoc } from '../../export/oab'

type Format = 'png' | 'jpeg' | 'pdf' | 'oab'
type Scale = '1' | '2' | '3'
type Range = 'current' | 'all'

const FORMATS: { id: Format; title: string; caption: string; icon: typeof Image }[] = [
  { id: 'png', title: 'PNG', caption: 'Best for sharing', icon: Image },
  { id: 'jpeg', title: 'JPG', caption: 'Smaller file', icon: FileImage },
  { id: 'pdf', title: 'PDF', caption: 'Print & multi-page', icon: FileText },
  { id: 'oab', title: 'Project file', caption: 'Re-editable .oab', icon: FileBox },
]

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const doc = useEditor((s) => s.doc)
  const pageIndex = useEditor((s) => s.pageIndex)

  const [format, setFormat] = useState<Format>('png')
  const [scale, setScale] = useState<Scale>('2')
  const [range, setRange] = useState<Range>('current')
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)

  const multiPage = doc.pages.length > 1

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

      if (format === 'oab') {
        downloadBlob(
          new Blob([serializeDoc(doc)], { type: 'application/json' }),
          `${name}.oab`,
        )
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
            const blob = await rasterizePage(doc.pages[i], doc.width, doc.height, {
              scale: sc,
              format,
            })
            downloadBlob(blob, `${name}-${i + 1}${ext}`)
            // give the browser room to start each download
            if (i < doc.pages.length - 1) await new Promise((r) => setTimeout(r, 300))
          }
        } else {
          const blob = await rasterizePage(doc.pages[pageIndex], doc.width, doc.height, {
            scale: sc,
            format,
          })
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
                selected
                  ? 'border-brand-500 bg-brand-50/50'
                  : 'border-ink-200 hover:border-ink-300'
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
              { value: '1', label: '1x', title: `${doc.width} × ${doc.height}px` },
              { value: '2', label: '2x', title: `${doc.width * 2} × ${doc.height * 2}px` },
              { value: '3', label: '3x', title: `${doc.width * 3} × ${doc.height * 3}px` },
            ]}
            value={scale}
            onChange={setScale}
          />
        </div>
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
    </Modal>
  )
}
