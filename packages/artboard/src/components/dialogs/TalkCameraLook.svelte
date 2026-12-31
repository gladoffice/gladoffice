<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import { CAMERA_LOOK, placeOf, setCameraHidden, setCameraLook } from '../../talk/camera'
  import type { TalkCamera, TalkCameraLook } from '../../types-show'
  import { pageHeight } from '../../utils/pages'
  import GestureSlider from '../ui/GestureSlider.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Switch from '../ui/Switch.svelte'

  /** how a recorded talk shows its camera picture (docs/spec/editors/design-slide-tools.md,
   * Record a talk, Camera picture); every change is an undo step */
  let { camera }: { camera: TalkCamera } = $props()

  const look = (change: TalkCameraLook) =>
    editor.mapDocument((d) => setCameraLook(d.recording!.camera!, change))
  // the lists read it once more while a removed picture's controls go
  const shown = $derived<TalkCameraLook & Pick<TalkCamera, 'hidden'>>({ ...CAMERA_LOOK, ...camera })
  const page = $derived(editor.page.id)
  const slide = $derived({ width: editor.doc.width, height: pageHeight(editor.doc, editor.page) })
  const hidden = $derived(!!shown.hidden?.includes(page))
  const hide = (on: boolean) =>
    editor.mapDocument((d) => {
      const others = (d.recording!.camera!.hidden ?? []).filter((id) => id !== page)
      setCameraHidden(d, on ? [...others, page] : others)
    })
</script>

<div class="camera-look" data-talk-look>
  <span class="title">{t('Camera picture')}</span>
  <div class="row">
    <span>{t('Position')}</span>
    <Select
      label={t('Position')}
      data-talk-corner
      value={shown.place ? 'place' : shown.corner}
      options={[
        { value: 'top-left', label: t('Top left') },
        { value: 'top-right', label: t('Top right') },
        { value: 'bottom-left', label: t('Bottom left') },
        { value: 'bottom-right', label: t('Bottom right') },
        { value: 'place', label: t('Custom') },
      ]}
      onchange={(e) => {
        const value = e.currentTarget.value
        if (value === 'place') look({ place: shown.place ?? placeOf(shown, slide) })
        else look({ corner: value as TalkCameraLook['corner'] })
      }}
    />
  </div>
  {#if shown.place}
    {@const [x, y] = shown.place}
    <div class="row">
      <span>{t('Horizontal')}</span>
      <GestureSlider
        label={t('Horizontal')}
        class="talk-place"
        min={0}
        max={1}
        step={0.01}
        value={x}
        onChange={(now) => look({ place: [now, y] })}
      />
    </div>
    <div class="row">
      <span>{t('Vertical')}</span>
      <GestureSlider
        label={t('Vertical')}
        class="talk-place"
        min={0}
        max={1}
        step={0.01}
        value={y}
        onChange={(now) => look({ place: [x, now] })}
      />
    </div>
  {/if}
  <div class="row" role="group" aria-label={t('Size')}>
    <span>{t('Size')}</span>
    <Segmented
      value={shown.size!}
      options={[
        { value: 'small', label: t('Small|camera picture') },
        { value: 'medium', label: t('Medium|camera picture') },
        { value: 'large', label: t('Large|camera picture') },
      ]}
      onChange={(size) => look({ size })}
    />
  </div>
  <div class="row">
    <span>{t('Shape')}</span>
    <Select
      label={t('Shape')}
      data-talk-shape
      value={shown.shape}
      options={[
        { value: 'rectangle', label: t('Rectangle') },
        { value: 'round', label: t('Round') },
        { value: 'hexagon', label: t('Hexagon') },
        { value: 'heart', label: t('Heart') },
      ]}
      onchange={(e) => look({ shape: e.currentTarget.value as TalkCameraLook['shape'] })}
    />
  </div>
  <div class="row">
    <span>{t('Hide on slide {n}', { n: editor.pageIndex + 1 })}</span>
    <Switch
      on={hidden}
      label={t('Hide on slide {n}', { n: editor.pageIndex + 1 })}
      onChange={hide}
    />
  </div>
  <button
    type="button"
    data-talk-remove-camera
    onclick={() =>
      editor.mapDocument((d) => {
        delete d.recording!.camera
      })}>{t('Remove camera picture')}</button
  >
</div>

<style>
  .camera-look {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-top: 1px solid var(--color-ink-200);
    padding-top: 0.5rem;
  }

  .title {
    font-weight: 600;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .row :global(.talk-place) {
    width: 10rem;
  }

  button[data-talk-remove-camera] {
    align-self: flex-start;
    cursor: pointer;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    padding: 0.375rem 0.75rem;
  }

  @media (hover: hover) {
    button[data-talk-remove-camera]:hover {
      background-color: var(--ab-hover);
    }
  }
</style>
