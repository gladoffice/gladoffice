<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Filter › Looks… (docs/spec/image-editor.md, Looks): the looks in their groups, each a
     thumbnail of the picture (or the selection) with it, made in the filter worker one after
     another; the chosen one previews on the canvas at Amount through the filter dialog's
     session; OK is one undo step, Cancel restores. My looks, the person's own, come first and
     are saved, renamed and deleted under the grid. A bottom sheet with one strip on a phone. -->
<script lang="ts">
  import '../late/words'
  import { tick, untrack } from 'svelte'
  import type { Attachment } from 'svelte/attachments'
  import { isComposing } from '@gladoffice/ui/composing'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import { ListboxGrid } from '@gladoffice/ui/svelte/listbox-grid'
  import Buttons from '../adjust/Buttons.svelte'
  import type { AdjustSession } from '../adjust/registry'
  import type { FilterDef } from '../filters/def'
  import type { Pixels } from '../pixels'
  import type { DialogProps } from '../tools/context'
  import { lateText } from '../late/strings.svelte'
  import { layered, LOOK_GROUPS, lookById, LOOKS, type Look } from './looks'
  import { myLooks, type MyLook } from './mine'
  import { groupName, lookName, renderThumbs } from './open'

  let {
    ctx,
    close,
    def,
    session,
    small,
    addLayers,
  }: DialogProps & {
    def: FilterDef
    session: AdjustSession
    small: () => Promise<{ pixels: Pixels; scale: number }>
    addLayers: (look: string, amount: number, group: string) => unknown
  } = $props()
  const uid = $props.id()
  const code = $derived(ctx.lang ?? 'en')

  let mine = $state.raw<MyLook[]>(myLooks.all())
  let deleted = $state.raw<{ look: MyLook; at: number } | null>(null)
  const groups = $derived(
    [
      { id: 'mine' as const, looks: mine },
      ...LOOK_GROUPS.map((id) => ({ id, looks: LOOKS.filter((l) => l.group === id) })),
    ].filter((g) => g.looks.length),
  )
  const ordered = $derived(groups.flatMap((g): readonly (Look | MyLook)[] => g.looks))

  let chosen = $state<string | null>(null)
  let amount = $state(100)
  const own = $derived(mine.find((l) => l.id === chosen))
  /** none too for one of mine another tab deleted */
  const look = $derived(lookById(own?.look ?? chosen ?? ''))
  /** what the canvas shows and OK applies; null: the layer as it is */
  const values = $derived(look && amount > 0 ? { look: look.id, amount, scale: 1 } : null)
  let thumbs = $state.raw<Record<string, Pixels>>({})

  const grid = new ListboxGrid()

  let copy: ReturnType<typeof small> | undefined
  // the thumbnails, one look after another, stopped when the dialog closes
  $effect(() => {
    const run = new AbortController()
    // after a look was saved or brought back: those still without one
    const missing = ordered.filter((look) => !untrack(() => thumbs)[look.id])
    copy ??= small()
    void copy
      .then((made) =>
        renderThumbs(def, made, missing, run.signal, (look, pixels) => {
          if (!run.signal.aborted) thumbs = { ...thumbs, [look.id]: pixels }
        }),
      )
      .catch(() => {})
    return () => run.abort()
  })

  $effect(() => {
    void ctx.version
    void session.preview
    // Amount 0 is the layer itself: no run on a reduced copy, which would show it coarser
    if (values) session.show(values)
    else session.cancel()
  })

  // the focus on the first look, so the arrows work at once; nothing is chosen until a key or click
  $effect(() => untrack(() => grid.focusTile(0, ordered.length)))

  export function ok() {
    if (values) session.ok(values)
    else session.cancel()
  }
  const canLayer = $derived(!!values && layered(look!))
  function asLayers() {
    if (!values) return
    session.cancel()
    close()
    void addLayers(values.look, amount, own?.name ?? lookName(code, look!))
  }
  export function cancel() {
    session.cancel()
  }

  function choose(look: Look | MyLook) {
    // a look of mine brings its Amount; a built-in one after it starts at 100 again
    if ('look' in look) amount = look.amount
    else if (own) amount = 100
    deleted = null
    // the name typed is the other look's
    if (naming === 'rename') naming = null
    chosen = look.id
    grid.active = ordered.indexOf(look)
  }

  let naming = $state<'save' | 'rename' | null>(null)
  let newName = $state('')
  let full = $state(false)
  let saveButton = $state<HTMLButtonElement>()
  const t = (key: Parameters<typeof lateText>[1]) => lateText(code, key)
  const focusIt: Attachment<HTMLElement> = (node) => node.focus()

  function startNaming(how: 'save' | 'rename') {
    naming = naming === how ? null : how
    newName = how === 'rename' ? (own?.name ?? '') : ''
    full = false
  }
  async function stopNaming() {
    naming = null
    await tick()
    saveButton?.focus()
  }
  function nameIt() {
    if (!newName.trim()) return
    if (naming === 'rename' && own) myLooks.rename(own.id, newName)
    else if (values) {
      const saved = myLooks.add(newName, { look: values.look, amount })
      full = !saved
      if (!saved) return
      chosen = saved.id
    }
    mine = myLooks.all()
    grid.active = ordered.findIndex((l) => l.id === chosen)
    void stopNaming()
  }
  function remove(look: MyLook) {
    // what shows stays: the built-in look it was made of, at the same Amount
    chosen = look.look
    naming = null
    deleted = { look, at: myLooks.remove(look.id) }
    mine = myLooks.all()
    grid.active = ordered.findIndex((l) => l.id === chosen)
  }
  function undoDelete() {
    if (!deleted) return
    myLooks.restore(deleted.look, deleted.at)
    mine = myLooks.all()
    choose(deleted.look)
    deleted = null
    void stopNaming()
  }
  function onNameKey(e: KeyboardEvent) {
    // Enter and Escape are the name's here, not the dialog's OK and Cancel
    e.stopPropagation()
    if (isComposing(e)) return
    if (e.key === 'Enter') nameIt()
    else if (e.key === 'Escape') void stopNaming()
  }

  function onkeydown(e: KeyboardEvent) {
    // the editor leaves a listbox its keys: Enter and Escape are OK and Cancel here too
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Enter') ok()
      else cancel()
      return close()
    }
    if (e.key === ' ') {
      e.preventDefault()
      return choose(ordered[grid.active]!)
    }
    grid.onKey(e, ordered, choose)
    // the selection follows the focus, so the arrows preview each look in turn
    if (e.defaultPrevented) choose(ordered[grid.active]!)
  }

  /** draws the look's thumbnail once it has come */
  const thumb =
    (id: string): Attachment<HTMLCanvasElement> =>
    (canvas) => {
      const pixels = thumbs[id]
      if (!pixels) return
      canvas.width = pixels.width
      canvas.height = pixels.height
      canvas
        .getContext('2d')
        ?.putImageData(
          new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, pixels.width, pixels.height),
          0,
          0,
        )
    }
