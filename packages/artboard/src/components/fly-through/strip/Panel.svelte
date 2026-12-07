<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../../i18n'
  import { isVideo } from '../../../video/model'
  import type { MessageKey } from '../../../i18n/en'
  import { editor } from '../../../store/editorStore.svelte'
  import type { FlyThroughTarget } from '../../../fly-through/edit'
  import { assetUrl } from '../../../fly-through/strip/assets'
  import { stripTheme, STRIP_THEMES } from '../../../fly-through/strip/themes'
  import { groundShare } from '../../../fly-through/strip/world'
  import type { SvgAsset } from '../../../host/capabilities'
  import {
    PIECE_MIME,
    PIECE_NAMES,
    placePiece,
    setGround,
    setHero,
    setTheme,
    stripOf,
    type PalettePiece,
  } from './actions'
  import { libraryAssets, readAsset, searchPieces } from './library'
  import Overlay from './Overlay.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /**
   * The strip fly-through's side panel in Fly-through mode (docs/spec/fly-through.md, 4.3): the terrain
   * theme, the ground line, the hero (of the theme's style only) and a palette of the theme's
   * tiles, props, hazards and coins and the library's pieces of its style, dragged onto the
   * canvas (or clicked) to place them in the current stop. Each edit is one undo step.
   */
  let { target, stop }: { target: FlyThroughTarget; stop: string | undefined } = $props()
  const uid = $props.id()

  const THEME_NAMES: Record<string, MessageKey> = {
    meadow: 'Meadow|platformer theme',
    cave: 'Cave|platformer theme',
    park: 'Park|platformer theme',
    toytown: 'Toytown|platformer theme',
    track: 'Running track|platformer theme',
    street: 'City street|platformer theme',
    'snow-town': 'Snowy town|platformer theme',
    'ski-slope': 'Ski slope|platformer theme',
    'ski-jump': 'Ski-jump hill|platformer theme',
    'snow-forest': 'Winter forest|platformer theme',
    alpine: 'Alpine ridge|platformer theme',
    'dirt-track': 'Dirt track|platformer theme',
    pool: 'Swimming pool|platformer theme',
    gym: 'Gymnasium|platformer theme',
    beach: 'Beach|platformer theme',
    'surf-sea': 'Open-water surf|platformer theme',
  }

  const flyThrough = $derived(stripOf(editor.doc, target))
  const theme = $derived(stripTheme(flyThrough?.theme))
  const heroId = $derived(
    flyThrough?.hero === null ? null : (flyThrough?.hero?.asset ?? theme.hero),
  )

  /** pictures of library assets not in the fly-through yet (heroes, search results), and names */
  let pictures = $state<Record<string, string>>({})
  let names = $state<Record<string, string>>({})
  const requested = new Set<string>()
  const picture = (id: string): string | undefined => {
    const svg = flyThrough?.assets?.[id]
    return svg ? assetUrl(svg) : pictures[id]
  }
  // the list of the interface language now (libraryAssets reads it): a late list of the
  // language left behind is never applied
  $effect(() => {
    let live = true
    void libraryAssets().then((list) => {
      if (live) names = Object.fromEntries(list.map((a) => [a.id, a.name]))
    })
    return () => {
      live = false
    }
  })

  let query = $state('')
  let found = $state<SvgAsset[]>([])
  $effect(() => {
    const q = query.trim()
    const style = theme.style
    if (!q) return void (found = [])
    let live = true
    void searchPieces(q, style).then((hits) => {
      if (live) found = hits
    })
    return () => {
      live = false
    }
  })

  const sections = $derived<{ name: MessageKey; pieces: PalettePiece[] }[]>([
    {
      name: 'Tiles|platformer palette',
      pieces: [
        ...theme.pieces.block.map((asset) => ({ role: 'block' as const, asset })),
        { role: 'step' },
        { role: 'gap' },
      ],
    },
    {
      name: 'Props|platformer palette',
      pieces: [
        ...theme.pieces.prop.map((asset) => ({ role: 'prop' as const, asset })),
        ...found.map((a) => ({ role: 'prop' as const, asset: a.id })),
      ],
    },
    {
      name: 'Hazards|platformer palette',
      pieces: theme.pieces.hazard.map((asset) => ({ role: 'hazard', asset })),
    },
    {
      name: 'Coins|platformer palette',
      pieces: theme.pieces.coin.map((asset) => ({ role: 'coin', asset })),
    },
  ])

  // the pictures the panel shows that the fly-through does not hold yet
  $effect(() => {
    const wanted = [...theme.heroes, ...sections.flatMap((s) => s.pieces.map((p) => p.asset))]
    for (const id of wanted) {
      if (!id || flyThrough?.assets?.[id] || requested.has(id)) continue
      requested.add(id)
      void readAsset(id).then((text) => {
        if (text) pictures[id] = assetUrl(text)
      })
    }
  })

  const pieceName = (piece: PalettePiece) =>
    (piece.asset && names[piece.asset]) || t(PIECE_NAMES[piece.role])

  const dragStart = (piece: PalettePiece) => (e: DragEvent) => {
    e.dataTransfer?.setData(PIECE_MIME, JSON.stringify(piece))
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy'
  }
  /** a click places the piece on the ground, to the right of the hero */
  const place = (piece: PalettePiece) => {
    if (!stop) return
    const { width, height } = editor.doc
    void placePiece(target, stop, piece, { x: width * 0.72, y: height * 0.7 }, height)
  }
</script>

<div
  class="fly-through-panel strip-panel"
  data-fly-through-panel="strip"
  data-stop={stop}
  data-page={target.page}
>
  {#if flyThrough}
    <div class="field">
      <span class="section" id="{uid}-terrain">{t('Terrain|platformer fly-through')}</span>
      <Select
        labelledby="{uid}-terrain"
        data-strip-theme=""
        value={theme.id as string}
        options={STRIP_THEMES.map((option) => ({
          value: option.id as string,
          label: t(THEME_NAMES[option.id] ?? 'Platformer|fly-through kind'),
        }))}
        onchange={(e) => void setTheme(target, e.currentTarget.value)}
      />
    </div>

    <label class="field">
      <span class="section">{t('Ground line|platformer fly-through')}</span>
      <input
        type="range"
        class="artboard-range"
        data-strip-ground
        min="50"
        max="95"
        step="1"
        value={Math.round(groundShare(flyThrough) * 100)}
        onchange={(e) => setGround(target, Number(e.currentTarget.value) / 100)}
      />
    </label>

    <div class="section">{t('Hero|platformer fly-through')}</div>
    <div class="grid heroes">
      <button
        type="button"
        class="tile none"
        data-strip-hero="none"
        aria-pressed={heroId === null}
        onclick={() => void setHero(target, null)}>{t('None')}</button
      >
      {#each theme.heroes as id (id)}
        {@const src = picture(id)}
        <button
          type="button"
          class="tile"
          data-strip-hero={id}
          aria-pressed={heroId === id}
          aria-label={names[id] ?? t('Hero|platformer fly-through')}
          title={names[id]}
          onclick={() => void setHero(target, id)}
        >
          {#if src}<img {src} alt="" class:pixel={theme.style === 'pixel'} />{/if}
        </button>
      {/each}
    </div>

    <input
      class="search"
      type="search"
      placeholder={t('Search')}
      aria-label={t('Search')}
      bind:value={query}
    />
    {#each sections as section (section.name)}
      <div class="section">{t(section.name)}</div>
      <div class="grid">
        {#each section.pieces as piece (`${piece.role}:${piece.asset ?? ''}`)}
          {@const src = (piece.asset && picture(piece.asset)) || undefined}
          <button
            type="button"
            class="tile"
            draggable="true"
            data-strip-piece={piece.role}
            data-asset={piece.asset}
            title={pieceName(piece)}
            aria-label={pieceName(piece)}
            ondragstart={dragStart(piece)}
            onclick={() => place(piece)}
          >
            {#if src}
              <img {src} alt="" draggable="false" class:pixel={theme.style === 'pixel'} />
            {:else if !piece.asset}
              <span class="glyph" data-role={piece.role}></span>
            {/if}
          </button>
        {/each}
      </div>
    {/each}
    <p class="hint">
      {isVideo(editor.doc)
        ? t('Drag a piece onto the scene to place it.|platformer palette')
        : t('Drag a piece onto the slide to place it.|platformer palette')}
    </p>
    <Overlay {target} {stop} />
  {/if}
</div>

<style>
  .strip-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .section {
    margin-top: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .search {
    height: 2rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    padding-inline: 0.5rem;
    background: var(--color-surface);
    color: var(--color-ink-700);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .tile {
    display: flex;
    aspect-ratio: 1;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: var(--color-ink-50);
    padding: 0.25rem;
    color: var(--color-ink-600);
    font-size: 11px;
    cursor: pointer;
  }

  .tile:hover {
    border-color: var(--color-brand-600);
  }

  .tile[aria-pressed='true'] {
    border-color: var(--color-brand-600);
    background: var(--color-brand-50);
  }

  .tile img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }

  .tile img.pixel {
    image-rendering: pixelated;
  }

  /* a step: a raised block of ground; a gap: a hole in it */
  .glyph {
    width: 70%;
    height: 40%;
    border-bottom: 3px solid var(--color-ink-500);
  }

  .glyph[data-role='step'] {
    border: 2px solid var(--color-ink-500);
    border-bottom-width: 3px;
    background: var(--color-ink-200);
  }

  .glyph[data-role='gap'] {
    border-bottom-style: dashed;
  }

  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--color-ink-500);
  }
</style>
