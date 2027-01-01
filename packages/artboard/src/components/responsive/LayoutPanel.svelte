<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The Layout popover of a website's element (docs/spec/editors.md, Auto layout and
   * breakpoints): auto layout of a group, sizing in an auto-layout parent, constraints of
   * an absolute element and, at tablet or phone, what that breakpoint changes.
   */
  import { ArrowDown, ArrowRight, ChevronLeft, ChevronRight, RotateCcw } from 'lucide'
  import type {
    AutoLayout,
    CanvasElement,
    GroupElement,
    HConstraint,
    Insets,
    LayoutChild,
    LayoutOverride,
    Sizing,
    TextAlign,
    TextElement,
    VConstraint,
  } from '../../types'
  import { effectiveElement, overrideAt } from '../../layout/breakpoints'
  import { isRtlDocument } from '../../layout/direction'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Switch from '../ui/Switch.svelte'
  import {
    autoLayoutOf,
    overriddenFields,
    parentOf,
    ctaBarOf,
    pinOf,
    pinPatch,
    switchValue,
    type FieldPath,
  } from './ops'
  import {
    hideAt,
    moveInLayout,
    resetLayoutElement,
    resetLayoutField,
    stickyCallToAction,
    toggleAutoLayout,
    writeLayout,
  } from './actions'
  import { preview } from './preview.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  let { el }: { el: CanvasElement } = $props()

  const bp = $derived(preview.bp)
  const eff = $derived(effectiveElement(el, bp))
  const hit = $derived(parentOf(editor.page, el.id))
  const parentAuto = $derived(hit ? autoLayoutOf(hit.parent, bp) : undefined)
  const al = $derived(el.type === 'group' ? (eff as GroupElement).autoLayout : undefined)
  const own = $derived(bp === 'desktop' ? new Set<FieldPath>() : overriddenFields(el, bp))
  const absolute = $derived(!parentAuto || !!eff.layout?.absolute)
  const width = $derived<Sizing>(eff.layout?.width ?? 'fixed')
  const height = $derived<Sizing | 'ratio'>(
    eff.layout?.height ?? (el.type === 'text' ? 'hug' : 'fixed'),
  )
  const hiddenHere = $derived(bp !== 'desktop' && !!el.responsive?.[bp]?.hidden)
  const canHug = $derived(el.type === 'text' || el.type === 'group')

  let perSide = $state(false)
  $effect(() => {
    const p = al?.padding
    if (p && !(p.t === p.r && p.r === p.b && p.b === p.l)) perSide = true
  })

  /** Segmented options with their coverage ids, as `data-command` (docs/testing/coverage.md) */
  const withCommands = <T extends string>(
    options: { value: T; label: string; title?: string }[],
    commands: Partial<Record<T, string>>,
  ) => options.map((o) => ({ ...o, command: commands[o.value] }))

  const setAl = (patch: Partial<AutoLayout>) => writeLayout(el.id, { autoLayout: patch })
  const setLayout = (patch: Partial<LayoutChild>) => writeLayout(el.id, { layout: patch })
  /** the mobile patterns' fields (auto-layout.md, Mobile patterns) */
  const pattern = $derived(bp === 'desktop' ? {} : overrideAt(el.responsive, bp))
  const writePattern = (patch: LayoutOverride) => writeLayout(el.id, patch)
  // 0 is the picture's own: it turns off a ratio the breakpoint would inherit
  const RATIOS: { value: string; label: string; ratio: number }[] = [
    { value: 'original', label: 'Original', ratio: 0 },
    { value: '4:5', label: '4:5', ratio: 4 / 5 },
    { value: '1:1', label: '1:1', ratio: 1 },
    { value: '16:9', label: '16:9', ratio: 16 / 9 },
  ]
  const ratioValue = $derived.by(() => {
    const r = eff.layout?.ratio
    return RATIOS.find((x) => r && Math.abs(x.ratio - r) < 0.01)?.value ?? 'original'
  })
  const isCta = $derived(ctaBarOf(editor.page) === el.id)

  // ── the 3 × 3 alignment grid: main axis across for a row, down for a column
  const STEPS = ['start', 'center', 'end'] as const
  const mainIdx = $derived(al ? STEPS.indexOf(al.justify as (typeof STEPS)[number]) : -1)
  const crossIdx = $derived(al ? STEPS.indexOf(al.align as (typeof STEPS)[number]) : -1)
  const cells = $derived(
    [0, 1, 2].flatMap((r) =>
      [0, 1, 2].map((c) => {
        const [main, cross] = al?.direction === 'column' ? [r, c] : [c, r]
        return { r, c, main, cross }
      }),
    ),
  )
  const isOn = (main: number, cross: number) =>
    (mainIdx < 0 || mainIdx === main) && (crossIdx < 0 || crossIdx === cross)
  const choose = (main: number, cross: number) => {
    if (!al) return
    const patch: Partial<AutoLayout> = {}
    if (al.justify !== 'space-between') patch.justify = STEPS[main]
    if (al.align !== 'stretch') patch.align = STEPS[cross]
    setAl(patch)
  }
  let grid = $state<HTMLDivElement>()
  /** arrows move the choice through the grid (a radio group) */
  const onGridKey = (e: KeyboardEvent, r: number, c: number) => {
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]
    if (!d) return
    e.preventDefault()
    e.stopPropagation()
    const nr = Math.min(2, Math.max(0, r + d[0]!))
    const nc = Math.min(2, Math.max(0, c + d[1]!))
    const cell = cells.find((x) => x.r === nr && x.c === nc)!
    choose(cell.main, cell.cross)
    grid?.querySelector<HTMLElement>(`[data-cell="${nr}-${nc}"]`)?.focus()
  }
  /** the cells by where they sit, whatever the direction */
  const CELL_NAMES = [
    'Top left',
    'Top center',
    'Top right',
    'Middle left',
    'Center',
    'Middle right',
    'Bottom left',
    'Bottom center',
    'Bottom right',
  ]
  const focusCell = $derived(cells.find((x) => isOn(x.main, x.cross)) ?? cells[0]!)

  const padAll = (v: number) => setAl({ padding: { t: v, r: v, b: v, l: v } })
  // the fields name the sides as seen; the stored sides are start and end (an rtl page's start
  // is its right, docs/spec/auto-layout.md)
  const rtl = $derived(isRtlDocument(editor.doc))
  const left = $derived<'l' | 'r'>(rtl ? 'r' : 'l')
  const right = $derived<'l' | 'r'>(rtl ? 'l' : 'r')
  const padSide = (side: keyof Insets, v: number) =>
    al && setAl({ padding: { ...al.padding, [side]: v } })

  const H_OPTIONS: { value: HConstraint; label: string }[] = [
    { value: 'left', label: 'Left' },
    { value: 'right', label: 'Right' },
    { value: 'left-right', label: 'Left and right' },
    { value: 'center', label: 'Center' },
    { value: 'scale', label: 'Scale' },
  ]
  const V_OPTIONS: { value: VConstraint; label: string }[] = [
    { value: 'top', label: 'Top' },
    { value: 'bottom', label: 'Bottom' },
    { value: 'top-bottom', label: 'Top and bottom' },
    { value: 'center', label: 'Center' },
    { value: 'scale', label: 'Scale' },
  ]
  const constraints = $derived<{ h: HConstraint; v: VConstraint }>(
    eff.layout?.constraints ?? { h: 'left', v: 'top' },
  )
