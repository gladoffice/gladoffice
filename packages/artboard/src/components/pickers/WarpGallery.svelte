<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { presetPolylines } from '../../data/ooxml-geometry'
  import { OOXML_WARPS } from '../../data/ooxml-warps'
  import { WARP_GALLERY } from '../../text/warp'

  /**
   * PowerPoint's Text Effects › Transform (docs/spec/editors.md, WordArt): No Transform,
   * then the warps by group, each previewed by its lines.
   */
  let { current, onPick }: { current?: string; onPick: (preset: string | null) => void } = $props()

  /** a preset's lines in a 48 × 32 preview, inset by 3 */
  const lines = (preset: string) =>
    presetPolylines(OOXML_WARPS[preset]!, 42, 26).map((line) =>
      line.map(([x, y]) => `${(x + 3).toFixed(1)},${(y + 3).toFixed(1)}`).join(' '),
    )
  const NAMES: Record<string, string> = {
    textArchUp: 'Arch',
    textArchDown: 'Arch: Down',
    textCircle: 'Circle',
    textButton: 'Button',
    textPlain: 'Square',
    textStop: 'Stop sign',
    textTriangle: 'Triangle: Up',
    textTriangleInverted: 'Triangle: Down',
    textChevron: 'Chevron: Up',
    textChevronInverted: 'Chevron: Down',
    textRingInside: 'Ring: Inside',
    textRingOutside: 'Ring: Outside',
    textArchUpPour: 'Arch: Up',
    textArchDownPour: 'Arch: Down',
    textCirclePour: 'Circle',
    textButtonPour: 'Button',
    textCurveUp: 'Curve: Up',
    textCurveDown: 'Curve: Down',
    textCanUp: 'Can: Up',
    textCanDown: 'Can: Down',
    textWave1: 'Wave: Down',
    textWave2: 'Wave: Up',
    textDoubleWave1: 'Double Wave: Down-Up',
    textWave4: 'Double Wave: Up-Down',
    textInflate: 'Inflate',
    textDeflate: 'Deflate',
    textInflateBottom: 'Inflate: Bottom',
    textDeflateBottom: 'Deflate: Bottom',
    textInflateTop: 'Inflate: Top',
    textDeflateTop: 'Deflate: Top',
    textDeflateInflate: 'Deflate-Inflate',
    textDeflateInflateDeflate: 'Deflate-Inflate-Deflate',
    textFadeRight: 'Fade: Right',
    textFadeLeft: 'Fade: Left',
    textFadeUp: 'Fade: Up',
    textFadeDown: 'Fade: Down',
    textSlantUp: 'Slant: Up',
    textSlantDown: 'Slant: Down',
    textCascadeUp: 'Cascade: Up',
    textCascadeDown: 'Cascade: Down',
  }
</script>

<div data-warp-gallery>
  <button
    type="button"
    data-warp-preset="none"
    aria-pressed={!current}
    class="mb-2 w-full rounded-md border px-2 py-1 text-left text-xs text-ink-600 hover:border-brand-400 {current
      ? 'border-ink-200'
      : 'border-brand-500 bg-brand-50'}"
    onclick={() => onPick(null)}>{t('No Transform')}</button
  >
  {#each WARP_GALLERY as group (group.group)}
    <div class="mb-1 mt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
      {t(group.group)}
    </div>
    <div class="grid grid-cols-4 gap-1">
      {#each group.presets as preset (preset)}
        <button
          type="button"
          data-warp-preset={preset}
          title={t(NAMES[preset]!)}
          aria-label={t(NAMES[preset]!)}
          aria-pressed={current === preset}
          class="rounded-md border p-0.5 text-ink-500 hover:border-brand-400 hover:text-brand-600 {current ===
          preset
            ? 'border-brand-500 bg-brand-50'
            : 'border-ink-200'}"
          onclick={() => onPick(preset)}
        >
          <svg viewBox="0 0 48 32" class="block h-8 w-full" aria-hidden="true">
            {#each lines(preset) as points, i (i)}
              <polyline
                {points}
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
            {/each}
          </svg>
        </button>
      {/each}
    </div>
  {/each}
</div>
