<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { untrack } from 'svelte'
  import { ANIMATION_CSS, transitionAnimation } from '../../animation/keyframes'
  import { loadPresetPlayer } from '../../animation/preset-player'
  import type { ParamValue } from '../../animation/registry'
  import type { ArtboardDocument, CanvasElement, Page, TransitionEffect } from '../../types'
  import { planVideo, videoAt } from '../../export/video/plan'
  import {
    perspectiveOf,
    planeMatrix,
    flyThroughDrive,
  } from '../../export/video/fly-through-frames'
  import type { PlaneShot } from '../../fly-through/kind'
  import { slidesOf } from '../../fly-through/slides'
  import { revealAt } from '../../fly-through/reveal'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import { createSoundPlayer } from '../../sound/player'
  import { documentSounds, nearSounds, stepSounds } from '../../sound/sounds'
  import { editor, VIDEO_FIT_MARGIN } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import { sceneVoices } from '../../video/duck'
  import { elementShown, isVideo } from '../../video/model'
  import { previewAudio } from '../../video/preview-audio'
  import { filmCss, filmOf, hasLook, previewGrainFrame } from '../../video/film'
  import { grainTileUrl } from '../../export/video/look'
  import StageScene from './StageScene.svelte'
  import CaptionLayer from './CaptionLayer.svelte'
  import MusicLoadingNotice from './MusicLoadingNotice.svelte'
  import { waitingClips } from '../template-music-wait.svelte'
  import { timeline } from './state.svelte'

  /**
   * The preview stage over the editing canvas (docs/spec/video.md, 3, Playhead and
   * preview): the frame at the playhead as the video plan plays it (planVideo, videoAt:
   * the export's scenes, times and transitions), played on with its sound from there.
   * A click on it, Esc or any edit returns to the editing canvas.
   */
  /**
   * `full`: over the whole window (Play full screen), without the editing margin; `played`: a
   * video that is not the open document (a deck's recorded talk), however long
   */
  let { full = false, played }: { full?: boolean; played?: ArtboardDocument } = $props()

  const doc = $derived(played ?? editor.doc)
  const margin = $derived(full ? 0 : VIDEO_FIT_MARGIN)
  /** counts up once the player of PowerPoint's own effects is there: planned again with it */
  let players = $state(0)
  $effect(() => void loadPresetPlayer(doc.pages)?.then(() => players++))
  const plan = $derived.by(() => {
    void players
    return planVideo(doc, {
      perPage: 5000,
      longest: played && Infinity,
      ...(isVideo(doc) ? {} : { pages: [editor.pageIndex] }),
    })
  })
  const moment = $derived(plan.pages.length ? videoAt(plan, timeline.playhead) : null)

  let box = $state({ width: 0, height: 0 })
  const scale = $derived(
    box.width && box.height
      ? Math.min((box.width - margin * 2) / doc.width, (box.height - margin * 2) / doc.height)
      : 0,
  )

  /** a scene of the plan with its page, size and local time */
  const layer = (i: number, local: number) => {
    const planned = plan.pages[i]!
    const page = doc.pages[planned.index]!
    const revealIds =
      planned.stop === undefined ? undefined : plan.flyThrough?.reveal?.[planned.stop]
    return { planned, page, height: pageHeight(doc, page), local, revealIds }
  }
  const shown = $derived(moment ? layer(moment.current, moment.local) : null)
  const under = $derived(
    moment?.previous ? layer(moment.previous.index, moment.previous.local) : null,
  )
  /**
   * a video's fly-through (docs/spec/fly-through.md, 2.7), drawn as the export draws it:
   * the scenes' fills, the live layer at the playhead's driver, then the scenes, laid out in
   * a move by the kind's planes; reduced motion cuts, a phone draws the light mode
   */
  const media = (query: string) => typeof matchMedia === 'function' && matchMedia(query).matches
  const reduced = media('(prefers-reduced-motion: reduce)')
  const light = media('(max-width: 639px)')
  const vs = $derived(plan.flyThrough)
  const placement = $derived(slidesOf(vs?.flyThrough))
  const flat = $derived(placement === 'flat')
  const stops = $derived(vs?.track.stops ?? [])
  const drive = $derived(
    vs && moment
      ? flyThroughDrive(
          vs,
          plan.pages.map((p) => p.stop),
          moment,
          reduced,
        )
      : null,
  )
  /** in a move (not cut): the scene before is drawn too */
  const moving = $derived(!!drive && !!moment?.move && !reduced && drive.u < 1)
  const revealShare = (stop: number | undefined) =>
    moving && !flat && vs && drive && stop !== undefined ? revealAt(vs.track, drive.t, stop) : 1
  let planesOf = $state.raw<((t: number) => PlaneShot[]) | null>(null)
  $effect(() => {
    const v = vs
    planesOf = null
    if (!v || flat) return
    let live = true
    void import('../../export/video/fly-through')
      .then((m) => m.flyThroughPlanes(v))
      .then((f) => live && (planesOf = f))
    return () => {
      live = false
    }
  })
  /** each drawn scene's place in a move: the export's matrix of its plane, by plan index */
  const placed = $derived.by(() => {
    if (!vs || !drive || !planesOf || flat) return null
    if (!moving && placement !== 'canvas') return null
    const byStop = new Map(planesOf(drive.t).map((p) => [p.index, p]))
    const at = (stop: number | undefined) => {
      const p = stop === undefined ? undefined : byStop.get(stop)
      if (!p) return moving ? { transform: 'none', opacity: 0, z: 0 } : undefined
      const [a, b, c, d, e, f] = planeMatrix(p.transform, doc.width, doc.height, perspectiveOf(vs))
      return {
        transform: `matrix(${a}, ${b}, ${c}, ${d}, ${e * scale}, ${f * scale})`,
        opacity: Math.min(1, Math.max(0, p.opacity)),
        z: p.z,
      }
    }
    return { under: at(moment?.move?.from), shown: at(shown?.planned.stop) }
  })
  /**
   * a scene over the fly-through without its fill, and its fill alone under the fly-through: one object
   * per page, so a frame that moves the playhead draws no page anew
   */
  const bares = new WeakMap<Page, Page>()
  const fills = new WeakMap<Page, Page>()
  const once = (cache: WeakMap<Page, Page>, page: Page, make: () => Page) => {
    let out = cache.get(page)
    if (!out) cache.set(page, (out = make()))
    return out
  }
  const bare = (page: Page): Page =>
    vs
      ? once(bares, page, () => ({
          ...page,
          background: 'transparent',
          backgroundImage: undefined,
        }))
      : page
  const fillOf = (page: Page): Page => once(fills, page, () => ({ ...page, elements: [] }))

  /** the transition placed at the moment, paused there (set again on every frame it plays) */
  const animation = $derived.by(() => {
    const tr = moment?.transition
    if (!tr || (flat && reduced)) return undefined
    const css = transitionAnimation(
      tr.effect as TransitionEffect,
      tr.duration,
      'full',
      '',
      tr.params as Record<string, ParamValue> | undefined,
    )
    return css.replace(/ both$/, ` ${-Math.round(tr.local)}ms 1 normal both paused`)
  })
  /** clips that stand still over the transition, as the export has them (video.md, 11): none lies
   * under anything else that is shown */
  const still = $derived.by(() => {
    if (!animation || !shown || !under) return []
    const stands = (el: CanvasElement) => el.type === 'media' && !!el.clip?.still
    const shownOf = ({ page, local }: typeof shown) =>
      page.elements.filter((el) => !el.hidden && elementShown(el, local))
    if (!shownOf(under).some(stands)) return []
    const els = shownOf(shown)
    return els.slice(els.map(stands).lastIndexOf(false) + 1)
  })
  const stillPages = new WeakMap<Page, Page>()
  /**
   * the film's look over the scenes, as the export draws it (docs/spec/motion/film-post.md,
   * 10.3): the grade on the scenes, the wash, vignette and grain over them, the captions
   * above; the preview draws no motion blur (10.2)
   */
  const film = $derived(filmOf(doc))
  const look = $derived(
    shown && hasLook(film)
      ? filmCss(
          film,
          previewGrainFrame(timeline.playhead),
          doc.width * scale,
          shown.height * scale,
          film.grain > 0 ? grainTileUrl() : undefined,
        )
      : null,
  )
  /**
   * the film's bloom over the scenes, before the grade (docs/spec/motion/film-post.md, 11.8):
   * the export's numbers as an SVG filter on the scenes, its gain at the playhead; the code
   * loads only for a film with bloom
   */
  let bloomCode = $state.raw<typeof import('../../video/bloom') | null>(null)
  $effect(() => {
    if (film.bloom && !bloomCode) void import('../../video/bloom').then((m) => (bloomCode = m))
  })
  const uid = $props.id()
  const bloomId = `film-bloom-${uid}`
  const bloomSvg = $derived(
    shown && film.bloom && bloomCode
      ? bloomCode.bloomFilter(
          bloomId,
          film.bloom,
          bloomCode.bloomGain(film.bloom, timeline.playhead),
          shown.height * scale,
        )
      : '',
  )
  const sceneFilter = $derived(
    [bloomSvg ? `url(#${bloomId})` : '', look?.filter ?? ''].filter(Boolean).join(' ') || null,
  )
  /** the plan's scene on show (a number: it changes only when the scene does) */
  const currentScene = $derived(moment?.current)

  // ── sound: the audio clips from the playhead; each scene's effect and transition sounds
  const audio = previewAudio(() => sceneVoices(doc))
  /** a template's music still on its way: it plays from its stream as it renders (video.md, 1) */
  const waiting = $derived(played ? [] : waitingClips(editor.doc, editor.past))
  const clips = () => [...(doc.audio ?? []), ...waiting]
  const sounds = createSoundPlayer()
  let timers: ReturnType<typeof setTimeout>[] = []
  const quiet = () => {
    for (const x of timers) clearTimeout(x)
    timers = []
  }
  $effect(() => {
    if (!timeline.playing || timeline.muted) {
      audio.stop()
      return
    }
    untrack(() => void audio.start(clips(), timeline.playhead))
  })
  // a clip that joins the document while it plays (a template's music arriving) joins the
  // sound at the playhead (docs/spec/video.md, 1, Templates with sound and captions)
  $effect(() => {
    const all = clips()
    if (!untrack(() => timeline.playing && !timeline.muted)) return
    untrack(() => void audio.join(all, timeline.playhead))
  })
  // the scene under the playhead and the next are readied in idle time
  // (docs/spec/sound-effects.md, Ready before they play)
  $effect(() => {
    const i = currentScene
    if (i === undefined) return
    const near = nearSounds(doc, plan.pages[i]!.index)
    untrack(() => sounds.prepare(near))
  })
  // a scene's sounds as it plays: scheduled from where the playhead entered it, or from its
  // start when that is less than a step behind its tab past it (the playhead steps every
  // 0.1 s there: docs/spec/shell.md, Background tabs rest)
  $effect(() => {
    const i = currentScene
    if (!timeline.playing || timeline.muted || i === undefined) {
      quiet()
      return
    }
    untrack(() => {
      quiet()
      const planned = plan.pages[i]!
      const entered = timeline.playhead - planned.start
      const local = entered < 150 ? 0 : entered
      const byKey = documentSounds(doc)
      const page = doc.pages[planned.index]!
      if (!local && page.transitionSound) sounds.play(page.transitionSound)
      for (const { at, key } of stepSounds(planned.timeline.auto))
        if (at >= local) timers.push(setTimeout(() => sounds.play(byKey.get(key)), at - local))
    })
  })
  $effect(() => () => {
    quiet()
    audio.close()
    sounds.close()
  })
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="stage"
  class:full
  role="button"
  tabindex="-1"
  aria-label={t('Preview: click to return to editing')}
  data-preview-stage
  bind:clientWidth={box.width}
  bind:clientHeight={box.height}
  onclick={() => timeline.stopPreview()}
