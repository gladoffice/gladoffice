// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: temporarily mount the complete Svelte ribbon from the legacy document root.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { flushSync, mount, unmount } from 'svelte'
import { showToast } from '@gladoffice/docs-core/components/toast-bus'
import RibbonUi from '../../web-svelte/Ribbon.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { RibbonActions, RibbonProps, RibbonSlotHosts } from '../ribbon-props'
import { useI18n } from '../i18n/locale'

export { PICTURE_TWIPS_MIN, PICTURE_TWIPS_MAX, clampPictureTwips } from '../picture-tab-actions'
export { numberPresetLevels } from '../list-presets'

type Props = Omit<
  RibbonProps,
  'lang' | 'onActionsChange' | 'onSlotHosts' | 'pickImage' | 'windowCommands' | 'onZoteroCommand'
> & {
  actionsRef?: MutableRefObject<Partial<RibbonActions>>
  quickActions?: ReactNode
  trailingActions?: ReactNode
}

function RibbonInner({ actionsRef, quickActions, trailingActions, ...incoming }: Props) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  const [slots, setSlots] = useState<RibbonSlotHosts | null>(null)
  const [aiAvailable, setAiAvailable] = useState(
    () => document.documentElement.dataset.gladofficeAi === 'on',
  )
  useEffect(() => {
    const root = document.documentElement
    const refresh = () => setAiAvailable(root.dataset.gladofficeAi === 'on')
    const observer = new MutationObserver(refresh)
    observer.observe(root, { attributes: true, attributeFilter: ['data-gladoffice-ai'] })
    refresh()
    return () => observer.disconnect()
  }, [])
  const onActionsChange = useCallback(
    (actions: RibbonActions | null) => {
      if (actionsRef) actionsRef.current = actions ?? {}
    },
    [actionsRef],
  )
  const onSlotHosts = useCallback((hosts: RibbonSlotHosts | null) => {
    if (alive.current) setSlots(hosts)
  }, [])
  const windowCommands = useMemo(
    () => ({
      openNew: () => window.desktop.openNewTab(incoming.filePath),
      list: () => window.desktop.listDocsTabs(),
      focus: (id: string) => window.desktop.focusDocsTab(id),
    }),
    [incoming.filePath],
  )
  const host = useMemo(
    () => ({
      pickImage: () => window.desktop.pickImage(),
      onZoteroCommand: (command: Parameters<typeof window.desktop.zoteroCommand>[0]) =>
        window.desktop.zoteroCommand(command),
      onError: (error: unknown) =>
        showToast(error instanceof Error ? error.message : String(error), 'error'),
    }),
    [],
  )
  const values = {
    ...host,
    ...incoming,
    lang,
    aiAvailable: incoming.aiAvailable ?? aiAvailable,
    windowCommands,
    onActionsChange,
    onSlotHosts,
  }
  const [props] = useState(() => createComponentProps(values))
  useEffect(() => {
    flushSync(() => Object.assign(props, values))
  })
  useEffect(() => {
    alive.current = true
    const component = flushSync(() => mount(RibbonUi, { target: target.current!, props }))
    return () => {
      alive.current = false
      void unmount(component)
    }
  }, [props])
  return (
    <>
      <div style={{ display: 'contents' }} ref={target} />
      {slots && quickActions && createPortal(quickActions, slots.quickActions)}
      {slots && trailingActions && createPortal(trailingActions, slots.trailingActions)}
    </>
  )
}

export const Ribbon = memo(RibbonInner)
