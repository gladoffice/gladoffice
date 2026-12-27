<!-- SPDX-License-Identifier: Apache-2.0 -->

# Maps in the artboard editors

Owner decisions, 2026-12-11 (Alpha): a map for every artboard kind (Design, Slides, Website &
App, Video), first lean (sections 1 to 6), then the full version (section 7) on top of it, in
two milestones so the lean part can merge alone. Not here: street-level detail, localised
place names, an interactive (slippy) map.

## 1. Data: the `geo` pack

- **Source.** [Natural Earth](https://www.naturalearthdata.com/) (public domain; its terms
  of use ask for no attribution, NOTICE.md and ASSET-MODIFICATIONS.md name it anyway), the
  GeoJSON of `nvkelso/natural-earth-vector` (the version is written in the files): countries
  (admin 0, 1:50m), states and provinces (admin 1, 1:10m) and populated places (1:10m,
  simple). OpenStreetMap is never used (ODbL is share-alike), nor map tiles.
  Borders are Natural Earth's default point of view, with the globe's rule for disputed
  areas (ASSET-MODIFICATIONS.md, Globe places; owner-approved, coordinator 2026-12-11):
  Somaliland and Northern Cyprus are not countries of their own, their outlines are parts of
  Somalia and Cyprus; Siachen and the other disputed zones are no country (their land is
  drawn, never named, highlighted or found); Taiwan and Kosovo stay as Natural Earth draws
  them. Display names are the globe's neutral short ones ("Mainland China", "DR Congo",
  "Côte d'Ivoire", "Czechia", "Timor-Leste", "United States" …; the tool reads them from
  `fly-through/space/places.ts`), Natural Earth's own names kept as search names.
- **Files** (`packages/geo/files/`, written by `node packages/geo/tools/build-data.mjs
--from <folder of the GeoJSON files>`, no third-party code): `countries.json`,
  `admin1.json`, `places.json`. Our own compact JSON, version `v: 1`: coordinates are
  integers in 1/`q` degrees (`q` 100), each ring `[lon0, lat0, dlon1, dlat1, …]` (deltas
  after the first point), simplified by the tool (Douglas–Peucker, 0.01° for countries,
  0.03° for admin 1), rings under 3 points dropped.
  - `countries.json`: `{ v, q, source, countries: [{ id, a2, name, names, label, rings }] }`;
    `id` is Natural Earth's `ADM0_A3` (its ISO A3 is `-99` for some countries), `a2` the ISO
    A2 (or `""`), `names` the other English names it gives (long, formal, admin, abbrev),
    `label` its label point `[lon, lat]`; `land`: the rings of land of no country.
  - `admin1.json`: `{ v, q, source, regions: [{ c, name, rings }] }`, `c` the country id.
  - `places.json`: `{ v, q, source, places: [[name, ascii, country, lat, lon, pop]] }`,
    most populous first; `ascii` is `0` when it equals the name.
  - The pack stays small: about 2 MB uncompressed (0.7 MB gzipped), the three files together.
