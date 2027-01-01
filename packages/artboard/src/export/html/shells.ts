// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import { arrivalCss, exportAnimationCss } from '../../animation/keyframes'
import { LINKS_SOURCE, MENU_SOURCE, linksNeeded, menuNeeded } from './links'
import { PLAYER_SOURCE } from '../../animation/player'
import { policyTimeline, REDUCE_SOURCE, reduceTimeline, stillPolicy } from '../../animation/reduce'
import { HOOKS_SOURCE } from '../../animation/hooks'
import { TRAIL_SOURCE, trailNeeded } from '../../animation/trail'
import { HIT_SOURCE, hitNeeded } from '../../animation/hit'
import { groupEnd, type Timeline } from '../../animation/timeline'
import { endlessMotion } from '../../animation/bounded'
import type { MotionPolicy } from '../../types'
import type { RevealItem } from '../../animation/reveal'
import { PIECES_SOURCE, piecesNeeded } from '../../animation/pieces'
import { MATERIAL_SOURCE } from '../../animation/material'
import { maskSource } from '../../animation/material-sig'
import { SHADER_SOURCE } from '../../animation/shader'
import { LENS_SOURCE } from '../../animation/lens'
import { livingScript } from './living'
import { seamlessScript } from '../../media/seamless'
import { SEGMENT_SOURCE } from '../../animation/segment'
import { scrollNeeded, type Pin } from '../../animation/scroll'
import { SCROLL_SOURCE } from '../../animation/scroll-dom'
import { RESPONSIVE_CSS } from './responsive/emit'
import { FLOW_SCROLL_SOURCE, flowScrollNeeded } from '../../animation/flow-scroll'
import { DRAG_SOURCE, dragNeeded } from '../../animation/drag'
import { NAV_CSS } from '../../text/nav-state'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { CALC_SOURCE, calcNeeded } from '../../calc/walker'
import { lightFieldScript } from '../../lightfield/runtime-text'
import { codeSiteStart } from '../../code/site-text'

/**
 * the live results' own script, constant text (calc/walker.ts); none without a result; and
 * the light field runtime where the markup has a light field (lightfield/runtime-text.ts)
 */
const ownScripts = (markup: string, policy?: MotionPolicy) =>
  (calcNeeded(markup) ? `\n<script>${CALC_SOURCE}</script>` : '') +
  lightFieldScript(markup, motionLevelSource(policy))

/** the nav-state hover rules, only when the markup has a nav state (docs/spec/motion.md, 9.30) */
const navCss = (markup: string) => (markup.includes('data-nav=') ? NAV_CSS : '')

/** Complete HTML documents around rendered page markup, one shell per document kind. */

