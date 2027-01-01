<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { formatColor, parseColor } from '@gladoffice/ui/color'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import type { Unit } from '@gladoffice/ui/units'
  import { t } from '../../../i18n'
  import type { MessageKey } from '../../../i18n/en'
  import { editor } from '../../../store/editorStore.svelte'
  import type { CanvasElement } from '../../../types'
  import type { FixedState } from '../../../types-fly-through'
  import { flyThroughStops, type FlyThroughTarget } from '../../../fly-through/edit'
  import { flyThroughTrack } from '../../../fly-through/track'
  import { UNIT_FRAME } from '../../../fly-through/canvas/camera'
  import {
    addFixedObject,
    fixedOf,
    removeFixedObject,
    setFixedState,
  } from '../../../fly-through/fixed/edit'
  import { objectAtStop, shownColour } from '../../../fly-through/fixed/scene'
  import NumberField from '../../ui/NumberField.svelte'
  import Overlay from './Overlay.svelte'

  /**
   * The fixed camera's side panel in Fly-through mode (docs/spec/fly-through.md, 13.8): move the
   * slide's selected elements into the scene, pick a scene object, and set its state at this
   * stop (each change keys the stop, one undo step); In between clears the key.
   */
  let { target, stop }: { target: FlyThroughTarget; stop: string | undefined } = $props()

  const scene = $derived(fixedOf(editor.doc, target))
  const deck = $derived(target.page === undefined)
  let picked = $state<string | null>(null)
  const label = (el: CanvasElement) =>
    el.name || (el.type === 'text' ? el.text.slice(0, 24) : '') || `${el.type} ${el.id.slice(0, 4)}`
  const object = $derived(scene?.objects?.find((o) => o.element.id === picked))
  const track = $derived(
    scene ? flyThroughTrack(scene, flyThroughStops(editor.doc, target), editor.doc) : null,
  )
  const index = $derived(track && stop ? track.stops.findIndex((s) => s.id === stop) : -1)
  const here = $derived(object && track && index >= 0 ? objectAtStop(object, track, index) : null)
  const keyed = $derived(!!(object && stop && object.states?.[stop]))
  /** the shown objects where they are at this stop, for their boxes on the canvas */
  const shown = $derived.by(() => {
    const at = track
    if (!at || index < 0) return []
    return (scene?.objects ?? [])
      .filter((o) => !o.element.hidden)
      .map((o) => ({ label: label(o.element), element: objectAtStop(o, at, index).element }))
  })
  /** the slide's selected elements, which can join the scene (a deck's) */
  const selected = $derived(
    deck ? editor.page.elements.filter((e) => editor.selection.includes(e.id)) : [],
  )

  type Field = 'x' | 'y' | 'width' | 'height' | 'rotation' | 'opacity'
  const FIELDS: [Field, MessageKey, number, number, number, Unit][] = [
    ['x', 'X|fixed camera', -1e6, 1e6, 1, 'px'],
    ['y', 'Y|fixed camera', -1e6, 1e6, 1, 'px'],
    ['width', 'Width|fixed camera', 0, 1e6, 1, 'px'],
    ['height', 'Height|fixed camera', 0, 1e6, 1, 'px'],
    ['rotation', 'Rotation|fixed camera', -3600, 3600, 1, '°'],
    ['opacity', 'Opacity|fixed camera', 0, 100, 1, '%'],
  ]
  const colourField = $derived(
    object?.element.type === 'shape' ? 'fill' : object?.element.type === 'text' ? 'color' : null,
  )

  /** the object's colour here as the colour input takes it (the heaviest look's) */
  const colour = $derived.by(() => {
    const looks = here?.looks.filter((l) => l.look.colour !== undefined) ?? []
    const top = [...looks].sort((a, b) => b.weight - a.weight)[0]?.look.colour
    const c = top ? parseColor(top) : null
    return c ? formatColor({ ...c, a: 1 }) : '#000000'
  })

  /** key this stop with the object's whole state here, `patch` over it */
  function setHere(patch: FixedState) {
    if (!here || !stop || !picked) return
    const el = here.element
    const field = colourField
    // a colour a state gave the object stays with it; its own needs no key
    const shown = shownColour(here)
    const own = field && (object!.element as unknown as Record<string, unknown>)[field]
    const state: FixedState = {
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      rotation: el.rotation,
      opacity: el.opacity,
      ...(field && shown !== undefined && shown !== own ? { [field]: shown } : {}),
      ...patch,
    }
    const id = picked
    editor.mapDocument((d) => {
      const s = fixedOf(d, target)
      if (s) setFixedState(s, id, stop, state)
    })
  }

  function setField(key: Field, v: number) {
    setHere({ [key]: key === 'opacity' ? v / 100 : v })
  }

  function inBetween() {
    if (!stop || !picked) return
    const id = picked
    editor.mapDocument((d) => {
      const s = fixedOf(d, target)
      if (s) setFixedState(s, id, stop, null)
    })
  }

  /** the slide's selected elements into the scene where they stand, keyed at this stop */
  function moveIntoScene() {
    if (!scene || !stop || !selected.length) return
    const k = UNIT_FRAME / editor.doc.height
    const moved = selected.map(
      (el) =>
        ({
          ...el,
          x: el.x * k,
          y: el.y * k,
          width: el.width * k,
          height: el.height * k,
        }) as CanvasElement,
    )
    const ids = new Set(selected.map((e) => e.id))
    editor.mapDocument((d) => {
      const s = fixedOf(d, target)
      const page = d.pages.find((p) => p.id === editor.page.id)
      if (!s || !page) return
      page.elements = page.elements.filter((e) => !ids.has(e.id))
      for (const element of moved)
        if (addFixedObject(s, { element }))
          setFixedState(s, element.id, stop, {
            x: element.x,
            y: element.y,
            width: element.width,
            height: element.height,
            rotation: element.rotation,
            opacity: element.opacity,
          })
    })
    editor.selection = []
    picked = moved[0]?.id ?? picked
  }

  function remove() {
    if (!picked) return
    const id = picked
    editor.mapDocument((d) => {
      const s = fixedOf(d, target)
      if (s) removeFixedObject(s, id)
    })
    picked = null
  }
