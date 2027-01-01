# Record script as animation

An SVG that moves by its own script plays only where scripts run: not in an `<img>`, a README, a
mail or a slide. **View › Record script as animation** (enabled when the drawing has a script of
its own) runs the script once, writes down what it does to the drawing, and makes that the
drawing's own layers and tracks: an ordinary animated SVG that needs no script and is edited on
the timeline like any other. One undo step brings the script back.

The same recording is svg_apply's op `recordScript`, for the in-app assistant, the CLI and MCP.
One core (`apps/svg/src/record/`) does both: `recordScript(project, run)` writes the markup, hands
it to `run`, checks the answer and returns the new drawing with what was lost. `run` is the only
part that differs: a hidden frame in the app (`frame.ts`), the local Chrome on the command line
(`packages/cli/src/formats/svg-record.ts`).

## Where the script runs

Only in the content page `svg-record` ([architecture.md](architecture.md), A file's own script):
`sandbox allow-scripts` with no same origin, no network, shown one frame further in and behind the
same guard as Run script preview. The app sends it the drawing at rest, each element naming its
layer (`data-glad-layer`). It answers with plain numbers and outlines, and with the markup of the
elements the script added. The script runs in that page and may answer in the page's place, so
every field is checked (`protocol.ts`) and the markup is read as an opened file's is
(svg-editor.md, Import safety). The app's frame is out of sight and goes when it has answered, or
after 25 s; a recording that takes more than 15 s ends where it is. Neither stops a script that
never returns where the browser runs the frame in the app's own process (measured 2027-01-01:
Playwright's Chromium, Firefox and WebKit; Chrome 158 as installed gives the frame its own process). So the
app first keeps every tab's unsaved work, and the script's loops end after 5 s, as for Run script
preview (svg-editor.md, A script that never returns). On the command line the limit is the CLI's
own, and closing ends the browser.

The command line serves the same page with the same policy from memory, as the code layer's
(code-layer.md, 8), in a browser whose network is a dead proxy; without a Chrome, Chromium or Edge
the op is refused with that reason.

The op is itself the request to run the script, so it needs no second switch: nothing of the
script outlives the recording, and the result is a drawing without one. It takes no fields and
comes first in its batch, as the script knows nothing of the ops before it.

A script changes attributes by the values the file had. So the import of a drawing with a script
keeps every layer's `origin` (svg-editor.md, Source coordinates): `rotate(40 100 20)` set on a
turned `<rect x="100">` means what its author meant, in the recording, in Run script preview and
in the saved file.

## The clock

The page has a clock of ours in place of its own: `requestAnimationFrame`, `setTimeout`,
`setInterval`, `performance.now()` and `Date` give the time of the frame being recorded, 30 a
second for 20 s, however long each takes. `Math.random()` starts from the same seed each time.
What the script starts with `element.animate()`, as a CSS transition or as SMIL is set to the same
time. The scripts start once the whole drawing is there, whatever their place in the file, and
`document.documentElement` is the drawing, as in a file opened alone. The drawing's own tracks do
not play meanwhile: they stay, and a recorded property of a layer replaces its track.

## What is kept

| What the script changes                                         | What it becomes                     |
| --------------------------------------------------------------- | ----------------------------------- |
| `transform` (attribute or style), `x`, `y`, `cx`, `cy`, `x1`, … | position, rotation and scale tracks |
| `opacity`, `display`, `visibility`, an element taken away       | an opacity track                    |
| `fill`, `stroke` as plain colours, with their opacity           | colour tracks                       |
| `stroke-width`, `stroke-dashoffset`                             | their tracks                        |
| a size, a radius, `d`, `points`, a line's ends                  | a path with an outline track        |
| an element it adds (the first 1,000)                            | a layer in the same place           |

- A size is an outline, not a scale: a scaled shape would scale its stroke too, and one that grows
  from nothing has no size to scale.
- A turn about a fixed point moves the layer's anchor there, so it is one rotation track.
- The samples become as few keys as hold them within 0.25 px (0.25°, 0.4 % of a scale, 0.5 % of an
  opacity, two steps of a colour), each stretch a straight line or a cubic easing. A jump is held.
- **How long:** a drawing that comes back to where it was ends there and loops; the period may lie
  between two frames and is seen half as long again, some of its motion with it, before it counts,
  so the longest found is about 13 s. Else one that stands still for the last second ends where it
  stopped and plays once. Any other keeps its first 10 s, however slowly it moves.
- An outline that is empty for a while is a layer that is not seen then. Where the recording says
  when a layer is seen, the file's own `visibility` and, on a layer kept as markup, its opacity go.
- **How much:** a recording of more than 20 million numbers (`MAX_VALUES`) is refused with "The
  script could not be recorded". Only what changes counts: an outline that stays is not repeated.

## What is not kept

The notice after the recording says it in a line each, only where it applies (the op: a warning
`script_record` each): what the script does on a click, a key or the pointer; that it used random
numbers, so this is one run of it; motion that never repeats; elements past the first 1,000; an
error it threw; and changes no track holds (text, gradients, filters, skewing, a changing dash
pattern, a picture's size, the drawing's `viewBox`). A filter or another property set through
`style` is not seen, so not named.

Exporting to video or GIF works from the recorded drawing.

## Acceptance

- `apps/svg/src/record/fit.test.ts`: `a swing keeps few keys, each within the tolerance`, `a jump
is held, not drawn through`, `a loop ends where it repeats, between two frames too`, `a motion that
comes to rest ends there`, `a drift, however slow, is endless and keeps ten seconds`, `a blink with
a long rest repeats, and one that is seen once does not`.
- `apps/svg/src/record/apply.test.ts`: `a turn about a point is one track of two keys, and the
script is gone`, `a circle that moves, grows from nothing and fades plays once and keeps its
stroke`, `a line whose ends move becomes a path that does`, `a layer hidden at the start is seen once
the script shows it`, `an outline that starts empty is not seen until it has something`, `an outline
that stays takes no room, and too much motion is refused`, `an element the script adds is a layer
in its place, seen only while it is there`, `saves as an animated SVG with no script that opens as
it was`, `an answer that is not a recording is refused`.
- `apps/svg/src/record/record.test.ts`: `the recorded drawing is at rest, its elements naming
their layers, where the file had them`, `recordScript replaces the drawing, keeps its name and says
what was lost`, `recordScript after another op, without a script or without a browser is refused`.
- `apps/web/tests/usercontent.test.ts`: `the recorder's page relays one answer and runs the
drawing only after the guard`.
- `packages/cli/tests/svg-record.test.ts` (a local Chrome): `svg apply recordScript keeps what the
script draws and moves, without the script`, `a script cannot reach the network or answer with
anything but a recording`.
- `e2e/web/svg-record.spec.ts`: `Record script as animation keeps what the script draws and moves,
without the script`.
