<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { cameraRow, type CatalogueRow } from '../../../animation/catalogue'
  import type { ParamValue } from '../../../animation/registry'
  import { t } from '../../../i18n'
  import type { Page, PageCamera } from '../../../types'

  /** The page's camera move in the Animate panel: None, the picker and its options. */
  let {
    camera,
    rows,
    motion,
    editPage,
  }: {
    camera: PageCamera | undefined
    rows: CatalogueRow[]
    /** the panel's lazy chunk: the picker and the parameters */
    motion: Promise<typeof import('../motion')>
    editPage: (fn: (p: Page) => void) => void
  } = $props()

  const camRow = $derived(camera ? cameraRow(camera.move) : undefined)
  const setCamera = (move: PageCamera['move'] | null) =>
    editPage((p) => {
      if (!move) delete p.camera
      else p.camera = { move }
    })
  const setCameraParam = (key: string, value: ParamValue | undefined) =>
    editPage((p) => {
      if (!p.camera) return
      const cam = p.camera as unknown as Record<string, unknown>
      if (value === undefined) delete cam[key]
      else cam[key] = value
    })
</script>

<button
  type="button"
  aria-pressed={!camera}
  data-camera="none"
  data-command="panel.animate.camera.none"
  data-picker
  onclick={() => setCamera(null)}
  class="none-choice"
  class:on={!camera}>{t('None')}</button
>
{#await motion then m}
  <m.MotionPicker
    mode="camera"
    command="panel.animate.camera"
    {rows}
    value={camera?.move}
    sample={(r) => m.cameraSample(r)}
    onPick={(r) => setCamera(r.id as PageCamera['move'])}
  />
  {#if camera && camRow}
    <m.MotionParams
      command="panel.animate.camera"
      row={camRow}
      params={{
        ...(camera.amount !== undefined ? { amount: camera.amount } : {}),
        ...(camera.direction ? { direction: camera.direction } : {}),
      }}
      onChange={setCameraParam}
    />
  {/if}
{/await}
