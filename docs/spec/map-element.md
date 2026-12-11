<!-- SPDX-License-Identifier: Apache-2.0 -->

# Maps in the artboard editors

Owner decisions, 2026-12-11 (Alpha): a map for every artboard kind (Design, Slides, Website &
App, Video), first lean (sections 1 to 6), then the full version (section 7) on top of it, in
two milestones so the lean part can merge alone. Not here: street-level detail, localised
place names, an interactive (slippy) map.

## 1. Data: the `geo` pack

- **Source.** [Natural Earth](https://www.naturalearthdata.com/) (public domain; its terms
  of use ask for no attribution, NOTICE and ASSET-MODIFICATIONS.md name it anyway), the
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
  git): group `geo`, folder `packages/geo/files/`, optional until its first pack is
  published (`tools/packs/optional.mjs`). The build copies it beside the template files, in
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
  ignored. A country matches its id, ISO A2 or any of its names ("usa", "U.S.A.",
  "United States", "FRA"). A place matches its name or ASCII name, the most populous
  first; "Paris, France" or "Paris, US" narrows to that country. A name that is no place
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
<name>` (a text box right of the marker). Shapes are `path` shapes (the 0–100 box
  stretched over the part), clipped to the map's box, simplified to half a pixel of the
  map's width, with two decimals.
- **Box.** A new map is 80 % of the page's width or height, centred, at the region's
  aspect; a region change keeps the width and the centre and takes the new aspect. A
  country region is the box of its rings near its largest one (within that ring's span, at
  least 15°: France without its overseas regions), longitudes taken across the antimeridian
  when that is narrower (Russia, Fiji), 8 % larger on each side.
- **States** are drawn for the region's country, every country in a box, and the
  highlighted countries on a world map.
- **Colours** from the document's theme (`DocTheme`, else Office's): water `accent1` mixed 82 %
  towards `lt1`, land
  `lt1`, border a mix of `dk2` and `lt1`, highlight `accent1`, route `accent2`, marker
  `accent2`, label `dk1`; the label font is the theme's minor font. `colors` overrides.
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
  by hand (any other name) stay, on top.

Acceptance (`packages/geo/tests/`): `equal earth matches the published projection`,
`mercator is conformal and clamps the poles`, `finds a place by name, accents and country`,
`finds a country by id, code and its other names`, `a great circle route bends towards the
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
  ops of section 5, the same code as the agent's.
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
of code besides the data tooling.

- **Camera moves.** `MapSpec.camera`: stops, each a region or a place with a zoom, a time
  and an easing (world → country → city). The parts then sit in one inner group named
  `View`, which takes a `keyframes` effect (video.md, 5) of scale and move from the stops;
  the map group clips it (`clipShape`, motion/masks-blend.md). Every output plays it as it
  plays keyframes.
- **Vehicles along a route.** A route's `vehicle`: an icon of the icon library (or an SVG
  asset), drawn as a picture part `Vehicle: <from> → <to>` with a `path` effect along the
  route (`orient`: it turns with the path), synced to the route's `route-draw` so it rides
  the head; the route's follower dot is then off.
- **Route styles and timing.** A route's own `color`, `width`, `dash` (`dashed`,
  `dotted`), `arrow` (an arrowhead part at its end, which pops with the end marker) and
  `duration` and `delay`; absent, the map's own.
- **Highlights and a choropleth.** A highlight's own colour, and `MapSpec.values`: a
  number per country id, coloured on a scale between two theme colours (`lt1` mixed towards
  `accent1`, five steps by default), with a legend part; the countries fade in.
- **Websites and apps.** The exported site draws a map as it draws any group (SVG paths,
  CSS animations as the other elements export, motion policy honoured); no script lays it
  out, and nothing loads from another site.
