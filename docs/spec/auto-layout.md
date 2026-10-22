<!-- SPDX-License-Identifier: Apache-2.0 -->

# Auto layout and breakpoints (websites)

Status: **spec, v2** (owner decision, 2026-10-22: the Figma, Webflow and Framer model in
the editor itself). It supersedes the automatic-only export of
[responsive-web.md](responsive-web.md), whose converter becomes the migration (Converter,
below) and whose motion and nav rules still hold.

Owners: the data model, the layout engine, canvas rendering, the CSS export and the
converter are one agent's (branch `feat/responsive-web`); the editor UI (auto-layout panel,
sizing controls, breakpoint switcher, override indicators, width preview) is another's,
built against this spec.

## Principles

1. **The desktop design is stored geometry.** Every element keeps its `x`, `y`, `width`,
   `height` as today. For an element inside auto layout they are the layout engine's
   result at the document's width (`doc.width`, 1440 for websites) and the editor writes
   them back after every change (one undoable operation). So everything that reads
   geometry today (PPTX, PDF, PNG, thumbnails, the template gallery, the AI's operations,
   older builds of GladOffice) sees the desktop design and keeps working.
2. **Auto layout is optional per group.** A group without `autoLayout` places its children
   absolutely, as today. A document without any auto layout behaves exactly as today.
3. **One engine.** `resolveLayout` (below) decides boxes for the editor canvas at any
   width; the CSS export emits flexbox that a browser lays out the same way. Acceptance
   compares the two.
4. **Desktop first.** Tablet and phone override only what changes.
5. **Websites only, for now.** Auto layout is accepted on any group, but breakpoints and
   the width preview are offered for documents of kind `site`. Apps, decks and designs
   ignore `responsive` overrides.

## Data model (`packages/artboard/src/types.ts`)

### On groups: `autoLayout`

```ts
/** a group (or a page) that lays out its children in a row or a column */
export interface AutoLayout {
  direction: 'row' | 'column'
  /** px between children on the main axis */
  gap: number
  /** px between lines when wrapping; absent: `gap` */
  lineGap?: number
  /** px inside the group's edges */
  padding: { t: number; r: number; b: number; l: number }
  /** rows only: children flow onto further lines when they do not fit */
  wrap?: boolean
  /** cross axis: where children sit across the line */
  align: 'start' | 'center' | 'end' | 'stretch'
  /** main axis: how free space is distributed */
  justify: 'start' | 'center' | 'end' | 'space-between'
}
```

- `GroupElement.autoLayout?: AutoLayout` — the group's children (except `absolute`
  ones) are laid out by it, in `order` (below) then array order.
- `Page.autoLayout?: AutoLayout` — the page itself is the root container: its width is the
  viewport's and its height its content's (hug); the stored `Page.height` is the resolved
  desktop height. Website pages made by the converter are a `column` with gap 0 holding
  the sections.
- `start` and `end` are logical: in a right-to-left document (`dir="rtl"`, the HTML export
  language) a row's `start` is the right edge and children run right to left, as in CSS.
- `GroupElement.scaleContent?: true` — an absolute group (no `autoLayout`) whose content
  scales as one picture with the group's width: positions, sizes, font sizes, strokes and
  radii are multiplied by `width / designWidth` (`designWidth` = the stored desktop
  width). For collages, cut-outs over pictures, rotated stickers. Without it, absolute
  children follow their constraints and keep their font sizes.

### On children: `layout`

