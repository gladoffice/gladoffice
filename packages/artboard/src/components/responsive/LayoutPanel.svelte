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
  import Icon from '../ui/Icon.svelte'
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

  const setAl = (patch: Partial<AutoLayout>) => writeLayout(el.id, { autoLayout: patch })
  const setLayout = (patch: Partial<LayoutChild>) => writeLayout(el.id, { layout: patch })
  /** the mobile patterns' fields (auto-layout.md, Mobile patterns) */
  const pattern = $derived(bp === 'desktop' ? {} : overrideAt(el.responsive, bp))
  const writePattern = (patch: LayoutOverride) => writeLayout(el.id, patch)
  const RATIOS: { value: string; label: string; ratio?: number }[] = [
    { value: 'original', label: 'Original' },
    { value: '4:5', label: '4:5', ratio: 4 / 5 },
    { value: '1:1', label: '1:1', ratio: 1 },
    { value: '16:9', label: '16:9', ratio: 16 / 9 },
  ]
  const ratioValue = $derived.by(() => {
    const r = eff.layout?.ratio
    return RATIOS.find((x) => x.ratio && r && Math.abs(x.ratio - r) < 0.01)?.value ?? 'original'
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

  const SECTION = 'mb-1.5 mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400'
  const ROW = 'flex min-h-8 items-center justify-between gap-2 text-xs text-ink-700'
  const SELECT =
    'h-7 rounded-lg border border-ink-200 bg-surface px-1.5 text-xs text-ink-700 focus:border-brand-400 focus:outline-none'
  const TOGGLE =
    'flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-brand-300'
</script>

{#snippet label(text: string, path?: FieldPath)}
  <span class="flex items-center gap-1.5" data-overridden={path && own.has(path) ? '' : undefined}>
    {#if path && own.has(path)}
      <span class="h-1.5 w-1.5 rounded-full bg-brand-500" aria-hidden="true"></span>
    {/if}
    <span>{text}</span>
    {#if path && own.has(path) && bp !== 'desktop'}
      <button
        type="button"
        class="rounded p-0.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
        title={t('Reset {name}', { name: text })}
        aria-label={t('Reset {name}', { name: text })}
        onclick={() => resetLayoutField(el.id, bp, path)}
      >
        <Icon icon={RotateCcw} size={11} />
      </button>
    {/if}
  </span>
{/snippet}

<div class="max-h-[min(560px,70vh)] overflow-y-auto p-3" data-layout-panel>
  {#if bp !== 'desktop'}
    <p class="rounded-lg bg-brand-50 px-2 py-1.5 text-xs text-brand-700" data-layout-breakpoint>
      {bp === 'phone'
        ? t('Editing the phone layout: changes apply below 640 px.')
        : preview.kind === 'app'
          ? t('Editing the tablet layout: changes apply from 600 px.')
          : t('Editing the tablet layout: changes apply below 1024 px.')}
    </p>
  {/if}

  {#if el.type === 'group'}
    <div class="{ROW} mt-1">
      <span class="text-[11px] font-semibold uppercase tracking-wide text-ink-400"
        >{t('Auto layout')}</span
      >
      {#if bp === 'desktop'}
        <Switch
          label={t('Auto layout')}
          on={!!el.autoLayout}
          onChange={(on) => toggleAutoLayout(el.id, on)}
        />
      {:else}
        <span class="text-ink-400">{el.autoLayout ? t('On') : t('Off')}</span>
      {/if}
    </div>
    {#if bp !== 'desktop'}
      <p class="text-[11px] text-ink-400">{t('Turn auto layout on or off at the design width.')}</p>
    {/if}

    {#if al}
      <div class={ROW}>
        {@render label(t('Direction'), 'autoLayout.direction')}
        <Segmented
          value={al.direction}
          options={[
            { value: 'row', label: '→', title: t('Row') },
            { value: 'column', label: '↓', title: t('Column') },
          ]}
          onChange={(direction) => setAl({ direction })}
        />
      </div>
      <div class={ROW}>
        {@render label(t('Gap'), 'autoLayout.gap')}
        <NumberField
          value={al.gap}
          min={0}
          width={48}
          ariaLabel={t('Gap')}
          onCommit={(gap) => setAl({ gap })}
        />
      </div>
      <div class={ROW}>
        {@render label(t('Padding'), 'autoLayout.padding')}
        <span class="flex items-center gap-1">
          {#if !perSide}
            <NumberField
              value={al.padding.t}
              min={0}
              width={48}
              label={t('All')}
              onCommit={padAll}
            />
          {/if}
          <button
            type="button"
            aria-pressed={perSide}
            class="{TOGGLE} {perSide
              ? 'border-brand-400 bg-brand-50 text-brand-700'
              : 'border-ink-200 text-ink-600 hover:bg-ink-50'}"
            onclick={() => (perSide = !perSide)}>{t('Per side')}</button
          >
        </span>
      </div>
      {#if perSide}
        <div class="grid grid-cols-2 gap-1.5 pb-1">
          <NumberField
            label={t('Top')}
            value={al.padding.t}
            min={0}
            width={40}
            onCommit={(v) => padSide('t', v)}
          />
          <NumberField
            label={t('Right')}
            value={al.padding[right]}
            min={0}
            width={40}
            onCommit={(v) => padSide(right, v)}
          />
          <NumberField
            label={t('Bottom')}
            value={al.padding.b}
            min={0}
            width={40}
            onCommit={(v) => padSide('b', v)}
          />
          <NumberField
            label={t('Left')}
            value={al.padding[left]}
            min={0}
            width={40}
            onCommit={(v) => padSide(left, v)}
          />
        </div>
      {/if}
      {#if al.direction === 'row'}
        <div class={ROW}>
          {@render label(t('Wrap'), 'autoLayout.wrap')}
          <Switch label={t('Wrap')} on={!!al.wrap} onChange={(wrap) => setAl({ wrap })} />
        </div>
      {/if}

      <div class="mt-1 flex items-start justify-between gap-3">
        <div class="text-xs text-ink-700">
          {@render label(
            t('Alignment'),
            own.has('autoLayout.align') ? 'autoLayout.align' : 'autoLayout.justify',
          )}
        </div>
        <div
          bind:this={grid}
          role="radiogroup"
          aria-label={t('Alignment')}
          class="grid grid-cols-3 gap-0.5 rounded-lg bg-ink-100 p-1"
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
              data-cell="{cell.r}-{cell.c}"
              class="flex h-5 w-5 items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-brand-300 {on
                ? 'bg-surface'
                : 'hover:bg-surface'}"
              onclick={() => choose(cell.main, cell.cross)}
              onkeydown={(e) => onGridKey(e, cell.r, cell.c)}
            >
              <span class="block rounded-full {on ? 'h-2 w-2 bg-brand-600' : 'h-1 w-1 bg-ink-400'}"
              ></span>
            </button>
          {/each}
        </div>
      </div>
      <div class="mt-2 flex gap-1.5">
        <button
          type="button"
          aria-pressed={al.justify === 'space-between'}
          class="{TOGGLE} {al.justify === 'space-between'
            ? 'border-brand-400 bg-brand-50 text-brand-700'
            : 'border-ink-200 text-ink-600 hover:bg-ink-50'}"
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
          class="{TOGGLE} {al.align === 'stretch'
            ? 'border-brand-400 bg-brand-50 text-brand-700'
            : 'border-ink-200 text-ink-600 hover:bg-ink-50'}"
          onclick={() => setAl({ align: al!.align === 'stretch' ? 'start' : 'stretch' })}
        >
          {t('Stretch')}
        </button>
      </div>
    {/if}
  {/if}

  {#if parentAuto && !eff.layout?.absolute}
    <div class={SECTION}>{t('Sizing')}</div>
    <div class={ROW}>
      {@render label(t('Width'), 'layout.width')}
      <Segmented
        value={width}
        options={[
          { value: 'fixed', label: t('Fixed|sizing') },
          { value: 'fill', label: t('Fill|sizing') },
          ...(canHug ? [{ value: 'hug' as const, label: t('Hug') }] : []),
        ]}
        onChange={(w) => setLayout({ width: w })}
      />
    </div>
    <div class={ROW}>
      {@render label(t('Height'), 'layout.height')}
      <Segmented
        value={height}
        options={[
          { value: 'fixed', label: t('Fixed|sizing') },
          { value: 'fill', label: t('Fill|sizing') },
          ...(canHug ? [{ value: 'hug' as const, label: t('Hug') }] : []),
          ...(el.type !== 'text' ? [{ value: 'ratio' as const, label: t('Ratio') }] : []),
        ]}
        onChange={(h) => setLayout({ height: h })}
      />
    </div>
  {/if}
  {#if parentAuto}
    <div class={ROW}>
      {@render label(t('Ignore auto layout'), 'layout.absolute')}
      <Switch
        label={t('Ignore auto layout')}
        on={!!eff.layout?.absolute}
        onChange={(on) => setLayout({ absolute: switchValue(on, bp) })}
      />
    </div>
  {/if}

  <div class={SECTION}>{t('Fixed when scrolling')}</div>
  <div
    class="{ROW} flex-wrap"
    title={t(
      'Pinned to the viewport while the page scrolls (top bars, tab bars, floating buttons)',
    )}
  >
    {@render label(t('Fixed when scrolling'), 'layout.pin')}
    <Segmented
      value={pinOf(eff) ?? 'off'}
      options={[
        { value: 'off', label: t('Off') },
        { value: 'top', label: t('Top') },
        { value: 'bottom', label: t('Bottom') },
        { value: 'stay', label: t('In place') },
      ]}
      onChange={(v) => setLayout(pinPatch(v === 'off' ? null : v))}
    />
  </div>

  {#if absolute}
    <div class={SECTION}>{t('Constraints')}</div>
    <div class={ROW}>
      {@render label(t('Horizontal'), 'layout.constraints')}
      <select
        class={SELECT}
        aria-label={t('Horizontal')}
        value={constraints.h}
        onchange={(e) =>
          setLayout({
            constraints: { ...constraints, h: e.currentTarget.value as HConstraint },
          })}
      >
        {#each H_OPTIONS as o (o.value)}<option value={o.value}>{t(o.label)}</option>{/each}
      </select>
    </div>
    <div class={ROW}>
      <span>{t('Vertical')}</span>
      <select
        class={SELECT}
        aria-label={t('Vertical')}
        value={constraints.v}
        onchange={(e) =>
          setLayout({
            constraints: { ...constraints, v: e.currentTarget.value as VConstraint },
          })}
      >
        {#each V_OPTIONS as o (o.value)}<option value={o.value}>{t(o.label)}</option>{/each}
      </select>
    </div>
  {/if}

  {#if bp !== 'desktop'}
    {#if el.type === 'text'}
      {@const text = eff as TextElement}
      <div class={SECTION}>{t('Text')}</div>
      <div class={ROW}>
        {@render label(t('Font size'), 'fontSize')}
        <NumberField
          value={text.fontSize}
          min={1}
          max={999}
          width={48}
          ariaLabel={t('Font size')}
          onCommit={(fontSize) => writeLayout(el.id, { fontSize })}
        />
      </div>
      <div class={ROW}>
        {@render label(t('Align'), 'align')}
        <Segmented
          value={text.align}
          options={[
            { value: 'left' as TextAlign, label: t('Left'), title: t('Align left') },
            { value: 'center' as TextAlign, label: t('Center'), title: t('Align center') },
            { value: 'right' as TextAlign, label: t('Right'), title: t('Align right') },
          ]}
          onChange={(align) => writeLayout(el.id, { align })}
        />
      </div>
    {/if}

    <div class={SECTION}>{t('Mobile patterns')}</div>
    {#if al?.direction === 'row'}
      <div class={ROW}>
        {@render label(t('Swipe row'), 'autoLayout.swipe')}
        <Switch
          label={t('Swipe row')}
          on={!!al.swipe}
          onChange={(on) => writePattern({ autoLayout: { swipe: switchValue(on, bp) ?? false } })}
        />
      </div>
    {/if}
    {#if al?.direction === 'column'}
      <div class={ROW}>
        {@render label(t('Accordion'), 'accordion')}
        <Switch
          label={t('Accordion')}
          on={!!pattern.accordion}
          onChange={(on) => writePattern({ accordion: switchValue(on, bp) })}
        />
      </div>
    {/if}
    {#if el.type === 'image'}
      <div class={ROW}>
        {@render label(t('Crop ratio'), 'layout.ratio')}
        <Segmented
          value={ratioValue}
          options={RATIOS.map((r) => ({ value: r.value, label: r.ratio ? r.label : t(r.label) }))}
          onChange={(v) =>
            writePattern({ layout: { ratio: RATIOS.find((r) => r.value === v)?.ratio } })}
        />
      </div>
      <div class={ROW}>
        <span>{t('Focal point')}</span>
        <button
          type="button"
          data-set-focal
          aria-pressed={preview.focalPick === el.id}
          class="{TOGGLE} {preview.focalPick === el.id
            ? 'border-brand-400 bg-brand-50 text-brand-700'
            : 'border-ink-200 text-ink-600 hover:bg-ink-50'}"
          onclick={() => (preview.focalPick = preview.focalPick === el.id ? null : el.id)}
        >
          {t('Set focal point')}
        </button>
      </div>
    {/if}
    {#if el.type === 'text'}
      <div class={ROW}>
        {@render label(t('Line height'), 'lineHeight')}
        <NumberField
          value={pattern.lineHeight ?? (eff as TextElement).lineHeight}
          min={0.5}
          max={4}
          step={0.05}
          width={48}
          ariaLabel={t('Line height')}
          onCommit={(lineHeight) => writePattern({ lineHeight })}
        />
      </div>
    {/if}
    {#if bp === 'phone' && el.link}
      <div class={ROW}>
        <span>{t('Sticky call to action')}</span>
        <Switch
          label={t('Sticky call to action')}
          on={isCta}
          onChange={(on) => stickyCallToAction(on ? el.id : null)}
        />
      </div>
    {/if}

    <div class={SECTION}>{t('This breakpoint')}</div>
    {#if al}
      <div class={ROW}>
        {@render label(t('Collapse into a menu'), 'collapse')}
        <Switch
          label={t('Collapse into a menu')}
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
    <div class={ROW}>
      {@render label(bp === 'phone' ? t('Hide on phone') : t('Hide on tablet'), 'hidden')}
      <Switch
        label={bp === 'phone' ? t('Hide on phone') : t('Hide on tablet')}
        on={hiddenHere}
        onChange={(on) => hideAt(el.id, bp, on)}
      />
    </div>
    {#if parentAuto && !eff.layout?.absolute}
      <div class={ROW}>
        {@render label(t('Order'), 'order')}
        <span class="flex gap-1">
          <button
            type="button"
            class="{TOGGLE} border-ink-200 text-ink-600 hover:bg-ink-50"
            title={t('Move earlier')}
            aria-label={t('Move earlier')}
            onclick={() => moveInLayout(el.id, -1)}
          >
            <Icon icon={ChevronLeft} size={12} />
          </button>
          <button
            type="button"
            class="{TOGGLE} border-ink-200 text-ink-600 hover:bg-ink-50"
            title={t('Move later')}
            aria-label={t('Move later')}
            onclick={() => moveInLayout(el.id, 1)}
          >
            <Icon icon={ChevronRight} size={12} />
          </button>
        </span>
      </div>
    {/if}
    <button
      type="button"
      data-reset-breakpoint
      disabled={!el.responsive?.[bp]}
      class="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-ink-200 py-1.5 text-xs font-medium text-ink-600 transition-colors hover:bg-ink-50 disabled:opacity-50 disabled:hover:bg-transparent"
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