</script>

<div
  class="fly-through-panel fixed-panel"
  data-fly-through-panel="fixed"
  data-stop={stop}
  data-page={target.page}
>
  {#if selected.length}
    <button type="button" class="artboard-btn-ghost" data-fixed-move onclick={moveIntoScene}>
      {t('Move the selected elements into the scene|fixed camera')}
    </button>
  {/if}
  <div class="section">{t('Scene objects|fixed camera')}</div>
  <div class="objects" role="listbox" aria-label={t('Scene objects|fixed camera')}>
    {#each scene?.objects ?? [] as o (o.element.id)}
      <button
        type="button"
        class="object"
        role="option"
        aria-selected={o.element.id === picked}
        data-fixed-pick={o.element.id}
        onclick={() => (picked = o.element.id)}>{label(o.element)}</button
      >
    {/each}
  </div>
  {#if here && stop}
    <div class="section">{t('At this stop|fixed camera')}</div>
    <div class="grid" data-fixed-state>
      {#each FIELDS as [key, name, min, max, step, unit] (key)}
        <NumberField
          label={t(name)}
          value={Math.round(
            (key === 'opacity' ? here.element.opacity * 100 : here.element[key]) * 10,
          ) / 10}
          {min}
          {max}
          {step}
          {unit}
          width={48}
          blurOnEnter
          command="fly-through.fixed.{key}"
          onCommit={(v) => setField(key, v)}
        />
      {/each}
    </div>
    {#if colourField}
      <div class="row">
        <span>{t('Color|fixed camera')}</span>
        <ColorDropdown
          label={t('Color|fixed camera')}
          value={colour}
          live={false}
          data-fixed-colour=""
          onPick={(hex) => {
            if (hex) setHere({ [colourField]: hex })
          }}
        />
      </div>
    {/if}
    <div class="adds">
      <button
        type="button"
        class="artboard-btn-ghost"
        data-fixed-between
        disabled={!keyed}
        aria-pressed={!keyed}
        onclick={inBetween}>{t('In between|fixed camera')}</button
      >
      <button type="button" class="artboard-btn-ghost" data-fixed-remove onclick={remove}
        >{t('Remove from the scene|fixed camera')}</button
      >
    </div>
  {/if}
  <p class="hint">{t('Pick an object, then set where it is at this stop.|fixed camera')}</p>
  <Overlay
    objects={shown}
    {picked}
    onPick={(id) => (picked = id)}
    onChange={setHere}
    onRemove={remove}
  />
</div>

<style>
  .fixed-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
  }
  .section {
    margin-top: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }
  .objects {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    max-height: 12rem;
    overflow-y: auto;
  }
  .object {
    border: 1px solid transparent;
    border-radius: 0.375rem;
    background: none;
    padding: 0.25rem 0.5rem;
    text-align: start;
    color: var(--color-ink-700);
    cursor: pointer;
  }
  .object:hover {
    background: var(--color-ink-100);
  }
  .object[aria-selected='true'] {
    border-color: var(--color-brand-400);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, auto);
    gap: 0.375rem;
  }
  .adds {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }
  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--color-ink-500);
  }
</style>
