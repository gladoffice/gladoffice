import { useMemo, useRef, useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { Modal, toast } from '../ui'
import { useUi } from '../uiState'
import { bulkPages, pageFields, parseCsv, toRecords } from '../../utils/bulk'

const MAX_ROWS = 500

/**
 * Bulk create: type {{Name}}-style fields into the page's text, paste or load
 * a spreadsheet (CSV/TSV — copy cells straight from Excel, Numbers or Google
 * Sheets), get one filled page per row.
 */
export function BulkCreateDialog() {
  const t = useT()
  const open = useUi((s) => s.dialog === 'bulk')
  const openDialog = useUi((s) => s.openDialog)
  const page = useEditor((s) => s.doc.pages[s.pageIndex])
  const pageIndex = useEditor((s) => s.pageIndex)
  const insertPages = useEditor((s) => s.insertPages)
  const [raw, setRaw] = useState('')
  const [keepOriginal, setKeepOriginal] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const fields = useMemo(() => pageFields(page), [page])
  const { headers, records } = useMemo(() => toRecords(parseCsv(raw)), [raw])
  const matched = fields.filter((f) => headers.some((h) => h.toLowerCase() === f.toLowerCase()))
  const missing = fields.filter((f) => !matched.includes(f))
  const rows = records.slice(0, MAX_ROWS)

  const close = () => openDialog(null)

  const create = () => {
    if (!rows.length || !matched.length) return
    const pages = bulkPages(page, rows)
    insertPages(pages, pageIndex, keepOriginal ? {} : { replaceIndex: pageIndex })
    toast(`${pages.length} ${t('pages created')}`, {
      action: { label: t('Undo'), onClick: () => useEditor.getState().undo() },
    })
    setRaw('')
    close()
  }

  const sampleHeader = fields.length ? fields.join(',') : 'Name,Role'
  const placeholder = `${sampleHeader}\n${fields.map(() => '…').join(',') || 'Ada Lovelace,Engineer'}`

  return (
    <Modal open={open} onClose={close} title={t('Bulk create')} width={520}>
      {fields.length === 0 ? (
        <div className="rounded-xl bg-ink-50 p-4 text-sm leading-relaxed text-ink-600">
          <p className="font-semibold text-ink-800">{t('Add fields to this page first')}</p>
          <p className="mt-1">
            {t('Write field names in double curly braces in any text box, e.g.')}{' '}
            <code className="rounded bg-white px-1 py-0.5 text-xs text-brand-700">
              {'{{Name}}'}
            </code>{' '}
            {t('or')}{' '}
            <code className="rounded bg-white px-1 py-0.5 text-xs text-brand-700">
              {'{{Date}}'}
            </code>
            . {t('Then come back here and paste your list — each row becomes its own page.')}
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-ink-500">
            {t('Fields on this page:')}{' '}
            {fields.map((f) => (
              <code
                key={f}
                className={`mr-1 rounded px-1 py-0.5 text-[11px] ${
                  matched.includes(f) ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-100 text-ink-600'
                }`}
              >
                {`{{${f}}}`}
              </code>
            ))}
          </p>
          <p className="mt-1 text-xs text-ink-400">
            {t(
              'Paste rows copied from a spreadsheet, or load a CSV. The first row must name the columns.',
            )}
          </p>
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={placeholder}
            spellCheck={false}
            className="oab-scroll mt-2 h-36 w-full resize-none rounded-xl border border-ink-200 p-2.5 font-mono text-xs text-ink-800 outline-none focus:border-brand-400"
          />
          <div className="mt-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50"
            >
              <FileSpreadsheet size={14} />
              {t('Load CSV…')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (f) setRaw(await f.text())
                e.target.value = ''
              }}
            />
            <span className="text-xs tabular-nums text-ink-500">
              {records.length} {t('rows')}
              {records.length > MAX_ROWS && ` (${t('first')} ${MAX_ROWS})`}
            </span>
          </div>

          {raw.trim() && missing.length > 0 && (
            <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
              {t('No column for:')} {missing.map((f) => `{{${f}}}`).join(', ')} —{' '}
              {t('those stay as they are.')}
            </p>
          )}

          <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-ink-700">
            <input
              type="checkbox"
              checked={keepOriginal}
              onChange={(e) => setKeepOriginal(e.target.checked)}
              className="accent-brand-600"
            />
            {t('Keep the original page with the {{fields}}')}
          </label>

          <button
            type="button"
            disabled={!rows.length || !matched.length}
            onClick={create}
            className="mt-4 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700 disabled:cursor-default disabled:opacity-50"
          >
            {rows.length && matched.length
              ? `${t('Create')} ${rows.length} ${t('pages')}`
              : t('Paste data with matching column names')}
          </button>
        </>
      )}
    </Modal>
  )
}
