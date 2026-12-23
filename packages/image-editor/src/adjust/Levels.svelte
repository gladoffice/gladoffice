<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Levels: the channel's histogram with its black, grey and white input points under it,
     the output range, and the same as numbers (docs/spec/image-editor.md, More
     adjustments). The grey point sits where the input that turns mid grey is. -->
<script lang="ts">
  import '../late/words'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { Key } from '../i18n'
  import AutoRow from './AutoRow.svelte'
  import Buttons from './Buttons.svelte'
  import type { Level } from './maths'
  import Histogram from './Histogram.svelte'
  import Markers from './Markers.svelte'
  import { histogram } from './maths'
  import type { AdjustDialogProps } from './registry'

  let { ctx, close, def, values: start, session }: AdjustDialogProps = $props()
  const uid = $props.id()

  const CHANNELS: Key[] = ['channelRgb', 'red', 'green', 'blue']
  const initial = (values: Record<string, unknown>) => structuredClone(values.channels as Level[])

  // the histogram of what the levels change: the layer, or what is under an adjustment layer
  // svelte-ignore state_referenced_locally
  const counts = histogram(ctx.doc.layer.pixels.width ? ctx.doc.layer.pixels : ctx.snapshot())
  const rgb = counts[0].map((n, v) => n + counts[1][v]! + counts[2][v]!)
  let channel = $state(0)
  // svelte-ignore state_referenced_locally
  let channels = $state(initial(start))
  const level = $derived(channels[channel]!)
  $effect(() => {
    void ctx.version
    void session.preview
    session.show({ channels: $state.snapshot(channels) })
  })

  export function ok() {
    session.ok({ channels: $state.snapshot(channels) })
  }
  export function cancel() {
    session.cancel()
  }

  const greyPoint = (l: Level) => l.black + (l.white - l.black) * 0.5 ** l.gamma
  const within = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

  function moveInput(index: number, x: number) {
    const l = level
    if (index === 0) l.black = within(x, 0, l.white - 2)
    else if (index === 2) l.white = within(x, l.black + 2, 255)
    else {
      // the grey point at x: the gamma that maps x to mid grey
      const t = within((x - l.black) / (l.white - l.black), 0.01, 0.99)
      l.gamma = Math.round(within(Math.log(t) / Math.log(0.5), 0.1, 9.99) * 100) / 100
    }
  }
  function moveOutput(index: number, x: number) {
    if (index === 0) level.low = x
    else level.high = x
  }
</script>

<Buttons
  {ctx}
  {session}
  title={def.name}
  reset={() => (channels = initial(def.defaults(ctx)))}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  <div class="pe-field">
    <span id="{uid}-channel">{ctx.t('channel')}</span>
    <Select
      bind:value={channel}
      labelledby="{uid}-channel"
      options={CHANNELS.map((key, i) => ({ value: i, label: ctx.t(key) }))}
      data-pe-levels-channel=""
    />
    <AutoRow
      {ctx}
      {def}
      bind:values={() => ({ channels }), (v) => (channels = v.channels as Level[])}
    />
  </div>
  <div class="pe-levels">
    <span>{ctx.t('inputLevels')}</span>
    <Histogram bins={channel ? counts[channel - 1]! : rgb} />
    <Markers
      name="input"
      values={[level.black, greyPoint(level), level.white]}
      kinds={['black', 'grey', 'white']}
      move={moveInput}
    />
    <span class="pe-levels-numbers">
      <input
        type="number"
        class="pe-number"
        min="0"
        max="253"
        bind:value={level.black}
        aria-label={ctx.t('colorBlack')}
        data-pe-levels-input="black"
      />
      <input
        type="number"
        class="pe-number"
        min="0.1"
        max="9.99"
        step="0.01"
        bind:value={level.gamma}
        aria-label={ctx.t('colorGray')}
        data-pe-levels-input="gamma"
      />
      <input
        type="number"
        class="pe-number"
        min="2"
        max="255"
        bind:value={level.white}
        aria-label={ctx.t('colorWhite')}
        data-pe-levels-input="white"
      />
    </span>
    <span>{ctx.t('outputLevels')}</span>
    <Markers
      name="output"
      values={[level.low, level.high]}
      kinds={['black', 'white']}
      move={moveOutput}
    />
    <span class="pe-levels-numbers">
      <input
        type="number"
        class="pe-number"
        min="0"
        max="255"
        bind:value={level.low}
        aria-label={ctx.t('colorBlack')}
        data-pe-levels-output="low"
      />
      <input
        type="number"
        class="pe-number"
        min="0"
        max="255"
        bind:value={level.high}
        aria-label={ctx.t('colorWhite')}
        data-pe-levels-output="high"
      />
    </span>
  </div>
</Buttons>

<style>
  .pe-levels {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .pe-levels-numbers {
    display: flex;
    justify-content: space-between;
    width: 258px;
  }
  .pe-levels-numbers input {
    width: 64px;
  }
</style>
