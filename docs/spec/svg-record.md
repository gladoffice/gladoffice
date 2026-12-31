# Record script as animation (a design, not built)

A first version was written on 2026-12-31 and left out: about 1,200 lines where 500 were allowed.
Its fitting and its reading of a recording passed their unit tests; the page that runs the script
has not run in a browser.

An SVG that moves by its own script plays only where scripts run: not in an `<img>`, a README, a
mail or a slide. **View › Record script as animation** (enabled when the drawing has a script of
its own) runs the script once, writes down what it does to the drawing, and makes that the
drawing's own layers and tracks: an ordinary animated SVG that needs no script and is edited on
the timeline like any other. One undo step brings the script back.

## Where the script runs

Only on the content origin ([architecture.md](architecture.md), Outside content), in the page
`svg-record`: `sandbox allow-scripts` with no same origin, `connect-src 'none'`, and nothing
loaded but `data:` and `blob:`, as Run script preview's `svg-run`. The app sends it the drawing at
rest, each element naming its layer (`data-glad-layer`). It answers with plain numbers, colours
and outlines, and with the markup of the elements the script added. The script runs in that page
and may answer in the page's place, so the app checks every field (`record/protocol.ts`) and reads
the markup as it reads an opened file (svg-editor.md, Import safety). The frame is out of sight
and goes when it has answered, or after 40 s.

## The clock

The page has a clock of ours in place of its own: `requestAnimationFrame`, `setTimeout`,
`setInterval`, `performance.now()` and `Date` give the time of the frame being recorded, 30 a
second for 20 s, however long each takes. `Math.random()` starts from the same seed each time.
What the script starts with `element.animate()`, as a CSS transition or as SMIL is set to the same
time. The drawing's own tracks do not play meanwhile: they stay, and a recorded property of a layer
replaces its track.

## What is kept

| What the script changes                                   | What it becomes                              |
| --------------------------------------------------------- | -------------------------------------------- |
| `transform` (attribute or style), `x`, `y`, `cx`, `cy`    | position, rotation and scale tracks          |
| `width`, `height`, `r`, `rx`, `ry` of a shape             | scale tracks; a stroke scales with the shape |
| `opacity`, `display`, `visibility`, an element taken away | an opacity track                             |
| `fill`, `stroke` as plain colours, with their opacity     | colour tracks                                |
| `stroke-width`, `stroke-dashoffset`                       | their tracks                                 |
| `d`, `points`, a line's ends                              | a path with an outline track                 |
| an element it adds (the first 1,000)                      | a layer in the same place                    |

- A turn about a fixed point moves the layer's anchor there, so it is one rotation track.
- The samples become as few keys as hold them within 0.25 px (0.25°, 0.4 % of a scale, 0.5 % of an
  opacity, two steps of a colour), each stretch a straight line or a cubic easing. A jump is held.
- **How long:** a drawing that comes back to where it was ends there and loops; the period may lie
  between two frames and is seen half as long again before it counts, so the longest found is about
  13 s. One that stands still for the last second ends where it stopped and plays once. Any other
  keeps its first 10 s.

## What is not kept

The notice after the recording says it in a line each, only where it applies: what the script does
on a click, a key or the pointer; that it used random numbers, so this is one run of it; motion
that never repeats; elements past the first 1,000; an error it threw; and changes no track holds
(text, gradients, filters, skewing, a changing dash pattern, the drawing's `viewBox`, a layer kept
as foreign markup). A shape changed through CSS geometry (`style.r`) is not seen.

There is no agent op and no CLI command: each would need a browser page of its own to run a
file's script, which the CLI has only for code elements. The recorder (`record/page.ts`) is one
module, so a later one can load it. Exporting to video or GIF works from the recorded drawing.

## Acceptance (to be written)

- `apps/svg/src/record/fit.test.ts`: `a swing keeps few keys, each within the tolerance`, `a jump
is held, not drawn through`, `a loop ends where it repeats, between two frames too`, `a motion that
comes to rest ends there`, `a drift, however slow, is endless and keeps ten seconds`.
- `apps/svg/src/record/apply.test.ts`: `a turn about a point is one track of two keys, and the
script is gone`, `a line whose ends move becomes a path that does`, `an element the script adds is a
layer in its place, seen only while it is there`, `saves as an animated SVG with no script that opens
as it was`, `an answer that is not a recording is refused`.
- `e2e/web/svg-record.spec.ts`: `Record script as animation keeps what the script draws and moves,
without the script`.
