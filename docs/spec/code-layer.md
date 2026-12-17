<!-- SPDX-License-Identifier: Apache-2.0 -->

# The code layer

A **code element** (`type: 'code'`): a box on a page whose own JavaScript draws on a canvas
(Canvas 2D or WebGL 2: generative art, particles, shaders, a Three.js-style scene the author
brings), in every design-based editor: Design, Slides, Website & App and Video
(`packages/artboard`). Owner decisions: Beta idea 2026-11-23, all design-based editors
2026-11-27, **moved to Alpha 2026-12-12** (write the spec, then implement; no spec review).

A `.glad` is a shared document, unlike a Remotion or HyperFrames project (the author's own
code on the author's machine), so the code runs only:

- in a **sandboxed frame** on the content origin with an opaque origin and **no network**
  (Sandbox, below), never on the app's origin;
- on a **host-driven clock** (the seek contract, below), so a scrub, the show, a website and
  an MP4 export draw the same frame for the same moment;
- when the code is **trusted** on this device: code the user wrote runs; code from someone
  else's file, and code an AI wrote, waits for the user's consent, as Office macros do
  (Trust, below);
- and where it cannot run (thumbnails, PNG, PDF, PPTX, before consent, a reader that does not
  know the type) its **poster** stands in (Poster, below).

GladOffice never ships, bundles or suggests GSAP (its 2025 Standard "No Charge" licence
forbids visual no-code animation tools that compete with Webflow, and Webflow may revoke or
change it). The seek contract lets the author's own code drive any seekable library it
carries (anime.js, Motion One, its own). SVG stays script-free: an SVG's own scripts are the
SVG editor's Run script preview ([svg-editor.md](svg-editor.md)), not this.

## 1. The element

The shape reserved before the format freeze ([docs/format/glad.md](../format/glad.md),
Element types added later), implemented as reserved plus two optional fields:

```json
{
  "type": "code",
  "x": 0,
  "y": 0,
  "width": 1080,
  "height": 1080,
  "poster": "media/<16 hex>.webp",
  "src": "media/<16 hex>.js",
  "runtime": "canvas2d",
  "params": { "speed": 1 },
  "seek": true,
  "posterTime": 2
}
```

```ts
interface CodeElement extends ElementBase {
  type: 'code'
  src: string // the script: `data:text/javascript;base64,…` in memory, `media/<16 hex>.js` in the package
  runtime: string // 'canvas2d' | 'webgl2' (CODE_RUNTIMES); another name is kept and never run
  params?: Record<string, unknown> // the author's own JSON values, which the script reads
  seek?: true // the script follows the seek contract; GladOffice writes it, runs only with it
  posterTime?: number // seconds on the page clock the poster shows; absent 0
  posterOf?: string // what the poster was drawn from (B, posterKey); another: stale
}
```

- **`src`** is never a URL to another place: the package's `media/<16 hex>.js` (named by the
  first 16 hex of its SHA-256, as every medium; glad-codec's media table maps
  `text/javascript` ↔ `js`), a `data:text/javascript;base64,` URL in memory and in a JSON
  that leaves media inline. Its text is UTF-8. A `src` that is neither is refused with the
  element named, as a missing required field is.
- **`runtime`**: `canvas2d` (a 2D context) or `webgl2` (a WebGL 2 context, drawing buffer
  kept, so a capture reads the frame drawn). The list is open: a later version may add one
  (`three`, a pinned Three.js the page carries, is the first candidate). A runtime this
  version does not know keeps its name, is saved back as read, and the element shows its
  poster; `design check` warns (`code_runtime`).
- **`params`**: an object of JSON values the script reads (`glad.params`), kept as written;
  another value is dropped (`value_reset`). Keys are the author's own (it is a map, so
  `unknown_field` never applies inside it).
- **`seek`**: `true`. GladOffice writes it on every code element. A code element without
  `seek: true` is never run in this version (its poster shows): a script that cannot draw any
  moment on request cannot give an exact export.
- **`posterTime`** (new, optional): the moment the poster shows and the editing canvas rests
  on, seconds ≥ 0; absent 0. A malformed value is dropped.
- **`posterOf`** (new, optional): the poster's freshness key, as a light field's and a 3D
  model's (`posterKey`: the script's digest, runtime, params, posterTime and the rounded
  size); the poster unit (B) reads and writes it.
- **`poster`** (the common field): a writer MUST write it (the rule for every element type
  added later, so an older reader draws it). This version's reader still opens a code
  element without one: it draws the neutral stand-in (a box labelled "Code") wherever the
  code does not run. The editor draws it wherever a trusted element runs (5).
- The common fields all apply (position, size, rotation, opacity, name, link, animations,
  `time` in a video scene, locked, hidden, `depth`, `reveal`, clip and blend).

