<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { formatColor, parseColor } from '@gladoffice/ui/color'
  import { t } from '../../../i18n'
  import {
    setFlyThrough,
    flyThroughOf,
    flyThroughStops,
    type FlyThroughTarget,
  } from '../../../fly-through/edit'
  import { spaceShot } from '../../../fly-through/space/planes'
  import { flyThroughTrack } from '../../../fly-through/track'
  import { editor } from '../../../store/editorStore.svelte'
  import type { SpaceFlyThrough } from '../../../types-fly-through'
  import type { SpaceEnvironment } from '../../../types-fly-through-space'

  let {
    space,
    target,
    stop,
  }: { space: SpaceFlyThrough; target: FlyThroughTarget; stop: string | undefined } = $props()

  const heading = $props.id()
  const SKIES = [
    ['day', 'Day|3D space sky'],
    ['dusk', 'Dusk|3D space sky'],
    ['night', 'Night|3D space sky'],
    ['space', 'Space|3D space sky'],
  ] as const
  const DEFAULT_FOG_COLOR = '#cfd8e3'
  const environment = $derived(space.environment)
  const sky = $derived(environment?.sky ?? '')
  const fog = $derived(environment?.fog)
  const fogColor = $derived(parseColor(fog?.color ?? ''))
  const clouds = $derived(environment?.clouds?.[0])
  const refs = $derived(flyThroughStops(editor.doc, target))
  const index = $derived(refs.findIndex(({ id }) => id === stop))

  function setEnvironment<K extends keyof SpaceEnvironment>(key: K, value: SpaceEnvironment[K]) {
    editor.mapDocument((doc) => {
      const flyThrough = flyThroughOf(doc, target)
      if (flyThrough?.kind !== 'space') return
      const next = { ...flyThrough.environment }
      if (value === undefined) delete next[key]
      else next[key] = value
      setFlyThrough(doc, { ...flyThrough, environment: next }, target)
    })
  }

  function setClouds(kind: string) {
    if (!kind) {
      setEnvironment('clouds', undefined)
    } else if (index >= 0) {
      const track = flyThroughTrack(space, refs, editor.doc)
      const { view } = spaceShot(track, index, space).stops[index]!
      setEnvironment('clouds', [{ kind, at: [...view.target], spread: [8000, 1500, 8000] }])
    }
  }
</script>

<section aria-labelledby={heading}>
  <h3 id={heading}>{t('Environment|3D space')}</h3>
  <label>
    <span>{t('Sky|3D space')}</span>
    <select
      class="artboard-select"
      value={sky}
      onchange={(e) => setEnvironment('sky', e.currentTarget.value || undefined)}
    >
      <option value="">{t('None')}</option>
      {#each SKIES as [value, label] (value)}
        <option {value}>{t(label)}</option>
      {/each}
      {#if sky && !SKIES.some(([value]) => value === sky)}
        <option value={sky}>{sky}</option>
      {/if}
    </select>
  </label>
  <label>
    <span>{t('Stars|3D space')}</span>
    <input
      class="artboard-range"
      type="range"
      min="0"
      max="1"
      step="0.01"
      value={environment?.stars ?? 0}
      onchange={(e) => setEnvironment('stars', e.currentTarget.valueAsNumber)}
    />
  </label>
  <label>
    <span>{t('Fog|3D space')}</span>
    <input
      type="checkbox"
      checked={!!fog}
      onchange={(e) =>
        setEnvironment('fog', e.currentTarget.checked ? { near: 2000, far: 20000 } : null)}
    />
  </label>
  {#if fog}
    <label>
      <span>{t('Fog colour|3D space')}</span>
      <input
        type="color"
        value={fogColor ? formatColor({ ...fogColor, a: 1 }) : DEFAULT_FOG_COLOR}
        onchange={(e) => setEnvironment('fog', { ...fog, color: e.currentTarget.value })}
      />
    </label>
  {/if}
  <label>
    <span>{t('Clouds|3D space')}</span>
    <select
      class="artboard-select"
      value={clouds ? (clouds.kind === 'particles' ? 'particles' : 'puffs') : ''}
      onchange={(e) => setClouds(e.currentTarget.value)}
    >
      <option value="">{t('None')}</option>
      <option value="puffs" disabled={index < 0}>{t('Puffs|3D space clouds')}</option>
      <option value="particles" disabled={index < 0}>{t('Particles|3D space clouds')}</option>
    </select>
  </label>
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--color-ink-200);
  }
  h3 {
    margin: 0;
    font-size: inherit;
    font-weight: 600;
    color: var(--color-ink-600);
  }
  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  select {
    max-width: 65%;
  }
  .artboard-range {
    width: 55%;
  }
  input,
  select {
    cursor: pointer;
  }
</style>
