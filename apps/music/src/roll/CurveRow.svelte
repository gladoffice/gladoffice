<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Params } from '@gladoffice/i18n'
  import { CURVE_RANGES, type CurveName, type MusicDoc } from '@gladoffice/music-core'
  import { Spline } from 'lucide'
  import CurveLane from '@gladoffice/ui/svelte/CurveLane.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import { trackName } from '../names'
  import type { MusicKey, MusicStrings } from '../strings'
  import { curveOps, rollCurve, snapInBar, type RollModel } from './roll'

  /** Any track's volume or pan over time, under the piano roll (docs/spec/music/editor.md, Curves). */
  let {
    doc,
    model,
    edited,
    strings,
    t,
    left,
    width,
    px,
    step,
    cursor,
    apply,
  }: {
    doc: MusicDoc
    model: RollModel
    /** the roll's track, the first one shown */
    edited: string
    strings: MusicStrings
    t: (key: MusicKey, params?: Params) => string
    left: number
    width: number
    px: number
    /** the grid, in ticks */
    step: number
    cursor: number
    apply: (ops: unknown[]) => boolean
  } = $props()

  let open = $state(false)
  let picked = $state<string | null>(null)
  let param = $state<CurveName>('volume')
  const track = $derived(doc.tracks.find((x) => x.id === (picked ?? edited)) ?? doc.tracks[0]!)
  const points = $derived(rollCurve(doc, model, track.id, param))
  const place = (at: number) => {
    const bar = model.bars[model.indexAt(at)]!
    const beat = Math.round(((at - bar.start) / bar.beat + 1) * 100) / 100
    return t('seekDestination', { bar: bar.index + 1, beat })
  }
</script>

<div class="roll-curve" style:width={open ? `calc(var(--keys) + ${width}px)` : 'var(--keys)'}>
  <div class="roll-curve-head">
    <button
      type="button"
      class="music-tool"
      data-command="music.curves"
      aria-label={t('trackCurves')}
      title={t('trackCurves')}
      aria-pressed={open}
      onclick={() => (open = !open)}><Icon icon={Spline} size={14} /></button
    >
    {#if open}
      <LazySelect
        data-command="music.curveTrack"
        aria-label={t('tracks')}
        value={track.id}
        options={doc.tracks.map((x) => ({ value: x.id, label: trackName(x, strings) }))}
        onchange={(e) => (picked = e.currentTarget.value)}
      />
      <LazySelect
        data-command="music.curve"
        aria-label={t('trackCurves')}
        value={param}
        options={[
          { value: 'volume', label: t('gain') },
          { value: 'pan', label: t('pan') },
        ]}
        onchange={(e) => (param = e.currentTarget.value as typeof param)}
      />
    {/if}
  </div>
  {#if open}
    <div class="roll-curve-lane" style:width="{Math.min(width, model.total * px)}px">
      <CurveLane
        {points}
        {...CURVE_RANGES[param]}
        step={param === 'volume' ? 1 : 0.05}
        rest={param === 'volume' ? 0 : (track.mix.pan ?? 0)}
        from={left / px}
        scale={px}
        move={step}
        {cursor}
        last={model.total - 1}
        snap={(at) => snapInBar(model, at, step)}
        label={t(param === 'volume' ? 'gain' : 'pan')}
        text={(value) => (param === 'volume' ? `${value} dB` : String(value))}
        {place}
        onchange={(next) => apply(curveOps(track.id, param, points, next, model))}
      />
    </div>
  {/if}
</div>
