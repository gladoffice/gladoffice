<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { isComposing } from '@gladoffice/ui/composing'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import ColorField from './ColorField.svelte'
  import type { SceneController } from './controller.svelte'
  import { primitiveDefaults, type SceneNode, type Vec3 } from './core'
  import type { Key } from './i18n'
  import NumberField from './NumberField.svelte'

  /**
   * The properties panel (docs/spec/scene3d.md, The editor › Properties): name, Transform,
   * Object (a primitive's sizes or a recipe's sliders), Material, Light and Camera for the
   * selection; Scene with nothing selected. A drag of a slider or a number is one undo step.
   */
  let { controller }: { controller: SceneController } = $props()
  const uid = $props.id()
  const c = $derived(controller)
  const node = $derived(c.selected)
  const end = () => void c.endLive()
  /** a recipe slider's value while it is dragged, applied on release */
  let dragged = $state<{ id: string; param: string; value: number } | null>(null)

  const parts = [
    // shown to what fits a third of the row: centimetres, tenths of a degree (Properties)
    { part: 'position', key: 'position', step: 0.1, digits: 2 },
    { part: 'rotation', key: 'rotation', step: 1, digits: 1 },
    { part: 'scale', key: 'scale', step: 0.01, digits: 2 },
  ] as const
  const axes = ['X', 'Y', 'Z'] as const

  /** a primitive's sizes: its defaults, then its own values */
  function sizes(n: SceneNode): [string, number][] {
    return Object.entries({ ...(n.shape ? primitiveDefaults(n.shape) : {}), ...n.params })
  }
  const paramLabel = (key: string) => {
    const k = `param_${key}`
    return k in c.strings ? c.t(k as Key) : key
  }

  function pickPicture(n: SceneNode) {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/png,image/jpeg,image/webp'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (file)
        await c.setPicture(n.id, {
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })
    }
    input.click()
  }
</script>