```ts
export type Sizing = 'fixed' | 'fill' | 'hug'

/** how an element sits in its parent (auto layout or absolute) */
export interface LayoutChild {
  /** absent: 'fixed' (text: width 'fixed') */
  width?: Sizing
  /** absent: 'fixed'; text: 'hug'; 'ratio': the stored width:height ratio */
  height?: Sizing | 'ratio'
  /** with 'fill' on the main axis: its share of the free space (CSS flex-grow); absent 1 */
  grow?: number
  minWidth?: number
  maxWidth?: number
  /** a hugging element is at least this tall (a section keeps its design height) */
  minHeight?: number
  /** px outside the child, added to the parent's gap and padding; may be negative */
  margin?: { t: number; r: number; b: number; l: number }
  /** taken out of the auto layout: placed by its constraints in the parent's box */
  absolute?: boolean
  /** absolute children, and children of absolute groups */
  constraints?: { h: HConstraint; v: VConstraint }
}
export type HConstraint = 'left' | 'right' | 'left-right' | 'center' | 'scale'
export type VConstraint = 'top' | 'bottom' | 'top-bottom' | 'center' | 'scale'
```

- `ElementBase.layout?: LayoutChild`. Absent fields take the defaults above; an element
  with no `layout` in an auto-layout group is `fixed` × `fixed` (text: `fixed` × `hug`).
- **fixed**: the stored size, never wider than the parent's content box (CSS
  `max-width: 100%`).
- **fill**: on the main axis, a share (`grow`) of the space left after fixed and hug
  children, gaps and margins (CSS `flex: grow 1 0`); on the cross axis, the parent's
  content size (CSS `align-self: stretch`).
- **hug**: the size of the content — a text's lines at its width, a group's laid-out
  children plus padding — and at least `minHeight`. A picture or shape cannot hug
  (treated as `fixed`). Hug **widths** are the stored width capped at the available width
  (an approximation of CSS max-content; the converter never uses hug widths).
- **ratio** (height): `width × storedHeight / storedWidth`, for pictures, shapes and
  `scaleContent` groups.
- Constraints, measured from the parent's box (its padding is ignored, as in Figma), with
  the stored desktop geometry as reference: `left` keeps the left distance, `right` the
  right one, `left-right` both (the width stretches), `center` the offset of its centre
  from the parent's centre, `scale` left and width as fractions of the parent's width (and
  likewise vertically). Absent: `left` / `top`.
