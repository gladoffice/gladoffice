<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { applyCurveOp } from '@gladoffice/audio-core/curve-op'
  import { PAN_CURVE, VOLUME_CURVE } from '@gladoffice/gladformat/curve'
  import CurveLane from '@gladoffice/ui/svelte/CurveLane.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { Track } from '@gladoffice/audio-core'
  import type { AudioController } from './controller.svelte'
  import { clock } from './view'

  /** A track's volume or pan over time, under its waveform (docs/spec/audio.md, Curves). */
  let { controller, track, width }: { controller: AudioController; track: Track; width: number } =
    $props()

  // svelte-ignore state_referenced_locally
  let param = $state<'volume' | 'pan'>(track.curves?.pan && !track.curves.volume ? 'pan' : 'volume')
  const range = $derived(param === 'volume' ? VOLUME_CURVE : PAN_CURVE)
</script>

<div class="au-curve" data-au-curve={track.id}>
  <div class="au-curve-head">
    <Select
      data-command="track.curve"
      aria-label={controller.t('trackCurves')}
      value={param}
      options={(['volume', 'pan'] as const).map((value) => ({ value, label: controller.t(value) }))}
      onchange={(e) => (param = e.currentTarget.value as typeof param)}
    />
  </div>
  <div class="au-curve-lane" style:width="{width}px">
    <CurveLane
      points={track.curves?.[param] ?? []}
      {...range}
      step={param === 'volume' ? 1 : 0.05}
      rest={param === 'volume' ? 0 : (track.pan ?? 0)}
      from={controller.scroll}
      scale={1 / controller.zoom}
      move={Math.max(1, Math.round(controller.doc.sampleRate / 10))}
      cursor={controller.selection.start}
      label={controller.t(param)}
      text={(value) => (param === 'volume' ? `${value} dB` : String(value))}
      place={(at) => clock(at / controller.doc.sampleRate)}
      onchange={(points) =>
        controller.trackOp(
          {
            op: 'setTrackCurve',
            track: track.id,
            param,
            points: points.map((p) => ({ at: p.at / controller.doc.sampleRate, value: p.value })),
          },
          { curve: applyCurveOp },
        )}
    />
  </div>
</div>

<style>
  .au-curve {
    display: flex;
    flex: none;
    height: 72px;
    border-bottom: 1px solid var(--border);
  }
  .au-curve-head {
    width: 200px;
    flex: none;
    padding: 6px 8px;
    border-right: 1px solid var(--border);
    background: var(--surface-subtle);
    font-size: var(--text-md);
  }
  .au-curve-lane {
    min-width: 0;
  }
  @media (max-width: 600px) {
    .au-curve {
      flex-direction: column;
      height: auto;
    }
    .au-curve-head {
      width: auto;
      border-right: 0;
    }
    .au-curve-lane {
      height: 72px;
    }
  }
</style>
