<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. -->
<!-- The suite's one colour picker core (docs/spec/architecture.md, Colour picker core): a
     saturation and brightness square, hue and opacity bars, each a keyboard slider with the
     suite's focus ring. The editors' pickers wrap it with their own swatches, gradients and
     fields. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { hsvToRgb, parseColor, rgbToHsv, type Rgba } from '../color'

  let {
    color,
    onChange,
    onStart,
    height,
    labels,
  }: {
    /** any CSS colour `parseColor` reads; anything else shows black */
    color: string
    /** channels rounded 0-255; alpha 0-1, in hundredths once the opacity bar moved */
    onChange: (color: Rgba) => void
    /** a drag or a keyboard session begins (each is one undo step for the editors) */
    onStart?: (() => void) | undefined
    /** the whole picker, square and bars, in CSS pixels */
    height: number
    labels: {
      /** the square's name */
      area: string
      /** the square's value, read out by screen readers */
      areaText: (saturation: number, brightness: number) => string
      hue: string
      /** omitted: no opacity bar (an opaque #rrggbb field) */
      alpha?: string | undefined
    }
  } = $props()

  interface Hsva {
    /** 0-360 */
    h: number
    /** saturation and value 0-100 here, 0-1 in the shared conversions */
    s: number
    v: number
    a: number
  }

  const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 }
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))

  function toHsva(rgba: Rgba): Hsva {
    const { h, s, v } = rgbToHsv(rgba.r, rgba.g, rgba.b)
    return { h, s: s * 100, v: v * 100, a: rgba.a }
  }

  function toRgba({ h, s, v, a }: Hsva): Rgba {
    const { r, g, b } = hsvToRgb({ h, s: s / 100, v: v / 100 })
    return { r: Math.round(r), g: Math.round(g), b: Math.round(b), a }
  }

  const same = (x: Rgba, y: Rgba) =>
    Math.round(x.r) === Math.round(y.r) &&
    Math.round(x.g) === Math.round(y.g) &&
    Math.round(x.b) === Math.round(y.b) &&
    Math.abs(x.a - y.a) < 0.005

  // the picker keeps its own hue and saturation (they are lost at black, white or grey) and
  // only takes the colour back from outside when it is not the one the picker just produced
  let produced = untrack(() => parseColor(color) ?? BLACK)
  let hsva = $state(toHsva(produced))
  $effect.pre(() => {
    const incoming = parseColor(color) ?? BLACK
    if (same(incoming, produced)) return
    produced = incoming
    hsva = toHsva(incoming)
  })

  function update(patch: Partial<Hsva>) {
    hsva = { ...hsva, ...patch }
    const next = toRgba(hsva)
    if (same(next, produced)) return
    produced = next
    onChange(next)
  }

  const hsl = ({ h, s, v }: Hsva, a = 1) => {
    const l = ((200 - s) * v) / 200
    const sl = l > 0 && l < 100 ? (s * v) / 100 / (l <= 50 ? l * 2 : 200 - l * 2) : 0
    return `hsla(${Math.round(h)}, ${Math.round(sl * 100)}%, ${Math.round(l)}%, ${a})`
  }

  /**
   * The keys of a slider, as steps along x and y: arrows one unit, Shift with an arrow and
   * Page Up/Down ten, Home and End to the ends (WAI-ARIA slider pattern). Null for other keys.
   */
  function keyStep(event: KeyboardEvent): [number, number] | null {
    const unit = event.shiftKey ? 10 : 1
    switch (event.key) {
      case 'ArrowRight':
        return [unit, 0]
      case 'ArrowLeft':
        return [-unit, 0]
      case 'ArrowUp':
        return [0, unit]
      case 'ArrowDown':
        return [0, -unit]
      case 'PageUp':
        return [0, 10]
      case 'PageDown':
        return [0, -10]
      case 'Home':
        return [-Infinity, 0]
      case 'End':
        return [Infinity, 0]
      default:
        return null
    }
  }

  /** Pointer and keyboard on one control; pointer positions come as 0-1 fractions. */
  function control(
    onMove: (left: number, top: number) => void,
    onKey: (dx: number, dy: number) => void,
  ) {
    return {
      onfocus: () => onStart?.(),
      onpointerdown: (event: PointerEvent) => {
        const el = event.currentTarget as HTMLElement
        el.setPointerCapture(event.pointerId)
        // focusing starts the edit; a control that has the focus already starts it here
        if (document.activeElement === el) onStart?.()
        else el.focus()
        const move = (ev: PointerEvent) => {
          const r = el.getBoundingClientRect()
          onMove(
            clamp((ev.clientX - r.left) / r.width, 1),
            clamp((ev.clientY - r.top) / r.height, 1),
          )
        }
        move(event)
        el.onpointermove = move
        el.onpointerup = () => {
          el.onpointermove = null
        }
      },
      onkeydown: (event: KeyboardEvent) => {
        const step = keyStep(event)
        if (!step) return
        event.preventDefault()
        onKey(...step)
      },
    }
  }

  // one-dimensional bars read Up and Page Up as more, like Right
  const along = (dx: number, dy: number) => dx + dy

  const area = control(
    (left, top) => update({ s: left * 100, v: 100 - top * 100 }),
    (dx, dy) => update({ s: clamp(hsva.s + dx, 100), v: clamp(hsva.v + dy, 100) }),
  )
  const hue = control(
    (left) => update({ h: left * 360 }),
    (dx, dy) => update({ h: clamp(hsva.h + along(dx, dy), 360) }),
  )
  const alpha = control(
    (left) => update({ a: Math.round(left * 100) / 100 }),
    (dx, dy) => update({ a: clamp(Math.round(hsva.a * 100 + along(dx, dy)), 100) / 100 }),
  )
