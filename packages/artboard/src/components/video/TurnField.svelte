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

  const set = async (value: string) => {
    const turn = Number(value)
    if (!Number.isFinite(turn)) return
    const { applyModel3dOp } = await import('../../agent/model3d-ops')
    // within ±360 as core's `clampTurn`; the op removes a turn of 0
    const clamped = Math.min(360, Math.max(-360, turn))
    editor.mapDocument((d) => {
      applyModel3dOp(d, { op: 'setModel3dCamera', id: el.id, turn: clamped })
    })
  }
</script>

<label class="flex items-center gap-1 text-xs text-ink-700">
  <span class="text-ink-500">{t('Turn speed (°/s)')}</span>
  <input
    type="number"
    min="-360"
    max="360"
    step="5"
    value={el.turn ?? 0}
    class="w-14 rounded border border-ink-200 bg-surface px-1"
    aria-label={t('Turn speed (°/s)')}
    data-model3d-turn-speed
    onchange={(e) => void set(e.currentTarget.value)}
  />
</label>
