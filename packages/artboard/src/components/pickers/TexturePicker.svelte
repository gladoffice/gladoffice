<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Shuffle, Trash2 } from 'lucide'
  import type { BackgroundImage, TextureBlend, TextureSpec } from '../../types'
  import {
    loadTextures,
    TEXTURE_KINDS,
    TEXTURE_NAMES,
    textureSpec,
    type TextureKind,
  } from '../../textures'
  import { makeRamp } from '../../utils/ramp'
  import { t } from '../../i18n'
  import { designScale } from '../actions'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import SliderRow from '../toolbar/SliderRow.svelte'
  import HexAlphaPicker from './HexAlphaPicker.svelte'

  /**
   * The fill picker's Texture tab (docs/spec/editors.md, Shades and procedural textures):
   * the kinds as live thumbnails, colours, blend, scale, contrast, opacity and seed. The
   * generator is its own chunk, loaded when the tab first opens.
   */
  let {
    image,
    base,
    onChange,
  }: {
    /** the current texture fill, if any */
    image: BackgroundImage | null
    /** the colour under the texture: the shape's fill or the page's colour */
    base: string
    onChange: (image: BackgroundImage | null) => void
  } = $props()

  type Generator = Awaited<ReturnType<typeof loadTextures>>
  let gen = $state.raw<Generator | null>(null)
  void loadTextures().then((m) => (gen = m))

  const spec = $derived(image?.texture ?? null)
  /** which of the two colours the colour picker edits */
  let side = $state<0 | 1>(0)

  const set = (next: TextureSpec) => {
    if (gen) onChange(gen.textureFill(next, designScale()))
  }
  const patch = (p: Partial<TextureSpec>) => {
    if (spec) set({ ...spec, ...p })
  }
  const choose = (kind: TextureKind) =>
    set(textureSpec(kind, spec?.base ?? base, spec ?? undefined))

  /** a texture's thumbnail with the current settings */
  const thumb = (kind: TextureKind) =>
    gen ? gen.textureSrc(textureSpec(kind, spec?.base ?? base, spec ?? undefined), 64) : ''

  function setColours(two: boolean) {
    if (!spec || two === !!spec.colors) return
    if (two) {
      const ground = spec.base === 'transparent' ? '#ffffff' : spec.base
      // the ink: the darkest shade of the ground
      patch({ colors: [makeRamp(ground, 5)[0]!, ground], blend: 'normal', opacity: 1 })
    } else {
      const { colors: _, ...rest } = spec
      set({ ...rest, blend: 'multiply', opacity: 0.6 })
    }
  }

  const BLENDS: { value: TextureBlend; label: string }[] = [
    { value: 'normal', label: 'Normal' },
    { value: 'multiply', label: 'Multiply' },
    { value: 'overlay', label: 'Overlay' },
  ]
</script>

