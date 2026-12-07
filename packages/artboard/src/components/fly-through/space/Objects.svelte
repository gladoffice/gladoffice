<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { glbBounds } from '@gladoffice/scene3d-core/embed'
  import { t } from '../../../i18n'
  import type { MessageKey } from '../../../i18n/en'
  import type { Unit } from '@gladoffice/ui/units'
  import { model3dHost } from '../../../model3d/host'
  import {
    setFlyThrough,
    flyThroughOf,
    flyThroughStops,
    type FlyThroughTarget,
  } from '../../../fly-through/edit'
  import { objectPoses } from '../../../fly-through/space/motion'
  import { spaceShot } from '../../../fly-through/space/planes'
  import { flyThroughTrack } from '../../../fly-through/track'
  import { editor } from '../../../store/editorStore.svelte'
  import type { SpaceFlyThrough, FlyThroughMotion } from '../../../types-fly-through'
  import type { SpaceObject, SpacePose, Vec3 } from '../../../types-fly-through-space'
  import { uid } from '../../../utils/id'
  import { toast } from '../../overlays.svelte'
  import NumberField from '../../ui/NumberField.svelte'
  import Segmented from '../../ui/Segmented.svelte'
  import { modelFromFile } from '../model/object'

  let {
    space,
    target,
    stop,
  }: { space: SpaceFlyThrough; target: FlyThroughTarget; stop: string | undefined } = $props()

  const heading = $props.id()
  const MAX_OBJECTS = 24
  const MAX_GLB_CHARS = 30 * 1024 * 1024
  /** the bodies with a button of their own */
  const BODIES = [
    ['earth', 'Earth|3D space', 'Add Earth|3D space'],
    ['moon', 'Moon|3D space', 'Add Moon|3D space'],
    ['sun', 'Sun|3D space', 'Add Sun|3D space'],
  ] as const
  /** the other planets, in the Add planet menu */
  const PLANETS = [
    ['mercury', 'Mercury|3D space'],
    ['venus', 'Venus|3D space'],
    ['mars', 'Mars|3D space'],
    ['jupiter', 'Jupiter|3D space'],
    ['saturn', 'Saturn|3D space'],
    ['uranus', 'Uranus|3D space'],
    ['neptune', 'Neptune|3D space'],
  ] as const
  const NAMES: readonly (readonly [string, MessageKey, ...unknown[]])[] = [...BODIES, ...PLANETS]
  const POSITION = ['X|3D space', 'Y|3D space', 'Z|3D space'] as const
  const TURN = ['Turn X|3D space', 'Turn Y|3D space', 'Turn Z|3D space'] as const
  const MOTIONS: [FlyThroughMotion, MessageKey][] = [
    ['straight', 'Straight|3D space motion'],
    ['spin', 'Spin 360|3D space motion'],
    ['bounce', 'Bounce|3D space motion'],
    ['burst', 'Burst and reassemble|3D space motion'],
  ]

  const pickLibraryModel = model3dHost.pickLibraryModel
  let picking = $state(false)
  let selectedId = $state<string>()
  const objects = $derived(space.objects ?? [])
  const selected = $derived(objects.find((object) => object.id === selectedId))
  const track = $derived(flyThroughTrack(space, flyThroughStops(editor.doc, target), editor.doc))
  const index = $derived(track.stops.findIndex(({ id }) => id === stop))
  const pose = $derived(selected ? objectPoses(selected, track)[index] : undefined)
  const canAdd = $derived(index >= 0 && objects.length < MAX_OBJECTS)

  function addObject(fields: Pick<SpaceObject, 'body' | 'src' | 'bounds' | 'name'>) {
    if (!canAdd || (fields.body && objects.some((object) => object.body === fields.body))) return
    if (
      fields.src &&
      fields.src.length + objects.reduce((total, object) => total + (object.src?.length ?? 0), 0) >
        MAX_GLB_CHARS
    ) {
      toast(t('Use a smaller model or remove a model first.|3D space'))
      return
    }

    const { view } = spaceShot(track, index, space).stops[index]!
    const at: Vec3 = [...view.target]
    const sun = fields.body === 'sun'
    if (sun) {
      const axes = [0, 1, 2] as const
      const direction = axes.map((axis) => at[axis] - view.eye[axis])
      const distance = Math.hypot(...direction)
      if (distance) {
        const offset = 20_000 / distance
        for (const axis of axes) at[axis] += direction[axis]! * offset
      } else at[2] -= 20_000
    }
    let id = uid()
    while (objects.some((object) => object.id === id)) id = uid()
    const object: SpaceObject = { ...fields, id, pose: { at, scale: sun ? 3 : 1 } }
    editor.mapDocument((doc) => {
      const flyThrough = flyThroughOf(doc, target)
      if (flyThrough?.kind === 'space')
        setFlyThrough(doc, { ...flyThrough, objects: [...objects, object] }, target)
    })
    selectedId = id
  }

  async function addModel() {
    picking = true
    let name = ''
    try {
      const picked = await pickLibraryModel?.()
      if (!picked) return
      name = picked.name
      const { src, name: modelName } = await modelFromFile(new File([picked.bytes.slice()], name))
      addObject({ src, name: modelName, bounds: glbBounds(picked.bytes) })
    } catch {
      toast(t('Could not import {name}', { name }))
    } finally {
      picking = false
    }
  }

  function removeObject(id: string) {
    editor.mapDocument((doc) =>
      setFlyThrough(
        doc,
        { ...space, objects: objects.filter((object) => object.id !== id) },
        target,
      ),
    )
    if (selectedId === id) selectedId = undefined
  }

  function updateObject(edit: (object: SpaceObject) => void) {
    editor.mapDocument((doc) => {
      const flyThrough = flyThroughOf(doc, target)
      const object =
        flyThrough?.kind === 'space' && flyThrough.objects?.find(({ id }) => id === selectedId)
      if (object) edit(object)
    })
  }

  function setPose(patch: Partial<SpacePose & { motion: FlyThroughMotion }>) {
    if (!pose || !stop) return
    const id = stop
    const next = { ...pose, ...patch }
    updateObject((object) => {
      if (index === 0) {
        const { motion: _motion, ...base } = next
        object.pose = base
        if (object.poses) delete object.poses[id]
      } else {
        object.poses ??= {}
        object.poses[id] = next
      }
    })
  }
