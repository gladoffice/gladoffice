<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Website & App design

Part of [editors.md](../editors.md).

## Website & App design (`.glad`, kind `site` or `app`)

- **Editor:** the same artboard editor, with website and mobile-app frames, templates
  and components. Home's Website & App card opens it on a blank 1440 × 1024 website
  (`homeCategories` in `apps/web/src/file-kind.ts`); mobile-app screens start from the
  Mobile App templates. Resize is not offered on a website or app (`canResize`,
  presentation.md, Resize by kind).
- **Form controls** (Alpha, owner decision, 2026-11-02): Elements has a Form controls
  section on websites and apps: text input, email input, number input with the browser's
  stepper, textarea, checkbox, radio, select and button. Each is one ordinary canvas
  element (`type: 'form'`, `control` names the kind), with position, size, rotation,
  opacity, selection, grouping, duplication, deletion and undo like other elements.
  The canvas draws the labelled control without accepting form input; the toolbar edits
  its label, field name, initial value, placeholder (text, email, number, textarea),
  checked state (checkbox, radio), step (number, positive, default 1) and options (select,
  one value per line). Radios with the same field name form one native group. A new field's
  name is its label in lower case with hyphens (`your-e-mail`, letters of any script), with a
  number after a name its page already has; a number input's is `input1`, `input2`, …. The
  name does not follow a label changed later: what receives a published form knows the old one
  (decision 2026-12-31). A ticked
  box or radio without an initial value sends `on` or its label. A button's
  label is its caption and it exports as `type="button"`. No validation settings, event
  handlers or form JavaScript are added; where a website's forms send is its Website
  settings' form address (Form submission, below).
  Controls start with a 16 px font on website and app canvases; textarea's initial value
  is edited as multiline text.
  - The existing font picker, font size and colour pickers style the control's text.
    Text fields, textarea, select and button also have fill, border, border width and
    corner radius controls. Native checkboxes and radios use the text colour as their
    accent. Labels sit above text fields, textarea and select, and beside checkboxes and
    radios. The element's box includes its label.
    These are document colours, independent of the editor's light/dark chrome.
  - `.glad` saves the settings and look. The reader requires a known control kind and
    string label; it resets malformed optional settings and style values using the
    same plain-colour, plain-family and finite-number rules as the other elements.
  - HTML exports (exact and responsive, website and app) contain real `input`,
    `textarea`, `select`/`option` and `button` elements. Every field has an associated
    visible `label` and a unique id based on its element id; buttons are named by their
    caption. Initial values (including multiline textarea content), selected options,
    checked states and number steps survive. A visitor can type, step, toggle and select
    with JavaScript disabled. Content is
    escaped as text/attributes. Fonts and the two exported colour schemes follow the
    existing export paths. SVG draws a static representation of the controls.
  - Acceptance (unit, `packages/artboard/src/form/controls.test.ts` and
    `packages/artboard/src/components/panels/form-controls.test.ts`):
    `website Elements insert every form control with undo and redo`,
    `app Elements insert every form control with undo and redo`,
    `the form toolbar edits labels, initial settings and styles on the canvas`,
    `form controls save and reopen with their settings`,
    `a new field is named by its label, once on its page` (`agent/form-ops.test.ts`),
    `a ticked box or radio without a value of its own sends one`,
    `exact website HTML exports labelled native controls without JavaScript`,
    `responsive website HTML exports labelled native controls without JavaScript`,
    `exact app HTML exports labelled native controls without JavaScript`,
    `responsive app HTML exports labelled native controls without JavaScript`,
    `form labels, values and options are escaped in HTML`,
    `form controls carry their fonts and colours through export`,
    `SVG draws form controls with their labels and initial state`.
- **Calculated result** (Alpha, owner decision, 2026-11-17): the Form controls group ends
  with **Calculated result**, a text box whose text is a formula over the page's number
  inputs (their field names), recalculated as the visitor types, in the exported website
  and app and in Present. The number input gains optional **min** and **max**. The whole
  feature (formulas, errors, exports, the inline script) is one with Slides:
  [presentation.md](presentation.md), Interactive slides; its acceptance lists the tests.
