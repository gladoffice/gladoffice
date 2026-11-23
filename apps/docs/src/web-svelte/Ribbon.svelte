<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import {
    flushSync,
    mount,
    onDestroy,
    onMount,
    tick,
    unmount,
    untrack,
    type Snippet,
  } from 'svelte'
  import { openRemoveBackground } from '@gladoffice/cutout'
  import { createCommandRegistry } from '@gladoffice/docs-core/commands'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { isRtlUiLang } from '@gladoffice/docs-core/editor/direction'
  import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
  import type { RibbonActions, RibbonProps } from '../renderer/ribbon-props'
  import {
    readRibbonDensity,
    writeRibbonDensity,
    ribbonDensityShortcut,
    type RibbonDensity,
  } from '../renderer/ribbon-density'
  import { homeCommandDefinitions } from '../renderer/home-commands'
  import { createFontStepper } from '../renderer/font-step'
  import { stepFontSize as stepSizeInList } from '../renderer/font-sizes'
  import {
    createFormatPainter,
    formatPainterCommands,
    type PainterState,
  } from '../renderer/format-painter'
  import { keepDocumentFocus } from '../renderer/ribbon-focus'
  import { capturePictureTarget } from './picture-edit-target'
  import { linkHost, svgEditing } from './link-host'
  import { pickModelFile } from './model3d-pick'
  import { loadModel3dActions } from './model3d-load'
  import { FEATURE_3D } from '@gladoffice/platform/features'
  import { IS_MAC, platformShortcuts } from '@gladoffice/i18n'
  import { blobToDataUrl } from '@gladoffice/platform/base64'
  import type { Model3dCommand } from '../renderer/picture-tab-actions'
  import { createRibbonLayout } from './ribbon-layout.svelte'
  import DocumentMenu from './DocumentMenu.svelte'
  import Clipboard from './Clipboard.svelte'
  import FontGroup from './FontGroup.svelte'
  import ParagraphGroup from './ParagraphGroup.svelte'
  import StyleGallery from './StyleGallery.svelte'
  import { ribbonTabs } from './ribbon-tabs'
  import { docsDialogs } from './docs-dialogs'
  import Icon from './RibbonIcon.svelte'
  import ViewIcon from './ViewIcon.svelte'
  import { ribbonDrawers } from './ribbon-drawer'
  import Self from './Ribbon.svelte'
  import './ribbon.css'

  let props: RibbonProps & { quickActions?: Snippet; trailingActions?: Snippet } = $props()
  const id = $props.id()
  const t: TFunc = (key, values) => translate(props.lang, key, values)
  const regularTabs = [
    'home',
    'insert',
    'draw',
    'design',
    'layout',
    'references',
    'review',
    'view',
  ] as const
  type RegularTab = (typeof regularTabs)[number]
  type Tab =
    RegularTab | 'tableDesign' | 'tableLayout' | 'pictureFormat' | 'shapeFormat' | 'headerFooter'
  const labels: Record<Tab, StringKey> = {
    home: 'ribbonTabHome',
    insert: 'ribbonTabInsert',
    draw: 'ribbonTabDraw',
    design: 'ribbonTabDesign',
    layout: 'ribbonTabLayout',
    references: 'ribbonTabReferences',
    review: 'ribbonTabReview',
    view: 'ribbonTabView',
    tableDesign: 'ribbonTabTableDesign',
    tableLayout: 'ribbonTabTableLayout',
    pictureFormat: 'ribbonTabPictureFormat',
    shapeFormat: 'ribbonTabShapeFormat',
    headerFooter: 'ribbonTabHeaderFooter',
  }
  const isMac = IS_MAC
  let root: HTMLDivElement
  let body: HTMLDivElement
  let content: HTMLDivElement
  let quickHost: HTMLDivElement
  let trailingHost: HTMLDivElement
  let disposed = false
  let tab = $state<Tab>('home')
  let density = $state<RibbonDensity>(
    untrack(() => (props.drawOnly ? 'full' : readRibbonDensity())),
  )
  let internalDropdown = $state<string | null>(null)
  let penColor = $state<string | null>('FF0000')
  let penHighlight = $state('yellow')
  let painter = $state.raw<PainterState | null>(null)
  let editorRevision = $state(0)
  let lastRegular: RegularTab = 'home'
  let pressHistory: RibbonDensity[] = []
  let fontStepper: ReturnType<typeof createFontStepper> | null = null
  let painterControl: ReturnType<typeof createFormatPainter> | null = null
  let pictureSession = $state.raw<ReturnType<typeof capturePictureTarget> | null>(null)
  let pictureDialog = $state<'crop' | null>(null)
  let pictureAbort: AbortController | null = null
  // The controller's editor getter also tracks transactions, including dialog focus.
  // Ownership effects must react only to actual editor or document replacements.
  const ownerIdentity = $derived(props.editor)
  const documentIdentity = $derived(props.documentKey)
  const fs = $derived(props.formatState)
  const active = $derived(props.active !== false)
  const loaded = $derived.by(() => {
    void editorRevision
    return active && props.hasDoc && !props.editor.isDestroyed
  })
  const target = $derived(fs.sub ?? props.editor)
  const canEdit = $derived.by(() => {
    void editorRevision
    return (
      loaded &&
      fs.editable &&
      !props.readMode &&
      !props.isProtected &&
      !target.isDestroyed &&
      target.isEditable &&
      props.editor.isEditable
    )
  })
  const dropdown = $derived(props.dropdown === undefined ? internalDropdown : props.dropdown)
  const inImage = $derived(!fs.sub && fs.imageSelected)
  const tabs = $derived<Tab[]>([
    ...regularTabs,
    ...(fs.inTable ? (['tableDesign', 'tableLayout'] as const) : []),
    ...(inImage ? (['pictureFormat'] as const) : []),
    ...(fs.textboxSelected ? (['shapeFormat'] as const) : []),
    ...(props.hfEditing ? (['headerFooter'] as const) : []),
  ])
  const sectionContentWidthPx = $derived(
    props.section
      ? Math.max(
          1,
          (props.section.pageWidth - props.section.marginLeft - props.section.marginRight) / 15,
        )
      : 624,
  )
  const maxRowHeightTwips = $derived(
    props.section
      ? Math.max(1, props.section.pageHeight - props.section.marginTop - props.section.marginBottom)
      : 13200,
  )
  const layout = createRibbonLayout({
    id,
    root: () => root,
    body: () => body,
    content: () => content,
    tab: () => tab,
    density: () => density,
    language: () => props.lang,
    label: (node) => t(node.hasAttribute('data-font-group') ? 'ribbonFontFamilyTip' : labels[tab]),
    closeDropdown: () => setDropdown(() => null),
    hasDropdown: () => dropdown !== null,
  })

  // Every tab but Home loads on its first use; until it is in, the body keeps the height
  // it had, and the tab strip stays as it is (editors.md, Docs, First open).
  const Insert = $derived(ribbonTabs.insert.component)
  const Draw = $derived(ribbonTabs.draw.component)
  const Design = $derived(ribbonTabs.design.component)
  const Layout = $derived(ribbonTabs.layout.component)
  const References = $derived(ribbonTabs.references.component)
  const Review = $derived(ribbonTabs.review.component)
  const View = $derived(ribbonTabs.view.component)
  const HeaderFooterTools = $derived(ribbonTabs.headerFooter.component)
  const TableDesign = $derived(ribbonTabs.tableDesign.component)
  const TableLayout = $derived(ribbonTabs.tableLayout.component)
  const PictureTab = $derived(ribbonTabs.pictureFormat.component)
  const ShapeFormatTab = $derived(ribbonTabs.shapeFormat.component)
  const tabLoading = $derived(tab !== 'home' && !ribbonTabs[tab].component)
  let loadingHeight = $state(0)
  $effect.pre(() => {
    const part = tab === 'home' ? null : ribbonTabs[tab]
    if (!part || part.component) return
    untrack(() => {
      // the height of the tab shown before, kept while this one loads
      loadingHeight = body?.offsetHeight ?? 0
      part.load().catch(report)
    })
  })

  function setDropdown(update: (previous: string | null) => string | null) {
    if (disposed) return
    const next = update(dropdown)
    if (next === dropdown) return
    if (props.dropdown === undefined) internalDropdown = next
    props.onDropdownChange?.(next)
  }
  function report(error: unknown) {
    props.onError?.(error)
  }
  function chooseTab(next: Tab) {
    if ((regularTabs as readonly string[]).includes(next)) lastRegular = next as RegularTab
    tab = next
    setDropdown(() => null)
    layout.close()
  }
  function setDensity(next: RibbonDensity) {
    density = next
    writeRibbonDensity(next)
    if (next === 'collapsed') {
      setDropdown(() => null)
      layout.close()
    }
  }
  function toggleDensity() {
    setDensity(density === 'collapsed' ? 'full' : 'collapsed')
  }
  function pressTab(next: Tab) {
    pressHistory = [...pressHistory.slice(-1), density]
    if (density === 'collapsed' || tab === next) toggleDensity()
    chooseTab(next)
  }
  function doubleTab(event: MouseEvent) {
    if (!(event.target as Element).closest('[data-ribbon-tab]')) return
    const before = pressHistory[0] ?? density
    pressHistory = []
    setDensity(before === 'collapsed' ? 'full' : 'collapsed')
  }
  function tabTip(selected: boolean) {
    // Word's keys (ribbon-density.ts): ⌥⌘R and ⌥⌘K on a Mac, Ctrl+F1 and Ctrl+Alt+K elsewhere
    const collapse = platformShortcuts(isMac ? '⌥⌘R' : 'Ctrl+F1', props.lang)
    const compact = platformShortcuts('⌥⌘K', props.lang)
    if (density === 'collapsed') return `${t('ribbonExpand')} (${collapse})`
    if (!selected) return undefined
    return density === 'compact'
      ? `${t('ribbonExpandFull')} (${compact})`
      : `${t('ribbonCollapse')} (${collapse}) · ${t('ribbonCompact')} (${compact})`
  }
  function tabKey(event: KeyboardEvent) {
    if (event.isComposing || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-ribbon-tab]')
    if (!button) return
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-ribbon-tab]')]
    let next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : buttons.indexOf(button) +
            ((event.key === 'ArrowRight') !== isRtlUiLang(props.lang) ? 1 : -1)
    next = (next + buttons.length) % buttons.length
    event.preventDefault()
    buttons[next].focus()
  }
  // Browsers leave a partly visible focused tab where it is; on a phone the strip
  // must bring the whole tab into its scroller, in LTR and RTL. Only keyboard focus:
  // scrolling under a pressed mouse button would move the tab away from the click.
  function revealTab(event: FocusEvent) {
    const button = (event.target as Element).closest<HTMLElement>('[data-ribbon-tab]')
    if (button?.matches(':focus-visible'))
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const homeCommands = $derived(
    createCommandRegistry(
      homeCommandDefinitions({
        editor: props.editor,
        target: () => target,
        hasDocument: () => loaded,
        find: () => props.onFind?.(),
        replace: () => {
          if (canEdit) props.onReplace?.()
        },
        stylesVisible: () => !!props.showStylesPane,
        showStyles: (visible) => props.onShowStylesPane?.(visible),
        marksVisible: () => props.showMarks,
        showMarks: (visible) => props.onShowMarks(visible),
      }),
    ),
  )
  function editing(command: 'find' | 'replace' | 'select-all') {
    if (!loaded || (command === 'replace' && !canEdit)) return
    void homeCommands.execute(command).catch(report)
  }
  function applyFontStep(change: (base: number) => number) {
    if (!canEdit || disposed) return
    setDropdown(() => null)
    fontStepper?.step(change)
  }
  const actions: RibbonActions = {
    removeBackground: () => openPictureDialog('cutout'),
    editPicture: () => openPictureDialog('edit'),
    ...(linkHost.openLinked
      ? {
          editPictureInTab: () => {
            const session = capturePicture()
            if (!session.canApply()) return
            void openPictureInTab(session)
              .catch(report)
              .finally(() => {
                if (pictureSession === session) closePictureDialog()
              })
          },
        }
      : {}),
    // Edit in the SVG Vector editor (docs-insert-ui.md, SVG pictures)
    ...(svgEditing()
      ? {
          editSvgInTab: () => {
            const session = capturePicture()
            if (!session.canApply() || !session.svg) return
            void openSvgInTab(session)
              .catch(report)
              .finally(() => {
                if (pictureSession === session) closePictureDialog()
              })
          },
        }
      : {}),
    stepFontSize: (direction) =>
      applyFontStep((base) => stepSizeInList(base, direction, props.lang)),
    nudgeFontSize: (direction) =>
      applyFontStep((base) => Math.max(1, Math.min(1638, Math.round(base) + direction))),
  }
  $effect(() => {
    const notify = props.onActionsChange
    notify?.(actions)
    return () => notify?.(null)
  })
  $effect(() => {
    const notify = props.onSlotHosts
    if (quickHost && trailingHost) {
      notify?.({ quickActions: quickHost, trailingActions: trailingHost })
      return () => notify?.(null)
    }
  })
  $effect(() => {
    const owner = props.editor
    const key = props.documentKey
    void canEdit
    const stepper = createFontStepper({
      target: () => target,
      canEdit: () => !disposed && canEdit && props.editor === owner && props.documentKey === key,
      size: () => fs.fontSizePt,
    })
    fontStepper = stepper
    return () => {
      stepper.dispose()
      if (fontStepper === stepper) fontStepper = null
    }
  })
  $effect(() => {
    const owner = ownerIdentity
    const key = documentIdentity
    const control = createFormatPainter({
      editor: owner,
      source: () => ({
        canEdit,
        sub: fs.sub,
        styles: props.styles,
        docDefaults: props.docDefaults,
      }),
      canEdit: () =>
        !disposed &&
        canEdit &&
        props.editor === owner &&
        props.documentKey === key &&
        !fs.sub &&
        !getActiveSubEditor(),
      changed: (value) => {
        painter = value
      },
    })
    painterControl = control
    const commands = createCommandRegistry(formatPainterCommands(control, isMac))
    const keydown = (event: KeyboardEvent) => {
      if (!active || owner.isDestroyed) return
      const focused = document.activeElement
      void commands
        .dispatchShortcut(event, {
          inEditor: !focused || focused === document.body || owner.view.dom.contains(focused),
        })
        .catch(report)
    }
    window.addEventListener('keydown', keydown)
    return () => {
      window.removeEventListener('keydown', keydown)
      control.dispose()
      if (painterControl === control) painterControl = null
    }
  })
  $effect(() => {
    void canEdit
    void fs.sub
    untrack(() => painterControl?.refresh())
  })
  $effect(() => {
    const owner = props.editor
    const current = target
    const changed = () => {
      editorRevision++
    }
    owner.on('transaction', changed).on('update', changed).on('destroy', changed)
    if (current !== owner)
      current.on('transaction', changed).on('update', changed).on('destroy', changed)
    return () => {
      owner.off('transaction', changed).off('update', changed).off('destroy', changed)
      if (current !== owner)
        current.off('transaction', changed).off('update', changed).off('destroy', changed)
    }
  })
  let wasInTable = false
  let wasInImage = false
  let wasInShape = false
  let wasInHf = false
  $effect(() => {
    const table = fs.inTable
    const image = inImage
    const shape = fs.textboxSelected
    const hf = props.hfEditing !== null
    untrack(() => {
      if (!table && wasInTable) {
        setDropdown(() => null)
        if (tab === 'tableDesign' || tab === 'tableLayout') chooseTab(lastRegular)
      }
      if (hf && !wasInHf) chooseTab('headerFooter')
      else if (!hf && wasInHf && tab === 'headerFooter') chooseTab(lastRegular)
      if (image && !wasInImage) chooseTab('pictureFormat')
      else if (!image && wasInImage) {
        closePictureDialog()
        if (tab === 'pictureFormat') chooseTab(lastRegular)
      }
      if (shape && !wasInShape) chooseTab('shapeFormat')
      else if (!shape && wasInShape && tab === 'shapeFormat') chooseTab(lastRegular)
      wasInTable = table
      wasInImage = image
      wasInShape = shape
      wasInHf = hf
    })
  })
  let lastRequest: { tab: string; nonce: number } | null = null
  $effect(() => {
    const request = props.tabRequest
    if (!request || (request.tab === lastRequest?.tab && request.nonce === lastRequest?.nonce))
      return
    lastRequest = { tab: request.tab, nonce: request.nonce }
    if (Object.hasOwn(labels, request.tab)) untrack(() => chooseTab(request.tab as Tab))
  })
  $effect(() => {
    if (tab !== 'draw' && props.inkTool !== 'select') props.onInkTool('select')
  })
  $effect(() => {
    void ownerIdentity
    void documentIdentity
    untrack(() => {
      setDropdown(() => null)
      layout.close()
      closePictureDialog()
    })
  })
  $effect(() => {
    if (!active)
      untrack(() => {
        setDropdown(() => null)
        layout.close()
        closePictureDialog()
      })
  })
  function closePictureDialog() {
    pictureAbort?.abort()
    pictureAbort = null
    pictureSession?.dispose()
    pictureSession = null
    pictureDialog = null
  }
  function cancelPictureDialog() {
    const session = pictureSession
    const view = session?.canApply() ? session.editor.view : null
    // the picture stays selected: the dialog's focus return to the document lets the
    // browser collapse the selection, so it is put back once the dialog has closed
    const bookmark = view?.state.selection.getBookmark()
    const doc = view?.state.doc
    closePictureDialog()
    if (!view || !bookmark) return
    void tick().then(() => {
      if (view.isDestroyed || view.state.doc !== doc) return
      view.dispatch(view.state.tr.setSelection(bookmark.resolve(view.state.doc)))
      view.focus()
    })
  }
  $effect(() => {
    if (!canEdit) untrack(closePictureDialog)
  })
  function capturePicture() {
    closePictureDialog()
    const owner = props.editor
    const key = props.documentKey
    const session = capturePictureTarget(owner, {
      canEdit: () => !disposed && canEdit && props.documentKey === key,
      currentEditor: () => props.editor,
    })
    pictureSession = session
    return session
  }
  function openPictureDialog(kind: 'crop' | 'cutout' | 'edit') {
    const session = capturePicture()
    if (!session.canApply() || !session.dataUrl) return
    if (kind === 'crop') {
      pictureDialog = kind
      return
    }
    // WebKit leaves focus in the editor on a button click, and the dialog gives focus back
    // to where it was: in the editor that puts a caret and drops the picture's selection, so
    // the result could not apply. The editor view takes focus back after the dialog.
    const active = document.activeElement
    if (active instanceof HTMLElement && session.editor.view.dom.contains(active)) active.blur()
    const closed = new AbortController()
    pictureAbort = closed
    const options = { src: session.dataUrl, lang: () => props.lang, signal: closed.signal }
    // the modal's Open in a new tab (docs/spec/image-editor.md, Linked tab)
    const linked = linkHost.openLinked
    const position = session.editor.state.selection.from
    const edited =
      kind === 'edit'
        ? import('@gladoffice/image-editor')
            .then(({ openImageEditor }) =>
              openImageEditor(
                linked ? { ...options, openInTab: t('ribbonOpenInNewTab') } : options,
              ),
            )
            .then(async (result) => {
              if (!result?.newTab) return result && { dataUrl: await blobToDataUrl(result.blob) }
              await openPictureInTab(session, position, result)
              return null
            })
        : openRemoveBackground(options)
    void edited
      .then(async (result) => {
        if (closed.signal.aborted) return
        if (result) await session.apply(result.dataUrl)
        if (pictureSession === session) cancelPictureDialog()
      })
      .catch(report)
  }
  /** Edit picture in a new tab: the selected picture, or the modal's (`from`) */
  async function openPictureInTab(
    session = capturePicture(),
    position = session.editor.state.selection.from,
    from?: { blob: Blob; unsaved?: boolean },
  ) {
    const openLinked = linkHost.openLinked
    if (!openLinked || !session.dataUrl) return
    const key = props.documentKey
    const { openLinkedPicture } = await import('./linked-picture')
    await openLinkedPicture({
      openLinked,
      editor: session.editor,
      position,
      src: session.dataUrl,
      name: t('ribbonPicture'),
      canEdit: () => !disposed && canEdit && props.documentKey === key,
      ...(from ? { from } : {}),
    })
  }
  /** Edit in the SVG Vector editor: the selected SVG picture's own file in a linked tab */
  async function openSvgInTab(session: ReturnType<typeof capturePicture>) {
    const openLinked = linkHost.openLinked
    if (!openLinked || !session.svg) return
    const key = props.documentKey
    const position = session.editor.state.selection.from
    const { openLinkedSvgPicture } = await import('./linked-picture')
    await openLinkedSvgPicture({
      openLinked,
      editor: session.editor,
      position,
      svg: session.svg,
      name: t('ribbonPicture'),
      canEdit: () => !disposed && canEdit && props.documentKey === key,
    })
  }
  /** a 3D picture's command (docs/spec/docs-model3d.md, Editor); the 3D code loads now */
  function model3dCommand(command: Model3dCommand) {
    // making or editing 3D content only with the 3D switch on (scene3d.md, Feature switch)
    if (!FEATURE_3D && (command === 'replace' || command === 'edit')) return
    const editor = props.editor
    const key = props.documentKey
    const pos = editor.state.selection.from
    // Replace model's picker opens in the click itself
    const file = command === 'replace' ? pickModelFile() : undefined
    void loadModel3dActions()
      .then(({ runModel3dCommand }) =>
        runModel3dCommand(command, {
          editor,
          pos,
          canEdit: () => !disposed && canEdit && props.documentKey === key && !editor.isDestroyed,
          ...(linkHost.openLinked ? { openLinked: linkHost.openLinked } : {}),
          ...(file ? { file } : {}),
          report,
        }),
      )
      .catch(report)
  }
  async function applyPicture(dataUrl: string) {
    const session = pictureSession
    if (session && (await session.apply(dataUrl)) && pictureSession === session)
      closePictureDialog()
  }
  async function replacePicture() {
    const session = capturePicture()
    if (!session.canApply()) return
    try {
      const picked = await props.pickImage()
      if (picked) await session.apply(`data:${picked.mime};base64,${picked.base64}`)
    } catch (error) {
      if (!disposed && pictureSession === session) report(error)
    } finally {
      session.dispose()
      if (pictureSession === session) pictureSession = null
    }
  }
  function ai(kind: 'open' | 'summarize' | 'polish' | 'tidy') {
    if (!active || !props.aiAvailable || disposed) return
    if (kind === 'open') {
      props.onToggleAi()
      return
    }
    if (!loaded || fs.docEmpty || (kind !== 'summarize' && !canEdit)) return
    props.onAiPreset(
      kind === 'polish' && !target.state.selection.empty ? 'docs.polish-selection' : `docs.${kind}`,
    )
  }
  onMount(() => {
    if (props.drawOnly) return
    // command search draws a tab not shown as this ribbon draws it (ribbon-drawer.ts)
    ribbonDrawers.set(root, (name, target, lang) => {
      const copy = mount(Self, {
        target,
        props: {
          ...props,
          ...(lang ? { lang: lang as typeof props.lang } : {}),
          drawOnly: true,
          tabRequest: { tab: name, nonce: 1 },
          dropdown: undefined,
          onDropdownChange: undefined,
          onActionsChange: undefined,
          onSlotHosts: undefined,
          quickActions: undefined,
          trailingActions: undefined,
          onInkTool: () => {},
        },
      })
      flushSync()
      return () => void unmount(copy)
    })
    const keydown = (event: KeyboardEvent) => {
      if (!active) return
      const shortcut = ribbonDensityShortcut(event, isMac)
      if (shortcut) {
        event.preventDefault()
        if (shortcut === 'collapse') toggleDensity()
        else setDensity(density === 'compact' ? 'full' : 'compact')
        return
      }
      // ProseMirror prevents every Escape it receives, so one from the document still closes
      const fromDocument = event.target instanceof Element && !!event.target.closest('.ProseMirror')
      if (event.key !== 'Escape' || event.isComposing || !dropdown) return
      if (event.defaultPrevented && !fromDocument) return
      const trigger = root.querySelector<HTMLButtonElement>(
        '[aria-expanded="true"]:not([data-ribbon-fold])',
      )
      event.preventDefault()
      setDropdown(() => null)
      trigger?.focus({ preventScroll: true })
    }
    const pointer = (event: PointerEvent) => {
      if (!dropdown) return
      const node = event.target as Node
      const inside = [...root.querySelectorAll<HTMLElement>('[data-rb-panel]')].some(
        (panel) => panel.contains(node) || panel.parentElement?.contains(node),
      )
      if (!inside) setDropdown(() => null)
    }
    const blur = () => setDropdown(() => null)
    document.addEventListener('pointerdown', pointer, true)
    window.addEventListener('keydown', keydown)
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('pointerdown', pointer, true)
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('blur', blur)
    }
  })
  onDestroy(() => {
    disposed = true
    closePictureDialog()
  })
  // loads when it first opens (editors.md, Docs, First open)
  const CropDialog = $derived(docsDialogs.crop.component)
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={root}
  class="ribbon docs-ribbon ribbon-collapsible"
  class:ribbon-collapsed={density === 'collapsed'}
  class:ribbon-compact={density === 'compact' || layout.autoCompact}
  class:docs-ribbon-has-folds={layout.folded.length > 0}
  data-density={density}
  data-auto-compact={layout.autoCompact}
  dir={isRtlUiLang(props.lang) ? 'rtl' : 'ltr'}
  onpointerdown={(event) => keepDocumentFocus(target, event)}
  onmousedown={(event) => keepDocumentFocus(target, event)}
