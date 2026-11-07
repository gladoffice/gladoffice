<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { formatColor, parseColor } from '../../utils/color'
  import { clamp } from '../../utils/geometry'
  import { t } from '../../i18n'

  /** Saturation/value square, hue and alpha bars for a #rrggbb(aa) color (react-colorful's look). */
  let {
    color,
    onChange,
    height,
  }: { color: string; onChange: (hex: string) => void; height: number } = $props()

  interface Hsva {
    h: number
    s: number
    v: number
    a: number
  }

  function toHsva(hex: string): Hsva {
    const { r, g, b, a } = parseColor(hex) ?? { r: 0, g: 0, b: 0, a: 1 }
    const max = Math.max(r, g, b)
    const d = max - Math.min(r, g, b)
    const hh = d ? (max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) : 0
    return { h: 60 * (hh < 0 ? hh + 6 : hh), s: max ? (d / max) * 100 : 0, v: (max / 255) * 100, a }
  }

  function toHex({ h, s, v, a }: Hsva): string {
    const hh = (h / 360) * 6
    const sv = s / 100
    const vv = v / 100
    const i = Math.floor(hh)
    const p = vv * (1 - sv)
    const q = vv * (1 - (hh - i) * sv)
    const t = vv * (1 - (1 - hh + i) * sv)
    const m = i % 6
    const ch = (arr: number[]) => Math.round(255 * arr[m])
    return formatColor({
      r: ch([vv, q, p, p, t, vv]),
      g: ch([t, vv, vv, q, p, p]),
      b: ch([p, p, t, vv, vv, q]),
      a: Math.round(a * 100) / 100,
    })
  }

  const same = (x: string, y: string) => {
    const [a, b] = [parseColor(x), parseColor(y)]
    return !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b && Math.abs(a.a - b.a) < 0.005
  }

  // the picker keeps its own hue/saturation (they are lost at black, white or grey) and only
  // takes the color back from outside when it is not the one the picker just produced
  let produced = untrack(() => color)
  let hsva = $state(toHsva(produced))
  $effect.pre(() => {
    if (same(color, produced)) return
    produced = color
    hsva = toHsva(color)
  })

  const update = (patch: Partial<Hsva>) => {
    hsva = { ...hsva, ...patch }
    const hex = toHex(hsva)
    if (same(hex, produced)) return
    produced = hex
    onChange(hex)
  }

  const hsl = ({ h, s, v }: Hsva, a = 1) => {
    const l = ((200 - s) * v) / 200
    const sl = l > 0 && l < 100 ? (s * v) / 100 / (l <= 50 ? l * 2 : 200 - l * 2) : 0
    return `hsla(${Math.round(h)}, ${Math.round(sl * 100)}%, ${Math.round(l)}%, ${a})`
  }

  /** pointer + arrow-key control over a box: reports positions as 0..1 fractions */
  function control(
    onMove: (left: number, top: number) => void,
    onKey: (dx: number, dy: number) => void,
  ) {
    return {
      onpointerdown: (e: PointerEvent) => {
        const el = e.currentTarget as HTMLElement
        el.setPointerCapture(e.pointerId)
        el.focus()
        const move = (ev: PointerEvent) => {
          const r = el.getBoundingClientRect()
          onMove(
            clamp((ev.clientX - r.left) / r.width, 0, 1),
            clamp((ev.clientY - r.top) / r.height, 0, 1),
          )
        }
        move(e)
        el.onpointermove = move
        el.onpointerup = () => {
          el.onpointermove = null
        }
      },
      onkeydown: (e: KeyboardEvent) => {
        const dx = e.key === 'ArrowRight' ? 0.05 : e.key === 'ArrowLeft' ? -0.05 : 0
        const dy = e.key === 'ArrowDown' ? 0.05 : e.key === 'ArrowUp' ? -0.05 : 0
        if (!dx && !dy) return
        e.preventDefault()
        onKey(dx, dy)
      },
    }
  }

  const sv = control(
    (left, top) => update({ s: left * 100, v: 100 - top * 100 }),
    (dx, dy) =>
      update({ s: clamp(hsva.s + dx * 100, 0, 100), v: clamp(hsva.v - dy * 100, 0, 100) }),
  )
  const hue = control(
    (left) => update({ h: left * 360 }),
    (dx) => update({ h: clamp(hsva.h + dx * 360, 0, 360) }),
  )
  const alpha = control(
    (left) => update({ a: left }),
    (dx) => update({ a: clamp(hsva.a + dx, 0, 1) }),
  )