<div data-texture-picker>
  <div class="textures" data-textures>
    {#each TEXTURE_KINDS as kind (kind)}
      <button
        type="button"
        data-texture={kind}
        title={t(TEXTURE_NAMES[kind])}
        aria-label={t(TEXTURE_NAMES[kind])}
        aria-pressed={spec?.kind === kind}
        disabled={!gen}
        class="artboard-checker texture"
        class:on={spec?.kind === kind}
        onclick={() => choose(kind)}
      >
        {#if gen}
          <img src={thumb(kind)} alt="" class="thumb" draggable="false" />
        {/if}
      </button>
    {/each}
  </div>

  {#if spec}
    <div class="section">{t('Colors')}</div>
    <Segmented
      options={[
        { value: 'tint', label: t('Tint'), command: 'picker.texture.Tint' },
        { value: 'two', label: t('Two colors'), command: 'picker.texture.Two colors' },
      ]}
      value={spec.colors ? 'two' : 'tint'}
      onChange={(v) => setColours(v === 'two')}
    />
    {#if spec.colors}
      <div class="sides">
        {#each [0, 1] as const as which (which)}
          <button
            type="button"
            data-texture-side={which ? 'ground' : 'ink'}
            class="side"
            class:on={side === which}
            aria-pressed={side === which}
            onclick={() => (side = which)}
          >
            <span class="chip" style:background={spec.colors[which]}></span>
            {which ? t('Ground') : t('Ink')}
          </button>
        {/each}
      </div>
      <HexAlphaPicker
        color={spec.colors[side]}
        height={96}
        onChange={(c) => {
          const colors = [...spec.colors!] as [string, string]
          colors[side] = c
          patch({ colors })
        }}
      />
    {/if}

    <div class="section">{t('Blend')}</div>
    <Segmented
      options={BLENDS.map((b) => ({ value: b.value, label: t(b.label) }))}
      value={spec.blend}
      onChange={(blend) => patch({ blend })}
    />

    <div class="sliders">
      <SliderRow
        label={t('Scale')}
        command="picker.texture.Scale"
        display="{Math.round(spec.scale * 100)}%"
        value={Math.round(spec.scale * 100)}
        min={25}
        max={400}
        step={5}
        onChange={(v) => patch({ scale: v / 100 })}
      />
      <SliderRow
        label={t('Contrast')}
        command="picker.texture.Contrast"
        display="{Math.round(spec.contrast * 100)}%"
        value={Math.round(spec.contrast * 100)}
        min={0}
        max={100}
        onChange={(v) => patch({ contrast: v / 100 })}
      />
      <SliderRow
        label={t('Opacity')}
        command="picker.texture.Opacity"
        display="{Math.round(spec.opacity * 100)}%"
        value={Math.round(spec.opacity * 100)}
        min={0}
        max={100}
        onChange={(v) => patch({ opacity: v / 100 })}
      />
    </div>

    <div class="actions">
      <button
        type="button"
        data-texture-shuffle
        data-command="picker.texture.Shuffle"
        class="texture-shuffle"
        onclick={() => patch({ seed: (spec.seed + 1 + Math.floor(Math.random() * 9998)) % 10000 })}
      >
        <Icon icon={Shuffle} size={13} />
        {t('Shuffle')}
      </button>
      <button
        type="button"
        data-texture-remove
        data-command="picker.texture.Remove texture"
        title={t('Remove texture')}
        aria-label={t('Remove texture')}
        class="texture-remove"
        onclick={() => onChange(null)}
      >
        <Icon icon={Trash2} size={13} />
      </button>
    </div>
  {/if}
</div>

<style>
  .textures {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.375rem;
  }

  /* the three blend modes are wider than the popover in German */
  .section + :global(.segmented) {
    flex-wrap: wrap;
  }

  .texture {
    height: 2.5rem;
    overflow: hidden;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: color-mix(in oklab, var(--color-ink-200) 70%, transparent);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .texture:hover {
      scale: 105% 105%;
    }
  }

  .texture.on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .thumb {
    display: block;
    height: 100%;
    width: 100%;
    object-fit: cover;
  }

  .sides {
    margin-top: 0.5rem;
    margin-bottom: 0.5rem;
    display: flex;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding: 0.125rem;
  }

  .side {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.375rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .side.on {
    background-color: var(--color-surface);
    color: var(--color-ink-900);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  .chip {
    height: 0.75rem;
    width: 0.75rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .sliders {
    margin-top: 0.75rem;
  }

  .actions {
    margin-top: 0.5rem;
    display: flex;
    gap: 0.5rem;
  }

  .texture-shuffle {
    display: flex;
    height: 1.75rem;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .texture-shuffle:hover {
      background-color: var(--color-ink-50);
    }
  }

  .texture-remove {
    display: flex;
    height: 1.75rem;
    width: 2rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .texture-remove:hover {
      background-color: var(--color-ink-50);
    }
  }

  .section {
    margin-top: 0.75rem;
    margin-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }
</style>
