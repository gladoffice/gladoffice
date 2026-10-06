import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  confirmDialog,
  downloadBlob,
  parseOab,
  safeFileName,
  serializeDoc,
  toast,
  useT,
  type ArtboardDocument,
} from '@artboard/editor'
import { SiteFooter, SiteNav } from '../components/SiteNav'
import { DocThumb } from '../components/DocThumb'
import {
  daysSinceBackup,
  deleteDoc,
  duplicateDoc,
  exportBackup,
  importBackup,
  listDocs,
  relativeTime,
  renameDocById,
  saveDoc,
} from '../lib/docs'

type Sort = 'recent' | 'name'

/** Every design stored in this browser: find, rename, copy, delete, back up. */
export default function DesignsPage() {
  const t = useT()
  const navigate = useNavigate()
  const [docs, setDocs] = useState<ArtboardDocument[] | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('recent')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const restoreRef = useRef<HTMLInputElement>(null)
  const openRef = useRef<HTMLInputElement>(null)

  const refresh = async () => setDocs(await listDocs())

  useEffect(() => {
    void refresh()
    navigator.storage
      ?.persisted?.()
      .then(setPersisted)
      .catch(() => setPersisted(null))
  }, [])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (docs ?? []).filter((d) => !q || d.name.toLowerCase().includes(q))
    return sort === 'name' ? [...list].sort((a, b) => a.name.localeCompare(b.name)) : list
  }, [docs, query, sort])

  const backupAll = async () => {
    const { blob, count } = await exportBackup()
    const stamp = new Date().toISOString().slice(0, 10)
    downloadBlob(blob, `artboard-backup-${stamp}.json`)
    toast(`${count} ${t('designs backed up')}`)
  }

  const restore = async (file: File) => {
    try {
      const { added, skipped } = await importBackup(await file.text())
      toast(
        `${added} ${t('designs restored')}${skipped ? ` · ${skipped} ${t('already up to date')}` : ''}`,
      )
      await refresh()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const openFile = async (file: File) => {
    try {
      const doc = parseOab(await file.text())
      await saveDoc(doc)
      navigate(`/editor/${doc.id}`)
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const remove = async (d: ArtboardDocument) => {
    const ok = await confirmDialog({
      title: t('Delete this design?'),
      message: `“${d.name}” ${t('will be removed from this browser. This cannot be undone.')}`,
      confirmLabel: t('Delete'),
      cancelLabel: t('Cancel'),
      danger: true,
    })
    if (!ok) return
    await deleteDoc(d.id)
    await refresh()
  }

  const backupAge = daysSinceBackup()

  return (
    <div className="min-h-screen bg-white">
      <SiteNav />
      <main className="mx-auto max-w-6xl px-4 pt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-ink-950">
              {t('My designs')}
            </h1>
            <p className="mt-1 text-sm text-ink-500">
              {docs ? `${docs.length} ${t('designs')}` : '…'} · {t('stored only in this browser')}
              {persisted && ` · ${t('protected from automatic clean-up')}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void backupAll()}
              disabled={!docs?.length}
              className="rounded-xl border border-ink-200 px-3 py-2 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-50 disabled:opacity-50"
            >
              {t('Back up all')}
            </button>
            <button
              type="button"
              onClick={() => restoreRef.current?.click()}
              className="rounded-xl border border-ink-200 px-3 py-2 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-50"
            >
              {t('Restore backup…')}
            </button>
            <button
              type="button"
              onClick={() => openRef.current?.click()}
              className="rounded-xl border border-ink-200 px-3 py-2 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-50"
            >
              {t('Open .oab file…')}
            </button>
            <input
              ref={restoreRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void restore(f)
                e.target.value = ''
              }}
            />
            <input
              ref={openRef}
              type="file"
              accept=".oab,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void openFile(f)
                e.target.value = ''
              }}
            />
          </div>
        </div>

        <div className="mt-3 rounded-xl bg-amber-50 px-4 py-2.5 text-xs leading-relaxed text-amber-900">
          {t(
            'Your designs never leave this device — which also means clearing this site’s data deletes them. Back up now and then to keep a copy you can restore anywhere.',
          )}{' '}
          <strong>
            {backupAge === null
              ? t('No backup yet.')
              : backupAge === 0
                ? t('Last backup: today.')
                : `${t('Last backup:')} ${backupAge} ${t('days ago')}.`}
          </strong>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search your designs')}
            aria-label={t('Search your designs')}
            className="min-w-60 flex-1 rounded-xl border border-ink-200 px-3 py-2.5 text-sm outline-none focus:border-brand-400"
          />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            aria-label={t('Sort')}
            className="rounded-xl border border-ink-200 bg-white px-3 py-2.5 text-sm text-ink-700 outline-none"
          >
            <option value="recent">{t('Last edited')}</option>
            <option value="name">{t('Name')}</option>
          </select>
        </div>

        {docs && docs.length === 0 ? (
          <div className="mt-16 text-center">
            <p className="text-lg font-semibold text-ink-700">{t('No designs yet')}</p>
            <p className="mt-1 text-sm text-ink-400">
              {t('Start from a template or a blank page.')}
            </p>
            <Link
              to="/templates"
              className="mt-4 inline-block rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {t('Browse templates')}
            </Link>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-2 items-start gap-5 sm:grid-cols-3 lg:grid-cols-5">
            {shown.map((d) => (
              <div key={d.id} className="group">
                <button
                  type="button"
                  onClick={() => navigate(`/editor/${d.id}`)}
                  className="block w-full overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all group-hover:-translate-y-0.5 group-hover:shadow-md"
                  style={{ aspectRatio: `${d.width} / ${d.height}`, maxHeight: 260 }}
                  aria-label={`${t('Open')} ${d.name}`}
                >
                  <DocThumb doc={d} />
                </button>
                {renaming === d.id ? (
                  <input
                    autoFocus
                    defaultValue={d.name}
                    onFocus={(e) => e.target.select()}
                    onBlur={async (e) => {
                      const name = e.target.value.trim()
                      setRenaming(null)
                      if (name && name !== d.name) {
                        await renameDocById(d.id, name)
                        await refresh()
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                    className="mt-1.5 w-full rounded-md border border-brand-400 px-1.5 py-0.5 text-[13px] outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setRenaming(d.id)}
                    title={t('Rename')}
                    className="mt-1.5 block w-full truncate px-0.5 text-left text-[13px] font-medium text-ink-800 hover:text-brand-700"
                  >
                    {d.name}
                  </button>
                )}
                <p className="px-0.5 text-[11px] text-ink-400">
                  {relativeTime(d.updatedAt)} · {d.width}×{d.height}
                  {d.pages.length > 1 && ` · ${d.pages.length} ${t('pages')}`}
                </p>
                <div className="mt-1 flex gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                  <SmallBtn
                    onClick={async () => {
                      await duplicateDoc(d, `${t('Copy of')} ${d.name}`)
                      await refresh()
                    }}
                  >
                    {t('Duplicate')}
                  </SmallBtn>
                  <SmallBtn
                    onClick={() =>
                      downloadBlob(
                        new Blob([serializeDoc(d)], { type: 'application/json' }),
                        `${safeFileName(d.name)}.oab`,
                      )
                    }
                  >
                    {t('Download')}
                  </SmallBtn>
                  <SmallBtn danger onClick={() => void remove(d)}>
                    {t('Delete')}
                  </SmallBtn>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}

function SmallBtn({
  children,
  onClick,
  danger,
}: {
  children: ReactNode
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border border-ink-200 px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-ink-50 ${
        danger ? 'text-red-600' : 'text-ink-600'
      }`}
    >
      {children}
    </button>
  )
}