>
  <div class="ribbon-tabs gladoffice-file-row">
    <DocumentMenu
      commands={props.documentCommands}
      lang={props.lang}
      canSave={loaded}
      onOpen={props.onOpen}
      onSave={props.onSave}
      onSaveAs={props.onSaveAs}
      onError={report}
    />
    <div class="docs-ribbon-slot" bind:this={quickHost}>{@render props.quickActions?.()}</div>
    <div
      class="docs-ribbon-tab-list"
      role="tablist"
      tabindex="-1"
      aria-label={t(labels[tab])}
      ondblclick={doubleTab}
      onkeydown={tabKey}
      onfocusin={revealTab}
    >
      {#each tabs as name (name)}
        <button
          role="tab"
          class="ribbon-tab gladoffice-ribbon-tab"
          class:active={tab === name && density !== 'collapsed'}
          data-ribbon-tab={name}
          aria-selected={tab === name}
          aria-controls={`${id}-body`}
          tabindex={tab === name ? 0 : -1}
          data-tip={tabTip(tab === name)}
          onclick={() => pressTab(name)}>{t(labels[name])}</button
        >
      {/each}
    </div>
    <div class="docs-ribbon-slot docs-ribbon-slot-trailing" bind:this={trailingHost}>
      {@render props.trailingActions?.()}
    </div>
  </div>
  <div
    bind:this={body}
    class="ribbon-body"
    data-ribbon-body=""
    id={`${id}-body`}
    role="tabpanel"
    aria-label={t(labels[tab])}
    hidden={density === 'collapsed'}
    aria-busy={tabLoading || undefined}
    style:min-height={tabLoading && loadingHeight ? `${loadingHeight}px` : undefined}
  >
    <div bind:this={content} class="docs-ribbon-content">
      {#if tab === 'home'}
        {#if props.aiAvailable}
          <div class="ribbon-group gladoffice-ai">
            <div class="ribbon-group-items">
              <button
                class="rb-big ai-entry"
                disabled={!active}
                data-command="home.ai-open"
                aria-label={t('ribbonAiPanel')}
                data-tip={t('aiOpenAssistant')}
                onclick={() => ai('open')}
                ><span class="rb-big-icon"><ViewIcon kind="AiPanel" /></span><span
                  >{t('ribbonAiPanel')}</span
                ></button
              >
              {#each [['summarize', 'aiSummarizeBtn'], ['polish', 'aiPolishBtn'], ['tidy', 'aiTidyBtn']] as [kind, key]}
                <button
                  class="rb-big ai-entry"
                  disabled={!loaded || fs.docEmpty || (kind !== 'summarize' && !canEdit)}
                  data-command={`home.ai-${kind}`}
                  aria-label={t(key as StringKey)}
                  data-tip={t(key as StringKey)}
                  onclick={() => ai(kind as 'summarize' | 'polish' | 'tidy')}
                  ><span class="rb-big-icon"><ViewIcon kind="AiPanel" /></span><span
                    >{t(key as StringKey)}</span
                  ></button
                >
              {/each}
            </div>
            <div class="ribbon-group-label">{t('ribbonAiPanel')}</div>
          </div>
          <div class="ribbon-sep"></div>
        {/if}
        <div class="ribbon-group">
          <Clipboard
            editor={target}
            lang={props.lang}
            hasDoc={loaded}
            {canEdit}
            {painter}
            painterAllowed={!fs.sub}
            onPainterClick={() => painterControl?.click()}
            onPainterDoubleClick={() => painterControl?.doubleClick()}
            open={dropdown === 'paste'}
            onOpen={(open) => setDropdown(() => (open ? 'paste' : null))}
            onPasteDefaults={props.onPasteDefaults}
          />
        </div>
        <div class="ribbon-sep"></div>
        <FontGroup
          {...props}
          activeEditor={target}
          {fs}
          hasDoc={loaded}
          {canEdit}
          readOnly={props.readMode}
          {dropdown}
          {setDropdown}
          stepFontSize={actions.stepFontSize}
          {penColor}
          onPenColorChange={(value) => (penColor = value)}
          {penHighlight}
          onPenHighlightChange={(value) => (penHighlight = value)}
        />
        <div class="ribbon-sep"></div>
        <ParagraphGroup {...props} hasDoc={loaded} {canEdit} {dropdown} {setDropdown} />
        <div class="ribbon-sep"></div>
        <div class="ribbon-group ribbon-group-styles">
          <StyleGallery
            {...props}
            {fs}
            {canEdit}
            hasDoc={loaded}
            commands={homeCommands}
            open={dropdown === 'styleGallery'}
            onOpen={(open) => setDropdown(() => (open ? 'styleGallery' : null))}
          />
        </div>
        <div class="ribbon-sep"></div>
        <div class="ribbon-group">
          <div class="ribbon-group-items rb-col rb-editing">
            <button
              class="rb-small"
              disabled={!loaded || !props.onFind}
              data-tip={t('ribbonFindTip')}
              data-command="home.find"
              aria-label={t('ribbonFind')}
              onclick={() => editing('find')}><Icon kind="find" />{t('ribbonFind')}</button
            >
            <button
              class="rb-small"
              disabled={!canEdit || !props.onReplace}
              data-tip={t('ribbonReplaceTip')}
              data-command="home.replace"
              aria-label={t('ribbonReplace')}
              onclick={() => editing('replace')}><Icon kind="replace" />{t('ribbonReplace')}</button
            >
            <button
              class="rb-small"
              disabled={!loaded}
              data-tip={t('ribbonSelectAllTip')}
              data-command="home.select-all"
              aria-label={t('ribbonSelectAll')}
              onclick={() => editing('select-all')}
              ><Icon kind="select-all" />{t('ribbonSelectAll')}</button
            >
          </div>
          <div class="ribbon-group-label">{t('ribbonGroupEditing')}</div>
        </div>
      {:else if tab === 'insert' && Insert}
        <Insert
          {...props}
          hasDoc={loaded}
          readOnly={props.readMode}
          {dropdown}
          {setDropdown}
          onTableInserted={() => chooseTab('tableDesign')}
        />
      {:else if tab === 'draw' && Draw}
        <Draw
          lang={props.lang}
          hasDoc={canEdit}
          tool={props.inkTool}
          onTool={props.onInkTool}
          pen={props.inkPen}
          onPen={props.onInkPen}
          highlighter={props.inkHighlighter}
          onHighlighter={props.onInkHighlighter}
          annotationCount={props.inkCount}
          onClearAll={props.onInkClearAll}
        />
      {:else if tab === 'design' && Design}
        <Design {...props} hasDoc={canEdit} {dropdown} {setDropdown} />
      {:else if tab === 'layout' && Layout}
        <Layout {...props} hasDoc={canEdit} {dropdown} {setDropdown} />
      {:else if tab === 'references' && References}
        <References
          {...props}
          activeEditor={target}
          hasDoc={loaded}
          {canEdit}
          readOnly={props.readMode}
          {dropdown}
          {setDropdown}
        />
      {:else if tab === 'review' && Review}
        <Review
          {...props}
          hasDoc={loaded}
          aiAvailable={active && props.aiAvailable}
          readOnly={props.readMode}
          {dropdown}
          {setDropdown}
        />
      {:else if tab === 'view' && View}
        <View {...props} hasDoc={loaded} aiAvailable={active && props.aiAvailable} />
      {:else if tab === 'headerFooter' && props.hfEditing && HeaderFooterTools}
        <HeaderFooterTools
          lang={props.lang}
          info={props.hfEditing}
          {canEdit}
          {dropdown}
          {setDropdown}
          onAction={props.onHfAction}
        />
      {:else if tab === 'tableDesign' && fs.inTable && TableDesign}
        <TableDesign
          {...props}
          {canEdit}
          {dropdown}
          {setDropdown}
          documentKey={props.documentKey}
        />
      {:else if tab === 'tableLayout' && fs.inTable && TableLayout}
        <TableLayout
          {...props}
          {canEdit}
          {dropdown}
          {setDropdown}
          documentKey={props.documentKey}
          {sectionContentWidthPx}
          {maxRowHeightTwips}
          tableGridlines={props.tableGridlines ?? false}
          onToggleTableGridlines={() => props.onToggleTableGridlines?.()}
        />
      {:else if tab === 'pictureFormat' && inImage && PictureTab}
        <PictureTab
          {...props}
          mainEditor={props.editor}
          {canEdit}
          {sectionContentWidthPx}
          onOpenPictureDialog={openPictureDialog}
          onReplacePicture={() => void replacePicture()}
          onModel3d={model3dCommand}
          canEditModel3dInTab={FEATURE_3D && !!linkHost.openLinked}
        />
      {:else if tab === 'shapeFormat' && fs.textboxSelected && ShapeFormatTab}
        <ShapeFormatTab {...props} mainEditor={props.editor} {canEdit} />
      {/if}
    </div>
    <div class="docs-ribbon-folds">
      {#each layout.folded as group (group.key)}
        <button
          class="docs-ribbon-fold-button"
          data-ribbon-fold={group.key}
          aria-controls={group.node.id}
          aria-expanded={layout.open?.key === group.key}
          aria-label={group.label}
          onclick={(event) => void layout.toggle(group, event.currentTarget, event.detail === 0)}
          ><span>{group.label}</span><Icon kind="fold" /></button
        >
      {/each}
    </div>
  </div>
</div>
{#if pictureDialog && pictureSession?.dataUrl}
  {#if docsDialogs.crop.need(report) && CropDialog}<CropDialog
      dataUrl={pictureSession.dataUrl}
      lang={props.lang}
      {canEdit}
      documentKey={props.documentKey}
      canApply={pictureSession.canApply}
      returnFocus={pictureSession.editor.view.dom}
      onApply={applyPicture}
      onCancel={cancelPictureDialog}
    />{/if}
{/if}
