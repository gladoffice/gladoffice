<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    fkPoseAt,
    ikBoneIds,
    ikKeyBoneId,
    ikSettingsAt,
    MIN_STRETCH,
    setupPose,
    stretchOf,
    type BoneProperty,
  } from '../../bones/pose'
  import type { Bone } from '../../model/types'
  import { addIkToBone, editBone, setIkSetting } from '../../store/bone-actions'
  import { RenameBoneCommand, SetIkCommand } from '../../store/bone-commands'
  import { getEditor } from '../../store/editor.svelte'
  import { SetKeyframeCommand } from '../../store/track-commands'
  import Icon from '../Icon.svelte'
  import type { KeyframeControl } from './fields'
  import NumericProperty from './NumericProperty.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import '../../i18n/en-late'

  /**
   * Properties of the selected bone (docs/spec/svg-bones.md, Editing): name, X, Y, rotation
   * and length; in Animate mode keyframe buttons and the stretch (Scale X); Add IK in Design mode; Flip bend in a chain.
   */
  let { bone }: { bone: Bone } = $props()

  const editor = getEditor()
  const { t } = editor
  const project = $derived(editor.document.project)
  const design = $derived(editor.mode.mode === 'design')
  const currentTime = $derived(editor.playback.currentTime)
  const constraint = $derived(project.ik?.find((item) => item.boneIds.includes(bone.id)) ?? null)
  const isTarget = $derived(project.ik?.some((item) => item.targetId === bone.id) ?? false)
  const driven = $derived(ikBoneIds(project).has(bone.id))
  // Design mode shows the setup pose; Animate mode the pose at the playhead, the FK pose for
  // a chain the IK drives only in part (its rotation is what the mix blends with).
  const local = $derived(
    (design
      ? setupPose(project)
      : constraint && !driven
        ? fkPoseAt(project, currentTime, editor.posePatch)
        : editor.displayedPose)[bone.id] ?? {
      x: bone.x,
      y: bone.y,
      rotation: bone.rotation,
    },
  )
  const settings = $derived(
    constraint ? ikSettingsAt(project, constraint, design ? null : currentTime) : null,
  )
  let oneBone = $state(false)

  function rounded(value: number): number {
    return Number(value.toFixed(3))
  }

  // the IK mix is keyed on the chain's last bone (svg-bones.md, Model)
  function keyframe(property: BoneProperty | 'ikMix'): KeyframeControl {
    const boneId = property === 'ikMix' && constraint ? ikKeyBoneId(constraint) : bone.id
    const track = project.tracks.find(
      (item) => item.boneId === boneId && item.property === property,
    )
    return {
      active: track?.keyframes.some((key) => Math.abs(key.time - currentTime) < 1e-6) ?? false,
      animated: (track?.keyframes.length ?? 0) > 0,
      property,
      onSet: () => {
        const value =
          property === 'ikMix'
            ? (settings?.mix ?? 1)
            : property === 'scaleX'
              ? stretchOf(local)
              : local[property]
        editor.document.execute(SetKeyframeCommand({ boneId }, property, currentTime, value))
        editor.timeline.revealBone(boneId)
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
            if (event.key === 'Enter' && !isComposing(event)) event.currentTarget.blur()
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
      {#if !design}
        <NumericProperty
          fieldKey="bone-scale-x"
          label={t('props.scaleX')}
          value={rounded(stretchOf(local))}
          step={0.01}
          min={MIN_STRETCH}
          suffix="×"
          keyframe={keyframe('scaleX')}
          onChange={(value, mergeKey) => editBone(editor, bone.id, { scaleX: value }, { mergeKey })}
        />
      {/if}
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
          onclick={() => setIkSetting(editor, constraint.id, 'ikBend', -(settings?.bend ?? 1))}
          >{t('bones.flipBend')}</button
        >
      </div>
      <div class="property-grid property-grid-single transform-rows">
        <NumericProperty
          fieldKey="ik-mix"
          label={t('bones.ikMix')}
          title={t('bones.ikMixHint')}
          value={rounded((settings?.mix ?? 1) * 100)}
          min={0}
          max={100}
          suffix="%"
          keyframe={design ? undefined : keyframe('ikMix')}
          onChange={(value, mergeKey) =>
            setIkSetting(editor, constraint.id, 'ikMix', value / 100, mergeKey)}
        />
        {#if constraint.boneIds.length === 2}
          <NumericProperty
            fieldKey="ik-softness"
            label={t('bones.ikSoftness')}
            title={t('bones.ikSoftnessHint')}
            value={rounded(constraint.softness ?? 0)}
            min={0}
            onChange={(value, mergeKey) =>
              editor.document.execute(SetIkCommand(constraint.id, { softness: value }, mergeKey))}
          />
        {/if}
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
