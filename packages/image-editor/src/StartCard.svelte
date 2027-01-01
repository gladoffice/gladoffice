<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import { restart } from './doc-steps'
  import { blank } from './pixels'
  import type { EditorState } from './editor/state.svelte'

  /** Start drawing: the blank picture at the chosen size and background, not an undo step */
  export function startDrawing(
    ed: EditorState,
    width: number,
    height: number,
    transparent: boolean,
  ) {
    // before the card goes, and its button with the focus
    ed.canvas?.focus({ preventScroll: true })
    ed.starting = false
    const first = blank(width, height)
    if (!transparent) first.data.fill(255)
    if (width !== ed.doc.width || height !== ed.doc.height || transparent) restart(ed.doc, first)
  }
</script>

<script lang="ts">
  import './late/words'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { MAX_SIDE } from './doc'
  import type { Key } from './i18n'

  /**
   * The start card of a new image (docs/spec/image-editor.md, Start card and canvas size):
   * Open image, Image library, and the new picture's size and background with Start drawing.
   * Its whole surface takes the pointer, so a press on its blank parts does nothing; only a
   * press on the canvas outside it reaches the tool. Loaded when a new image first opens.
   */
  let {
    t,
    onOpen,
    onLibrary,
    libraryHref = '#/image-lib',
    onDraw,
  }: {
    t: (key: Key, params?: Record<string, string | number>) => string
    onOpen: () => void
    /** the host's image library for this blank tab; none: no Image library link */
    onLibrary?: () => void
    /** that library's address (`#/image-lib?new=<tab>`): the control is a link to it */
    libraryHref?: string
    onDraw: (width: number, height: number, transparent: boolean) => void
  } = $props()

  const PRESETS: [number, number][] = [
    [1200, 800],
    [1920, 1080],
    [1080, 1080],
    [1080, 1920],
    [800, 600],
  ]
  let width = $state(1200)
  let height = $state(800)
  let background = $state<'white' | 'transparent'>('white')
  const preset = $derived(
    PRESETS.some(([w, h]) => w === width && h === height) ? `${width}x${height}` : '',
  )

  const side = (n: number) => Math.min(MAX_SIDE, Math.max(1, Math.round(n)))
  const headingId = $props.id()
</script>

<section class="pe-start" aria-labelledby={headingId} data-pe-start>
  <h2 id={headingId}>{t('newImage')}</h2>
  <div class="pe-start-actions">
    <button type="button" class="pe-text-button" onclick={onOpen} data-pe-start-open
      >{t('openImage')}</button
    >
    <!-- a link to the library's address; a modified click is the browser's (a new tab) -->
    {#if onLibrary}<a
        href={libraryHref}
        class="pe-text-button pe-start-link"
        onclick={(event) => {
          if (!plainClick(event)) return
          event.preventDefault()
          onLibrary()
        }}
        data-pe-start-library>{t('libraryButton')}</a
      >{/if}
  </div>
  <div class="pe-start-size">
    <div class="pe-field">
      <span id="{headingId}-size">{t('size')}</span>
      <Select
        value={preset}
        labelledby="{headingId}-size"
        options={[
          ...(preset ? [] : [{ value: '', label: t('pictureSize', { width, height }) }]),
          ...PRESETS.map(([w, h]) => ({
            value: `${w}x${h}`,
            label: t('pictureSize', { width: w, height: h }),
          })),
        ]}
        onchange={(e) => {
          const [w, h] = e.currentTarget.value.split('x').map(Number)
          if (w && h) [width, height] = [w, h]
        }}
        data-pe-start-preset=""
      />
    </div>
    <label
      >{t('width')}
      <UnitField
        unit="px"
        class="pe-number"
        min={1}
        max={MAX_SIDE}
        value={width}
        oninput={(n) => (width = side(n))}
        onCommit={(n) => n !== null && (width = side(n))}
        attrs={{ 'data-pe-start-width': '' }}
      /></label
    >
    <label
      >{t('height')}
      <UnitField
        unit="px"
        class="pe-number"
        min={1}
        max={MAX_SIDE}
        value={height}
        oninput={(n) => (height = side(n))}
        onCommit={(n) => n !== null && (height = side(n))}
        attrs={{ 'data-pe-start-height': '' }}
      /></label
    >
    <div class="pe-field">
      <span id="{headingId}-background">{t('background')}</span>
      <Select
        bind:value={background}
        labelledby="{headingId}-background"
        options={[
          { value: 'white', label: t('colorWhite') },
          { value: 'transparent', label: t('transparent') },
        ]}
        data-pe-start-background=""
      />
    </div>
  </div>
  <button
    type="button"
    class="pe-text-button pe-primary"
    onclick={() => onDraw(width, height, background === 'transparent')}
    data-pe-start-draw>{t('startDrawing')}</button
  >
</section>

<style>
  .pe-start {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    max-width: calc(100% - 32px);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
    padding: 16px 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-8, 8px);
    background: var(--surface);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-menu);
  }
  h2 {
    margin: 0;
    font-size: 15px;
  }
  .pe-start-actions {
    display: flex;
    gap: 8px;
  }
  /* the Image library link looks as the card's buttons do (ImageEditor.svelte's button rule) */
  .pe-start-link {
    cursor: pointer;
    color: inherit;
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-6, 6px);
  }
  .pe-start-link:hover {
    background: var(--bg-hover);
  }
  .pe-start-size {
    display: grid;
    grid-template-columns: repeat(2, auto);
    gap: 8px 12px;
  }
  .pe-start-size :is(label, .pe-field) {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--color-text-secondary);
  }
  /* as wide as its number field, or the unit stands outside it in the wider column */
  .pe-start-size :global(.gladoffice-unit-box) {
    align-self: flex-start;
  }
</style>
