<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Trash2 } from 'lucide'
  import type { Channels } from '@gladoffice/audio-core'
  import { documentOf, soundFileOf } from '@gladoffice/audio-core/gladsound'
  import {
    isKnownRecipe,
    knownParams,
    resolveSynth,
    SOUND_LIMITS,
    SYNTH_RECIPES,
    SYNTH_SPECS,
    type SoundFile,
    type SoundLayer,
    type SynthRecipe,
  } from '@gladoffice/music-core/sound-file'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import MenuButton from '@gladoffice/ui/svelte/MenuButton.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import type { AudioController } from './controller.svelte'
  import type { Key } from './i18n'

  /**
   * The layers of the `.gladsound` at the cursor (docs/spec/sound-effects.md, In the Audio
   * editor): a change makes the sound again and puts it in the old one's place, one undo step.
   */
  let { controller: c, source }: { controller: AudioController; source: Channels } = $props()

  const NAMES: Record<SynthRecipe, Key> = {
    tone: 'recipeTone',
    noise: 'recipeNoise',
    pluck: 'recipePluck',
    bell: 'recipeBell',
    impact: 'recipeImpact',
    tick: 'recipeTick',
  }
  /** the parameters the panel shows, where a layer's recipe has them */
  const PARAMS: { name: string; label: Key; unit: 's' | ''; step: number }[] = [
    { name: 'freq', label: 'layerPitch', unit: '', step: 10 },
    { name: 'toFreq', label: 'layerEndPitch', unit: '', step: 10 },
    { name: 'attack', label: 'duckAttack', unit: 's', step: 0.001 },
    { name: 'decay', label: 'decay', unit: 's', step: 0.01 },
    { name: 'length', label: 'crossfadeLength', unit: 's', step: 0.01 },
  ]

  const sound = $derived(soundFileOf(source)!)
  const readOnly = $derived((void c.version, c.doc.readOnly))

  const nameOf = (recipe: string) => (isKnownRecipe(recipe) ? c.t(NAMES[recipe]) : recipe)

  function change(edit: (next: SoundFile) => void) {
    // the document is JSON; a proxy or a shared part of it never reaches the samples' note
    const next = JSON.parse(JSON.stringify(sound)) as SoundFile
    edit(next)
    try {
      const { channels } = documentOf(next, c.doc.tracks[0]?.name)
      c.message = ''
      c.replaceSource(source, channels(c.rate))
    } catch (error) {
      c.message = error instanceof Error ? error.message : String(error)
    }
  }

  const setLayer = (i: number, key: 'at' | 'gainDb', value: number | null) =>
    value !== null && change((next) => (next.layers[i]![key] = value))

  /** an emptied field is the recipe's own value again */
  const setParam = (i: number, name: string, value: number | null) =>
    change((next) => {
      const params = { ...next.layers[i]!.params }
      if (value === null) delete params[name]
      else params[name] = value
      next.layers[i]!.params = params
    })

  /** a layer's shown parameters: the value, or the recipe's own where the layer sets none */
  function paramsOf(layer: SoundLayer) {
    const { recipe } = layer
    if (!isKnownRecipe(recipe)) return []
    const values = resolveSynth(recipe, knownParams(layer, recipe))
    return PARAMS.flatMap((p) => {
      const spec = SYNTH_SPECS[recipe].params[p.name]
      return spec ? [{ ...p, ...spec, value: (values[p.name] as number | undefined) ?? null }] : []
    })
  }
</script>

<section class="au-layers" aria-label={c.t('soundLayers')} {@attach (node) => keepFocus(node)}>
  <h2>{c.t('soundLayers')}</h2>
  <!-- its items are groups of fields, which a list does not hold -->
  <ul role="none">
    {#each sound.layers as layer, i (i)}
      <li role="group" aria-label={`${i + 1}. ${nameOf(layer.recipe)}`}>
        <span class="au-layer-name">{i + 1}. {nameOf(layer.recipe)}</span>
        <label
          >{c.t('layerStart')}
          <UnitField
            value={layer.at ?? 0}
            unit="s"
            min={SOUND_LIMITS.at[0]}
            max={SOUND_LIMITS.at[1]}
            step={0.01}
            decimals={3}
            disabled={readOnly}
            attrs={{ 'data-command': 'layer.at' }}
            onCommit={(value) => setLayer(i, 'at', value)}
          /></label
        >
        <label
          >{c.t('layerLevel')}
          <UnitField
            value={layer.gainDb ?? 0}
            unit=""
            min={SOUND_LIMITS.gainDb[0]}
            max={SOUND_LIMITS.gainDb[1]}
            step={1}
            decimals={1}
            disabled={readOnly}
            attrs={{ 'data-command': 'layer.gainDb' }}
            onCommit={(value) => setLayer(i, 'gainDb', value)}
          /></label
        >
        {#each paramsOf(layer) as p (p.name)}
          <label
            >{c.t(p.label)}
            <UnitField
              value={p.value}
              unit={p.unit}
              min={p.min}
              max={p.max}
              step={p.step}
              decimals={p.unit ? 4 : 1}
              allowEmpty
              disabled={readOnly}
              attrs={{ 'data-command': `layer.${p.name}` }}
              onCommit={(value) => setParam(i, p.name, value)}
            /></label
          >
        {/each}
        <button
          type="button"
          class="au-icon"
          data-command="layer.remove"
          aria-label={c.t('removeLayer')}
          title={c.t('removeLayer')}
          disabled={readOnly || sound.layers.length === 1}
          onclick={() => change((next) => next.layers.splice(i, 1))}
          ><Icon icon={Trash2} size={14} /></button
        >
      </li>
    {/each}
  </ul>
  {#if !readOnly && sound.layers.length < SOUND_LIMITS.layers}
    <MenuButton
      label={c.t('addLayer')}
      className="au-button"
      items={SYNTH_RECIPES.map((recipe) => ({
        label: c.t(NAMES[recipe]),
        command: `layer.add.${recipe}`,
        run: () => change((next) => next.layers.push({ recipe })),
      }))}
    />
  {/if}
</section>

<style>
  .au-layers {
    flex: none;
    max-height: 45%;
    overflow-y: auto;
    padding: 8px 12px;
    border-top: 1px solid var(--border);
    background: var(--chrome-bg);
    font-size: var(--text-sm);
  }
  h2 {
    margin: 0 0 4px;
    font-size: var(--text-sm);
    font-weight: 600;
  }
  ul {
    margin: 0 0 8px;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 4px 12px;
    padding: 6px 0;
    border-bottom: 1px solid var(--border);
  }
  .au-layer-name {
    width: 88px;
    padding-bottom: 4px;
    overflow-wrap: anywhere;
  }
  label {
    display: grid;
    gap: 2px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
  }
  /* global: the fields are drawn by UnitField */
  label :global(input) {
    width: 80px;
    min-height: 26px;
  }
</style>