- **Pack.** A packed folder like the model library (architecture.md, Large files outside
  git): group `geo`, folder `packages/geo/files/`, required: a build without it refuses.
  The build copies it beside the template files, in
  their `geo/` folder (the template site, or the build's own `templates/geo/`), and
  `tools/check-web-build` checks the copy against the pins. The app loads a file on first
  use from there (`geoFileUrl`, `@gladoffice/geo/files`: the one place a build names the
  folder; dev servers and unit tests read the package's own `files/`); the CLI reads the
  checkout's `packages/geo/files/` or `GLADOFFICE_GEO_DIR`. No request leaves our own
  domain. A file that cannot load is an error the op or the panel shows ("The map data
  could not be loaded"); nothing in the document changes.

## 2. The core: `@gladoffice/geo`

An environment-free core package (architecture.md, Environment-free core packages).

- **Projections** (two, owner limit): `equal-earth` (Šavrič, Patterson and Jenny, 2018;
  the world's default) and `mercator` (latitudes clamped to ±85°; the default of a country
  or a box). Both take a central meridian: 0 for the world, the region's middle otherwise.
  Projected `y` grows to the north; the map flips it.
- **Lookup** (`findPlace`, `findCountry`): case, accents, punctuation and extra spaces are
  ignored, and the word "St" reads as "Saint" ("Saint Petersburg" finds "St. Petersburg").
  A country matches its id, ISO A2 or any of its names ("usa", "U.S.A.",
  "United States", "FRA"). A place matches its name or ASCII name, or their part before the
  first comma ("Washington" finds "Washington, D.C."), the most populous first; "Paris,
  France" or "Paris, US" narrows to that country, and China also takes Hong Kong and Macau
  ("Hong Kong, China"), which Natural Earth keeps as countries of their own. A name that is no place
  but a country gives the country's label point. Nothing found: `undefined`, and the op
  says "No place called "X" in the map data; give lat and lon".
- **Routes**: `great-circle` (the default; 64 points along the great circle) or `straight`
  (straight on the map). A route that crosses the map's edge (the meridian opposite the
  centre) is broken there into two subpaths.

## 3. The element

A map is a **group** whose parts are ordinary elements, with `GroupElement.map` (a
`MapSpec`) that keeps it editable. Every output draws the parts as it draws any group:
the editor, Present and the presenter view, PNG, PDF, PowerPoint, MP4, WebM, GIF, the HTML
and HyperFrames exports and `render`. A reader that does not know `map` keeps the group,
which still draws and animates; only the map's own editing is lost.

```ts
interface MapSpec {
  /** 'world', a country by its id, or a box in degrees [west, south, east, north] */
  region: 'world' | { country: string } | { bbox: [number, number, number, number] }
  /** absent: equal-earth for the world, mercator otherwise */
  projection?: 'equal-earth' | 'mercator'
  /** in the order added; a name is unique on its map */
  places?: { name: string; lat: number; lon: number }[]
  /** between two places of the map, by name; absent path: great-circle */
  routes?: { from: string; to: string; path?: 'straight' }[]
  /** country ids, filled with the highlight colour */
  highlights?: string[]
  /** the states' and provinces' borders over the land */
  states?: true
  /** absent: from the document's theme (below) */
  colors?: Partial<
    Record<'water' | 'land' | 'border' | 'highlight' | 'route' | 'marker' | 'label', string>
  >
}
```

- **Parts**, in this order, each named (the Layers panel shows the names; a rebuild finds a
  part by its name): `Water` (the projection's outline for the world in equal-earth, else
  the map's box), `Land` (every country in view, one shape, its border colour the stroke),
  `States` (stroke only, when `states`), `Highlight: <country>`, `Route: <from> → <to>`
  (an open path, no fill), and for each place `Marker: <name>` (a circle) and `Label:
<name>` (a text box beside the marker; Labels below). Shapes are `path` shapes (the 0–100 box
  stretched over the part), clipped to the map's box, simplified to half a pixel of the
  map's width, with two decimals. The world's land is about 110,000 characters of path, so a
  `.glad` file keeps a shape's path up to 500,000 characters, inside a map or not (Ungroup
  takes the land out of its map; with 20,000 the reader dropped the land and drew its box).
  Acceptance: `a shape path keeps 500,000 characters, in a map or out of one`
  (`export/gladoffice-file.test.ts`).
- **Box.** A new map is 80 % of the page's width or height, centred, at the region's
  aspect. A rebuild (a region change, any map op) never moves or resizes the box: the
  region's frame is widened to the box's aspect, centred, so the whole region shows inside
  it. An op that leaves a map's box partly off its page succeeds with a warning in its
  record (`the map … reaches off the page`), unless the box covers the whole page (a
  full-bleed map, the Journey template's). The map's panel shows the same warning as a
  toast (`The map reaches off the page; move or resize it`) after a change of its own to a
  map that is partly off its page (the user dragged it there). A
  country region is the box of its rings near its largest one (within that ring's span, at
  least 15°: France without its overseas regions), longitudes taken across the antimeridian
  when that is narrower (Russia, Fiji), 8 % larger on each side.
- **States** are drawn for the region's country, every country in a box, and the
  highlighted countries on a world map.
- **Colours** from the document's theme (`DocTheme`, else Office's): water `accent1` mixed 82 %
  towards `lt1`, land
  `lt1`, border a mix of `dk2` and `lt1`, highlight `accent1`, route `accent2`, marker
  `accent2`, label `dk1`; `colors` overrides. The label font is the labels' own once they have
  one (a restyle's or a template's) when it is a GladOffice font or one the document embeds,
  and not Inter; else the label and legend font is the theme's minor
  font when it is a GladOffice font (hosted) or one the document embeds, else Inter (the
  default text font), so a map never asks for a font we do not ship (Calibri on a blank
  design, or on the labels of a map made before this rule). Inter is the fallback, so labels
  in Inter take a later theme font we ship on the next rebuild.
- **Labels.** A label goes right of its marker, else left, above or below: the first place
  where it overlaps no label already placed and no other marker, preferring places inside
  the box. Labels are placed in priority order: the larger city first (its row in the
  places data, most populous first; a place not in the data after those), then the order
  of `places`. A label with no free place is left out; its marker stays. Under a camera
  (section 7) labels and markers keep their size on screen, so each label is judged at the
  largest scale of a camera stop whose frame holds its marker: a label the close-up has room
  for is kept (Kyoto beside Ōsaka), though it may overlap its neighbour on the whole map.
  "Inside the box" is then inside what each of those stops shows (the window its scale fits
  to the map round its centre), else inside the closest one's.
- **Animations** (the existing motion model; the Animate panel and the timeline edit them
  as any element's): a new map's parts get automatic steps, chained by `order` and
  `delay`: each highlight `fade` (600 ms, 150 apart); each place not on a route `scale-in`
  (400 ms) with its label `fade` synced to the marker 150 ms later; then each route in
  turn: its start's marker and label if not shown yet, the route `route-draw` at 600 px/s
  (1200–2600 ms) with its follower dot, its end's marker synced to the route (it pops when
  the head reaches it) and the label after it. In a video they play on the scene's clock
  like any element's (video.md, 1).
- **Rebuild.** Every map edit rebuilds the parts from the spec and the data. A part whose
  name is still there keeps its id, its animations and its time; a new part gets the
  default steps after the last step of the map's parts. Parts the user added to the group
  by hand (any other name) stay, on top; those added inside the camera's `View` (section 7)
  stay on top inside it, and in the map itself once the camera is gone.

Acceptance (`packages/geo/tests/`): `equal earth matches the published projection`,
`mercator is conformal and clamps the poles`, `finds a place by name, accents and country`,
`finds a place by its usual name: Washington, Saint Petersburg, Hong Kong, China`, `finds a country by id, code and its other names`, `a great circle route bends towards the
pole`, `a route across the antimeridian is broken in two`; (`packages/artboard/src/map/`):
`a world map is a group of water, land and its places`, `a country map is clipped to its
box`, `a highlight fades in, a route draws and its end pops when the head arrives`, `a
rebuild keeps a part's id, animations and time`, `the map's colours follow the theme`, `a
map survives save and reopen` (`.glad` round trip), `the render draws a map's parts`.

## 4. Editing

- **Insert › Map** (the Elements panel's Map section, every artboard kind): inserts a world
  map, selected. Its code and the data load on use, not in any editor's first open.
- **The map's panel** (the context toolbar's Map button when a map is selected, a popover,
  our own controls): Region (World, or a country typed and picked from the data's names),
  Projection (Equal Earth, Mercator), Places (add by name, offline lookup; each place has a
  remove button), Routes (from and to picked from the places, straight or not; remove),
  Highlighted countries (add by name; remove), States and provinces (a switch) and the
  colours (land, water, border, highlight, route). Each change is one undo step through the
  ops of section 5, the same code as the agent's. A name the map data does not know, or a
  place the map has already, is told in the interface language (`No city or country called
{name} in the map data`, `The map already has {name}`), never the op's message for agents,
  which asks for a lat and lon the panel has no field for (`the map panel tells an unknown or
repeated place in the interface language`, `MapControls.test.ts`).
- English strings only until the translators' package; their keys are listed in the
  change's report for Dot.

## 5. AI, the CLI and MCP

The design catalog's `maps` group (the in-app agent, `gladoffice design apply`, MCP
`design_apply`), one undo step a batch:

- `addMap { page, region?, projection?, id?, x?, y?, width?, height?, index? }` → the new id;
- `setMap { id, region?, projection?, states?, colors? }`;
- `addMapPlace { id, name, lat?, lon? }`: `lat` and `lon` together, else the name is looked
  up offline; the record gives the place found;
- `removeMapPlace { id, name }` (its routes go with it);
- `addMapRoute { id, from, to, path? }`: a place not on the map yet is looked up and added;
- `removeMapRoute { id, from, to }`;
- `highlightCountries { id, countries, on? }`: names or ids; `on: false` removes them.

`region` is `"world"`, a country (name or id) or `[west, south, east, north]`. Before the
batch the host loads the data the ops need (`mapContext`: the countries and places, the
states only for a map with them), in the app from the `geo` folder, in the CLI from the
checkout. `design read` lists a map's spec (`map`); `render` draws it as a group.
Acceptance (`packages/artboard/src/agent/map-ops.test.ts`): `addMap adds a world map and
returns its id`, `addMapPlace looks a name up offline`, `addMapRoute adds the places it
needs`, `highlightCountries takes names and ids`, `a map op without the data is refused
with the reason`; (`packages/cli/tests/design-map.test.ts`): `the CLI adds a map with a
route and renders it`.

## 6. Browser test

`e2e/web/video-map.spec.ts`: `a map inserted in a video draws its route and exports an
MP4` (Insert › Map, add two places and a route in the panel, the preview at the route's end
shows the route and both markers, the MP4 export finishes).

## 7. The full version (second milestone)

Owner decision, 2026-12-11: on top of sections 1 to 6, still Alpha, every artboard kind,
each feature in the app's UI, the agent's ops, the CLI and MCP (one core: `map/build.ts`
and `agent/map-ops.ts`), all of it lazy. Size budget for the whole map: about 1,800 lines
of code besides the data tooling. The spec grows by these fields:

```ts
interface MapSpec {
  // … section 3's fields
  /** the camera: the first stop is the view at the start, each later one a move */
  camera?: MapCameraStop[]
  /** a number per country id: those countries filled on a scale, with a legend */
  values?: Record<string, number>
}
interface MapCameraStop {
  /** what the view frames: a region as MapSpec.region ('world': the whole map), or a point
   * with a zoom (2: half the map's width round it) */
  view: MapRegion | { lat: number; lon: number; zoom: number }
  /** a move only: ms on the map's clock when it starts, how long it takes, its easing */
  at?: number
  duration?: number
  easing?: EasingId
}
interface MapRoute {
  // … section 3's fields
  color?: string
  /** px */
  width?: number
  dash?: 'dashed' | 'dotted'
  /** an arrowhead part at the route's end */
  arrow?: true
  /** ms: the route-draw's own length, and its delay after the step before it starts */
  duration?: number
  delay?: number
  /** a picture part that rides the route: one of MAP_VEHICLES (Lucide icons) */
  vehicle?: 'plane' | 'rocket' | 'car' | 'ship'
}
```

- **Camera moves.** With a `camera`, every part but the legend sits in one inner group
  named `View` (the map's whole box), which takes a `keyframes` effect (video.md, 5) of
  `scale`, `x` and `y`; the map group clips it (`clipShape` inset 0, motion/masks-blend.md).
  A stop's frame is its region's box (framed as section 3 frames a region, 8 % larger, but
  in the map's own projection) or the box of `1 / zoom` of the map round the point; the
  scale makes the frame fit the map, centred. The step starts with the map's first step (the
  lowest `order` of its parts, `delay` 0) and lasts until the last move ends. A move runs
  from `at` (default: 500 ms after the move before it ends, the first at 500) for `duration`
  (default 2000 ms), its zoom interpolated on its logarithm and sampled every tenth of the
  move, eased by `easing` (one of EASING_IDS but `on-twos` and `on-threes`, which step a whole
  step's time, not a move inside it; default `glide`). A stop's scale is at most 100
  (`MAP_ZOOM_MAX`, the keyframes' own limit), and less where its move would pass the
  keyframes' ±100,000 px (a close-up far from a large map's centre), its frame centred all
  the same; an easing's overshoot stops there too. The ops take a `zoom` up to 100; a file's
  stop up to 1,000 is read and drawn at that scale. The camera is
  one step, so its last move ends by 20,000 ms (`MAP_STEP_MS`, the longest any step runs in
  the document check): `addMapCameraMove` refuses a move that would end later, and `at` and
  `duration` are each at most 20,000. A starting view with no moves holds for the whole run.
  Every output plays it as it plays
  keyframes. The motion checker counts a map's `View` group as a camera layer (its moves
  are pushes, pulls, glides … as a full-frame layer's), though it covers only the map's
  box. No camera: no `View` group and no clip. A camera has at most 16 stops
  (`MAX_CAMERA_STOPS`), so its keyframes stay within the effect's 64: `addMapCameraMove`
  refuses a 17th and the reader keeps the first 16.
- **Sizes on screen under the camera** (owner request, 2026-12-11). Markers, labels, arrows
  and vehicles keep their size on screen while the camera zooms: each gets a second step, an
  additive `keyframes` step (`params.add`) synced to the `View`, whose scale is the inverse
  of the camera's at each of its keyframes, about the part's anchor (`params.origin`: a
  marker's and a vehicle's centre, a label's marker, an arrow's tip). A rebuild makes these
  steps again. Strokes cannot follow (a group's scale scales its parts' strokes in every
  output), so with a camera the routes' widths and the land's, states', values' and
  highlights' hairlines are divided by the square root of the largest scale the camera's
  keyframes reach (an easing's overshoot past a stop included): a little thinner on the whole
  map, a little thicker zoomed in, never the full zoom. A hairline stays at least 0.5 px, the
  states' half-width one too.
- **Vehicles along a route.** A route's `vehicle` is a library icon (Lucide's `plane`,
  `rocket`, `car`, `ship`; an image part with `generated.kind` `icon`, in the route's colour)
  named `Vehicle: <from> → <to>`, 5 route widths wide and at least 24 px and a marker's
  width (under a camera, which it keeps on screen, 5 widths of the route as drawn at the
  largest scale the camera reaches while the route plays: the camera's and the route's starts
  where the map's own steps play them, synced steps' delays counted), centred on the route's
  start, with a
  `path` step along the route synced to the route's `route-draw`, with its duration and its
  easing, so it rides the head; the plane and the rocket turn with the path (`orient`,
  `facing` -45°, the way their drawings point), the car and the ship stay upright. The
  route's follower dot is then off (`follower: 'none'`); without a vehicle the rider is the
  Animate panel's (a rebuild keeps it), and the dot comes back when a vehicle is removed. The
  vehicle is hidden until its route starts: a `fade` entrance (250 ms) synced to the route.
  On a route broken at the map's edge the vehicle jumps from the first piece's end to the
  second's start with no frame between, turned as each piece runs (a motion path's cut
  between its pieces, editors/design-slide-tools.md, Motion paths); without a vehicle the
  follower dot jumps the same way. PowerPoint's motion path keeps the move (`M`) between the
  pieces.
- **Route styles and timing.** A route's own `color` (the route, its arrow and its
  vehicle), `width` (px, 0.5–40), `dash` (the shape's `strokeStyle`), `arrow` (a part
  `Arrow: <from> → <to>`, a filled triangle along the route's last segment that pops with
  the end marker: `scale-in` synced to the route), `duration` (300–20000 ms) and `delay`
  (0–10000 ms, its step's delay; both the document check's limits for any step); absent, the
  map's own. A rebuild applies a route's `duration` and `delay` to its kept step too;
  `setMapRoute` clearing one (null) gives the step the map's own again (the draw time at
  600 px/s, a 300 ms wait), and a field the route lacks is otherwise the Animate panel's.
  Routes never share a part or a step. A dashed or dotted route keeps its dashes while its
  `route-draw` plays: the draw reveals the dashed stroke through a mask, each dash where it
  lies at rest (motion/build-foundation.md, Dashed strokes), in the player, the HTML export
  and the video; PowerPoint wipes the dashed route in from the left.
- **A choropleth.** `values` fill their countries on a scale of five steps (fewer with fewer
  distinct values), equal intervals between the smallest and the largest value, from the
  highlight colour mixed 80 % towards the land colour (the lowest) to the highlight colour
  (both the theme's unless `colors` says otherwise); the lowest step's mix is lowered in
  steps of 5 % until it has a contrast ratio of at least 1.25 against both the land and the
  water colour (the theme's water is nearly the same mix of accent1, so the plain 80 % step
  vanished into it), and the other steps spread evenly from it. Each step is a part `Values <n>` (1 the
  lowest) over the land and under the highlights, fading in (600 ms, 150 apart, before the
  highlights). The legend is a group `Legend` at the map's bottom left, outside `View`: per
  step a swatch and a label (`1.2K – 4.5K`, compact English numbers); it fades in after
  the steps. In a video its text is at least the motion checker's label size (28 px at
  1080p, scaled by the frame's short side). A highlight's own colour is left for later.
- **Highlights** fade in through the animation system as in section 3; their steps are the
  Animate panel's to change.
- **Ops** (section 5's group): `setMapCamera { id, view, zoom? }` sets the start view and
  keeps the moves (`view` null: no camera); `addMapCameraMove { id, view, zoom?, at?,
duration?, easing? }` appends a move (a map without a camera starts from its whole view).
  `view` is `"world"`, a country, a place (looked up as `addMapPlace` does; `zoom` default 6) or `[west, south, east, north]`: a name is a country first, else a place.
  `addMapRoute` takes the route fields above, `setMapRoute { id, from, to, … }` changes
  them (null clears one). `setMapValues { id, values }` maps country names or ids to
  numbers between −10¹⁵ and 10¹⁵, what the reader keeps (a null value removes one; `values`
  null clears them all). An id the data has no
  country for (from a file) sets no part of the scale or its legend.
- Repeating the same settings keeps the generated parts and their edits.
  Acceptance: `repeating map values keeps the legend and its links`,
  `repeating route timing keeps the animation marked as edited`.
- **Editing.** The map's panel adds, per route, its colour, its dashes, an arrow switch and
  a vehicle; Camera: Zoom to (a country or a place, typed) adds a move, and Clear removes the
  camera. Values come from the agent and the CLI only.
- **Websites and apps.** The exported site draws a map as it draws any group (SVG paths,
  CSS animations as the other elements export, motion policy honoured); no script lays it
  out, and nothing loads from another site.

Acceptance (`packages/artboard/src/map/build-full.test.ts`): `a camera puts the parts in a
clipped View group that zooms to its stops`, `a vehicle rides its route with a synced path
step`, `markers, labels, arrows and vehicles keep their size on screen while the camera
zooms`, `a vehicle is five widths of its route as drawn while the route plays`, `a vehicle is
hidden until its route starts`, `labels are judged at the closest the camera comes to their
places`, `labels keep a font we ship and follow the theme from the fallback`, `a route keeps its own colour, width, dashes, arrow and timing`, `values fill the
countries on the theme's scale with a legend`, `the lowest value step stands out from water
and land`, `a video legend keeps the motion checker's label size`, `labels that would
overlap move aside or drop, their markers kept`, `a map's font is one we ship`, `a rebuild
keeps the map's box`, `a full map survives save and reopen`, `a world map's land keeps its long path through save
and reopen`, `a part the user added inside the camera's View stays there on a rebuild`, `a
starting view without moves holds for the whole run`, `a zoom past the keyframes scale keeps
its place in the middle`, `a route's cleared timing goes back to the map's own; a rebuild
keeps its rider`, `a vehicle on a route broken at the map's edge jumps the gap, never over
the map`;
(`packages/artboard/src/agent/map-ops.test.ts`): `camera, route style and value ops change
the spec`, `a map op that leaves the box off the page warns`, `a map that covers the whole
page does not warn`, `a map op writes only what the file and the document check keep`,
`a camera's keyframes stay within what the document check keeps`, `setMapRoute with null
timing gives the route the map's own again`;
(`packages/artboard/src/map/MapControls.test.ts`): `the map panel warns
when its change leaves the map off the page`, `the map panel's vehicles and colours follow a
language switch`;
(`packages/artboard/src/video/motion-check.test.ts`): `a map's camera move counts as a
camera move`; (`packages/cli/tests/design-map.test.ts`): `the CLI flies the camera and renders
a vehicle`.