</script>

<Buttons
  {ctx}
  {session}
  title={def.name}
  reset={() => {
    chosen = null
    amount = 100
    session.cancel()
  }}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div
    class="pe-looks"
    role="listbox"
    aria-label={ctx.t(def.name)}
    bind:this={grid.element}
    {onkeydown}
    data-pe-looks
  >
    {#each groups as group (group.id)}
      <div class="pe-looks-group" role="group" aria-labelledby="{uid}-{group.id}">
        <div class="pe-looks-heading" id="{uid}-{group.id}" role="presentation">
          {groupName(code, group.id)}
        </div>
        <div class="pe-looks-tiles" role="presentation">
          {#each group.looks as look (look.id)}
            {@const index = ordered.indexOf(look)}
            <div
              role="option"
              class="pe-look"
              tabindex={index === grid.active ? 0 : -1}
              aria-selected={look.id === chosen}
              aria-busy={!thumbs[look.id]}
              onclick={() => choose(look)}
              onkeydown={() => {}}
              data-pe-look={look.id}
            >
              <canvas width="1" height="1" {@attach thumb(look.id)}></canvas>
              <span>{lookName(code, look)}</span>
            </div>
          {/each}
        </div>
      </div>
    {/each}
  </div>
  <SliderField
    class="pe-adjust-slider"
    label={ctx.t('amount')}
    min={0}
    max={100}
    unit="%"
    bind:value={amount}
    disabled={!chosen}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-look-amount': '' }}
  />
  <div class="pe-looks-mine">
    <button
      type="button"
      class="pe-text-button"
      disabled={!values}
      aria-expanded={naming === 'save'}
      bind:this={saveButton}
      onclick={() => startNaming('save')}
      data-pe-look-save>{t('saveMyLook')}</button
    >
    {#if own}
      <button
        type="button"
        class="pe-text-button"
        aria-expanded={naming === 'rename'}
        onclick={() => startNaming('rename')}
        data-pe-look-rename>{t('renameMyLook')}</button
      >
      <button type="button" class="pe-text-button" onclick={() => remove(own)} data-pe-look-delete
        >{t('deleteMyBrush')}</button
      >
    {:else if deleted}
      <span role="status">{t('myLookDeleted')}</span>
      <button
        type="button"
        class="pe-text-button"
        onclick={undoDelete}
        {@attach focusIt}
        data-pe-look-undo-delete>{ctx.t('undo')}</button
      >
    {/if}
  </div>
  <button
    type="button"
    class="pe-text-button pe-look-layers"
    disabled={!canLayer}
    title={t(values && !canLayer ? 'lookNotLayers' : 'lookAsLayersTip')}
    onclick={asLayers}
    data-pe-look-layers>{t('lookAsLayers')}</button
  >
  {#if naming}
    <input
      class="pe-look-name"
      aria-label={t('myLookName')}
      placeholder={t('myLookName')}
      maxlength="64"
      bind:value={newName}
      onkeydown={onNameKey}
      {@attach focusIt}
      data-pe-look-name
    />
    {#if full}<p class="pe-looks-full" role="alert">{t('myLooksFull')}</p>{/if}
  {/if}
</Buttons>

<style>
  .pe-looks {
    /* THUMB in ./open.ts */
    --pe-look-size: 96px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    /* four tiles a row */
    width: calc(4 * (var(--pe-look-size) + 12px) + 3 * 4px);
    max-width: 100%;
    max-height: min(40vh, 420px);
    overflow-y: auto;
  }
  .pe-looks-heading {
    font-weight: 600;
    padding: 2px;
  }
  .pe-looks-tiles {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .pe-look {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    width: calc(var(--pe-look-size) + 12px);
    padding: 4px;
    box-sizing: border-box;
    cursor: pointer;
    border: 2px solid transparent;
    border-radius: var(--radius-sm);
  }
  .pe-look:hover {
    background: var(--bg-hover);
  }
  .pe-look[aria-selected='true'] {
    border-color: var(--accent);
    background: var(--bg-selected);
  }
  /* document content: the picture with the look, the same in both themes; the box shows
     while it is being made */
  .pe-look canvas {
    display: block;
    width: var(--pe-look-size);
    height: var(--pe-look-size);
    object-fit: contain;
    border-radius: var(--radius-sm);
    background: var(--bg-hover);
  }
  /* up to two balanced lines, never an ellipsis; two lines' room in every tile keeps the
     rows aligned */
  .pe-look span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    max-width: 100%;
    min-height: 2.5em;
    font-size: 12px;
    line-height: 1.25;
    text-align: center;
    text-wrap: balance;
    overflow-wrap: anywhere;
    hyphens: auto;
  }
  .pe-looks-mine {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .pe-look-layers {
    align-self: start;
  }
  .pe-look-name {
    min-height: 28px;
  }
  .pe-looks-full {
    margin: 0;
    color: var(--text-muted);
  }
  /* a phone: a bottom sheet over the canvas (as Brush settings), the looks one strip that
     scrolls across, each group's heading over its tiles */
  @media (max-width: 639px) {
    :global(.pe-dialog:has(.pe-looks)) {
      top: auto;
      bottom: 0;
      inset-inline: 0;
      max-width: none;
      max-height: 70%;
      border-radius: var(--radius-md) var(--radius-md) 0 0;
    }
    .pe-looks {
      --pe-look-size: 64px;
      flex-direction: row;
      width: auto;
      max-height: none;
      overflow-x: auto;
      overflow-y: hidden;
    }
    .pe-looks-tiles {
      flex-wrap: nowrap;
    }
    /* inside the tile: the strip's edges cut a ring around it */
    .pe-look:focus-visible {
      outline-offset: -2px;
    }
    .pe-looks-heading {
      position: sticky;
      inset-inline-start: 0;
      white-space: nowrap;
    }
  }
  @media (pointer: coarse) {
    .pe-look {
      min-height: 44px;
    }
  }
</style>
