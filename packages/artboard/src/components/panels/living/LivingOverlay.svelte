<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../../store/editorStore.svelte'
  import { t } from '../../../i18n'
  import { startDrag } from '../../../utils/drag'
  import { pagePlacement } from '../../../utils/transform'
  import { ui } from '../../uiState.svelte'
  import { errorToast } from '../../overlays.svelte'
  import { arrowToPhoto, boxToPhoto, clientToBox, photoRect, photoToBox, spokenAt } from './coords'
  import { editLiving, livingPicture } from './edit'
  import { session } from './session.svelte'

  /**
   * Living Photo on the canvas while its panel is open (docs/spec/living-photo.md, 4.2): the
   * masks and the near/far hints tinted in chrome colours (never in the document), the brush,
   * Fill, the horizon line and the sun handle, over the picture's frame (rotated with it; the
   * tint lies where the photo lies, cropped and flipped as it is).
   */
  const report = (error: unknown) =>
    errorToast(error instanceof Error ? error.message : String(error), error)

  const el = $derived(livingPicture(ui.living))
  const place = $derived(el ? pagePlacement(editor.page, el.id) : null)
  const rect = $derived(el ? photoRect(el) : null)
  let frame = $state<HTMLDivElement>()
  let tint = $state<HTMLCanvasElement>()

  /** a client point as photo coordinates 0–1 */
  function photoAt(e: { clientX: number; clientY: number }): [number, number] {
    const r = frame!.getBoundingClientRect()
    const centre = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    const [bx, by] = clientToBox(
      e.clientX,
      e.clientY,
      centre,
      place!.rotation,
      editor.zoom,
      el!.width,
      el!.height,
    )
    return boxToPhoto(el!, bx, by)
  }
  const unit = (n: number) => Math.min(1, Math.max(0, n))

  // ── the tint: water, sky and freeze hatching in the chrome's colours
  /** a CSS colour (a token) as RGB bytes */
  function rgbOf(node: HTMLElement, token: string): [number, number, number] {
    const c = document.createElement('canvas')
    c.width = c.height = 1
    const ctx = c.getContext('2d')
    if (!ctx) return [0, 0, 0]
    ctx.fillStyle = getComputedStyle(node).getPropertyValue(token).trim() || '#000'
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0]!, d[1]!, d[2]!]
  }
  let image: ImageData | null = null
  /** the masks' version the tint shows: one behind draws the last stroke's box only */
  let drawn = -1
  $effect(() => {
    void session.version
    const masks = session.masks
    const canvas = tint
    if (!canvas || !masks || !el || session.id !== el.id || !session.showMasks) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const whole =
      !image ||
      image.width !== masks.w ||
      image.height !== masks.h ||
      !session.dirty ||
      drawn !== session.version - 1
    drawn = session.version
    if (canvas.width !== masks.w || canvas.height !== masks.h) {
      canvas.width = masks.w
      canvas.height = masks.h
    }
    if (!image || image.width !== masks.w || image.height !== masks.h)
      image = ctx.createImageData(masks.w, masks.h)
    // colours that stand out on sunsets and seas alike (the brand amber does not)
    const water = rgbOf(canvas, '--brand-sky')
    const sky = rgbOf(canvas, '--success')
    const freeze = rgbOf(canvas, '--kind-music')
    const near = rgbOf(canvas, '--brand-coral')
    const far = rgbOf(canvas, '--kind-svg')
    const [x0, y0, x1, y1] = whole ? [0, 0, masks.w, masks.h] : session.dirty!
    const src = masks.data
    const out = image.data
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * masks.w + x) * 4
        const f = src[i + 2]!
        // freeze wins, hatched; else water over sky
        let rgb = sky
        let a = src[i + 1]! * 0.35
        if (src[i]! > 0) {
          rgb = water
          a = src[i]! * 0.45
        }
        if (f > 0) {
          rgb = freeze
          a = f * ((x + y) % 8 < 3 ? 0.6 : 0.15)
        }
        // the depth hints lie over the masks, as they override them
        if (src[i + 3]! < 255) {
          rgb = src[i + 3] === 254 ? near : far
          a = 110
        }
        out[i] = rgb[0]
        out[i + 1] = rgb[1]
        out[i + 2] = rgb[2]
        out[i + 3] = a
      }
    ctx.putImageData(image, 0, 0, x0, y0, x1 - x0, y1 - y0)
  })

  // ── the brush, Fill and placing the sun
  function down(e: PointerEvent) {
    const pic = el
    const tool = session.tool
    const masks = session.masks
    if (!pic || !tool) return
    e.stopPropagation()
    e.preventDefault()
    const [u, v] = photoAt(e)
    if (tool === 'sun') {
      editLiving(pic.id, (living) => void (living.sun = [unit(u), unit(v)]))
      session.tool = null
      return
    }
    if (!masks) return
    if (tool === 'fill')
      return void session.fillAt(pic, u * masks.w, v * masks.h, e.shiftKey).catch(report)
    // one stroke: painted in memory, packed and stored at its end (one undo step)
    let last: [number, number] = [u * masks.w, v * masks.h]
    session.stroke(...last)
    startDrag(e, {
      threshold: 0,
      onMove: (_dx, _dy, ev) => {
        const [mu, mv] = photoAt(ev)
        const at: [number, number] = [mu * masks.w, mv * masks.h]
        session.stroke(at[0], at[1], last)
        last = at
      },
      onEnd: () => void session.commit(pic.id).catch(report),
    })
  }

  /** drag the horizon or the sun: one undo step for the drag */
  function drag(e: PointerEvent, what: 'horizon' | 'sun') {
    const pic = el
    if (!pic) return
    e.stopPropagation()
    e.preventDefault()
    editor.beginGesture()
    startDrag(e, {
      threshold: 1,
      onMove: (_dx, _dy, ev) => {
        const [u, v] = photoAt(ev)
        editLiving(pic.id, (living) => {
          if (what === 'horizon') living.horizon = unit(v)
          else living.sun = [unit(u), unit(v)]
        })
      },
      onEnd: () => editor.endGesture(),
    })
  }

  /** an arrow moves the handle that way on the page, by 1 % of the frame, 10 % with Shift */
  function onKey(e: KeyboardEvent, what: 'horizon' | 'sun') {
    // the canvas would take Tab to select the next element
    if (e.key === 'Tab') e.stopPropagation()
    if (!el || !place || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    e.stopPropagation()
    const from: [number, number] = what === 'sun' ? sunAt! : [el.width / 2, horizonY!]
    const by = e.shiftKey ? 0.1 : 0.01
    const to = arrowToPhoto(el, from, e.key, by, place.rotation, what === 'horizon')
    if (!to) return
    editLiving(el.id, (living) => {
      if (what === 'horizon') living.horizon = unit(to[1])
      else living.sun = [unit(to[0]), unit(to[1])]
    })
  }

  // phones: the panel's sheet covers the lower canvas, so the picture moves (and shrinks if
  // need be) into the part above it, for each picture and when the sheet's size changes: its
  // rows load after it and make it taller
  const id = $derived(el?.id)
  $effect(() => {
    const viewport = id && frame?.offsetParent
    const sheet = document.querySelector('.artboard-sheet')
    if (!viewport || !sheet) return
    const observer = new ResizeObserver(() => {
      const at = place
      if (!at) return
      const v = viewport.getBoundingClientRect()
      const room = { w: v.width, h: sheet.getBoundingClientRect().top - v.top }
      const { zoom, pan } = editor
      const bottom = v.top + pan.y + (at.y + at.height) * zoom
      if (room.h <= 0 || bottom <= v.top + room.h) return
      const z = Math.min(zoom, (0.9 * room.h) / at.height, (0.9 * room.w) / at.width)
      editor.setViewport(z, {
        x: room.w / 2 - (at.x + at.width / 2) * z,
        y: room.h / 2 - (at.y + at.height / 2) * z,
      })
    })
    observer.observe(sheet)
    return () => observer.disconnect()
  })

  const horizonY = $derived(el?.living ? photoToBox(el, 0.5, el.living.horizon ?? 0.5)[1] : null)
  const sunAt = $derived(el?.living?.sun ? photoToBox(el, ...el.living.sun) : null)
</script>

{#if el && place && rect}
  {@const { zoom, pan } = editor}
  <div
    bind:this={frame}
    class="living-overlay"
    role="presentation"
    class:armed={!!session.tool}
    data-living-overlay
    style:left="{pan.x + place.x * zoom}px"
    style:top="{pan.y + place.y * zoom}px"
    style:width="{place.width * zoom}px"
    style:height="{place.height * zoom}px"
    style:transform={place.rotation ? `rotate(${place.rotation}deg)` : undefined}
    onpointerdown={down}
  >
    <div class="clip">
      <canvas
        bind:this={tint}
        class="tint"
        data-living-tint
        hidden={!session.showMasks}
        style:left="{rect.left * zoom}px"
        style:top="{rect.top * zoom}px"
        style:width="{rect.imgW * zoom}px"
        style:height="{rect.imgH * zoom}px"
        style:transform="scale({el.flipH ? -1 : 1}, {el.flipV ? -1 : 1})"
      ></canvas>
    </div>
    <!-- at the frame's edge the sums of a crop end a hair outside it -->
    {#if horizonY !== null && horizonY >= -0.01 && horizonY <= el.height + 0.01}
      <div
        class="horizon"
        role="slider"
        tabindex="0"
        aria-label={t('Horizon')}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={spokenAt(el, [0, horizonY])[1]}
        data-living-horizon
        style:top="{horizonY * zoom}px"
        onpointerdown={(e) => drag(e, 'horizon')}
        onkeydown={(e) => onKey(e, 'horizon')}
      ></div>
    {/if}
    {#if sunAt}
      {@const [across, down] = spokenAt(el, sunAt)}
      <div
        class="sun"
        role="slider"
        tabindex="0"
        aria-label={t('Sun|Living Photo')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={across}
        aria-valuetext="{across}%, {down}%"
        data-living-sun
        style:left="{sunAt[0] * zoom}px"
        style:top="{sunAt[1] * zoom}px"
        onpointerdown={(e) => drag(e, 'sun')}
        onkeydown={(e) => onKey(e, 'sun')}
      ></div>
    {/if}
  </div>
{/if}

<style>
  [role='slider']:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .living-overlay {
    position: absolute;
    z-index: 6;
    pointer-events: none;
  }

  .living-overlay.armed {
    pointer-events: auto;
    cursor: crosshair;
    touch-action: none;
  }

  .clip {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .tint {
    position: absolute;
    max-width: none;
  }

  .horizon {
    position: absolute;
    left: 0;
    right: 0;
    height: 9px;
    margin-top: -4px;
    pointer-events: auto;
    cursor: ns-resize;
    touch-action: none;
  }

  .horizon::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 3px;
    border-top: 2px dashed var(--on-picture-halo);
    filter: drop-shadow(0 0 1px var(--on-picture-edge));
  }

  .sun {
    position: absolute;
    width: 18px;
    height: 18px;
    margin: -9px 0 0 -9px;
    border-radius: 50%;
    border: 3px solid var(--on-picture-halo);
    background-color: transparent;
    box-shadow:
      0 0 0 1px var(--on-picture-edge),
      inset 0 0 0 1px var(--on-picture-edge);
    pointer-events: auto;
    cursor: move;
    touch-action: none;
  }
</style>