Why the two additions: the reserved shape had no way to say which moment the poster and the
resting canvas show, and the poster needs a freshness key like the other posters'. Both are
optional, so the reserved shape stays a valid code element.

Acceptance (`packages/artboard/src/code/model.test.ts`): `a code element reads and writes
back with its script as a media file`, `a code element without a poster opens and shows the
stand-in`, `a code element with a script URL elsewhere is refused`, `an unknown runtime is
kept and not run`, `malformed params and posterTime are dropped`, `the reserved shape is a
valid code element` (the last checks it against the generated JSON Schema too).

## 2. Sandbox

The code runs in a **dedicated worker** that the content origin's **`code` page** starts
([architecture.md](architecture.md), Outside content): one more page beside `show`, `embed`,
`present`, `svg-run`, `lottie` and `measure-hyperframes`, written by
`apps/web/config/usercontent.ts`, content-named and cached. The page's window runs only our
scripts (by hash); the author's script never runs there. A window can navigate its own frame,
open WebRTC connections and add elements that load or prefetch, and no policy shuts all of
those (no CSP directive stops a frame navigating itself, and the app's `frame-src https:`
allows the address for embeds); a worker has none of them (security review 2026-12-12).

- **Policy**: `default-src 'none'; script-src 'sha256-<page>' 'sha256-<receiver>' data:;
style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:;
connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors <app>; sandbox
allow-scripts`, isolated (COEP `require-corp`, CORP `cross-origin`). No `allow-same-origin`:
  the page has an opaque origin however it is opened, so it reads no storage, cookie or
  page of the app, no other document and no AI key (they live on the app's origin). No
  `'unsafe-eval'` and no `'wasm-unsafe-eval'` (a later runtime may add the latter if it
  needs it). The worker is made from a `data:` URL, so it inherits this policy (HTML: a
  worker from a local-scheme URL takes its creator's policy container) and has an opaque
  origin of its own. Not `blob:`: WebKit refuses a `blob:` worker of an opaque origin under
  COEP `require-corp`, and a `blob:` script that origin's worker makes (2026-12-14); a
  `data:` URL names no server either, so the script sources stay local.
- **Two parts.** The page (`packages/artboard/src/code/frame.ts`) makes the canvas, hands its
  drawing to an `OffscreenCanvas` (`transferControlToOffscreen`), starts the worker from the
  worker bundle it carries as text, and transfers to it the init, the app's port and the
  offscreen canvas; it listens to nothing from the worker and does nothing after. The worker
  (`packages/artboard/src/code/bootstrap.ts`) makes the context, the `glad` object and the
  clock, runs the author's script (`importScripts` of its `data:` URL, `codeSrc`), and answers the
  port. A script over 8 MB is not run: the element's error names the limit (WebKit runs a
  12 MB `data:` script and fails a 40 MB one with no reason, 2026-12-14; test
  `bootstrap.test.ts`, a script over 8 MB is refused with a message that says so). The build
  bundles both into the page; the app never loads them.
- **Every way out, shut** (the author's script runs in the worker only):

  | Channel                                                          | Shut by                                                                                       |
  | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
  | `fetch`, XHR, WebSocket, EventSource, WebTransport               | `connect-src 'none'` (inherited)                                                              |
  | `importScripts`, `import()`, a nested `Worker`                   | `script-src` (`worker-src` falls back to it): our hashes, which name no URL, and `data:` only |
  | `FontFace` from a URL, a picture or file fetched for a bitmap    | `font-src` `data:` `blob:` only; `connect-src 'none'`                                         |
  | navigating itself, its parent or the top (`location = …`)        | a worker's `location` is read-only, and it has no `window`, `parent` or `top`                 |
  | WebRTC (STUN, TURN)                                              | `RTCPeerConnection` is not exposed in workers                                                 |
  | frames, forms, links, prefetch, DNS prefetch, pictures, CSS URLs | a worker has no document; the page's document runs only our code                              |
  | `window.open`, downloads, top navigation                         | no `window`; the sandbox has no `allow-popups`, `allow-downloads` or `allow-top-navigation`   |
  | `sendBeacon`                                                     | not in workers (and `connect-src 'none'`)                                                     |
  | storage, cookies, caches, IndexedDB                              | the opaque origin (they throw)                                                                |
  | the app                                                          | the worker has only the port; the app takes only the replies it asked for (section 3)         |

- **One port**: the page says `gladoffice-content-ready` to its parent; the app answers that
  frame only (origin `null`, its `source`) with `{type: 'gladoffice-content', …init}` and a
  `MessagePort`; the page takes it only from its parent, only from the app's origins, and
  only once (`contentReceiver` in `code/page-policy.mjs`, every content page's receiver; its
  policy is `CODE_PAGE_POLICY` there, shared with the CLI's code page), and transfers it to the worker. Everything after
  goes over that port; the app ignores every other window message from the frame.
- **Off the app's thread**: the script runs on the worker's thread, so a script stuck in a
  loop stops neither the editor nor the page's window. The host's **watchdog** starts when it
  sets the frame's address: the page must load and the script finish its setup within 15 s
  (`startTimeout`), and every render or capture must answer within 5 s (`timeout`). When
  either runs out, or the setup fails, the host stops the code for good in one place: it
  rejects every request still waiting, closes the port and points the frame at `about:blank`,
  which ends the page and its worker, so a runaway script stops using CPU; the element shows
  its poster and the Code popover "The code stopped responding" (or the script's error).
- **Size**: the canvas is the element's box times the device pixel ratio (the export's scale
  in an export), at most 4096 px a side (`canvasSize` in `protocol.ts`, used by both ends).

Acceptance (`apps/web/tests/usercontent.test.ts`): `the code page runs only its own and data
scripts, loads nothing and connects nowhere`; (`code/frame.test.ts`) `the page gives the
worker only the init, the port and the offscreen canvas`; (`code/bootstrap.test.ts`) `the
worker imports the author's script as a data: script`; (`code/runner.test.ts`) `the host
talks to the code frame over its own port only`, `a page that never loads or a setup that
never ends times out and stops the frame`, `a frame that never answers times out`, `the
watchdog gives the page and setup 15 s and every frame 5 s`; (`code/CodeBody.test.ts`) `code
the watchdog stopped shows its poster and its error`; (`code/CodeControls.test.ts`) `the
popover tells the user the code stopped`; E2E
(`e2e/web/code-layer.spec.ts`, Chromium, Firefox and WebKit): `a code element plays and seeks
on the canvas, with no network and no access to the app`. The same ways out are tried in the
frame's window, in the worker and in two levels of nested `data:` workers that run: fetch,
XHR, a classic script from a URL (`importScripts` in a worker, a script element in the
window), `import()`, WebSocket, EventSource, a worker from a URL and a `FontFace`, each over
HTTP and WS and over HTTPS and WSS, at a local recorder that records every TCP connection,
request and WebSocket handshake; nothing reaches it. Each way answers reached, the error that
refused it, or silent after 5 s; only a refusal the browser reports passes, and silence fails.
The recorder answers what it is asked (CORS allowed, a WebSocket handshake, an event stream,
a worker script that says it ran), and before the code runs a page of its own and its worker
reach it every way over both schemes (the test trusts its self-signed certificate,
`e2e/web/fixtures/tls/`), so the probe shows a way that gets through. The window also cannot
read its parent, top, storage or cookies or load a picture from the app; the worker has no
document, no `window` and no `RTCPeerConnection` and cannot navigate. The ways out run from a
script the worker loads, as the author's script would: Firefox's content process crashes on
an `import()` that the test harness evaluates in a worker.

## 3. The seek contract

The host drives time. The script runs once (setup), then draws a moment when asked.

```js
// the script (runtime canvas2d): what the code page gives it is the global `glad`
const { ctx, width, height, params } = glad
const dots = Array.from({ length: 80 }, () => [glad.random() * width, glad.random() * height])
glad.render = (t, info) => {
  ctx.clearRect(0, 0, width, height)
  for (const [x, y] of dots) ctx.fillRect(x + Math.sin(t * params.speed) * 20, y, 4, 4)
}
```

| `glad.`                                 | What                                                                                                                                                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `canvas`                                | the `OffscreenCanvas` the page shows, filling the element's box (the script runs in a worker: no `document`, `window` or DOM; libraries that draw on an `OffscreenCanvas` work)                                                                              |
| `ctx` / `gl`                            | the `canvas2d` runtime's 2D context (its transform scaled by `pixelRatio` before every render, so the script draws in the element's px) / the `webgl2` runtime's context (`preserveDrawingBuffer: true`; the viewport set to the canvas before every render) |
| `width`, `height`, `pixelRatio`         | the box in the element's px, and device pixels per px                                                                                                                                                                                                        |
| `params`                                | a frozen copy of the element's `params` (`{}` without)                                                                                                                                                                                                       |
| `seed`, `random()`                      | the host's seed (from the element's id: FNV-1a) and a seeded generator (mulberry32)                                                                                                                                                                          |
| `render = (t, info) => void \| Promise` | **required**: draw the moment `t`, seconds on the page clock. `info.scroll` (0–1, a website's scroll progress) and `info.flight` (a fly-through's position on its path, 0–1) are there when the host has them (D). A returned promise is waited for          |
| `resize = () => void`                   | optional: the box or the pixel ratio changed (`width`, `height`, `pixelRatio` hold the new values; the canvas is resized and cleared)                                                                                                                        |
| `pointer = (p) => void`                 | optional: `{type: 'down' \| 'move' \| 'up' \| 'leave', x, y}` in the element's px, only where the viewer can point at it (Present, a website). Never in an export: a drawing that depends on it is not the same for everyone, so keep it a garnish           |

- **No wall clock.** In the page, `performance.now()` and `Date.now()` return the moment
  being drawn (ms; `Date.now()` from 2000-01-01T00:00:00Z), and `requestAnimationFrame`
  callbacks wait for the next render and get its moment, so code written for a frame loop
  is still driven by the host. `Math.random` is `glad.random`. A timer (`setTimeout`) still
  runs but drawing from it is not seeking; the guide says so.
- **Seeded randomness that seeks.** During setup `random()` follows the seed; at the start of
  every render it restarts from the seed mixed with the moment's whole ms, so the numbers a
  render draws depend only on the seed and `t`.
- **State.** `render(t)` must draw `t` whatever was drawn before (a scrub goes backwards, an
  export may start in the middle). A simulation that builds up frame by frame recomputes from
  `t` (or steps from a cached earlier state of its own).
- **Frame done.** Each render request carries an id; the page answers `rendered` (or `error`
  with the message) when `render` has returned and its promise settled. The host sends the
  next only after that, and a host that asked again meanwhile sends only the latest moment.
  A **capture** is a render followed by the canvas as an `ImageBitmap`, transferred back
  (`captured`): what posters (B), thumbnails and the MP4 export (A) take. The canvas must
  still have the size the page gave it (`canvasSize`; a script that resized it gets an
  error), and the host takes a bitmap only of that size.
- **Replies.** The host keeps, per request id, the reply it expects (`rendered` for a render,
  `captured` with a bitmap of the canvas's size for a capture); any other reply is not an
  answer, a wrong-size capture fails its request, and a bitmap the host does not keep is
  closed at once.
- **Errors**: an exception in setup or a render, or a script that sets no `glad.render`
  (`render is not a function`), is reported over the port; the element shows its poster and
  the Code popover shows the message.

Port messages (`packages/artboard/src/code/protocol.ts`, the one list both ends import):

| From the host                                                                                                             | From the page                                                 |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| first window message: `{type: 'gladoffice-content', script, runtime, params, seed, width, height, pixelRatio}` + the port | `{op: 'ready'}` after setup, or `{op: 'error', message}`      |
| `{op: 'render', id, t, info?}`                                                                                            | `{op: 'rendered', id}` / `{op: 'error', id, message}`         |
| `{op: 'capture', id, t, info?}`                                                                                           | `{op: 'captured', id, bitmap}` / `{op: 'error', id, message}` |
| `{op: 'resize', width, height, pixelRatio}`                                                                               |                                                               |
| `{op: 'pointer', type, x, y}`                                                                                             |                                                               |

The host side is `startCode(frame, init)` (`packages/artboard/src/code/runner.ts`):

```ts
interface CodeRunner {
  ready: Promise<void> // setup done; rejects with the script's error
  render(t: number, info?: CodeInfo): Promise<void> // frame done; coalesces to the latest moment
  capture(t: number, info?: CodeInfo): Promise<ImageBitmap> // for posters and exports
  resize(width: number, height: number, pixelRatio: number): void
  pointer(p: CodePointer): void
  close(): void // stops the code: the same teardown as a timeout, without an error
}
```

Acceptance (`packages/artboard/src/code/bootstrap.test.ts`): `the page clock is the moment
being drawn, not the wall clock`, `animation frames wait for the next render`, `random numbers
in a render depend only on the seed and the moment`, `the 2D context draws in the element
px`, `a render answers when its promise settles`, `a script without render reports it`, `a
capture returns the frame drawn`, `a capture of a canvas the script resized is refused`;
(`code/runner.test.ts`) `the host talks to the code frame over its own port only`, `renders
asked while one is drawn are coalesced to the latest`, `a frame that never answers times
out`, `a script that fails its setup rejects ready and says why`, `a reply of the wrong kind
or a bitmap of the wrong size answers nothing and is closed`; (`code/bootstrap.test.ts`)
`WebGL 2 preserves the drawing buffer and resets the viewport before every render`.

## 4. Trust

Code runs when every byte of its script is **trusted on this device**; "from others" means
a script this device has not trusted.

- **The trust record** (`packages/artboard/src/code/trust.svelte.ts`): the SHA-256 (hex) of
  each trusted script, in `localStorage['gladoffice.code.trusted']` as
  `{"v": 1, "digests": [...]}`, most recently trusted last, at most 1,000 (the oldest go).
  Per device and per browser profile, never in a file (a file could claim anything). A
  digest, not a file name or a path: the same script is trusted wherever it is, a changed
  script is a new one, and a file from others that carries a script the user wrote is
  trusted for that script only.
- **Trusted when**: Insert › Code (the starter script); Apply in the Code popover (the
  user's edit); the user's Run code in the Code popover; the user's Run in the trust
  prompt (C), which trusts every script of the document; and a GladOffice template from our
  template site. **Never** by opening, importing or pasting a file, by a file written by an
  outside agent through the CLI or MCP (it reaches the app as a file from disk), nor by an op
  of the in-app AI (E): document content the AI read could steer it into writing a script, so
  the user reads the script and presses Run code first (security review 2026-12-12).
- **Untrusted code** never starts: the element shows its poster (or the stand-in), the
  canvas marks it (`data-code-state="untrusted"`), and the Code popover says "This code
  came from another file and has not run" with **Run code**, which trusts this element's
  script.
- **The trust prompt** (C; `code/CodeTrustBar.svelte`, `data-code-trust`): a quiet bar above
  the canvas in every artboard editor, like the Office macro bar, while the document holds
  code this device has not trusted (`untrustedCode(doc)`, pages and masters): "This file has
  code that has not run. Run it only if you trust where the file came from." with **Run
  code** (trusts every script it lists) and **Not now** (hides it for the scripts listed, this
  session; code that arrives later, such as a paste, shows it again). It loads on use
  (`lazyParts.codeTrust`) only when the document holds a code element.
- Undo and redo restore earlier scripts, which were trusted when they were written.
- Clearing the site's data clears the record: the user's own code asks once more.
- The CLI never consults the record: a headless render runs code only when the command says
  `--run-code` (the user's consent for that run), else it draws posters and warns
  `code_not_run` (A).

API: `codeDigest(src): Promise<string>`, `isTrusted(digest): boolean` (reactive: it reads a
`$state` revision), `trust(digests: string[]): void`, `untrustedCode(doc): Promise<{page,
id, digest}[]>`.

Acceptance (`packages/artboard/src/code/trust.test.ts`): `a script is trusted by its digest,
not by its file`, `the record keeps the latest 1,000 digests`, `a damaged record trusts
nothing and is replaced on the next trust`, `untrustedCode lists the scripts this device has
not trusted`, `opening a file trusts none of its code`; (`code/CodeTrustBar.test.ts`) `Run
code trusts every script the document holds`, `Not now hides the bar until other code
arrives`; E2E (`e2e/web/code-layer.spec.ts`) `an opened file with code asks before it runs,
then draws its poster`.

## 5. Poster

The poster is the element's picture wherever the code does not run: thumbnails, the
template gallery, PNG, JPEG, PDF, SVG, print, PPTX, before consent, a reader that does not
know `code`, and while the frame loads.

- **Drawing it** (B; `code/poster.ts`): in a trusted code frame on the editing canvas or
  the video stage (never in the show), `capture(posterTime)` at the size the frame draws
  (the element's size times the display's pixel ratio: a second canvas size would clear
  the one on show), scaled to at most 2048 px a side, as WebP (`image/webp`, quality 0.9;
  PNG where the browser writes no WebP), stored in `poster` with `posterOf` whenever the
  poster is missing or stale, half a second after the last change (a drag or typing settles
  first); the moment on show is drawn again after. It is written without an undo step into
  every undo and redo state where the element is what it was captured from (an undo never
  brings back a missing or stale poster), as an unsaved change with a new revision stamp.
  `posterKey` is the script's digest (16 hex), runtime, params, the element's seed (a pasted
  copy draws its own), `posterTime` and the rounded size; a capture for an element changed
  meanwhile, or one that ends after another document came in, is dropped. A capture under way
  is not started again for the same element and key in the same document; one under way in a
  document since replaced does not hold back the new document's. An untrusted element keeps
  its poster as read (never redrawn: that would run the code).
- **Model-based exports** draw `drawableDocument` (`media/unknown-appearance.ts`), which
  maps a code element to its poster as a picture, or the stand-in box labelled "Code";
  the DOM renderer draws the same when the page is still (`mediaIsStill`).
- **PPTX**: the poster as a picture (through `drawableDocument`); a video clip of the
  element rendered through A's frame renderer is a later option.

Acceptance (`packages/artboard/src/code/poster.test.ts`): `the poster key follows the script,
runtime, params, poster time and size`, `a missing or stale poster is drawn without an undo
step`, `a capture for an element changed meanwhile is dropped`, `a new document draws its
poster while the last one is still capturing`, `a capture under way is not repeated after an
undo`, `two elements of one document both get their posters`; (`code/CodeBody.test.ts`) `a
trusted element on the editing canvas draws its stale poster`, `the show never draws a
poster`; (`code/static-exports.test.ts`) `the SVG export shows a code element as its poster`,
`the PowerPoint export shows a code element as its poster picture`, `a code element on a
master page becomes its poster in the drawn document`.

## 6. In the editors

- **Insert › Code** (Elements panel, its own **Code** section in every artboard editor:
  `data-insert-code`, command `panel.elements.Insert code`): a code element half the page's width
  and height, centred, with a starter script (Canvas 2D: soft circles drifting with `t`),
  `params: {speed: 1}`; it is trusted and selected.
- **The Code button** (lucide `Braces`) in the context toolbar when one code element is
  selected (`code/CodeControls.svelte`, loaded on first use) opens a popover:
  - the script in a monospaced text area (Tab indents two spaces; the Code & Text editor's
    CodeMirror is one editor-sized component, not a reusable field, so a plain text area
    keeps the artboard light; a shared CodeMirror field can replace it later) and **Apply**
    (one undo step; trusts the new script). Escape closes the popover without applying.
  - **Runtime**: Canvas 2D / WebGL 2 (a segmented pair of buttons).
  - **Play** / **Pause** and a **time** slider (0–60 s, step 0.1): the canvas's code clock,
    shared by every code element on the editing canvas;
  - **Poster time** (seconds, ≥ 0; one undo step);
  - the last error, if any; for untrusted code, the notice and **Run code**.
- **On the editing canvas** a trusted code element runs in its frame: resting on its
  `posterTime` (one render), playing while the popover's Play is on (from the slider's time)
  or while the Animate panel's page preview runs (from 0). The frame takes no pointer events
  (`pointer-events: none`): selecting, moving, resizing, rotating, the marquee, copy, paste,
  duplicate, group, layers and undo treat it as any element. The page preview plays it only
  under the full motion level (else it rests on `posterTime`); the popover's Play is the
  user's own request and plays under any level.
- **Present and the presenter view** (Slides, and Design's show): the code plays from 0 when
  the page shows, under the show's motion level (reduced: `posterTime` once); a pointer over
  it is passed to `glad.pointer`.
- **Video**: on the preview stage the code draws the stage's moment: each seek and each
  playing step is a render at the scene's local time (`provideCodeClock` in
  `StageScene.svelte`); the element's `time` hides it outside its span as any element.
- **Website & App Present** and the exported site: section 7, Websites.
- **Names**: the Layers list shows "Code" in the UI language for an unnamed code element.

Acceptance (`code/CodeBody.test.ts`): `a trusted code element runs in a frame that takes no
pointer events`, `an untrusted code element shows its poster and does not start`, `a still
page shows the poster`, `the stage clock seeks the code`; (`code/CodeControls.test.ts`)
`Apply changes the script in one undo step and trusts it`, `Run code trusts the element
script`, `the poster time is one undo step`, `WebGL 2 swaps an untouched starter for its own`,
`Insert › Code adds a trusted starter that draws`; E2E (`e2e/web/code-layer.spec.ts`): `a code
element plays and seeks on the canvas, with no network and no access to the app`, `a code
element runs in Slides, Website & App and Video`.

## 7. Exports

| Export                                                | Code element                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.glad`                                               | the script as `media/<hex>.js`, the poster as `media/<hex>.webp`                                                                                                                                                                                                                                                               |
| PNG, JPEG, PDF, SVG, print, thumbnails                | the poster (stand-in box without one)                                                                                                                                                                                                                                                                                          |
| PPTX                                                  | the poster as a picture (B)                                                                                                                                                                                                                                                                                                    |
| MP4, WebM, GIF (A)                                    | every frame rendered through the seek contract at the frame's time on the scene clock, captured and drawn in the element's place in the stack, under its opacity, transform, clip and effects as the export draws a picture there; untrusted code draws its poster (the export's notice says some code did not run; section 8) |
| HTML page, website and app; Website & App Present (D) | the same sandbox in the exported page, running on open (below)                                                                                                                                                                                                                                                                 |
| Remotion and HyperFrames project export               | the poster (their own code models are out of scope)                                                                                                                                                                                                                                                                            |

**Websites (D).** A code element runs in an exported page (HTML page, website, app, the
single file) and in Website & App Present (the content origin's `present` page shows the
exported pages, so it gets the same) when its script is trusted on the exporting device and
this version runs it (`runnable`); else the export carries its poster. The CLI's export
consults no trust record, so it writes posters. The site's author published the code, so a
visitor is not asked (no Play prompt: it would need text in every export language, and the
code is sandboxed with no network): it runs as any site script does.

- **Carried only where used** (as the light field runtime): `code/site-text.ts`
  (`codeToRun`) works out, before the pages are rendered, which elements run, as a map the
  export hands its renderer (one per export: two exports at once never mix), and loads the runtime's text
  (`code/site.gen.js`, bundled by `tools/build-code-site-runtime.mjs` from `code/site.ts`,
  the runner and the code page's two parts; checked in, read with `?raw`). Each running
  element's node gets `data-code-run` (its `CodeInit` and `posterTime` as JSON, an attribute
  value, never markup); a page whose markup has one carries the runtime at the end of its page
  script, which defines `MOTION` (a folder export wraps each script in a function of its own,
  so a separate script could not read it). The runtime starts only the code of its own page
  section (`[data-html-page]` of a multipage single file), so no element starts twice.
- **The same sandbox, in the page.** The runtime frames each element in
  `<iframe sandbox="allow-scripts" srcdoc=…>` (`aria-hidden`, no pointer events, filling the
  element's box): an opaque origin whose document is the code page's window script under a
  `<meta http-equiv="Content-Security-Policy">` with section 2's policy (that script by
  hash, `data:`, `connect-src 'none'`). The worker starts from a `data:` URL there and
  inherits that policy. The frame takes its init and port only from its parent, once, and
  the page drives it with `startCode` (section 3: the same watchdog, coalescing and replies).
  The `present` page's policy allows that script's hash too (a `srcdoc` frame also inherits
  its parent's policy).
- **The clock and the channel.** `t` is seconds since the runtime started; each render
  carries `{scroll, flight}`: `scroll` the page's scroll progress 0–1 (0 on a page that does
  not scroll), `flight` a website fly-through's position on its path 0–1 while one plays
  (its runtime keeps it in `window.gladofficeFlight`). Plain numbers, nothing of the page.
  An element renders only while it is on screen (`IntersectionObserver`), the next frame
  once the last is drawn; its poster hides after the first frame and shows again if the code
  stops. A pointer over it reaches `glad.pointer`.
- **Reduced motion**: under a page motion level other than full (`MOTION`, which follows
  `prefers-reduced-motion`), one render at `posterTime`, no loop.
- **Layout stays CSS**: the frame and its canvas fill the element's box by CSS, so a
  responsive page reflows them like any box; the canvas keeps the element's design size times
  the device pixel ratio.

Acceptance (`export/html/code-site.test.ts`): `a trusted code element runs in the export and
an untrusted one stays its poster`, `the runtime is carried only by pages with running code`,
`the script is an attribute value, never markup`, `two exports at once keep their own code`,
`the code starts in the page script, at the page's motion level`; (`code/site.test.ts`) `each element gets a
sandboxed srcdoc frame under the code policy`, `renders carry the scroll and the flight`,
`a multipage single file starts each element once`,
`reduced motion renders the poster time once`; (`tools/tests/code-site-runtime.test.mjs`) the
checked-in runtime is the current sources' bundle; (`apps/web/tests/usercontent.test.ts`)
`the present page allows the code frame's script`; E2E (`e2e/web/code-site.spec.ts`,
Chromium): `an exported page runs its code with no outside request`, also under a parent
policy like the `present` page's.

## 8. AI, the CLI and MCP (E)

Ops in the design catalog (`packages/artboard/src/agent/code-ops.ts`, group `code`), so the
in-app agent's `design_apply`, the CLI's `design apply` and MCP's `design_apply` all run them
as one undoable batch, and `guide design code` describes them:

| Op        | Fields                                                                                                                                      | Does                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `addCode` | `page`, `script` (the JavaScript text), `runtime?` (`canvas2d`), `params?`, `posterTime?`, `id?`, `x?`, `y?`, `width?`, `height?`, `index?` | adds a code element; its script is not trusted (section 4) |
| `setCode` | `id`, `script?`, `runtime?`, `params?` (replaces the object), `posterTime?`                                                                 | changes it; a new script is not trusted                    |

- A script is at most 256 KB of text; `runtime` is `canvas2d` or `webgl2`; `params` is a JSON
  object; the box defaults to half the page, centred. Both ops set `seek: true` and drop a
  stale poster (`poster`, `posterOf`) when the script, runtime or params change.
- **Trust** (section 4): no op trusts its script, in the app or out of it. An element the
  in-app agent added or changed shows its poster until the user reviews the script in the
  Code popover and presses Run code; a file the CLI or MCP wrote is a file from others.
- `design read` (every surface) shows a code element's `src` as its size, with `runtime`,
  `params`, `posterTime`, and its script's text as `script` (at most its first 16,000
  characters, then `…`), so an agent can change a script it did not write.
- The guide's `code` group states the contract (section 3), the rules (no network, no wall
  clock, seeded random, no GSAP; any seekable library the author carries inside the script)
  and a short example.
