// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace React pagination UI with a temporary Svelte mounting adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import PagePreview from '../../web-svelte/PagePreview.svelte'
import type { PreviewProps } from '../pagination-preview-props'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'
export {
  measureCommentSpots,
  measureRevisionSpots,
  mergeBalloonLists,
  stackBalloons,
  shouldPruneClones,
  prunedCloneHtml,
  hoistWindow,
  hoistPaperClamp,
  hoistSlotOf,
  verticalPageCss,
  EDGE_LEAK_PX,
  leadLeakCss,
  bodyWindowHeight,
  pinnedCloneCss,
  type CommentSpot,
  type RevSpot,
  type BalloonItem,
  type CloneChild,
} from '../pagination-preview-model'

type Props = Omit<PreviewProps, 'lang' | 'source'> & { source?: HTMLElement | null }
export function PaginationPreview(incoming: Props) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() =>
    createComponentProps({ ...incoming, lang, source: incoming.source ?? null }),
  )
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    props.source ??=
      target.current?.closest('.app')?.querySelector<HTMLElement>('.editor-scroll .ProseMirror') ??
      null
    // Print and PDF CSS retains only direct .app > .pagination-preview children.
    // Mount beside the placeholder so a display:contents wrapper cannot hide it.
    const anchor = target.current!
    const component = flushSync(() =>
      mount(PagePreview, { target: anchor.parentElement!, anchor, props }),
    )
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
