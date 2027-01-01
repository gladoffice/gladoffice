<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, tick, type ComponentProps } from 'svelte'
  import type { CustomNumberingLevel } from '@gladoffice/docx-engine'
  import { formatNumber } from '@gladoffice/docx-engine'
  import { createCommandRegistry } from '@gladoffice/docs-core/commands'
  import {
    getActiveSubEditor,
    subscribeSubEditorState,
  } from '@gladoffice/docs-core/editor/active-editor'
  import { isRtlUiLang } from '@gladoffice/docs-core/editor/direction'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { homeCommandDefinitions } from '../renderer/home-commands'
  import { closeMenuOnEscape, keepDocumentFocus } from '../renderer/ribbon-focus'
  import {
    BULLET_LIBRARY,
    NUMBER_LIBRARY,
    bulletPresetLevels,
    numberPresetLevels,
    previewLevelText,
    type ListPresetKind,
  } from '../renderer/list-presets'
  import {
    LINE_SPACINGS,
    isParagraphMenu,
    paragraphGroupState,
    paragraphListActions,
    applyParagraphAttrs,
    type ParagraphGroupProps,
    type ParagraphMenu,
  } from '../renderer/paragraph-group'
  import { subscribeEditorChanges } from './subscribe-editor-changes'
  import Icon from './ParagraphIcon.svelte'
  import Palette from './RibbonColorPalette.svelte'
  import { isComposing } from '@gladoffice/ui/composing'

  let props: ParagraphGroupProps = $props()
  const t: TFunc = (key, params) => translate(props.lang, key, params)
  let root: HTMLDivElement
  let revision = $state(0)
  let disposed = false
  const target = $derived.by(() => {
    void revision
    return getActiveSubEditor() ?? props.editor
  })
  const format = $derived.by(() => {
    void revision
    return paragraphGroupState(props.editor, target)
  })
  const available = $derived.by(() => {
    void revision
    return props.hasDoc && !props.editor.isDestroyed && !target.isDestroyed
  })
  const writable = $derived.by(() => {
    void revision
    return available && props.canEdit !== false && props.editor.isEditable && target.isEditable
  })
  const bodyWritable = $derived(writable && target === props.editor)
  const showDirection = $derived(isRtlUiLang(props.lang) || format.selectionBidi)
  function canWrite(body = false) {
    const current = getActiveSubEditor() ?? props.editor
    return (
      !disposed &&
      props.hasDoc &&
      props.canEdit !== false &&
      !props.editor.isDestroyed &&
      props.editor.isEditable &&
      !current.isDestroyed &&
      current.isEditable &&
      (!body || current === props.editor)
    )
  }
  function capture() {
    const editor = props.editor,
      key = props.documentKey,
      current = getActiveSubEditor() ?? editor
    const doc = current.state.doc,
      selection = current.state.selection
    return () =>
      canWrite() &&
      props.editor === editor &&
      props.documentKey === key &&
      (getActiveSubEditor() ?? props.editor) === current &&
      current.state.doc === doc &&
      current.state.selection.eq(selection)
  }
  let session = $state.raw<{ name: ParagraphMenu; valid: () => boolean } | null>(null)
  const commands = createCommandRegistry(
    homeCommandDefinitions({
      get editor() {
        return props.editor
      },
      target: () => getActiveSubEditor() ?? props.editor,
      hasDocument: () => !disposed && props.hasDoc,
      stylesVisible: () => false,
      marksVisible: () => props.showMarks,
      showMarks: (visible) => props.onShowMarks(visible),
    }),
  )
  function execute(id: string, body = false) {
    if (id !== 'show-marks' && !canWrite(body)) return
    void commands.execute(id)
  }
  function close() {
    if (isParagraphMenu(props.dropdown)) props.setDropdown(() => null)
    session = null
  }
  function enabled(name: ParagraphMenu) {
    return ['bulletLib', 'numberLib', 'multiLib'].includes(name) ? bodyWritable : writable
  }
  function toggle(name: ParagraphMenu) {
    if (!canWrite(['bulletLib', 'numberLib', 'multiLib'].includes(name))) return
    if (props.dropdown === name) {
      close()
      return
    }
    session = { name, valid: capture() }
    props.setDropdown(() => name)
  }
  function menuValid() {
    return !!session && props.dropdown === session.name && session.valid()
  }
  function pick(action: () => void) {
    if (menuValid()) action()
    close()
  }
  const lists = paragraphListActions(
    () => props,
    () => canWrite(true) && (!session || menuValid()),
  )
  function attrs(patch: Record<string, unknown>) {
    pick(() => applyParagraphAttrs(target, patch))
  }
  function space(side: 'spaceBefore' | 'spaceAfter') {
    attrs({ [side]: format[side] > 0 ? 0 : 240, [`${side}Auto`]: null })
  }
  function launcher(name: ParagraphMenu) {
    return root.querySelector<HTMLButtonElement>(`[data-paragraph-menu="${name}"]`)
  }
  function listDialog(kind: 'bullet' | 'number' | 'multi' | 'value') {
    const button = session ? launcher(session.name) : null
    pick(() => {
      if (canWrite(true)) props.onListDialog?.(kind, button)
    })
  }
  $effect(() => {
    void revision
    void props.documentKey
    void props.editor
    void target
    void writable
    if (!isParagraphMenu(props.dropdown)) {
      session = null
      return
    }
    if (!session) session = { name: props.dropdown, valid: capture() }
    if (!session.valid()) close()
  })
  function refresh() {
    revision++
  }
  $effect(() => subscribeEditorChanges(props.editor, target, refresh))
  onMount(() => {
    const unsubscribe = subscribeSubEditorState(refresh)
    // The ribbon root closes menus on an outside press.
    return () => {
      disposed = true
      unsubscribe()
    }
  })
  async function keys(event: KeyboardEvent, name: ParagraphMenu) {
    if (
      isComposing(event) ||
      closeMenuOnEscape(event, props.dropdown === name, close, launcher(name))
    )
      return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !enabled(name)) return
    if ((event.target as HTMLElement).closest('input, [role="grid"], [role="slider"]')) return
    event.preventDefault()
    event.stopPropagation()
    if (props.dropdown !== name) {
      toggle(name)
      await tick()
    }
    const wrapper = launcher(name)?.closest('.rb-split-wrap')
    const items = [
      ...(wrapper?.querySelectorAll<HTMLButtonElement>('[data-rb-panel] button:not(:disabled)') ??
        []),
    ]
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowUp'
            ? index <= 0
              ? items.length - 1
              : index - 1
            : (index + 1) % items.length
    items[next]?.focus()
  }
  type IconKind = ComponentProps<typeof Icon>['kind']
  const galleries: {
    name: ParagraphMenu
    kind: ListPresetKind
    icon: IconKind
    label: StringKey
    title: StringKey
    recent: StringKey
    document: StringKey
    define: StringKey
    dialog: 'bullet' | 'number' | 'multi'
  }[] = [
    {
      name: 'bulletLib',
      kind: 'bullets',
      icon: 'Bullets',
      label: 'ribbonBullets',
      title: 'ribbonBulletLibTitle',
      recent: 'ribbonRecentBullets',
      document: 'ribbonDocumentBullets',
      define: 'ribbonDefineNewBullet',
      dialog: 'bullet',
    },
    {
      name: 'numberLib',
      kind: 'numbers',
      icon: 'Numbered',
      label: 'ribbonNumbering',
      title: 'ribbonNumberLibTitle',
      recent: 'ribbonRecentNumbers',
      document: 'ribbonDocumentNumbers',
      define: 'ribbonDefineNewNumber',
      dialog: 'number',
    },
    {
      name: 'multiLib',
      kind: 'multi',
      icon: 'Multilevel',
      label: 'ribbonMultilevelTip',
      title: 'ribbonListLibraryTitle',
      recent: 'ribbonRecentLists',
      document: 'ribbonDocumentLists',
      define: 'ribbonDefineNewList',
      dialog: 'multi',
    },
  ]
  const numbers = NUMBER_LIBRARY.map((n) => numberPresetLevels(n.numFmt, n.pattern))
  // Word's multilevel library loads with its gallery, not with Docs' first open
  let multilevel = $state.raw<CustomNumberingLevel[][]>([])
  $effect(() => {
    if (props.dropdown === 'multiLib' && multilevel.length === 0)
      void import('../renderer/multilevel-library').then((m) => {
        multilevel = m.MULTILEVEL_LIBRARY
      })
  })