- Headless rendering (A): `gladoffice export file.glad --to mp4 --run-code` (and `convert`,
  every video and animated picture format; MCP `convert` `run_code: true`) and
  `render --time … --run-code` (MCP `render` `run_code: true`) draw code elements through
  the same bootstrap page in the CLI's headless browser; without `--run-code`, posters and
  a `code_not_run` warning. The CLI's page (`https://page.gladoffice.invalid/`, answered by
  the CLI itself) frames `code.html` of its content origin
  (`https://usercontent.page.gladoffice.invalid/`, what `contentOrigin()` names for that
  host), which the CLI also answers from memory: the same two bundles (`frame.ts` with
  `bootstrap.ts` inside), the same policy and receiver (`code/page-policy.mjs`, with the
  CLI's page as the one app and frame ancestor). Every other address is refused and the
  browser's network goes to a dead proxy, so the code reaches nothing there either. A
  timed render draws every code element shown, the outgoing scene's too in a transition or
  a fly-through's move, each at its own moment, side by side (each under its own watchdog).
  An MCP value that starts with `-` never becomes a switch: an option's is joined to it
  (`--out=-x`), a file's is refused (give it as `./-x`).

**The video export (A).** `exportVideo` runs the code elements its caller names (`runCode`:
the app passes the trust record, `trustedCode` in `trust.svelte.ts`; the CLI every runnable
element with `--run-code`, none without). Each one that runs is a clip of its page
(`export/video/layers.ts`) on the page clock: frame `n` of a page captures `t = n / fps`
seconds into the page (its `time` hides it outside its span, as any element), at the
export's scale, through one runner per page, closed with the page. Same file, same frames:
the seed comes from the element's id and every frame is a capture at its moment (the
frame's own moment, also on a page's last frame, which shows the page's end pose; never
rounded, so frame 1 at 30 fps is no longer `t = 0.03333`, before its start). A frame
is drawn at the opacity of the element and its groups that no step sets (what the still
picture has; a step's opacity is applied as for any layer), each once. A code
element that does not run (untrusted, not `seek`, an unknown runtime) and a frame whose
capture fails (the code stopped or threw) show the poster (the stand-in box without one),
and the export's notice says
"Some code did not run, so its poster is shown." (note `code-not-run`; the CLI's
`code_not_run`).

Acceptance (`export/video/code.test.ts`): `code that runs becomes a clip on the page clock`,
`the last frame's code draws that frame's moment, not the page's end`, `a code frame keeps
the opacity of the element and its groups`, `code that does not run keeps its poster and is
noted`, `a frame whose capture fails shows the poster and is noted`;
(`export/video/artwork-reader.test.ts`) `a code clip gets the exact moment of every frame`;
(`packages/cli/tests/code-export.test.ts`, a local Chrome) `--run-code exports the
code's own frames, the same each time`, `without --run-code the export shows the poster and
warns code_not_run`, `render --time --run-code draws the code at that moment`, `render
--transitions --run-code draws the outgoing scene by its code too`;
(`packages/cli/tests/code-page.test.ts`) `the CLI's code page runs only its own and data
scripts and connects nowhere`; (`packages/cli/tests/mcp-params.test.ts`) `a value that looks
like a switch never becomes one`, `convert and render run code only with run_code: true`.

Acceptance (`agent/code-ops.test.ts`): `addCode adds a runnable code element with its
script`, `setCode changes the script and drops a stale poster`, `a script over 256 KB or an
unknown runtime is refused`, `design read shows the script`, `an agent-added script is not
trusted`, `an agent replacing a trusted script leaves the new script untrusted`; the CLI (`packages/cli/tests/design.test.ts`):
`design apply runs addCode and the guide describes it`.

## 9. Budgets and lazy tiers

- In every first open (Design, Slides, Website & App, Video): `CodeBody.svelte` only (the
  poster, the stand-in box and a lazy `import()`), a few hundred bytes. Everything else is
  **on use**: the `code-layer` chunk (`apps/web/config/shared-helpers.ts` `codeLayer`: the
  runner, the protocol, the trust record, the model helpers, the canvas clock) with
  `CodeLive.svelte` beside it, loaded when a code element is drawn on a live surface; the
  popover and the insert, loaded when one is selected or inserted.
  `node tools/check-web-build.mjs` proves no first open holds any of them.
- The bootstrap is never in the app's JavaScript: it is inside the content origin's `code`
  page.
- No third-party code: the bootstrap is ours; the author's script and any library it
  carries are the author's content.

## 10. Follow-up units

| Unit | What                                                                                                                        | Sections |
| ---- | --------------------------------------------------------------------------------------------------------------------------- | -------- |
| A    | MP4/WebM/GIF export and CLI/MCP headless frame rendering through the seek contract, `--run-code`                            | 3, 7, 8  |
| B    | poster drawing (`capture` at `posterTime`, `posterOf`), PNG/PDF/PPTX/thumbnail stand-ins checked end to end                 | 5, 7     |
| C    | the trust prompt on open for files with untrusted code (`untrustedCode`)                                                    | 4        |
| D    | website export and Website & App Present: the sandboxed frame in the page, runs on open, the scroll and fly-through channel | 7        |
| E    | `addCode` and `setCode` in the app, the CLI and MCP, `design read` with scripts, the guide's `code` group                   | 8        |