</script>

{#snippet label(text: string, path?: FieldPath)}
  <span class="field-label" data-overridden={path && own.has(path) ? '' : undefined}>
    {#if path && own.has(path)}
      <span class="override-dot" aria-hidden="true"></span>
    {/if}
    <span>{text}</span>
    {#if path && own.has(path) && bp !== 'desktop'}
      <button
        type="button"
        class="reset-field"
        title={t('Reset {name}', { name: text })}
        aria-label={t('Reset {name}', { name: text })}
        onclick={() => resetLayoutField(el.id, bp, path)}
      >
        <Icon icon={RotateCcw} size={11} />
      </button>
    {/if}
  </span>
{/snippet}

<div class="layout-panel" data-layout-panel>
  {#if bp !== 'desktop'}
    <p class="layout-breakpoint" data-layout-breakpoint>
      {bp === 'phone'
        ? t('Editing the phone layout: changes apply below 640 px.')
        : preview.kind === 'app'
          ? t('Editing the tablet layout: changes apply from 600 px.')
          : t('Editing the tablet layout: changes apply below 1024 px.')}
    </p>
  {/if}

  {#if el.type === 'group'}
    <div class="field-row auto-row">
      <span class="auto-title">{t('Auto layout')}</span>
      {#if bp === 'desktop'}
        <Switch
          label={t('Auto layout')}
          command="responsive.layout.Auto layout"
          on={!!el.autoLayout}
          onChange={(on) => toggleAutoLayout(el.id, on)}
        />
      {:else}
        <span class="auto-state" data-auto-state>{el.autoLayout ? t('On') : t('Off')}</span>
      {/if}
    </div>
    {#if bp !== 'desktop'}
      <p class="auto-hint">{t('Turn auto layout on or off at the design width.')}</p>
    {/if}

    {#if al}
      <div class="field-row">
        {@render label(t('Direction'), 'autoLayout.direction')}
        <Segmented
          value={al.direction}
          options={withCommands<AutoLayout['direction']>(
            [
              { value: 'row', label: '→', title: t('Row') },
              { value: 'column', label: '↓', title: t('Column') },
            ],
            { row: 'responsive.layout.Row', column: 'responsive.layout.Column' },
          )}
          onChange={(direction) => setAl({ direction })}
        />
      </div>
      <div class="field-row">
        {@render label(t('Gap'), 'autoLayout.gap')}
        <NumberField
          value={al.gap}
          min={0}
          unit="px"
          width={40}
          ariaLabel={t('Gap')}
          onCommit={(gap) => setAl({ gap })}
        />
      </div>
      <div class="field-row">
        {@render label(t('Padding'), 'autoLayout.padding')}
        <span class="padding-controls">
          {#if !perSide}
            <NumberField
              value={al.padding.t}
              min={0}
              unit="px"
              width={40}
              label={t('All')}
              command="responsive.layout.All"
              onCommit={padAll}
            />
          {/if}
          <button
            type="button"
            aria-pressed={perSide}
            data-command="responsive.layout.Per side"
            class="toggle"
            class:on={perSide}
            onclick={() => (perSide = !perSide)}>{t('Per side')}</button
          >
        </span>
      </div>
      {#if perSide}
        <div class="padding-grid" data-padding-grid>
          <NumberField
            label={t('Top')}
            command="responsive.layout.Top"
            value={al.padding.t}
            min={0}
            unit="px"
            width={32}
            onCommit={(v) => padSide('t', v)}
          />
          <NumberField
            label={t('Right')}
            command="responsive.layout.Right"
            value={al.padding[right]}
            min={0}
            unit="px"
            width={32}
            onCommit={(v) => padSide(right, v)}
          />
          <NumberField
            label={t('Bottom')}
            command="responsive.layout.Bottom"
            value={al.padding.b}
            min={0}
            unit="px"
            width={32}
            onCommit={(v) => padSide('b', v)}
          />
          <NumberField
            label={t('Left')}
            command="responsive.layout.Left"
            value={al.padding[left]}
            min={0}
            unit="px"
            width={32}
            onCommit={(v) => padSide(left, v)}
          />
        </div>
      {/if}
      {#if al.direction === 'row'}
        <div class="field-row">
          {@render label(t('Wrap'), 'autoLayout.wrap')}
          <Switch
            label={t('Wrap')}
            command="responsive.layout.Wrap"
            on={!!al.wrap}
            onChange={(wrap) => setAl({ wrap })}
          />
        </div>
      {/if}

      <div class="align-row">
        <div class="align-label">
          {@render label(
            t('Alignment'),
            own.has('autoLayout.align') ? 'autoLayout.align' : 'autoLayout.justify',
          )}
        </div>
        <div
          bind:this={grid}
          role="radiogroup"
          aria-label={t('Alignment')}
          class="align-grid"
          data-align-grid
        >
          {#each cells as cell (`${cell.r}-${cell.c}`)}
            {@const on = isOn(cell.main, cell.cross)}
            <button
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={t(CELL_NAMES[cell.r * 3 + cell.c]!)}
              tabindex={cell === focusCell ? 0 : -1}
              data-command="responsive.layout.Alignment"
              data-cell="{cell.r}-{cell.c}"
              class="align-cell"
              class:on
              onclick={() => choose(cell.main, cell.cross)}
              onkeydown={(e) => onGridKey(e, cell.r, cell.c)}
            >
              <span class="align-dot" class:on></span>
            </button>
          {/each}
        </div>
      </div>
      <div class="toggle-row">
        <button
          type="button"
          aria-pressed={al.justify === 'space-between'}
          data-command="responsive.layout.Space between"
          class="toggle"
          class:on={al.justify === 'space-between'}
          onclick={() =>
            setAl({
              justify: al!.justify === 'space-between' ? 'start' : 'space-between',
            })}
        >
          <Icon icon={al.direction === 'row' ? ArrowRight : ArrowDown} size={11} />
          {t('Space between')}
        </button>
        <button
          type="button"
          aria-pressed={al.align === 'stretch'}
          data-command="responsive.layout.Stretch"
          class="toggle"
          class:on={al.align === 'stretch'}
          onclick={() => setAl({ align: al!.align === 'stretch' ? 'start' : 'stretch' })}
        >
          {t('Stretch')}
        </button>
      </div>
    {/if}
  {/if}

  {#if parentAuto && !eff.layout?.absolute}
    <div class="section-title">{t('Sizing')}</div>
    <div class="field-row" data-axis="width">
      {@render label(t('Width'), 'layout.width')}
      <Segmented
        value={width}
        options={[
          { value: 'fixed', label: t('Fixed|sizing'), command: 'responsive.layout.Fixed|sizing' },
          { value: 'fill', label: t('Fill|sizing'), command: 'responsive.layout.Fill|sizing' },
          ...(canHug
            ? [{ value: 'hug' as const, label: t('Hug'), command: 'responsive.layout.Hug' }]
            : []),
        ]}
        onChange={(w) => setLayout({ width: w })}
      />
    </div>
    <div class="field-row" data-axis="height">
      {@render label(t('Height'), 'layout.height')}
      <Segmented
        value={height}
        options={[
          { value: 'fixed', label: t('Fixed|sizing'), command: 'responsive.layout.Fixed|sizing' },
          { value: 'fill', label: t('Fill|sizing'), command: 'responsive.layout.Fill|sizing' },
          ...(canHug
            ? [{ value: 'hug' as const, label: t('Hug'), command: 'responsive.layout.Hug' }]
            : []),
          ...(el.type !== 'text'
            ? [{ value: 'ratio' as const, label: t('Ratio'), command: 'responsive.layout.Ratio' }]
            : []),
        ]}
        onChange={(h) => setLayout({ height: h })}
      />
    </div>
  {/if}
  {#if parentAuto}
    <div class="field-row">
      {@render label(t('Ignore auto layout'), 'layout.absolute')}
      <Switch
        label={t('Ignore auto layout')}
        command="responsive.layout.Ignore auto layout"
        on={!!eff.layout?.absolute}
        onChange={(on) => setLayout({ absolute: switchValue(on, bp) })}
      />
    </div>
  {/if}

  <div class="section-title">{t('Fixed when scrolling')}</div>
  <div
    class="field-row wrap"
    title={t(
      'Pinned to the viewport while the page scrolls (top bars, tab bars, floating buttons)',
    )}
  >
    {@render label(t('Fixed when scrolling'), 'layout.pin')}
    <Segmented
      value={pinOf(eff) ?? 'off'}
      options={[
        { value: 'off', label: t('Off'), command: 'responsive.layout.Off' },
        { value: 'top', label: t('Top') },
        { value: 'bottom', label: t('Bottom') },
        { value: 'stay', label: t('In place'), command: 'responsive.layout.In place' },
      ]}
      onChange={(v) => setLayout(pinPatch(v === 'off' ? null : v, bp))}
    />
  </div>

  {#if absolute}
    <div class="section-title">{t('Constraints')}</div>
    <div class="field-row">
      {@render label(t('Horizontal'), 'layout.constraints')}
      <Select
        class="field-select"
        aria-label={t('Horizontal')}
        data-command="responsive.layout.Horizontal"
        value={constraints.h}
        options={H_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
        onchange={(e) =>
          setLayout({
            constraints: { ...constraints, h: e.currentTarget.value as HConstraint },
          })}
      />
    </div>
    <div class="field-row">
      <span>{t('Vertical')}</span>
      <Select
        class="field-select"
        aria-label={t('Vertical')}
        data-command="responsive.layout.Vertical"
        value={constraints.v}
        options={V_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
        onchange={(e) =>
          setLayout({
            constraints: { ...constraints, v: e.currentTarget.value as VConstraint },
          })}
      />
    </div>
  {/if}

  {#if bp !== 'desktop'}
    {#if el.type === 'text'}
      {@const text = eff as TextElement}
      <div class="section-title">{t('Text')}</div>
      <div class="field-row">
        {@render label(t('Font size'), 'fontSize')}
        <NumberField
          value={text.fontSize}
          min={1}
          max={999}
          unit="px"
          width={40}
          ariaLabel={t('Font size')}
          onCommit={(fontSize) => writeLayout(el.id, { fontSize })}
        />
      </div>
      <div class="field-row">
        {@render label(t('Align'), 'align')}
        <Segmented
          value={text.align}
          options={withCommands(
            [
              { value: 'left' as TextAlign, label: t('Left'), title: t('Align left') },
              { value: 'center' as TextAlign, label: t('Center'), title: t('Align center') },
              { value: 'right' as TextAlign, label: t('Right'), title: t('Align right') },
            ],
            {
              left: 'responsive.layout.Left',
              center: 'responsive.layout.Center',
              right: 'responsive.layout.Right',
            },
          )}
          onChange={(align) => writeLayout(el.id, { align })}
        />
      </div>
    {/if}

    <div class="section-title">{t('Mobile patterns')}</div>
    {#if al?.direction === 'row'}
      <div class="field-row">
        {@render label(t('Swipe row'), 'autoLayout.swipe')}
        <Switch
          label={t('Swipe row')}
          command="responsive.layout.Swipe row"
          on={!!al.swipe}
          onChange={(on) => writePattern({ autoLayout: { swipe: switchValue(on, bp) ?? false } })}
        />
      </div>
    {/if}
    {#if al?.direction === 'column'}
      <div class="field-row">
        {@render label(t('Accordion'), 'accordion')}
        <Switch
          label={t('Accordion')}
          command="responsive.layout.Accordion"
          on={!!pattern.accordion}
          onChange={(on) => writePattern({ accordion: switchValue(on, bp) })}
        />
      </div>
    {/if}
    {#if el.type === 'image'}
      <div class="field-row">
        {@render label(t('Crop ratio'), 'layout.ratio')}
        <Segmented
          value={ratioValue}
          options={RATIOS.map((r) => ({ value: r.value, label: r.ratio ? r.label : t(r.label) }))}
          onChange={(v) =>
            writePattern({ layout: { ratio: RATIOS.find((r) => r.value === v)?.ratio } })}
        />
      </div>
      <div class="field-row">
        <span>{t('Focal point')}</span>
        <button
          type="button"
          data-set-focal
          data-command="responsive.layout.Set focal point"
          aria-pressed={preview.focalPick === el.id}
          class="toggle"
          class:on={preview.focalPick === el.id}
          onclick={() => (preview.focalPick = preview.focalPick === el.id ? null : el.id)}
        >
          {t('Set focal point')}
        </button>
      </div>
    {/if}
    {#if el.type === 'text'}
      <div class="field-row">
        {@render label(t('Line height'), 'lineHeight')}
        <NumberField
          value={pattern.lineHeight ?? (eff as TextElement).lineHeight}
          min={0.5}
          max={4}
          step={0.05}
          unit="×"
          width={40}
          ariaLabel={t('Line height')}
          onCommit={(lineHeight) => writePattern({ lineHeight })}
        />
      </div>
    {/if}
    {#if bp === 'phone' && el.link}
      <div class="field-row">
        <span>{t('Sticky call to action')}</span>
        <Switch
          label={t('Sticky call to action')}
          command="responsive.layout.Sticky call to action"
          on={isCta}
          onChange={(on) => stickyCallToAction(on ? el.id : null)}
        />
      </div>
    {/if}

    <div class="section-title">{t('This breakpoint')}</div>
    {#if al}
      <div class="field-row">
        {@render label(t('Collapse into a menu'), 'collapse')}
        <Switch
          label={t('Collapse into a menu')}
          command="responsive.layout.Collapse into a menu"
          on={!!overrideAt(el.responsive, bp).collapse}
          onChange={(on) =>
            writeLayout(el.id, {
              // off where nothing above collapses it: no override at all
              collapse: on
                ? true
                : bp === 'phone' && el.responsive?.tablet?.collapse
                  ? false
                  : undefined,
            })}
        />
      </div>
    {/if}
    <div class="field-row">
      {@render label(bp === 'phone' ? t('Hide on phone') : t('Hide on tablet'), 'hidden')}
      <Switch
        label={bp === 'phone' ? t('Hide on phone') : t('Hide on tablet')}
        command={bp === 'phone'
          ? 'responsive.layout.Hide on phone'
          : 'responsive.layout.Hide on tablet'}
        on={hiddenHere}
        onChange={(on) => hideAt(el.id, bp, on)}
      />
    </div>
    {#if parentAuto && !eff.layout?.absolute}
      <div class="field-row">
        {@render label(t('Order'), 'order')}
        <!-- the document's direction: the arrows show where the element goes on the page -->
        <span class="order-buttons" dir={rtl ? 'rtl' : 'ltr'}>
          <button
            type="button"
            class="toggle"
            title={t('Move earlier')}
            aria-label={t('Move earlier')}
            data-command="responsive.layout.Move earlier"
            onclick={() => moveInLayout(el.id, -1)}
          >
            <Icon icon={ChevronLeft} size={12} mirrors />
          </button>
          <button
            type="button"
            class="toggle"
            title={t('Move later')}
            aria-label={t('Move later')}
            data-command="responsive.layout.Move later"
            onclick={() => moveInLayout(el.id, 1)}
          >
            <Icon icon={ChevronRight} size={12} mirrors />
          </button>
        </span>
      </div>
    {/if}
    <button
      type="button"
      data-reset-breakpoint
      disabled={!el.responsive?.[bp]}
      class="reset-breakpoint"
      onclick={() => resetLayoutElement(el.id, bp)}
    >
      <Icon icon={RotateCcw} size={12} />
      {bp === 'phone'
        ? t('Reset to tablet')
        : preview.kind === 'app'
          ? t('Reset to the phone design')
          : t('Reset to desktop')}
    </button>
  {/if}
</div>

<style>
  .field-label {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .override-dot {
    height: 0.375rem;
    width: 0.375rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-brand-500);
  }

  .reset-field {
    border-radius: 0.25rem;
    padding: 0.125rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .reset-field:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }

  .layout-panel {
    max-height: min(560px, 70vh);
    overflow-y: auto;
    padding: 0.75rem;
  }

  .layout-breakpoint {
    border-radius: 0.5rem;
    background-color: var(--color-brand-50);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-brand-700);
  }

  .auto-row {
    margin-top: 0.25rem;
  }

  .auto-title {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .auto-state {
    color: var(--color-ink-400);
  }

  .auto-hint {
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .padding-controls {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .padding-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
    padding-bottom: 0.25rem;
  }

  .align-row {
    margin-top: 0.25rem;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .align-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .align-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.125rem;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding: 0.25rem;
  }

  .align-cell {
    display: flex;
    height: 1.25rem;
    width: 1.25rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
  }

  .align-cell:focus-visible {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .align-cell.on {
    background-color: var(--color-surface);
  }

  @media (hover: hover) {
    .align-cell:hover {
      background-color: var(--color-surface);
    }
  }

  .align-dot {
    display: block;
    height: 0.25rem;
    width: 0.25rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-400);
  }

  .align-dot.on {
    height: 0.5rem;
    width: 0.5rem;
    background-color: var(--color-brand-600);
  }

  .toggle-row {
    margin-top: 0.5rem;
    display: flex;
    gap: 0.375rem;
  }

  .wrap {
    flex-wrap: wrap;
  }

  .order-buttons {
    display: flex;
    gap: 0.25rem;
  }

  .reset-breakpoint {
    margin-top: 0.5rem;
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .reset-breakpoint:hover {
      background-color: var(--color-ink-50);
    }

    .reset-breakpoint:hover:disabled {
      background-color: transparent;
    }
  }

  .field-row {
    display: flex;
    min-height: 2rem;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .toggle {
    display: flex;
    height: 1.75rem;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .toggle:focus-visible {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .toggle.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .toggle:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }

  .section-title {
    margin-top: 0.75rem;
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .field-row :global(.field-select) {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }
</style>
