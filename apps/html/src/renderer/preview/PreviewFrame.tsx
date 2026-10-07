// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: sandboxed srcdoc replaces the desktop preview protocol.
import { getBrowserPreview } from '../../web/preview'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { isFromInspector, type FromInspector, type ToInspector } from './inspector-protocol'
import { DraftPreview } from './DraftPreview'
import { useI18n } from '../i18n/locale'

export interface PreviewFrameHandle {
  post(msg: ToInspector): void
}

interface Props {
  /** html-preview:// URL bound to this view; null until the main process reports it */
  url: string | null
  /** bump to reload the frame after the buffer was pushed to the main process */
  nonce: number
  zoom: number
  onMessage: (msg: FromInspector) => void
  /** fires for every document the frame loads, link navigations included */
  onLoad?: () => void
  /** page the AI is still writing: mirrored over the frame until it lands */
  draft?: string | null
}

/**
 * The browser adapter prepares an offline, opaque-origin preview. Only the
 * fixed nonce-authorized inspector runs; authored scripts and network resources
 * are blocked. The legacy desktop preview URL keeps its existing policy.
 * The inspector communicates through source-checked postMessage events.
 */
export const PreviewFrame = forwardRef<PreviewFrameHandle, Props>(function PreviewFrame(
  { url, nonce, zoom, onMessage, onLoad, draft },
  ref,
) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  // Read the current prepared preview whenever URL/version props trigger a render.
  const browserPreview = getBrowserPreview()
  const { t } = useI18n()
  const onMessageRef = useRef(onMessage)
  onMessageRef.current = onMessage
  const src = useMemo(() => (url ? `${url}?v=${nonce}` : 'about:blank'), [url, nonce])

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return
      if (isFromInspector(event.data)) onMessageRef.current(event.data)
    }
    window.addEventListener('message', listener)
    return () => window.removeEventListener('message', listener)
  }, [])

  useImperativeHandle(ref, () => ({
    post(msg) {
      frameRef.current?.contentWindow?.postMessage(msg, '*')
    },
  }))

  return (
    <div className="preview-host" style={{ zoom: zoom / 100 }}>
      {browserPreview !== undefined && (
        <div className="web-preview-policy" role="status">
          Offline preview. Authored scripts and remote resources are blocked.
        </div>
      )}
      <iframe
        key={browserPreview === undefined ? 'desktop' : nonce}
        ref={frameRef}
        className="preview-frame"
        title={t('viewPreview')}
        src={browserPreview === undefined ? src : undefined}
        srcDoc={browserPreview}
        onLoad={onLoad}
        sandbox={
          browserPreview === undefined
            ? 'allow-scripts allow-forms allow-popups allow-modals'
            : 'allow-scripts'
        }
        referrerPolicy="no-referrer"
      />
      {draft != null && <DraftPreview html={draft} />}
    </div>
  )
})