- A **ground** (a section's background rect or picture) is an `absolute` child with
  `left-right` × `top-bottom`, drawn first. A picture stretched this way covers its box
  (the existing crop pan `cropX`/`cropY` applies).

### Breakpoints: `responsive`

```ts
export type Breakpoint = 'tablet' | 'phone'

/** what a breakpoint changes; everything else is inherited */
export interface LayoutOverride {
  hidden?: boolean
  /** position among its siblings in auto layout (lower first; absent: array index) */
  order?: number
  /** fixed sizes and absolute positions at this breakpoint */
  x?: number
  y?: number
  width?: number
  height?: number
  layout?: Partial<Omit<LayoutChild, 'constraints'>> & { constraints?: LayoutChild['constraints'] }
  /** groups and pages with auto layout */
  autoLayout?: Partial<Omit<AutoLayout, 'padding'>> & { padding?: AutoLayout['padding'] }
  /** text: the size of the box's base style; runs with their own size scale by the same ratio */
  fontSize?: number
  /** text */
  align?: TextAlign
  /** an auto-layout group of links shown as a menu button (Nav, below) */
  collapse?: boolean
}

// on ElementBase and Page:
responsive?: { tablet?: LayoutOverride; phone?: LayoutOverride }
```

- **Widths.** Desktop is `doc.width` (1440) and applies from 1024 px up; tablet applies
  below 1024 px; phone below 640 px. The width preview shows desktop at `doc.width`,
  tablet at 768 and phone at 390 (`BREAKPOINTS` in `layout/breakpoints.ts`).
- **Cascade.** The effective element at a width is desktop ⊕ tablet (below 1024) ⊕ phone
  (below 640): later wins per field; `padding`, `margin` and `constraints` are replaced
  whole, other objects merge field by field. `effectiveElement(el, bp)` and
  `effectivePage(page, bp)` (`layout/breakpoints.ts`) are the only readers.
- Overrides hold **only changed fields**. The editor removes a field equal to the
  inherited value and an empty override object.
- `x`/`y` overrides apply only to absolute children; `width`/`height` only where the
  sizing is `fixed` (or the element is absolute).

### Who may carry what

| Field          | Where                                                                    |
| -------------- | ------------------------------------------------------------------------ |
| `autoLayout`   | `group`, `Page`                                                          |
| `scaleContent` | `group` without `autoLayout`                                             |
| `layout`       | any element whose parent is a group or a page                            |
| `responsive`   | any element, `Page`; only in documents of kind `site` (kept, unused elsewhere) |
| `collapse`     | an override of a `group` with `autoLayout`                               |

### `.glad` parser (`export/gladoffice-file.ts`)

Schema stays 3: the fields are optional and older files have none. `sanitizeLayout`
(called from `sanitizeBasics` and for pages):

- `autoLayout`: `direction` one of the two, `gap`/`lineGap` finite ≥ 0, `padding` four
  finite numbers ≥ 0, `wrap` boolean, `align`/`justify` from their lists; anything
  invalid drops `autoLayout` (the group stays absolute, its stored geometry intact). On a
  non-group element it is dropped.
- `layout`: unknown sizings drop the field; `grow` finite > 0; `minWidth`/`maxWidth`
  finite ≥ 0; `margin` four finite numbers; constraints from their lists.
- `responsive`: only the keys `tablet` and `phone`; inside, only `LayoutOverride` keys with
  valid values (the same checks); an invalid key is dropped, not the whole override.
- `scaleContent`: `true` or dropped.

Acceptance (`gladoffice-file.test.ts`): `auto layout survives a save and load`,
`invalid auto layout is dropped and the group stays absolute`, `unknown override keys are
dropped`.

### Template validator (`packages/templates/scripts/validate-rules.mjs`)

- the parser's checks, as errors;
- `layout-geometry`: the stored desktop boxes equal `resolveLayout(page, doc.width)` within
  1 px (an author or tool that moved an auto-layout child by hand broke it); `node
tools/relayout.mjs <slug> --write` fixes it;
- `responsive` only on websites.

Acceptance (`src/layout-validate.test.ts`): `flags stored boxes that differ from the
resolved desktop layout`, `flags responsive overrides outside websites`.

### PPTX, PDF, PNG, thumbnails

They read the stored geometry: the desktop design. They ignore `autoLayout`, `layout` and
`responsive`. PPTX export writes groups as today; PPTX import never creates auto layout.

## Layout engine (`packages/artboard/src/layout/`)

```ts
export interface Resolved {
  x: number // page px, at this width
  y: number
  width: number
  height: number
  hidden: boolean
  /** scaleContent groups and their descendants: the factor their content is drawn at */
  scale: number
}
/** measures a text box's height at a width (the editor: the canvas text layout; tests: a stub) */
export type MeasureText = (el: TextElement, width: number, fontSize: number) => number

export function resolveLayout(
  page: Page,
  width: number,
  measure: MeasureText,
): { boxes: Map<string, Resolved>; height: number }
export function relayoutPage(page: Page, width: number, measure: MeasureText): Page
```

- Pure; no DOM. `relayoutPage` writes the desktop result back into the stored geometry
  (`x`, `y` relative to the parent group as stored today, `width`, `height`, `Page.height`).
- **Breakpoint**: from `width` (≥ 1024 desktop, ≥ 640 tablet, else phone); every element is
  read through `effectiveElement`.
- **Page**: with `autoLayout`, the page is a container `width` wide whose height is
  its content's (hug); without, elements keep their stored boxes (scaled by nothing).
- **Container algorithm** (a subset of CSS flexbox, the one the export emits):
  1. Content box = the container's box minus padding.
  2. In-flow children: not `hidden`, not `absolute`, sorted by `order` then index.
  3. Main sizes: fixed → stored (or overridden) size, capped at the content size and at
     `minWidth`/`maxWidth`; hug → measured (text: `measure` at the cross size for a column,
     at its fixed width for a row; groups: recursively); fill → 0 for now.
  4. Lines: without `wrap` one line. With `wrap`, a child starts a new line when the line's
     main sizes (fill children count `minWidth` or 0) plus gaps and margins exceed the
     content size.
  5. Free space per line = content main size − sizes − gaps − margins. Fill children share
     the positive free space by `grow`; then clamp to `minWidth`/`maxWidth` (one pass, no
     redistribution, as an approximation of CSS that the export avoids depending on: the
     converter sets min/max only where they bind).
  6. Cross sizes: fill → the line's cross size (single line: the content's cross size;
     a hug container's cross size is its tallest child); hug text in a row → measured at
     its main size; `ratio` → main/cross from the stored ratio.
  7. Positions: `justify` distributes leftover main space (`space-between` with one child
     is `start`); `align` places each child across its line; margins add outside.
     A hug container then takes its content's size plus padding.
  8. Absolute children are placed last, by their constraints against the container's
     resolved box, from their stored (desktop) offsets.
- **Absolute groups** (no `autoLayout`) resolve their children by constraints against the
  group's resolved box. `scaleContent` groups resolve their children as their desktop
  boxes times `k = resolvedWidth / storedWidth` and pass `scale = k` down.
- **Text** inside auto layout wraps at its resolved width; its height is `measure` at that
  width and its effective `fontSize`.

Acceptance (`layout/resolve.test.ts`): `a column stacks children with gap and padding`,
`fill children share free space by grow`, `hug groups take their content size`, `wrap moves
children to the next line`, `justify space-between spreads children`, `align stretch fills
the cross axis`, `absolute children follow their constraints`, `scaleContent scales its
content`, `phone overrides tablet overrides desktop`, `hidden children take no space`,
`order reorders children`, `rtl rows run right to left`, `relayout at the document width
keeps a converted page's design boxes`.

## Canvas rendering

- The editor canvas has a **preview width** (the UI agent's switcher; default `doc.width`).
  At `doc.width` it renders the stored geometry, as today. At another width it renders
  `resolveLayout(page, previewWidth)`: `PageRenderer` takes an optional
  `boxes: Map<string, Resolved>` and draws each element at its resolved box (absolute, as
  today), hides `hidden` ones, uses the effective `fontSize`/`align`, and draws
  `scaleContent` content with `transform: scale(k)` from the group's top-left. The page is
  `previewWidth` wide and `height` tall.
- Editing at desktop writes stored geometry (then `relayoutPage`). Editing at tablet or
  phone writes the change into that breakpoint's override (the UI agent's operations
  call `setOverride(el, bp, patch)` in `layout/breakpoints.ts`, which drops values equal to
  the inherited ones).
- Selection, snapping and drag inside an auto-layout group reorder children (drop index)
  instead of moving them; that is UI work.

## CSS export (`export/html/flow.ts`)

For a website whose pages have `autoLayout`, the HTML export emits flow markup; other pages
keep the fixed export. No script lays out or scales anything.

- Each element keeps its rendered node (the same renderer); its outer box gets classes
  and inline CSS custom properties, the stylesheet maps them:
  - container: `display:flex; flex-direction; gap; row-gap (lineGap); padding;
flex-wrap; align-items; justify-content` (`start`/`end` as `flex-start`/`flex-end`, which
    follow `dir`);
  - child: fixed `flex:none; width:Wpx; max-width:100%`; fill on the main axis
    `flex:grow 1 0; min-width:0`; hug `flex:none; width:auto` (text: `width:auto` in a
    row, its content box); cross fill `align-self:stretch`; `ratio` `height:auto;
aspect-ratio:W/H`; text heights are `auto`; `margin`; `order`;
  - absolute child: `position:absolute` with `left`/`right`/`width` or percentages
    (`scale`), `translate:-50%` for `center`; the parent is `position:relative`;
  - `scaleContent` group: `container-type:inline-size; aspect-ratio`, and every length
    inside it as `calc(N * var(--u))` with `--u: calc(100cqw / storedWidth)` (the
    prototype's unit rewrite);
  - ground pictures `object-fit: cover`.
- **Breakpoints**: one `@media (max-width:1023.98px)` and one `@media (max-width:639.98px)`
  block per page, with a rule per overridden element (`[data-el-id="…"]`), in cascade
  order, so the browser's cascade is the model's.
- **Nav**: a group with `collapse` at a breakpoint is drawn there as
  `<details class="r-menu">` with a `<summary>` menu button (`aria-label`: "Menu" in the
  document's language) listing its link children; its own children are hidden at that
  breakpoint. No script.
- **Motion**: as responsive-web.md › Motion (live-measured reveal; pins, scrubs and
  parallax off until they measure live boxes).

Acceptance (`export/html/flow.test.ts`): `an auto-layout group exports as flex`,
`fill exports as flex-grow`, `breakpoint overrides become media rules`, `a collapsed nav
exports a details menu`, `pages without auto layout keep the fixed export`; e2e (one
browser): `the exported page at 1440, 768 and 390 matches resolveLayout within 2 px`.

## Converter (`layout/convert.ts`, `packages/templates/tools/to-auto-layout.mjs`)

Turns today's absolute website pages into auto layout, with the prototype's cut
(responsive-web.md › Converting absolute layout to flow):

| Prototype node | Becomes                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------- |
| page           | `Page.autoLayout` column, gap 0, padding 0                                                               |
| section        | a group, `role: section` (the existing one, or a new one), `autoLayout` column, `align: center`, width fill, height hug; the design's content inset as padding; ground → absolute `left-right`×`top-bottom` child; backdrop → absolute `scale` child |
| content wrap   | the section's single child group: width fill, `maxWidth` the content width                              |
| rows           | a group, `autoLayout` column, gap = the median gap, each child's extra space as its top `margin`; a child narrower than the row keeps its inset as `margin` |
| cols           | a group, `autoLayout` row, gap = the smallest gap (others as `margin`), children width `fill` with `grow` = their design width, `align: start`, their top offsets as `margin`; phone override `direction: column` (bars and rows narrower than half the page do not stack); four or more columns: tablet override `wrap: true` with `minWidth` = half the content width |
| box            | a group, `autoLayout` column, `justify: center`, padding = the inset of its content; the shape or picture as its ground |
| group          | the existing group, given `autoLayout` from its own cut                                                   |
| canvas         | a group without auto layout, `scaleContent: true`, width fill, height `ratio`                             |
| floater        | an absolute child of its host's group, constraints `scale`                                               |
| leaf           | the element: text width fill (rows) or fill (cols), height hug; pictures width fill, height `ratio`; thin rules width fill, height fixed |

- New wrapper groups get ids `<page>-al-<n>`, no role, and are listed per template in the
  conversion report. Element ids, roles, links, animations and translations are untouched.
- Phone `fontSize` overrides from the type minimum (responsive-web.md › Breakpoints) where
  the desktop size is larger than 22 px; body and UI sizes stay.
- The topbar (responsive-web.md › Nav) becomes a row group; its links group gets
  `responsive.tablet.collapse: true`.
- After converting, `relayoutPage(page, doc.width)` must reproduce the design boxes within
  2 px (the converter sets margins so that it does); a page where it does not stays
  absolute and is reported.
- Run on the six review sites first (responsive-web.md › Plan), report the rate over the
  catalogue (`tools/responsive-report.ts`), migrate nothing else until the owner agrees.

Acceptance (`layout/convert.test.ts`): `rows become a column group`, `columns become a row
group with fill weights`, `a canvas becomes a scaleContent group`, `the converted page
relayouts to its design boxes`, `columns stack on phone`, `the topbar collapses below
1024`.