/** JSON that is safe inside a <script> element */
function json(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

interface HeadOptions {
  title: string
  /** the language of the document's text (docs/spec/editors.md, HTML export language) */
  lang: string
  dir: 'ltr' | 'rtl'
  /** link fonts/fonts.css (the fonts travel inside the export) */
  fonts: boolean
  css: string
  background?: string
  /** a script that runs in the head, before the first paint */
  script?: string
  /** a website's description, share and favicon tags (site/settings.ts, `siteHeadTags`) */
  meta?: string
}

function head(
  { title, lang, dir, fonts: withFonts, css, script, meta }: HeadOptions,
  /** the page transitions the document plays (CSS animation values) */
  transitions: (string | undefined)[] = [],
): string {
  const fonts = withFonts ? '<link rel="stylesheet" href="fonts/fonts.css">' : ''
  return `<!doctype html>
<html lang="${escapeMarkup(lang)}"${dir === 'rtl' ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="generator" content="GladOffice">
<title>${escapeMarkup(title)}</title>${meta ? `\n${meta}` : ''}
${fonts}
<link rel="stylesheet" href="tokens.css">
<style>
*{box-sizing:border-box}
html,body{margin:0;padding:0}
img{display:block}
a.artboard-el,a.artboard-el:visited{color:inherit;text-decoration:none}
${exportAnimationCss(transitions)}
</style>
<style>
${css}
</style>${script ? `\n<script>${script}</script>` : ''}
</head>`
}

// ───────────────────────────────────────────── deck

interface DeckSlide {
  markup: string
  height: number
  /** CSS animation value of the page transition */
  transition?: string
  /** the key (in `sounds`) of the sound the slide plays as it appears */
  sound?: string
  /** its clicks are the pause points of a slide's timeline: gone to and back to one by one */
  pauses?: boolean
}

const DECK_CSS = `
html,body{height:100%;background:#000;overflow:hidden}
.artboard-stage{position:absolute;left:0;top:0;transform-origin:0 0}
.artboard-slide{position:absolute;left:0;top:0;display:none}
.artboard-slide.is-current{display:block}
.artboard-progress{position:fixed;left:0;bottom:0;height:3px;width:100%;background:rgba(255,255,255,.12);z-index:2}
.artboard-progress i{display:block;height:100%;width:0;background:rgba(255,255,255,.75);transition:width .3s}
`

const DECK_RUNTIME = `
(function () {
  var slides = [].slice.call(document.querySelectorAll('.artboard-slide'));
  var stage = document.querySelector('.artboard-stage');
  var bar = document.querySelector('.artboard-progress i');
  var W = +stage.getAttribute('data-width');
  var index = -1, viewed = -1, player = null, shown = null, clickAt = 0, began = 0, ends = 0, soundTimers = [];
  // each sounding step of a group as it starts (docs/spec/sound-effects.md); none without motion
  function sounds(steps) {
    if (!steps || MOTION === 'off' || typeof artboardSound !== 'function') return;
    var at = 0;
    steps.forEach(function (st) {
      at += st.delay;
      if (st.sound) soundTimers.push(setTimeout(artboardSound, at, st.sound));
    });
  }
  // ms until the last of a group's steps ends
  var lasts = ${groupEnd.toString()};
  function quiet() { soundTimers.forEach(clearTimeout); soundTimers = []; }
  function fit() {
    var s = slides[index], h = +s.getAttribute('data-height');
    var iw = document.documentElement.clientWidth, ih = innerHeight;
    var k = Math.min(iw / W, ih / h);
    stage.style.width = W + 'px';
    stage.style.height = h + 'px';
    stage.style.transform = 'scale(' + k + ')';
    stage.style.left = (iw - W * k) / 2 + 'px';
    stage.style.top = (ih - h * k) / 2 + 'px';
  }
  function show(i, how) {
    if (i < 0 || i >= slides.length || i === index) return;
    var from = index, held = [];
    if (index >= 0) {
      // a clip stops when its slide is left
      [].forEach.call(slides[index].querySelectorAll('video,audio'), function (m) { m.pause(); });
      slides[index].classList.remove('is-current');
    }
    viewed = from;
    index = i;
    var s = slides[i];
    s.classList.add('is-current');
    fit();
    // a fly-through moves here (docs/spec/fly-through.md, 5); the builds wait for it
    document.dispatchEvent(new CustomEvent('gladoffice:slide', { detail: {
      from: from, to: i, how: how, hold: function (p) { held.push(p); } } }));
    // the slide left stops: its timers, loops and pieces end with it
    if (player) player.finish();
    shown = reduceTimeline(TIMELINES[i], MOTION);
    clickAt = began = ends = 0;
    quiet();
    player = artboardPlayer(s, shown);
    if (how === 'back') {
      player.finish();
      clickAt = shown.clicks.length;
      // no transition going back (a slide shown again would replay the last one set)
      s.style.animation = '';
    } else {
      // the slide's own sound, as it appears going forward (docs/spec/sound-effects.md)
      var sound = s.getAttribute('data-sound');
      if (sound && how === 'forward' && typeof artboardSound === 'function') artboardSound(sound);
      player.reset();
      var p = player, auto = shown.auto;
      var play = function () { if (p === player) { sounds(auto); p.playAuto(); ends = lasts(auto); } };
      if (held.length) Promise.all(held).then(play); else play();
      var tr = s.getAttribute('data-transition');
      // reduced: a fade; off: none (docs/spec/motion.md, 9.27)
      if (tr && MOTION !== 'full') tr = MOTION === 'off' ? '' : 'artboard-tr-fade 200ms linear both';
      s.style.animation = 'none';
      void s.offsetWidth;
      s.style.animation = tr && how === 'forward' ? tr : '';
    }
    bar.style.width = ((i + 1) / slides.length) * 100 + '%';
    if (history.replaceState) history.replaceState(null, '', '#' + (i + 1));
  }
  // a slide with pause points (docs/spec/editors/design-animation.md, Animated presentations)
  function pauses() { return slides[index].hasAttribute('data-pauses'); }
  // forward while it plays: at once to the pause point, waiting there
  function arrive() {
    var now = player.time();
    if (!pauses() || now >= ends) return false;
    quiet();
    player.seek(ends);
    player.resume();
    // the player leaves out a clip's commands the jump passed
    var steps = clickAt ? shown.clicks[clickAt - 1] : shown.auto, at = began;
    steps.forEach(function (st) {
      at += st.delay;
      if (st.kind !== 'media' || at <= now) return;
      clipsOf(function (id) { return id === st.id; }).forEach(function (m) {
        if (st.effect === 'play') playClip(m); else m.pause();
        if (st.effect === 'stop') m.currentTime = 0;
      });
    });
    return true;
  }
  // the slide's clips whose element's id passes
  function clipsOf(passes) {
    return [].filter.call(slides[index].querySelectorAll('[data-el-id] video,[data-el-id] audio'), function (m) {
      return passes(m.closest('[data-el-id]').getAttribute('data-el-id'));
    });
  }
  function playClip(m) {
    var p = m.play();
    if (p && p.catch) p.catch(function () {});
  }
  // back to pause point n: what its clicks and those before brought in stands there
  function rewind(n) {
    var undone = {};
    shown.clicks.slice(n).forEach(function (g) {
      g.forEach(function (st) { if (st.effect === 'play') undone[st.id] = 1; });
    });
    // a clip that had started by then keeps its place and plays on; the player's reset stops all
    var clips = clipsOf(function (id) { return !undone[id]; }).map(function (m) { return [m, m.currentTime, m.paused]; });
    var was = player.time();
    quiet();
    player.reset();
    player.playAuto();
    ends = lasts(shown.auto);
    for (clickAt = 0; clickAt < n; clickAt++) {
      player.next();
      ends = Math.max(ends, lasts(shown.clicks[clickAt]));
    }
    // each group began just now: past the longest of them all have ended; loops keep their time
    ends = Math.max(ends + 50, was);
    player.seek(ends);
    player.resume();
    clips.forEach(function (c) {
      c[0].currentTime = c[1];
      if (!c[2]) playClip(c[0]);
    });
  }
  function next() {
    if (arrive()) return;
    if (player && player.next()) {
      began = player.time();
      ends = began + lasts(shown.clicks[clickAt]);
      return sounds(shown.clicks[clickAt++]);
    }
    show(index + 1, 'forward');
  }
  function prev() {
    if (pauses() && clickAt) rewind(clickAt - 1);
    else show(index - 1, 'back');
  }
  addEventListener('keydown', function (e) {
    // keys on a focused player (space, arrows) work the player, not the slides
    if (e.target && e.target.closest && e.target.closest('video,audio')) return;
    var k = e.key;
    // a focused input field takes the keys (typing, arrows, Page keys); Escape leaves it
    if (e.target && e.target.closest && e.target.closest('input,textarea,select')) {
      if (k === 'Escape' && e.target.blur) e.target.blur();
      return;
    }
    if (k === 'ArrowRight' || k === ' ' || k === 'PageDown' || k === 'Enter' || k === 'ArrowDown') next();
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace' || k === 'ArrowUp') prev();
    else if (k === 'Home') show(0, 'forward');
    else if (k === 'End') show(slides.length - 1, 'back');
    // the F place where the layout has no Latin letters
    else if ((k === 'f' || k === 'F' || (e.code === 'KeyF' && k > '\\u024f')) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    } else return;
    e.preventDefault();
  });
  addEventListener('click', function (e) {
    // a click on a player's controls never turns the slide
    if (e.target.closest && e.target.closest('video,audio')) return;
    // nor a click on a form control, its label or its field
    if (e.target.closest && e.target.closest('.artboard-form,input,textarea,select,label')) return;
    var a = e.target.closest && e.target.closest('a');
    if (a) {
      var href = a.getAttribute('href') || '';
      // a slide link (#n) or a slide step (#first, #last, #next, #previous, #last-viewed, #end)
      var step = href.slice(1);
      if (href.charAt(0) === '#') {
        e.preventDefault();
        if (step === 'first') show(0, 'forward');
        else if (step === 'last') show(slides.length - 1, 'back');
        else if (step === 'next') show(index + 1, 'forward');
        else if (step === 'previous') show(index - 1, 'back');
        else if (step === 'last-viewed') show(viewed, viewed < index ? 'back' : 'forward');
        else if (step === 'end') {
          // a page cannot close itself: the show leaves full screen
          if (document.fullscreenElement) document.exitFullscreen();
        }
        else show(+step - 1, 'forward');
      }
      return;
    }
    if (e.clientX < innerWidth * 0.3) prev(); else next();
  });
  var x0 = null;
  addEventListener('touchstart', function (e) {
    x0 = e.target.closest && e.target.closest('.artboard-form') ? null : e.touches[0].clientX;
  }, { passive: true });
  addEventListener('touchend', function (e) {
    if (x0 === null) return;
    var dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (dx < -40) next(); else if (dx > 40) prev();
  });
  addEventListener('resize', fit);
  var start = parseInt(location.hash.slice(1), 10);
  show(start > 0 && start <= slides.length ? start - 1 : 0, 'forward');
})();
`

/**
 * The viewer's motion level as the exported page computes it (docs/spec/motion.md, 1.5 and
 * 9.26): the document's policy baked in (never: off, always: full), else the system's
 * reduced-motion setting, read at load.
 */
const REDUCE_ASKED =
  "typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches"
function motionLevelSource(policy?: MotionPolicy): string {
  if (stillPolicy(policy)) return "'off'"
  if (policy === 'always') return "'full'"
  return `${REDUCE_ASKED} ? 'reduced' : 'full'`
}

/**
 * Whether the page puts its hover effects back over the off level, `HOVER`
 * (docs/spec/motion.md, 9.27): under hover only, unless the viewer asks for reduced motion
 * (then the still feedback of `linkCss` shows, as under never).
 */
function hoverLevelSource(policy?: MotionPolicy): string {
  return policy === 'hover-only' ? `!(${REDUCE_ASKED})` : 'false'
}

/**
 * The motion runtime every export carries (docs/spec/motion.md, 1.8): the player, the
 * reduced-motion rule and the viewer's motion level, `MOTION`, which every other runtime
 * piece takes its level from.
 */
const motionRuntime = (policy?: MotionPolicy) => `
var artboardPlayer = ${PLAYER_SOURCE};
var reduceTimeline = ${REDUCE_SOURCE};
var MOTION = ${motionLevelSource(policy)};
var HOVER = ${hoverLevelSource(policy)};
`

/**
 * The runtime pieces (docs/spec/motion.md, 9.9), only when a page needs them: segments,
 * overlays and style moves, with the material mask engine when a page reveals by material,
 * the shader runtime when it has a shader background and the lens when it has an axis lens
 * (9.14), and Living Photo's when it has a living picture (living.ts). The player finds them
 * as `motionPieces`, the hooks the lens as `motionLens`.
 */
function piecesRuntime(timelines: Timeline[]): string {
  const steps = timelines.flatMap((t) => [
    ...t.auto,
    ...t.clicks.flat(),
    ...(t.loops ?? []),
    ...(t.hover ?? []),
    ...(t.scroll ?? []),
  ])
  const need = piecesNeeded(steps)
  if (!need.pieces) return ''
  // batch 4 (docs/spec/motion.md, 9.14): the shader runtime and the lens, only when used
  const gl = need.gl ? `var motionShader = (${SHADER_SOURCE})();\n` : ''
  const lens = need.lens ? `var motionLens = (${LENS_SOURCE})(${SEGMENT_SOURCE});\n` : ''
  const living = need.lp ? livingScript() : ''
  return `${gl}${lens}${living}var motionPieces = function (host) { return (${PIECES_SOURCE})(host, ${maskSource(need.masks, MATERIAL_SOURCE)}, ${SEGMENT_SOURCE}, ${need.gl ? 'motionShader' : 'null'}, ${need.lens ? 'motionLens' : 'null'}, ${living ? 'motionLiving' : 'null'}); };`
}

/**
 * Transition and effect sounds (docs/spec/sound-effects.md, HTML export): `artboardSound(key)`
 * plays SOUNDS[key] with an Audio element, but only once the viewer has clicked, pressed a
 * key or touched the page, so the first slide at load is silent and no browser blocks it.
 */
const SOUND_RUNTIME = `
var artboardSound = (function () {
  var armed = false;
  function arm() { armed = true; }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (e) {
    addEventListener(e, arm, { capture: true, passive: true });
  });
  return function (key) {
    if (!armed || !SOUNDS[key]) return;
    try {
      var played = new Audio(SOUNDS[key]).play();
      if (played && played.catch) played.catch(function () {});
    } catch (e) {}
  };
})();
`

/**
 * each exported clip plays at the volume set in the editor; a video's clip at its rate and
 * from its offset when it starts below it, its volume ramped over its fades while it plays
 * (docs/spec/video.md, 11)
 */
const MEDIA_RUNTIME = `
[].forEach.call(document.querySelectorAll('video,audio'), function (m) {
  var v = m.getAttribute('data-volume'), r = +m.getAttribute('data-playback-rate'), o = +m.getAttribute('data-media-start');
  var fi = +m.getAttribute('data-fade-in') * (r || 1), fo = +m.getAttribute('data-fade-out') * (r || 1), e = +m.getAttribute('data-media-end');
  if (v) m.volume = +v;
  if (r) { m.preservesPitch = false; m.defaultPlaybackRate = m.playbackRate = r; }
  if (o) m.addEventListener('play', function () { if (m.currentTime < o) m.currentTime = o; });
  if (fi || fo) {
    var base = m.volume;
    var ramp = function () {
      var t = m.currentTime, end = e || m.duration, g = 1;
      if (fi) g = Math.min(g, (t - o) / fi);
      if (fo && end) g = Math.min(g, (end - t) / fo);
      m.volume = base * Math.max(0, Math.min(1, g));
      if (!m.paused) requestAnimationFrame(ramp);
    };
    m.addEventListener('play', function () { requestAnimationFrame(ramp); });
    m.addEventListener('seeked', ramp);
  }
});
`

export function deckHtml(
  opts: HeadOptions & {
    width: number
    slides: DeckSlide[]
    timelines: Timeline[]
    /** the pause toggle's label in the document's language (shown when a slide loops) */
    pause?: string
    /** the document's motion policy (docs/spec/motion.md, 9.27); absent: the system's */
    policy?: MotionPolicy
    /** the sounds the slides and their effects play: key → file (docs/spec/sound-effects.md) */
    sounds?: Record<string, string>
  },
): string {
  const sounded = !!opts.sounds && Object.keys(opts.sounds).length > 0
  // a deck that never moves carries only what its final states need (9.26)
  // (a deck has no hover: hover only is never)
  const timelines = stillPolicy(opts.policy)
    ? opts.timelines.map((t) => reduceTimeline(t, 'off'))
    : opts.timelines
  // only motion that never ends needs the pause toggle (docs/spec/motion.md, 1.5)
  const loops = opts.pause && timelines.some(endlessMotion)
  const sections = opts.slides
    .map(
      (s, i) =>
        `<section class="artboard-slide" data-index="${i}" data-height="${s.height}"${
          s.transition ? ` data-transition="${escapeMarkup(s.transition)}"` : ''
        }${s.pauses ? ' data-pauses' : ''}${sounded && s.sound ? ` data-sound="${escapeMarkup(s.sound)}"` : ''}>${s.markup}</section>`,
    )
    .join('\n')
  return `${head(
    { ...opts, css: DECK_CSS + (loops ? PAUSE_CSS : '') + navCss(sections) + opts.css },
    opts.slides.map((s) => s.transition),
  )}
<body>
<div class="artboard-stage" data-width="${opts.width}">
${sections}
</div>
<div class="artboard-progress"><i></i></div>
<script>
var TIMELINES = ${json(timelines)};
${sounded ? `var SOUNDS = ${json(opts.sounds)};\n${SOUND_RUNTIME}` : ''}
${motionRuntime(opts.policy)}
${piecesRuntime(timelines)}
${DECK_RUNTIME}
${MEDIA_RUNTIME}
${seamlessScript(sections)}
${linksNeeded(sections) ? LINKS_SOURCE : ''}
${loops ? `${PAUSE_RUNTIME}artboardPause(${json(opts.pause)});` : ''}
${codeSiteStart(sections)}
</script>${ownScripts(sections, opts.policy)}
</body>
</html>
`
}

// ───────────────────────────────────────────── single page (site / app screen / design)

type PageMode = 'site' | 'app' | 'design'

const PAGE_CSS: Record<PageMode, string> = {
  site: `
.artboard-frame{position:relative;overflow:hidden;margin:0 auto}
`,
  app: `
body{background:#eceef3;min-height:100vh;display:flex;justify-content:center;align-items:flex-start}
.artboard-frame{position:relative;overflow:hidden;margin:24px auto;border-radius:28px;box-shadow:0 30px 80px -30px rgba(20,24,40,.45)}
@media (max-width:500px){.artboard-frame{margin:0;border-radius:0;box-shadow:none}}
`,
  design: `
body{background:#eceef3;min-height:100vh}
.artboard-frame{position:relative;overflow:hidden;margin:32px auto;box-shadow:0 20px 60px -24px rgba(20,24,40,.35)}
`,
}

/**
 * The page's scale, in CSS from the first paint: no script sizes or scales a website or an
 * app (docs/spec/editors.md, Website & App design › Export). The body is an inline-size
 * container, so `100cqw` is the window less a classic vertical scrollbar, and
 * `tan(atan2(a, b))` is a / b as a plain number. Sites fill the width; apps and designs
 * never upscale (an app fills a window up to 500 px). The frame is as tall as the page
 * times the scale plus what its scroll pins add (`d` page px, `dv` viewports each; the
 * runtime drops pins under reduced motion). A browser without these shows the page
 * unscaled at its own width, centred.
 */
function scaleCss(mode: PageMode, W: number, H: number, pins: Pin[], pinsAlways: boolean): string {
  const k = (avail: string) => `tan(atan2(${avail},${W}px))`
  const fit =
    mode === 'site'
      ? k('100cqw')
      : mode === 'app'
        ? `min(1,${k('100cqw')})}@media (max-width:500px){.artboard-frame{--artboard-k:${k('100cqw')}}`
        : `clamp(0,${k('100cqw - 64px')},1)`
  let d = 0
  let dv = 0
  for (const p of pins) {
    d += p.d
    dv += p.dv
  }
  const tall = (extra: number, views: number) =>
    `height:calc(${H + extra}px * var(--artboard-k)${views ? ` + ${views} * 100vh` : ''})`
  return `
body{container-type:inline-size}
.artboard-frame{--artboard-k:1;width:calc(${W}px * var(--artboard-k));${tall(d, dv)}}
.artboard-scale{position:absolute;left:0;top:0;transform-origin:0 0;transform:scale(var(--artboard-k))}
@supports (width:calc(1px * tan(atan2(1cqw,1px)))){${mode === 'site' ? 'html{overflow-x:hidden}' : ''}.artboard-frame{--artboard-k:${fit}}}
${pins.length && !pinsAlways ? `@media (prefers-reduced-motion:reduce){.artboard-frame{${tall(0, 0)}}}` : ''}`
}

/**
 * Reads the page's scale back from its CSS (scaleCss) on load and resize, and plays it: apps and designs at once; websites reveal each element as it scrolls into view
 * (docs/spec/motion.md, 6.1 and 9.7: one scroll read a frame against the places measured
 * on fit; an element starts when its top passes 85 % of the viewport, with its section, and
 * on load everything in the viewport starts; one scrolled past appears at once). Loops get a
 * pause toggle (1.5).
 */
const PAGE_RUNTIME = `
(function () {
  var root = document.currentScript.closest('[data-html-page]') || document;
  var frame = root.querySelector('.artboard-frame');
  var inner = frame.querySelector('.artboard-scale');
  var W = +frame.getAttribute('data-width');
  var mode = frame.getAttribute('data-mode');
  // a responsive page is laid out by CSS: nothing is scaled, positions are measured live
  var R = frame.hasAttribute('data-responsive'), measured = false;
  var hooks = null, check = null, sc = null, k = 1, top = 0, queued = 0;
  // a point of the page below the scroll module's pins (docs/spec/motion.md, 9.11), as
  // scrolled to \`v\` when given: what follows a pinned section moves with it (9.24)
  function at(y, v) { return sc ? sc.at(y, v) : y; }
  function fit() {
    if (R) { measured = false; if (hooks) hooks.fit(1); if (check) check(); return; }
    // the scale is CSS (scaleCss); the runtime only reads it back
    k = frame.getBoundingClientRect().width / W || 1;
    if (sc) sc.fit(k);
    top = frame.getBoundingClientRect().top + scrollY;
    if (hooks) hooks.fit(k, at);
    if (check) check();
  }
  var T = reduceTimeline(TIMELINE, MOTION);
  // hover only: the hover effects play over the off level (docs/spec/motion.md, 9.27)
  if (HOVER && TIMELINE.hover) T = Object.assign({}, T, { hover: TIMELINE.hover });
  // the in-page link targets' places as designed (page px), measured before anything moves:
  // what follows a pin moves with it, so a link goes where the pins place it (9.24)
  var Y = {};
  // pins, sticking, scrubbing, values and page colours, when the page has them
  if (!R && typeof artboardScroll === 'function' && (T.scrub || T.pins)) {
    // screen px over the page's scale: page px, whatever the window's width is at load
    var y0 = inner.getBoundingClientRect().top, k0 = frame.getBoundingClientRect().width / W || 1;
    Array.prototype.forEach.call(inner.querySelectorAll('[id^="s-"]'), function (n) { Y[n.id] = (n.getBoundingClientRect().top - y0) / k0; });
    sc = artboardScroll(frame, artboardPlayer(inner, { auto: [], clicks: [] }), T, scrollMath);
  }
  function go(n, smooth) {
    var b = smooth ? 'smooth' : 'auto';
    if (sc && Y[n.id] != null) scrollTo({ top: top + sc.at(Y[n.id]) * k, behavior: b });
    else n.scrollIntoView({ behavior: b });
  }
  // scroll parallax and hover (motion hooks), measured whenever the page is fitted
  hooks = artboardHooks(frame, artboardPlayer(inner, { auto: [], clicks: [] }), R ? Object.assign({}, T, { scroll: [] }) : T);
  // a page laid out by CSS: its scroll motion from live positions, transforms and opacity only
  if (R && typeof artboardFlowScroll === 'function') {
    var flow = T;
    if (MOTION === 'reduced') flow = Object.assign({}, T, {
      scrub: (TIMELINE.scrub || []).filter(function (s) { return s.over === 'page' || s.count && s.count.over === 'page'; })
    });
    artboardFlowScroll(inner, artboardPlayer(inner, { auto: [], clicks: [] }), flow);
  }
  // a compare the viewer drags, when the page has one (docs/spec/motion.md, 9.13)
  if (typeof artboardDrag === 'function') artboardDrag(frame, T);
  fit();
  addEventListener('resize', fit);
  function arrive(query) {
    // the transition this screen arrives with, from the link's query (Present: data-arrive)
    // (docs/spec/motion.md, 9.12)
    var q = {}, pg = inner.querySelector('[data-artboard-page]');
    query.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      // a malformed value (a stray %) is left out, not thrown: the screen still plays
      if (i > 0) try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (x) {}
    });
    if (pg) {
      [].slice.call(pg.classList).forEach(function (c) { if (c.indexOf('artboard-arrive-') === 0) pg.classList.remove(c); });
      pg.style.animation = 'none';
      void pg.offsetWidth;
      pg.style.animation = '';
    }
    if (pg && /^[a-z0-9-]+$/.test(q.tr || '')) {
      // off: the screen is there at once (docs/spec/motion.md, 9.27)
      if (MOTION === 'reduced') pg.style.animation = 'artboard-tr-fade 200ms linear both';
      else if (MOTION === 'full') {
        var box = (q.box || '').split(',');
        if (box.length === 4) ['t', 'r', 'b', 'l'].forEach(function (k, i) { pg.style.setProperty('--ct-' + k, (+box[i] || 0) + '%'); });
        pg.style.setProperty('--arrive-ms', Math.min(3000, +q.ms || 300) + 'ms');
        pg.classList.add('artboard-arrive-' + q.tr);
      }
    }
  }
  if (mode === 'app') arrive(document.documentElement.getAttribute('data-arrive') || location.search.slice(1));
  if (mode !== 'site') {
    var all = artboardPlayer(inner, { auto: T.auto.concat.apply(T.auto, T.clicks), clicks: [], camera: T.camera, loops: T.loops });
    all.reset();
    all.playAuto();
  } else {
    if (T.loops && T.loops.length) artboardLoops(inner, T.loops);
    // reduced motion shows everything
    if (MOTION === 'full') {
      var started = {}, line = 1;
      var items = REVEAL.map(function (it) {
        var p = artboardPlayer(inner, { auto: it.steps, clicks: [] });
        p.reset();
        return { it: it, p: p, done: false };
      });
      // a responsive page's items are where CSS put them (docs/spec/responsive-web.md, Motion)
      var measure = function () {
        measured = true;
        items.forEach(function (x) {
          var n = inner.querySelector('[data-el-id="' + x.it.steps[0].id + '"]');
          var b = n && n.getBoundingClientRect();
          x.top = b ? b.top + scrollY : 0;
          x.bottom = b ? b.bottom + scrollY : 0;
        });
      };
      if (R) addEventListener('load', function () { measured = false; if (check) check(); });
      var waiting = document.documentElement.hasAttribute('data-present');
      check = function () {
        queued = 0;
        if (waiting) return;
        if (R && !measured) measure();
        var y = scrollY, vh = innerHeight, now = performance.now(), v = (y - top) / k;
        // at the end of the page everything left is in view: what is low in it can never
        // pass 85 % of the viewport
        var end = y + vh >= document.documentElement.scrollHeight - 2;
        items.forEach(function (x) {
          if (x.done) return;
          // scrolled past before its turn: there at once
          if ((R ? x.bottom : top + at(x.it.bottom, v) * k) < y) { x.done = true; x.p.finish(); hooks.top(); return; }
          // on load the whole first viewport plays (6.1); then from 85 % of it
          if (!end && (R ? x.top : top + at(x.it.top, v) * k) > y + vh * line) return;
          x.done = true;
          var s = started[x.it.section];
          if (s === undefined) s = started[x.it.section] = now;
          // the entrance starts over the parallax: put the parallax back on top (6.3)
          setTimeout(function () { x.p.playAuto(); hooks.top(); }, Math.max(0, s + x.it.at - now));
        });
      };
      addEventListener('scroll', function () {
        if (!queued) queued = requestAnimationFrame(check);
      }, { passive: true });
      // on load the first view plays; in Present once the page shows, complete (editors/website-app.md, Reveal)
      var first = function () { waiting = false; check(); line = 0.85; };
      if (waiting) addEventListener('gladoffice-present-shown', first, { once: true });
      else first();
    }
  }
  // in-page links scroll there smoothly, unless the viewer asks for less motion; Present
  // opens a page at an element (docs/spec/motion.md, 9.11, In-page links)
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href^="#"]');
    var to = a && document.getElementById(a.getAttribute('href').slice(1));
    if (!to || (to !== root && !frame.contains(to))) return;
    e.preventDefault();
    var query = a.getAttribute('data-arrive');
    if (a.classList.contains('gl-skip')) {
      // The landmark has no box of its own. Start reading at its first rendered content.
      var first = Array.prototype.find.call(to.children, function (el) {
        return el.matches('[data-el-id],.r-sec') && el.getClientRects().length && !el.hasAttribute('aria-hidden');
      });
      if (first) {
        first.tabIndex = -1;
        first.focus({ preventScroll: true });
        go(first, false);
      }
    } else go(to, MOTION === 'full' && !query);
    if (mode === 'app' && query) arrive(query);
    if (history.replaceState) try { history.replaceState(null, '', a.getAttribute('href')); } catch (x) {}
  });
  var anchor = document.getElementById(document.documentElement.getAttribute('data-anchor') || location.hash.slice(1));
  if (anchor && (anchor === root || frame.contains(anchor))) go(anchor, false);
  if (PAUSE) artboardPause(PAUSE);
})();
`

/**
 * The pause toggle for motion that never ends (docs/spec/motion.md, 1.5), on the websites,
 * app screens and decks that still have such motion: it pauses every endless animation, and
 * one that starts while paused (a later slide's loop) waits too. Remembered per site.
 */
const PAUSE_RUNTIME = `
function artboardPause(label) {
  if (!document.getAnimations) return;
  var KEY = 'gladoffice.export.motionPaused', paused = false, animate = Element.prototype.animate;
  var endless = function (a) { var t = a.effect && a.effect.getTiming(); return t && t.iterations === Infinity; };
  if (animate) Element.prototype.animate = function () {
    var a = animate.apply(this, arguments);
    if (paused && endless(a)) a.pause();
    return a;
  };
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'artboard-pause';
  b.setAttribute('aria-label', label);
  b.setAttribute('aria-pressed', 'false');
  b.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path class="p" d="M4 3h3v10H4zM9 3h3v10H9z"/><path class="r" d="M5 3l8 5-8 5z"/></svg>';
  var set = function (on) {
    paused = on;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    document.getAnimations().forEach(function (a) {
      if (endless(a)) { if (on) a.pause(); else a.play(); }
    });
    try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) {}
  };
  b.addEventListener('click', function () { set(!paused); });
  document.body.appendChild(b);
  try { if (localStorage.getItem(KEY) === '1') set(true); } catch (e) {}
}
`

/**
 * A website's loops, each started when its element first comes into view (docs/spec/motion.md,
 * 1.5), only in a page that has loops.
 */
const LOOPS_RUNTIME = `
function artboardLoops(inner, loops) {
  loops.forEach(function (s) {
    var p = artboardPlayer(inner, { auto: [], clicks: [], loops: [s] });
    var n = [].filter.call(inner.querySelectorAll('[data-el-id]'), function (e) { return e.getAttribute('data-el-id') === s.id; })[0];
    if (!n || typeof IntersectionObserver !== 'function') return p.playAuto();
    var io = new IntersectionObserver(function (e) {
      if (e.some(function (x) { return x.isIntersecting; })) { io.disconnect(); p.playAuto(); }
    });
    io.observe(n);
  });
}
`

/** the pause toggle's look (docs/spec/motion.md, 1.5) */
const PAUSE_CSS = `
.artboard-pause{position:fixed;right:12px;bottom:12px;z-index:5;width:44px;height:44px;padding:0;border:0;border-radius:22px;background:rgba(0,0,0,.55);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}
.artboard-pause:focus-visible{outline:2px solid #fff;outline-offset:2px}
.artboard-pause path{fill:currentColor}
.artboard-pause .r,.artboard-pause[aria-pressed=true] .p{display:none}
.artboard-pause[aria-pressed=true] .r{display:inline}
`

export function pageHtml(
  opts: HeadOptions & {
    mode: PageMode
    width: number
    height: number
    markup: string
    timeline: Timeline
    /** websites: each element's scroll reveal (animation/reveal.ts) */
    reveal?: RevealItem[]
    /** the pause toggle's label in the document's language (shown when the page loops) */
    pause?: string
    /** an app screen: the transition forms its links bring (docs/spec/motion.md, 9.12) */
    arrivals?: string[]
    /** the document's motion policy (docs/spec/motion.md, 9.27); absent: the system's */
    policy?: MotionPolicy
    /** a website laid out by CSS (docs/spec/responsive-web.md): markup from `responsiveMarkup` */
    responsive?: boolean
    /** both colour schemes (docs/spec/editors.md, Light and dark colours) */
    scheme?: { css: string; script: string; toggle: string }
  },
): string {
  // a page that never moves carries only what its final state needs (9.26), and under hover
  // only its hover effects (9.27)
  const never = stillPolicy(opts.policy)
  // a page laid out by CSS keeps its scroll motion, driven from live positions (flow-scroll.ts)
  const timeline = policyTimeline(opts.timeline, opts.policy)
  const frame = opts.responsive
    ? `<div class="artboard-frame" data-mode="${opts.mode}" data-responsive>`
    : `<div class="artboard-frame" data-mode="${opts.mode}" data-width="${opts.width}">`
  // an app laid out by CSS reaches under the device's bars; its own bars keep clear (safe areas)
  const cover = (html: string) =>
    opts.responsive && opts.mode === 'app'
      ? html.replace('initial-scale=1"', 'initial-scale=1,viewport-fit=cover"')
      : html
  // only motion that never ends needs the pause toggle (docs/spec/motion.md, 1.5)
  const pause = opts.pause && endlessMotion(timeline) ? opts.pause : null
  const css = opts.responsive
    ? RESPONSIVE_CSS
    : PAGE_CSS[opts.mode] +
      scaleCss(opts.mode, opts.width, opts.height, timeline.pins ?? [], opts.policy === 'always')
  return cover(`${head({ ...opts, css: css + (pause ? PAUSE_CSS : '') + (opts.background ? `body{background:${opts.background}}` : '') + arrivalCss(opts.arrivals ?? []) + navCss(opts.markup) + opts.css + (opts.scheme?.css ?? ''), ...(opts.scheme ? { script: opts.scheme.script } : {}) })}
<body>
${frame}
<div class="artboard-scale">${opts.markup}</div>
</div>${opts.scheme ? `\n${opts.scheme.toggle}` : ''}
<script>
var TIMELINE = ${json(timeline)};
var REVEAL = ${json(never ? [] : (opts.reveal ?? []))};
var PAUSE = ${json(pause)};
${motionRuntime(opts.policy)}
${piecesRuntime([timeline])}
${opts.responsive ? (flowScrollNeeded(timeline) ? FLOW_SCROLL_SOURCE : '') : scrollNeeded(timeline) ? SCROLL_SOURCE : ''}
${dragNeeded(timeline) ? DRAG_SOURCE : ''}
${linksNeeded(opts.markup) ? LINKS_SOURCE : ''}
${menuNeeded(opts.markup) ? MENU_SOURCE : ''}
${trailNeeded(timeline) ? TRAIL_SOURCE : ''}
${hitNeeded(timeline) ? HIT_SOURCE : ''}
var artboardHooks = ${HOOKS_SOURCE};
${pause ? PAUSE_RUNTIME : ''}
${opts.mode === 'site' && timeline.loops?.length ? LOOPS_RUNTIME : ''}
${PAGE_RUNTIME}
${MEDIA_RUNTIME}
${seamlessScript(opts.markup)}
${codeSiteStart(opts.markup)}
</script>${ownScripts(opts.markup, opts.policy)}
</body>
</html>
`)
}

// ───────────────────────────────────────────── app overview

export function appOverviewHtml(
  opts: HeadOptions & { width: number; screens: { file: string; name: string; height: number }[] },
): string {
  const k = 0.5
  const cards = opts.screens
    .map(
      (s, i) => `<figure>
<a class="artboard-screen" href="${escapeMarkup(s.file)}" style="width:${opts.width * k}px;height:${Math.min(s.height, opts.width * 2.4) * k}px">
<iframe src="${escapeMarkup(s.file)}" title="${escapeMarkup(s.name)}" loading="lazy" tabindex="-1" style="width:${opts.width}px;height:${s.height}px;transform:scale(${k})"></iframe>
</a>
<figcaption><a href="${escapeMarkup(s.file)}">${i + 1}. ${escapeMarkup(s.name)}</a></figcaption>
</figure>`,
    )
    .join('\n')
  return `${head({
    ...opts,
    css: `
body{background:#eceef3;font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f232d}
h1{font-size:20px;margin:32px 32px 8px}
p.lede{margin:0 32px 24px;color:#5b6170}
.grid{display:flex;flex-wrap:wrap;gap:28px;padding:0 32px 48px}
figure{margin:0}
.artboard-screen{display:block;position:relative;overflow:hidden;border-radius:18px;background:#fff;box-shadow:0 18px 40px -20px rgba(20,24,40,.4)}
.artboard-screen iframe{position:absolute;left:0;top:0;border:0;transform-origin:0 0;pointer-events:none}
figcaption{margin-top:10px;font-weight:600}
figcaption a{color:inherit;text-decoration:none}
${opts.css}`,
  })}
<body>
<h1>${escapeMarkup(opts.title)}</h1>
<p class="lede">${opts.screens.length} screens · open one to click through the prototype.</p>
<div class="grid">
${cards}
</div>
</body>
</html>
`
}
