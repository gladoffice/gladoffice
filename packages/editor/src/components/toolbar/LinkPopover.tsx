import { useState } from 'react'
import { Link2 } from 'lucide-react'
import type { CanvasElement } from '../../types'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { IconBtn, Popover } from '../ui'
import { linkTarget, normalizeLinkUrl } from '../../utils/links'

/** Link the selection to another page of this document or to a web address */
export function LinkPopover({ els, ids }: { els: CanvasElement[]; ids: string[] }) {
  const t = useT()
  const pages = useEditor((s) => s.doc.pages)
  const updateElements = useEditor((s) => s.updateElements)
  const link = els[0].link
  const target = linkTarget({ pages }, link)
  const [url, setUrl] = useState(link && 'url' in link ? link.url : '')
  const [invalid, setInvalid] = useState(false)
  // the selection changed while the popover stays mounted: show the new element's address
  const selectionKey = ids.join(',')
  const [shownFor, setShownFor] = useState(selectionKey)
  if (shownFor !== selectionKey) {
    setShownFor(selectionKey)
    setUrl(link && 'url' in link ? link.url : '')
    setInvalid(false)
  }

  const setLink = (next: CanvasElement['link']) =>
    updateElements(ids, (el) => {
      if (next) el.link = next
      else delete el.link
    })

  const applyUrl = () => {
    const v = normalizeLinkUrl(url)
    setInvalid(!v)
    if (v) {
      setUrl(v)
      setLink({ url: v })
    }
  }

  return (
    <Popover
      align="end"
      width={260}
      trigger={(open) => (
        <IconBtn label={t('Link')} active={open || !!link}>
          <Link2 size={15} />
        </IconBtn>
      )}
    >
      <div className="space-y-3 p-3 text-xs">
        <label className="block">
          <span className="mb-1 block font-semibold text-ink-500">{t('Go to page')}</span>
          <select
            className="w-full rounded-md border border-ink-200 bg-white px-2 py-1.5"
            value={target?.kind === 'page' ? pages[target.index].id : ''}
            onChange={(e) =>
              e.target.value ? setLink({ page: e.target.value }) : setLink(undefined)
            }
          >
            <option value="">—</option>
            {pages.map((p, i) => (
              <option key={p.id} value={p.id}>
                {`${t('Page')} ${i + 1}${p.name ? ` · ${p.name}` : ''}`}
              </option>
            ))}
          </select>
        </label>
        {target?.kind === 'missing' && (
          <p className="text-[11px] font-medium text-amber-600">{t('Page deleted')}</p>
        )}
        <label className="block">
          <span className="mb-1 block font-semibold text-ink-500">{t('Or a web address')}</span>
          <div className="flex gap-1">
            <input
              className="min-w-0 flex-1 rounded-md border border-ink-200 px-2 py-1.5"
              placeholder="example.com"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                setInvalid(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyUrl()
              }}
            />
            <button
              type="button"
              className="rounded-md bg-brand-600 px-2 font-semibold text-white hover:bg-brand-700"
              onClick={applyUrl}
            >
              {t('Apply')}
            </button>
          </div>
          {invalid && <p className="mt-1 text-[11px] text-red-600">{t('Not a valid link')}</p>}
        </label>
        {link && (
          <button
            type="button"
            className="text-[11px] font-semibold text-ink-500 hover:text-red-600"
            onClick={() => {
              setUrl('')
              setLink(undefined)
            }}
          >
            {t('Remove link')}
          </button>
        )}
      </div>
    </Popover>
  )
}
