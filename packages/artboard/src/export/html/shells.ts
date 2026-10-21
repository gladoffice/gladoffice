// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import { ANIMATION_CSS } from '../../animation/keyframes'
import { PLAYER_SOURCE } from '../../animation/player'
import { REDUCE_SOURCE } from '../../animation/reduce'
import { HOOKS_SOURCE } from '../../animation/hooks'
import type { Timeline } from '../../animation/timeline'
import { PIECES_SOURCE, piecesNeeded } from '../../animation/pieces'
import { MATERIAL_SOURCE } from '../../animation/material'
import { SEGMENT_SOURCE } from '../../animation/segment'

/** Complete HTML documents around rendered page markup, one shell per document kind. */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c])
}

/** JSON that is safe inside a <script> element */
function json(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

export interface HeadOptions {
  title: string
  /** the language of the document's text (docs/spec/editors.md, HTML export language) */
  lang: string
  dir: 'ltr' | 'rtl'
  /** link fonts/fonts.css (the fonts travel inside the export) */
  fonts: boolean
  css: string
  background?: string
}

function head({ title, lang, dir, fonts: withFonts, css }: HeadOptions): string {
  const fonts = withFonts ? '<link rel="stylesheet" href="fonts/fonts.css">' : ''
  return `<!doctype html>
<html lang="${escapeHtml(lang)}"${dir === 'rtl' ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="generator" content="GladOffice">
<title>${escapeHtml(title)}</title>
${fonts}
<link rel="stylesheet" href="tokens.css">
<style>
*{box-sizing:border-box}
html,body{margin:0;padding:0}
img{display:block}
${ANIMATION_CSS}
${css}
</style>
</head>`
}

// ───────────────────────────────────────────── deck

export interface DeckSlide {
  markup: string
  height: number
  /** CSS animation value of the page transition */
  transition?: string
}

const DECK_CSS = `
html,body{height:100%;background:#000;overflow:hidden}
body.artboard-long{overflow-y:auto;overflow-x:hidden}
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
  var index = -1, player = null, long = false;
  function fit() {
    var s = slides[index], h = +s.getAttribute('data-height');
    // clientWidth leaves out a classic vertical scrollbar (long slides scroll)
    var iw = document.documentElement.clientWidth, ih = innerHeight;
    long = h / W > (ih / iw) * 1.6;
    var k = long ? iw / W : Math.min(iw / W, ih / h);
    document.body.classList.toggle('artboard-long', long);
    stage.style.width = W + 'px';
    stage.style.height = h + 'px';
    stage.style.transform = 'scale(' + k + ')';
    stage.style.left = long ? '0px' : (iw - W * k) / 2 + 'px';
    stage.style.top = long ? '0px' : (ih - h * k) / 2 + 'px';
  }
  function show(i, how) {
    if (i < 0 || i >= slides.length || i === index) return;
    if (index >= 0) {
      // a clip stops when its slide is left
      [].forEach.call(slides[index].querySelectorAll('video,audio'), function (m) { m.pause(); });
      slides[index].classList.remove('is-current');
    }
    index = i;
    var s = slides[i];
    s.classList.add('is-current');
    fit();
    window.scrollTo(0, 0);
    player = artboardPlayer(s, reduceTimeline(TIMELINES[i], MOTION));
    if (how === 'back') player.finish();
    else {
      player.reset();
      player.playAuto();
      var tr = s.getAttribute('data-transition');
      if (tr && MOTION !== 'full') tr = 'artboard-tr-fade 200ms linear both';
      s.style.animation = 'none';
      void s.offsetWidth;
      s.style.animation = tr && how === 'forward' ? tr : '';
    }
    bar.style.width = ((i + 1) / slides.length) * 100 + '%';
    if (history.replaceState) history.replaceState(null, '', '#' + (i + 1));
  }
  function next() { if (player && player.next()) return; show(index + 1, 'forward'); }
  function prev() { show(index - 1, 'back'); }
  addEventListener('keydown', function (e) {
    // keys on a focused player (space, arrows) work the player, not the slides
    if (e.target && e.target.closest && e.target.closest('video,audio')) return;
    var k = e.key;
    if (k === 'ArrowRight' || k === ' ' || k === 'PageDown' || k === 'Enter' || (k === 'ArrowDown' && !long)) next();
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace' || (k === 'ArrowUp' && !long)) prev();
    else if (k === 'Home') show(0, 'forward');
    else if (k === 'End') show(slides.length - 1, 'back');
    else if (k === 'f' || k === 'F') {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    } else return;
    e.preventDefault();
  });
  addEventListener('click', function (e) {
    // a click on a player's controls never turns the slide
    if (e.target.closest && e.target.closest('video,audio')) return;
    var a = e.target.closest && e.target.closest('a');
    if (a) {
      var href = a.getAttribute('href') || '';
      if (href.charAt(0) === '#') { e.preventDefault(); show(+href.slice(1) - 1, 'forward'); }
      return;
    }
    if (e.clientX < innerWidth * 0.3) prev(); else next();
  });
  var x0 = null;
  addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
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
 * The motion runtime every export carries (docs/spec/motion.md, 1.8): the player, the
 * reduced-motion rule and the viewer's motion level (the system's reduced-motion setting).
 */
const MOTION_RUNTIME = `
var artboardPlayer = ${PLAYER_SOURCE};
var reduceTimeline = ${REDUCE_SOURCE};
var MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full';
`

/**
 * The runtime pieces (docs/spec/motion.md, 9.7), only when a page needs them: segments,
 * overlays and style moves, with the material mask engine when a page reveals by material.
 * The player finds them as `motionPieces`.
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
  return `var motionPieces = function (host) { return (${PIECES_SOURCE})(host, ${need.mask ? MATERIAL_SOURCE : 'null'}, ${SEGMENT_SOURCE}); };`
}

/** each exported clip plays at the volume set in the editor */
const MEDIA_RUNTIME = `
[].forEach.call(document.querySelectorAll('video[data-volume],audio[data-volume]'), function (m) {
  m.volume = +m.getAttribute('data-volume');
});
`

export function deckHtml(
  opts: HeadOptions & { width: number; slides: DeckSlide[]; timelines: Timeline[] },
): string {
  const sections = opts.slides
    .map(
      (s, i) =>
        `<section class="artboard-slide" data-index="${i}" data-height="${s.height}"${
          s.transition ? ` data-transition="${escapeHtml(s.transition)}"` : ''
        }>${s.markup}</section>`,
    )
    .join('\n')
  return `${head({ ...opts, css: DECK_CSS + opts.css })}
<body>
<div class="artboard-stage" data-width="${opts.width}">
${sections}
</div>
<div class="artboard-progress"><i></i></div>
<script>
var TIMELINES = ${json(opts.timelines)};
${MOTION_RUNTIME}
${piecesRuntime(opts.timelines)}
${DECK_RUNTIME}
${MEDIA_RUNTIME}
</script>
</body>
</html>
`
}

// ───────────────────────────────────────────── single page (site / app screen / design)

export type PageMode = 'site' | 'app' | 'design'

const PAGE_CSS: Record<PageMode, string> = {
  site: `
html{overflow-x:hidden}
.artboard-frame{position:relative;overflow:hidden;width:100%}
.artboard-scale{position:absolute;left:0;top:0;transform-origin:0 0}
`,
  app: `
body{background:#eceef3;min-height:100vh;display:flex;justify-content:center;align-items:flex-start}
.artboard-frame{position:relative;overflow:hidden;margin:24px auto;border-radius:28px;box-shadow:0 30px 80px -30px rgba(20,24,40,.45)}
.artboard-scale{position:absolute;left:0;top:0;transform-origin:0 0}
@media (max-width:500px){.artboard-frame{margin:0;border-radius:0;box-shadow:none}}
`,
  design: `
body{background:#eceef3;min-height:100vh}
.artboard-frame{position:relative;overflow:hidden;margin:32px auto;box-shadow:0 20px 60px -24px rgba(20,24,40,.35)}
.artboard-scale{position:absolute;left:0;top:0;transform-origin:0 0}
`,
}

/** fits the page to the window width (sites fill it; apps and designs never upscale) */
const PAGE_RUNTIME = `
(function () {
  var frame = document.querySelector('.artboard-frame');
  var inner = frame.querySelector('.artboard-scale');
  var W = +frame.getAttribute('data-width'), H = +frame.getAttribute('data-height');
  var mode = frame.getAttribute('data-mode');
  var hooks = null;
  function fit() {
    // the width without a classic vertical scrollbar, so long pages never scroll sideways
    var vw = document.documentElement.clientWidth;
    var avail = mode === 'site' ? vw : Math.min(vw - (mode === 'design' ? 64 : 0), W);
    var k = mode === 'site' ? vw / W : Math.min(1, avail / W);
    if (mode === 'app' && vw <= 500) k = vw / W;
    inner.style.transform = 'scale(' + k + ')';
    frame.style.width = W * k + 'px';
    frame.style.height = H * k + 'px';
    if (hooks) hooks.fit(k);
  }
  var T = reduceTimeline(TIMELINE, MOTION);
  // scroll parallax and hover (motion hooks), measured whenever the page is fitted
  hooks = artboardHooks(frame, artboardPlayer(inner, { auto: [], clicks: [] }), T);
  fit();
  addEventListener('resize', fit);
  var steps = T.auto.concat.apply(T.auto, T.clicks);
  if (mode !== 'site' || !('IntersectionObserver' in window)) {
    var all = artboardPlayer(inner, { auto: steps, clicks: [], camera: T.camera, loops: T.loops });
    all.reset();
    all.playAuto();
    return;
  }
  // websites: each element plays its entrance when it scrolls into view
  steps.forEach(function (step) {
    var el = inner.querySelector('[data-el-id="' + step.id + '"]');
    if (!el) return;
    var one = Object.assign({}, step, { delay: Math.min(step.delay, 400) });
    var p = artboardPlayer(inner, { auto: [one], clicks: [] });
    p.reset();
    var io = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      p.playAuto();
    }, { threshold: 0.15 });
    io.observe(el);
  });
})();
`

export function pageHtml(
  opts: HeadOptions & {
    mode: PageMode
    width: number
    height: number
    markup: string
    timeline: Timeline
  },
): string {
  return `${head({ ...opts, css: PAGE_CSS[opts.mode] + (opts.background ? `body{background:${opts.background}}` : '') + opts.css })}
<body>
<div class="artboard-frame" data-mode="${opts.mode}" data-width="${opts.width}" data-height="${opts.height}" style="width:${opts.width}px;height:${opts.height}px">
<div class="artboard-scale">${opts.markup}</div>
</div>
<script>
var TIMELINE = ${json(opts.timeline)};
${MOTION_RUNTIME}
${piecesRuntime([opts.timeline])}
var artboardHooks = ${HOOKS_SOURCE};
${PAGE_RUNTIME}
${MEDIA_RUNTIME}
</script>
</body>
</html>
`
}

// ───────────────────────────────────────────── app overview

export function appOverviewHtml(
  opts: HeadOptions & { width: number; screens: { file: string; name: string; height: number }[] },
): string {
  const k = 0.5
  const cards = opts.screens
    .map(
      (s, i) => `<figure>
<a class="artboard-screen" href="${escapeHtml(s.file)}" style="width:${opts.width * k}px;height:${Math.min(s.height, opts.width * 2.4) * k}px">
<iframe src="${escapeHtml(s.file)}" title="${escapeHtml(s.name)}" loading="lazy" tabindex="-1" style="width:${opts.width}px;height:${s.height}px;transform:scale(${k})"></iframe>
</a>
<figcaption><a href="${escapeHtml(s.file)}">${i + 1}. ${escapeHtml(s.name)}</a></figcaption>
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
<h1>${escapeHtml(opts.title)}</h1>
<p class="lede">${opts.screens.length} screens · open one to click through the prototype.</p>
<div class="grid">
${cards}
</div>
</body>
</html>
`
}