- **Export:**
  - HTML in either format described under HTML export formats above, from File › Export
    design › HTML. Pages with auto layout export responsive (flexbox and media queries,
    docs/spec/auto-layout.md); other pages, or every page with **Exact layout** ticked,
    export pixel-accurate (absolute layout, CSS-scaled).
  - **Astro project** (owner request, 2026-11-27): File › Export design › **Astro project
    (.zip)**, a website's or app's tile under For developers (command search: "Export as Astro
    project"), written as `<name>-astro.zip`. It is the website folder re-packaged, not a
    second renderer: `astroProject` (`packages/artboard/src/export/html/astro.ts`) takes the
    folder's own files (`htmlFolder`, the files the HTML zip holds, with the fly-through runtime,
    live 3D models, fonts and fly-through stills) and lays them out as an Astro project; the packer
    loads on use. The zip holds:
    - `package.json`: `astro` as the only dependency, a caret range of the version
      `astro-build.test.ts` builds it with (`^ASTRO_VERSION`, which that test compares: `npm install` takes that major's later minor and patch
      releases), and the scripts `dev`, `build` and `preview`; `astro.config.mjs`: static output, pages
      written as `<slug>.html` and the generated ones as folders (`build.format: 'preserve'`:
      `about.astro` → `about.html`, `blog/[...slug]/index.astro` → `blog/<slug>/`), so the
      designed pages' relative paths and links work unchanged in `astro dev`, the build and on
      any static host; `site` is the Website settings address when there is one; HTML and CSS not
      minified (`compressHTML: false`, `cssMinify: false`: the pages stay as exported), no dev
      toolbar; a small integration of its own (no dependency: it adds a step to Astro's own Markdown processor, as
      `markdown.rehypePlugins` needs `@astrojs/markdown-remark` since Astro 7) that gives every `http:`,
      `https:` or `//` link in the posts' Markdown `target="_blank" rel="noopener noreferrer"`, as the
      designed pages' outside links have, while relative links and `#` anchors stay as written
      (owner decision, 2026-12-16; `the Astro config opens the posts' outside links in a new
tab and leaves relative links`); `.gitignore`.
    - `src/pages/<slug>.astro`, one per page file of the folder (`index.astro` for the first
      page; an app's overview and its `screen-<n>-<name>.astro`): the page's body markup, its
      own head tags (description, share and icon tags, head scripts) in the layout's `head`
      slot, its own CSS imported. Each text of the page (a text node that is not blank, outside
      scripts and styles) is a value of `src/content/<slug>.json`, keyed by its element's role (else its type) and
      id (`text-<id>`, a second text of one element `text-<id>-2`; texts outside an element
      `text-1` …; and `title`), so editing one text moves no other key; the page reads it as
      `{text["text-<id>"]}`: editing the JSON edits the site.
      Inline formatting splits a text into several values.
    - `src/layouts/Base.astro`: the shared head (charset, viewport, title, the favicon's link,
      the fonts' link) and imports of `src/styles/tokens.css` and `src/styles/site.css`; `src/styles/<slug>.css`
      each page's own CSS. Their `url()`s point at `public/` from the root (`/assets/…`).
    - The favicon (owner request, 2026-12-09): the layout links one icon for every page, the
      generated ones too, so no browser asks for a missing `/favicon.ico`: the website's own
      (Website settings: `/favicon.<ext>`, an SVG one as its data URL), else
      `public/favicon.svg`, the site title's first letter on the most colourful of the design's
      five most used colours (`siteIcon`, `site-project.ts`); a page's own icon link gives way to it.
    - `public/`: everything else of the folder at its own path: `assets/` (pictures, media,
      GLB models, fly-through stills; named after their content, `stableAssets`, `site-project.ts`, so that an article
      edited in a repository keeps its pictures: `a picture keeps its name in the Astro project when
others come before it`), `fonts/` (the embedded WOFF2 fonts, their licences and
      `fonts.css`), `sounds/`, the share picture and favicon, and the scripts in `js/` (the
      pages' runtime `site.js`, the fly-through runtimes, the 3D viewer) unchanged, each loaded by
      `<script is:inline src>` as the folder loads it; every script and style of a page is
      `is:inline`, so Astro neither bundles nor scopes them.
    - `README.md`: how to run it (`npm install`, `npm run dev`, `npm run build`), deploying
      `dist/` to static hosting, where to edit texts (`src/content/`) and pictures
      (`public/assets/`), and that the content is the user's own; the folder's own README (the
      design's pages, colours and fonts) beside it as `DESIGN.md`.
    - The built pages make no request the website folder does not make (embeds as there).
    - **Standard pages** (Phase 7 of the semantic websites work; `site-blog.ts`, `astro-blog.ts`), when
      Article & text pages or List pages is on or the website has posts (`postsOf`; drafts and
      the editor's generated previews are left out of the folder first):
      - the posts are a content collection: `src/content.config.ts` (`posts`, a `glob` loader
        over `src/content/posts`; title, date, author, category, tags, excerpt, lead, image,
        imageAlt, draft) and `src/content/posts/<slug>.md`, one per post page, its metadata as
        front matter and its article band as Markdown by role (heading `##`, subtitle `###`,
        body paragraphs with bold, italic and links, list items, quote and attribution `>`,
        pictures from `public/assets/`, caption in italics; the header and footer bands and
        the metadata left out; of several introductions, role `lead`, the first is the metadata and the
        others are paragraphs). A post page is no designed page of the project: links to it
        point at `/blog/<slug>/`;
      - one URL scheme: posts at `blog/<slug>/` (the HTML export's own paths from `pageSlugs`), the post list at `blog/` and
        `blog/2/` … (10 a page), `category/<slug>/`, `tag/<slug>/` and `rss.xml` with List
        pages on or posts, each category's and tag's address the HTML export's (`taxonomySlugs`,
        written into `blog.json`; a name added later takes its slug); `404.html` with Article &
        text pages on, unless a designed page has the role `not-found` (that page is the 404). A designed page whose
        file a route takes (`blog`, `category`, `tag`, `404`) is `<name>-page`, as in the HTML export;
      - `src/components/SiteHeader.astro` and `SiteFooter.astro`: the home page's header band
        (`section: 'nav'`) and last footer band, each exported as a page of its own through
        the same HTML export (`withBands`, `site-bands.ts`; no second renderer) and written as
        a component with its own CSS, its paths (links, pictures, the runtime's `/js/site.js`)
        and the layout's fonts link from the site's root, since the generated pages are in
        folders (2026-12-09); the header keeps its runtime (the menu), the footer runs
        none and keeps the colour scheme toggle. The generated pages show them around the
        article; a home page without auto layout gives none, and the pages show a small header
        (the site's title and the blog link). The designed pages keep their own bands;
      - when the site has two colour schemes, the article's colours in the other one come
        from the same article layout of the pages as that scheme draws them
        (`otherSchemeCss`), under the export's scheme selectors (system setting or the
        toggle's `data-theme`); a site with one scheme gets none;
      - `src/layouts/Article.astro` (the shared Base, the header and footer, the feed link) and `src/styles/article.css`, written only from
        `articleLayout(roleStyles(doc), width)` (`articleCss`): the generated pages and the
        editor's cannot drift; `src/components/PostList.astro`, `src/lib/blog.ts` and
        `src/content/blog.json` (the generated pages' texts in the site's language,
        `standardStrings`); the feed is written by hand, no package besides `astro`. Its channel, item and GUID addresses
        keep the configured site folder (`the feed keeps the site folder in channel and post addresses`).
        Acceptance (`packages/artboard/src/export/html/astro-blog.test.ts`): `a website's posts
are Markdown in the posts collection, with their metadata as front matter`, `the list, category
and tag pages and the feed come with List pages or posts, the 404 with Article & text pages`,
        `the article's CSS is articleLayout(roleStyles(doc)) and nothing of its own`, `a designed page
named like a route gets "-page" and links to a post point at blog/<slug>/`, `the generated
pages show the home page's header and footer bands as SiteHeader and SiteFooter`, `the article
follows the site's other colour scheme only when the site has two`, `a post's address in the
Astro project is the HTML export's`, `a designed page not found is the Astro project's 404`.
        Acceptance (`packages/artboard/src/export/html/astro.test.ts`): `an Astro project has
package.json with a caret range of astro, a static config, a layout and a page per page file`, `a page's
texts move to its content JSON and the page reads them`, `scripts and styles stay inline files
in public and CSS urls point at public`, `assets, fonts and the fly-through runtime move to public
unchanged`, `every page links the site's favicon, else a favicon.svg of its initial and accent
colour`; E2E (`e2e/web/export-astro.spec.ts`, Chromium): `a fly-through website exports as an
Astro project` (and its Hugo project has the pictures), `a plain website exports as an Astro project`;
        `fly-through/site/export.test.ts`: `the stills are in the astro project by the names its page has` (hugo too).
  - **Hugo project (.zip)** (decision 2026-12-31), beside the Astro project and for the same
    documents, written as `<name>-hugo.zip`: see Hugo project below.
  - **Publish…** (decision 2026-12-31): the website folder on the web in the user's
    own Cloudflare account (desktop app and CLI) or, or its Astro or Hugo project, in their GitHub repository
    ([publish-site.md](../publish-site.md)).
  - **Connect a website…** (decision 2027-01-01): three links to the content manager (`#/content`,
    [site-content.md](../site-content.md), 1) for a website that exists already and was not made
    here, on a website only (no mobile app, design, deck or video) and where Publish… is offered
    (`components/connect-site.ts`). The document stays open in its tab.
    1. **File › Connect a website…**, directly after Export design.
    2. On an empty page, below Choose a template, the quiet text link **Connect an existing
       website…**; it goes with that hint once the page has content.
    3. In the top bar, directly after Search commands, an icon button with the tooltip and name
       "Connect a website…". Its icon is our own, drawn as lucide draws (`ConnectSiteIcon`): a globe
       with a link, so that it reads as neither language nor website. Below a 1024 px wide window
       it is the first to go; the File menu still has it.

    Acceptance (`packages/artboard/src/components/toolbar/top-bar.test.ts`): `File › Connect a
website… and its button are a website's alone and open the content manager`, (`.../library/TemplateLibrary.test.ts`): `an
empty website's page links to a website that exists already, and no other kind's does`; E2E
    (`e2e/web/site-content.spec.ts`): `the top bar's Connect a website goes first in a narrow window`.

  - **Website and app exports never use JavaScript for layout or scaling** (owner
    decision, 2026-10-22). The page's scale is CSS, right from the first paint, so a page
    never shows at its designed size and then jumps: the body is an inline-size container
    and the frame's scale is `--artboard-k: tan(atan2(100cqw, <width>px))`, the container's width
    (the window less a classic vertical scrollbar) over the page's width, a plain number.
    A website fills the width; an app screen or a design never grows past its size (an app
    fills a window up to 500 px wide; a design keeps 32 px each side). The frame's height
    is the page's height times the scale, plus what its scroll pins add (`d` page px
    each, times the scale, and `dv` viewports each, as `100vh`; none under reduced
    motion, as the runtime drops pins then), so the scroll length is right before any
    script runs. A browser without `atan2` or container units shows the page unscaled at
    its own width, centred, and may scroll sideways; no script steps in. The runtime only
    reads the scale back (the frame's width over the page's) for scroll reveals, scroll
    effects and in-page links, on load and on resize. This scale is an interim step; a
    reflowing, responsive website export replaces it later.
    Acceptance (`packages/artboard/src/export/html/runtime.test.ts`): `a page export scales
in CSS before first paint and no script sizes or scales it`, `a page export adds its
pins' scroll length in CSS`, `the runtime reads the scale back from the laid-out frame`.
  - With an AI key: "Generate semantic code" (Export › HTML, website or app) sends the
    design's structured description (the HTML export's README: pages, texts, links,
    colours, fonts) and a PNG of its first page to the user's provider through
    `@gladoffice/ai-web`. The reply's HTML file opens in a new Code & Text tab. The button
    carries `.gladoffice-ai`, so it is hidden until a provider is configured.
    A failure is told in the UI language: provider failures with the AI panel's own
    messages per failure kind (`agentPanelErrorKey`), never the provider's text.
  - **Light and dark** (owner decision, 2026-10-28): a website's and an app's pages carry
    both colour schemes, follow the visitor's system and have a small toggle (Light and dark
    colours, above).
  - **Semantic boxes and links** (owner decision, 2026-11-02;
    `packages/artboard/src/export/html/semantic.ts`). The editor keeps editing a layout frame,
    its ground shape and its texts (Layout frames, below; no template or data change); the
    export of a page laid out by CSS (auto layout, without Exact layout) writes them as the
    web writes buttons and cards. SVG is kept for what CSS cannot draw as well.
    - **Plain shapes are CSS.** A shape whose outline CSS draws as the canvas does — a
      rectangle, a rounded rectangle (round corners in px, `roundedRectRadius`: 12 % of its shorter side, or what its handle sets; never stretched with the box), a pill, a
      circle or ellipse (also one written as the box's own two half arcs), a semicircle (the
      box's upper half-ellipse, flipped when the shape is) — with a solid colour, a linear or radial gradient (its direction and
      length as the canvas stretches it over the box) or a tiled texture, a solid border of any
      width and a plain outer shadow, is a `div` with `background`, `border-radius` and
      `box-shadow`: the border is a ring of two box shadows centred on the outline, as the
      canvas strokes it (half inside, half outside, no change to the layout); the shadow is the
      canvas's drop shadow (same offset, blur and colour). Its parts (a hover fill, tiles) stay
      inside it. A straight line (at any angle: its element turns it), solid, with plain ends
      and no arrowheads, is a `div` of the line's colour placed where the canvas draws the
      stroke.
      **Kept as SVG:** freeform and preset outlines (stars, blobs, tickets, arrows, crescents…), dashed or
      dotted, hand-drawn, compound or gradient borders (a border of no width is no border:
      its kind does not matter), bevels, patterns, inner and
      perspective shadows, a stretched picture fill, a shape or line that morphs or draws on
      (its stroke is what moves), arrowheads, connectors, and every picture cut to a shape.
    - **A frame draws its own ground.** A layout frame whose ground (`groundOf`) is such a
      plain shape carries the ground's look as CSS on its own element (fill, corner radius,
      border, shadow; the ground's opacity as the colours' alpha); the ground's element is
      left out. The ground's effects play on the frame (unless the frame has effects of its
      own, which win), and the hover fill it drew for its label is drawn inside the frame,
      under the label, in the frame's corners. Not for a frame that collapses into a menu or
      shows as an accordion at a breakpoint, a ground with breakpoint overrides, links, a
      texture or a rotation, or with opacity under 1 and a gradient or a shadow; those keep
      the ground as its own element (a `div` when it is plain).
    - **A button is one link.** A layout frame with a ground (its `groundOf`, a plain shape
      behind its flow inset by at most 8 px and covering 80 % of it — a plate with a margin
      round it — or a frame of its own as its one child that has one), at most 160 px tall, whose only
      text is a link's (a label, or an icon, with the link; a link on the ground; or both, to the same place) is the
      `<a>` itself: its whole
      box is clickable, it is the one stop for the keyboard, and its label inside is a plain
      element. A frame holding more texts (a card with a title and a "Read more" link) keeps
      its link where it is. An external link opens in a new tab with `rel="noopener
noreferrer"`. A link around links (motion/build-flagships.md, 9.21) keeps the inner links and is not
      keyboard focusable itself (no nested interactive elements); it follows a click outside
      the inner links.
    - **A button's label is centred in it** (owner decision, 2026-11-02). In a one-link
      button (and a button with no link, below) the label sits in the middle of the button's
      height: the frame's top and bottom padding become their mean (so the button keeps its
      height; at each breakpoint that sets padding too) and its content is centred down it
      (`justify-content` of a column, `align-items` of a row). Across, the label is centred
      when its text is centred (`text-align`) or its box sits in the middle of the design.
      Converted templates often put the label at the top of a taller ground (top padding, none
      below, the height from `minHeight`); the canvas still shows them so, the export centres
      them.
    - **A button with no link is a `<button>`** (owner decision, 2026-11-02). A frame drawn as
      a button (a ground, at most 160 px tall) whose one flow child is a short call-to-action
      label (role `cta`, one line, at most 40 characters) and that holds no link is
      `<button type="button">`: focusable, with the button hover (`gl-hb`) and its label's
      hover effects listening on it, looking as designed. A site's owner wires it up later.
      Badges, chips and figures (other roles) stay plain elements.
    - **A card with one destination is clickable as a whole** (owner decision, 2026-11-02).
      A frame of a card's size (at most 720 × 900 px) with a picture (80 px or taller) or a
      ground, whose text and picture links all lead to one place (a title and a picture
      linking to the same page are one destination), keeps one `<a>`, the title (the picture
      when no text links), and stretches it over the card: the card is `position:relative`
      (`data-gl-card`), the link's `::after` covers it (`gl-stretch`, `position:absolute;
inset:0`), the frames between them leave their positioning to the card (`gl-thru`).
      The other links to that place become plain elements; a button, a run link or any other
      control inside stays above the stretched link (`gl-above`, `position:relative;
z-index`) and works on its own, so nothing interactive is nested. Hover effects inside
      the card listen on its link; the card lifts as a whole (`gl-hc`, also while its link
      has keyboard focus) unless it or what it holds has a hover of its own. A frame with a
      hover effect of its own (a lift, a tilt, a fill; scan3 E3) is such a card too, picture or
      not. A press (`tap-press`) on the link or on a frame between plays on the card (a
      scaled link would hold its `::after` to its own box; scan3 E5). Not for a frame
      whose frames between the card and the link hold pieces placed on them (absolute),
      except a frame that covers the card (its ground drawn inside an outer frame): the link
      is stretched over that frame.
    - **Every link shows hover and focus, on itself.** A hover effect of a button, of its label
      or of its ground listens on the button's `<a>` (its pointer and focus events), so the
      whole button answers. A hover effect of a frame that is no card and holds links to one
      place listens on that link (scan3 E3). A frame's empty box lets the pointer through
      (`gl-pass`, `pointer-events:none`, what it holds `auto`): a frame with no ground and no
      hover effect of its own, not a card or link (a menu's or an accordion's panel, which it
      holds, keeps its box); so a link placed under the box of a later frame (a logo under the menu's row)
      takes the pointer (scan3 E2). A link with no hover effect and no nav state of its own (a weight or colour state, which
      may change nothing on hover, counts as none) gets a default by kind (`gl-ht`, `gl-hb`, `gl-hc`; `LINK_CSS`), shown on `:hover` and
      `:focus-visible`, never lowering a text's contrast in either scheme: a text link (and a
      mail or phone link) is underlined (0.07 em, 0.2 em below the baseline), and so is a link
      on a run of text inside a sentence (`a[data-run]`, `gl-hr`, inline) unless its text has a
      hover of its own; a button's fill
      takes 12 % of white or black, whichever is opposite its label (`oklch(from <label>
clamp(0, calc((0.56 - l) * 1000), 1) 0 h)`: a label that reads better on white, OKLCH
      lightness under 0.56, lightens the fill, a lighter one darkens it), under the label. (Until
      2026-11-06 it was `calc(1 - l)`, the label's own lightness mirrored: a mid-tone label got a
      mid-grey tint that moved the fill towards the label, so a teal label on a cream button
      fell from 4.9 to 4.2 : 1 on hover; QA scan 4, E4.) a picture or a card lifts 3 px (under reduced motion it brightens instead, without
      moving). A collapsed menu's links are underlined too. The browser's own focus ring stays.
      A link with a hover of its own also carries its kind's default as a still fallback
      (`gl-oht`, `gl-ohr`, `gl-ohb`, `gl-ohc`), shown where its own hover does not play
      (owner finding, 2026-11-03; docs/spec/motion/principles.md, 1.5): with no animation (`never`)
      always, under reduced motion when the viewer's system decides, never under `always`.
      Without motion nothing moves and nothing fades: the tint and the underline are there at
      once, a card or picture brightens (`filter: brightness(1.08)`) instead of lifting.
    - **Hover and press in the style's numbers** (owner request, 2026-12-02; stylepick.md
      5.8.8, Interaction states). The default hovers take their numbers from
      `doc.design.states` (`linkCss(policy, states)`, `export/html/states.ts`): the button
      tint (`hover.tint`, 12 % by default), the card and picture lift (`hover.lift`, 3 px) and
      the soft drop shadow it casts (`hover.shadow`, a `drop-shadow` blur in px, none by
      default; `rgb(0 0 0 / .16)`, which reads in both schemes), over `hover.duration` ms with
      `hover.easing`. A press (`:active` while hovered or focused, so it outranks the hover)
      deepens a button's tint to `press.tint` and moves cards and pictures to `press.lift`
      (negative sinks below rest); a button never rises, it sinks by a negative `press.lift`
      and otherwise stays still, over `press.duration` ms with
      `press.easing`. Without `states` the numbers are the `smooth` row (12 %, 3 px, 200 ms,
      `cubic-bezier(.2,.7,.3,1)`; press 20 %, 1 px, 100 ms, `ease-out`). Still rules
      (reduced motion, `never`) are as above: no lift, no shadow, no press movement, no
      transition, the tints kept; their press rules are as specific as the moving ones and
      come after them. The pointer lift and its shadow wait for a device that hovers
      (`@media (hover:hover)`), so a tap on a phone does not leave a card lifted; keyboard
      focus lifts on any device, and the press is outside the query. The still brightening
      waits for the same query (focus brightens on any device), so a tap leaves no card bright. Each number is clamped
      (tint 0–0.4, lift −12–24, shadow 0–48, duration 0–1000); an easing is kept only as a
      keyword, `cubic-bezier()` with both x in 0–1, or `steps()` of 1–999 (2 or more with
      `jump-none`), at most 64 characters, checked by length first and then by a pattern that
      reads each number once (`isEasing`, `utils/states.ts`); anything else falls back to the
      default, so a file cannot write CSS of its own. **Which press wins:** a link or card
      with a press of its own (`tap-press`, on it, on what it holds, or listening on it) is
      marked `gl-np` and plays only its own press: the default press (tint and movement)
      skips it; its default hover stays (a press is not a hover, below). Where presses of
      their own do not play (the still rules: `never`, reduced motion) the still default press
      is for every link, `gl-np` included, at the same specificity. A button with a hover of
      its own (`gl-ohb`) and no press of its own still takes the default press while moving
      (its hover tint stays its own). Exported CSS only:
      no script measures or moves anything. Acceptance
      (`packages/artboard/src/export/html/states.test.ts`): `without states the hovers keep
the default numbers`, `the style's numbers reach the hover and press rules`, `a press
outranks the hover`, `a press that does not move leaves a button still`, `reduced motion
keeps the tints and drops every movement`, `the still brightening waits for a device that
hovers, focus brightens everywhere`, `under never only the still rules are written`,
      `an easing that is not a timing function falls back`, `a long easing is refused at once`,
      `numbers out of range are clamped`, `a button with a hover of its own still takes the
default press`; `semantic.test.ts`: `a link with a press of its own
plays only its own press`.
    - **A press is not a hover** (QA scan 3, E1, 2026-11-03). A press (`tap-press`, the apps'
      buttons and tab bars) plays on pointer down only, so a link whose only effect is a press
      still gets its kind's default hover. A press on a box holding links to one place (a
      list row, a card) listens on that link, which is what a click there follows; a press
      group's member outside a link and not holding it (the band under an app header's logo)
      is not pressed by that link.
    - Acceptance (`packages/artboard/src/export/html/semantic.test.ts`): `a plain rounded
rectangle exports as a div with CSS and no SVG`, `a freeform shape keeps its SVG`, `a
straight line exports as a div where the canvas draws it`, `a frame's plain ground is CSS on
the frame and its element is left out`, `a gradient ground keeps the canvas's direction on a
wide box`, `the ground's entrance plays on the frame`, `a button's label link becomes the
frame's link`, `the button's hover effects listen on its link`, `a card with several texts
keeps its inner link`, `a button's label is centred in it`, `a button with no link is a
button element with the button hover`, `a card with one destination is clickable as a
whole`, `a frame with a hover of its own round one destination is clickable as a whole`, `a
frame's hover listens on the one link it holds`, `a button with a margin round its plate, or
in a frame of its own, is one link`, `a press on a card's link plays on the card`, `a frame
with nothing of its own to point at lets the pointer through to the link under it`, `a nav
link whose state shows no change on hover gets its kind's default`, `a link without a hover of its own gets its kind's default`, `a link
on a run of text gets the text-link hover, inline in its sentence`, `a link
with a hover of its own gets no default`, `a link with a hover of its own keeps a still hover
when motion is off`, `a press is not a hover: a pressed link keeps its default hover`, `a
press on a box holding one link plays on that link`, `a header's band is not pressed by the
logo link on it`, `no animation: a card brightens on hover instead of lifting`, `an external link opens a new tab without the
referrer`; E2E (`e2e/web/semantic-export.spec.ts`, Chromium): `editing a button's label and
ground colour exports one link that carries both, with no SVG`.
  - **Still when idle** (owner decision, 2026-11-02; docs/spec/motion/principles.md, 1.5): entrances,
    scroll effects and hovers play; once the page is still nothing keeps moving. A loop plays
    a few periods and rests (motion/principles.md, 1.5, Loops are bounded); on a website a loop starts
    when its element first comes into view. A long single pass (a 14 s Ken Burns) plays once
    and rests, with no pause toggle; the toggle is only written for motion that never ends.
    A picture's zoom moves the picture inside its frame, and a section's fading ground
    picture fades to the colour designed behind it (motion/effects.md, 2.4).
- **Present** (owner request, 2026-10-21; motion/camera-and-web.md §6.9). Present (the top bar,
  Ctrl/⌘+Alt+P, the canvas menu) on a website shows its HTML
  export full screen, and it behaves as the exported files do in a browser: it scrolls,
  plays scroll reveals and hovers (and whatever later runtime the export gains), and
  follows links between the site's pages. Decks and designs keep the page-by-page show.
  - **The same export.** The pages are the HTML export's own files
    (`exportHtmlFiles`, the function the zip is made from; no second renderer). Each page
    is turned into one self-contained document (`presentedExport`,
    `packages/artboard/src/export/html/present.ts`): its stylesheets inline, its
    pictures, clips and font files as data URLs, its scripts inline. The pages are the
    export's as the website plays them (`playedHtmlFiles`): with a fly-through's data and runtime
    ([fly-through.md](../fly-through.md), 5), its runtime from `js/fly-through-<kind>.js` inline
    and the files its data names (the stills) as data (owner report, 2026-11-27: the fly-through
    sites showed no backdrop and no motion); an interactive 3D model turns, its GLB a data
    URL however big, which the viewer reads in memory ([scene3d-embed.md](../scene3d-embed.md)). A file of
    64 KB or more (a clip, a large picture) is not inlined: the page names it by a token
    (`gladoffice-file:<n>:`) and goes to the frame with the file as a `Blob`
    (`PresentedExport.files`); the frame makes a `blob:` URL of its own for each token
    before it writes the page, so a site with big clips does not build and post a page
    of tens of megabytes (2026-10-22 motion review). Nothing is
    requested from the network: the document's pictures are already its own data
    (Library pictures are inlined when a template opens), and the fonts are the ones the
    export carries. Building the pages requests nothing either: each page is drawn
    from the pictures' and clips' own data, and only the drawn copy, which loads
    nothing, is pointed at the export's `assets/` files (a relative address on an
    element of the editor's own document would be fetched from the editor's server).
  - **The frame.** The page runs in a frame sandboxed to `allow-scripts` only (an opaque
    origin, so it cannot reach the editor, its storage or the user's files). The frame is
    our own static page, the content origin's `present` page
    (`apps/web/usercontent/present.html`; [architecture.md](../architecture.md), Outside
    content), which receives each page by `postMessage` from the editor alone, turns its
    inline scripts into `blob:` scripts (a module stays a module; a data script, such as a
    fly-through's `application/json`, stays as it is) and writes it. A `srcdoc` or `blob:` frame cannot be
    used: it inherits the app's CSP, which forbids inline scripts, and the export's pages
    need theirs. The page has its own CSP (`apps/web/config/usercontent.ts`): `default-src
'none'`, scripts only its own bootstrap (by hash) and `blob:`, styles inline, pictures,
    clips and fonts only `data:` and `blob:`, no connections, no forms, framed only by the
    app, `sandbox allow-scripts`.
  - **Reveal** (owner report and decision, 2026-11-27: white, then elements popping in and
    jumping). The wait spinner stays until the page is complete, and the page then shows at
    once, as it will stay: the frame is transparent until its page has loaded (scripts,
    pictures), its fonts are ready (no text paints in a fallback font that is seen) and the
    pictures in view are decoded (at most 4 s); then the frame dispatches
    `gladoffice-present-shown` in the page and tells the editor, which shows it. The first
    view's designed entrances play from that moment (`data-present` on the page: the
    runtime holds its first check until the event, motion.md 6.1), starting from their
    hidden start state; everything else is drawn and does not shift. Below the fold the
    scroll reveals play as they scroll in. Acceptance (Chromium
    `e2e/web/web-present.spec.ts`): `a presented website shows its first view complete at
once and nothing shifts after it shows`, `a presented website's fly-through is drawn and moves
with the scroll` (strip, road, model).
  - **Links.** A link to another page of the site opens that page in the frame, from its
    top, or at the element it names; a link to an element of the same page scrolls there
    (docs/spec/motion/build-batches.md, 9.11, In-page links). A web, mail or phone link opens in a new tab, as in the export and the slide show
    (`safeLinkUrl`); any other link goes nowhere (the frame never navigates itself).
  - **Apps** present the same way, as the clickable prototype: the screen the editor is on,
    in a phone-sized frame (the document's width and height), scaled to fit the window and
    centred on the editor's own backdrop (chrome tokens, light or dark); a link hotspot
    opens its screen. The screens keep their own colours in both themes.
  - **Controls** (owner decision, 2026-11-09). A row in the bottom inline-end corner
    (bottom right; bottom left in a right-to-left language, the order mirrored), always
    shown over the page: for a website **[light/dark] [full screen/window] [Exit]**, Exit
    last; an app has Exit only. Each is a round button on the scrim tokens with a tooltip,
    an aria-label, a pointer cursor and a visible focus ring.
    - **Light and dark.** Shown when the website has two colour schemes (the editor's
      scheme, `editor.loadScheme()`, the one the export writes; see Light and dark colours):
      the button switches the presented page between its light and dark look without
      reloading it, by setting `data-theme` on the page's root (the frame page does it on
      the editor's `gladoffice-present-theme` message). It starts as the page does, on the
      system's scheme as the frame sees it (the frame's ready message says which), shows a
      moon in light and a sun in dark, and keeps the chosen look on every page a link opens
      (the page message carries it). The page's own light/dark toggle is left out of the
      presented page, since this button does its job (owner decision, 2026-11-09;
      `a presented page leaves out the page's own light/dark toggle`); a downloaded single
      HTML file keeps it. The document never changes. A website without
      a scheme has one look and no button.
    - **Full screen and window.** Present starts full screen, as before: the browser's
      Fullscreen API on the Present layer (where the browser grants none, the layer still
      fills the window). The button's other state, **window**, leaves the browser's full
      screen and shows the site in a frame centred in the window above the controls row,
      1280 × 800 to start (at most what fits), on the editor's backdrop, with a visible
      border. Its right edge, its bottom edge and the bottom-right corner are drag handles
      (cursor `ew-resize`, `ns-resize`, `nwse-resize`); the frame stays centred, so an edge
      changes the size by twice its travel and follows the pointer, as the editor's preview
      handles do. The width and height stay from 320 px up to what fits in the window. The
      two edges are focusable sliders (arrows step 10 px, Shift 100 px, Home and End the
      limits); the corner is the pointer's alone. The current size ("1280 × 800") shows
      in the controls row while windowed. The page inside sees the frame's size as its
      viewport, so its breakpoints apply. The same button goes back to full screen. Below
      640 px of window width the window button is hidden and Present is full screen. Esc
      leaves Present in both states; in full screen the browser takes the first Esc to
      leave its full screen, and that ends Present too, as before (leaving full screen
      with the window button does not).
  - **Starting and leaving.** It starts on the page the editor is on, with the keyboard in
    the page (arrows, Page Down and Space scroll it). Esc (in the page or full screen's own
    Esc) or the Exit presentation button in the bottom-right corner leaves; the editor then shows the
    page last shown, as PowerPoint's slide show does (the page it was on when no link was
    followed). Building waits for the export's fonts and charts; when
    that takes longer than 200 ms the spinner shows (an opacity animation with a 200 ms
    delay, so it appears even while the pages render on the main thread). A build that fails leaves Present
    with "Export failed: …".
  - Acceptance:
    - Unit (`packages/artboard/src/export/html/present.test.ts`): `a presented page is the
exported page with its stylesheets, fonts and pictures inline`, `a presented page keeps
the export's scripts and names no file`, `presented pages are the export's files, page
by page, for a website and an app`, `building the pages asks the editor's own address
for no file`, `a file the export does not have is no page`.
    - Unit (`packages/artboard/src/components/dialogs/WebPresent.test.ts`): `presenting a
website starts on the current page and Esc in the page leaves on the same page`, `a
link to another page opens it and a web link opens a new tab`, `leaving selects the
page last shown`, `an app is shown
phone-sized, centred and scaled to fit`, `the spinner shows only when building takes
longer than 200 ms`, `a failed build leaves Present and says so`, `Esc on the exit
button leaves too`, `the controls are theme, full screen and exit, in that order`, `the
theme button switches the page's look without reloading and keeps it on the next page`,
      `a website without two schemes has no theme button`, `the window button leaves full
screen without leaving Present`, `the window's edges resize it by drag and by arrow keys
within its limits`, `a phone-width window has no window button`.
    - Unit (`apps/web/tests/usercontent.test.ts`): `the present frame runs only its
own bootstrap and blob scripts and loads nothing`.
    - E2E (`e2e/web/web-present.spec.ts`): `presenting a website shows its exported HTML
full screen and Esc leaves` (it also switches light and dark and resizes in a window),
      `presenting an app shows its clickable prototype phone-sized`.
