<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { locale, t } from '../../../i18n'
  import {
    setFlyThroughStop,
    flyThroughStops,
    type FlyThroughTarget,
  } from '../../../fly-through/edit'
  import { cityLabel, type CityNames } from '../../../fly-through/space/cities'
  import { loadCityNames } from '../../../fly-through/space/city-names'
  import { loadPlaceNames } from '../../../fly-through/space/place-names'
  import {
    PLACE_TYPE_LABEL,
    searchPlaces,
    type GlobePlace,
  } from '../../../fly-through/space/places'
  import { earthRadiusAt } from '../../../fly-through/space/motion'
  import { GLOBE_ALTITUDE } from '../../../fly-through/space/resolve'
  import { flyThroughTrack } from '../../../fly-through/track'
  import { editor } from '../../../store/editorStore.svelte'
  import type { SpaceFlyThrough } from '../../../types-fly-through'
  import type { SpaceGlobeStop } from '../../../types-fly-through-space'
  import NumberField from '../../ui/NumberField.svelte'

  let {
    space,
    target,
    stop,
  }: { space: SpaceFlyThrough; target: FlyThroughTarget; stop: string | undefined } = $props()

  const heading = $props.id()
  /** latitude and longitude in degrees; the altitude in the scene's own units (no symbol) */
  const FIELDS = [
    ['lat', 'Latitude|3D space', -90, 90, 0.01, '°'],
    ['lon', 'Longitude|3D space', -180, 180, 0.01, '°'],
    ['alt', 'Altitude|3D space', 0, 1e7, 1, undefined],
  ] as const
  const earth = $derived(space.objects?.find(({ body }) => body === 'earth'))
  const globe = $derived(stop ? space.stops?.[stop]?.globe : undefined)
  const track = $derived(flyThroughTrack(space, flyThroughStops(editor.doc, target), editor.doc))
  const index = $derived(track.stops.findIndex(({ id }) => id === stop))
  const radius = $derived(earthRadiusAt(space, track, index) ?? 0)
  const defaultAltitude = $derived(radius * GLOBE_ALTITUDE)
  let search = $state<{ stop: string; text: string }>()
  const query = $derived(search?.stop === stop ? search?.text : undefined)
  // the cities' and places' names in the interface language; the document keeps the English name
  let names = $state.raw<CityNames>()
  $effect(() => {
    let current = true
    const lang = locale.current
    Promise.all([loadCityNames(lang), loadPlaceNames(lang)]).then(([cities, places]) => {
      if (current) names = { ...cities, ...places }
    })
    return () => (current = false)
  })
  const results = $derived(searchPlaces(query ?? '', 8, names))

  function setGlobe(globe: SpaceGlobeStop | null) {
    if (!stop) return
    const id = stop
    editor.mapDocument((doc) => setFlyThroughStop(doc, id, { globe }, target))
  }

  /** a city keeps the default altitude; a place takes the one that frames it */
  function pick({ name, lat, lon, alt }: GlobePlace) {
    setGlobe(alt === undefined ? { lat, lon, name } : { lat, lon, alt: alt * radius, name })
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
        {#each results as place (`${place.type}:${place.name}`)}
          {@const label = `${cityLabel(place.name, names)} · ${t(PLACE_TYPE_LABEL[place.type])}`}
          <li><button type="button" onclick={() => pick(place)}>{label}</button></li>
        {/each}
      </ul>
    {/if}
    {#each FIELDS as [key, label, min, max, step, unit] (key)}
      {@const value = globe?.[key] ?? (key === 'alt' ? defaultAltitude : 0)}
      <NumberField
        label={t(label)}
        {value}
        {min}
        {max}
        {step}
        {unit}
        width={unit ? 64 : 84}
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
