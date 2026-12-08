<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Box, Library } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { Unit } from '@gladoffice/ui/units'
  import type { FlyThroughTarget } from '../../../fly-through/edit'
  import { flyThroughOf } from '../../../fly-through/edit'
  import { KIND_DEFAULTS } from '../../../fly-through/track'
  import type { ModelPose, FlyThroughMotion } from '../../../types-fly-through'
  import { editor } from '../../../store/editorStore.svelte'
  import { model3dHost } from '../../../model3d/host'
  import { t } from '../../../i18n'
  import { isVideo } from '../../../video/model'
  import type { MessageKey } from '../../../i18n/en'
  import { toast } from '../../overlays.svelte'
  import NumberField from '../../ui/NumberField.svelte'
  import Segmented from '../../ui/Segmented.svelte'
  import { editStop, modelFromFile, replaceModel, flyThroughObject } from './object'

  /**
   * The 3D object's side panel in Fly-through mode (docs/spec/fly-through.md, 4.4): the model from
   * the library or a file, this stop's pose and Same as previous, and the move arriving here.
   * Each edit is one undo step.
   */
  let { target, stop }: { target: FlyThroughTarget; stop: string | undefined } = $props()

  const flyThrough = $derived(flyThroughOf(editor.doc, target))
  const object = $derived(flyThroughObject(editor.doc, target, stop))
  const pickLibraryModel = model3dHost.pickLibraryModel
  let input = $state<HTMLInputElement>()
  let busy = $state(false)

  const useModel = async (file: File | (() => Promise<File | null>)) => {
    busy = true
    let name = ''
    try {
      const picked = typeof file === 'function' ? await file().catch(() => null) : file
      if (!picked) return
      name = picked.name
      replaceModel(target, await modelFromFile(picked))
    } catch {
      toast(t('Could not import {name}', { name }))
    } finally {
      busy = false
    }
  }

  const FIELDS: [keyof ModelPose, MessageKey, number, number, Unit][] = [
    ['x', 'X|3D object pose', -99999, 99999, 'px'],
    ['y', 'Y|3D object pose', -99999, 99999, 'px'],
    ['size', 'Size|3D object pose', 8, 99999, 'px'],
    ['rx', 'Turn X|3D object pose', -360, 360, '°'],
    ['ry', 'Turn Y|3D object pose', -360, 360, '°'],
    ['rz', 'Turn Z|3D object pose', -360, 360, '°'],
  ]
  const MOTIONS: [FlyThroughMotion, MessageKey][] = [
    ['straight', 'Straight|3D object motion'],
    ['spin', 'Spin 360|3D object motion'],
    ['bounce', 'Bounce|3D object motion'],
    ['burst', 'Burst and reassemble|3D object motion'],
  ]
  const setPose = (key: keyof ModelPose, value: number) => {
    if (object && stop) editStop(target, stop, { pose: { ...object.pose, [key]: value } })
  }
  const arriving = $derived(object && object.index > 0 ? object.track.stops[object.index]! : null)
</script>

<div
  class="fly-through-panel"
  data-fly-through-panel="model"
  data-stop={stop}
  data-page={target.page}
>
  <h3 class="heading">{t('Model|3D object')}</h3>
  {#if flyThrough?.kind === 'model' && flyThrough.name}<p class="name" data-fly-through-model-name>
      {flyThrough.name}
    </p>{/if}
  {#if flyThrough?.kind === 'model' && !flyThrough.src}<p class="hint">
      {t('Pick a model for the 3D object|3D object')}
    </p>{/if}
  <div class="row">
    {#if pickLibraryModel}
      <button
        type="button"
        class="action"
        data-fly-through-model-library
        disabled={busy}
        onclick={() =>
          useModel(async () => {
            const picked = await pickLibraryModel()
            return picked && new File([picked.bytes.slice()], picked.name)
          })}
      >
        <Icon icon={Library} size={15} />
        {t('From the model library')}
      </button>
    {/if}
    <button
      type="button"
      class="action"
      data-fly-through-model-file
      disabled={busy}
      onclick={() => input?.click()}
    >
      <Icon icon={Box} size={15} />
      {flyThrough?.kind === 'model' && flyThrough.src
        ? t('Replace model')
        : t('From a file|3D object')}
    </button>
    <input
      bind:this={input}
      type="file"
      accept=".glb,.gltf,.obj,.stl"
      class="file-input"
      onchange={(e) => {
        const file = e.currentTarget.files?.[0]
        e.currentTarget.value = ''
        if (file) void useModel(file)
      }}
    />
  </div>

  {#if object && stop}
    <h3 class="heading">
      {isVideo(editor.doc) ? t('Pose on this scene|3D object') : t('Pose on this slide|3D object')}
    </h3>
    <div class="grid" data-fly-through-model-pose>
      {#each FIELDS as [key, label, min, max, unit] (key)}
        <NumberField
          label={t(label)}
          value={object.pose[key]}
          {min}
          {max}
          {unit}
          width={48}
          blurOnEnter
          command="fly-through.model.pose.{key}"
          onCommit={(v) => setPose(key, v)}
        />
      {/each}
    </div>
    {#if object.index > 0}
      <button
        type="button"
        class="action"
        data-fly-through-model-same
        aria-pressed={!object.own}
        disabled={!object.own}
        onclick={() => editStop(target, stop, { pose: null })}
      >
        {t('Same as previous|3D object pose')}
      </button>
    {/if}
    {#if arriving}
      <h3 class="heading">
        {isVideo(editor.doc)
          ? t('Move to this scene|3D object')
          : t('Move to this slide|3D object')}
      </h3>
      <div data-fly-through-model-motion>
        <Segmented
          options={MOTIONS.map(([value, label]) => ({
            value,
            label: t(label),
            command: `fly-through.model.motion.${value}`,
          }))}
          value={arriving.stop.motion ?? 'straight'}
          onChange={(motion) =>
            editStop(target, stop, { motion: motion === 'straight' ? null : motion })}
        />
      </div>
      <NumberField
        label={t('Duration|3D object move')}
        unit="ms"
        min={300}
        max={6000}
        step={100}
        value={arriving.duration}
        command="fly-through.model.duration"
        onCommit={(ms) =>
          editStop(target, stop, { duration: ms === KIND_DEFAULTS.model.duration ? null : ms })}
      />
    {/if}
  {/if}
</div>

<style>
  .fly-through-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
  }
  .heading {
    margin: 0.5rem 0 0;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-ink-600);
  }
  .name,
  .hint {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--color-ink-700);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, auto);
    gap: 0.375rem;
  }
  .action {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: var(--color-surface);
    color: var(--color-ink-800);
    padding: 0.3125rem 0.625rem;
    font-size: 0.8125rem;
    cursor: pointer;
  }
  .action:hover:not(:disabled) {
    background: var(--color-ink-100);
  }
  .action[aria-pressed='true'] {
    border-color: var(--color-brand-600);
  }
  .file-input {
    display: none;
  }
</style>
