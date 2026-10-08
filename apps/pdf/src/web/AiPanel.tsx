// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef } from 'react'
import { mountAiPanel } from '@gladoffice/ai-web'
import type { PdfAppDeps } from '../renderer/ai/tools'
import { useI18n } from '../renderer/i18n/locale'

export function AiPanel({
  api,
  onCollapse,
  preset,
}: {
  api: PdfAppDeps
  filePath?: string
  onCollapse: () => void
  preset?: { text: string; nonce: number } | null
  onRunDone?: () => void
  onClearSelection?: () => void
}) {
  const { lang, t } = useI18n()
  const container = useRef<HTMLDivElement>(null)
  const latest = useRef(api)
  latest.current = api
  useEffect(() => {
    let disposed = false
    let panel: { dispose(): void } | undefined
    if (container.current)
      void mountAiPanel(container.current, {
        lang,
        getContext: async () => {
          const selected = latest.current.selection()
          if (selected) return selected.text
          const doc = latest.current.doc()
          if (!doc) return ''
          let text = ''
          // Explicit context requests are bounded to avoid silently sending huge files.
          for (let number = 1; number <= Math.min(doc.numPages, 20); number++) {
            const content = await (await doc.getPage(number)).getTextContent()
            text += `\nPage ${number}\n${content.items.map((item) => ('str' in item ? item.str : '')).join(' ')}`
            if (text.length > 40_000) break
          }
          return text.slice(0, 40_000)
        },
      }).then((value) => {
        if (disposed) value.dispose()
        else panel = value
      })
    return () => {
      disposed = true
      panel?.dispose()
    }
  }, [lang])
  return (
    <aside className="ai-panel gladoffice-pdf-ai">
      <button
        className="gladoffice-pdf-ai-close"
        type="button"
        onClick={onCollapse}
        aria-label={t('aiCollapsePanel')}
      >
        {t('aiCollapsePanel')}
      </button>
      {preset?.text && <p className="gladoffice-pdf-ai-preset">“{preset.text}”</p>}
      <div ref={container} />
    </aside>
  )
}
export function AiMark({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4Z" />
    </svg>
  )
}
