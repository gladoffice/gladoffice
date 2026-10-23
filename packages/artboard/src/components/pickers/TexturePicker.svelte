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
  import Icon from '../ui/Icon.svelte'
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
    onChange: (image: BackgroundImage | null, transient?: boolean) => void
  } = $props()

  type Generator = Awaited<ReturnType<typeof loadTextures>>
  let gen = $state.raw<Generator | null>(null)
  void loadTextures().then((m) => (gen = m))

  const spec = $derived(image?.texture ?? null)
  /** which of the two colours the colour picker edits */
  let side = $state<0 | 1>(0)

  const set = (next: TextureSpec, transient = false) => {
    if (gen) onChange(gen.textureFill(next, designScale()), transient)
  }
  const patch = (p: Partial<TextureSpec>, transient = false) => {
    if (spec) set({ ...spec, ...p }, transient)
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
  const SECTION = 'mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400'
</script>

<div data-texture-picker>
  <div class="grid grid-cols-5 gap-1.5" data-textures>
    {#each TEXTURE_KINDS as kind (kind)}
      <button
        type="button"
        data-texture={kind}
        title={t(TEXTURE_NAMES[kind])}
        aria-label={t(TEXTURE_NAMES[kind])}
        aria-pressed={spec?.kind === kind}
        disabled={!gen}
        class="artboard-checker h-10 overflow-hidden rounded-md border transition-transform hover:scale-105 {spec?.kind ===
        kind
          ? 'border-brand-500 ring-2 ring-brand-300'
          : 'border-ink-200/70'}"
        onclick={() => choose(kind)}
      >
        {#if gen}
          <img
            src={thumb(kind)}
            alt=""
            class="block h-full w-full object-cover"
            draggable="false"
          />
        {/if}
      </button>
    {/each}
  </div>

  {#if spec}
    <div class={SECTION}>{t('Colors')}</div>
    <Segmented
      options={[
        { value: 'tint', label: t('Tint') },
        { value: 'two', label: t('Two colors') },
      ]}
      value={spec.colors ? 'two' : 'tint'}
      onChange={(v) => setColours(v === 'two')}
    />
    {#if spec.colors}
      <div class="mt-2 mb-2 flex rounded-lg bg-ink-100 p-0.5">
        {#each [0, 1] as const as which (which)}
          <button
            type="button"
            data-texture-side={which ? 'ground' : 'ink'}
            class="flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-xs font-semibold {side ===
            which
              ? 'bg-surface text-ink-900 shadow-sm'
              : 'text-ink-500'}"
            onclick={() => (side = which)}
          >
            <span
              class="h-3 w-3 rounded-sm border border-ink-200"
              style:background={spec.colors[which]}
            ></span>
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
          patch({ colors }, true)
        }}
      />
    {/if}

    <div class={SECTION}>{t('Blend')}</div>
    <Segmented
      options={BLENDS.map((b) => ({ value: b.value, label: t(b.label) }))}
      value={spec.blend}
      onChange={(blend) => patch({ blend })}
    />

    <div class="mt-3">
      <SliderRow
        label={t('Scale')}
        display="{Math.round(spec.scale * 100)}%"
        value={Math.round(spec.scale * 100)}
        min={25}
        max={400}
        step={5}
        onChange={(v) => patch({ scale: v / 100 }, true)}
      />
      <SliderRow
        label={t('Contrast')}
        display="{Math.round(spec.contrast * 100)}%"
        value={Math.round(spec.contrast * 100)}
        min={0}
        max={100}
        onChange={(v) => patch({ contrast: v / 100 }, true)}
      />
      <SliderRow
        label={t('Opacity')}
        display="{Math.round(spec.opacity * 100)}%"
        value={Math.round(spec.opacity * 100)}
        min={0}
        max={100}
        onChange={(v) => patch({ opacity: v / 100 }, true)}
      />
    </div>

    <div class="mt-2 flex gap-2">
      <button
        type="button"
        data-texture-shuffle
        class="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-lg border border-ink-200 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
        onclick={() => patch({ seed: (spec.seed + 1 + Math.floor(Math.random() * 9998)) % 10000 })}
      >
        <Icon icon={Shuffle} size={13} />
        {t('Shuffle')}
      </button>
      <button
        type="button"
        data-texture-remove
        title={t('Remove texture')}
        aria-label={t('Remove texture')}
        class="flex h-7 w-8 items-center justify-center rounded-lg border border-ink-200 text-ink-600 transition-colors hover:bg-ink-50"
        onclick={() => onChange(null)}
      >
        <Icon icon={Trash2} size={13} />
      </button>
    </div>
  {/if}
</div>
