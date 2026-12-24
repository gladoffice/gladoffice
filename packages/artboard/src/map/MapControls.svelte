<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Map as MapIcon, X } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import { locale, t } from '../i18n'
  import { editor } from '../store/editorStore.svelte'
  import { toast } from '../components/overlays.svelte'
  import IconBtn from '../components/ui/IconBtn.svelte'
  import Popover from '../components/ui/Popover.svelte'
  import Switch from '../components/ui/Switch.svelte'
  import type { GroupElement, MapColorKey, MapSpec } from '../types'
  import type { MapVehicle } from '../types-map'
  import { OpError } from '@gladoffice/platform/op-catalog'
  import { applyMapOp, MapNameError, type MapOp } from '../agent/map-ops'
  import { fetchGeo, loadGeo } from '../agent/map-context'
  import { mapColors, projectionOf, type GeoData } from './build'

  /**
   * A selected map's panel (docs/spec/map-element.md, 4): region, projection, places,
   * routes, highlighted countries, states and colours, each change one undo step through
   * the agent's own map ops. Loaded when a map is first selected (lazy-parts.ts).
   */
  let { el }: { el: GroupElement & { map: MapSpec } } = $props()

  let geo = $state.raw<GeoData>()
  let place = $state('')
  let country = $state('')
  // undefined: the select takes the first place
  let from = $state<string>()
  let to = $state<string>()
  let busy = $state(false)

  const failed = () => toast(t('The map data could not be loaded'))
  const ensure = async (states = !!el.map.states) => {
    if (!geo || (states && !geo.regions)) geo = await loadGeo(fetchGeo, states)
    return geo
  }

  type Without<T> = T extends unknown ? Omit<T, 'id'> : never
  const run = async (op: Without<Exclude<MapOp, { op: 'addMap' }>>) => {
    busy = true
    try {
      const data = await ensure('states' in op && op.states === true ? true : undefined)
      let offPage = false
      // a refused op throws out of the edit, which then changes nothing
      editor.mapDocument((doc) => {
        offPage = !!applyMapOp(doc, { ...op, id: el.id } as MapOp, { geo: data }).warnings
      })
      if (offPage) toast(t('The map reaches off the page; move or resize it'))
      return true
    } catch (error) {
      if (error instanceof MapNameError)
        toast(
          error.kind === 'repeated'
            ? t('The map already has {name}', { name: error.name })
            : t('No city or country called {name} in the map data', { name: error.name }),
        )
      else if (error instanceof OpError) toast(error.message)
      else failed()
      return false
    } finally {
      busy = false
    }
  }

  const spec = $derived(el.map)
  const places = $derived(spec.places ?? [])
  const regionValue = $derived(
    spec.region === 'world' ? 'world' : 'country' in spec.region ? spec.region.country : 'box',
  )
  const regionOptions = $derived([
    { value: 'world', label: t('World') },
    ...(regionValue === 'box' ? [{ value: 'box', label: t('Custom area') }] : []),
    ...(geo?.countries ?? [])
      .filter((c) => c.id)
      .map((c) => ({ value: c.id, label: c.name }))
      .sort((a, b) => a.label.localeCompare(b.label, locale.current)),
  ])
  const placeOptions = $derived(places.map((p) => ({ value: p.name, label: p.name })))
  const colors = $derived(mapColors(editor.doc, spec))
  const colorLabels = $derived<[MapColorKey, string][]>([
    ['land', t('Land|map colour')],
    ['water', t('Water')],
    ['border', t('Borders|map colour')],
    ['highlight', t('Highlight')],
    ['route', t('Routes')],
  ])
  const countryName = (id: string) => geo?.countries.find((c) => c.id === id)?.name ?? id
  const vehicleOptions = $derived([
    { value: 'none', label: t('None') },
    { value: 'plane', label: t('Plane|map vehicle') },
    { value: 'rocket', label: t('Rocket|map vehicle') },
    { value: 'car', label: t('Car|map vehicle') },
    { value: 'ship', label: t('Ship|map vehicle') },
  ])
  let zoomTo = $state('')
