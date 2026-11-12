<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ikBoneIds, setupPose } from '../../bones/pose'
  import type { AnimatableProperty, Bone } from '../../model/types'
  import { addIkToBone, editBone } from '../../store/bone-actions'
  import { FlipIkBendCommand, RenameBoneCommand } from '../../store/bone-commands'
  import { getEditor } from '../../store/editor.svelte'
  import { SetKeyframeCommand } from '../../store/track-commands'
  import Icon from '../Icon.svelte'
  import type { KeyframeControl } from './fields'
  import NumericProperty from './NumericProperty.svelte'

  /**
   * Properties of the selected bone (docs/spec/svg-bones.md, Editing): name, X, Y, rotation
   * and length; keyframe buttons in Animate mode; Add IK in Design mode; Flip bend in a chain.
   */
  let { bone }: { bone: Bone } = $props()

  const editor = getEditor()
  const { t } = editor
  const project = $derived(editor.document.project)
  const design = $derived(editor.mode.mode === 'design')
  const currentTime = $derived(editor.playback.currentTime)
  // Design mode shows the setup pose; Animate mode the pose at the playhead.
  const local = $derived(
    (design ? setupPose(project) : editor.displayedPose)[bone.id] ?? {
      x: bone.x,
      y: bone.y,
      rotation: bone.rotation,
    },
  )
  const constraint = $derived(project.ik?.find((item) => item.boneIds.includes(bone.id)) ?? null)
  const isTarget = $derived(project.ik?.some((item) => item.targetId === bone.id) ?? false)
  const driven = $derived(ikBoneIds(project).has(bone.id))
  let oneBone = $state(false)

  function rounded(value: number): number {
    return Number(value.toFixed(3))
  }

  function boneTrack(property: AnimatableProperty) {
    return project.tracks.find((track) => track.boneId === bone.id && track.property === property)
  }

  function keyframe(property: 'x' | 'y' | 'rotation'): KeyframeControl {
    const track = boneTrack(property)
    return {
      active: track?.keyframes.some((key) => Math.abs(key.time - currentTime) < 1e-6) ?? false,
      animated: (track?.keyframes.length ?? 0) > 0,
      property,
      onSet: () => {
        editor.document.execute(
          SetKeyframeCommand({ boneId: bone.id }, property, currentTime, local[property]),
        )
        editor.timeline.revealBone(bone.id)
      },
    }
  }

  function rename(value: string) {
    const name = value.trim()
    if (name && name !== bone.name) editor.document.execute(RenameBoneCommand(bone.id, name))
  }
</script>

<div class="properties-panel">
  <div class="selection-summary">
    <span class="selection-type-icon"><Icon name="bone" /></span>
    <strong>{bone.name}</strong>
    <span>{t('bones.kind')}</span>
  </div>

  <section class="property-section" aria-labelledby="bone-properties-heading">
    <h2 id="bone-properties-heading">{t('bones.section')}</h2>
    <label class="wide-property-field">
      <span>{t('bones.nameShort')}</span>
      {#key bone.name}
        <input
          aria-label={t('bones.name')}
          value={bone.name}
          onblur={(event) => rename(event.currentTarget.value)}
          onkeydown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
      {/key}
    </label>
    <div class="property-grid transform-grid">
      <NumericProperty
        fieldKey="bone-x"
        label={t('props.x')}
        value={rounded(local.x)}
        keyframe={design ? undefined : keyframe('x')}
        onChange={(value, mergeKey) => editBone(editor, bone.id, { x: value }, { mergeKey })}
      />
      <NumericProperty
        fieldKey="bone-y"
        label={t('props.y')}
        value={rounded(local.y)}
        keyframe={design ? undefined : keyframe('y')}
        onChange={(value, mergeKey) => editBone(editor, bone.id, { y: value }, { mergeKey })}
      />
    </div>
    <!-- full words, never cut (docs/spec/svg-bones.md, Properties of a bone) -->
    <div class="property-grid property-grid-single transform-rows">
      <NumericProperty
        fieldKey="bone-rotation"
        label={t('props.rotation')}
        value={rounded(local.rotation)}
        suffix="°"
        disabled={!design && driven}
        keyframe={design || driven ? undefined : keyframe('rotation')}
        onChange={(value, mergeKey) => editBone(editor, bone.id, { rotation: value }, { mergeKey })}
      />
      <NumericProperty
        fieldKey="bone-length"
        label={t('bones.length')}
        value={rounded(bone.length)}
        min={0}
        onChange={(value, mergeKey) =>
          editBone(editor, bone.id, { length: Math.max(0, value) }, { mergeKey })}
      />
    </div>
  </section>

  <section class="property-section" aria-labelledby="bone-ik-heading">
    <h2 id="bone-ik-heading" title={t('bones.ikHint')}>{t('bones.ikHeading')}</h2>
    {#if constraint}
      <div class="bone-ik-actions">
        <span>{constraint.name}</span>
        <button
          type="button"
          title={t('bones.flipBendHint')}
          disabled={constraint.boneIds.length < 2}
          onclick={() => editor.document.execute(FlipIkBendCommand(constraint.id))}
          >{t('bones.flipBend')}</button
        >
      </div>
    {:else}
      <div class="bone-ik-actions">
        <label class="bone-ik-one" title={t('bones.oneBoneHint')}>
          <input
            type="checkbox"
            bind:checked={oneBone}
            disabled={!design || !bone.parentId || isTarget}
          />
          <span>{t('bones.oneBone')}</span>
        </label>
        <button
          type="button"
          title={t('bones.ikHint')}
          disabled={!design || isTarget}
          onclick={() => addIkToBone(editor, bone.id, oneBone || !bone.parentId)}
          >{t('bones.addIk')}</button
        >
      </div>
    {/if}
  </section>
</div>