>
  {@html trustedHtml(`<style>${ANIMATION_CSS}</style>`)}
  {#if shown && scale > 0}
    <div class="screen" style:width="{doc.width * scale}px" style:height="{shown.height * scale}px">
      {#if bloomSvg}{@html trustedHtml(bloomSvg)}{/if}
      <div class="graded" style:filter={sceneFilter}>
        {#if vs && drive}
          <!-- the fly-through: the scenes' fills, then the live layer (fly-through.md, 2.7) -->
          <div
            class="fly-through-under"
            style:width="{doc.width}px"
            style:height="{doc.height}px"
            style:transform="scale({scale})"
          >
            {#each moving && under ? [under, shown] : [shown] as fill, i (fill.page.id)}
              <div class="fly-through-fill" style:opacity={i === 1 ? drive.u : 1}>
                <PageRenderer
                  page={fillOf(fill.page)}
                  width={doc.width}
                  height={fill.height}
                  number={fill.planned.index + 1}
                />
              </div>
            {/each}
            <!-- loaded only for a video with a fly-through (fly-through.md, 7) -->
            {#await import('../canvas/FlyThroughBackdrop.svelte') then { default: FlyThroughBackdrop }}
              <FlyThroughBackdrop
                shot={{ flyThrough: vs.flyThrough, stops, t: drive.t, mode: 'show', light, moving }}
                width={doc.width}
                height={doc.height}
              />
            {/await}
          </div>
        {/if}
        {#if under && (flat ? !!animation : !vs || moving)}
          {#key under.page.id}
            <StageScene
              page={bare(under.page)}
              timeline={under.planned.timeline}
              width={doc.width}
              height={under.height}
              {scale}
              local={under.local}
              playing={timeline.playing}
              number={under.planned.index + 1}
              plane={placed?.under}
              revealIds={under.revealIds}
              revealShare={revealShare(under.planned.stop)}
            />
          {/key}
        {/if}
        {#key shown.page.id}
          <StageScene
            page={bare(shown.page)}
            timeline={shown.planned.timeline}
            width={doc.width}
            height={shown.height}
            {scale}
            local={shown.local}
            playing={timeline.playing}
            number={shown.planned.index + 1}
            {animation}
            plane={placed?.shown}
            revealIds={shown.revealIds}
            revealShare={revealShare(shown.planned.stop)}
            without={still.map((el) => el.id)}
          />
        {/key}
        {#if still.length}
          <StageScene
            page={once(stillPages, shown.page, () => ({
              ...shown.page,
              background: 'transparent',
              backgroundImage: undefined,
              elements: still,
            }))}
            timeline={shown.planned.timeline}
            width={doc.width}
            height={shown.height}
            {scale}
            local={shown.local}
            playing={timeline.playing}
            number={shown.planned.index + 1}
          />
        {/if}
      </div>
      {#each look?.layers ?? [] as css, i (i)}
        <div style={css}></div>
      {/each}
      <CaptionLayer {doc} time={timeline.playhead} {scale} />
    </div>
  {/if}
  {#if timeline.playing && !timeline.muted && waiting.length}
    <MusicLoadingNotice clips={waiting} time={timeline.playhead} />
  {/if}
</div>

<style>
  .stage {
    position: absolute;
    inset: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: var(--color-ink-50);
    cursor: pointer;
  }

  .full {
    background-color: var(--color-show);
  }

  .graded {
    position: absolute;
    inset: 0;
  }

  .fly-through-under,
  .fly-through-fill {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
  }

  .screen {
    position: relative;
    overflow: hidden;
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }
</style>