</script>

{#snippet number(
  label: MessageKey,
  value: number,
  min: number,
  max: number,
  update: (next: number) => void,
  step = 1,
  unit?: Unit,
)}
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
      if (next !== Math.round(value * 100) / 100) update(next)
    }}
  />
{/snippet}

{#snippet vector(labels: readonly MessageKey[], value: Vec3, limit: number, field: 'at' | 'turn')}
  {#each labels as label, axis (label)}
    {@render number(
      label,
      value[axis]!,
      -limit,
      limit,
      (next) => {
        const vector: Vec3 = [...value]
        vector[axis] = next
        setPose({ [field]: vector })
      },
      1,
      // a turn in degrees; a place in the scene's own units, which have no symbol
      field === 'turn' ? '°' : undefined,
    )}
  {/each}
{/snippet}

<section aria-labelledby={heading}>
  <h3 id={heading}>{t('Objects|3D space')}</h3>
  {#each objects as object (object.id)}
    {@const bodyName = NAMES.find(([body]) => body === object.body)?.[1]}
    <div class="object-row">
      <button
        type="button"
        class="object-name"
        aria-pressed={selectedId === object.id}
        onclick={() => (selectedId = selectedId === object.id ? undefined : object.id)}
      >
        {bodyName ? t(bodyName) : (object.name ?? object.body ?? t('Model|3D object'))}
      </button>
      <button type="button" onclick={() => removeObject(object.id)}>{t('Remove')}</button>
    </div>
    {#if selectedId === object.id && pose && stop}
      {@const id = stop}
      {@const motion = MOTIONS.find(([value]) => value === pose.motion)?.[0] ?? 'straight'}
      {@render vector(POSITION, pose.at, 1e7, 'at')}
      {@render vector(TURN, pose.turn ?? [0, 0, 0], 3600, 'turn')}
      {@render number(
        'Scale|3D space',
        pose.scale ?? 1,
        0.01,
        100,
        (scale) => setPose({ scale }),
        0.01,
        '×',
      )}
      {#if index > 0}
        <button
          type="button"
          disabled={!object.poses?.[id]}
          onclick={() =>
            updateObject((object) => {
              if (object.poses) delete object.poses[id]
            })}
        >
          {t('Same as previous|3D space')}
        </button>
        <div class="motions">
          <Segmented
            options={MOTIONS.map(([value, label]) => ({ value, label: t(label) }))}
            value={motion}
            onChange={(motion) => {
              if (motion !== object.poses?.[id]?.motion) setPose({ motion })
            }}
          />
        </div>
      {/if}
      {#if object.body}
        {@render number(
          'Spin|3D space',
          object.spin ?? 0,
          -360,
          360,
          (spin) => updateObject((object) => (object.spin = spin)),
          1,
          '°/s',
        )}
      {/if}
    {/if}
  {/each}
  <div class="add-row">
    {#if pickLibraryModel}
      <button type="button" disabled={!canAdd || picking} onclick={addModel}>
        {t('Add from the model library|3D space')}
      </button>
    {/if}
    {#each BODIES as [body, , label] (body)}
      <button
        type="button"
        disabled={!canAdd || objects.some((object) => object.body === body)}
        onclick={() => addObject({ body })}
      >
        {t(label)}
      </button>
    {/each}
    <select
      class="artboard-select add-planet"
      aria-label={t('Add planet|3D space')}
      disabled={!canAdd}
      value=""
      onchange={(e) => {
        const body = e.currentTarget.value
        e.currentTarget.value = ''
        if (body) addObject({ body })
      }}
    >
      <option value="" disabled>{t('Add planet|3D space')}</option>
      {#each PLANETS as [body, label] (body)}
        <option value={body} disabled={objects.some((object) => object.body === body)}>
          {t(label)}
        </option>
      {/each}
    </select>
  </div>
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
  .object-row,
  .add-row {
    display: flex;
    gap: 0.375rem;
  }
  .object-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .add-planet {
    align-self: flex-start;
    width: auto;
    cursor: pointer;
  }
  .add-row,
  .motions :global(.segmented) {
    flex-wrap: wrap;
  }
  .motions :global(.segment) {
    cursor: pointer;
  }
  section :global(.number-field) {
    justify-content: space-between;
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
  button[aria-pressed='true'] {
    border-color: var(--color-brand-600);
  }
  button:disabled {
    color: var(--color-ink-400);
  }
</style>