</script>

<div class="hsv-picker" style:height="{height}px">
  <div class="hsv-area" style:background-color={hsl({ h: hsva.h, s: 100, v: 100, a: 1 })}>
    <div
      class="hsv-control"
      role="slider"
      tabindex="0"
      aria-label={labels.area}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(hsva.s)}
      aria-valuetext={labels.areaText(Math.round(hsva.s), Math.round(hsva.v))}
      {...area}
    >
      <div class="hsv-pointer hsv-area-pointer" style:left="{hsva.s}%" style:top="{100 - hsva.v}%">
        <div class="hsv-fill" style:background-color={hsl(hsva)}></div>
      </div>
    </div>
  </div>
  <div class="hsv-bar hsv-hue">
    <div
      class="hsv-control"
      role="slider"
      tabindex="0"
      aria-label={labels.hue}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(hsva.h)}
      {...hue}
    >
      <div class="hsv-pointer" style:left="{(hsva.h / 360) * 100}%" style:top="50%">
        <div class="hsv-fill" style:background-color={hsl({ ...hsva, s: 100, v: 100 })}></div>
      </div>
    </div>
  </div>
  {#if labels.alpha}
    <div class="hsv-bar hsv-alpha">
      <div
        class="hsv-alpha-ramp"
        style:background-image="linear-gradient(90deg, {hsl(hsva, 0)}, {hsl(hsva, 1)})"
      ></div>
      <div
        class="hsv-control"
        role="slider"
        tabindex="0"
        aria-label={labels.alpha}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsva.a * 100)}
        aria-valuetext="{Math.round(hsva.a * 100)}%"
        {...alpha}
      >
        <div class="hsv-pointer hsv-checker" style:left="{hsva.a * 100}%" style:top="50%">
          <div class="hsv-fill" style:background-color={hsl(hsva, hsva.a)}></div>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  /* The picker draws the colours themselves: they are the same in both themes. Sizes can be
     set by the editor around it: --hsv-bar, --hsv-pointer, --hsv-radius. */
  .hsv-picker {
    --hsv-white: #fff;
    --hsv-black: #000;
    --hsv-clear-white: rgba(255, 255, 255, 0);
    --hsv-edge: rgba(0, 0, 0, 0.05);
    --hsv-shadow: rgba(0, 0, 0, 0.2);
    --hsv-red: #f00;
    --hsv-yellow: #ff0;
    --hsv-green: #0f0;
    --hsv-cyan: #0ff;
    --hsv-blue: #00f;
    --hsv-magenta: #f0f;
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    user-select: none;
    cursor: default;
  }
  .hsv-area {
    position: relative;
    flex-grow: 1;
    border-color: transparent;
    border-bottom: calc(var(--hsv-bar, 24px) / 2) solid var(--hsv-black);
    border-radius: var(--hsv-radius, 8px) var(--hsv-radius, 8px) 0 0;
    background-image:
      linear-gradient(0deg, var(--hsv-black), transparent),
      linear-gradient(90deg, var(--hsv-white), var(--hsv-clear-white));
  }
  .hsv-alpha-ramp,
  .hsv-fill {
    position: absolute;
    inset: 0;
    pointer-events: none;
    border-radius: inherit;
  }
  .hsv-alpha-ramp,
  .hsv-area {
    box-shadow: inset 0 0 0 1px var(--hsv-edge);
  }
  .hsv-bar {
    position: relative;
    height: var(--hsv-bar, 24px);
  }
  .hsv-hue {
    background: linear-gradient(
      90deg,
      var(--hsv-red) 0,
      var(--hsv-yellow) 17%,
      var(--hsv-green) 33%,
      var(--hsv-cyan) 50%,
      var(--hsv-blue) 67%,
      var(--hsv-magenta) 83%,
      var(--hsv-red)
    );
  }
  .hsv-alpha,
  .hsv-hue:last-child {
    border-radius: 0 0 var(--hsv-radius, 8px) var(--hsv-radius, 8px);
  }
  .hsv-control {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    touch-action: none;
  }
  .hsv-pointer {
    position: absolute;
    z-index: 1;
    box-sizing: border-box;
    width: var(--hsv-pointer, 28px);
    height: var(--hsv-pointer, 28px);
    transform: translate(-50%, -50%);
    background-color: var(--hsv-white);
    border: 2px solid var(--hsv-white);
    border-radius: 50%;
    box-shadow: 0 2px 4px var(--hsv-shadow);
  }
  .hsv-control:focus .hsv-pointer {
    transform: translate(-50%, -50%) scale(1.1);
  }
  .hsv-alpha,
  .hsv-checker {
    background-color: var(--hsv-white);
    background-image: url('data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill-opacity=".05"><path d="M8 0h8v8H8zM0 8h8v8H0z"/></svg>');
  }
  .hsv-area-pointer {
    z-index: 3;
  }
  .hsv-hue .hsv-pointer {
    z-index: 2;
  }
</style>