<div class="s3-props" aria-busy={c.building > 0}>
  <h2 class="s3-heading">{c.t('properties')}</h2>
  {#if c.selection.length > 1}
    <p class="s3-note">{c.t('manySelected', { n: c.selection.length })}</p>
  {:else if node}
    {@const n = node}
    <section aria-label={c.t('name')}>
      <label class="s3-field">
        <span>{c.t('name')}</span>
        <input
          class="s3-text-input"
          value={n.name}
          onchange={(event) => void c.rename(n.id, event.currentTarget.value)}
          onkeydown={(event) => {
            if (event.key === 'Enter' && !isComposing(event))
              void c.rename(n.id, event.currentTarget.value)
          }}
        />
      </label>
    </section>

    <section aria-labelledby="s3-transform">
      <h3 id="s3-transform">{c.t('transform')}</h3>
      {#each parts as { part, key, step, digits } (part)}
        <div class="s3-vec" role="group" aria-label={c.t(key)}>
          <span class="s3-vec-label">{c.t(key)}</span>
          {#each axes as axis, i (axis)}
            <NumberField
              label={axis}
              value={(n[part] as Vec3)[i]!}
              {step}
              {digits}
              unit={part === 'rotation' ? '°' : undefined}
              onChange={(v, drag) => void c.setTransform(n.id, part, i as 0 | 1 | 2, v, drag)}
              onEnd={end}
            />
          {/each}
        </div>
      {/each}
    </section>

    {#if n.kind === 'primitive'}
      <section aria-labelledby="s3-object">
        <h3 id="s3-object">{c.t('object')}</h3>
        {#each sizes(n) as [key, value] (key)}
          <NumberField
            label={paramLabel(key)}
            {value}
            step={key === 'segments' ? 1 : 0.01}
            integer={key === 'segments'}
            min={key === 'segments' ? 8 : 0.01}
            max={key === 'segments' ? 128 : Infinity}
            onChange={(v, drag) => void c.setParams(n.id, { [key]: v }, drag)}
            onEnd={end}
          />
        {/each}
      </section>
    {:else if n.kind === 'recipe' && c.recipe(n.id)}
      {@const recipe = c.recipe(n.id)!}
      <section aria-labelledby="s3-object">
        <h3 id="s3-object">{recipe.name || c.t('object')}</h3>
        {#if c.building}<p class="s3-note" role="status">{c.t('building')}</p>{/if}
        {#each recipe.params ?? [] as param (param.id)}
          <NumberField
            label={param.label ?? param.id}
            value={dragged?.id === n.id && dragged.param === param.id
              ? dragged.value
              : (n.params?.[param.id] ?? param.value)}
            min={param.min}
            max={param.max}
            step={param.step ?? (param.integer ? 1 : (param.max - param.min) / 100)}
            integer={param.integer}
            slider
            onChange={(v, drag) => {
              // a rebuild can take seconds: a drag shows its value and builds on release
              if (drag) dragged = { id: n.id, param: param.id, value: v }
              else void c.setRecipeParams(n.id, { [param.id]: v })
            }}
            onEnd={() => {
              const last = dragged
              dragged = null
              if (last) void c.setRecipeParams(last.id, { [last.param]: last.value })
            }}
          />
        {/each}
      </section>
    {/if}

    {#if n.material}
      {@const m = n.material}
      <section aria-labelledby="s3-material">
        <h3 id="s3-material">{c.t('material')}</h3>
        <ColorField
          controller={c}
          label={c.t('color')}
          value={m.color ?? '#ffffff'}
          onPick={(color) => color && void c.setMaterial(n.id, { color })}
        />
        <NumberField
          label={c.t('metalness')}
          value={m.metalness ?? 0}
          min={0}
          max={1}
          step={0.01}
          slider
          onChange={(v, drag) => void c.setMaterial(n.id, { metalness: v }, drag)}
          onEnd={end}
        />
        <NumberField
          label={c.t('roughness')}
          value={m.roughness ?? 1}
          min={0}
          max={1}
          step={0.01}
          slider
          onChange={(v, drag) => void c.setMaterial(n.id, { roughness: v }, drag)}
          onEnd={end}
        />
        <ColorField
          controller={c}
          label={c.t('emissive')}
          value={m.emissive ?? '#000000'}
          onPick={(emissive) => emissive && void c.setMaterial(n.id, { emissive })}
        />
        <NumberField
          label={c.t('emissiveStrength')}
          value={m.emissiveIntensity ?? 1}
          min={0}
          max={10}
          step={0.1}
          slider
          onChange={(v, drag) => void c.setMaterial(n.id, { emissiveIntensity: v }, drag)}
          onEnd={end}
        />
        <NumberField
          label={c.t('opacity')}
          value={m.opacity ?? 1}
          min={0}
          max={1}
          step={0.01}
          slider
          onChange={(v, drag) => void c.setMaterial(n.id, { opacity: v }, drag)}
          onEnd={end}
        />
        <label class="s3-check">
          <input
            type="checkbox"
            checked={m.doubleSided ?? false}
            onchange={(event) =>
              void c.setMaterial(n.id, { doubleSided: event.currentTarget.checked })}
          />
          {c.t('doubleSided')}
        </label>
        <div class="s3-row-buttons">
          <span class="s3-vec-label">{c.t('picture')}</span>
          <button type="button" class="s3-button" onclick={() => pickPicture(n)}
            >{c.t('choosePicture')}</button
          >
          {#if m.map}
            <button type="button" class="s3-button" onclick={() => void c.setPicture(n.id, null)}
              >{c.t('removePicture')}</button
            >
          {/if}
        </div>
      </section>
    {/if}

    {#if n.light}
      {@const l = n.light}
      <section aria-labelledby="s3-light">
        <h3 id="s3-light">{c.t('light')}</h3>
        <ColorField
          controller={c}
          label={c.t('color')}
          value={l.color}
          onPick={(color) => color && void c.setParams(n.id, { color })}
        />
        <NumberField
          label={c.t('intensity')}
          value={l.intensity}
          min={0}
          max={100}
          step={0.1}
          slider
          onChange={(v, drag) => void c.setParams(n.id, { intensity: v }, drag)}
          onEnd={end}
        />
        {#if l.light !== 'directional'}
          <NumberField
            label={c.t('range')}
            value={l.range ?? 0}
            min={0}
            max={1000}
            step={0.1}
            onChange={(v, drag) => void c.setParams(n.id, { range: v }, drag)}
            onEnd={end}
          />
        {/if}
        {#if l.light === 'spot'}
          <NumberField
            label={c.t('angle')}
            unit="°"
            value={l.angle ?? 30}
            min={1}
            max={90}
            step={1}
            slider
            onChange={(v, drag) => void c.setParams(n.id, { angle: v }, drag)}
            onEnd={end}
          />
          <NumberField
            label={c.t('softness')}
            value={l.penumbra ?? 0}
            min={0}
            max={1}
            step={0.01}
            slider
            onChange={(v, drag) => void c.setParams(n.id, { penumbra: v }, drag)}
            onEnd={end}
          />
        {/if}
        <label class="s3-check">
          <input
            type="checkbox"
            checked={l.castShadow ?? false}
            onchange={(event) =>
              void c.setParams(n.id, { castShadow: event.currentTarget.checked })}
          />
          {c.t('castShadow')}
        </label>
      </section>
    {/if}

    {#if n.camera}
      {@const cam = n.camera}
      <section aria-labelledby="s3-camera">
        <h3 id="s3-camera">{c.t('camera')}</h3>
        <div class="s3-field">
          <span id="{uid}-camera-kind">{c.t('cameraKind')}</span>
          <LazySelect
            class="s3-select"
            labelledby="{uid}-camera-kind"
            value={cam.camera}
            options={[
              { value: 'perspective', label: c.t('perspective') },
              { value: 'orthographic', label: c.t('orthographic') },
            ]}
            onchange={(event) => void c.setParams(n.id, { camera: event.currentTarget.value })}
          />
        </div>
        {#if cam.camera === 'perspective'}
          <NumberField
            label={c.t('fieldOfView')}
            unit="°"
            value={cam.fov ?? 50}
            min={5}
            max={150}
            step={1}
            slider
            onChange={(v, drag) => void c.setParams(n.id, { fov: v }, drag)}
            onEnd={end}
          />
        {:else}
          <NumberField
            label={c.t('size')}
            value={cam.size ?? 5}
            min={0.01}
            step={0.1}
            onChange={(v, drag) => void c.setParams(n.id, { size: v }, drag)}
            onEnd={end}
          />
        {/if}
        <NumberField
          label={c.t('near')}
          value={cam.near}
          min={0.001}
          step={0.01}
          onChange={(v, drag) => void c.setParams(n.id, { near: v }, drag)}
          onEnd={end}
        />
        <NumberField
          label={c.t('far')}
          value={cam.far}
          min={0.01}
          step={1}
          onChange={(v, drag) => void c.setParams(n.id, { far: v }, drag)}
          onEnd={end}
        />
        <div class="s3-row-buttons">
          <button
            type="button"
            class="s3-button"
            aria-pressed={c.lookingThrough === n.id}
            onclick={() => c.lookThrough(c.lookingThrough === n.id ? null : n.id)}
            >{c.t('lookThrough')}</button
          >
          <button
            type="button"
            class="s3-button"
            aria-pressed={c.settings.activeCamera === n.id}
            onclick={() =>
              void c.setScene({ activeCamera: c.settings.activeCamera === n.id ? null : n.id })}
            >{c.t('useAsRenderCamera')}</button
          >
        </div>
      </section>
    {/if}
  {:else}
    {@const s = c.settings}
    <section aria-labelledby="s3-scene">
      <h3 id="s3-scene">{c.t('scene')}</h3>
      <ColorField
        controller={c}
        label={c.t('background')}
        value={s.background ?? ''}
        auto={c.t('themeBackground')}
        onPick={(background) => void c.setScene({ background })}
      />
      <NumberField
        label={c.t('ambient')}
        value={s.ambient}
        min={0}
        max={5}
        step={0.05}
        slider
        onChange={(v, drag) => void c.setScene({ ambient: v }, drag)}
        onEnd={end}
      />
      <ColorField
        controller={c}
        label={c.t('ambientColor')}
        value={s.ambientColor}
        onPick={(ambientColor) => ambientColor && void c.setScene({ ambientColor })}
      />
    </section>
  {/if}
</div>

<style>
  .s3-props {
    padding: 4px 8px 16px;
  }
  .s3-heading {
    margin: 4px 0 6px;
    font-size: var(--text-sm);
    font-weight: 600;
  }
  section {
    display: grid;
    gap: 6px;
    padding: 8px 0;
    border-top: 1px solid var(--border);
  }
  h3 {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
  }
  .s3-note {
    color: var(--text-secondary);
  }
  .s3-field {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .s3-field > span,
  .s3-vec-label {
    flex: none;
    min-width: 64px;
    color: var(--text-secondary);
  }
  .s3-vec {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  /* X, Y and Z share the row equally and shrink with the panel, never past its edge */
  .s3-vec :global(.s3-number) {
    flex: 1 1 0;
    gap: 3px;
  }
  .s3-vec :global(.s3-input) {
    min-width: 0;
    padding-inline: 3px;
    /* the number gets the whole field: no spin buttons in a third of the row */
    appearance: textfield;
    -moz-appearance: textfield;
  }
  .s3-vec :global(.s3-input::-webkit-inner-spin-button),
  .s3-vec :global(.s3-input::-webkit-outer-spin-button) {
    margin: 0;
    -webkit-appearance: none;
  }
  .s3-vec :global(.s3-scrub) {
    min-width: 0;
  }
  /* the camera kind's Select fills the row, as the name input does (its host spans are
     display: contents, one before the LazySelect swap and two after, so its
     .gladoffice-select is the row's item: a descendant rule holds in both states) */
  .s3-field :global(.gladoffice-select) {
    flex: 1;
  }
  .s3-text-input {
    flex: 1;
    min-width: 0;
    box-sizing: border-box;
    min-height: 28px;
    padding: 2px 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .s3-check {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    cursor: pointer;
  }
  .s3-check input {
    accent-color: var(--accent);
    cursor: pointer;
  }
  .s3-row-buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  .s3-button {
    min-height: 28px;
    padding: 3px 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .s3-button:hover {
    background: var(--bg-hover);
  }
  .s3-button[aria-pressed='true'] {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--s3-on-accent);
  }
</style>