</script>

{#snippet command(
  id: string,
  label: StringKey,
  icon: IconKind,
  active: boolean,
  disabled: boolean,
  body = false,
)}
  <button
    type="button"
    class={`rb-icon${active ? ' active' : ''}`}
    {disabled}
    data-tip={t(label)}
    aria-label={t(label)}
    aria-pressed={active}
    data-command={`home.${id}`}
    onclick={() => execute(id, body)}><Icon kind={icon} rtl={!!format.bidi} /></button
  >
{/snippet}
{#snippet preview(levels: CustomNumberingLevel[], kind: ListPresetKind)}
  {#if kind === 'bullets'}
    <span
      style:font-family={levels[0]?.font}
      style:color={levels[0]?.color ? `#${levels[0].color}` : undefined}>{levels[0]?.lvlText}</span
    >
  {:else if kind === 'numbers'}
    {#each [0, 1, 2] as k}<span class="list-gallery-preview-row"
        ><span class="list-gallery-preview-prefix"
          >{levels[0]?.lvlText.replace(
            /%1/g,
            formatNumber((levels[0].start ?? 1) + k, levels[0].numFmt),
          )}</span
        ><span class="list-gallery-preview-line"></span></span
      >{/each}
  {:else}
    {#each [0, 1, 2] as level}<span style:padding-left={`${level * 10}px`}
        >{previewLevelText(levels, level)} ———</span
      >{/each}
  {/if}
{/snippet}
{#snippet preset(levels: CustomNumberingLevel[], kind: ListPresetKind)}
  <button
    type="button"
    class={`list-gallery-card ${kind === 'multi' ? 'list-gallery-card-multi' : kind === 'bullets' ? 'list-gallery-glyph' : 'list-gallery-preview'}`}
    disabled={!bodyWritable}
    data-command={`home.${kind === 'bullets' ? 'bulletLib' : kind === 'numbers' ? 'numberLib' : 'multiLib'}`}
    onclick={() => pick(() => lists.preset(levels, kind))}>{@render preview(levels, kind)}</button
  >
{/snippet}
{#snippet section(
  title: StringKey,
  values: CustomNumberingLevel[][] | undefined,
  kind: ListPresetKind,
)}
  {#if values?.length}<div class="list-gallery-title">{t(title)}</div>
    {#each values as levels, index (index)}{@render preset(levels, kind)}{/each}{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="ribbon-group"
  data-paragraph-group=""
  bind:this={root}
  onpointerdown={(event) => keepDocumentFocus(getActiveSubEditor() ?? props.editor, event)}
  onmousedown={(event) => keepDocumentFocus(getActiveSubEditor() ?? props.editor, event)}
>
  <div class="ribbon-group-items rb-font-group">
    <div class="rb-row">
      {#each galleries as gallery (gallery.name)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="rb-split-wrap" onkeydown={(event) => keys(event, gallery.name)}>
          {#if gallery.kind !== 'multi'}
            <button
              type="button"
              class={`rb-icon${(gallery.kind === 'bullets' ? format.listBullet : format.listOrdered) ? ' active' : ''}`}
              disabled={!bodyWritable}
              data-tip={t(gallery.label)}
              aria-label={t(gallery.label)}
              aria-pressed={gallery.kind === 'bullets' ? format.listBullet : format.listOrdered}
              data-command={`home.${gallery.kind === 'bullets' ? 'bullets' : 'numbering'}`}
              onclick={() => {
                close()
                lists.toggle(gallery.kind === 'bullets' ? 'bullet' : 'ordered')
              }}><Icon kind={gallery.icon} /></button
            >
          {/if}
          <button
            type="button"
            class={gallery.kind === 'multi'
              ? 'rb-icon'
              : `rb-caret${props.dropdown === gallery.name ? ' active' : ''}`}
            disabled={!bodyWritable}
            data-tip={t(gallery.label)}
            aria-label={t(gallery.label)}
            aria-haspopup="true"
            aria-expanded={props.dropdown === gallery.name}
            data-paragraph-menu={gallery.name}
            data-command={`home.${gallery.kind === 'bullets' ? 'bullets-menu' : gallery.kind === 'numbers' ? 'numbering-menu' : 'multilevel'}`}
            onclick={() => toggle(gallery.name)}
            ><Icon kind={gallery.kind === 'multi' ? gallery.icon : 'Caret'} /></button
          >
          {#if props.dropdown === gallery.name}
            <div
              data-rb-panel=""
              class={`layout-menu list-gallery ${gallery.kind === 'multi' ? 'list-gallery-multi' : 'list-gallery-word'}`}
            >
              {@render section(
                gallery.recent,
                props.recentListPresets?.[gallery.kind],
                gallery.kind,
              )}
              <div class="list-gallery-title">{t(gallery.title)}</div>
              {#if gallery.kind !== 'multi'}<button
                  aria-pressed={!format.listBullet && !format.listOrdered}
                  type="button"
                  class={`list-gallery-card list-gallery-none${!format.listBullet && !format.listOrdered ? ' selected' : ''}`}
                  disabled={!bodyWritable}
                  onclick={() => pick(() => lists.clear())}>{t('ribbonListNone')}</button
                >{/if}
              {#if gallery.kind === 'bullets'}
                {#each BULLET_LIBRARY as glyph}<button
                    type="button"
                    class="list-gallery-card list-gallery-glyph"
                    disabled={!bodyWritable}
                    onclick={() => pick(() => lists.preset(bulletPresetLevels(glyph), 'bullets'))}
                    >{glyph}</button
                  >{/each}
              {:else if gallery.kind === 'numbers'}
                {#each numbers as levels}{@render preset(levels, 'numbers')}{/each}
              {:else}
                {#each multilevel as levels}{@render preset(levels, 'multi')}{/each}
              {/if}
              {@render section(
                gallery.document,
                props.documentListPresets?.[gallery.kind],
                gallery.kind,
              )}
              <div class="list-gallery-levels">
                <span class="list-gallery-title">{t('ribbonChangeListLevel')}</span>
                {#each Array.from({ length: 9 }, (_, index) => index) as level}<button
                    aria-pressed={(format.listBullet || format.listOrdered) &&
                      format.level === level}
                    type="button"
                    class={`list-gallery-level${format.listBullet || format.listOrdered ? '' : ' disabled'}${(format.listBullet || format.listOrdered) && format.level === level ? ' selected' : ''}`}
                    disabled={!bodyWritable || !(format.listBullet || format.listOrdered)}
                    aria-label={t('appParaOutlineLevelN', { n: String(level + 1) })}
                    onclick={() => pick(() => lists.level(level))}>{level + 1}</button
                  >{/each}
              </div>
              <button
                type="button"
                class="list-gallery-define"
                disabled={!bodyWritable}
                data-opens={`dialog.define-${gallery.dialog === 'multi' ? 'multilevel' : gallery.dialog === 'number' ? 'number-format' : 'bullet'}`}
                data-command="home.define-list"
                data-value={gallery.dialog}
                onclick={() => listDialog(gallery.dialog)}>{t(gallery.define)}…</button
              >
              {#if gallery.kind === 'numbers'}<button
                  type="button"
                  class="list-gallery-define"
                  disabled={!bodyWritable || !format.listOrdered}
                  data-opens="dialog.set-numbering-value"
                  data-command="home.set-numbering-value"
                  onclick={() => listDialog('value')}>{t('ribbonSetNumberingValue')}…</button
                >{/if}
            </div>
          {/if}
        </div>
      {/each}
      <span class="rb-mini-sep"></span>
      {@render command(
        'indent-decrease',
        'ribbonDecreaseIndent',
        'IndentDec',
        false,
        !bodyWritable,
        true,
      )}
      {@render command(
        'indent-increase',
        'ribbonIncreaseIndent',
        'IndentInc',
        false,
        !bodyWritable,
        true,
      )}
      <span class="rb-mini-sep"></span>
      {@render command('show-marks', 'ribbonShowMarks', 'Pilcrow', props.showMarks, !available)}
    </div>
    <div class="rb-row">
      {@render command(
        'align-left',
        'ribbonAlignLeftTip',
        'AlignLeft',
        format.align === 'left',
        !writable,
      )}
      {@render command(
        'align-center',
        'ribbonAlignCenterTip',
        'AlignCenter',
        format.align === 'center',
        !writable,
      )}
      {@render command(
        'align-right',
        'ribbonAlignRightTip',
        'AlignRight',
        format.align === 'right',
        !writable,
      )}
      {@render command(
        'align-justify',
        'ribbonJustifyTip',
        'AlignJustify',
        format.align === 'justify',
        !writable,
      )}
      {#if showDirection}
        <span class="rb-mini-sep"></span>
        {@render command(
          'direction-ltr',
          'ribbonDirLtrTip',
          'DirLtr',
          !format.bidi,
          !bodyWritable,
          true,
        )}
        {@render command(
          'direction-rtl',
          'ribbonDirRtlTip',
          'DirRtl',
          format.bidi,
          !bodyWritable,
          true,
        )}
      {/if}
      <span class="rb-mini-sep"></span>
      {#each [{ name: 'spacing', label: 'ribbonLineSpacing', icon: 'LineSpacing', active: !!format.lineSpacing }, { name: 'shading', label: 'ribbonParagraphShading', icon: 'Shading', active: !!format.shadingFill }, { name: 'borders', label: 'ribbonParagraphBorders', icon: 'BorderAll', active: !!format.borders }] as menu (menu.name)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="rb-split-wrap" onkeydown={(event) => keys(event, menu.name as ParagraphMenu)}>
          <button
            type="button"
            class={`rb-icon${menu.active ? ' active' : ''}`}
            disabled={!writable}
            data-tip={t(menu.label as StringKey)}
            aria-label={t(menu.label as StringKey)}
            aria-haspopup="true"
            aria-expanded={props.dropdown === menu.name}
            data-paragraph-menu={menu.name}
            data-command={`home.${menu.name}`}
            onclick={() => toggle(menu.name as ParagraphMenu)}
            ><Icon kind={menu.icon as IconKind} /><span class="rb-caret-inline"
              ><Icon kind="Caret" /></span
            ></button
          >
          {#if props.dropdown === menu.name}
            {#if menu.name === 'shading'}
              <Palette
                lang={props.lang}
                current={format.shadingFill}
                noneLabel={t('ribbonNoColor')}
                canEdit={writable}
                onPick={(hex) => attrs({ shadingFill: hex })}
              />
            {:else}
              <div
                data-rb-panel=""
                class={`spacing-menu${menu.name === 'borders' ? ' borders-menu' : ''}`}
              >
                {#if menu.name === 'spacing'}
                  {#each LINE_SPACINGS as spacing}<button
                      aria-pressed={format.lineSpacing === spacing}
                      type="button"
                      class:active={format.lineSpacing === spacing}
                      disabled={!writable}
                      onclick={() =>
                        attrs({ lineSpacing: spacing, lineRule: null, lineRawTwips: null })}
                      >{spacing.toFixed(2).replace(/0+$/, '').replace(/\.$/, '.0')}</button
                    >{/each}
                  <div class="spacing-menu-sep"></div>
                  <button
                    type="button"
                    disabled={!writable}
                    data-command="home.spaceBefore"
                    onclick={() => space('spaceBefore')}
                    >{t(
                      format.spaceBefore > 0 ? 'ribbonRemoveSpaceBefore' : 'ribbonAddSpaceBefore',
                    )}</button
                  >
                  <button
                    type="button"
                    disabled={!writable}
                    data-command="home.spaceAfter"
                    onclick={() => space('spaceAfter')}
                    >{t(
                      format.spaceAfter > 0 ? 'ribbonRemoveSpaceAfter' : 'ribbonAddSpaceAfter',
                    )}</button
                  >
                  {#if props.onParagraphDialog}<button
                      type="button"
                      disabled={!writable}
                      data-command="home.line-spacing-options"
                      onclick={() => pick(() => props.onParagraphDialog?.(launcher('spacing')))}
                      >{t('ribbonLineSpacingOptions')}</button
                    >{/if}
                {:else}
                  {#each [['ribbonBorderBottom', 'b'], ['ribbonBorderTop', 't'], ['ribbonBorderLeft', 'l'], ['ribbonBorderRight', 'r'], ['ribbonBorderBox', 'tblr'], ['ribbonNoBorders', null]] as [label, borders]}<button
                      type="button"
                      disabled={!writable}
                      data-command="home.border"
                      data-value={borders ?? 'none'}
                      onclick={() => attrs({ borders })}>{t(label as StringKey)}</button
                    >{/each}
                {/if}
              </div>
            {/if}
          {/if}
        </div>
      {/each}
    </div>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupParagraph')}</div>
</div>
