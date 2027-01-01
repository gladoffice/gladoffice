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
    class="none"
    class:on={!current}
    onclick={() => onPick(null)}>{t('No Transform')}</button
  >
  {#each WARP_GALLERY as group (group.group)}
    <div class="group-label">
      {t(group.group)}
    </div>
    <div class="presets">
      {#each group.presets as preset (preset)}
        <button
          type="button"
          data-warp-preset={preset}
          title={t(NAMES[preset]!)}
          aria-label={t(NAMES[preset]!)}
          aria-pressed={current === preset}
          class="preset"
          class:on={current === preset}
          onclick={() => onPick(preset)}
        >
          <svg viewBox="0 0 48 32" class="preview" aria-hidden="true">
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

<style>
  .none {
    margin-bottom: 0.5rem;
    width: 100%;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    text-align: start;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .group-label {
    margin-top: 0.5rem;
    margin-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .presets {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.25rem;
  }

  .preset {
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding: 0.125rem;
    color: var(--color-ink-500);
  }

  .on {
    border-color: var(--color-brand-500);
    background-color: var(--color-brand-50);
  }

  /* hover outranks the chosen look, as before */
  @media (hover: hover) {
    .none:hover,
    .preset:hover {
      border-color: var(--color-brand-400);
    }

    .preset:hover {
      color: var(--color-brand-600);
    }
  }

  .preview {
    display: block;
    height: 2rem;
    width: 100%;
  }
</style>
