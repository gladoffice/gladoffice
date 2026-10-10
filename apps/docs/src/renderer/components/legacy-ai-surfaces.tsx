// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Lang } from '@gladoffice/i18n'
import { BLANK_BULLET_NUM_ID, BLANK_ORDERED_NUM_ID } from '@gladoffice/docx-engine'
import { EDIT_QUEUE_MAX } from '@gladoffice/docs-core/ai/edit-queue'
import { AiPanel } from '../ai/AiPanel'
import { AiAskPopover } from './AiAskPopover'
import { ControlledLocaleProvider, setModuleLang } from '../i18n/locale'

type PanelProps = ComponentProps<typeof AiPanel>
type AskProps = ComponentProps<typeof AiAskPopover>

/** Phase 9b deletes this compatibility boundary along with the legacy AI surfaces. */
export interface LegacyAiController {
  editor: PanelProps['editor']
  doc: {
    parsed: { blocks: PanelProps['blocks'] }
    isBlank?: boolean
    filePath?: string | null
  } | null
  settings: PanelProps['settings']
  wordCount: number
  aiPanelKey: number
  aiPreset: PanelProps['preset']
  showAi: boolean
  setShowAi: (show: boolean) => void
  editQueue: NonNullable<PanelProps['editQueue']>
  queueUpdate: AskProps['onQueueUpdate']
  queueRemove: AskProps['onQueueRemove']
  queueClear: NonNullable<PanelProps['onQueueClear']>
  queueFocus: NonNullable<PanelProps['onQueueFocus']>
  queueConsume: NonNullable<PanelProps['onQueueConsume']>
  getQueueItem: AskProps['getItem']
  askSendNow: AskProps['onSendNow']
  queueAdd: AskProps['onQueueAdd']
  aiCommentsAccess?: PanelProps['commentsAccess']
  aiHfAccess?: PanelProps['hfAccess']
  aiPageSetupAccess?: PanelProps['pageSetupAccess']
  aiDocExtras?: PanelProps['docExtras']
  aiNotesAccess?: PanelProps['notesAccess']
}

export interface LegacyAiSurfaceProps {
  controller: LegacyAiController
  lang: Lang
  mode: 'panel' | 'ask'
  aiAvailable: boolean
}

type LegacyAiSnapshot =
  | { mode: 'panel'; key: number; lang: Lang; props: PanelProps }
  | { mode: 'ask'; key: number; lang: Lang; props: AskProps }

/** Read controller getters in the Svelte effect so their dependencies stay live. */
export function snapshotLegacyAi({
  controller: vm,
  lang,
  mode,
  aiAvailable,
}: LegacyAiSurfaceProps): LegacyAiSnapshot | null {
  const doc = vm.doc
  if (!aiAvailable || !doc || vm.editor.isDestroyed) return null
  if (mode === 'ask') {
    return {
      mode,
      key: vm.aiPanelKey,
      lang,
      props: {
        editor: vm.editor,
        queueFull: vm.editQueue.length >= EDIT_QUEUE_MAX,
        getItem: vm.getQueueItem,
        onSendNow: vm.askSendNow,
        onQueueAdd: vm.queueAdd,
        onQueueUpdate: vm.queueUpdate,
        onQueueRemove: vm.queueRemove,
      },
    }
  }
  return {
    mode,
    key: vm.aiPanelKey,
    lang,
    props: {
      editor: vm.editor,
      blocks: doc.parsed.blocks,
      settings: vm.settings,
      docEmpty: vm.wordCount === 0,
      numIdFallback: doc.isBlank
        ? { bullet: BLANK_BULLET_NUM_ID, ordered: BLANK_ORDERED_NUM_ID }
        : null,
      preset: vm.aiPreset,
      open: vm.showAi,
      onExpand: () => vm.setShowAi(true),
      onCollapse: () => vm.setShowAi(false),
      filePath: doc.filePath ?? null,
      editQueue: vm.editQueue,
      onQueueEditInstruction: vm.queueUpdate,
      onQueueRemove: vm.queueRemove,
      onQueueClear: vm.queueClear,
      onQueueFocus: vm.queueFocus,
      onQueueConsume: vm.queueConsume,
      commentsAccess: vm.aiCommentsAccess,
      hfAccess: vm.aiHfAccess,
      pageSetupAccess: vm.aiPageSetupAccess,
      docExtras: vm.aiDocExtras,
      notesAccess: vm.aiNotesAccess,
    },
  }
}

/** The entrypoint binds the legacy host in this iframe before mounting Docs. */
export function mountLegacyAiSurfaces(target: HTMLElement) {
  if (target.ownerDocument !== document) {
    throw new Error('Legacy AI surfaces must mount in their owning document')
  }
  const root = createRoot(target)
  let disposed = false
  let editor: PanelProps['editor'] | undefined
  let ownerKey = 0
  const detach = () => {
    editor?.off('destroy', clear)
    editor = undefined
  }
  const clear = () => {
    detach()
    if (!disposed) flushSync(() => root.render(null))
  }
  return {
    update(snapshot: LegacyAiSnapshot | null) {
      if (disposed) return
      if (!snapshot || snapshot.props.editor.isDestroyed) {
        clear()
        return
      }
      if (editor !== snapshot.props.editor) {
        detach()
        editor = snapshot.props.editor
        ownerKey += 1
        editor.on('destroy', clear)
      }
      setModuleLang(snapshot.lang)
      const key = `${snapshot.mode}:${snapshot.key}:${ownerKey}`
      flushSync(() =>
        root.render(
          <ControlledLocaleProvider lang={snapshot.lang}>
            {snapshot.mode === 'panel' ? (
              <AiPanel key={key} {...snapshot.props} />
            ) : (
              <AiAskPopover key={key} {...snapshot.props} />
            )}
          </ControlledLocaleProvider>,
        ),
      )
    },
    destroy() {
      if (disposed) return
      disposed = true
      detach()
      flushSync(() => root.unmount())
    },
  }
}