- **Acceptance:**
  - `web design exports a zip with index.html and assets`
  - `semantic export opens the generated code in Code & Text (mocked provider)`
  - `AI failures in Generate semantic code are told in the UI language, never the
provider’s text`

### Auto layout and breakpoints (websites)

The editor side of [auto-layout.md](../auto-layout.md), which defines the model, the layout
engine and the export; this section only says what the editor shows and writes. Offered
in documents of kind `site` and `app`. Code: `packages/artboard/src/components/responsive/`.

- **Apps.** The switch offers **Small phone** (360 × 780), **Phone** (390 × 844), **Large
  phone** (430 × 932) and **Tablet** (768 × 1024). The stored design is the phone: below
  600 px edits write it, from 600 px they write the `tablet` override
  (`breakpointAt(width, 'app')`, auto-layout.md › Apps); the canvas resolves with
  `kind: 'app'` and the frame's height as `viewportHeight`. The Layout popover and
  constraints work as for websites; its texts say "from 600 px" and **Reset to the phone
  design**. Make page responsive is websites only.

- **Width preview.** The top bar of a website has a switch **Fit to screen / Desktop /
  Laptop / Tablet / Phone** (the browser window's own width × height, kept within the
  preview's 320–1920 × 320–2400, so the page is laid out as it would be on the user's screen
  (owner decision, 2026-11-09; `a website's switch starts with the window's own size`); the
  document's width × 900, 1024 × 768, 768 × 1024, 390 × 844) and shows the
  preview's width (and height) in px; a button is pressed while the preview is its width. A
  switch button changes only the preview's size: the zoom stays as it is and the page stays
  centred (owner request, 2026-11-24). The width and the height are small text fields ("Preview
  width", "Preview height", the numbers alone until hovered or focused): Enter or leaving
  the field applies the typed number, clamped to 320–1920 and 320–2400 px; Escape, or no
  number, restores the shown value. At the
  document's width the canvas draws the stored geometry, as before. At any other width it
  draws `resolveLayout(page, width)` (PageRenderer `boxes`): the page is that wide and as
  tall as the layout. A handle on the page's right edge (`role="slider"`, "Preview width")
  drags the width between 320 and 1920 px; Left and Right step 10 px (Shift: 100), Home
  and End go to 320 and 1920, a double-click or Enter returns to the document's width. A
  second handle (`role="slider"`, "Preview height"), as thick and coloured as the width
  handle but short (32 px) and horizontal, sits outside the frame on its left, centred on
  the viewport's bottom edge (owner request, 2026-11-24), and sets the viewport's height
  (320–2400 px); Down and Up step 10 px (Shift: 100), Home and End go to the ends, a
  double-click or Enter returns to the design height (the height of the switch's preset at
  the document's width: 900 for a website, the app's phone height for an app). With a
  height, the frame outlines one screen and dims the page below it; a preset sets both. The
  preview width is the editor's view, not the document's: it is not saved, not undone and
  goes back to the document's width when another document opens. The switch shows the
  breakpoint the width falls in (≥ 1024 desktop, ≥ 640 tablet, else phone). In a window
  narrower than 640 px the switch is hidden, because the top bar has no room beside File,
  Undo, Present and Export; the width handle stays (`web fits a phone and its File menu
opens inside the window`).
- **Selection at another width.** Outlines follow the resolved boxes; there are no resize
  or rotate handles and a drag does not move anything (an element's place there is the
  layout's), except a drag of an element in auto layout, which reorders it (Drag to
  reorder, below). Geometry is changed with the Layout and Position fields, which write the
  breakpoint's override (below). Text heights measured by the canvas at a preview width
  feed the preview's layout and never the stored design.
- **Menus.** A group collapsed into a menu at the preview width (`Resolved.menu`,
  auto-layout.md › Nav) is drawn as a burger in its 44 px button, in the colour of its
  first text. A click (or Enter) previews the open menu below it: its texts as a list on
  the page's background; another click closes it. The open menu is the editor's view,
  never saved. In the Layout popover at tablet or phone, **Collapse into a menu** (an
  auto-layout group) writes `collapse` (off where nothing above collapses it removes it).
- **Make page responsive.** With nothing selected, a website page without auto layout at
  the desktop width shows **Make page responsive**: the converter (`convertPage`,
  auto-layout.md › Converter) turns the page into auto layout, one undo step. A page it
  cannot relay out within 2 px of its design stays as it is, and a message says so ("This
  page could not be converted without moving its design.").
- **Layout popover.** The context toolbar of a website has **Layout** (next to Position)
  for one selected element. Its parts:
  - **Auto layout** (a group): on/off. Turning it on converts the group with the converter
    (`convertGroup(group, measure, { rtl })`, auto-layout.md › Converter); the stored
    geometry is then relaid at the document's width, one undo step. Turning it off is
    **Remove auto layout** (Layout frames, below): Fix positions, every child kept where it
    is drawn at every width. On: **Direction** (row, column),
    **Gap**, **Padding** (one value, or per side with the per-side toggle), **Wrap** (rows),
    **Alignment**: a 3 × 3 grid (`role="radiogroup"`, arrows move, the main axis across
    for a row and down for a column) setting `justify` and `align`, and **Space
    between** and **Stretch** toggles (`justify: space-between`, `align: stretch`).
  - **Sizing** (an element whose parent, group or page, has auto layout): **Width** and
    **Height**, each Fixed, Fill or Hug (Hug for text and groups only), and Ratio for the
    height of a picture, a shape or a group. **Ignore auto layout** makes it `absolute`.
  - **Constraints** (an absolute element: the parent has no auto layout, or the element
    is `absolute`): horizontal Left, Right, Left and right, Center, Scale; vertical Top,
    Bottom, Top and bottom, Center, Scale.
  - At tablet or phone also **Text** (font size and alignment of a text box) and **This
    breakpoint**: **Hide on tablet/phone**, **Move earlier / Move later** among its
    auto-layout siblings, and **Reset to desktop** (at phone: **Reset to tablet**), which
    removes the element's whole override at this breakpoint.
- **Fixed when scrolling** (any element, every width): Off, **Top**, **Bottom**, **In
  place**, as Figma's "Fix position when scrolling", for top bars, tab bars and floating
  buttons. They write `layout.pin` (`top`, `bottom`, `stay`;
  auto-layout.md), for websites and apps alike. Like any `layout` field it is overridden per
  breakpoint.
- **Mobile patterns** (auto-layout.md › Mobile patterns), in the Layout popover at tablet
  or phone, each an override of that breakpoint: **Swipe row** (a row: `autoLayout.swipe`),
  **Accordion** (a column: `accordion`), **Crop ratio** of a picture (Original, 4:5, 1:1,
  16:9: `layout.ratio`) and **Set focal point**: the next click on the picture sets its crop
  pan (`cropX`, `cropY`, shared by every width) so that the point clicked stays in view in
  any crop (`focalFromClick`), Esc cancels; **Line height** of a text (`lineHeight`); at
  phone, **Sticky call to action** on an element with a link (the page's
  `responsive.phone.ctaBar`). Picture first and quiet decoration are Move earlier and Hide.
- **Editing at a breakpoint.** At a desktop width the panel writes the element's own
  fields; after any document change the page is relaid at the document's width (only boxes
  that moved change, in the same undo step as the change). At tablet or phone every
  write goes through `setOverride(el, bp, patch)` (auto-layout fields as `autoLayout`,
  sizing and constraints as `layout`, Position's X/Y/W/H as `x`/`y`/`width`/`height`,
  `fontSize`, `align`, `hidden`, `order`), one undo step each; turning auto layout on or
  off is desktop only ("Turn auto layout on or off at the design width."). A control whose value this breakpoint overrides shows a dot
  (`data-overridden`, the brand tint) and a reset button ("Reset {name}") that removes just
  that field. Other formatting (colours, fonts, effects) is shared by every width.
- **Order.** Moving an element earlier or later at tablet or phone writes `order` for the
  siblings whose place changed, and drops an `order` equal to what is inherited (the
  array index, or tablet's for phone). At desktop it moves the element in its group's
  list (layer order).
- **Drag to reorder** (owner, 2026-11-01; as in Figma). A drag of one selected element
  that its parent (a group or the page) lays out at the previewed width moves it within
  the flow instead of moving its box (`components/canvas/flowDrag.ts`):
  - While dragging, the element is drawn following the pointer (translucent) and an
    **insertion line** (2 px, the brand colour, `data-flow-insert`) shows where it will
    land: in a column, a horizontal line across the content box between the two children
    the pointer falls between (in the middle of their gap); in a row, a vertical line from
    the top to the bottom of the line of children; in a wrapping row, in the line under the
    pointer (the nearest line above or below it); before the first or after the last child,
    half a gap (at least 2 px) outside it. A right-to-left row runs right to left.
    Children hidden at that width, absolute ones and the dragged one are skipped
    (`dropTarget`).
  - **Drop** moves it to that place, one undo step: at desktop in its group's list (the
    layer order, as Move earlier / Move later), at tablet or phone as that breakpoint's
    `order` (Order, below). A drop on its own place, or a click without a drag, changes
    nothing.
  - **Out of the frame** (desktop only): a drop with the pointer outside its parent
    group's box takes it out of the group into the group's parent: into that parent's flow
    at the insertion line when it lays out its children, else as an absolute child at the
    drop point (its box where it was drawn when dropped). Its flow fields (margin, grow,
    absolute, the breakpoints' `order`) go; everything else stays. At tablet or phone the
    line stays inside the frame (a structural change is desktop only, as turning auto
    layout on and off).
  - **Ctrl/⌘ held at the drop** (Figma's modifier for "do not drop into auto layout")
    places it absolute in its frame where it was dropped (**Ignore auto layout** on, its
    box at the drop point; at tablet or phone written as that breakpoint's override,
    `layout.absolute` with `x`/`y`); no insertion line is shown while it is held, and
    snapping is off as for any Ctrl/⌘ drag. Alt still duplicates (the copies move freely).
    A child already absolute drags freely, as any element (desktop).
  - Several selected elements move as before (an auto-layout parent puts them back).
- **Layout frames** (owner, 2026-11-01; UI only, no data change). A group with
  `autoLayout` is a **Layout frame**; a group without one stays a **Group**.
  - **Names.** The context toolbar starts with the selected group's kind ("Layout frame"
    or "Group", `data-selection-kind`), and the canvas context menu of one group starts
    with it as a heading. (The Layers panel shows the frame's own icon.)
  - **Background.** A layout frame with a clear **ground** shows its ground's look in the
    toolbar, after the kind: **Fill** (a shape: colour or gradient, as a shape's fill),
    **Corner radius** (a rectangle or rounded rectangle: px, written as `rect` at 0 and as
    `rounded-rect` with its adjust value otherwise; a picture: its `radius`), **Border**
    (colour and width: a shape's `stroke`/`strokeWidth`, a picture's
    `borderColor`/`borderWidth`) and, for a picture ground, **Replace image**. Each edit
    writes the ground, one undo step (a colour drag as one gesture). The ground
    (`groundOf`, `components/responsive/frame.ts`) is the frame's child that is a shape or a
    picture, shown, taken out of the flow (`layout.absolute`), covering the frame's whole
    stored box (within 1 px) and painted behind every child in the flow; with none, or
    more than one, the frame has no clear ground and shows no Background controls.
  - **Remove auto layout** (the toolbar, the context menu and the Layout popover's
    switch, desktop only): `fixPositions` (Group and ungroup, above): the frame becomes a
    plain group and every child stays where it is drawn at every width, one undo step.
  - **Add auto layout** (a plain group in a website or an app, desktop: the toolbar and
    the context menu, as the Layout popover's switch and Shift+A): the converter turns it
    into a layout frame, nothing moving.
  - **Ungroup** on a layout frame is labelled **Ungroup (keeps positions)**, with the
    tooltip "Fixes the laid-out positions first, so nothing moves". On a menu or an
    accordion (a group that collapses into a menu or shows as an accordion at a breakpoint,
    or one inside it), Ungroup and Remove auto layout are disabled with the tooltip "A menu
    or an accordion keeps its group and auto layout" (they did nothing).
  - **Editing text in place** inside a layout frame resizes the frame as you type: each
    measured height of the text is relaid at once (a hugging frame and its parents grow
    and shrink, the siblings below move), without an undo step of its own.
- **Keys.** Shift+A adds auto layout to the selection: one group is converted; several
  elements are grouped first, in the same undo step. With one element inside auto layout
  selected, the arrow keys move it earlier (Left, Up) or later (Right, Down) instead of
  nudging it. On a right-to-left page Left and Right change places, as its rows run to the left
  (`on a right-to-left page the left arrow moves a child later, the way the row runs`).
- **Bundles.** The Layout popover and the width switch load when first shown (dynamic
  imports); nothing is added to the initial JavaScript.
- **Acceptance** (`packages/artboard/src/components/responsive/ops.test.ts`): `a desktop
change writes the element's own fields`, `a tablet change writes only the changed fields
through setOverride`, `resetting a field removes just that override`, `resetting an
element removes its whole override at the breakpoint`, `hiding at a breakpoint writes
hidden into its override`, `reordering at a breakpoint writes order for the moved
siblings only`, `reordering at desktop moves the element in its group`, `turning auto
layout on converts the group: its row stays a row at desktop`, `a stack of children
becomes a column`, `turning auto
layout off keeps the stored boxes`, `relayout after a change leaves untouched elements
as they were`, `overridden fields are listed per breakpoint`, `a page's own auto layout is
written like an element's`, `pinning is a layout field, overridable per breakpoint`, `a sticky call to action is the
page's phone override`, `swipe, accordion and line height are written at a breakpoint
only`, `a click on a picture sets its focal point`; (`preview.test.ts`)
  `the preview width clamps to 320–1920 and names its breakpoint`, `the design height is the
preset's at the document's width`, `a switch button keeps the zoom`, `an app offers its phone
sizes and a tablet, whose override starts at 600 px`, `is offered for websites and apps
only`; (`WidthSwitch.test.ts`) `the size fields apply a typed width and height, clamped`,
  `Escape restores the size fields`; (`page-actions.test.ts`) `the height handle drags, steps,
clamps and goes back to the design height`, `the height handle sits left of the frame at the
viewport's bottom edge`; E2E (`e2e/web/responsive-editor.spec.ts`, one browser): `the width switch previews
a website at tablet and phone` (with the burger opening its menu), `the width switch keeps the
zoom and its size fields set the preview`, `the height handle sets and restores the viewport
height`, `fit viewport fits the screen and fit width & height the whole page`, `an app offers its
phone sizes and a tablet`; (`components/canvas/flowDrag.test.ts`) `a column's insertion
line sits in the gap between the children the pointer falls between`, `a row's insertion
line spans the row's height`, `a wrapping row picks the line under the pointer`, `a
right-to-left row counts from the right`, `hidden, absolute and dragged children are
skipped`, `before the first and after the last child the line sits half a gap outside`;
  (`components/responsive/ops.test.ts`) `dropping at an index reorders at desktop and writes
order at a breakpoint`, `a drop on its own place changes nothing`, `ignoring auto layout
places the child absolute at the drop point`, `moving out of a frame goes into the parent's
flow or absolute at the drop point`; (`components/responsive/frame.test.ts`) `the ground is
the one absolute shape or picture covering the frame behind the flow`, `no ground when
none or two cover the frame`, `corner radius is written as rect or rounded-rect`,
  `editing the ground through the frame writes the ground in one step`; E2E
  (`e2e/web/layout-frames.spec.ts`, Chromium): `dragging a card to the first place in a row
shows the insertion line and reorders`, `a layout frame's background is edited through the
frame`, `remove auto layout keeps every child in place`, `editing text in a layout frame
grows the frame as you type`.

### Website settings

Audit J5 and TODO (owner, 2026-11-10): an exported website names itself to browsers,
search engines and link previews. Alpha (owner decision, 2026-11-19);
no feature switch: the entry is one File menu item of website
documents, and its dialog and the share picture's renderer load only when used.

- **Model:** `ArtboardDocument.site` (`site/settings.ts`, `SiteSettings`): `title` (at most
  120 characters; absent: the document's name), `description` (at most 300), `shareImage`
  (a data URL; absent: the first page), `favicon` (a data URL: PNG, SVG, ICO, WebP, JPEG
  or GIF), `lang` (a BCP 47 tag; absent: detected from the text) and `url`, the site
  address (owner, 2026-11-19): an `https:` or `http:` address with no user name,
  password, query or fragment, kept as its origin and path ending in one slash
  (`https://example.com` → `https://example.com/`; a folder such as
  `https://example.com/bakery/` is allowed). Spaces are collapsed; a malformed field is
  dropped when the file opens; no keywords or analytics. `standardPages` holds the two
  switches of Standard pages (below): `{article?: true, lists?: true}`, absent: both off.
- **File › Website settings…** (website documents only) opens a dialog with Site title (the
  document's name as its placeholder), Site address (refused with a note under the field
  when it is not one), Description, Share picture (First page, or a picture
  chosen from a file or the selected picture element, with Remove), Favicon (a file, with
  Remove), Language (Automatic, then the interface languages by name) and Standard pages
  (owner decision, 2026-11-27): the two switches Article & text pages and List pages (blog,
  categories, tags), both off for a new document. Save is one undo step; Cancel and Esc leave
  the document as it was.
- **Export:** every page of a website's HTML export writes `<title>` as "<page> – <site
  title>" (the site title alone where the page has no name or the same one), `<html
lang>` (and `dir` from it), `<meta name="description">`, `og:type` `website`,
  `og:title`, `og:description`, `og:image`, `twitter:card` (`summary_large_image` with a
  picture, else `summary`) and `<link rel="icon">`. The pictures are files beside the pages
  (`share.<ext>`, `favicon.<ext>`), except an SVG, which is never a file of the site
  (opened by its address it would run its own script in the site's origin): an SVG
  favicon stays a data URL in its link, and an SVG share picture gives no `og:image`
  (`an SVG favicon or share picture is never a file of the exported site`). Without a site address they are named relatively, and
  there is no `og:url` or canonical link. With one, `og:image` and the favicon link are
  absolute (the address plus the file), and every page adds `og:url` and `<link
rel="canonical">` with its own absolute address (the home page: the site address
  itself; another page: the address plus its file name). The default share
  picture is the first shown page's top at 1200 × 630 as a JPEG, drawn when the site is
  exported (not when presented); where it cannot be drawn there is no `og:image`. Decks,
  designs, apps and videos export none of these tags.
- **Agent:** `setSiteSettings {title?, description?, shareImage?, favicon?, lang?, url?,
standardPages?}` (the document group; pictures as `setImageFill` takes them: a data URL or an image
  element's picture; null clears a field; a language that is not a tag, or an address that
  is not one, is refused). It is taken on any
  document; only a website's export writes it.
- **Acceptance:** `cleanSite keeps well-formed settings and drops the rest`, `a site
address is an http(s) address that ends in a slash`, `with a site address the head links
are absolute, with og:url and a canonical link`,
  `setSiteSettings writes the settings and refuses a malformed language`, `site settings
survive a .glad round trip`, `the exported site carries its title, description, share
picture, favicon and language`; E2E `e2e/web/design-site-settings.spec.ts` (`Website
settings are saved with the website and written into its export`: the site address
  refused, then set, and the exported zip's home page with an absolute `og:image`).

### Form submission

Owner decision (2026-11-18): forms in exported websites send to an address the user sets;
there is no default service and no built-in endpoint of anyone else. Part of Website settings
(same model, dialog and op; branch `beta/design-site-forms` on `beta/design-site-seo`).

- **Model:** `site.form` (`SiteForm`): `action`, an absolute `https:` or `http:` address
  (no user name or password in it) or a `mailto:` address with an `@`, and `method` `post`
  (default) or `get`; a `mailto:` address always posts, as `text/plain`. Anything else is
  dropped when the file opens and refused by the op.
- **Dialog:** Website settings has **Send forms to** (the address) and a POST/GET choice
  (off for `mailto:` and while the address is empty), with the note "Without an address the
  forms send nothing"; Save refuses an address that is not one and says so under the field.
- **Export (websites):** with an address, every page with form controls gets one
  `<form id="gladoffice-form" action method>` (and `enctype="text/plain"` for `mailto:`),
  every control joins it through its `form` attribute, and a button control becomes
  `type="submit"`. In a single HTML file, where every page's ids are renamed, the controls'
  `form` attributes follow their page's form (`a single HTML site's form controls still
belong to their page's form`). Without an address nothing changes: the button stays `type="button"`, so
  pressing it sends nothing. Every page's head carries a CSP `<meta>` for `form-action`
  (owner decision, 2026-11-19): with an address, `'self' https:` (the post and the
  redirects form services make after it, to any https page), plus the address's own origin
  when it is http and `mailto:` for a mail address; without one, `'none'`, as before.
- **In the app nothing is sent:** the canvas draws controls inert, Present shows the export
  in a frame sandboxed without `allow-forms`, and the app's own CSP has `form-action 'none'`
  (AGENTS.md, no third-party requests).
- **Agent:** `setSiteSettings {form: {action, method?} | null}`.
- **Dead ends** (trial 2026-12-11: a form with no address and a button to nowhere were
  exported without a word). `design check` (the critic, in the app as in the CLI) and the
  CLI's HTML export of a website warn, per page: `form_unsent` (check `form-unsent`) for
  form controls while the site has no form address ("the form has nowhere to send"; a
  calculator, a page whose controls are all number inputs beside a calculated result, is
  meant to compute, not to send, so it is no dead end; a single field with no button still
  sends with Enter once an address is set, so it is one), and
  `cta_no_target` (check `cta-no-target`) for a button (role `cta`) with no link of its own,
  in it or around it, which exports as a button that does nothing. A button links to a
  section of its own page with `{page, element}` and exports as `<a href="#…">`
  (`agent/site-dead-ends.test.ts`: `a website's form with no address and a button with
no target are dead ends, named by design check and the export`, `a calculator is no
dead end, but signup controls beside it are`).
- **Acceptance** (`packages/artboard/src/site/forms.test.ts`): `a form address is an https,
http or mailto: address` (with the CSP each one gives), `the exported forms send to the address set in the site
settings`, `without an address the exported forms send nothing`; E2E
  `e2e/web/design-site-forms.spec.ts` (`Website settings set where the forms send`).

## Standard pages

Owner decisions, 2026-11-27 (Alpha): every website template can produce a fixed set of
standard pages, unified in layout. Vocabulary, fields and the validator are in
[../template-semantics.md](../template-semantics.md) (Semantic websites); the exported markup
is in Semantic HTML export, below.

### The standard page set

| Page                                   | Source                                                                              | Every template can produce it                          |
| -------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Home                                   | designed (`home`)                                                                   | yes, its first page                                    |
| About, Services, Events, Work, Contact | designed, as the template has them                                                  | only the ones it has (3–4 per template); not generated |
| Article & text page                    | the template's `article` page, else generated (Article & text page, below)          | yes, when the switch is on                             |
| Post list, Category, Tag               | the template's `archive` page, else generated (List, category and tag pages, below) | yes, when the switch is on                             |
| 404                                    | the text page layout with a fixed, translated message and a link home               | yes, with Article & text pages                         |
| Search                                 | not planned: a static site has no search without a script or a service              | no                                                     |

Two standard page types:

- **Article & text page** (`article`): one type, one shared layout, one switch. A _post_ (a
  page with `post` metadata) shows its date, author, category, tags and previous and next
  links and belongs to the post collection; a _text page_ (About us, Imprint, Privacy, Terms, 404) is the same layout without that metadata.
- **List pages** (`archive`): the post list (paged) and one view per category and per tag. A
  taxonomy page is the list page filtered and titled ("Category: Workshops"). No other
  taxonomy (author, year) and no search page.

Generated pages take from the template: the header and footer bands of the home page (with
the active state on no link; a header drawn inside the hero only when it has a ground of its own:
`a header inside the hero is copied when it has a ground of its own`), the page background and
colour scheme of the first inner page,
and the role styles (Role styles, below).

Every website template's footer holds a "Made with GladOffice" text linking to
`https://gladoffice.com/` (owner decision, 2026-12-08; template-semantics.md, Footer credit). It is
ordinary content: the user edits or deletes it, and no save, export or generated page adds it
back (a generated page copies the home page's footer as it is).

### Switches, generated pages and conversion

- **Off by default.** Many users want a landing page only. The document option
  `site.standardPages` turns each type on: **Article & text pages** and **List pages (blog,
  categories, tags)**, both off for a new document. A template's own `article` or `archive`
  page is an ordinary page and shows regardless of the switches. A website begun under "New website"
  on the Website content page has both on and its project, Astro or Hugo, set for Publish
  (`DesignBlank.project`; [../site-content.md](../site-content.md), 1); test: `a new website with a
project has its standard pages on and the project set` (`packages/artboard/src/open-design.test.ts`).
- **Template-defined wins.** A template with a page of role `article` (or `archive`, or
  `not-found`) uses that page's design for every page of that type; nothing is generated for
  it. A `not-found` page is exported as `404.html` whatever the switches. Otherwise the
  editor generates the page from rules (below).
- **Shown in the editor, generated.** A standard page that is on appears in the Pages list
  marked **Auto-generated**; it is drawn from the template's design and sample content and
  cannot be edited in place. **Convert to ordinary page** turns it into a normal page (role
  `article` or `archive`), which the user then edits; from then on it is the template-defined
  page of its type and wins over generation.
- **Taxonomy pages follow the same rule.** They only have real content where there are
  posts, so in the editor they are a design preview with sample posts; the Astro project
  export generates the real list, category and tag pages from the user's posts; the static
  HTML export writes list and taxonomy pages only when List pages is on **and** the document
  has posts.
- **No Blog link in the designed header.** When List pages is on, the footer's links of the
  generated pages include a link to the list page, beside and like the footer's last link, else in
  the colour of its last text (`the footer's link to the list page reads on the footer`); the
  designed header is not changed (the user adds a header link if they want one).
- **Exports include only the pages that are on** (Semantic HTML export, below).

### The Pages panel and File menu

- **File › Website settings** has the two switches (Website settings, above).
- **Pages panel:** a **Standard pages** block at the bottom mirrors the two switches, listing
  Article & text pages and List pages with a toggle each. Pages that are on appear in the list
  marked Auto-generated, with Convert to ordinary page. **New article** is in the Pages panel's
  add menu (Posts, below). The block and the add menu's chevron are drawn for a website only
  (never in a design, a deck or a video, even after a website has loaded them), and command
  search lists them: `pages.standard.article` and `pages.standard.lists` (the toggles, which Run
  clicks) and `pages.Add page menu` (the chevron, a menu button: found, not run).
- **No role editing in Alpha** except **Alt text** on a selected picture and the post fields
  (date, author, category, tags, excerpt, draft) on a post page (template-semantics.md,
  Semantic websites, How roles are set).
- **Agent:** `setSiteSettings {standardPages: {article?, lists?}}` (Website settings, above).

### Role styles

`roleStyles(doc)` (`packages/artboard/src/site/role-styles.ts`) reads the template once and
returns:

```ts
{
  text: { [textRole]: { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing,
                        color, italic, textTransform?, tablet?, phone? } },
  button?: { fill, radius, paddingX, paddingY, borderColor?, borderWidth? },
  picture?: { radius, borderColor?, borderWidth?, shadow? },
  background,
  section: { padding, gap },
}
```

- Each role is read from the first inner page, else the later pages, home last; the most
  common value wins. `tablet` and `phone` are the font sizes at those breakpoints. `button` is
  the ground of a frame holding a `cta`; for `tag` the chip is a `label` on a ground, else the
  secondary button; `picture` is the frame of a `picture`; `section` is a band's padding and
  gap.
- The dark scheme is read by passing the page converted with `pageInScheme`.
- One pure function, used by the generators below and by the Astro prose CSS (Astro project:
  standard pages), so the two never drift.

### Article & text page

An auto-layout page: the header band (copied from home), an `article` band (eyebrow =
category, `title`, a meta line with `date` and `author`, the lead picture with the template's
picture treatment), a body column (680–760 px, about 70 characters at the body size,
centred) with sample `heading`, `body`, `list`, `quote` and a captioned `figure`, a tag row,
previous and next links, and the footer band. A text page hides the meta, the tags and the
previous and next links. The sample text is a fixed set of strings in the document's language
(translated as UI strings); the generic "Lorem" is not used.

### List, category and tag pages

The header, a title band ("Journal" or the category or tag name, in the title style), a row
of category chips, a `posts` collection, pagination links and the footer. The card design is
taken from the template when it has a collection whose items hold a picture and a heading (the
donor: the one with the most such items, preferring ones with a `date`), else built from the
role styles. Sample posts: three, with the template's own pictures.

### Posts

A post is an `article` page with `post` metadata `{date, author?, category?, tags?, excerpt?,
draft?}`, made by **New article** (Pages panel add menu): an ordinary page with the article layout and
its sample content to replace, dated today. The post collection is
`postsOf(doc)` (`packages/artboard/src/site/posts.ts`): every page with `post`, drafts left
out, newest first; categories and tags are those its posts name (`taxonomiesOf`).

**An article's address is its own** (decision 2026-12-31; `site/post-names.ts`). `post.slug` is the address
`blog/<slug>/` and the name of its Markdown file in an Astro project, by which a repository knows the
article (publish-site.md, 7).

- It is set once, at the first export as HTML or Astro or the first publish, and kept in the document:
  no undo step, and undoing an edit does not take it back. A draft or hidden article gets it when it
  first goes out. Renaming the page, a new title, another order and a translation leave it as it is.
- It comes from the article's title (`postName`), in the title's own script: a Chinese title gives a Chinese address, as a
  reader and the person who edits the repository can read it. Latin accents are dropped (`Café` gives
  `cafe`). Two articles of one title, or one without a usable title: a part of the page's id follows
  (`bread-k3x9ab`, `article-k3x9ab`), never a number counted along the pages.
- `slug: ''` marks an article that has none yet: New article, a page the assistant makes a post, and every
  copy (duplicate, paste, another document). An article cut and pasted in its website keeps its own.
- A document from before the field has no `slug`: at its next export each article takes the address it had
  until then, from the page's name and order, so a website on the web keeps its addresses.
- Other scripts on the web: git and GitHub keep such names as they are; Astro builds them (tested in the
  real build), a feed's links are percent-encoded, and Cloudflare looks a file up by the decoded address
  under the plain name both Wrangler and `publishToCloudflare` send.
- The assistant, the CLI and MCP read `post.slug` and set it with `setPage` like the other fields; without it
  the article keeps the one it has. `publish` writes it into the file first; `convert` changes no input
  file, so its names are only kept once the design was exported in the app or published.
- Acceptance (`site/post-names.test.ts`): `a new article before one edited in the repository is published
beside it`, `an article deleted in the repository does not come back under a new one`, `deleting an
article in the document leaves the ones after it`, `an address is made of the letters of its title`,
  `the address stays when the title, the name or the order changes`, `a document from before the field
keeps the addresses its site has`, `a copy of an article gets an address of its own, a cut and pasted
one keeps its`, `an address from outside is a plain name, and two of one name become two`;
  `publishing gives an article its address, and undoing an edit leaves it` (`publish/github.test.ts`),
  `an article is found at the address of its title in any script` (`export/html/astro-build.test.ts`),
  `an article gets its address in the file and keeps it` (`packages/cli/tests/publish.test.ts`).

### Acceptance

`standard pages are off by default and on per switch`, `a template's own article page wins
over the generated one`, `convert to ordinary page keeps the generated look and makes it
editable`, `list and taxonomy pages are exported only with posts`, `the footer of a generated
page links to the list page when List pages is on`, `the post collection is the article pages
with post metadata, newest first, no drafts` (`packages/artboard/src/site/role-styles.test.ts`),
`reads each role from the first inner page, the most common value winning` (the same file).

### In the editor and the export

- **How generated pages are made** (`site/generate.ts`, loaded only when a switch is on, a
  post is written or New article is used): an auto-layout page of the document's width built
  from `roleStyles(doc)` and `articleLayout(styles, width)` (`site/article-layout.ts`: the
  body column, the spacing, which role style each part takes, with fallbacks). The Astro
  export's prose CSS reads the same `articleLayout`. The sample texts are UI strings in the
  document's language (`site/standard-strings.ts`, `textIn`). The editor shows **Article** (a
  sample post), **Page not found** (while Article & text pages is on) and **Blog** (the list
  design; category and tag pages are the same design, so only Blog is shown).
- **In memory only.** A generated page carries the in-memory field `generated` (its path:
  `article`, `404`, `blog`; in the export also `blog/2`, `category/<slug>`, `tag/<slug>`) and
  a plain id; `.glad` files never hold one (the document as saved, `documentNow`, leaves them out) and opening a file
  makes them again from its switches. They are made again, without an undo step, when the
  document opens, when a switch changes (inside that step) and when one is shown, so they
  follow the template's header, footer and styles. They always come after the designed pages.
- **Read-only.** An edit that would change only a generated page is refused, with a toast
  "Auto-generated page" and the action **Convert to ordinary page**; a change to the whole
  document (a colour scheme, a style) leaves them as they are and they follow it when made
  again. Their thumbnails have no Duplicate or Delete and are not dragged; their context menu
  holds only Convert to ordinary page.
- **Convert to ordinary page** is one undo step: the page keeps its look, gets an ordinary id
  (its elements keep theirs) and role `article` (a converted Article is a post with its sample
  metadata), `archive` or `not-found` (a converted Page not found, which the export writes as
  `404.html`).
- **New article** (the pages bar's add menu of a website, beside Add page): adds an ordinary
  post page with the article layout, dated today, after the current page, and shows it; one
  undo step; it works whether the switch is on or off.
- **Post details** (the context menu of an `article` page): Date, Author, Category, Tags
  (comma separated) and Draft; Save is one undo step and rewrites the page's category, date,
  author and tag texts (the article band's `eyebrow`, `date`, `author` and `tag` roles; one chip
  per tag). The dialog closes once they are saved: `a save that ends after the dialog closed
leaves the one opened since, with what is typed` (`PostDetailsDialog.test.ts`).
- **Exports.** PNG, PDF, PPTX, SVG and `.glad` leave generated pages out. The website HTML
  export and Present (`exportedSite`, `site/standard-export.ts`) write, besides the designed
  pages: with Article & text pages on, `404.html`; with List pages on **and** at least one post
  (drafts and hidden pages left out of both HTML and Astro before generating lists and routes,
  `hidden pages and posts stay out of the website zip`, `a website whose pages are all hidden goes out whole`, `hidden posts stay out of the Astro project`), `blog/index.html` (ten posts a page, then
  `blog/2/index.html`…), `category/<slug>/index.html` and `tag/<slug>/index.html` for every
  category and tag the posts name. The sample Article is never exported. In every exported
  post the category, date, author and tags
  (linked to their tag pages when those are written) follow its `post`, and previous/next (the
  first and the last `nav` text of the article band) link the older and newer posts, hidden at
  the ends. When List pages is on, the footer of every generated page gets a link to the list
  page (the designed header is not changed).
  Posts use `blog/<slug>/index.html` (Posts, above); a slug of digits only gets `post-` (`blog/post-2/`), since
  `blog/2/` is the list's second page (`postSlug`, the same rule in the Astro project). Home uses `index.html` and other designed pages use
  `<slug>.html`, the slug made from the page's name, else from the text of the first link to
  it (in page and paint order, at most 32 characters: its nav label), else from its role,
  else `page-<n>`, the first of them that has an ASCII slug (a Chinese or Arabic label gives
  way to the role) (Alpha trial, 2026-12-11: pages written by `design write` have no name and
  were exported as `page-2.html`; `html.test.ts`: `an unnamed page takes the label of the
first link to it, else its role`), with `blog-page.html`, `category-page.html`, `tag-page.html` and `404-page.html`
  for the reserved names. Page, post and taxonomy slugs that are Windows device names
  take `-page` before numbering duplicates (`outline.test.ts`:
  `Windows device names get unique paths and working links`). A page in a folder names its links, pictures, fonts, stylesheets and
  scripts relative to its folder (`../`), and its canonical address is the folder
  (`blog/my-post/`).
- **Acceptance** (`site/standard.test.ts`): `standard pages are off by default and on per
switch`, `a template's own article page wins over the generated one`, `generated pages never
reach a .glad file and come back from the switches`, `an edit of a generated page is
refused`, `convert to ordinary page keeps the generated look and makes it editable`, `new
article adds a post dated today`; (`site/generate.test.ts`) `the article page copies the home
header and footer and takes the role styles`, `the article body column follows
articleLayout`, `the list page shows three sample posts in the template's card design`, `the
footer of a generated page links to the list page when List pages is on`;
  (`site/standard-export.test.ts`) `list and taxonomy pages are exported only with posts`,
  `the sample article is never exported`, `a 404 page is exported with Article & text pages`,
  `an exported post's previous and next follow the collection`; (`site/settings.test.ts`) `a post
is an Open Graph article with its publication day`; E2E
  `e2e/web/site-standard-pages.spec.ts` (Chromium): `standard pages are off by default and
turning them on shows Auto-generated pages`, `convert to ordinary page makes a generated page
editable`, `the export holds only the standard pages that are on` (it opens with Article
  on, so a template's own article page wins over the generated one).

## Semantic HTML export

A website's HTML export is semantic (owner decision, 2026-11-27, Alpha): landmarks, one
`h1`, heading levels, lists, figures, button and link roles, alt text and BEM class names, by
retagging the rendered page without moving a box. The mapping of every role to its tag and
class, the heading rules, alt text and the fallback for a document without roles are in
[../template-semantics.md](../template-semantics.md) (Semantic websites, Export mapping). It
runs after Semantic boxes and links, on every page of a website, flow and exact layout. Apps
(`kind: app`) get the same later, not now.

- **Standard pages in the HTML export (zip).** The pages that are on are written: each post
  as `blog/<slug>/index.html`; list, category and tag pages only when List pages is on and the
  document has posts (`blog/index.html`, `blog/2/index.html`, `category/<slug>/index.html`,
  `tag/<slug>/index.html`); a `404.html` when Article & text pages is on or the document has a
  `not-found` page (that page, else the generated one; only one 404).
  With the switch on and no posts, the generated sample article is not exported (owner
  decision, 2026-11-27); a text page the user converted is an ordinary page and is exported.
- **Head.** Posts get `og:type` `article` and `article:published_time`; text pages as today.
- **Missing alt text.** The export dialog lists the pictures without alt text as a notice,
  never blocking. A picture is listed when its `alt` was never written (`alt: ""` is the
  user's "decorative") and nothing writes one for it: not a `deco`, `icon`, `logo` or `qr`
  role, not a decoration or inside one, not a generated QR code, not hidden, not the
  picture of a figure with a caption (the caption is its alt), not a picture with its own
  link (the link's destination names it). The notice shows under the
  format choice for HTML and Astro exports of a website, as `page: picture` names (the
  layer's name, else "Picture"), the first ten and a count of the rest; Export still runs.
  The CLI and MCP `export --to html` and `--to astro` of a website give the same list as
  the warning `missing_alt` (`packages/artboard/src/export/html/missing-alt.ts`).
  Acceptance: `export/html/missing-alt.test.ts` › `pictures without alt text are listed,
decorative and automatic ones are not`; `components/dialogs/ExportDialog.test.ts` ›
  `the HTML export of a website lists pictures without alt text and still exports`;
  `packages/cli/tests/design-exports.test.ts` ›
  `the HTML export of a website warns about pictures without alt text`.
- **Compatibility.**
  - Semantic boxes and links run first and stay as they are; the semantic pass reads their
    result (a button `<a>` gets `button` classes, a stretched-link card `li` / `article` keeps
    its `data-gl-card`).
  - Responsive flow: no box changes, so the breakpoint CSS, menus, accordions, swipe rows and
    the sticky call to action are untouched; the reset covers the new tags.
  - Fly-through: the stops are the page's `section` groups top to bottom
    (fly-through.md, 1). The labelling pass adds `section` groups on pages that had none, so
    it keeps a fly-through page's stop list (it maps old stop ids to the new band ids, or skips that
    page). Generated pages carry no fly-through.
  - Keeping content: matching bands by kind (template-semantics.md, Keeping content,
    Sections) becomes possible; a follow-up, not part of this work.
  - Generate semantic code (AI) keeps working; its description gains roles and kinds.
  - Translations: retagging does not touch text; `alt` joins the translated strings.

### Astro project: standard pages

The Astro project export (a zip of a ready-to-build Astro project; fonts and pictures are
files in it, so it makes no third-party request, and it needs only `astro`: we add no other
dependency) writes the following for the standard pages. Its pages use the semantic markup
above.

- `src/content.config.ts` with a `posts` collection (title, date, author, category, tags,
  excerpt, image, draft) and `src/content/posts/*.md`, one per post page: its title and meta
  go to front matter, its body to Markdown by role (heading → `##` / `###`, body → paragraphs,
  list → list, quote → `>`, figure → image with caption, run links → links).
- `src/pages/blog/[...page].astro` (paginated), `blog/[...slug]/index.astro` (an article put into a folder in the repository is built too:
  `an article put into a folder in the repository is built too`),
  `category/[category].astro`, `tag/[tag].astro`, `404.astro` (when Article & text pages is
  on) and `rss.xml.ts`, written by hand, with no `@astrojs/rss`.
- `.pages.yml` (decision 2026-12-31; `pages-cms.ts`): the description of the content that Pages CMS
  (pagescms.org) edits. One collection, the posts: the fields of `src/content.config.ts` and the
  Markdown `body`, new files named after the title and in no folder (`subfolders: false`), the list with title, date and category, newest
  first; pictures go to `public/assets` and are written as `/assets/…`. `settings.content.merge` keeps front matter of the user's own that no field describes. Labels are in the site's
  language where the editor has the word; Tags, Introduction and Alternative text are English.
  Nothing in it for the designed pages' texts (`src/content/<page>.json`, `blog.json`): GladOffice
  writes them again with each publish (publish-site.md, 7). A project without standard pages and
  posts therefore has no such file: it has no collection, and nothing in it would outlast a publish.
  With Article & text pages or List pages on and no post yet it has one, as the first article may
  come from there. Acceptance: `a site with a blog describes its articles for a content manager, and
nothing of the design`, `the labels for the content manager are in the language of the site`.
- The article layout's prose CSS comes from `roleStyles` (`.article__body h2`, `p`, `ul`,
  `blockquote`, `figure`), since Markdown has no element ids.
- **Taxonomy pages** are generated when List pages is on or the document has posts: the Astro
  project may generate real list, category and tag pages from posts in either case. With
  neither, the project has the designed pages, the 404 and the layout ready for posts, but no
  list pages.
- What is not Astro's own lies in `site-project.ts` (pages, bands, icon, picture names),
  `site-blog.ts` (posts, texts, article CSS) and `site-bands.ts`, which the Hugo project shares.
- Acceptance (`packages/artboard/src/export/html/astro-build.test.ts`, a real `astro build` of an
  exported website with a blog, in every unit-test run; `astro` is a dev dependency of the test
  only): `the Astro project builds, with its pages, its blog and its posts`, `the Astro config opens
the posts' outside links in a new tab and leaves relative links`.

### Hugo project

The same website as a [Hugo](https://gohugo.io) project (decision 2026-12-31;
`packages/artboard/src/export/html/hugo.ts`, `hugo-blog.ts`), for the documents the Astro project is
offered for. The website folder, the pages' texts as data, the posts' Markdown, the article CSS, the
bands, the icon, the pictures' names, the language, right-to-left and what stays out (drafts, hidden
pages) are the Astro project's; only what follows differs. No theme, no Hugo Module, no Node; the
standard edition is enough. It is built with Hugo 0.174.0 and with 0.147.7, the oldest it names
(`module.hugoVersion.min`) and the one on Cloudflare's build image, so it uses no key that either
calls deprecated. **Size budget:** 700 lines of code without tests, and no more in the shared files
than left the Astro ones.

- **Addresses** are the Astro project's: `<slug>.html` by front matter `url`, `blog/`, `blog/2/`,
  `blog/<slug>/`, `category/<slug>/`, `tag/<slug>/`, `rss.xml`, `404.html`. The addresses of the
  categories and tags come from `assets/blog.json` through a content adapter
  (`content/_content.gotmpl`); Hugo makes the page of a new one. Two names Hugo takes for one ("Bread",
  "bread") share a page, and the second address forwards to it. A name that is no path ("wait...",
  "/b") gets the address Hugo makes of it. One of signs alone ("..") is left out. No sitemap, as the other two have none.
- **Pages:** `layouts/page-<slug>.html` has a page's markup, `content/<slug>.md` (`_index.md` for the
  first) its title and, below `text`, its texts, keys in lower case as Hugo reads them. The prefix
  `page-` matters: a layout named `home` or `index` would serve every page of that kind.
  `layouts/baseof.html` is what all share. Everything else of the folder is in `static/` unchanged.
- **Escaping:** the texts are front matter, which Hugo's templates escape. In the exported markup each
  `{` is `&#123;`, and a script or style is one raw value (`safeHTML`), so no text or script is
  read as a template. Goldmark's raw HTML stays off; `{{%` in a post is written `{{\%`.
- **Posts:** `content/blog/<slug>.md`; one with the address `index` is `index_.md`, as
  Hugo takes `index.md` for the whole folder (no address has an underscore). A `cascade` in `hugo.toml`
  gives that file the `url` `/blog/index/`, whoever wrote it, so no article carries it. Our content
  manager names a new article so too. Known limit: in Pages CMS itself an article titled "Index" is `index.md`
  and hides the others. Posts dated in the future are built. Links to other
  sites open in a new tab (`layouts/_markup/render-link.html`). A date is written in the site's
  language from month texts in `blog.json`.
- **In a folder of a domain** (a GitHub Pages project site): the designed pages use relative
  addresses, the generated ones `relURL`, so `baseURL` or `hugo --baseURL` is all it takes.
- `.pages.yml` as in the Astro project, for `content/blog` and `static/assets`; `archetypes/blog.md`
  starts a post with `hugo new`; `README.md` says how to preview, edit, build and deploy.
- Acceptance: `hugo.test.ts` (`a website exports as a Hugo project without a theme, a module or
Node`, `a page's markup is its layout and its texts are its front matter, in lower-case keys`, `the
posts are those of the Astro project`, `the content manager finds the posts and their pictures where
Hugo has them`, `drafts stay out, and a post named index is not taken for the whole folder`), and for
  both projects `pages named like a shared stylesheet keep their own`, `a website whose first page to go
out is a post has it as its home page` (that post is not in the blog then), `a designed page not found
names everything from the root`;
  `hugo-build.test.ts`, a real build, only where Hugo is (`GLADOFFICE_HUGO` or the `PATH`; CI has
  none): `Hugo has nothing to warn of`, `a text with braces is shown as it was written`, `each
category and tag has its page, and the page for a missing address is there`, `an article with the address index is one of the blog, beside
the others`, `the website works in a
folder of a domain`, and what `astro-build.test.ts` checks (`theBakeryIsBuilt`).