</script>

<Popover align="start" width={300}>
  {#snippet trigger(open)}
    <IconBtn
      data-map-controls
      data-command="toolbar.map.Map"
      label={t('Map')}
      active={open}
      onclick={() => void ensure().catch(failed)}
    >
      <Icon icon={MapIcon} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="map-panel" data-map-panel aria-busy={busy}>
      <div class="row">
        <span class="label">{t('Region')}</span>
        <Select
          label={t('Region')}
          value={regionValue}
          options={regionOptions}
          data-map-region
          onchange={(e) => {
            const v = e.currentTarget.value
            if (v !== 'box') void run({ op: 'setMap', region: v === 'world' ? 'world' : v })
          }}
        />
      </div>
      <div class="row">
        <span class="label">{t('Projection')}</span>
        <Select
          label={t('Projection')}
          value={projectionOf(spec)}
          options={[
            { value: 'equal-earth', label: t('Equal Earth') },
            { value: 'mercator', label: t('Mercator') },
          ]}
          data-map-projection
          onchange={(e) =>
            void run({
              op: 'setMap',
              projection: e.currentTarget.value as 'equal-earth' | 'mercator',
            })}
        />
      </div>

      <div class="head">{t('Places')}</div>
      {#each places as p (p.name)}
        <div class="item" data-map-place={p.name}>
          <span>{p.name}</span>
          <button
            type="button"
            class="remove"
            aria-label={t('Remove {name}', { name: p.name })}
            onclick={() => void run({ op: 'removeMapPlace', name: p.name })}
            ><Icon icon={X} size={12} /></button
          >
        </div>
      {/each}
      <form
        class="add"
        onsubmit={async (e) => {
          e.preventDefault()
          if (place.trim() && (await run({ op: 'addMapPlace', name: place.trim() }))) place = ''
        }}
      >
        <input
          type="text"
          bind:value={place}
          placeholder={t('City or country')}
          aria-label={t('Add a place')}
          data-map-place-input
        />
        <button type="submit" class="add-btn" disabled={busy}>{t('Add')}</button>
      </form>

      <div class="head">{t('Routes')}</div>
      {#each spec.routes ?? [] as r (`${r.from}\n${r.to}`)}
        <div class="item" data-map-route>
          <span>{r.from} → {r.to}</span>
          <button
            type="button"
            class="remove"
            aria-label={t('Remove {name}', { name: `${r.from} → ${r.to}` })}
            onclick={() => void run({ op: 'removeMapRoute', from: r.from, to: r.to })}
            ><Icon icon={X} size={12} /></button
          >
        </div>
        <div class="row route-style" data-map-route-style>
          <ColorDropdown
            label={t('Color')}
            value={r.color ?? colors.route}
            live={false}
            onPick={(hex) =>
              void run({ op: 'setMapRoute', from: r.from, to: r.to, color: hex ?? null })}
          />
          <Select
            label={t('Line')}
            value={r.dash ?? 'solid'}
            options={[
              { value: 'solid', label: t('Solid') },
              { value: 'dashed', label: t('Dashed') },
              { value: 'dotted', label: t('Dotted') },
            ]}
            onchange={(e) => {
              const v = e.currentTarget.value
              const dash = v === 'solid' ? null : (v as 'dashed' | 'dotted')
              void run({ op: 'setMapRoute', from: r.from, to: r.to, dash })
            }}
          />
          <Select
            label={t('Vehicle|map route')}
            value={r.vehicle ?? 'none'}
            options={vehicleOptions}
            data-map-vehicle
            onchange={(e) => {
              const v = e.currentTarget.value as MapVehicle | 'none'
              void run({
                op: 'setMapRoute',
                from: r.from,
                to: r.to,
                vehicle: v === 'none' ? null : v,
              })
            }}
          />
          <Switch
            label={t('Arrow')}
            on={!!r.arrow}
            onChange={(on) => void run({ op: 'setMapRoute', from: r.from, to: r.to, arrow: on })}
          />
        </div>
      {/each}
      {#if places.length > 1}
        <div class="add">
          <Select
            label={t('From|map route')}
            bind:value={from}
            options={placeOptions}
            data-map-from
          />
          <Select label={t('To|map route')} bind:value={to} options={placeOptions} data-map-to />
          <button
            type="button"
            class="add-btn"
            data-map-add-route
            disabled={busy || !from || !to || from === to}
            onclick={() => from && to && void run({ op: 'addMapRoute', from, to })}
            >{t('Add')}</button
          >
        </div>
      {/if}

      <div class="head">{t('Highlighted countries')}</div>
      {#each spec.highlights ?? [] as id (id)}
        <div class="item">
          <span>{countryName(id)}</span>
          <button
            type="button"
            class="remove"
            aria-label={t('Remove {name}', { name: countryName(id) })}
            onclick={() => void run({ op: 'highlightCountries', countries: [id], on: false })}
            ><Icon icon={X} size={12} /></button
          >
        </div>
      {/each}
      <form
        class="add"
        onsubmit={async (e) => {
          e.preventDefault()
          if (
            country.trim() &&
            (await run({ op: 'highlightCountries', countries: [country.trim()] }))
          )
            country = ''
        }}
      >
        <input
          type="text"
          bind:value={country}
          placeholder={t('Country')}
          aria-label={t('Highlight a country')}
          data-map-highlight-input
        />
        <button type="submit" class="add-btn" disabled={busy}>{t('Add')}</button>
      </form>

      <div class="head">{t('Camera')}</div>
      <form
        class="add"
        onsubmit={async (e) => {
          e.preventDefault()
          if (zoomTo.trim() && (await run({ op: 'addMapCameraMove', view: zoomTo.trim() })))
            zoomTo = ''
        }}
      >
        <input
          type="text"
          bind:value={zoomTo}
          placeholder={t('Zoom to a country or place')}
          aria-label={t('Zoom to a country or place')}
          data-map-camera-input
        />
        <button type="submit" class="add-btn" disabled={busy}>{t('Add')}</button>
        {#if spec.camera}
          <button
            type="button"
            class="add-btn"
            onclick={() => void run({ op: 'setMapCamera', view: null })}>{t('Clear')}</button
          >
        {/if}
      </form>

      <Switch
        label={t('States and provinces')}
        on={!!spec.states}
        onChange={(on) => void run({ op: 'setMap', states: on })}
      />
      <div class="colors">
        {#each colorLabels as [key, label] (key)}
          <ColorDropdown
            {label}
            value={colors[key]}
            live={false}
            onPick={(hex) => {
              if (hex) void run({ op: 'setMap', colors: { [key]: hex } })
            }}
          />
        {/each}
      </div>
    </div>
  {/snippet}
</Popover>

<style>
  .map-panel {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding: 0.75rem;
    font-size: 0.75rem;
    color: var(--color-ink-700);
    max-height: 70vh;
    overflow-y: auto;
  }

  .row,
  .add,
  .item {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .label {
    width: 5rem;
    flex-shrink: 0;
  }

  .head {
    margin-top: 0.375rem;
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .item span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .add input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    padding: 0.25rem 0.5rem;
    background: var(--color-surface);
    color: var(--color-ink-800);
  }

  .add-btn,
  .remove {
    cursor: pointer;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: transparent;
    color: var(--color-ink-700);
    padding: 0.25rem 0.5rem;
  }

  .remove {
    border: 0;
    padding: 0.125rem;
  }

  .route-style {
    flex-wrap: wrap;
    padding-left: 0.75rem;
  }

  .colors {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }
</style>