</script>

<div class="picker" style:height="{height}px">
  <div class="saturation" style:background-color={hsl({ h: hsva.h, s: 100, v: 100, a: 1 })}>
    <div
      class="interactive"
      role="slider"
      tabindex="0"
      aria-label={t('Color')}
      aria-valuenow={Math.round(hsva.s)}
      aria-valuetext={t('Saturation {s}%, brightness {v}%', {
        s: Math.round(hsva.s),
        v: Math.round(hsva.v),
      })}
      {...sv}
    >
      <div class="pointer saturation-pointer" style:left="{hsva.s}%" style:top="{100 - hsva.v}%">
        <div class="fill" style:background-color={hsl(hsva)}></div>
      </div>
    </div>
  </div>
  <div class="hue">
    <div
      class="interactive"
      role="slider"
      tabindex="0"
      aria-label={t('Hue')}
      aria-valuenow={Math.round(hsva.h)}
      aria-valuemin={0}
      aria-valuemax={360}
      {...hue}
    >
      <div class="pointer hue-pointer" style:left="{(hsva.h / 360) * 100}%" style:top="50%">
        <div class="fill" style:background-color={hsl({ ...hsva, s: 100, v: 100 })}></div>
      </div>
    </div>
  </div>
  <div class="alpha last">
    <div
      class="alpha-gradient"
      style:background-image="linear-gradient(90deg, {hsl(hsva, 0)}, {hsl(hsva, 1)})"
    ></div>
    <div
      class="interactive"
      role="slider"
      tabindex="0"
      aria-label={t('Opacity')}
      aria-valuenow={Math.round(hsva.a * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      {...alpha}
    >
      <div class="pointer alpha-pointer" style:left="{hsva.a * 100}%" style:top="50%">
        <div class="fill" style:background-color={hsl(hsva, hsva.a)}></div>
      </div>
    </div>
  </div>
</div>

<style>
  .picker {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    user-select: none;
    cursor: default;
  }
  .saturation {
    position: relative;
    flex-grow: 1;
    border-color: transparent;
    border-bottom: 12px solid #000;
    border-radius: 8px 8px 0 0;
    background-image:
      linear-gradient(0deg, #000, transparent), linear-gradient(90deg, #fff, hsla(0, 0%, 100%, 0));
  }
  .alpha-gradient,
  .fill {
    position: absolute;
    inset: 0;
    pointer-events: none;
    border-radius: inherit;
  }
  .alpha-gradient,
  .saturation {
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.05);
  }
  .alpha,
  .hue {
    position: relative;
    height: 24px;
  }
  .hue {
    background: linear-gradient(
      90deg,
      red 0,
      #ff0 17%,
      #0f0 33%,
      #0ff 50%,
      #00f 67%,
      #f0f 83%,
      red
    );
  }
  .last {
    border-radius: 0 0 8px 8px;
  }
  .interactive {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    outline: none;
    touch-action: none;
  }
  .pointer {
    position: absolute;
    z-index: 1;
    box-sizing: border-box;
    width: 28px;
    height: 28px;
    transform: translate(-50%, -50%);
    background-color: #fff;
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
  }
  .interactive:focus .pointer {
    transform: translate(-50%, -50%) scale(1.1);
  }
  .alpha,
  .alpha-pointer {
    background-color: #fff;
    background-image: url('data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill-opacity=".05"><path d="M8 0h8v8H8zM0 8h8v8H0z"/></svg>');
  }
  .saturation-pointer {
    z-index: 3;
  }
  .hue-pointer {
    z-index: 2;
  }
</style>
