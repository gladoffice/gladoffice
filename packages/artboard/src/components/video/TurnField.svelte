<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import type { Model3dElement } from '../../types'
  import { editor } from '../../store/editorStore.svelte'

  /**
   * A 3D clip's Turn speed (docs/spec/video.md, 12; owner decision 2026-11-12): the
   * element's `turn` in degrees a second, through the AI's own op (`setModel3dCamera`,
   * loaded when the value changes), one undo step a change. Loaded only in a video.
   */
  let { el }: { el: Model3dElement } = $props()

  const set = async (input: HTMLInputElement) => {
    const turn = Number(input.value)
    // within ±360 as core's `clampTurn`; the op removes a turn of 0
    const clamped = Number.isFinite(turn) ? Math.min(360, Math.max(-360, turn)) : (el.turn ?? 0)
    // the field shows what is kept, also when the clamped value is the one already set
    input.value = String(clamped)
    if (!Number.isFinite(turn)) return
    const { applyModel3dOp } = await import('../../agent/model3d-ops')
    editor.mapDocument((d) => {
      applyModel3dOp(d, { op: 'setModel3dCamera', id: el.id, turn: clamped })
    })
  }
</script>

<label class="flex shrink-0 items-center gap-1 text-xs text-ink-700">
  <!-- a long translation is cut as the toolbar cuts long text, the whole of it in the tip -->
  <span class="max-w-40 truncate text-ink-500" title={t('Turn speed (°/s)')}
    >{t('Turn speed (°/s)')}</span
  >
  <input
    type="number"
    min="-360"
    max="360"
    step="5"
    value={el.turn ?? 0}
    class="w-14 rounded border border-ink-200 bg-surface px-1"
    data-model3d-turn-speed
    onchange={(e) => void set(e.currentTarget)}
  />
</label>

<style>
  /* 28 px high, as the clip fields */
  input {
    height: 28px;
  }
</style>
