<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { locale, t } from '../../../i18n'
  import { setStageStop, stageStops, type StageTarget } from '../../../stage/edit'
  import { cityLabel, searchCities, type City, type CityNames } from '../../../stage/space/cities'
  import { loadCityNames } from '../../../stage/space/city-names'
  import { OBJECT_SIZE, objectPoses } from '../../../stage/space/motion'
  import { GLOBE_ALTITUDE } from '../../../stage/space/resolve'
  import { stageTrack } from '../../../stage/track'
  import { editor } from '../../../store/editorStore.svelte'
  import type { SpaceStage } from '../../../types-stage'
  import type { SpaceGlobeStop } from '../../../types-stage-space'
  import NumberField from '../../ui/NumberField.svelte'

  let {
    space,
    target,
    stop,
  }: { space: SpaceStage; target: StageTarget; stop: string | undefined } = $props()

  const heading = $props.id()
  const FIELDS = [
    ['lat', 'Latitude|3D space', -90, 90, 0.01],
    ['lon', 'Longitude|3D space', -180, 180, 0.01],
    ['alt', 'Altitude|3D space', 0, 1e7, 1],
  ] as const
  const earth = $derived(space.objects?.find(({ body }) => body === 'earth'))
  const globe = $derived(stop ? space.stops?.[stop]?.globe : undefined)
  const track = $derived(stageTrack(space, stageStops(editor.doc, target), editor.doc))
  const index = $derived(track.stops.findIndex(({ id }) => id === stop))
  const scale = $derived(earth ? (objectPoses(earth, track)[index]?.scale ?? 1) : 1)
  const defaultAltitude = $derived((OBJECT_SIZE / 2) * scale * GLOBE_ALTITUDE)
  let search = $state<{ stop: string; text: string }>()
  const query = $derived(search?.stop === stop ? search?.text : undefined)
  // the cities' names in the interface language; the document keeps the English name
  let names = $state.raw<CityNames>()
  $effect(() => {
    let current = true
    loadCityNames(locale.current).then((loaded) => {
      if (current) names = loaded
    })
    return () => (current = false)
  })
  const results = $derived(searchCities(query ?? '', 8, names))

  function setGlobe(globe: SpaceGlobeStop | null) {
    if (!stop) return
    const id = stop
    editor.mapDocument((doc) => setStageStop(doc, id, { globe }, target))
  }

  function pickCity({ name, lat, lon }: City) {
    setGlobe({ lat, lon, name })
    search = undefined
  }

  function setCoordinate(key: 'lat' | 'lon' | 'alt', value: number) {
    const next = { ...(globe ?? { lat: 0, lon: 0 }), [key]: value }
    if (key !== 'alt') {
      delete next.name
      search = undefined
    }
    setGlobe(next)
  }
</script>

{#if earth && stop && index >= 0}
  {@const id = stop}
  <section aria-labelledby={heading}>
    <h3 id={heading}>{t('Globe stop|3D space')}</h3>
    <div class="artboard-search">
      <input
        class="artboard-search-input"
        type="search"
        aria-label={t('Search a city|3D space')}
        placeholder={t('Search a city|3D space')}
        value={query ?? (globe?.name ? cityLabel(globe.name, names) : '')}
        oninput={(e) => (search = { stop: id, text: e.currentTarget.value })}
      />
    </div>
    {#if results.length}
      <ul>
        {#each results as city (city.name)}
          {@const label = cityLabel(city.name, names)}
          <li><button type="button" onclick={() => pickCity(city)}>{label}</button></li>
        {/each}
      </ul>
    {/if}
    {#each FIELDS as [key, label, min, max, step] (key)}
      {@const value = globe?.[key] ?? (key === 'alt' ? defaultAltitude : 0)}
      <NumberField
        label={t(label)}
        {value}
        {min}
        {max}
        {step}
        width={84}
        blurOnEnter
        onCommit={(next) => {
          if (next !== Math.round(value * 100) / 100) setCoordinate(key, next)
        }}
      />
    {/each}
    <button
      type="button"
      disabled={!globe}
      onclick={() => {
        setGlobe(null)
        search = undefined
      }}
    >
      {t('Not over the globe|3D space')}
    </button>
  </section>
{/if}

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
  section :global(.number-field) {
    justify-content: space-between;
  }
  ul {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li button {
    width: 100%;
    text-align: start;
  }
  button {
    align-self: flex-start;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: var(--color-surface);
    color: var(--color-ink-800);
    padding: 0.3125rem 0.625rem;
    font-size: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    background: var(--color-ink-100);
  }
  button:disabled {
    color: var(--color-ink-400);
  }
</style>
