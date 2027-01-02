<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shell

The shell is `apps/web`, written in Svelte 5 with runes. It owns everything outside an
editor's document area.

## Header

From the start of the line to the end:

- the GladOffice logo, which goes to Home, a Sky ring with a Coral smile beside the
  wordmark (Brand mark, below). In the dark theme the ring is Sky Light and the smile
  Coral Light. The SVG favicon follows the system theme;
- the open tabs;
- **New tab** (the "+", owner decisions 2026-11-20 and 2026-12-05; `NewTabMenu.svelte`):
  always shown in the app, whatever Settings › Home says, like a browser's new-tab button:
  right after the last tab, or after the logo when no tab is open; when the tabs scroll, it
  stays at the end of the tabs' row (`.tab-row`, which holds the tab strip and the "+"); in
  right-to-left text it mirrors. A small icon button, 24 px with a mouse (a tab's close
  button's size), a 44 px target on a touch screen. Title and accessible name "New tab"
  (`newTabMenu`), `aria-haspopup="menu"`, `aria-expanded`. A click opens its menu (`role="menu"`,
  the same name), placed under it by the shared dropdown placement (`dropdownOf`,
  `@gladoffice/ui/menu-position`) and closed as the app's other popovers are (`dismissPopover`, `@gladoffice/ui/popover-dismiss`): the "+" toggles it, a press outside it and the "+" or a window switch closes it, and Escape closes it:
  - a grid of four columns with one item per Home create card, in Home's order and with the
    same feature switches (`homeCategories`; in this build Document, Spreadsheet,
    Presentation, Design, Website & App, Video, PDF, Image, SVG Vector, Code & Text, Music &
    Scores and Audio), icon only (the card's tile), each with the title and accessible name
    of its card's New action ("New Doc", `action_<id>`). Each is the card's link: an
    `<a href>` to its new link with `data-opens-document`, a plain click makes a new document
    of that kind as the card does (`createNew`), a modified click follows the links rule
    (Links to routes);
  - then **Open file** (`openFile`, with the platform's Ctrl+O or ⌘O beside it), which opens
    the file picker as Ctrl+O does.

  The arrow keys move in the grid (left and right swap in right-to-left text), down from its
  last row to Open file and from there back to the first; Home and End go to the first and
  the last; Enter and Space choose; Escape closes it and gives the focus back to the "+"; Tab
  closes it. The arrow keys are the menu's only while the focus is in it, and the focus moving to
  another control (Tab, Ctrl+F6, the command palette) closes it. A press on the "+"
  that is cancelled (released elsewhere) leaves the menu open, still closed by the "+", a
  press outside or Escape. In forced colours the item with the keyboard focus has a 2 px `Highlight` ring.
  Rows are 44 px targets on a touch screen. Files still open by dropping them
  anywhere on the window and with Ctrl+O. On a phone the tabs' row never grows wider than
  the strip's 120 px minimum and the "+": more tabs scroll in the strip, and the "+" and
  the Menu stay in the window. Acceptance
  (`apps/web/tests/components/header-open.test.ts`): `the "+" is always shown and opens a
menu of the create cards and Open file`, `the "+" menu moves with the arrow keys and Escape
gives the focus back`, `the "+" menu closes as the other menus do: the "+", a press outside,
Escape, Tab`, `a cancelled press on the "+" leaves its menu open and still closable`, `the "+" menu
closes when the focus moves to another control, and stays on the "+"`, `the "+"
menu takes only its own keys`; (`e2e/web/shell-basics.spec.ts`) `the "+" menu shows which item has the keyboard focus
in forced colours and makes a new document` (and Open file opens the file picker); (`e2e/web/shell-phone-topbar.spec.ts`) `on a
phone with four documents open the tabs scroll and the "+" and Menu stay in the window`;

- the connection state, shown only when offline;
- the language menu;
- the theme toggle;
- **AI** (owner decision, 2026-11-30, replacing the AI settings button with its modal and the
  separate AI assistant toggle): one button, the AI star (`#ai-button`, the shell's `ai`
  icon), always shown in the app, on Home and in the editors alike, never on the static
  pages. Accessible name "AI assistant" (`agentDock`), title "Open AI assistant" or "Close AI
  assistant" (`agentDockOpen`, `agentDockClose`), `aria-pressed` while the dock is open. It is
  an `<a href>` to `#/ai-settings`; an unmodified click opens or closes the agent dock (Agent
  dock, below) on its key tab until a usable configuration exists and on its assistant tab
  after. With a usable configuration the star carries a small check mark (`.ai-ready-check`,
  the same mark as the dock's key tab; the accessible name gains nothing, the check is
  `aria-hidden`, and the title says "Open AI assistant"). Acceptance
  (`apps/web/tests/components/top-bar.test.ts`): `one AI button, always shown in the app,
toggles the agent dock and says whether it is open`, `the AI button shows a check once a
usable configuration exists`;
- **Information** (an info icon; owner decision, 2026-11-20, replacing the About button
  and its About dialog): shown everywhere in the app, on Home and inside the editors alike,
  the same button in the same bar, and not on the static pages, the style site or the
  Help site. A menu button (title and accessible name
  "Information", `info`) whose dropdown lists **Styles**, **Help**, **Licenses**,
  **Privacy** and **About**, in that order, each a link to that page in the interface
  language, or in English where the page has none (the Home footer's labels and paths,
  `apps/web/src/site-footer.ts`, `infoLinks`), opening in a new tab so open documents
  stay. It opens on mouse hover, on a tap or click, and on keyboard focus or activation,
  as the language menu does (`InfoMenu.svelte`, the shared `src/lib/hover-menu.ts`): `aria-haspopup="menu"` and
  `aria-expanded` on the button, `role="menu"` with `menuitem` links, ArrowDown and
  ArrowUp (Home and End) move between the items, Escape closes it and gives the focus
  back to the button, a press outside closes it. Hover never flickers: the menu closes
  250 ms after the pointer leaves the button and the menu, and a bridge over the gap
  keeps it open while the pointer moves from the button to the menu. A leave towards no
  element while the point it names is still on the button or the menu is no leave (Firefox
  sends one when the page changes under a resting pointer), so the menu stays open. The static pages,
  the style site and the Help site have no Information button: their site links name
  the same pages.
- **Download & storage** (owner decision, 2026-11-20; named "Download & settings" until the
  same day's Settings decision): an icon button with the shell's `install` icon (title and
  accessible name "Download & storage", `downloadStorage`, also the title of the dialog it
  opens), after Information and before Settings in the app and before the GitHub link
  outside it, on every bar: Home, the static pages, the style site and
  the Help site. It is an `<a href>` to the Install dialog's address (Install ›
  Address): in the app `#/install`, where an unmodified primary click opens the dialog in
  place (`plainClick`, `openInstall`) and a modified click is the browser's; outside the
  app the app's home with `#/install` (`/#/install` from the site root, `./#/install` or
  `../#/install` beside a static page, `index.html#/install` as its `data-file-href`), so
  it opens the app with the dialog over Home. In the desktop app it opens Updates &
  storage, the dialog in Install's place (desktop.md); the mobile app, which has neither,
  has no Download button.
- **Settings** (owner decision, 2026-11-20): an icon button with a gear (Lucide `settings`),
  title and accessible name "Settings" (`settings`), right after Download & storage, in the
  app only (Home and the editors alike; the static pages, the style site, the Help site and
  the docs have none). It is an `<a href>` to `#/settings`, the Settings dialog's address, which
  an unmodified click opens in place with a history entry of its own (`plainClick`,
  `openSettings`), as the Download button does (Settings › Address, below).
- the GitHub link (https://github.com/gladoffice/gladoffice), with the GitHub mark and the
  label "GladOffice on GitHub" (`github`).
- **Narrow bar** (owner decision, 2026-11-20, replacing the GitHub link leaving the bar on
  a phone of 2026-11-05 and the site links' menu taking the theme switch of 2026-11-03): at
  650 px and narrower, where the bar itself narrows, every icon of the bar collapses into
  one **Menu** button (the three-line icon; title and accessible name "Menu", `menu`) at
  the bar's end: the language menu, the theme toggle, the AI button where the app shows it,
  Information, Download & storage, Settings (the app),
  GitHub, and on the
  static pages, the style site and the Help site the site links' menu too. Wider, the
  Menu is hidden and the bar is as above. The style site's search and a style page's
  contents button are the page's own tools, not the bar's icons, and stay in the bar. It is
  one component on every bar (`BarMenu.svelte`, rendered by `TopBar.svelte`, so the static
  pages, the style site and the Help site get it through the shared chrome) and one
  script (`src/lib/bar-menu.ts`, on `src/lib/hover-menu.ts`), which the app runs and the
  static pages' inline script carries.
  - Its list is a row per control, each with the control's icon and label: on the pages
    outside the app first the site links (Styles, Help, Docs, Licenses, Privacy, About, Open
    GladOffice; the current page marked) and a rule; then **Information** (the app),
    **Language**, the theme switch ("Switch to dark theme" or "Switch to light theme", the
    moon or the sun), **AI assistant** (the app: the AI button's row, a `menuitemcheckbox`
    checked while the dock is open), **Download & storage**, **Settings** (the app) and **GladOffice on
    GitHub**.
  - Information and Language open a **submenu**: Information its five pages (as the
    Information menu), Language the language list (the page's own languages; on a static
    page the script copies the language menu's links in, so the page's HTML does not repeat
    them), the current language checked (`menuitemradio`). The theme switch, the AI
    assistant row, Download & storage, Settings and GitHub act directly and close
    the Menu.
  - It opens like the Information menu: on mouse hover, on a tap or click, on keyboard focus
    or activation; it closes 250 ms after the pointer leaves, on a press outside and on
    Escape, the focus back on the Menu button. A submenu opens on hovering its row, on a tap
    on it, on keyboard focus on it, or with Enter, Space or the arrow towards the text's end
    (ArrowRight, ArrowLeft in right-to-left text), which also moves the focus to its first
    item (the checked language); one submenu is open at a time. In a submenu ArrowDown,
    ArrowUp, Home and End move, the arrow back (ArrowLeft, ArrowRight in right-to-left
    text) and Escape close that submenu only and return the focus to its row.
    `aria-haspopup="menu"` and `aria-expanded` on the Menu button and on each submenu's row,
    `role="menu"` lists with `menuitem` rows.
  - The list hangs from the bar's end, under the button; a submenu opens beside its row
    towards the middle of the window, so it stays on the screen: to the left in
    left-to-right text and to the right in right-to-left text, its arrow pointing there.
    A hover bridge spans each gap. With a mouse (`pointer: fine`) a row is the app's menu row, the File menu's: its padding,
    13 px type and the 4 px panel padding (`--menu-row-padding`, `--menu-row-font-size`,
    `--menu-panel-padding` in `packages/ui/src/tokens.css`, which `file-menu.css` takes too);
    on a touch screen it is a 44 px target with no padding beyond it (owner decision,
    2026-11-20), in the submenus alike; a long submenu scrolls
    inside the window.
    Acceptance (`apps/web/tests/components/bar-menu.test.ts`): `at 650 px and narrower every
icon of the bar gives way to the one Menu`, `the Menu lists every icon of the bar as a row
with its icon and label`, `the Menu opens on hover and its submenu on hovering its row`,
    `a leave towards no element while the pointer is still on the Menu keeps it open`,
    `arrow keys move into and out of a submenu, and Escape closes one level`, `with a mouse the
Menu's rows are the File menu's rows; on a touch screen 44 px and no more`, `in right-to-left
text ArrowLeft enters a submenu and ArrowRight leaves it`, `a long submenu scrolls inside the
window, whatever row it hangs from`, `the keyboard enters the Language submenu on the checked
language, not the first`, `a tap opens the Menu and a
submenu, and a press outside closes them`, `a static page's Menu lists the site's pages
first and no app rows`; (`apps/web/tests/site-pages.test.ts`) `a static page's Menu takes
the language menu's links and opens its submenus like the app`; (`e2e/web/site-pages.spec.ts`)
    `the narrow bar collapses every icon into the Menu, with submenus, in both text directions`.
- **Touch and small widths.** On touch screens
  (`pointer: coarse`) the bar's icon buttons are 44 px tall and up to 44 px wide,
  narrowing only as far as the bar needs and never below the 32 px of a mouse screen from
  320 px up; no page scrolls sideways from 320 px (280 px best effort).
- **Height** (owner decisions, 2026-12-04: the bar takes less room, and one height on every
  bar, so it never jumps between the app, the static pages, the style site and the Help
  site). The bar is 45 px tall, 39 px at 650 px and narrower, and 46 px on touch screens
  (`pointer: coarse`) at every width, so the 44 px touch targets (icon buttons, a tab's
  close button) fit inside it. The tab strip starts 2 px below the bar's top and reaches
  over the bar's 1 px bottom line, so a tab is the bar's height less 2 px: 43 px, 37 px, and
  44 px on touch screens. The logo is 22 px tall (20 px at 650 px and narrower; its mark
  alone, where it shows only the mark, clipped at 18 px: from the left in right-to-left
  languages too, as the logo itself is not mirrored). The height is one variable on the
  root, `--shell-bar-height` (`apps/web/src/topbar.css`), and everything under the bar reads
  it, never a number: the menus' max heights, the toast (One editor toast, below), the style
  site's `--bar-height` and the developer docs' sticky contents. The macOS traffic lights are
  centred on the 45 px bar (desktop.md).
  Acceptance (`apps/web/tests/components/top-bar.test.ts`): `every bar has one compact height,
read from the root`.
- **Tabs › Look** (owner decisions, 2026-12-04 and 2026-12-05: like a browser's tabs, drawn
  by outline). The bar is `--chrome-bg` with its 1 px bottom line in `--border`; on Home, with
  no active tab, and on every page outside the app it is just that. While a file's tab is
  active, the bar around it takes a faint shade, `--tab-strip-bg` (light `#F6F7F8`, dark
  `#202020`), and the active tab keeps `--chrome-bg`, the toolbars' colour, hovered or not (a tab being renamed is the active one and keeps the shade too); the change eases
  over 200 ms (`background-color`), at once with reduced motion. A tab has rounded
  top corners (8 px) and at its foot two curves turning outward into the bar's bottom line,
  drawn by its `::before` and `::after` from two properties, its outline `--tab-line` and its
  fill `--tab-fill`, so they follow every state and mirror themselves in right-to-left text.
  A resting tab shows neither. A hovered tab is filled with `--hover` in the tab's shape
  (`--tab-strip-hover` on the shaded bar), the bar's line kept under it. The bar's buttons
  (the logo, the icon buttons, the desktop window buttons) are filled with `--hover-overlay`
  when hovered, the text colour at 6 % (dark 8 %) over whatever is under it, so a hover shows
  as clearly on the shaded bar as on Home's (owner, 2026-12-08). Acceptance: `a top bar
button's hover shows on the bar in light theme` and `… in dark theme` (Home and an open document;
  `e2e/web/topbar-hover.spec.ts`). The active tab, and a tab being dragged, are `--chrome-bg`
  outlined in `--border`: the outline traces the rounded top and the foot curves and joins
  the bar's bottom line, which is cut under the tab, so the tab opens into the toolbar below.
  Resting tabs are parted by a short 1 px line in `--border` on their start side, hidden
  beside a hovered or active tab. There is no underline; the focus ring is drawn inset. The
  strip's inline padding holds the first and last tabs' foot curves, and bringing the active
  tab into view keeps that padding in view. Acceptance (`apps/web/tests/components/top-bar.test.ts`):
  `a tab's outline, fill, curves and separators come from tokens and mirror in right-to-left text`.
- **Phones with documents open** (owner decision, 2026-11-05). Below 640 px, while at
  least one document tab is open, the logo shows its mark only (no wordmark), and the
  bar's icons are in the Menu (Narrow bar, above), so that at 320 and 390 px the tab strip has room
  for at least the active tab: its title truncated and its close button wholly in view
  and not covered. Beside other tabs the active one keeps 160 px, or the strip's whole width
  where that is less, so its name does not shrink away; the others scroll. On touch screens the
  tab's close button is a 44 px target; on a tab behind, 100 px wide at its narrowest, only the
  32 px at the tab's end take the touch, so a tap on the tab's middle brings it to the front.
  CSS does this from the open tabs (`:has`); nothing measures the bar.
  Acceptance (`e2e/web/shell-phone-topbar.spec.ts`): `on a phone with a document open
the active tab and its close button fit beside the bar's controls`, `on a phone the active
tab shows its name beside another tab`, `on a phone a tap on the middle of a tab behind brings
it to the front, and one on its × closes it` (also right to left), `the app's Home
keeps the wordmark on a phone until a document opens, its icons in the Menu`.

In right-to-left languages the order mirrors.

- **The bar is the title bar** of the desktop app and of the installed web app (owner
  decision, 2026-11-10). There is no native title bar above it; the bar's empty parts
  (around the logo, the empty end of the tab strip, between the tools) move the window,
  while the logo, tabs, buttons, links and menus stay controls.
  - **Desktop app on Windows and Linux** ([desktop.md](desktop.md#window-frame)): the
    window has no frame of its own; under `data-window-frame` the bar's empty parts drag
    the window (`app-region: drag`, its controls `no-drag`, as with Window Controls
    Overlay below), a double-click on an empty part maximises or restores (Chromium's own),
    and on Linux (on Windows the system draws them over the bar, as with the overlay below)
    three window buttons end the bar, calling the app's `window_minimize`,
    `window_toggle_maximize` and `window_close` ([desktop-electron.md](desktop-electron.md#page-transport)): **Minimize**,
    **Maximize** (**Restore** while maximised) and **Close window**, each a 46 px wide
    button the bar's full height, flush with the window's edge, with a Lucide-style icon
    (`minus`, `square`, `copy` for Restore, the shell's `close`), a tooltip, a pointer
    cursor and a focus ring; Close turns `--danger` with `--on-danger` on hover, as on
    Windows. They follow the page's direction: in right-to-left languages they sit at the
    left with Close outermost, as Windows mirrors the caption buttons of a right-to-left
    window and GTK mirrors a header bar.
  - **Desktop app on macOS** (Beta): the window keeps the system's traffic lights over
    the bar's left end (an overlay title bar), the bar leaves them 80 px at the left in
    either direction and draws no window buttons of its own.
  - **Installed web app with Window Controls Overlay** (Chromium and Edge on a computer;
    the manifest's `display_override` lists `window-controls-overlay` before
    `standalone`): while the overlay is on (`navigator.windowControlsOverlay.visible`),
    the bar lays out inside the title bar area (`env(titlebar-area-x)`,
    `env(titlebar-area-width)`), leaving the browser's own window buttons their corner,
    its empty parts are `app-region: drag` and its controls `no-drag`, and the
    `theme-color` is the bar's own background so the browser's buttons sit on it, its shade
    while a file's tab is active (`the window controls overlay takes the bar's shade while a
file's tab is active`). A
    `geometrychange` that turns the overlay off returns the normal layout and the brand
    `theme-color` at once.
  - **In a browser tab** none of this applies: no window buttons, no drag region, the bar
    as before.
    Acceptance (`apps/web/tests/title-bar.test.ts`, `apps/web/tests/components/window-controls.test.ts`,
    `e2e/web/title-bar.spec.ts`): `the desktop app on Windows and Linux draws its own window
buttons, macOS keeps the traffic lights and a browser gets neither`, `the bar's empty parts
drag the window while its tabs and buttons stay controls`, `the window buttons minimize,
maximize and close the window`, `the maximize button reads Restore while the window is
maximized`, `the installed app follows the window controls overlay and its geometry changes`,
    `the manifest asks for the window controls overlay before standalone`, `in a browser tab
the top bar has no window buttons and no drag region`, `with the window controls overlay on
the tab row stays clear of the browser's buttons and returns when it is turned off`, `the
desktop window buttons end the bar in both themes and text directions`, `where the system draws
the desktop window's buttons, the bar draws none and dialogs open below them`.

Home and the static About, Privacy, Licences and 404 pages use the same
`TopBar.svelte` component and language-menu markup. Its props supply labels, theme,
links and live actions; the app header supplies tabs and connection/agent controls.
Static pages omit the AI button and the Information menu and place their seven site links
(Styles, Help, Docs, Licenses, Privacy, About, Open GladOffice: the Information menu's order
with the developer docs after Help, owner decisions 2026-11-20 and 2026-12-01; the Docs link
is in this bar only, not in the Information menu or the footer) before the language
button, folding them into a compact disclosure on phones. The links' `nav` follows the
disclosure's `summary` as a sibling, not inside the `details`: content of a closed
`details` stays hidden (and out of the accessibility tree) wherever `::details-content`
is not supported, such as Safari before 18.4, so desktop shows the `nav` directly and
phones show it while the disclosure is open. The site links have no underline, also in
the phone disclosure: hover turns them the wordmark blue, and the current page's link
(`aria-current="page"`) is blue and bold, with the bold label's width reserved by a
hidden bold copy so the bar never shifts (owner decision 2026-10-31). Where the bar shows
the links themselves (wider than 1050 px) they have a rounded hover background and the
current link is in the text colour, and "Open GladOffice" (class `site-nav-open`) is a pill
in the text colour with the ground's colour as its text, in bold (weight 650): a button, not a
plain link, so the plain links' weight rule (400, the current page 700) leaves it out; the name
in it is the brand wordmark (Brand wordmark, below) in the pill's text colour (owner, 2026-11-12;
`apps/web/src/topbar.css`; help-site.md, Header look). Their Download & storage
button is a plain link into the app (Header above); there is no About dialog any more (owner
decision, 2026-11-20): the About page is one of the site links.
Ordinary app actions stay unchanged.
At 650 px and narrower the site links' menu, like every icon of the bar, is in the Menu
(Header, Narrow bar). The app's own Home passes no site links, so its bar has no site links'
menu.
Two optional props serve the style site (styles-site.md, Top bar; owner decision
2026-10-31): `section`, which turns the logo into one link to the style site's home drawn
as "logo / Styles" (its own `href`, `fileHref` and accessible `name`, owner decision
2026-11-01), and `search`, a snippet placed after it for the style site's search box; a
third, `tools`, places a page's own buttons between the site links' menu and the language
menu (a style page's contents button, styles-site.md, Style page, Contents; owner decision
2026-11-03). Home and the static pages pass none and render as before.
Acceptance (`apps/web/tests/components/info-menu.test.ts`): `the Information menu lists
Styles, Help, Licenses, Privacy and About in the interface language`, `the Information
menu opens on hover and stays open while the pointer crosses to it`, `the Information menu
is a menu button: arrow keys move, Escape closes and returns the focus`, `a tap opens and
closes the Information menu`; (`apps/web/tests/components/top-bar.test.ts`) `the Download
button links the Install address and opens it in place on a plain click`, `the static top bar
has the Download link and no Information menu`; (`apps/web/tests/site-pages.test.ts`)
`static pages put current-page navigation before the language button without an AI control`
(the order). Acceptance
(`e2e/web/site-pages.spec.ts`): `static top bars share Home controls without AI or
Information, and Download opens Install in the app`, `the Information menu opens on hover,
by keyboard and by tap and links the pages in the interface language`,
`static top bar navigation works on desktop and folds into a keyboard and touch menu on phones`,
`static site links have no underline, the current page is bold without shifting and body link underlines slide in on hover`,
`the shared top bar fits desktop and phone widths in both themes and text directions`,
`the narrow bar collapses every icon into the Menu, with submenus, in both text directions`.

Every HTTP or HTTPS link to another origin in app chrome, dialogs, help text,
AI settings, installation instructions and error reports uses `target="_blank"`
and `rel="noopener noreferrer"`. Same-origin links, `mailto:` links and links
in user documents, templates and exports keep their own navigation.
Acceptance: `app UI sources and translated HTML strings keep external anchors safe`
(`apps/web/tests/external-links.test.ts`), `rendered app links stay safe across
Home, the Information menu, AI settings and the install guide` (`e2e/web/site-pages.spec.ts`).

- **Brand colours** (the logo kit, tokens in `packages/ui/src/tokens.css` and the
  shell's `styles.css`). One brand blue, `#3276CD`, is the shell's accent (selected
  tab, primary buttons including Home's Open, links, focus rings; white text 4.56:1;
  hover `#2A63AD`) and the wordmark's colour; the dark theme uses `#6EA8F0` for both
  (6.8:1 on its surface; hover `#8AB8F5`). Sky `#0EA5E9` and Coral `#FF5A5F` are too
  light for text on white and appear only in the logo's mark and other graphics.
  Home's background is a near-white `#F8FAFC` (owner decisions 2026-10-15). These
  colours are chrome only: document content never takes them.

- **Brand mark** (owner, 2026-12-26). On a 16-unit square the Sky ring is centred at
  (8, 8), radius 7, stroke 2. The Coral smile `M5 9Q8 12 11 9` has a 1.5-unit stroke
  and round caps. At 16 px the raster smile follows the whole pixels of `A-16.svg`.
  The mark fills transparent favicons, extension and Windows icons. In the horizontal
  lockup, 100 units high, 20 units part the ring and the wordmark. Linux and macOS centre
  the ring at 81% on transparency. Apple touch and web app icons centre it at 64% on a
  solid white square, including the maskable icon, as iOS and Android need an opaque
  ground. Android uses 64% of the visible 72 dp on white, with a monochrome layer.
  Acceptance `all vector copies of the mark share the same ring and smile`
  (`apps/web/tests/wordmark.test.ts`).

- **Brand wordmark** (owner, 2026-11-14). Where the name GladOffice stands out in running
  text on the sites, it is drawn like the logo's wordmark: "Glad" bold, "Office" not bold.
  The logo kit set the wordmark in Outfit and converted it to outlines; fitted against those
  outlines (`tools/build-wordmark-font.py`'s notes), it is Outfit with "Glad" at weight 700
  and "Office" at weight 400 on one baseline, letter-spacing −0.022 em, no kerning and no
  ligatures, in the wordmark colour (`--brand-wordmark`, light and dark). One markup and one
  class serve every place: `<span class="gladoffice-wordmark" translate="no"><span
class="gladoffice-wordmark-glad">Glad</span>Office</span>`, from `apps/web/src/wordmark.ts`
  (`brandHtml`, for HTML strings) or `BrandText.svelte` (for Svelte), styled by
  `packages/ui/src/wordmark.css` with the surrounding text's size. A string that shows the word
  this way has the placeholder `{brand}` instead of the name in every language, so a
  translation never touches it; plain uses (a page title, an accessible name) fill it with
  `GladOffice` (`brandText`). Inside "Open GladOffice"'s pill the word keeps the pill's text
  colour, for contrast, and on the static pages (About) the word inside the page text keeps the text's own colour, only its letterforms are the logo's (owner, 2026-11-14; `apps/web/site/site.css`). The font is two tiny subsets of the hosted Outfit (`packages/ui/src/fonts/wordmark-*.woff2`:
  the glyphs of Glad at 700 and of Office at 400, under 1 KB each, `font-display: block`, so the word never
  swaps): the static pages inline them as data URLs in their inline style sheet, the style
  and Help sites serve them as hashed files under their own asset folder with a
  preload. The app itself never loads them, so the app's first open makes no new request.
  Used in: "Open GladOffice" in the top bar of the static pages, the style site and the
  Help site; the About page's title and lead line (site-pages.md, Content); the
  Help site's intro line (help-site.md, The GladOffice intro). Not used where the
  logo lockup already shows the wordmark (header, footer, share pictures), in the app's own
  interface (Home, the Install dialog: the app's bundle stays as it is), or where the name is
  just a word in a sentence. Acceptance: `the brand wordmark markup is the same in Svelte and
in HTML strings`, `brand strings keep the {brand} placeholder in every language`, `the
static pages and the sites use the brand wordmark in the listed places`
  (`apps/web/tests/wordmark.test.ts`), `the Help intro keeps the {brand} placeholder in
every language` (`apps/styles-site/tests/help-brand.test.ts`), `the brand wordmark matches the logo's wordmark in
both themes` (`e2e/web/site-pages.spec.ts`).

- **Kind colours** (owner decision 2026-10-20). Each kind of document has one hue, used
  for its tile (Home card, recent file, tab icon), its Home card and its editor's accent
  (File button, Export, primary buttons, badges, selection, focus rings). Tokens:
  `--kind-<kind>*` in `packages/ui/src/tokens.css`; the artboard editor repeats them as
  its accent scale in `packages/artboard/src/theme.css`, chosen by `data-kind` on the
  editor root (`design`, `site` for websites and apps, `deck`, `video`), and template galleries
  outside an editor keep the brand blue.

  | Kind          | Base (tile) | Accent, light | Hover, light | Accent, dark | Hover, dark |
  | ------------- | ----------- | ------------- | ------------ | ------------ | ----------- |
  | Design        | `#F4B400`   | `#A16207`     | `#865002`    | `#F4B400`    | `#FFCB62`   |
  | Website & App | `#65AF06`   | `#457A03`     | `#376403`    | `#72BC25`    | `#8DCD5A`   |
  | Slides        | `#D33922`   | `#CE3821`     | `#B02F1C`    | `#F66651`    | `#F88877`   |
  | Code & Text   | `#24292F`   | `#24292F`     | `#000000`    | `#D0D7DE`    | `#E6EDF3`   |
  | Music         | `#C2185B`   | `#AD1457`     | `#880E4F`    | `#F06292`    | `#F48FB1`   |
  | Image         | `#8E24AA`   | `#7B1FA2`     | `#6A1B9A`    | `#CE93D8`    | `#E1BEE7`   |
  | Audio         | `#0097A7`   | `#007E8A`     | `#006064`    | `#4DD0E1`    | `#80DEEA`   |
  | Subtitles     | `#546E7A`   | `#455A64`     | `#37474F`    | `#B0BEC5`    | `#CFD8DC`   |
  | SVG           | `#795548`   | `#6D4C41`     | `#5D4037`    | `#BCAAA4`    | `#D7CCC8`   |
  | Video         | `#4F52E5`   | `#4347D9`     | `#3337B8`    | `#9FA5FF`    | `#B9BDFF`   |
  | 3D            | `#F57C00`   | `#B34A00`     | `#8F3B00`    | `#FFA94D`    | `#FFC078`   |
  | E-book        | `#DBB48F`   | `#8F5D2E`     | `#704924`    | `#DDB997`    | `#E7CEB6`   |
  | Archive       | `#C2CAD6`   | `#586983`     | `#48556B`    | `#C2CAD6`    | `#DADFE6`   |
  | Font          | `#9DBFE0`   | `#336BA2`     | `#295783`    | `#A5C4E2`    | `#C4D8EC`   |
  | Email         | `#A3DEEA`   | `#1D6F80`     | `#15525F`    | `#A3DEEA`    | `#C4EAF2`   |
  | Calendar      | `#EFDC8C`   | `#7A6611`     | `#56480C`    | `#EFDC8C`    | `#F4E7B0`   |
  | Notebook      | `#A8DCBF`   | `#2F754E`     | `#23583B`    | `#A8DCBF`    | `#C5E8D4`   |
  | Video viewer  | `#BCBDF3`   | `#5457E0`     | `#3135DA`    | `#BCBDF3`    | `#DFDFF9`   |
  | 3D model      | `#F6BF8C`   | `#9F530C`     | `#793F09`    | `#F6BF8C`    | `#F9D4B2`   |
  | Hex           | `#F0B7CF`   | `#C22869`     | `#A01F56`    | `#F0B7CF`    | `#F6D3E2`   |
  | DjVu & XPS    | `#E0ACE3`   | `#8F5194`     | `#7A3D7F`    | `#E0ACE3`    | `#EFC7F0`   |
  | CAD drawing   | `#FEACA1`   | `#A84C43`     | `#913831`    | `#FEACA1`    | `#FFC8BF`   |
  | AI controls   | —           | `#7C4DFF`     | `#6A32E6`    | `#A192FF`    | `#B4ABFE`   |
  | Tools         | red / blue  | `#0369A1`     | `#075985`    | `#38BDF8`    | `#7DD3FC`   |

  **Tools and Batch convert are the logo's red and blue** (owner, 2026-11-17; the card is Tools since
  2027-01-01, the tokens keep the name `--kind-convert-*`): the tile is split
  diagonally into two triangles, a hard split and no blend, the logo's coral `#FF5A5F` in
  the top-left triangle and its sky `#0EA5E9` in the bottom-right one
  (`--kind-convert-tile`: `linear-gradient(135deg, var(--brand-coral) 50%,
var(--brand-sky) 50%)`). The tile takes the logo kit's own values (`--brand-coral`, `--brand-sky`) in both
  themes, not the lighter dark-theme ring and smile, so the white glyph stays legible on both
  halves (white reads 3.0:1 on the coral and 2.8:1 on the sky; owner decision 2026-10-20
  allows a tile below 3:1), and both halves stand out from the dark surface. Where one solid
  colour is needed (the card's hover border, the accent) it takes the logo blue:
  `--kind-convert` is `--brand-sky` in both themes, and the accents in the table are the
  sky's family, a shade darker in light (`#0369A1`) and the logo's dark-theme ring
  (`#38BDF8`) in dark, so they read as text. Its glyph is a wrench (Lucide). Other viewers stays
  neutral. Test: `Batch convert is split diagonally into the logo red and blue, with a blue
fallback in both themes`
  (`apps/web/tests/kind-colours.test.ts`).

  Design's tile is amber with a white palette (no outline) and four dots in amber,
  red, green and blue (`--kind-design-tile-*`, `--kind-design-dot-*`; owner decision
  2026-10-20).
  Image is purple (owner decision 2026-11-11), redder than the AI violet so the two never read as one.
  SVG is brown (owner decision, 2026-11-12, Beta palette;
  [svg-editor.md](svg-editor.md)): white text on the light accent `#6D4C41` 7.61:1 and on
  its hover `#5D4037` 9.32:1; the light accent as text on the grey panel 7.10:1; `#18191D`
  text on the dark accent `#BCAAA4` 7.88:1 and on its hover 11.17:1.
  **Beta palette (owner decision, 2026-11-12):** the three Beta kinds were checked
  against every editor and viewer colour (CIELAB distance of tile and accent colours). SVG
  moved from orange (`#EF6C00`, nearly the 3D editor's `#F57C00`) to brown `#795548`: no
  other tile is dark and warm (nearest tile: Code, 32.6; nearest accent: the E-book
  viewer's, 21.8; the suite's closest existing pair, Slides and PDF, is 13.0). The 3D editor
  keeps its orange `#F57C00`, the saturated sibling of the 3D viewer's peach (nearest tiles:
  Design 33.0, Slides 33.9), and the Video document keeps its indigo `#4F52E5`
  (`--kind-movie*`), the saturated sibling of the Video viewer's lavender (nearest tile:
  Docs 42.6; the AI violet, not a kind, is 18.9).
  Audio is teal (owner decision 2026-11-11): the owner's `#00838F` light accent reads
  4.22:1 on the grey panel, so the light accent is the smallest darker step of the same
  hue that passes, `#007E8A` (white text on it 4.83:1; as text on white 4.83:1, on
  `#F8FAFC` 4.61:1, on `#F6F7F9` 4.50:1); its hover `#006064` takes white text at 7.35:1;
  the dark accent `#4DD0E1` takes `#18191D` text at 9.56:1 and its hover at 11.34:1.
  Video is indigo (owner decision, 2026-11-12, Beta palette; [video.md](video.md), 2),
  the saturated sibling of the viewers' soft indigo video tile (`#BCBDF3`): the light accent
  `#4347D9` takes white text at 6.68:1 and reads 6.24:1 as text on `#F6F7F9`; the dark accent
  `#9FA5FF` takes `#18191D` text at 7.78:1 (tokens `--kind-movie*`, `data-kind="video"` on
  the editor root).
  The 3D editor ([scene3d.md](scene3d.md)) is a saturated orange, the strong sibling of
  the 3D viewer's soft tile (owner decision, 2026-11-12, Beta palette). Its values pass as given:
  white on `#B34A00` 5.39:1 (as text on `#F6F7F9` 5.03:1) and on its hover `#8F3B00`
  7.52:1; `#18191D` on `#FFA94D` 9.23:1 and on `#FFC078` 10.93:1. The
  viewers (owner decision 2026-11-12): each has a soft base tile with a dark glyph instead
  of a white one (`--kind-<kind>-ink`: E-book `#3E2814`, Archive `#2F3846`, Font `#173048`, Email `#12444E`, Calendar `#4E410B`, Notebook `#1C452E`, Video `#1B1D95`, 3D model `#582E07`, Hex `#651537`; every glyph at least 7:1 on its
  tile), and its accent on its File button and accents ([viewers.md](viewers.md), Kinds);
  the Other viewers card stays neutral (`--text-secondary`). Every owner-given accent
  passes as given (as text on `#F6F7F9` at least 5.1:1, white on it at least 5.5:1); the
  hovers, not given, are the same hue 8 lightness points darker (light) or lighter (dark).
  The hex viewer (conversions.md, Unknown files) has its own hovers, `#A01F56` and `#F6D3E2`.
  **Beta viewers (owner decision, 2026-11-12: the lead's choice confirmed):** DjVu & XPS is a soft
  orchid and CAD drawing a soft coral, the two hues the viewers' soft tiles left apart
  (CIELAB distance of the tile to every other tile: orchid 17.1 to Hex and 18.5 to the Video
  viewer; coral 20.9 to E-book and 21.9 to 3D model; of the light accent to every other
  accent: 34.5 to Image, 24.1 to E-book). Glyphs (`--kind-<kind>-ink`): DjVu & XPS
  `#471D4C` (7.22:1 on its tile), CAD drawing `#5C1D1A` (7.07:1). Light accents: white
  text on `#8F5194` 5.57:1 and on `#A84C43` 5.56:1, as text on `#F6F7F9` 5.19:1 and
  5.18:1; the hovers take white at 7.50:1 and 7.46:1. Dark accents (the tiles): `#18191D`
  text 9.35:1 and 9.73:1, on their hovers 11.79:1 and 11.93:1.
  Docs, Sheets and PDF keep their colours. Text on an accent is white in the light theme
  and `#18191D` in the dark one; the shared File button instead keeps Docs' surface-colour
  text (Shared editor File menu below). The rule: the base colour is for tiles and graphics with
  no text on them; text on an accent and the accent as text reach 4.5:1 (WCAG AA) in both
  themes, on panels and on the accent's light tint; thin indicators reach 3:1, so where a
  base colour falls below 3:1 on white the indicator takes the accent shade. Slides' light
  accent is a shade darker than its base, because the base (4.80:1 with white text) falls
  just short of 4.5:1 as text on the editor's grey panel (`#F6F7F9`, 4.47:1). Tile glyphs
  are white on every editor's tile, even where white falls below 3:1 on the base (Design 1.85:1,
  Code 2.73:1; owner decision 2026-10-20). A Design tab holding a
  website or an app shows Website & App's tile, and one holding a deck Slides' (the
  editor reports its kind, `EditorContext.onDocKind`). Before the editor runs (routing, a
  tab's first tile, a Recent file) the kind comes from the `.glad` package's stored `kind`
  entry, read without unzipping (`gladKind`, `@gladoffice/platform/zip-head`;
  editors/design.md, The .glad file); Batch convert reads a package without one
  (`gladExportKind`, `apps/web/src/glad-export-kind.ts`, async). Tests
  (`apps/web/tests/kind-colours.test.ts`): `text on every kind accent and its hover
reaches 4.5:1 in both themes`, `every kind accent reads as text on the surfaces in both
themes`, `tile glyphs are white on every tile`, `AI controls: text on the violet and
the violet as text reach 4.5:1`, `buttons, text and indicators reach AA in both
themes`; `a website or app shows the Website & App tile and a deck the Slides one`
  (`apps/web/tests/file-kind.test.ts`); `the editor root carries the kind of document for
its accent and tells the host` (`packages/artboard/src/mount.test.ts`). Acceptance
  (`e2e/web/kind-colours.spec.ts`): `each kind's tab tile and File button take its colour`.

- **Pointer cursor** (owner decision 2026-10-23). Every button and dropdown, in the shell
  and in every editor, shows the pointer on hover (buttons, `role="button"`, selects,
  `summary`, menu items, options, tabs, switches, checkboxes, radios and their labels);
  disabled ones show not-allowed (Disabled controls, below). One zero-specificity rule
  in the first cascade layer of `packages/ui/src/tokens.css` does it, so the exceptions
  keep their own cursor:
  resize handles and splitters, drag handles (`grab`, `move`), canvas and text tools,
  spreadsheet cells, and placeholder controls that do nothing yet. Libraries that set
  their own cursor get a targeted override in their app's stylesheet (Univer's menu
  items in `apps/sheets/src/renderer/styles.css`). Test:
  `every button and dropdown shows the pointer` (`packages/ui/tests/pointer-cursor.test.ts`).

- **Menus stay in the window** (owner rule 2026-11-14). In every editor and viewer and in
  the shell, a right-click (context) menu and its submenus stay fully inside the window,
  whether opened by the mouse, a long press on touch, or Shift+F10 / the Menu key. A menu
  opens at the pointer, flips left or up when there is no room, and is clamped to the
  window with an 8 px margin (to the editor's area when the menu is inside the editor page,
  whose `contain: strict` clips it); when that is shorter than the menu it gets a max height
  of the space less both margins (and keeps a smaller one of its own), scrolls
  (`overflow-y: auto`, overscroll contained), and a wheel over it scrolls the menu, not the
  editor. A submenu opens beside its item on the
  reading side, flips to the other side when there is no room, and is clamped the same way.
  Arrow keys keep the focused item in view in a scrolling menu. A menu that holds a submenu keeps no
  `transform` once open (an opening animation fills `backwards`): a transformed menu would
  hold the fixed submenu and clip it in its own scroll box. One helper places every
  menu (`packages/ui/src/menu-position.ts`: `menuAt`, `submenuOf`). Univer's own Sheets
  menus scroll already but are measured before their items arrive; a watcher moves them
  back inside the window (`apps/sheets/src/renderer/univer-menu-fit.ts`, `Univer menu that
runs off the bottom moves back inside the window`). Tests:
  `menu opens at the pointer when there is room`, `menu flips left and up near the
bottom-right corner`, `menu clamps to the window when neither side has room`, `menu
taller than the window gets the window less both margins as max height`, `submenu opens
beside its trigger and flips to the other side`, `submenu is pushed up and clamped at the
bottom of the window` (`packages/ui/tests/menu-position.test.ts`); E2E
  (`e2e/web/menus-in-window.spec.ts`, Chromium, Firefox and WebKit): `<editor>'s longest
right-click menu stays inside a short window` and `... inside a narrow window`, opened
  near the bottom-right corner, with a submenu where the editor has one.
  A dropdown list (the shared `MenuSelect`: the Batch convert, Save As and Export formats)
  follows the same rule: it opens below its trigger, aligned to the trigger's start edge,
  at least as wide as the trigger; right-aligned to the trigger, or shifted, when that runs
  past the window's edge; above the trigger when only that side has room for it, else on the
  side with more room with a max height of that room; never wider than the window less both
  8 px margins, its long rows wrapping instead (`dropdownOf`, which follows the trigger when
  the page scrolls). A list shorter than its content scrolls to its last row and keeps its
  scroll position while it is placed again: its own scrolling never moves it, and a resize,
  the on-screen keyboard or the page's scroll moves the box, not the rows in it (`a dropdown
keeps its place while it scrolls and while the page or window moves it`,
  `packages/ui/tests/menu-position.test.ts`; E2E: `a dropdown in a short window scrolls to its
end`, `e2e/web/menus-in-window.spec.ts`). Tests: `dropdown opens below its trigger when there is room`, `dropdown
flips above its trigger when only that side has room`, `dropdown on neither side gets the
larger room as max height`, `dropdown wider than a phone shifts inside the window`
  (`packages/ui/tests/menu-position.test.ts`); E2E: `a format menu stays inside the viewport
at phone width` (`e2e/web/ui-consistency.spec.ts`).
  The shared File menu places its list and its submenu (Docs File › Export, Open with) with the
  same helpers (`placeDropdown`, `placeSubmenu`), so they keep the 8 px margin on a phone too
  (`File menu and its submenu keep the 8 px margin at phone width`,
  `packages/ui/tests/file-menu.test.ts`).

- **Disabled controls** (owner report 2026-11-10). A disabled control looks disabled:
  greyed label and icon, no hover, no pointer cursor, in both themes. It applies to
  buttons, split buttons, dropdown triggers, selects, menu items, options, tabs, ribbon
  tiles and toggle buttons in the shell and in every editor, whether the control is
  `disabled` or `aria-disabled="true"`. One rule in `packages/ui/src/tokens.css`, outside
  the cascade layers so it wins over the layered base styles, dims the whole control to
  `--disabled-opacity` (0.4), so its label, its icon and any picture in it grey together
  against the theme's own surface; components keep no opacity of their own for the
  disabled state (the artboard editors restate the token in `packages/artboard/src/editor.css`,
  above its reset). Hover and pressed backgrounds apply to enabled controls only
  (`:hover:not(:disabled)`). Disabled controls are exempt from WCAG contrast, but at 0.4
  the label stays legible in both themes. A control that does nothing in the current
  state is marked disabled rather than left clickable.
  A disabled control shows the not-allowed cursor, by one shared rule in the first
  cascade layer of `packages/ui/src/tokens.css` stated `!important`, so no component
  cursor (an own `button { cursor: pointer }`, a ribbon class, a component rule) beats
  it; components keep no disabled cursor of their own (owner report 2026-11-12: disabled
  Save, Undo and Redo showed the hourglass). A control that is disabled because it is
  busy (its work is running) is marked `aria-busy="true"` and shows `wait`, by the same
  shared rules; that is the only other cursor a disabled control has. Tests: `a disabled
control is dimmed by one shared rule` and `a disabled control shows not-allowed by one
shared rule, a busy one wait` (`packages/ui/tests/disabled-look.test.ts`); acceptance
  (`e2e/web/disabled-look.spec.ts`): `<editor>: disabled ribbon controls look disabled`
  for PDF, Docs, Sheets, Slides, Design, Website & App and Music, and `Shell: disabled menu
entries look disabled` (the tab menu; Code & Text has no control that can be unavailable)
  — a disabled control is painted at no more than half an enabled one's opacity, its
  cursor is not-allowed, and hovering it does not change its background.

- **Segmented choices** (UX review V-P9, 2026-11-13). In the editors' segmented control
  (the artboard `Segmented`: the Export dialog's format, size and frame-rate rows, and
  every other user) the chosen option stands out in both themes, not by its text alone:
  it takes its own fill (`--color-segment-on`) and a border (`--color-segment-edge`), tokens
  of `packages/artboard/src/theme.css`, and the border reaches 3:1 against the control's
  track (`--color-ink-100`), as WCAG asks of a control's state. Test: `the chosen segment's
border reaches 3:1 against the track in both themes`
  (`packages/artboard/src/components/ui/Segmented.test.ts`).

- **Tabs.** Each tab shows the file-type icon, the title and a dot when the file has
  unsaved changes. The tooltip states the save status and the kind (Page title and
  tooltip, below). Middle-click or Delete closes the
  tab. Arrow keys move between tabs.
  - **Reordering.** Dragging a tab with a mouse or pen moves it along the strip; a press
    that moves less than 6 px is still a click. Ctrl+Shift+Arrow (⌘⇧Arrow on macOS) moves
    the focused tab one place, Ctrl+Shift+Home or End to either end, in the visual
    direction (mirrored in right-to-left languages), and a screen reader hears the new
    position. On touch screens a drag scrolls the strip, as before. The order is kept
    with the session. Moving a tab never reloads its editor: the editor panels keep the
    order the tabs were opened in. Acceptance (`e2e/web/shell-basics.spec.ts`):
    `dragging a tab reorders the strip and keeps every editor mounted`, `Ctrl+Shift+Arrow
moves the focused tab and the order survives a reload`. Test:
    `moving a tab reorders the strip but not the panels`
    (`apps/web/tests/workspace-tabs.test.ts`).
  - **The active tab stays in view.** When the strip holds more tabs than fit, opening
    a tab or switching to one scrolls the strip, and only the strip, so the active tab
    is wholly visible; the page and the editor do not move (UI audit, 2026-11-17). So does a
    change of the strip's width, such as a narrowed window, also while the tab is renamed; the
    name field is never narrower than a tab (100 px), so the other tabs scroll instead. A tab
    wider than the strip shows its inline start: its left edge, its right edge in
    right-to-left text. The strip shows no scrollbar, since one that takes room would lift the
    tabs off the bar's bottom line; a vertical mouse wheel over it scrolls the tabs, down
    towards the last one (`apps/web/src/bar-extras.ts`, loaded after the first paint; `the wheel
over the tabs scrolls a full strip, down towards the last tab`,
    `apps/web/tests/components/bar-extras.test.ts`). Acceptance (`e2e/web/shell-basics.spec.ts`): `the active tab
scrolls into view in a full strip without moving the page`;
    (`apps/web/tests/components/header-open.test.ts`) `the active tab comes into view from
its inline start, in either direction`; (`apps/web/tests/components/tab-keys.test.ts`)
    `the strip keeps the active tab in view when its width changes, from its inline start in
right-to-left text`, `the strip keeps the tab being renamed in view when its width changes`;
    (`e2e/web/shell-phone-topbar.spec.ts`) `narrowing the window to a phone
keeps the active tab and its close button in view`; (`e2e/web/shell-basics.spec.ts`) `a
tab's name field in the dark theme keeps the active tab's colour and the bar its shade`;
    (`e2e/web/shell-phone-topbar.spec.ts`) `a tab renamed while the window narrows keeps a
usable field in view`.
  - **Playing.** While a tab's document makes sound in the page, the tab shows a small
    speaker after its title, as browser tabs do (owner, 2026-10-26). It is the shell's
    stroke icon (Lucide `volume-2`, 24-unit box, stroke 1.6) at 14 px, just before the
    13 px close icon, in the tab's text colour. Editors report it through
    `EditorContext.onPlaying`, the `playing` message for an editor in a frame, sent only
    when it changes. Sources: Music's playback while it sounds (not while Play still
    prepares the audio, nor the short sound of an entered note); Audio's playback; the
    video viewer's video while it plays unmuted; in Slides, Design and Video, a video or
    audio clip playing unmuted, while editing or in Present, and transition and effect
    sounds (in Present, and their ▶ preview). A remounted or reloaded editor starts
    silent. Tests: `an editor's playing report shows and hides the tab's speaker`
    (`apps/web/tests/workspace-playing.test.ts`), `music reports playback to the shell's
tab` (`apps/music/tests/mount.test.ts`), `an unmuted clip playing and an effect sound
make the editor audible` (`packages/artboard/src/media/audible.test.ts`).
  - **Playback control on the tab** (owner decision, 2026-12-03, Alpha). An editor that
    can control what it plays reports more than "it sounds": `onPlaying(playing, detail)`
    with `detail` = `{ paused, position, length, seekable }` (seconds; `paused`: stopped
    part-way and Play goes on from there), the same fields in the `playing` message. It
    reports a change of `playing`, `paused`, `seekable` or `length` at once and the moving
    position at most 4 times a second (`playbackReporter`, `@gladoffice/platform/playback`).
    It takes the shell's commands `play`, `pause`, `stop` and `seek` (to a position in
    seconds) through `EditorHandle.playback`, the `playback` message for an editor in a
    frame. A report without `detail` (an effect sound alone, an Audio effect's Preview)
    keeps the plain speaker of above, with the label "Playing audio" (`playingAudio`),
    which is not a button.
    - The speaker is a button (a sibling of the tab in the strip, drawn over its own slot
      in the tab, so no control nests inside the tab): a click pauses; on a paused tab it
      shows the speaker without waves (Lucide `volume`) and a click plays on. The click
      never activates or switches the tab. Its name is "Pause playback in ‹tab›"
      (`pausePlaybackIn`) or "Resume playback in ‹tab›" (`resumePlaybackIn`). On a touch
      screen it is a 44 px target, the tab's height, covering only its slot; a playing
      tab is then at least 160 px wide, so a crowded strip never puts the slot over the
      tab's tile. Between Play and the sound starting the tab stays paused (or, in Music,
      playing while the resumed song waits for its audio), so the speaker and the popover
      keep the focus.
    - A 2 px line along the tab's bottom edge, in the accent token (on the selected tab
      just above its accent border), shows the position as
      a share of the length (0–100 %), growing from the inline start (mirrored in
      right-to-left languages); the tab grows no taller. No length, no line.
    - Hovering or focusing the speaker opens, after a short rest, a small popover below
      it ("Playback in ‹tab›", `playbackIn`): Play or Pause (`playbackPlay`,
      `playbackPause`), Stop (`playbackStop`), a position slider (`playbackPosition`,
      spoken as "‹position› of ‹length›", `playbackPositionOf`) that seeks, and the time
      as `m:ss / m:ss`. The slider is disabled where the editor cannot seek; a drag sends
      at most 10 seeks a second, the latest value winning; its last value goes on release,
      within the same limit, and a value still waiting when the popover closes goes then.
      The popover is in the top layer (the strip's scrolling never clips it), Tab moves
      from the speaker into it, and it closes when the pointer and the focus have left
      both, or on Escape wherever the focus is while it is open (the focus goes back to
      the speaker only from inside the popover), an editor frame's too: the frame tells the
      shell of an Escape (the `escape` message) and keeps the key. Its code is a chunk of its own, loaded on
      the first hover or focus of a speaker, never with the shell or a file's opening; the
      service worker precaches that chunk with the shell, so the popover opens offline too
      (coordinator, 2026-12-03; `tools/check-web-build.mjs` checks it).
    - Sources with a transport take the commands:
      - Music (`seek` within the score). A first Play still preparing its audio is
        silent; a later wait for audio (a resume, a seek) keeps the tab playing.
      - Audio: a seek while playing goes on with the same sound, loop and end (no new mix
        or copy of it, one animation loop at most), and the selection stays; in a selection
        played once the seek stays inside the range that started playing (a selection
        changed since does not move it), playing or paused, and a seek past its end ends
        playback there as its natural end does. Stop and the end let the sound's buffer go.
        Play after a
        pause goes on from the paused position, inside a loop too. An effect's Preview is
        not resumable: the tab shows the plain speaker.
      - The video viewer.
      - The Video editor's timeline while it plays or is paused part-way: the commands
        drive the timeline, which drives its clips and audio tracks (a timeline that plays
        only an audio track shows the speaker too). A seek to the end stops there, and a
        timeline played to its end is over, not paused. The timeline counts as sounding only
        when the video has something to hear (`documentHasSound`: an audio track, a shown
        clip neither muted nor at volume 0, or a transition or effect sound, on scenes and
        elements that are not hidden; or a template's music still on its way); a text-only
        video plays without a speaker. Whether there is a sound is read without reading its
        bytes.
      - Otherwise the artboard's clips (Slides, Design): the heard clips pause, play on and
        stop together; `seek`, `stop` and the position follow the clip heard latest (it
        started, or was unmuted or turned up), never a muted one. A paused clip plays on only while it is still on the page; a play the
        browser refuses leaves the tab paused, to try again.
    - The AI does what the speaker does (everything a user can do, AI can do): the
      workspace control's `tab_playback` sends the same commands, and `tabs_list` shows each
      tab's `playback` ([agent-rpc.md](agent-rpc.md), Workspace control; outside agents
      reach it as `live_tab_playback`). The dock asks before it controls another tab's
      playback (`use-other-tab`, as for the other cross-tab tools), and a command that is
      already so (a pause while paused, a play while playing) changes nothing. Tests: `tab_playback controls a tab's playback as
its speaker does, and tabs_list shows it` (`apps/web/tests/control.test.ts`), `the shell
control lists a tab's playback and drives the editor's own transport`
      (`apps/web/tests/control-host.test.ts`), `the dock asks before controlling another
tab's playback, and a no leaves it playing` (`apps/web/tests/control.test.ts`),
      `live_tab_playback forwards a seek in seconds to the app's tab_playback`
      (`packages/cli/tests/mcp-coverage.test.ts`).
    - Tests: `a playback report keeps its detail and a command reaches the editor`
      (`apps/web/tests/workspace-playing.test.ts`), `an editor frame sends the playback
detail and passes the tab's commands` (`apps/web/tests/editor-runtime-playback.test.ts`),
      `the video reports its playback to the tab and takes the tab's commands`
      (`packages/viewer-video/tests/open.test.ts`), `the tab's seek keeps the loop and the
buffer, and resume goes on from the pause`, `the tab's seek stays inside a selection
played once, and stops at its end`, `the played range is the one that started, whatever
is selected since; a paused seek past it ends playback`, `an effect's preview is a plain sound for
the tab, which cannot resume it` (`apps/audio/tests/editor.test.ts`), `the tab stays
paused until a clip plays on, a refused play can be retried, a removed clip never plays`,
      `seek and stop follow the audible clip, not a muted one`, `a clip unmuted while
another plays becomes the one the tab follows`, `a transport (the video
timeline) takes the commands, not the clips under it`, `the video timeline is the tab's
transport: pause, seek, play and stop` (`packages/artboard/src/media/audible.test.ts`),
      `the timeline is audible for the shell's tab only with something to hear, a template's
music on its way included` (`packages/artboard/src/components/video/Timeline-transport.test.ts`),
      `Play waits, not sounds, while the audio context resumes`
      (`apps/music/tests/player.test.ts`),
      `a video has sound from an unmuted clip, an audio track or an effect sound, and none
from text` (`packages/artboard/src/sound/sounds.test.ts`), `the tab's playback popover
chunk is in the shell precache, so it opens offline`
      (`tools/tests/check-web-build-lazy.test.mjs`),
      `the speaker button pauses and
resumes without switching the tab`, `the tab's progress line follows the position`,
      `the playback popover opens on hover and focus and closes on Escape`, `the slider is
disabled when the editor cannot seek` (`apps/web/tests/components/tab-playback.test.ts`),
      `a reporter sends state changes at once and the position at most 4 times a second`
      (`packages/platform/tests/playback.test.ts`), `music takes the tab's playback commands`
      (`apps/music/tests/mount.test.ts`), `the tab's commands pause, resume and seek the
heard clips` (`packages/artboard/src/media/audible.test.ts`). Acceptance
      (`e2e/web/tab-playback.spec.ts`): `a playing tab's speaker pauses and resumes the
music without switching tabs`.
  - **Background tabs rest** (owner decision, 2026-12-03). Every tab lives in one page, and a
    tab behind another is only hidden, so the browser does not slow it down as it does a
    background browser tab. The shell therefore tells each editor whether its tab is in
    front: `EditorContext.front` (a `FrontSignal` from `@gladoffice/platform/front`) for an
    editor in the page, the `front` message for an editor in a frame, whose runtime turns
    it into the same signal. A tab is in front while it is the active tab; Home in front
    puts every tab behind. A new tab opened in the background starts behind.
    Behind, an editor stops what only the eye needs: its rendering and animation loops,
    re-layout driven by resize or intersection observers, live previews, meters and idle
    prefetch; in front again it resumes and draws what changed meanwhile. In front and idle,
    an editor draws on change only: Sheets' grid and cell editors ask for no frames until
    something on them changes; while a song plays, Music places its score cursor ten times a
    second and the compositor glides it between places, and a tab's progress line moves the
    same way (2026-12-07). It keeps what
    the user is waiting for: autosave and recovery, running exports and other long
    actions, and sound that is playing (Music and Audio keep sounding while the score
    scroll, playhead, waveform and meters stop; an Audio sound that ends behind leaves its
    playhead where it stopped; the tab's playback control still reports the sound's position,
    `audio behind reports the sound's position to its tab, not the resting playhead`). A playing video plays on behind with its sound: its scene
    clips and effect sounds follow the playhead, so the playhead still moves, but ten times a
    second on a timer instead of every frame (2026-12-08); a scene it plays into still sounds
    from its start. What only shows stops until the tab
    is back: SVG's playback (looping or not) waits where it is, and so do an animation
    playing in Image (on the frame shown; one opened behind starts when its tab first comes
    to the front) and Image's moving selection outline. Leaving a
    tab never discards the user's work: a recording in
    progress (Audio's Record, Music's Record melody, Video's voice recording) goes on
    recording behind while its level meter and clock rest (a Record melody take that reaches
    its limit behind is still handed over to transcription), and its dialog or take is there
    on return; a chord being typed in Music's chord editor is still
    there too (both are popovers that only Escape or a press in the editor closes). A tab
    opened behind loads its editor's likely parts (No editor before the first open) only
    when it first comes to the front. The measurements behind this
    and their results are in `docs/testing/background-tabs.md`. Tests: `the shell tells
each editor whether its tab is in front`, `a tab opened behind loads its editor's likely
parts only when it comes to the front` (`apps/web/tests/workspace-front.test.ts`), `a
framed editor's front message reaches its context signal`
    (`apps/web/tests/editor-runtime-front.test.ts`), `a front signal reports each change
once` (`packages/platform/tests/front.test.ts`), the editors' own tests named in
    `docs/testing/background-tabs.md`, and (`e2e/web/background-tabs.spec.ts`, Chromium)
    `a hidden tab's editor runs almost no animation frames` and `a playing video, a looping
drawing and a playing GIF rest behind Home and play on in front`.
  - **Names** (owner decisions, 2026-11-10). A document has one name, its tab's: the
    editors show no name field of their own (Design, Website & App and Slides lost theirs
    from the top bar). A new document is "Untitled …" in the interface language; an
    opened or saved file is its file name, extension included. The name is renamed in
    three ways, all to the same inline field on the tab:
    - a double click on the tab;
    - the tab's menu › Rename (below);
    - File › Rename… in every editor (the shared File menu, `rename`, after Save As). The
      menu sends `gladoffice-rename-request`; an editor in a frame passes it on as the
      `rename` command.

    In the field Enter or leaving it keeps the name, Escape keeps the old one, and an
    empty or blank name keeps the old one. A file's name keeps its extension: a name typed
    without it, or with another one, gets the file's own added. The new name shows at
    once in the tab, the browser title, Recent files and the editor (`EditorHandle.rename`,
    the `rename` message, with the name's stem: Design, Website & App and Slides name the
    document with it, which a website's exported `<title>` uses), and the next save uses
    it with the format's extension (`fileNameFor`). An editor's own title reports
    (`onTitle`) no longer rename a tab the user named. A new document keeps its
    "Untitled …" against its editor's reports until the editor reports a real name
    (`onTitle(title, true)`, the `title` message's `named`: the user named the document
    inside the editor). A Design, Slides, Website & App or Video editor that opens a `.glad` file
    does not report the name kept inside it, which can still be "Untitled design" after the first
    save: the tab keeps its file's name, or the session's. A name given later, by the
    assistant's `renameDocument` for example, is a real one, after a reload too. Tests:
    `an untitled tab takes a real name its editor reports and
keeps its own otherwise` (`apps/web/tests/workspace-rename.test.ts`), `a design file keeps its tab
named as the file, and a later rename in the editor reaches it`
    (`packages/artboard/src/mount.test.ts`).
    The name is kept with the session.
    On disk (`platform.files.rename`):
    - in the desktop app a file on disk takes the new name in its folder, after a save still
      running, and nothing is said (decision 2026-12-17). The main process does it
      (`rename_file`, [desktop-file-access.md](desktop-file-access.md)) for a path the user
      granted, and never over a file that has the name. Where it cannot (the name is taken or
      not allowed there, a read-only folder, a file system that cannot promise not to replace,
      a link, a document folder), the file is left and it goes as in a browser, next. A tab that
      still has the new path, its own file gone from there, asks where on its next save (`a file
renamed to the path of a document whose file is gone is that path’s only document`,
      `packages/platform/tests/desktop.test.ts`);
    - in a browser a file with a handle is never renamed in place. `FileSystemFileHandle.move()` replaces a
      file that already has the name (Chromium 151 with its web platform experiments on, and
      in the private file system of Chromium and Firefox), a handle cannot tell whether there
      is one, and Chrome 158 refuses every move of a file on disk (tried 2026-12-23). So the
      handle is forgotten and the next Save, also
      after the file is reopened from Recent, writes a new file under the new name, with
      the save picker suggesting it (as Save As); the old file stays as it was, and the
      notice says so: "This browser cannot rename the file on disk…" on the web, "The file
      on disk keeps its old name…" in the desktop app, which has no browser to blame
      (`renameSavesAnewDesktop`; owner decision, 2026-12-17). A file kept on disk only (`away`) keeps its
      stored handle, or Recent files would lose it: this session's next Save asks where, and
      opened again in a later session it is the old file under its old name (`a renamed file
whose copy went stays listed, and this session asks where to save it`,
      `packages/platform/tests/copy-limit.test.ts`);
    - a document never saved, or saved by download, has no file to rename: its next save
      or download takes the new name.

    Tests: `a renamed name keeps the file's extension and ignores a blank one`, `the
saved file takes the tab's name and the capture's extension`, `a copy's name keeps the
extension at the end` (`apps/web/tests/doc-name.test.ts`); `renaming a tab updates its
name, the editor and the next save`, `a rename the browser cannot do on disk makes the
next save ask where`, `the desktop app's notice for a rename it cannot do on disk names no
browser`, `an unsaved document is named on its first save`, `an editor's
title report does not undo a rename`, `Duplicate opens an unsaved copy named as a copy
beside the tab`, `Close tabs to the right closes only those and stops at a Cancel`,
    `Close all tabs closes every tab, stops at a Cancel and then shows Home`
    (`apps/web/tests/workspace-rename.test.ts`); `a file with a handle is saved anew, never
moved over a file that has the name`, `a file without a handle only changes its recent
name` (`packages/platform/tests/platform.test.ts`); `a rename moves the file on disk after a
save still running, and one that has the name stays` (`packages/platform/tests/desktop.test.ts`). Acceptance (Chromium,
    `e2e/web/tab-names.spec.ts`): `a double click renames the tab and the page title`,
    `Escape and an empty name keep the old name`, `the tab menu renames, duplicates and
closes`, `File › Rename renames the tab`, `Close tabs to the right closes only those`,
    `Close all tabs closes every tab and shows Home`,
    `the artboard top bar has no name field`.

  - **Names never come from a template** (owner decision, 2026-11-25). In Slides, Design,
    Website & App and Video a template gives a document its content, never its name:
    - a new document from a template (Home's gallery and its "Use this template", a
      `#/templates/<id>` link, the workspace control's `document_new` with a template,
      the editor template library's New file) is "Untitled …" of the template's kind, in the
      interface language, as a blank document of that kind is: "Untitled presentation",
      "Untitled design", "Untitled website" (sites and apps) or "Untitled video"
      (`untitled_slides`, `untitled_design`, `untitled_web`, `untitled_movie`, chosen by
      `templateEditor`; there is no numbering);
    - a template taken in place by an empty document (Use this template on the editor
      template library's preview page) and every apply to a document with content (Apply
      to every slide or page, Apply to this slide or page, Replace the whole design, Add
      this page, Use this layout on the current page) leaves the name as it was.

    Tests: `a document made from a template keeps the untitled name`, `a template from
Home is named as a blank of its kind in the interface language`, `the Templates panel's
New file opens an untitled document` (`apps/web/tests/workspace-rename.test.ts`),
    `replacing the whole design keeps the name`, `New file opens the template as a new
document and leaves this one unchanged`
    (`packages/artboard/src/components/panels/templates.test.ts`), `an untitled design that
takes a template in place keeps its name` (`packages/artboard/src/mount.test.ts`), `taking a template never renames the
document` (`packages/artboard/src/utils/take-template.test.ts`), `a template chosen for
an empty design applies in place and keeps the untitled name` (E2E,
    `e2e/web/libraries.spec.ts`), `a template from Home keeps the untitled name and the
first save suggests its title`, `in German a template link is untitled and a renamed
document saves under its name` (E2E, `e2e/web/tab-names.spec.ts`).

  - **First save suggests the first page's title** (owner decision, 2026-11-25). While a
    Slides, Design, Website & App or Video document still has its kind's default name
    (the tab's `named` and `renamed` flags are both false and it was not opened from a
    file, `fromFile`: never a comparison with the "Untitled …" text, so it holds in every
    language and after a language switch), its first save suggests a name taken from the
    first page's (a video's first scene's) title, as Word takes a document's first line:
    the text element whose role or placeholder is `title`, else the page's largest text
    (the top-most of equals). The editor reports that text with the capture
    (`EditorCapture.firstTitle`, user saves only); the shell trims it, joins its
    whitespace, drops characters a file name cannot hold and keeps at most 60 characters
    (`firstSaveStem`), and uses it as the save picker's `suggestedName`, the desktop save
    dialog's name or the download's name. A page without text suggests the tab's
    "Untitled …". Only the suggestion changes: the document is not renamed until the
    file is written under the name the user chose. A document the user renamed (the tab,
    File › Rename…, the document's own name) suggests that name; a document opened from
    a file is saved under the file's own name. Tests: `the first save suggests the first
page's title`, `a page without text suggests the untitled name`, `a renamed document's
first save suggests its own name`, `an opened file is saved under its own name`, `the
first save suggests the title in German and Chinese and a renamed document keeps its
name` (`apps/web/tests/workspace-rename.test.ts`), `the suggested name is trimmed, on one
line, without characters a file name cannot hold and at most 60 characters`
    (`packages/platform/tests/file-stem.test.ts`), `the first page's title is its title element,
else its largest text, else the top-most` (`packages/artboard/src/utils/first-title.test.ts`).

  - **Exports are named as Save As names the document** (owner decision, 2026-12-09). In
    Slides, Design, Website & App and Video every export (each format of the Export dialog,
    the captions' subtitle file, File › Open the code, and the workspace control's
    `document_export`, which runs the same `exportAs`) is named with the stem Save As
    would suggest, never "Untitled …" while the first page has a title: the name of the
    file the document was opened from or last saved as, or the name the user gave it (a
    rename, File › Rename…, the document's own name), whichever came last; else, while it
    still has its untitled name, the first page's title through `firstSaveStem`
    (`@gladoffice/platform/file-stem`, the one the shell's first save uses); else the
    untitled name. A deck whose first slide's title is "Smoke text one" exports as
    "Smoke text one.pdf". An export of something other than the document (a living
    picture) keeps its own name. Tests: `an export is named as Save As names the document`
    (`packages/artboard/src/utils/first-title.test.ts`), `an untitled deck exports under its
first slide's title, a renamed or saved one under its name` (`packages/artboard/src/mount-exports.test.ts`), `the Export dialog names the file as Save As names the document`
    (`packages/artboard/src/components/dialogs/ExportDialog.test.ts`), `the subtitle file is named
as Save As names the document` (`packages/artboard/src/components/video/captions-io.test.ts`).

  - **Page title and tooltip** (owner decision, 2026-11-10). The browser's title is
    "_name_ · GladOffice _Kind_", after a "• " while unsaved; Home keeps the app's own
    title and the favicon stays GladOffice's. The tab's tooltip is "_name_ — _state_ —
    _Kind_". _Kind_ is the editor's kind in the interface language: Document,
    Spreadsheet, Presentation, PDF and Design are Home's card names (`label_*`); a
    website is Website (`kind_site`), an app App (`kind_app`), Code & Text Code
    (`kind_code`) and Music & Scores Music (`homeMusic`). A design or Slides tab follows
    the kind of document it holds (a deck in Design is a Presentation, a video a Video,
    `label_movie`). Tests: `the page
title and the tooltip name the kind in English and Chinese` (`apps/web/tests/doc-name.test.ts`).
  - **Tab menu** (owner decisions, 2026-11-10). A right click on a tab, or the context
    menu key or Shift+F10 on a focused tab, opens its menu, in the shared File menu's
    look: Rename, Duplicate, Close, Close other tabs, Close tabs to the right, Close all
    tabs (owner, 2026-11-17). From the
    keyboard it opens under the tab; arrows, Home and End move in it, Enter chooses, and
    Escape closes it and gives the tab its focus back. The list is built so more items
    can be added.
    - Duplicate opens a copy of the document as it is now in a new tab beside it, named
      "_name_ (copy)" (`copyName`), unsaved and with no file behind it: its first save
      asks where.
    - Close, Close other tabs, Close tabs to the right and Close all tabs close one tab
      after another through the same path as the tab's close button (its unsaved-changes
      question, linked tabs and long actions); Cancel stops there. Close other tabs is
      disabled for the only tab, Close tabs to the right for the last one. Close all tabs
      closes every tab in the strip's order, the right-clicked one included, and once
      none is left the app shows Home.
- **Language menu.**
  - The app and static site top bars share FontPixel's header-menu motion (owner,
    2026-10-26): opacity 0 → 1 and scale 0.8 → 1, from top center, over 200 ms with
    `cubic-bezier(0.24, 0.22, 0.015, 1.56)`. The same list stays mounted as it opens
    and closes. Both opacity and scale reverse on close before display becomes none.
    A closing menu cannot receive input. Opening uses
    `@starting-style`, and display uses `allow-discrete`. A browser that cannot
    transition `display` (Firefox 153) closes the menu at once, still out of reach of
    input. With `prefers-reduced-motion: reduce`, both directions are immediate, without
    movement.
    The static disclosure also keeps its exit visible until the transition finishes,
    including without JavaScript. Only the exit has that transition
    (`::details-content`, `content-visibility`): on an opening disclosure it kept Arrow
    Down's focus from reaching the page's language in Chromium and Firefox, and dropped it
    to the page as the transition ended in WebKit, where Escape and the arrows then did
    nothing (2027-01-01). Acceptance (`e2e/web/topbar-motion.spec.ts`):
    `the site language menu opened with Arrow Down keeps the focus on the page’s language`,
    `the app language dropdown opens and closes with the shared pop transition`,
    `the site language dropdown opens and closes with the shared pop transition`,
    `the site language dropdown without JavaScript opens and closes with the shared pop transition`,
    `the app language dropdown opens and closes without motion when reduced motion is preferred`,
    `the site language dropdown opens and closes without motion when reduced motion is preferred`,
    `the site language dropdown without JavaScript opens and closes without motion when reduced motion is preferred`.
  - A language icon. Hovering it (mouse) or tapping it (touch) opens a menu that lists each
    language in its own script; keyboard focus opens it too, and Enter or Space on the
    button toggles it. Focus returning to the button after a choice or Escape does not
    reopen it. Tests (`apps/web/tests/components/language-menu.test.ts`):
    - `the language menu opens on keyboard focus and Enter toggles it closed and open`
    - `choosing a language from the keyboard closes the menu and keeps it closed`
    - `a press on an item that takes no focus keeps the menu open (Safari)`
  - Focus that moves to another element outside the menu closes it; focus that moves to
    nothing does not, since Safari focuses no link or button on a click and a press on an
    item would otherwise close the menu before its click lands. A press outside closes it.
    The top bar's other menus (`hover-menu.ts`), the static pages' language menu and their
    links disclosure (`site/language-menu.js`) and the Help pages' menu (`site/site-menu.js`)
    follow the same rule (`e2e/web/site-pages.spec.ts` on macOS WebKit).
  - Choosing a language switches immediately: the shell, open editors and the AI panel
    all re-render.
  - The page is not reloaded, and the scroll position and unsaved work are kept.
  - The choice is stored in `localStorage['gladoffice.ui.language']`. Until the user chooses, the
    first supported browser language is used.
  - Every item lies wholly inside the window, left-to-right and right-to-left. On
    phones (640px and narrower) the menu hangs from the header's end edge, not from
    the button, which can sit nearer the middle than the menu is wide. A menu taller
    than the room below the header scrolls inside itself; the page never scrolls.
  - Acceptance (`e2e/web/narrow.spec.ts`, Chromium, Firefox and WebKit):
    `the en language menu stays inside the window and scrolls when taller at 390 × 844`,
    the same for `ar` and `he` (right-to-left), and each `… at 320 × 640`.
- **Theme toggle.** Two states. It shows a sun in light mode and a moon in dark mode.
  The first visit follows the system. A choice is stored in
  `localStorage['gladoffice.ui.theme']`.
  - The app page declares `<meta name="color-scheme" content="light dark">`; a chosen
    theme narrows it to that scheme (`setTheme`, `apps/web/src/protocol.ts`), so the
    browser's own parts (scroll bars, form controls, the canvas before the CSS) match.
    Acceptance: `the page declares both color schemes and the theme toggle narrows it to
the chosen one` (`apps/web/tests/components/color-scheme.test.ts`).
  - Home and static site pages share the circular reveal implementation and CSS:
    520 ms with `cubic-bezier(0.4, 0, 0.2, 1)`. Acceptance (`e2e/web/theme.spec.ts`):
    `static page themes spread from the toggle with Home timing`,
    `static page themes switch immediately with reduced motion or without View Transitions`.
  - The new theme spreads from the button in a growing circle (a View Transition, as
    on fontpixel.com), open editors included: the shell waits for the editor frames
    to take the theme before the new picture is taken. From the command palette the
    circle starts at the window's centre. Without View Transitions, with reduced
    motion, or before the circle's code is in (the shell fetches it right after its first
    paint), the theme switches at once. Acceptance: `the theme spreads from the toggle
in a circle`, `with reduced motion the theme switches without a transition`
    (`e2e/web/theme.spec.ts`); `the reveal circle reaches the farthest corner`
    (`apps/web/tests/theme-reveal.test.ts`); `the theme switches at once until the circle is
loaded, then spreads` (`apps/web/tests/components/theme-toggle.test.ts`).
- **Icon hover motion** (owner decision, 2026-12-05). Some icons inside links and buttons
  move when hovered or focused from the keyboard (`:focus-visible`), the same everywhere
  they appear: the top bar's tools on Home, the static site pages, the style site, the Help
  site and the developer docs (they share the top bar), the top bar's New "+" and its other
  "x" (the Agent bridge's Disconnect, the desktop window's Close), and on Home every arrow
  (move a card left or right, a section up or down, the strips' scroll arrows and See all),
  every "x" (hide a card or section, remove a recent file, dismiss the install hint), every
  magnifier (the template, music and recent-file searches) and the Music cards' play
  triangle.
  - Per icon: the language icon (a Chinese character and an A) draws its strokes by
    hand, both glyphs at the same time, once; the sun's rays extend outward and back; the
    moon's crescent rocks and a small star twinkles once; Download's arrow moves down and
    back; AI flashes two small sparkles at its top right and bottom left, once; the gear
    turns slowly and continuously about its own centre (the gear group turns inside the
    icon, not the whole icon, which wobbled off its axis on screen; owner, 2026-12-08); the circled i rocks clockwise then anticlockwise once; "+"
    draws its horizontal then its vertical stroke; "x" draws its left-falling stroke (top
    right to bottom left) then its right-falling one; every arrow pokes out in its direction
    and back; the magnifier and the play triangle grow while hovered and shrink back on
    leave.
  - Continuous motions play only while hovered or focused; a one-shot motion plays again on
    each new hover. Nothing moves the layout; colours stay theme tokens.
  - Not animated: the GitHub mark (GitHub's logo guidelines ask that it not be animated or
    altered; owner decision, 2026-12-08), the editor, viewer, card and file-tab kind icons, "…" menus, the favourite
    star, the phone menu and its items, the file tabs' "x", and every icon elsewhere.
  - Only at full motion: the page carries its motion level as `<html data-motion>`
    (`full`, `reduced` or `off`: the Motion setting, else `prefers-reduced-motion`; motion.md
    1.5), set by the app at start and on every change of the setting or the system, and by
    the sites' theme script; a Motion choice changed in another page of the origin (the
    `storage` event) or by a settings import applies at once, the Settings dialog's Motion
    choice included, and a choice made in the page lasts for the visit where storage refuses
    it, for the players too (`motionLevel()` returns it; Follow the system included). The recent files' magnifier also grows while its field
    has keyboard focus. One stylesheet, `packages/ui/src/icon-motion.css`, keyed by
    `data-icon-motion` on the `svg` (and `data-icon-part` on its parts), plays only under
    `data-motion="full"`; the static pages, the style site, the Help site and the developer
    docs load it with their CSS, the app after its first paint (with the middle-click chunk,
    so no first open carries it).
  - Acceptance (`apps/web/tests/components/icon-motion.test.ts`): `every listed top bar icon
carries its motion and the excluded ones none` (the phone menu's included), `the top bar's
"+" and the window's Close carry their motion, the other window buttons none`, `the drawn
strokes are the icons as at rest, in writing order`, `the motion level follows the setting
and the system`, `the motions play only at full motion and use no colour of their own`;
    `Home's arrows, x, magnifiers and play triangle carry their motion`
    (`apps/web/tests/components/home.test.ts`), `the Home music play triangle, search and
arrows carry their hover motion` (`home-music.test.ts`), with the template strip's arrows
    (`packages/artboard/src/gallery/TemplateStrip.test.ts`) and search
    (`template-shelf.test.ts`); `the static pages carry the icon motion stylesheet and mark
the motion level` (`apps/web/tests/site-pages.test.ts`); end to end (Chromium,
    `e2e/web/icon-motion.spec.ts`) `hovering a top bar icon animates it at full motion` and
    `hovering a top bar icon animates nothing at reduced or no motion`, in the app and on a
    static page (the GitHub mark still, the gear's centre fixed while it turns), `the recent files' magnifier grows
while its field has keyboard focus`; `a motion choice lasts for the visit when storage
refuses it`, `another tab's or an imported motion choice applies at once`
    (`icon-motion.test.ts`), `the Motion choice shown follows an import or another tab while
the dialog is open` (`settings-dialog.test.ts`); the style and Help sites' builds carry the stylesheet.

## Site footer

One footer (owner decision, 2026-11-02) ends the app's Home panel, every static site page
(About, Privacy, Licences & credits, Connector, 404; site-pages.md) and every style-site page
(styles-site.md). It is one component, `SiteFooter.svelte`, with its links built by one
function (`siteFooterLinks`, `apps/web/src/site-footer.ts`) and its CSS in one file
(`apps/web/src/site-footer.css`). Home renders it in the app; the static pages and the style
site take its server render from the static pages' renderer (`apps/web/config/site-pages.ts`;
the style site through `siteChrome`, like its top bar).

- **Content, in this order:** the GladOffice logo with its wordmark, a link to the main
  site's home (`/`; the main site's home has no per-language address), named by the shell's
  `brandHome` ("GladOffice home"); then **Styles** (the style site's home in the page
  language, `/<lang>/styles/`), **Help** (the Help site's hub in the page language,
  `/<lang>/help`, the language first; help-site.md, owner decisions 2026-11-12 and
  2026-12-01), **Licenses** (the short label of the
  top bar, the page itself keeps its title Licences & credits), **Privacy**, **About** (the top
  bar's and the Information menu's order, owner decision 2026-11-20) and last **GitHub**
  (`https://github.com/gladoffice/gladoffice`, never translated).
- **Labels** are the top bar's: the static pages' `navStyles`, `navHelp`, `navAbout`,
  `navPrivacy` and `navLicenses` in the page language; in the app the shell's `footerStyles`,
  `footerHelp`, `footerAbout`, `privacyLink` and `footerLicenses`, which equal them in
  every language.
- **Addresses** follow the top bar's: relative on the static pages (with `data-file-href` for
  `file://` previews), from the site root on 404 and on the style site, and in the app the
  page in the interface language, or the English page when the site has none in it.
- **New tabs.** GitHub is external: `target="_blank" rel="noopener noreferrer"`, described
  by the footer's own visually hidden "opens in a new tab" (`opensInNewTab`; the static
  pages' label, the shell's key of the same name). In the app every footer link opens in a
  new tab (so open documents stay) and carries the same hint; the logo stays in the app.
- **Current page.** The link to the page shown has `aria-current="page"`: the logo on Home,
  About, Privacy or Licenses on their page, Styles on every style-site page, Help on
  every Help page; none on
  Connector and 404.
- **Look.** Theme tokens only, in both themes; a centred row that wraps, the logo first
  (mirrored order in right-to-left languages); links in the secondary text colour, the
  current one in the text colour, an underline on hover; the logo's smile redraws on hover
  as in the top bar; a focus ring on every link; a pointer cursor; tap targets at least
  44 px on touch screens (`pointer: coarse`); no sideways scroll at 320 px (280 px best
  effort). On the style site it reads the page's colours (the style's on a style page, the
  occasion's under Today's style; styles-site.md).
- **Licence line** (owner decision, 2026-11-28; NOTICE.md). On the Styles and Help sites
  only, a last line under the links says what their content is under: `footerLicence`,
  "Text CC BY-SA 4.0 · Pictures CC0 · Code Apache-2.0", each licence name a link to its
  legal text: CC BY-SA 4.0 and CC0 to creativecommons.org (external, so a new tab with
  `rel="noopener noreferrer"` and the footer's hint), Apache-2.0 to the site's own
  `/licenses/LICENSE`. Home and the static pages show no licence line. Acceptance:
  `the Styles and Help footers end with the licence line, its Creative Commons links in a
new tab` (`apps/web/tests/site-pages.test.ts`).
- Acceptance: `the site footer lists the logo, Styles, Help, Licenses, Privacy, About
and GitHub in that order` (`apps/web/tests/site-footer.test.ts`),
  `Home's footer is the site footer with every link in a new tab`
  (`apps/web/tests/components/home.test.ts`), `the static pages and the style site share
one footer with the same links in every language` (`apps/web/tests/site-pages.test.ts`),
  `the site footer is the same on Home, About and a style page, and GitHub opens in a new
tab` (`e2e/web/site-pages.spec.ts`).

## Home

- **Layout.** Content keeps to a centred column (at most 1372 px wide). The create cards
  and the whole template strip (its title row, category chips and cards) span the
  whole panel, inside the same side gutter. On a 1366 × 657 window (a common laptop) the template strip's
  heading shows without scrolling. At 650 px and narrower the template, music and
  recent-file searches each take a row of their own, as wide as the section (2026-12-25;
  beside a long See all no typed word showed), and Home has no horizontal page scroll.
  Acceptance: `Home searches take a row of their own on a phone`
  (`e2e/web/home-music.spec.ts`), `the create cards and template rows
span the window on a wide screen`, `Templates show without scrolling on a laptop
window` (`e2e/web/layout.spec.ts`).
- **Heading first** (2026-11-27, mobile LCP; docs/perf.md). When the app starts, the
  first frame holds the top bar and Home's heading only; the create cards, the sections
  and the site footer follow in the next task, after that frame has painted
  (`nextPaint`). The heading is Home's largest text, so it paints without waiting for the
  cards' work, and what follows appears below it without moving it. Home's panel keeps
  its scrollbar's room (`scrollbar-gutter: stable`), so the cards' arrival never narrows
  the column. That room comes off the inline-end gutter (Home measures it as
  `--home-scrollbar`), so the column is as wide as with no scrollbar and the create rows
  keep the sums of Balanced create rows (6 + 5 at 1366 px, 2026-11-27). A new link
  (`/#/new/<type>`) opens its tab only after that first frame.
  Mounted on its own (the unit tests), Home draws everything at once.
  The app mounts without waiting for the browser's storage, which another window can hold for
  seconds; only what is read from it (tabs, Recent files, the AI settings) comes later (`a second
window opens while the first stores a very large recovery copy`, `e2e/web/multi-tab.spec.ts`).
  On a phone (650 px wide or less) the page's HTML already holds an empty top bar and Home's
  English heading and note (2026-12-10, mobile LCP; docs/perf.md, Heading in the HTML), so
  they paint after the HTML and CSS, before the app's JavaScript has loaded; the app's script
  and its preloads load at low priority so the stylesheets come first. The page's inline
  theme script shows them only when the app will start in English on Home with its heading
  shown: no `?lang=`, an empty address or a new link (`#/new/…`), the heading not hidden in
  Settings, and the stored language English or, with none stored, a first browser language
  that is English. The app's first mount replaces them in the same task, at the same place,
  so nothing flashes or moves; any other case, a wider window or a refused script shows
  nothing until the app mounts, as before. Acceptance: `the page's HTML shows Home's English
heading only when the app starts in English on Home` (`apps/web/tests/site-pages.test.ts`),
  `on a phone Home's heading paints from the HTML before the app's script, where the app
draws it` (`e2e/web/startup-performance.spec.ts`), `Home draws its heading first and the rest
after the first paint`, `Home takes its scrollbar's
room off the inline-end gutter, so the create rows keep their sums`
  (`apps/web/tests/components/home.test.ts`), `Home create cards wrap into two balanced rows
of up to seven (6 + 5 for eleven), never a lonely card` (`e2e/web/home-layout.spec.ts`).
  Home's panel observer (its scrollbar's room) and the tab strip's observer take the sizes
  from their entries or measure in the next frame, never in the callback: WebKit can report
  sizes before a lazy stylesheet has loaded, and a layout read then forces the layout it held
  back, which it reports as a ResizeObserver loop error (2026-12-20). The format bubbles'
  shared observer (`apps/web/src/format-fit.ts`) and the music row's (`HomeMusic.svelte`)
  measure in the next frame too: the bubbles' observer reported that error in WebKit as
  an editor opened from Home (release suite, 2026-12-21; blocking it alone in a probe
  removed it), and so does the template strip's (`TemplateStrip.svelte`; its read reported the
  error in 2 of 75 loads of Home in WebKit, 2026-12-22). Acceptance: `the scroll arrows follow
the cards, not only the row’s size` (in the next frame;
  `packages/artboard/src/gallery/TemplateStrip.test.ts`), `Home starts without a page error, its
stylesheets still loading or not` (`e2e/web/home-layout.spec.ts`), `format bubbles measure
in the frame after their observer reports` (`apps/web/tests/components/format-fit.test.ts`);
  E2E `<kind>: opens with no console error` (`e2e/web/ui-consistency.spec.ts`).
- **Balanced create rows** (owner, 2026-11-11; two rows of up to seven, owner,
  2026-11-12). The create cards wrap into rows that differ by at most one card, the
  fuller rows first, never a lonely card on its own row. A row holds at most seven
  cards, so up to seven cards make one row and eight to fourteen make two (nine give
  5 + 4, eleven 6 + 5, fourteen 7 + 7) wherever the window has room for them. More rows
  come only when the window is too narrow for that at the cards' minimum width, and
  then the fewest balanced rows that fit. A card is at least 199 px wide (owner,
  2026-11-12: the largest minimum that still fits six columns with their 12 px gaps in
  the 1258 px create section of a 1366 × 657 laptop window, so eleven cards make 6 + 5
  there; it was 212 px). The owner's rule is c = ceil(n / 2) columns, at most seven;
  where that many do not fit, it is generalised in the same spirit (2026-11-14, after
  thirteen cards fell to two columns on a window with room for six): with n shown cards
  and room for at most m columns (cards at least 199 px wide, the usual column gap), let
  k = min(m, 7); the grid takes the fewest rows r for which c = ceil(n / r) <= k (for
  eight cards or more that is r >= 2, so c = ceil(n / 2) wherever it fits), and has c
  equal columns. The n cards fill r rows that differ by at most one card, the fuller
  rows (c cards) first and the others c - 1; each shorter row after the first starts at
  the first column. For eleven cards: room for six or more columns (a window from
  1362 px wide: 1366 and 1440 px windows and wider) gives 6 + 5, 4 or 5 (a 1100 px or a
  900 px window) gives 4 + 4 + 3, 3 gives 3 + 3 + 3 + 2, 2 gives 2 + 2 + 2 + 2 + 2 + 1
  and 1 (phones) gives one column. For thirteen: room for seven gives 7 + 6, 5 or 6
  gives 5 + 4 + 4, 4 gives 4 + 3 + 3 + 3. For fourteen: room for seven gives 7 + 7, 5 or
  6 gives 5 + 5 + 4, 4 gives 4 + 4 + 3 + 3. Cards still stretch to their column; a
  shorter row starts at the inline start (mirrored right to left). The room m comes
  from a container query on the create section; the column count and the row starts
  for each m follow from the card count alone (Home sets them per m as custom
  properties, `src/home-rows.ts`, no measuring), so it holds for any number of shown
  cards.
  Acceptance: `Home create cards wrap into two balanced rows of up to seven (6 + 5 for
eleven), never a lonely card`, `thirteen cards make 5 + 4 + 4 where six columns fit`
  (`e2e/web/home-layout.spec.ts`), `balanced rows differ by at most one card for every
count`, `the spec table for nine, eleven, thirteen and fourteen cards`, `every count
from eight to eighteen takes ceil(n / r) columns for the fewest rows r that fit`,
  `eleven cards make 6 + 5 on a 1366 px laptop window (owner, 2026-11-12)`
  (`apps/web/tests/home-rows.test.ts`).
- **Compact create cards on short windows** (owner decision, 2026-11-12). On a desktop-wide window (wider
  than 1050 px) that is at most 760 px tall, the create cards are compact: the
  description shows on exactly one line, a longer one ends in an ellipsis and its full
  text stays in its title attribute (owner decision, 2026-11-20: it was visually hidden
  before, and a 1280 × 591 laptop showed only icons and names), the card padding
  is 9 px instead of 14 px and the row gap is 6 px tighter, so that with 14 kinds
  (5 + 5 + 4 on a 1366 × 657 window) the Templates heading still shows without
  scrolling. The format bubbles, the template counts, the gaps between cards and the
  balanced rows stay as they are. The spacing between Home's sections is a little
  tighter too (owner decision, 2026-11-20, so the Templates heading also shows on a
  1280 × 591 laptop): top bar to heading 24 px instead of 36 px, heading to cards 23
  instead of 30, cards to Templates 21 instead of 28, Templates to Music 22 instead of
  28, Music to Recent files 24 instead of 30 and Recent files to the footer 22 instead
  of 28. Taller windows and the tablet and phone layouts are unchanged. Pure CSS
  (a width and height media query).
  Acceptance: `create cards are compact on a short desktop window and full on a tall one`
  (`e2e/web/layout.spec.ts`), `the stylesheet makes the create cards compact on short
desktop windows`, `the stylesheet tightens Home's section spacing a little on short desktop
windows` (`apps/web/tests/home-compact-cards.test.ts`), `Templates show
without scrolling on a laptop window` (`e2e/web/layout.spec.ts`).
- **Heading:**
  - The slogan as the page heading: "One free office to rule them all. No account, no
    tracking" (owner decision, 2026-11-20; was "Free office suite in your browser, no
    account, no tracking", 2026-11-09). Translations adapt the allusion rather than
    translating it word for word
  - Note: "Open-source office suite, browser & desktop, purely static & local. Optional AI with your own API key, or
    Claude / Codex / other AI subscription through MCP"
  - Neither the heading nor the note ends with a full stop, in any language (owner,
    2026-10-26); nor do the page title and the meta description (owner, 2026-11-20)
  - An **Open or drop a file** button (localized, including the owner-specified Simplified Chinese wording) with the platform shortcut (⌘O on macOS, Ctrl+O elsewhere).
    Hover or keyboard focus folds the front flap fully shut in 120 ms, then opens it
    slowly over 520 ms with ease-out back to its resting, tilted-open shape (owner,
    2026-10-26). The SVG flap transforms around its bottom edge, forming a clearly
    closed folder before opening, and plays once per hover or keyboard focus. The
    background colour transitions over 180 ms. Reduced motion keeps the colour
    transition without icon movement. Acceptance (`e2e/web/home-layout.spec.ts`):
    `Home Open quickly closes its folder then slowly opens once on hover and focus without motion when reduced`.
- **Links to routes** (owner decision, 2026-10-29; clicks amended 2026-11-20). A control that
  goes to a route is an `<a href>` to that route, so the address can be copied and a modified
  click can still reach the browser. A plain primary click keeps the in-app behaviour (the
  preview over the gallery, the gallery dialog, a new document) (`plainClick`,
  `packages/ui/src/plain-click.ts`). The other clicks follow the **middle click** setting
  (Settings › Links; owner decision, 2026-11-20):
  - **By default** (and always in the desktop app) a middle click, and a Ctrl or ⌘ click, on
    a control that creates or opens a document (each Home create card, `#/new/<type>`; a
    template's Use this template; a recent file; marked `data-opens-document`) opens it in a
    new GladOffice tab, as a plain click does; a middle click on any other in-app link acts
    as a plain primary click. Shift and Alt clicks, and a Ctrl or ⌘ click on other links,
    stay the browser's. Links to other sites (`target="_blank"`) and links that open a page
    of ours in a new tab are not in-app links and keep the browser's behaviour. One listener
    on the document (`inAppClicks`, in the shell and in each editor's frame, loaded after
    the first paint in a lazy chunk of its own, so it is in no first open) turns such a
    click into a plain one on the same control, so every control keeps one handler. While it
    listens, the document's root element carries `data-in-app-clicks` (`the document says
while the rule listens, so nothing clicks before it is in place`), which tests wait for.
  - **With "Open links in a new browser tab on middle click" on** (web only), a middle,
    Ctrl or ⌘ click is the browser's again: a new browser tab (the rule of 2026-10-29).
    Actions that go nowhere (Hide, Move, the format bubbles) stay buttons. Links look like
    the controls they replace, with a hover state and `cursor: pointer`. On Home and the
    templates side these are links: each create card (to its New link, `#/new/<type>`), the
    template count on Presentation, Design, Website & App and Video (to the gallery on its
    category), the SVG Vector card's asset count (to `#/new/svg?assets`, the SVG assets
    dialog; svg-editor.md, SVG assets), the Image card's image count (to `#/new/image?library`,
    the Image editor with the image library browser open; image-editor.md, Image library), the category chips and See all (to the gallery's addresses), every template
    card (to `#/templates/<id>`), the gallery's category list, and the preview's size,
    author and tags (Links, below). Acceptance: `a plain primary click is the only click an
app link handles`, `by default a middle click on an in-app link acts as a plain click and
a middle, Ctrl or ⌘ click on a document control opens it in the app`, `with the browser
setting every modified click is the browser's`, `links to other sites and new-tab links
keep the browser's behaviour` (`packages/ui/tests/plain-click.test.ts`), `each Home card has a new
link` (`apps/web/tests/new-links.test.ts`), `Home create cards and template counts are
links to their routes` (`apps/web/tests/components/home.test.ts`), `each Home category
chip is a link to its category's address` (`apps/web/tests/components/template-shelf.test.ts`).
- **Create.** One compact card per category (icon, name, short description), with no
  section heading, in this order: Document, Spreadsheet, Presentation, Design, Web & App,
  Video ([video.md](video.md), 2), PDF, Image ([image-editor.md](image-editor.md);
  kind id `image`; owner decisions, 2026-11-11), SVG Vector ([svg-editor.md](svg-editor.md); kind id `svg`; named on 2026-11-14), Code & Text,
  Music ([music/interchange.md](music/interchange.md)), Audio ([audio.md](audio.md)),
  3D ([scene3d.md](scene3d.md)) and, last, Other viewers/editors
  ([viewers.md](viewers.md), Shell; owner decision, 2026-11-11; the Subtitle editor is on its
  page and has no card, decision 2026-12-31; Image and SVG Vector before
  Code & Text, owner decision, 2026-11-14). Video, SVG and 3D are there
  only with their feature switches on ([architecture.md](architecture.md), Feature switches),
  so the Alpha build (3D off) shows fourteen cards and a build with every switch on fifteen.
  Acceptance: `home lists the categories in order` (`e2e/web/design.spec.ts`). All cards are one
  balanced grid (every visible card counts; Balanced create rows above). Cards wrap into fewer columns as the
  window narrows, keeping room for both format bubbles. A card's accessible name is the title
  it shows, then its action ("Document: New Doc", `createCardName`), and its description is
  the accessible description (accessibility.md, Label in name). Each card is a link to its New
  link (`#/new/doc`, `#/new/sheet`, `#/new/slides`, `#/new/design`, `#/new/site`,
  `#/new/video`, `#/new/pdf`, `#/new/text`, `#/new/music`, `#/new/image` (with `#/new/picture` and
  `#/new/photo` as aliases), `#/new/audio`); a plain click
  makes the document in place. Other viewers/editors is a link to its page (`#/viewers`)
  and has no format bubbles and no count; a viewer's extensions are on no card. A layout
  saved before Audio and Other viewers/editors existed gets them after Image and last; one that
  names the former Subtitles card, moved or hidden, loses only that (`a layout saved with a
Subtitles card, moved or hidden, loads without it`, `apps/web/tests/home-layout.test.ts`); one saved
  before Video gets it after Website & App. Video's card id is `movie` (its i18n keys
  `label_movie`, `action_movie`, `description_movie`, `untitled_movie`, its tile and CSS
  class), because `video` is the Video viewer's kind; a design tab holding a video
  (`docKind` `video`) takes that tile (`tileKind`). The card's Hide and Move buttons, format bubbles and count
  are its siblings, never inside the link.
  - **Create card height** (2026-11-16, after the longer Video description made a moving
    card change height). Every create card has one height, whatever the length of its
    description or name and the language: the description always takes exactly two lines
    (a shorter one leaves the second line empty, a longer one is clamped to two lines
    with an ellipsis and its full text is the `title` of the room the card keeps for it,
    under the description, which lets the pointer through to the card), and every grid row
    is as tall as the tallest (`grid-auto-rows: 1fr`), so a name that wraps in one card
    lengthens every row alike; in a card that row stretches, the description sits at the
    card's foot, so the descriptions of a row line up. Pure CSS; the compact short-window cards keep their
    hidden description. Acceptance: `every create card has one height: two description
lines, ellipsis, equal rows` (`apps/web/tests/home-compact-cards.test.ts`),
    `Home has a Video card that opens a 16:9 video document` (the titles,
    `apps/web/tests/components/home.test.ts`), `a moved Home card glides to its new place
and keeps focus and its link` (`e2e/web/home-card-move.spec.ts`), `Home descriptions use the
full card content width below the title row` (`e2e/web/home-layout.spec.ts`).
  - **PDF card drop** (owner decision, 2026-11-02; editors/pdf.md, PDF ribbon and adding
    pages). Files dropped on the PDF card open one new PDF tab made from them: the tab's
    `initialize` message and its `EditorContext.sources` carry them as `OfficeFile`s. They
    are read without being stored, so they never become recent files, and they do not
    open in tabs of their own. The card is marked `data-file-drop` and shows a dashed
    accent outline (theme tokens) while files are over it. Acceptance:
    `Home's PDF card turns dropped files into a new PDF tab's sources`
    (`apps/web/tests/components/home.test.ts`).
  - **Format bubbles** (owner decision, 2026-10-26). Two rounded rectangles sit on each
    card's bottom edge, one at the inline start and one at the inline end. Each bubble's
    vertical centre sits on the bottom border line, half above and half below, at every
    Home width. Lower-case extensions (`.pptx`) sit on one compact line, without a
    leading icon, ending in a small three-dots icon. Only whole extensions that fit
    appear; the others are available in the tooltip. The dots follow the last visible
    extension at the bubble's normal 5 px gap, with no empty space, in every language, in
    right-to-left and at every width, including after a resize (owner report, 2026-10-26).
    A bubble sits 10 px from the card's corner with 7 px inline padding; on a card narrower
    than 212 px (three-column cards go down to 199 px) it sits 8 px in with 4 px padding,
    so Music's two `.musicxml` bubbles still fit side by side without overlapping.
    CSS wraps whole extensions below a clipped first line at the width left beside the
    dots (the card's surface is a size container); one ResizeObserver shared by all bubbles
    (`apps/web/src/format-fit.ts`) then reads where that first line ends, in the next frame
    (Home's size observers, above), reading every bubble before writing any, and gives the
    clipped line that width.
    Mounting never forces a layout. A web font that finishes loading (the bundled
    JetBrains Mono swaps in after first paint) changes the extensions' widths but not the
    list's box, so the observer would not fire: every bubble is fitted again once the font
    has loaded (fonts.md, Late fonts).
    - **Opens, Saves, Exports** (owner decision, 2026-11-24, replacing 2026-10-26's "opens
      and saves" and "exports only"). Every editor has three lists, read from one place:
      `homeCategories` in `apps/web/src/file-kind.ts`, built from `kindRegistry` and
      `homeCardRegistry` (`apps/web/src/shell-registry.ts`). Home's bubbles and the
      Help site's app pages (help-site.md, App pages) both show them.
      - **Opens**: every format the editor opens: its own extensions (the first `typical`,
        then the format a new file saves as, then the rest), then the formats File › Open
        with gives it (`openWithChoices`: Docs `.md .html .txt`, Image `.svg`, Audio a
        video's sound…), then what only its own File › Import reads (`imports`: the SVG
        editor's Lottie `.lottie` and `.json`, Music's MusicXML saved as `.xml`, which the shell
        never routes to them; owner decision, 2026-11-25, for `.xml`). Open-only
        formats (templates, `.pages`, `.xlsb`, `.mxl`, HEIC and camera RAW…) are listed too.
        A card may name fewer (`opens` on its `homeCardRegistry` entry): Website & App and
        Video open `.glad` only, since Visio and Publisher files open as a design.
      - **Saves**: the formats Save and Save As write back as the document's own editable
        file, which keeps the editor's data and reopens in the same editor: the opened
        formats minus the open-only ones (`openOnly`), other names of a listed one
        (`aliases`: `.midi`, `.jpeg`, `.tiff`) and the card's exports.
      - **Exports**: every other format the editor writes (`exports` on the card's
        `homeCardRegistry` entry): lossy copies, formats that reopen elsewhere, and its
        Export menus. A Save As format the editor's list marks `export: true` or `lossy`
        (Sheets' `.csv`, Docs' `.md`, Image's `.ico`, the 3D editor's `.obj`, Code & Text's data
        and subtitle conversions) is an export. Rule (owner decision, 2026-11-25): a format
        that a conversion can lose data in is an export, and its in-place save (the opened
        file of that format saved back) is not listed separately under Saves: Code & Text's
        `.json .yaml .toml .xml .csv .tsv .srt .vtt` are exports only, since each conversion drops
        comments, value types or cue numbers from some source. The SVG editor's `.svg` stays
        the one `alsoSaved` exception below: its Save writes the `.svg` losing nothing, and
        Optimized SVG is a separate, lossy writer of the same extension, so `.svg` is in both
        lists, on Home's tooltip and on the Help app page alike.
        Bundles written as a `.zip` (picture sets, HyperFrames and Remotion projects, a
        frame sequence) are left out: a list names file formats, and `.zip` is the Archive
        viewer's. Dedicated converters (Batch convert's picture batch, the PDF editor's Make
        PDF) are not an editor's own.
      - Saves and Exports never share a format, except an export a card names in `alsoSaved`
        (a different writer of the same extension, listed in both: the SVG editor's Optimized
        SVG `.svg`, which drops the model its Save keeps; owner, 2026-11-24); Opens may
        overlap both. Every format listed
        has a real reader or writer: the conversion table (`@gladoffice/platform/conversions`,
        generated from each editor's Save As and Export lists) for writers (a target only for
        its own extension, such as Sheets' `xlsm` with `from: ["xlsm"]`, is the opened
        file saved in place and writes no other file as that format), `kindRegistry`,
        `openWithChoices` and `imports` for readers; the few writers the table cannot hold
        (dialog-only exports: the SVG editor's PNG and PDF, the 3D editor's Render image and Export video) are
        named in the test with their reason.
      - Per editor (Alpha):

        | Card              | Opens                                                                                  | Saves                                                       | Exports                                                                            |
        | ----------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
        | Document          | `.docx .docm .dotx .dotm .gladdoc .doc .odt .rtf .pages .md .markdown .html .htm .txt` | `.docx .docm .dotx .dotm .gladdoc .doc .odt .rtf`           | `.pdf .html .png .md .txt .epub`                                                   |
        | Spreadsheet       | `.xlsx .xlsm .csv .tsv .gladsheet .xls .ods .xltx .xltm .xlsb .numbers .json`          | `.xlsx .xlsm .gladsheet .xls .ods`                          | `.pdf .csv .tsv .html .json`                                                       |
        | Presentation      | `.pptx .glad .pptm .ppsx .ppt .potx .odp .key`                                         | `.pptx .glad .pptm .ppsx .ppt .odp`                         | `.pdf .html .mp4 .png .jpg .svg .webm .gif .apng .webp .docx`                      |
        | Design            | `.glad .vsdx .vsd .pub`                                                                | `.glad`                                                     | `.png .jpg .pdf .svg .html .pptx .docx .mp4 .webm .gif .apng .webp`                |
        | Website & App     | `.glad`                                                                                | `.glad`                                                     | `.html .png .pdf .jpg .svg`                                                        |
        | Video             | `.glad`                                                                                | `.glad`                                                     | `.mp4 .webm .gif .apng .webp .html .png .jpg .pdf .svg`                            |
        | PDF               | `.pdf`                                                                                 | `.pdf`                                                      | `.docx .pptx .xlsx .png .jpg .txt`                                                 |
        | Image             | the image formats, HEIC, JPEG XL, camera RAW, `.svg`                                   | `.png .jpg .webp .gif .avif .tif .psd .gladimage .bmp .tga` | `.ico`                                                                             |
        | SVG Vector        | `.svg .ai .lottie .json`                                                               | `.svg`                                                      | `.png .pdf .svg .json .lottie .mp4 .webm .gif .apng .webp` (`.svg`: Optimized SVG) |
        | Code & Text       | its text formats, `.csv .tsv`                                                          | its text formats but the exports                            | `.docx .epub .json .yaml .toml .xml .csv .tsv .srt .vtt`                           |
        | Music             | `.musicxml .gladmusic .mid .mxl .mscz .abc .xml`                                       | `.gladmusic`                                                | `.musicxml .mid .abc .mp3 .wav .ogg .m4a .flac .pdf .svg .png`                     |
        | Audio             | `.mp3 .wav .m4a .flac .ogg .aac .opus .mp4 .webm .mov .m4v`                            | `.mp3 .wav .m4a .flac .ogg .opus`                           | none                                                                               |
        | Subtitles         | `.srt .vtt .ass .ssa .sbv .ttml .lrc`                                                  | the same                                                    | none                                                                               |
        | 3D (off in Alpha) | `.glb .gltf .obj .stl`                                                                 | `.glb`                                                      | `.obj .stl .png .jpg .webp .mp4 .webm .gif`                                        |

        Music saves `.gladmusic` only: an opened MusicXML, MIDI or ABC file becomes a new
        `.gladmusic` song, and those formats are written by Export (`apps/music/src/formats.ts`).

        A viewer (no Home card; its Help app page) opens its kind's extensions, saves
        nothing and exports what its Save As converts to, plus what its own controls write
        outside Save As (`alsoExports` on its `kindRegistry` entry): the Video viewer's Save
        frame as PNG, so it exports `.webm .mp4 .gif .png` (owner decision, 2026-11-25).
    - **Start bubble, Opens**: the card's Opens list.
    - **End bubble, Saves and exports**: the card's Exports, then its Saves (owner
      correction, 2026-11-24: the visible start does not repeat the Opens bubble), each
      format once: a format in both (an `alsoSaved` export, the SVG card's `.svg`) shows at
      its first place, while the tooltip names it on both lines. A card with neither shows
      only the start bubble.
    - **Actions** (owner decision, 2026-10-29: both bubbles create, replacing
      2026-10-27's start bubble that opened the system file picker): clicking, pressing
      Enter or Space, or a short touch/pen tap on either bubble creates a new document
      exactly like its card, including Website & App's website canvas. Opening a file
      stays with File > Open and Home's "Open or drop a file" button. Accessible names
      start with the extensions shown, then the action: "{formats} (opens): {action}" or
      "{formats} (saves and exports): {action}" (accessibility.md, Label in name).
    - Mouse hover or keyboard focus immediately shows a custom tooltip with
      the full lists from `homeCategories`: "Opens: .docx .doc .odt …" on the start bubble;
      on the end bubble one line "Exports: .pdf .html …" and one line "Saves: .docx …", in
      the bubble's order (a line without formats is left out), in the interface language. Extensions stay untranslated,
      separated by spaces and read left to right. Language switching updates an open tip.
      There is no native `title` or hover delay. The tooltip has `role="tooltip"` and its
      trigger references it through `aria-describedby` while open. Mouse leave, blur,
      Escape or a tap outside dismisses it.
    - A tap shows none, also when the focus it leaves arrives after the finger lifted: the tip
      covered the menu the tap had opened (`a tap shows none: the focus it leaves would put the tip
over the menu it opened`, `packages/ui/tests/screentip-a11y.test.ts`).
    - A touch/pen long press of 450 ms shows the tooltip without performing the action
      (owner, 2026-10-27). Moving more than 10 px, lifting early or pointer cancellation
      cancels the long press. A long-press tip stays open after lifting until an outside
      tap, Escape or blur. Native long-press context menus, text selection and selection
      callouts are suppressed on bubbles. Short taps perform the action.
    - Each tooltip has a small second line describing the action (owner, 2026-10-27):
      "Click to create a new file" for mouse and keyboard and "Tap to create" for a
      triggering touch/pen pointer, on both bubbles.
      These action hints and accessible names follow the interface language, including
      an open tooltip during a live language switch.
    - Bubbles are keyboard-focusable buttons with `cursor: pointer`. Bubbles and tips use
      theme tokens. Tips flip above their bubble when there is insufficient space below
      and shift inside the viewport edges, including on phones and in RTL languages.
      The grid leaves room below the cards: bubbles never overlap another bubble,
      another card or the template strip, get clipped or cause horizontal page scroll.
    - Acceptance (`apps/web/tests/file-kind.test.ts`): `each card's start bubble lists every format its
editor opens`, `each card's end bubble lists its exports, then its saves`, `saves and
exports never share a format`, `every listed format has a reader or a writer`, `every format
an editor writes is a save or an export`. Component acceptance (`apps/web/tests/components/home.test.ts`):
      `format bubbles paint without measuring layout and still explain clipped formats`,
      `format bubbles immediately explain every format on hover and update their language`,
      `format bubble action labels and pointer hints follow a live language switch`,
      `format bubbles show their tooltip on focus and dismiss on blur, leave or Escape`,
      `start bubbles create the same new document as their cards`,
      `end bubbles create the same new document as their cards`,
      `short touch and pen taps perform the bubble action`,
      `long presses show the action hint without opening or creating a file`,
      `moving, cancelling, blurring or leaving Home cancels a pending long press`;
      `format bubble fit ends at the last extension on the first line`, `format bubbles share
one observer that reads every list before writing any width`
      (`apps/web/tests/components/format-fit.test.ts`).
      Browser acceptance (`e2e/web/shell.spec.ts`): `format bubbles show full lists on hover
without leading icons`, `format bubbles stay centred on card borders in one line at <width> px`
      (which also checks the gap before the dots), `format bubble dots follow the last visible
extension after resizing and in right-to-left`,
      `format tooltips flip and shift inside the viewport`,
      `format tooltips open by keyboard and bubble actions work with Enter and Space`,
      `touch bubble taps act and long presses explain without acting`.
      Layout acceptance (`e2e/web/layout.spec.ts`): `Home fits in <lang>` checks
      that bubbles never overlap another card or the template strip.
  - **Library count buttons** (owner, 2026-10-27; entries 2026-11-14). The top-edge count on
    Presentation, Design, Website & App and Video ("256 templates") is a link to the
    gallery's address on that editor's entry in the category list (Category groups, below):
    `#/templates?category=presentation`, `?category=designs`, `?category=website-app` and
    `?category=videos`, separate from the card's own link. Music's is a link to `#/music-lib`.
    Counts follow the editor each
    template opens in: presentations; websites and app screens; videos (Landscape Video,
    Mobile Video and Story, which open as video documents; [video.md](video.md), 2); every
    other template category. The count and the gallery entry come from the
    same grouping (`galleryEntries` and `templateCounts`, `apps/web/src/template-counts.ts`), so a
    card's count is its entry's. The link's accessible name starts with the count it shows,
    then says what it opens ("4,644 templates: see the Design templates", `seeEditorTemplates`;
    accessibility.md, Label in name). Music's piece count opens the Music library.
    Enter and pointer activation open the library without creating a document;
    Back returns to Home. Native titles are "Open the template library" and "Open the
    music library". Buttons have a pointer cursor, a smooth token-based hover underline
    and a visible focus ring; reduced motion disables the transition. Before a count
    loads, or if loading fails, the button shows the library name instead of a count.
    Counts load after the first paint and use locale-formatted numbers and labels.
    Since 2026-11-18 the Image, SVG Vector and Audio counts link to their libraries
    (`#/image-lib`, `#/svg-lib`, `#/sound-lib`; libraries.md, 2). The shell redirects
    the older new-links (`#/new/image?library` and its kin) to those routes.
    **Every count is a link** (owner decision, 2026-12-04, "unify the libraries"): the
    template counts, the Image, SVG Vector and Audio counts and Music's piece count are each
    an `<a href>` to the library's own address (`#/templates?category=…`, `#/image-lib`,
    `#/svg-lib`, `#/sound-lib`, `#/music-lib`), handled in-app on a plain click
    (`plainClick`), so a modified or middle click opens the library in a new browser tab
    and the address can be copied; none is a `<button>`. Acceptance: `every library count
on Home is a link to its library's address` (`apps/web/tests/components/libraries-home.test.ts`).
    The SVG Vector card's "{n} assets" link (`assetCount`, title "Open the SVG asset
    library") opens the SVG asset library at `#/svg-lib`. Its count is the sample manifest's
    length plus the library's `index.json` entry count, which Vite writes into the web
    build as `GLADOFFICE_SVG_LIBRARY_COUNT`. Home reads the number without fetching the
    library index. Acceptance: `the svg card counts assets`
    (`apps/web/tests/components/home.test.ts`), `Home's SVG Vector count matches the list
in the SVG assets dialog` (`apps/web/tests/components/libraries-home.test.ts`).
    The Image card counts the pictures of the image library: "{n} images" (`imageCount`,
    title "Open the image library", `openImageLibrary`), a link to `#/new/image?library`
    that opens a new Image tab with the image library browser open in its Open mode; the
    chosen picture becomes that tab's image (owner decision, 2026-11-15; image-editor.md,
    Image library). The count costs Home nothing: it is a number the catalogue build writes
    (`CATALOGUE_COUNTS.pictures`, `packages/templates/src/counts.json`, read through
    `@gladoffice/templates/counts`), the entries of `packages/templates/assets/library.json`,
    so Home never loads the library or its index, and it shows from the first paint.
    The number is what the browser lists: with no filter the browser's total is the count
    (owner rule, 2026-11-17, below), and the build writes it from the same
    `library.json` the browser's index is written from.
    Acceptance: `the image card counts the image library and links to it`
    (`apps/web/tests/components/home.test.ts`), `the picture count is the image library's`,
    `the picture count is what the library browser lists`
    (`packages/templates/src/picture-library.test.ts`), `Home's image count opens the Image
editor with the image library` (`e2e/web/image-editor-library.spec.ts`).
    The Audio card counts the built-in sound effects: "{n} sounds" (since 2026-12-04, the
    sound library's own word; formerly "{n} sound effects") (`soundEffectCount`, title "Open
    the sound library", `openSoundEffects`), a link to
    `#/new/audio?sounds` that opens a new Audio tab with its Sound effects list open
    (owner decision, 2026-11-17; audio.md, Sound effects; New links). The number is the
    number of sounds in the sound library (`SFX_IDS`, `@gladoffice/music-core/sfx-ids`,
    a few KiB without any signal code), read when Home loads its counts (idle, not in the
    first paint). The SVG Vector and Audio count links, like the others, are there from the
    first paint and show the library's name ("SVG assets", `svgAssets`; "Sound effects
    library", `librarySounds`) until the count loads, so the card does not jump (owner,
    2026-11-21; the tests below and `the svg card counts assets`). Acceptance:
    `the audio card counts the sound effects and links to them`
    (`apps/web/tests/components/home.test.ts`), `Home's sound effects count opens the Audio
editor with the sound effects list` (`e2e/web/audio.spec.ts`).
    **Every number on a Home card is what the user gets there** (owner rule, 2026-11-17): it
    comes from the same source as the list it opens (a build-time count written from the
    list's own data, or the list's own length), never from a typed-in figure, and a test
    compares the two (the acceptance tests above and `each Home card's template count is
its gallery entry's count`). The cards that show one: Presentation, Design, Website & App
    and Video (their gallery entries), SVG Vector (the SVG assets), 3D (the sample scenes),
    Image (the image library), Audio (the sound effects) and Music (the library's pieces,
    the same `catalog.pieces` the library's "{n} of {total} pieces" counts).
    Acceptance: `each create card names its file types in two bubbles, and the template
editors count their templates`, `Home count buttons open their libraries and return with Back`
    (`e2e/web/shell.spec.ts`), `template counts follow the editor each template opens in`,
    `each Home card's template count is its gallery entry's count`
    (`apps/web/tests/template-counts.test.ts`), `a Home template count opens the gallery on its
editor's entry with the same count` (`e2e/web/template-groups.spec.ts`), `Home template count buttons open their
categories without creating a document` (`apps/web/tests/components/home.test.ts`).
  - **Design card.** The Design card opens an A4 portrait (794 × 1123) design at once
    (owner, 2026-11-17). It has no size menu (owner, 2026-10-26): the new design's empty
    page offers A4 portrait, A4 landscape, Square and More (Resize)
    ([presentation.md](editors/presentation.md), New-document sizes).
    Acceptance: `the Design card opens an A4 portrait design at once`
    (`e2e/web/shell.spec.ts`).
- **Templates.** A strip of templates for the current language, with
  category filters. The strip's link reads "See all {n} templates ({m} styles)"
  (owner decision, 2026-10-29). `n` is the number of templates available in the unfiltered
  gallery for this build. With Video off it excludes Landscape Video, Mobile Video and
  Story, just as the gallery does. `m` is the number of styles the style picker offers
  (every style of the vocabulary, `packages/templates/styles/styles.json`), written by
  the catalogue build to `src/counts.json`. Both use the interface language's number
  format and plural forms (ICU plurals,
  [i18n.md](i18n.md)). Acceptance: `See all names the template and style counts in the
language's number and plural forms` (`packages/artboard/src/gallery/TemplateStrip.test.ts`),
  `the catalogue build writes the style and picture counts Home names`
  (`packages/templates/src/catalog.test.ts`), `See all counts the gallery's templates
with Video on`, `See all counts the gallery's templates with Video off`
  (`apps/web/tests/components/template-shelf.test.ts`).
  "See all" opens the gallery, which has search, category, size,
  model, Style and Looks filters; it has no language, photo or colour filter (colour: owner
  decision, 2026-10-31: removed; every template can be recoloured), and templates
  in the interface language come first. Without a query the gallery lists templates by
  effective score, importance plus the boost of a coming occasion, highest first, equal
  scores newest first by `created`, then by file name (owner decisions, 2026-10-29 and
  2026-11-23; template-semantics.md, Importance and the library's order); "My language first" moves
  the interface language's templates ahead without changing the order within each group,
  and a query orders by relevance. Neither the creation time nor the importance is shown. Acceptance: `the
gallery keeps the catalogue order with the interface language first`
  (`packages/artboard/src/gallery/filters.test.ts`), `the catalogue lists templates newest
first, ties by file name` (`packages/templates/src/catalog.test.ts`). The gallery adds cards in pages of 48 as it scrolls, and a card
  holds a live render of its first page only while it is within 300 CSS pixels of the
  screen: after 25 screens it keeps fewer than 30 live renders and 10,000 elements.
  Preview widths come from resize observations, without forcing a layout for each
  newly visible card; individual scroll steps stay below 400 ms.
  Acceptance: `the template gallery keeps live renders near the viewport` (Chromium,
  `e2e/web/long-lists.spec.ts`).
  - **Card captions** (owner decision, 2026-10-27). Home's strip and the Template
    library keep their previews free of badges. Below each preview, a single-line
    template name (13px, medium) is followed by one muted 11px line:
    category · page information · author. Page information is "Long page" for a
    scrolling template, otherwise "{count} pages" for more than one page; a single
    page adds nothing. The host's `badges` facet list still chooses which information
    appears, with the author always last. Reuse the existing translation keys and
    keep the author's native "Made with {author}" title and the card's title.
    Each line truncates as a whole with an ellipsis within the card width, with
    text aligned to the inline start in LTR and RTL. Captions use div/span elements,
    never paragraphs, with 6px before the name and 2px between lines so dialog
    paragraph margins cannot spread them out. Acceptance: `shows category, pages
and author in a tight caption below a clean preview`, `caption facets follow the
host selection and omit single-page information`
    (`packages/artboard/src/gallery/TemplateCard.test.ts`), `card caption items keep
the author last and show one page description`
    (`packages/artboard/src/gallery/facets.test.ts`), `template captions stay tight
on Home and in the library in LTR and RTL` (`e2e/web/template-card-caption.spec.ts`).
  - **Card shapes** (owner decision, 2026-10-31). A card's preview box follows the
    template's shape: on Home's strip, at the row's height, the width is the template's
    width ÷ height kept within 0.6–2.2; in the gallery the box is the template's own
    shape (at most 340px tall). Two categories have a fixed shape in both places,
    decided by category: a **Mobile app** card is 9:16 (in the gallery at most 340px
    tall, so its width shrinks and the card centres in its column rather than losing
    the shape), and a **Website** card is 16:10. Every live render is fitted to the
    box's width and shows the top of the first page: a phone screen is cropped at the
    bottom, never squashed. On a device with a fine pointer and hover, a Website card's
    render scrolls slowly down through the whole first page (its full height, not just
    the first screen) while the pointer is over it, at about 600px of page per second
    and at most 8 seconds, and goes back to the top when the pointer leaves. The
    scroll is a CSS transform transition (no script per frame); the full-height render
    is drawn on the card's first hover only, not for every card up front. With
    `prefers-reduced-motion: reduce` the card stays still. A Mobile app card with more
    than one page cycles through its screens instead (owner decision, 2026-10-31): on
    mouse hover or keyboard focus it shows page 1, then every 1.2 seconds the next page
    (at most the first six), back to page 1 after the last, each change a 300 ms
    crossfade; small dots at the bottom of the card mark the page shown while it
    cycles. Pointer leave or blur stops the cycle and shows page 1 again. Every screen
    is fitted and cropped like page 1. The template JSON already holds every page, so
    nothing more is fetched: the other pages (and their fonts) are drawn on the card's
    first hover or focus only. With `prefers-reduced-motion: reduce` the card does not
    cycle and stays on page 1. An editor's template library uses these same cards.
    Acceptance: `mobile app cards are 9:16 on Home and in the gallery`, `website cards
stay 16:10 and scroll through the page on hover`, `mobile app cards cycle through their
screens on hover and focus`, `mobile app cards draw their other screens on first hover
only`, `reduced motion keeps mobile app cards on page 1`
    (`packages/artboard/src/gallery/TemplateCard.test.ts`); end to end (Chromium,
    `e2e/web/template-card-shapes.spec.ts`): `mobile app cards are 9:16 on Home and in
the gallery`, `website cards stay 16:10 and scroll through the page on hover`,
    `reduced motion keeps website cards still`, `mobile app cards cycle through their
screens on hover`, `reduced motion keeps mobile app cards on page 1`.
  - **Video cards** (owner decision, 2026-11-20). A card of a template that opens as a video
    (Landscape Video, Mobile Video and Story) shows the film's **poster**, a real frame at its
    signature moment, instead of a live render of scene 1, on Home and in the gallery. The
    poster and a 3-second muted looping **clip** that starts at exactly that frame are data
    files beside the template files (architecture.md, Templates, Motion previews), reached
    through the host's template library (`TemplateLibrary.motion`, which answers only for the
    video categories). The poster is a lazy `<img loading="lazy" decoding="async">`, drawn once
    the card is near the screen like a live render; it fills the box like the render does
    (cover, top), so the card keeps its shape. A poster that fails to load (not produced yet)
    gives way to the live render exactly as before. Mouse hover (pointer type `mouse`) or
    keyboard focus (not a press) plays the clip: only then the card creates a
    `<video muted loop playsinline autoplay preload="auto">` over the poster (nothing is
    requested before), which fades in once it is actually playing, so the film starts from
    the poster's frame. Pointer leave or blur pauses it and fades it out, then drops it (it
    stops downloading), and the poster shows again. A clip that fails to load keeps the
    poster, without a message. Touch: no hover play and no autoplay; a tap previews as
    before. Reduced motion (`prefers-reduced-motion: reduce`, or the Motion setting at
    Reduced or No motion, motion.md 1.5) never plays a clip. Nothing joins Home's or the
    gallery's first open but the card's few lines. Acceptance: `a video card shows its poster
instead of a live render`, `a poster that fails to load falls back to the live render`,
    `hover plays the clip over the poster, and nothing is requested before`, `leaving
stops the clip and shows the poster again`, `keyboard focus plays the clip and a press
does not`, `a clip that fails to load keeps the poster`, `reduced motion never plays a clip,
from the system or the Motion setting`, `a touch never plays a clip`, `other cards ask for
no motion preview` (`packages/artboard/src/gallery/TemplateCard.test.ts`); end to end
    (Chromium, `e2e/web/template-motion.spec.ts`, the poster and clip served by the test):
    `hovering a video card plays its clip over the poster`, `leaving a video card stops the
clip and shows the poster`, `reduced motion keeps video cards on their poster`, `Home's
Video chip opens the video templates`.
  - Home and shell navigation links use inline SVG arrows with the other icons' round
    strokes, hidden from screen readers and mirrored in RTL; no text arrow is appended
    to their labels (owner, 2026-10-26). Acceptance: `Home See all uses a decorative SVG
arrow that mirrors in RTL` (`e2e/web/home-layout.spec.ts`), `See all opens the gallery
with a decorative SVG arrow` (`packages/artboard/src/gallery/TemplateStrip.test.ts`).
  - **Category order** (owner decision, 2026-10-26). Lists of template categories
    use the full catalogue summary's template counts, largest first, computed when
    the catalogue loads. Equal counts keep the list's previous order: the canonical
    category order in the gallery, the twelve-category order below for Home's chips,
    and first appearance in the editor's summary for its category menu. Search,
    language, size and other filters do not reorder categories. The All entry (All
    categories in the editors) stays first; the gallery's sidebar and phone chips both
    label it All, and the gallery heading stays Template library. This applies to the gallery's sidebar and phone chips,
    Home's category chips and the editors' category controls. The Home strip's cards
    retain the deliberate order below; these cards are recommendations, not a category
    list. Acceptance: `orders catalogue categories by count and keeps ties in their
previous order` (`packages/artboard/src/gallery/catalogSearch.test.ts`), `the gallery
category lists follow catalogue counts and still filter templates`
    (`packages/artboard/src/gallery/filters.test.ts`), `the template library orders
categories by catalogue counts, keeping canonical ties`
    (`packages/templates/src/categories.test.ts`), `Home category chips follow catalogue
counts while recommendation cards keep their order`
    (`apps/web/tests/components/template-shelf.test.ts`), `category lists follow catalogue
counts on Home, in the gallery, in Design and in Video` (`e2e/web/template-categories.spec.ts`).
  - **Category groups** (owner request, 2026-11-14). The gallery's category list (the sidebar
    and the phone chips) puts every category under the editor that opens it (the template
    count rule in Library count buttons, above): after All come Presentation, Website & App
    (Website, Mobile App), Video (Landscape Video, Mobile Video, Story; only with Video on,
    Feature switches) and Design (every other category that opens in Design, in catalogue-count
    order, Category order above). The SVG assets are not in the library (owner decision,
    2026-11-14; svg-editor.md, SVG assets). An
    editor with several categories is a parent entry named like its Home card; one with a
    single category lists that category itself. Each of these entries shows its editor's Home
    tile icon after its name (16 px, decorative, its kind colour). A parent is a
    link like a category (`category=website-app`, `videos` or `designs`; Gallery addresses)
    and keeps every template of its categories; the heading names it. Beside it a real button
    (+ when folded, − when open; `aria-expanded`, named "Show/Hide Website & App categories")
    folds or unfolds its children, which are a nested list under it; every parent starts
    open and the fold is not remembered. On phones the chips list the parents and their
    children in the same order, without fold buttons. The host gives the groups
    (`TemplateLibrary.categoryGroups`); a group none of whose categories is in the catalogue
    is left out. Acceptance: `groups categories under their editors, leaves out empty groups
and appends ungrouped categories`, `a group's scope is its categories in the catalogue`
    (`packages/artboard/src/gallery/catalogSearch.test.ts`), `the gallery lists parents with
their children, filters by a parent and folds it` (`packages/artboard/src/gallery/filters.test.ts`),
    `every category sits under the editor that opens it; Video only with its switch`
    (`apps/web/tests/template-counts.test.ts`), `the template library groups categories under
their editors` (`e2e/web/template-groups.spec.ts`).
  - **Gallery filters: size, Style, Looks and Use** (owner decisions, 2026-10-20 and
    2026-11-01; template-semantics.md, Styles and looks, Uses). The gallery never restyles: every card shows
    its template as designed. These filters start at "all" each time the gallery opens
    (unless its address names them: Links, below),
    like its other filters, are never part of the search text, and combine with the
    category, the other filters and the search (AND); each one's counts follow all the
    others. Each is a button opening a popover (a sheet on phones; Escape or a press
    outside closes it, `FilterPopover.svelte`). The row reads: size, the host's facets, Made with (Model,
    below), Style, Looks (owner request, 2026-10-31), Motion (2026-12-30), Use (2026-11-01).
    - **Size:** one choice in three tiers: **All sizes** (the default); by orientation,
      Portrait, Landscape and Square (the width over the height above 1.05, below 0.95, or
      between); then named formats grouped by use and aspect, not exact pixels
      (`packages/artboard/src/gallery/sizes.ts`, one table of sizes per format): Slide or
      screen 16:9 (1920×1080), YouTube Thumbnail (1280×720), Story 9:16, Square post,
      Portrait 4:5, A4 / A5 portrait (794×1123 and its scalings, A5 559×794, and
      816×1123, Letter's width on A4's height, nearer A4), A4 landscape, US Letter, Poster
      (3:4 1296×1728, 2:3, and A-series poster sizes), Card 5×7 (both orientations), Business
      Card, Logo, Banner, Web page, Mobile screen, Long page (800 wide, at least 2.2 times as
      tall) and Email (600 wide, at least 1.6 times as tall); every other size is in
      **Other sizes** (42 of 5,754 templates on 2026-10-20). Each option shows its number of
      templates; those with none are hidden (the chosen one stays). The button names the
      choice. An address can also choose one exact size (`size=525x300`, from the
      preview's size link): it is listed under All sizes as "525 × 300 px" while chosen
      and keeps only templates of those dimensions.
    - **Style:** a button opens the style picker in filter mode (editors.md, Style panel and
      picker › Filter mode): every style, the ones the templates in scope have first, each
      with its number of templates (0 for the rest); each card is its pictures, its name and a
      row of count, More like this, favourite and Details (editors.md, Style card). "Any style",
      the first choice and the default, clears it. A
      chosen style shows the templates with it (`styles`) and a chip with its name and ✕,
      which clears it too.
    - **Looks:** a button (with the number chosen) opens a popover, a sheet on phones: a
      search box over the look names, the looks in scope as checkboxes with their template
      counts (a chosen look stays listed at 0), Clear and Done. A template matches when it
      has any chosen look (OR). Each chosen look is a chip with ✕. The names (`loadLookNames`)
      load when the popover first opens.
      **Groups** (owner decision, 2026-11-27): the looks are listed under seven group headings,
      always in this order: Fly-through (the fly-through kinds, below), Layout & composition, Type,
      Colour & ground, Pictures, Inspired by, Memes & jokes. Which group a look belongs to is
      data, one map beside the look ids (`LOOK_GROUPS`, `gallery/look-groups.ts`), and a look
      of `looks/looks.json` that is in no group fails a test, so a new look is grouped when it
      is added. Within a group the looks are most templates first, then by name; a look with no
      template in scope is hidden (unless chosen) and a group with no look to show has no
      heading. A heading is a button (`aria-pressed`): pressing it chooses every look listed
      under it; pressed again while all of them are chosen it unchooses them. It looks pressed
      whenever every look listed under it is chosen, also when chosen one by one; with only
      some chosen it does not. While the search box has text the matching looks are listed flat,
      with no headings. The group names are interface strings (`Fly-through|look group`,
      `Layout & composition|look group`, `Type|look group`, `Colour & ground|look group`,
      `Pictures|look group`, `Inspired by|look group`, `Memes & jokes|look group`).
      **Fly-through** (owner decisions, 2026-11-27): a template with a fly-through
      (fly-through.md; on the document or on a page, any kind) also has one look per kind of
      its fly-throughs, `fly-through-<kind>` (`fly-through-strip`, `fly-through-model`, `fly-through-road`, and each kind
      added later), which shows and filters like the other looks, with no look for "any fly-through".
      The index build merges them into `looks` from the template's fly-through data (`flyThroughLooks`,
      `fly-through/looks.ts`; never tagged by hand, and the template validator rejects them), and
      the gallery names them with the Fly-through mode's names for the kinds (`FLY_THROUGH_KIND_NAMES`,
      translated with the interface) as the look files do not hold them. Two more looks of the
      group, after the kinds (owner decision, 2026-11-29), name what a fly-through does rather than
      its kind, derived the same way: `fly-through-reveal`, **Zoom reveal**, when any stop of any of
      the template's fly-throughs has `reveal: true` (fly-through.md, 11.3; an element's own
      `reveal` only chooses what fades on such a stop, so alone it gives no look), and
      `fly-through-layers`, **Background layers**, when any of its fly-throughs has a background
      layer that draws (fly-through.md, 12.1: a layer of `layers` with a picture, an asset, colours
      or pieces; a layer with none of them is kept in the file but not drawn, so it does not count).
      A platformer theme counts through the layers it fills: the theme presets write their layers
      into `layers` (12.4), and the strip's own `theme` draws only its lane (3.1), no background. Their names
      are interface strings (`Zoom reveal|fly-through look`, and Fly-through mode's
      `Background layers|fly-through`), so the popover's search finds them by name as it finds
      the kinds. Acceptance: `every
look of the vocabulary is in exactly one group, and every grouped look exists`, `lists the
looks under headings in the fixed order, most used first within a group`, `a fly-through gives its
template one look per kind; no fly-through, none`, `a stop that reveals gives the Zoom reveal look,
a layer that draws the Background layers look`, `names the fly-through looks with the Fly-through mode names,
and filters by them` (`packages/artboard/src/gallery/looks.test.ts`), `a look group heading
chooses its looks together, and shows when all of them are chosen`
      (`packages/artboard/src/gallery/filters.test.ts`), `the Looks filter has a look per fly-through
kind that keeps that kind's fly-through templates`, `the Looks filter keeps the zoom reveal and
background layer templates`
      (`packages/templates/src/gallery.integration.test.ts`); end to end (Chromium,
      `e2e/web/template-filters.spec.ts`): `a Looks group heading chooses all its looks`.
    - **Motion** (decision 2026-12-30; template-semantics.md, Motions): the same popover as Looks
      for the kinds of motion of animated templates, any of the chosen ones (OR), without groups. The
      button shows only while the category lists a template with `motions`, or a motion is chosen.
      The names come with the looks' (`loadLookNames`), also when an address names a motion.
      Acceptance: `the Motion filter shows only where templates with motions are listed, and keeps
those with any chosen one` (`packages/artboard/src/gallery/filters.test.ts`).
    - **Use** (owner decision, 2026-11-01; template-semantics.md, Uses): a "Use" button (with
      the number chosen) opens the same popover as Looks (`ChoiceFilter.svelte`): a search box,
      then the 15 groups of the use vocabulary, each a checkbox row in bold with its use cases
      indented below it as checkbox rows, each row with its number of templates. Groups and
      the use cases within a group are ordered most templates first, then by name; a group
      or use case without templates in scope is hidden unless chosen. A group's count is its
      templates with any of its use cases. Choosing a group keeps the templates with any use
      case of that group; groups and use cases combine with OR, like looks. The search box
      matches the names of groups and use cases (ignoring case and accents): a matching group
      shows with all its use cases, a matching use case with its group above it. Each chosen
      group or use case is a chip with ✕. The names (`loadUseNames`, `search/uses.<lang>.json`)
      load when the popover first opens or an address names a use; until then a chosen use
      counts as still searching. Ids the vocabulary does not know are ignored. Acceptance:
      `a template matches any chosen use case or any use case of a chosen group; none chosen
keeps every template`, `lists the groups with templates, most first, each followed by its
use cases with counts, and keeps chosen ones at 0`, `the use search shows a matching group
with its use cases and a matching use case under its group`
      (`packages/artboard/src/gallery/uses.test.ts`), `the Use filter lists groups and use
cases in scope with counts, keeps templates with any chosen one and combines with the
other filters` (`packages/artboard/src/gallery/filters.test.ts`); end to end (Chromium,
      `e2e/web/template-filters.spec.ts`): `the gallery filters by use and keeps it in the
address`.
    - **Model** (owner request, 2026-10-29; replaces the Made with dropdown): a "Made
      with" button (with the number chosen) opens the same popover as Looks (one
      component, `ChoiceFilter.svelte`): a search box over the authors, the models in
      scope as checkboxes with their template counts (each model once, its efforts summed;
      the newest model names first; a chosen one stays listed at 0), Clear and Done;
      nothing chosen is every model, and a template matches any chosen model or author (OR).
      Beside the search box, one pressed-state button, "Split by effort" (`aria-pressed`),
      lists the authors with their efforts instead and keeps the choice
      (docs/spec/author-names.md; owner decision, 2026-11-30). Each chosen author is a chip with ✕. (The
      All old and All new choices, for authors with and without the old mark " O", are gone
      with the mark: owner decision, 2026-11-25.) Acceptance: `the model filter keeps templates by any chosen author;
none chosen keeps every template`, `lists the authors in scope newest first with
counts, and keeps chosen ones at 0` (`packages/artboard/src/gallery/models.test.ts`),
      `the model filter chooses authors and searches them`, `the model filter lists each
model once and splits by effort on request`
      (`packages/artboard/src/gallery/filters.test.ts`).
    - **Tag** (owner request, 2026-10-29): no control of its own; the preview's tag links
      and an address (`tag=<tag>`) choose it. It keeps the templates that have the tag
      among their own tags or their translated ones (the search data's `t`, loaded for the
      categories in scope while a tag is chosen), ignoring case, and shows as a chip with
      ✕ beside the Style and Looks chips.
    - Acceptance: `the sizes most templates have are named formats, by use and aspect`,
      `every size is in one format at most, and about fifteen formats are named`, `filters by
orientation or by format; All sizes keeps every template`, `lists All sizes, the
orientations and formats with templates and their counts, Other sizes last`
      (`packages/artboard/src/gallery/sizes.test.ts`), `the size filter offers All sizes, the
orientations and the formats with templates, and combines with looks`
      (`packages/artboard/src/gallery/filters.test.ts`), `filters by orientation and by a
named size format`, `nearly every template has a named size format`
      (`packages/templates/src/gallery.integration.test.ts`), `a template matches any of the
chosen looks; none chosen keeps every template`, `the style filter keeps the templates in that style; no style keeps every
template`, `counts each style and look over the templates given`, `lists the named looks
most used first, then by name, and keeps chosen ones at 0`
      (`packages/artboard/src/gallery/looks.test.ts`), `the Style filter lists the styles in
scope with counts, and Any style clears it`, `the Looks filter keeps templates with any
chosen look, with counts that follow the other filters`, `a style and looks combine, and
each filter counts with the other` (`packages/artboard/src/gallery/filters.test.ts`), `the
Looks filter lists the looks in scope with their counts and keeps those templates`
      (`packages/templates/src/gallery.integration.test.ts`); end to end (Chromium,
      `e2e/web/template-filters.spec.ts`): `the gallery filters by size, style and looks, and All
sizes, Any style and Clear bring every template back`.
  - **Home strip.** One card for each of twelve categories (Presentation, Website, Mobile
    app, Flyer, Resume, Invitation, Infographic, Poster, Business card, Social story,
    Certificate, Social post), in that order: presentation, website and mobile app first (owner
    decision, 2026-10-22); poster after infographic and social post last (owner decision,
    2026-10-31). Right after the Mobile app card comes one fixed vertical video example (owner
    decision, 2026-11-20), the same every day and in every language: the template
    `SHELF_VIDEO` in `packages/templates/scripts/shelf-core.mjs` (one constant), a 9:16
    Mobile Video whose catalogue entry is in `src/shelf.json`; it is a video card (Video cards,
    above). The chips gain one entry after Mobile App: **Video**, the gallery's Video group
    (Landscape Video, Mobile Video, Story; Category groups, below), named like its Home card
    and linking to `#/templates?category=videos`. The video card and the Video chip show only
    with Video on (Feature switches). Acceptance: `the Home strip shows the fixed video example
right after the mobile app card`, `the video example is a Home shelf candidate in every
language` (`packages/templates/src/shelf-core.test.ts`), `Home's Video chip follows Mobile
App and opens the video group` (`apps/web/tests/components/template-shelf.test.ts`), `the Video chip comes right after
Mobile App, and only with Video on` (`apps/web/tests/template-counts.test.ts`), `a chip
of a category group is named like the group` (`packages/artboard/src/gallery/TemplateStrip.test.ts`).
    The other cards change once a day: each
    category and interface language has a rotation of up to 15 templates, its pool,
    and the strip shows the pool entry for the visitor's local calendar date. Everyone
    with the same date and language sees the same strip, and it stays the same through
    the day, across reloads, offline and under the service worker; a page open across
    midnight keeps its cards until it is loaded again. A pool is filled from seven
    tiers in order until it holds 15 (owner decision, 2026-10-29), for the interface
    language L (Traditional Chinese uses the Chinese pool): (1) L, featured; (2) L, with
    artwork; (3) L, ready to edit (no empty photo frames); (4–6) the same three for any
    language; (7) everything else. (Old templates, whose author ended in ` O`, once came
    after the new ones in each group; the mark is gone since 2026-11-25.) Featured templates are the
    hand-picked ones in `packages/templates/src/featured.json` (all lists empty since
    2026-10-29 by the owner's choice: no template is featured for good; the list keys are
    not trusted, a featured template counts for its own category). With artwork means at
    least one picture. A template sits in the first tier it
    qualifies for, so it appears once; any language includes L's own leftovers and
    templates without a detected language. Within a tier the order is fixed and
    pseudo-random: by the FNV-1a 32-bit hash of the template id, ties by id, so the same
    catalogue always gives the same pools, whatever order the templates are listed in.
    Featured templates take their turn in the rotation like the others rather than
    being shown every day. The day number
    is the count of days from 1970-01-01 to the local date; the category at position
    `i` of the strip shows pool entry `(day + i) mod pool size`, so neighbouring
    categories are one step apart in their rotations and do not all turn to the same
    language or kind of template on the same day. The picker takes the date as an
    option, so tests pin it. Home loads the pools of every language at once
    (`src/shelf.json`), with only what a card and its preview need (no tags, styles or
    descriptions; names only in the languages whose pools hold that template), within
    the catalogue budget (quality.md, Budgets). Tests: `the same date gives the same
picks`, `the next day moves each category to its next candidate`, `the rotation keeps
the visitor's language first`, `neighbouring categories are a step apart in their
rotations`, `hand-picked templates join the rotation`, `the local calendar date sets
the day`, `pools take tiers in order: featured, artwork, ready to edit; the visitor's
language before any`, `within a tier the order follows the id hash, the same
on every build` (`packages/artboard/src/gallery/shelves.test.ts`), `a pool holds 15
templates`, `the catalogue build and the shell pick the same pools`
    (`packages/templates/src/shelf-core.test.ts`), `the Home strip starts with
presentation, website and mobile app and ends with social post` (`packages/templates/src/shelf-order.test.ts`), `Home shelf candidates give
every UI language the rotation of the full catalogue`, `Home shelf candidates carry only
what a card needs` (`packages/templates/src/catalog.test.ts`). The strip is its own
    chunk, loaded once the page is idle; until it arrives Home keeps its place (an empty
    block of the strip's height), so the recent files below it do not move when it
    lands (Lighthouse's layout shift, quality.md, Release checks). At 650 px and narrower
    See all has room for two lines in every language, as it wraps in some (Japanese and
    Polish at 390 px). E2E (`e2e/web/shell-basics.spec.ts`): `the template strip arrives
without moving the recent files`, `the template strip arrives on a phone at the height
kept for it`.
    The strip waits for the current interface language's artboard dictionary before
    rendering any labels, keeping the same empty placeholder while it loads. Home
    and the shell paint independently; the dictionary stays in the deferred shelf
    load. A live language switch also keeps the strip empty until its dictionary is
    ready. Acceptance: `the Home template strip waits for its interface language
before showing labels` (`apps/web/tests/components/template-shelf.test.ts`),
    `a delayed template dictionary leaves Home usable and never flashes English`
    (`e2e/web/home-template-language.spec.ts`).
  - **Cards.** A card in the strip or the gallery is one link to the template's address
    (`#/templates/<id>`), named after the template and its caption ("<title>, <category>,
    <pages>, <author>", accessibility.md › Label in name; decision 2026-12-21) and marked as
    opening a dialog, whose name is the template's title; it has no hover caption and no separate
    preview button. A plain click on it, or Enter or Space on it, opens the template's preview
    (every page, its facts and **Use this template**); only Use this
    template opens the template as a new design, named "Untitled …" of the template's kind,
    never after the template (Header › Tabs › Names never come from a template). The card consumes its activation
    key so the same Enter cannot also choose Use this template in the new preview.
    The preview takes keyboard focus while open and returns it when closed;
    a later Enter in the preview still uses the template. Acceptance: `the preview
takes focus, keeps Enter usable and returns focus on close`
    (`packages/artboard/src/gallery/TemplateLinkPreview.test.ts`).
    A card's preview and a link's preview
    are the same preview. A preview whose template fails to load stops its spinner and
    keeps Use this template enabled: opening it then says it could not open, with Try
    again (Files › Opening, below), instead of leaving a preview that can do nothing.
    A card pressed while its thumbnail arrives (the thumbnail replaces the placeholder
    under the press) still opens its preview: the card's picture takes no pointer events
    of its own, so the press and the release land on the same frame. Acceptance: `a card
pressed while its thumbnail arrives still opens its preview` (`e2e/web/shell.spec.ts`).
    A modified click (middle, Ctrl, ⌘, Shift) is left to the browser, which opens the
    template's address in a new tab or window. Acceptance: `a card is a link to the
template's address`, `a plain click previews; a modified click is left to the browser`
    (`packages/artboard/src/gallery/TemplateCard.test.ts`), `See all and the category chips
are links to the gallery's addresses` (`packages/artboard/src/gallery/TemplateStrip.test.ts`).
    An editor's own template library shows these same cards (editors/design.md, Template
    library in the editor); there a click opens the template's preview page over the
    editor, whose choices apply it to the open design (`docs/spec/template-semantics.md`,
    The choice), and the category rail's entries are not links (`links=false`).
    Tests: `a card asks the host to preview the template when clicked`, `previews from
the keyboard` (`packages/artboard/src/gallery/TemplateCard.test.ts`), `Use this template
opens once on a double click, and again after the host is done`, `a template that fails
to load can still be opened, to say it could not open`
    (`packages/artboard/src/gallery/TemplateLinkPreview.test.ts`); acceptance:
    `a template card opens its preview at the template's address, and Back closes it`,
    `a gallery card's preview returns to the gallery on Back`, `Use this template in a
card's preview opens the design` (`e2e/web/shell.spec.ts`).
  - **Preview language** (owner request, 2026-10-22). The preview's Language fact is a
    list of the languages the template can be read in: its own language (the
    catalogue's `lang`), marked "(original)", then the languages its catalogue entry
    lists in `tr`, in the language menu's order (i18n.md). A Chinese template (`lang`
    `zh`) marks both Simplified and Traditional Chinese "(original)", Traditional right
    after Simplified and before the translations: the generated Traditional Chinese is
    the same text converted, not a translation (owner decision, 2026-10-30; i18n.md,
    Traditional Chinese). Traditional Chinese is
    generated from Simplified with OpenCC, and the catalogue already lists it wherever
    the template has Simplified Chinese (template-semantics.md, Translations), so the
    list takes it from `tr` too and never offers a language the loader cannot give. When
    both Chinese scripts are offered they are named Simplified and Traditional Chinese
    (`zh-Hans`, `zh-Hant` display names); a template in one language shows it as text.
    The list starts on the interface language when the template has it, otherwise on
    the template's own language. Choosing another language swaps what the preview shows
    to that language: the pages are drawn again with the same renderer as the cards
    (the translation loads on demand; nothing is pre-rendered), and the name,
    description and tags are the ones the catalogue has in that language (names come
    from the loaded translation; tags and descriptions fall back to the catalogue's own,
    as most templates translate only their names). Nothing else changes: the interface
    language and the address stay as they were. **Use this template** opens
    the design in the chosen language: the editor loads the template in that language
    instead of the interface language (`templateLang` in the editor's start message),
    while its interface keeps the interface language. The list is a native select:
    arrow keys and Enter on it are its own, not page turning or Use this template;
    Escape still closes the preview. Tests: `lists the template's own language first,
then its translations in the language menu's order`, `takes Traditional Chinese from
the catalogue only`, `a Chinese template marks both Simplified and Traditional Chinese
as original`, `names Simplified and Traditional Chinese when both are offered`,
    `starts on the interface language when the template has it, else its own`
    (`packages/artboard/src/gallery/templateLangs.test.ts`), `choosing a language draws
the template and its name in that language`, `Use this template opens in the chosen
language` (`packages/artboard/src/gallery/TemplateLinkPreview.test.ts`), `creates a
design from a template in the language its preview chose`
    (`packages/artboard/src/mount.test.ts`), `a template tab passes its chosen language
to the editor` (`apps/web/tests/editor-runtime-template.test.ts`); acceptance: `the
preview's language list redraws the template and opens it in that language`
    (`e2e/web/shell.spec.ts`).
  - **Search.** A search box in the strip's heading searches every template: Enter
    opens the gallery with the words in its own search box. It uses the catalogue's
    multilingual search data (`packages/templates`), which starts loading when the box
    takes focus, so words in any interface language find templates. Acceptance:
    `the Home template search opens the gallery with its results` (`e2e/web/shell.spec.ts`).
  - **Search by id.** The gallery's and the editor's template searches find a template by
    its id (owner request, 2026-11-25), in every interface language and scope, All
    included: when the words, trimmed and lower-cased, are a template's id, or a pasted
    template link (`…#/templates/<id>`), that template is the result. A g-number (`g35211`:
    alone, or ending a partial id such as `battery-stores-energy-g35211`) finds the
    templates whose id ends in `-g35211`; among other words it comes first, before their
    results. A one-word query that names a template is answered from the catalogue's index
    (`searchCatalog`), without the word search's data. Acceptance: `searching a template id
shows that template first`, `searching its g-number finds it`, `a pasted template link
finds its template` (`packages/artboard/src/gallery/catalogSearch.test.ts`); `the gallery
finds a template by its id in All and in its category` (`e2e/web/gallery-id-search.spec.ts`).
  - **Links.** `#/templates/<id>` opens Home with that template's preview (every page,
    its facts and Use this template); `#/templates` opens the gallery and
    `#/templates?category=<id>` the gallery on that category. The open gallery shows its
    address: opening it adds a history entry, choosing a category or changing any other
    filter replaces it (typing too), and Back closes the gallery. An open preview shows its address too: opening one from a card
    adds a history entry `#/templates/<id>`, and Back, Escape or its close button
    returns to the address it was opened from (`#/home`, or the gallery's address with
    its category, search and scroll position kept). After Use this template the history
    is [..., that address, the new design]: the design's tab takes the entry of a preview
    a card opened, and a preview a link opened leaves that address under the design's.
    So Back from the design returns there, never reopens the preview, and is never a
    step that changes nothing. The preview has no Copy link and no note under Use this
    template: the address bar holds its link (owner request, 2026-11-01). Closing a
    preview or gallery the link opened leaves `#/home` in the address bar (the gallery's address when the preview
    was over the gallery); an unknown id shows a notice and an unknown category shows
    the Template library. The
    gallery's own heading names it; the dialog adds only a close button. Tests:
    `template routes name a template or the gallery` (`apps/web/tests/routes.test.ts`);
    acceptance: `a template link opens its preview`
    (`e2e/web/shell.spec.ts`).
    - **Gallery addresses** (owner request, 2026-10-29). Every filter of the gallery has a
      fixed query parameter, so every filtered view has a stable address; values are ids
      or the catalogue's own values, never interface labels, and a filter at its default
      is left out. There is no `color` parameter (owner decision, 2026-10-31: the colour
      filter is removed; every template can be recoloured); an old address's `color=` is
      ignored like any unknown parameter. In this order:

      | Parameter  | Filter                   | Values (default left out)                                                               |
      | ---------- | ------------------------ | --------------------------------------------------------------------------------------- |
      | `q`        | search text              | the words, trimmed                                                                      |
      | `category` | category                 | a category id, or a group's (`website-app`, `videos`, `designs`)                        |
      | `tag`      | tag                      | one tag, as the catalogue writes it                                                     |
      | `size`     | size                     | `portrait`, `landscape`, `square`, a format id (`business-card`, `other`), or `<w>x<h>` |
      | `model`    | Made with, repeated      | an author as the catalogue writes it (`GPT 6 Astra xhigh`)                              |
      | `style`    | Style                    | a style id                                                                              |
      | `look`     | Looks, repeated per look | a look id                                                                               |
      | `motion`   | Motion, repeated         | a motion id                                                                             |
      | `use`      | Use, repeated per use    | a use-case or group id                                                                  |
      | `language` | language order           | `all` (no language first) or a language code (only designs in it); default: mine first  |

      A list (`model`, `look`, `motion`, `use`) is one parameter per value, sorted, without repeats; a
      comma also separates values, so `model=A,B` is `model=A&model=B`. The preview's
      author link names one model. For example `#/templates?category=business-card&tag=noir&size=525x300&model=GPT+6+Astra+xhigh&look=split-layout`.
      Opening such an address (a link, Back, Forward, an edited address or a reload)
      opens the gallery with those filters; changing a filter replaces the address.
      Values that are malformed or name nothing (an unknown size, model, category
      or parameter) are ignored, and the rest still apply. The encoding is one pure module
      (`packages/artboard/src/gallery/galleryUrl.ts`). The gallery's category list (sidebar
      and phone chips) is links to the gallery's address on each category, keeping the
      other filters; Template library and All lead to the address without a category; the
      chosen one has `aria-current="page"`. Acceptance (`packages/artboard/src/gallery/galleryUrl.test.ts`):
      `a gallery address round-trips every filter`, `a gallery address leaves out the
defaults`, `a gallery address ignores unknown values`, `an old address's colour is ignored and the rest still applies`, `sizes are addressed by
orientation, format or exact dimensions`; `an exact size keeps only templates of those
dimensions and is listed while chosen` (`packages/artboard/src/gallery/sizes.test.ts`),
      `the tag filter keeps templates with the tag in any of their languages`
      (`packages/artboard/src/gallery/looks.test.ts`), `the gallery restores its filters
from the address and reports changes`, `the tag filter shows as a removable chip`,
      `the gallery category lists are links to their filtered addresses`
      (`packages/artboard/src/gallery/filters.test.ts`).

    - **Preview pages with a fly-through** (owner report, 2026-11-27). The preview draws every page
      as the editor's page strip does: a page of a template with a fly-through (a
      website page's, a deck's; fly-through.md) shows the fly-through's still at its stop behind
      its elements, light in the page strip (`templateShot`, `fly-through/shot.ts`). Acceptance:
      `a fly-through template's preview page draws its fly-through still` (`fly-through/shot.test.ts`), Chromium
      `e2e/web/template-preview-fly-through.spec.ts`.

    - **Preview facts** (owner decision, 2026-11-02). A preview's facts are Size, Pages,
      Language (when the template has one) and **Uses**: the template's use cases (`uses`,
      template-semantics.md, Uses), at most four in the template's own order, under the Use
      filter's label (`Use|what a template is for`, "Use" in English) and named in the
      interface language as the Use filter names them (the same `search/uses.<lang>.json`
      names, English where a language has none). The facts' grid runs Size, Pages;
      Language, Made with; Style, Uses — one cell each (owner, 2026-11-02); the text
      column is 22.5rem wide from the md breakpoint; each name is a link to the gallery on that use (`use=<id>`), like the other
      facts' links. Until the names arrive the row keeps its place with an empty line,
      never an id; a use the vocabulary does not name is left out; a template without uses,
      or names that fail to load, show no row. There is no "Photos to add" fact (removed:
      nine in ten templates said "None"). Acceptance
      (`packages/artboard/src/gallery/TemplateLinkPreview.test.ts`): `the preview lists the
template's uses as gallery links, at most four, in its order`, `the Uses row keeps its place
and shows names, never ids, while the use names load`, `a template without uses, or use names
that fail to load, shows no Uses row`, `the preview has no Photos to add fact`; browser
      (`e2e/web/shell.spec.ts`): `the preview's Uses row links to the gallery filtered by
that use`.
    - **Preview page strip fits** (owner report, 2026-11-21). A template with many pages
      (a video's scenes) shows every page in the strip under the stage; the strip scrolls
      inside the stage, and the stage never widens the dialog or pushes the facts past
      it. The page count is not capped. Browser (`e2e/web/shell.spec.ts`): `a preview with
many pages keeps its facts inside the dialog`.
    - **Preview facts link to the gallery** (owner request, 2026-10-29). In a preview the
      size ("525 × 300 px"), the author ("GPT 6 Astra xhigh") and every tag chip are links
      to the gallery filtered by that value: the exact size, the model, the tag (the tag
      shown, which is the catalogue's own or its translation). They keep their look, with
      a hover state and a pointer cursor. Following one closes the preview and opens the
      gallery on that address; Back returns to the preview. The template's styles
      (`styles`) share a row with Made with, laid out on the facts' two-column grid: the
      styles in the first column, under the
      label Style and named in the interface language as the Style filter names them,
      each a link to
      the gallery on that style (`style=<id>`); Made with in the second column, aligned at
      the inline start like every other fact (owner request, 2026-11-01). A template
      without a style shows no style. The names are the Style filter's, from stylepick's
      data alone, but not its browse data (the whole picker dataset, which made the row
      3.8 s later than the rest; owner, 2026-11-01): the build writes one small file per
      interface language beside it, `stylepick/<hash>/picker/style-names-<lang>.json`
      (`{ "<id>": "name" }`, never in git; stylepick.md 7.1; quality.md, Budgets). Home
      fetches the reader's file when it shows, and a preview when it opens, once per
      language and cached (English where a language has none). The row shows with the other facts: until the names arrive it keeps its place with the
      label Style and an empty line, never an id; a style without a name is left out, and
      if the data cannot be loaded the row shows no style. A preview opened from a Home
      card, whose card carries no styles, takes them from the template once it has loaded.
      Acceptance: `the preview names the template's styles as gallery links, with the author
in the facts' second column`, `the Style row keeps its place and shows names, never ids,
while the style names load`, `a style without a name, or names that fail to load, never show
an id`, `a preview from a Home card, whose card has no styles, takes them from the template`,
      `a preview's style names come from their own small file, the browse data's names`
      (`apps/web/tests/stylepick-picker.test.ts`),
      `a template without a style shows no
style, and Made with stays in the second column`, `the size, author
and tags link to the gallery filtered by them` (`packages/artboard/src/gallery/TemplateLinkPreview.test.ts`);
      `Made with lines up with the facts' second column at 1400 px` and `at 390 px`,
      `the Style row shows its names together with Made with` (`e2e/web/shell.spec.ts`).
- **Music** (owner, 2026-10-31). Below Templates by default, a section titled "Music"
  with the same Move up, Move down and Hide heading buttons as Recent files and Templates
  (Home choices). The heading row ends, like Templates', with a search box and a link at
  its inline end (owner, 2026-10-31). The **search box** is the Home template search's
  (Template search, below): the same markup (a `role="search"` form, the field with its
  faint bottom border and an inset magnifier submit button), sizes and narrow-phone
  handling (a row of its own, Layout above), its placeholder and
  accessible name "Search music". Enter or the magnifier opens the music library over Home
  with the words, trimmed, as its search (`#/music-lib?q=<words>`; empty words open
  it unfiltered). **See all {n} pieces** has the template strip's decorative arrow
  (mirrored in RTL), `n` the library's piece count in the interface language's number
  format ("See all" until the catalogue loads), and the template See all's look (bold,
  small, accent colour, pointer cursor); it is a link to `#/music-lib`: a plain click
  opens the library, a modified click is the browser's. Acceptance
  (`apps/web/tests/components/home-music.test.ts`): `the Home music search opens the
library with its words and See all opens the library`; browser (`e2e/web/home-music.spec.ts`):
  `Home music search submits from its inset button and Enter into the library`, `Home
searches take a row of their own on a phone`.
  Directly under its heading row is one horizontally scrolling strip, with
  the template strip's scroll arrows (shown on hover-capable pointers when there is more to
  see in that direction, mirrored in RTL) and touch scrolling; it never wraps.
  - **Which pieces.** Ten pieces of the music library's Classical masterpieces
    (music-library.md), drawn at random on each page load without repeats, weighted by
    popularity: a piece's weight is `2 ** ((popularity - 100) / 10)`, so the best-known piece
    (Für Elise, popularity 100) is the most likely first pick and a piece 10 points lower is
    half as likely. The draw (`pickHomeMusic` in `apps/web/src/home-music.ts`) takes its
    random source as an argument, so a seed makes it repeatable in tests.
  - **Loading.** Nothing of it is in the initial bundle. In Home's idle task after first
    paint, with the template shelf, the strip's chunk loads and reads the library catalogue
    (`catalog.json`, which Home already reads for the Music card's piece count: one request
    for both) and, when the interface language has a names file (`i18n/<lang>.json`), that
    file too. Until then (or if the catalogue fails) the section keeps a reserved block of
    the strip's height, so nothing below it moves. The section's own box (its margin and
    at least the reserved height) comes from Home's stylesheet, not the strip's chunk: on
    macOS WebKit the section once measured for a frame as if it had none of the chunk's
    styles (no margin, 80 px short), and the recent files jumped. Acceptance: `the Home music section keeps the
placeholder's box without its own styles` (`apps/web/tests/components/home-music.test.ts`)
    and `the template strip arrives without moving the recent files`.
  - **Items.** Each item is 208 px wide at every window width: a round Play button, the
    piece's title (its name in the interface language when the library has one, else as
    stored; at most two lines, then an ellipsis) and its composer in smaller muted text on
    one line with an ellipsis. The composer is the registry's short name in the interface
    language (music-library.md, Composer names: `composerName(author, names, { short: true })`,
    "Beethoven", "J. S. Bach"), reloaded when the language changes; an author the registry
    does not know shows as stored. The item's native
    tooltip is the full title and the composer's full localized name ("Für Elise, WoO 59 —
    Ludwig van Beethoven"); its accessible name starts with what it shows, the short name
    after the title, then the full name when it differs ("Für Elise, WoO 59, Beethoven
    (Ludwig van Beethoven)"; accessibility.md, Label in name).
  - **Play** plays the piece in place with the Music library's preview player
    (music-library.md, Library view › Preview), whose code loads on the first Play only.
    One piece plays at a time: another item's Play switches to it. While loading the button
    shows a spinner, while playing a Stop square; pressing it again stops. Leaving Home (a
    tab in front, the strip hidden or unmounted) stops it. Its accessible name and tooltip
    are "Play {name}" or "Stop {name}". When no sound output opens within 5 s
    (music/editor.md, Transport), the piece stops and a line under the strip says to connect
    speakers or headphones, until the next Play; its code and words load on that failure only
    (`Home music says what to connect when no sound output opens, until the next Play`).
  - **Open.** The rest of the item is a link to the piece's address `#/new/music?piece=<id>`
    (New links). A plain primary click opens a copy of the piece in a new music tab, as the
    library's Open does; a modified click is the browser's (a new tab at that address, which
    opens the same copy there).
  - **Look:** theme tokens only, the music kind colour for the Play button, a pointer
    cursor on every control, no movement with reduced motion (the scroll is then instant);
    usable at 390 px without horizontal page scroll.
  - Acceptance (`apps/web/tests/home-music.test.ts`): `the Home music draw is weighted by
popularity, the most popular pieces the likeliest first picks`, `the Home music draw repeats with the
same seed and never repeats a piece`. Component (`apps/web/tests/components/home-music.test.ts`):
    `the Home music strip shows localized titles, short composers and full tooltips`,
    `long Home music titles and composers are clamped and keep the full text in the tooltip`,
    `Home music Play toggles to Stop, plays one piece at a time and stops when Home is left`,
    `a Home music item is a link to its piece that opens it on a plain click only`.
    Browser acceptance (`e2e/web/home-music.spec.ts`, Chromium): `Home music strip plays a
piece in place and opens it in the Music editor`.
- **Recent files.** A list with search. Each entry shows its type, size and date, the
  size and date in the interface language (`Intl`).
  - **The list never reads a file's bytes** (2026-12-22). Every opened or saved file is kept
    whole in browser storage (`gladoffice-browser-v1`, store `files`). Beside it, in the same
    transaction, goes a small record (store `settings`, key `recent:<id>`): name, type, size,
    dates, folder form and the file's first 512 bytes, which tell its kind (a design's stored
    `kind` entry, a `.pub`, text). `files.recent()` reads only the stored files' keys and these
    records; bytes are read for the one file being opened, and one file at a time for
    thumbnails and the backup. A design whose package has no `kind` entry is read once, after
    Home has painted, and its kind is cached with its thumbnail.
    - **Files stored before the records** get theirs at the first listing, one file at a time,
      each in a transaction of its own that reads the file and writes only the record. An
      interruption keeps the records already written, and the next listing goes on from there.
      This runs in the background, after the last session's tabs are back; Home and Open work
      meanwhile, and each file joins the list as its record is written, above the line
      "Loading files…". While the pointer is on the list no row moves under it: a file that
      joins goes to the end, and the order is right again once the pointer leaves. The list is
      announced (`aria-live`) only once it is whole. An agent's `recent_list` waits for the
      whole list. Until the list is whole no star is dropped and Clear history does not
      show, as it could not forget every file. A backup waits for the whole list.
      A stored file the browser cannot read is passed over and left as it is: the others show,
      a notice says once that something could not be read, no star is dropped, and a backup
      fails instead of leaving the file out.
    - **The database version stays 1**, so a tab still on an older app, or an older app started
      later, keeps working on the same database. The keys decide what is listed: a file such a
      tab adds or removes is seen at the next listing. One it saves or renames shows its earlier
      name, size and date until it is opened here, which writes its record again.
    - **Storage full.** A file still opens and the shell says that browser storage is full
      (`errorStorageFull`); its copy is not kept, and until it is edited it gets no recovery
      copy either. One with a handle is listed all the same, as `away` (below), so an entry and
      its star stay; one without is not listed. An older, different copy of the same file on
      disk makes way for the new one, and goes even when the new one still does not fit: a
      restart would bring it back as the file.
      The file's handle and record are still stored when they fit, so Save writes the file in
      place and a restart reads it from disk. A save follows the same rule (Notices, A save while browser
      storage is full; one function, `replaceCopy`).
      Importing a backup stops with the message instead.
    - **Storage refused.** A browser that gives no storage at all (site data blocked, a private
      window, a damaged profile, a disk too full to open the database) opens files the same way, with its own reason in the notice
      (`a browser that refuses its storage still opens files`,
      `packages/platform/tests/recent-files.test.ts`; `a file opens, is edited and saved in place`,
      `apps/web/tests/storage-refused.test.ts`; `e2e/web/halfway.spec.ts`). One that fails
      the write but still reads refuses the file, as a restart could bring back an older copy it
      holds (`another storage failure still refuses the file`).
    - **A limit on the kept copies** (decision 2026-12-22): about 1 GB in all (`COPY_LIMIT`),
      counted from the records' sizes, never from the browser's storage estimate, which may
      say anything. When a new copy takes the total over it, copies go, the least recently
      opened or saved first, until the rest fits. Never one
      - of a starred file;
      - open in a tab of any window: each tab, a viewer's too, holds a shared Web Lock
        `gladoffice-open:<id>`; the last session's tabs count too, as they may still be coming
        back. Without Web Locks nothing goes;
      - with a recovery copy (checked in the transaction that drops the copy);
      - that may be the only copy: a copy goes only when its file on disk was just seen through
        its handle, with the permission already granted; nothing asks for it in the background.
        The file must be what the copy holds: the same size and, in a browser, not changed after
        the copy was stored (the record's `storedAt`; opening the copy again changes only
        `accessedAt`; opening the file as another program left it stores a new one). The desktop app compares sizes only, as its handles tell no date. A
        folder document must still have its `mimetype` file; its size is not comparable.
        So a file with no handle keeps its copy (one opened or downloaded in Firefox or Safari;
        a browser never says that a download arrived), and so does one whose handle would have
        to ask first. In a browser the limit therefore works mainly on files opened in this
        session, which is intended.

      If only such copies are left, the total stays over the limit. A copy saved or opened
      again in another window meanwhile stays.
      The file stays in Recent files (its record says `away`), under its star if it gets one,
      and opens from disk through its handle, asking for permission if the browser wants it;
      then its copy is kept again. A refusal (`read-denied`) says to open it again and allow
      access, and offers no report. If the file cannot be reached (moved, deleted, its drive
      unplugged), the error shows and the entry stays; the user can remove it. An older
      app's tab does not list such a file. A backup holds it only when it may be read without
      asking, and says how many it left out (Settings › Back up). Nothing else in the UI tells
      of the limit.
      Tests: `packages/platform/tests/copy-limit.test.ts`, `apps/web/tests/copy-limit.test.ts`;
      acceptance (`e2e/web/recent-files.spec.ts`): `over 1 GB the oldest copies go, and their
files open from disk`, `a viewer tells the other windows which file it shows until its tab
closes`.

    - **A file removed meanwhile** in another window opens nothing; the list is refreshed.
    - Tests: `packages/platform/tests/recent-files.test.ts`, `apps/web/tests/recent-open.test.ts`;
      `files that join while the list builds never move the row under the pointer`
      (`apps/web/tests/components/home.test.ts`), `recent_list answers the whole list while Home
still builds it, or what can be read` (`apps/web/tests/control-host.test.ts`);
      acceptance (`e2e/web/recent-files.spec.ts`): `files an older app stored are listed, keep
their stars and open`, `a file opens though browser storage is full, and the notice says so`.
  - **Empty list** (owner, 2026-11-12). With no recent files the section shows one quiet
    line of secondary text, "Files you have opened will appear here." (`recentEmpty`), with no
    icon, no title and no second line. A search with no match keeps its own message.
    Test: `an empty Recent files list shows one quiet line`
    (`apps/web/tests/components/home.test.ts`).
  - **Clear history** (shown while the list has entries) asks first, then empties the
    list and the copies this browser keeps of those files; the files themselves are
    untouched. Files an open tab shows stay, since the tab reopens from them, and so do
    starred files (as Office's "Clear unpinned items").
    Tests: `forgetting files removes them from recents and their handles`
    (`packages/platform/tests/platform.test.ts`), `Clear history keeps the files open
tabs show` and `Clear history keeps starred files` (`apps/web/tests/workspace-recovery.test.ts`).
  - **Remove from list.** Each entry not shown in an open tab has a remove button that
    forgets that one file at once (no question: the file itself is untouched).
  - **Star.** Each entry has a star button; starred files stay at the top of the list,
    in either order, and survive Clear history. Stars are kept in browser storage
    (`shell.starred`) and dropped with their file.
  - **Order.** Last opened first (the default) or by name, in the interface language's
    collation; the choice is remembered (`shell.recentSort`).
  - Tests (`apps/web/tests/recent-order.test.ts`): `starred files come first in either
order`, `sorting by name follows the interface language`, `stars of forgotten files
are dropped`. Acceptance (`e2e/web/shell.spec.ts`): `a recent file can be starred,
sorted by name and removed on its own`.
  - **Design thumbnails.** A `.glad` design (not a Slides deck, whose slides draw from
    masters only the editor has) shows a small picture of its first page instead of the
    file-type tile. It is drawn in this browser, after Home has painted,
    one file at a time, and cached in browser storage (`shell.thumbnails`, keyed by the
    file and its time of change; entries of files no longer in the list are dropped).
    Files over 20 MB keep the tile. Nothing is fetched to draw it. Test:
    `a cached thumbnail is reused until the file changes` (`apps/web/tests/thumbnails.test.ts`);
    acceptance: `a design in Recent files shows a thumbnail of its first page`
    (`e2e/web/design.spec.ts`), `.glad design in Recent files: its thumbnail is drawn without
asking any other site` (`e2e/web/no-third-party-hostile.spec.ts`).
- **Home choices** (owner, 2026-10-26). Each create card has a small Hide button,
  revealed on hover or focus and always visible on phones and coarse pointers. Hidden
  cards, Recent files, Templates, Music and the dismissed install hint collect in one token-based
  labelled pill above the cards, absent when nothing is hidden. It shows an eye-slash
  icon and the localized label "Hidden ({count})", with a locale-formatted count and
  visible token-based border and background. Its dropdown opens on
  pointer hover, keyboard focus, Enter or tap; Escape, outside press, focus moving to
  another control or the mouse leaving closes it. A press that focuses nothing (Safari
  focuses no button) and a finger that lifts do not (`the hidden items stay open when a press
focuses nothing or a finger lifts`). Every row offers Restore, which returns the item permanently;
  every row but Recent files also offers Open (owner, 2026-10-31). Open creates the card's
  document or opens the install guide; for Templates and Music it opens their library (the
  template gallery, `#/templates`, and the music library, `#/music-lib`), as links to
  those addresses (a plain click opens the library here, a modified one is the browser's).
  Opening keeps the saved hidden choice. With two or more items listed, a **Restore all**
  button at the end of the list returns them all at once (with the restore motion; the
  pill then goes away). Acceptance (`apps/web/tests/components/home.test.ts`):
  `hidden Templates and Music open their libraries and Recent files has no Open`,
  `Restore all appears with two or more hidden items and restores them all`.
  - Recent files, Templates and Music have Move up, Move down and Hide heading buttons.
    The default order is Templates, Music, Recent files; a saved layout from before Music
    existed gets Music right after Templates. Move up and Move down swap a section with
    its neighbour.
    Move buttons are the only section reordering controls. Hidden sections keep their
    position when restored. Controls use localized accessible names.
  - Each of the eight create cards has small Move left and Move right icon buttons
    beside Hide, with localized native tooltips and accessible names. They appear on
    hover and keyboard focus and stay visible on phones and coarse pointers, like Hide.
    The first visible card has no Move left; the last has no Move right. The arrows
    mirror in RTL: left moves toward the list's start and right toward its end. A move
    swaps adjacent visible cards while hidden cards keep their saved slots; Restore
    returns a card to its saved place. Keyboard focus stays on the moved card's controls,
    using the other direction at an end. Card order is saved with the hidden items.
  - **Card move motion** (owner, 2026-10-30). Move left and Move right are the only things
    that reorder the create cards: the order is the saved layout, the same in every
    language and at every window width (narrowing the window only wraps the cards into
    fewer columns, and RTL mirrors the row). Hiding or restoring a card closes or opens
    its gap with the Hide motion below. A move does not jump: the two swapped cards
    glide from their old places to their new ones in 300 ms with a gentle ease-out
    (`cubic-bezier`-style `cubicOut`), a FLIP move made with Svelte's `animate:`
    directive on the keyed cards (`apps/web/src/home-card-move.ts`). The cards only
    translate: they keep their size, and nothing fades out or in. Each card's Hide and
    Move buttons, template count and format bubbles move with it, and an open format
    tooltip follows its bubble. Only a Move animates; a change that has no Move behind it
    (loading, hide and restore, which have their own motion) leaves the cards still.
    Keyboard focus moves to the moved card's controls at once, as without motion, and
    the card stays a link to its New link throughout. With
    `prefers-reduced-motion: reduce` the cards change places at once. Acceptance
    (`apps/web/tests/components/home-card-move.test.ts`): `a Home card move glides both
swapped cards to their new places without resizing them`, `Home cards change places at
once with reduced motion`, `only a Move animates the Home cards`; browser acceptance
    (`e2e/web/home-card-move.spec.ts`): `a moved Home card glides to its new place and
keeps focus and its link`.
  - All choices use one versioned JSON value in `localStorage['gladoffice.home.layout']`,
    read and written with try/catch. Missing, invalid or unknown-version values use the
    default layout. Storage failure leaves the controls usable for the current visit.
  - The old file drop box is removed. The whole page remains a file drop target and
    the heading button opens the file picker with its platform shortcut.
  - Acceptance (`apps/web/tests/components/home.test.ts`): `Home hides every card in one
menu and restores the saved layout after remount`, `hidden Home items open without losing
their saved hidden choice`, `Home sections move and hide with keyboard controls`,
    `Home choices remain usable when browser storage is blocked`, `Home uses its default
layout when stored choices are invalid`.
    Card acceptance: `Home cards reorder adjacent visible cards and restore hidden cards
to their saved places`, `Home card move labels follow live language changes`, `Home hidden
items show a localized count that follows hiding and restoring`.
  - Browser acceptance (`e2e/web/home-layout.spec.ts`): `hidden Home items open and restore
from one persistent dropdown`, `Home sections reorder by keyboard and retain their
order after reload`, `Home hiding works by keyboard and touch`, `Home keeps file picking
and whole-page drops without the old drop box`.
    Card acceptance: `Home cards reorder by keyboard and retain hidden positions after
reload`, `Home card move controls work on touch and mirror in RTL`, `Home hidden items
use a visible labelled pill in both themes`.
  - The hidden-items dropdown sits 4 px below its button and keeps a 250 ms close
    delay, cancelled when the pointer enters the menu. While it is open, an invisible
    8 px bridge hangs from the button across the gap, as under the language button, so
    the pointer never leaves the control on its way down and a slow crossing cannot
    close the menu. Browser acceptance:
    `Home hover menus stay beside their buttons during diagonal pointer travel`
    (`e2e/web/home-layout.spec.ts`).
  - The hidden-items dropdown opens and closes with the language menu's pop motion
    (owner, 2026-10-26; Language menu above): both popups carry one shared class,
    `menu-pop` in `apps/web/src/topbar.css`, so the numbers live in one rule. Reduced
    motion makes both directions immediate. Acceptance: `the hidden-items dropdown shares
the language menu's pop motion` (`apps/web/tests/components/home.test.ts`).
  - **Hide motion** (owner, 2026-10-26). Hiding a card, Recent files, Templates, Music or the
    install hint shrinks it into the "Hidden ({count})" pill while it fades, and the
    cards and sections around it slide to close the gap, over 350 ms. Restoring
    reverses it: the item grows out of the pill into its place. This is a same-document
    View Transition (`apps/web/src/home-motion.ts`): the item and the pill share one
    transition name, and every other card, section, the install hint and the footer get
    their own for the move. The state changes inside the transition, so storage and
    focus follow as without it. Without View Transitions, or with
    `prefers-reduced-motion: reduce`, the change is immediate. Acceptance
    (`apps/web/tests/components/home-motion.test.ts`): `hiding morphs the item into the hidden pill
and moves the rest`, `restoring grows the item out of the hidden pill`, `Home changes at
once without View Transitions or with reduced motion`.
- **Template search.** The Home search field has a faint bottom border. A magnifier
  button inside its inline-end edge submits the same search as Enter; it is keyboard
  reachable and has a pointer cursor. Acceptance (`e2e/web/shell.spec.ts`):
  `the Home template search opens the gallery with its results`.
  The Recent files field shares this border and inset magnifier placement, but its
  magnifier is a plain icon: typing filters the files immediately. Acceptance:
  `Home recent search filters as typed with a plain inset magnifier`
  (`apps/web/tests/components/home.test.ts`, `e2e/web/home-layout.spec.ts`).
- **Card hover.** The create slot never moves. Its visible inner card and tools lift
  together by 3 px on fine-pointer hover or keyboard focus. The stationary slot
  includes the bubbles' full overhang below the card, so a pointer at a bubble's
  bottom edge keeps the lift for at least 2 s without flicker. Bubbles take the same
  hover border colour as their card. Reduced motion uses shadow only, without translation.
  Acceptance (`e2e/web/home-layout.spec.ts`): `Home card hover keeps a stable bottom edge
and respects reduced motion`, `Home card hover stays stable at format bubble bottom edges
for two seconds`, `Home format bubbles share their hovered card border colour`.
  Card titles and descriptions use manual hyphenation, never browser-inserted hyphens.
  Acceptance (`e2e/web/home-layout.spec.ts`): `Home card text never uses automatic hyphenation`.
  Descriptions span the full content width below the title row; only the title row
  reserves space for its library button (owner, 2026-10-26). Acceptance:
  `Home descriptions use the full card content width below the title row`
  (`e2e/web/home-layout.spec.ts`).
- **Footer** (owner, 2026-10-31; one footer for every site, 2026-11-02). Home ends with
  the site footer (Site footer, above): the logo, Styles, Help, Licenses, Privacy,
  About and GitHub. Each page opens in the interface language, or in English when the site has none
  in it, in a new tab so open documents stay. Acceptance:
  `Home's footer is the site footer with every link in a new tab`
  (`apps/web/tests/components/home.test.ts`). Home scrolls once, in its panel: the
  document never scrolls and nothing follows the footer. Acceptance:
  `Home scrolls only in its panel and ends with the footer` (`e2e/web/home-layout.spec.ts`),
  `the app links the style site in the
interface language or else in English` (`apps/styles-site/tests/site-links.test.ts`), `the Home panel's footer links all four pages
in the interface language` (`e2e/web/site-pages.spec.ts`).
- Dropping files anywhere opens them. Supported types and the editor that opens each:

  | Types                                                         | Editor      |
  | ------------------------------------------------------------- | ----------- |
  | docx, docm, dotx, dotm, doc, odt, rtf                         | Docs        |
  | xlsx                                                          | Sheets      |
  | pptx, pptm, ppsx, potx, ppt, odp                              | Slides      |
  | pdf                                                           | PDF         |
  | gladoffice (`kind` deck)                                      | Slides      |
  | gladoffice (any other kind: design, site, app)                | Design      |
  | md, txt, html, htm, json, css, js, ts, xml, yaml, csv-as-text | Code & Text |
  | svg (the default of its editor choice)                        | SVG         |

  Any other text file opens in Code & Text. Binary files that no editor supports are
  rejected with a message.

- **File drop zones.** An element marked `data-file-drop`, in the shell page or inside
  the active editor's frame, takes the files dropped on it itself. While such a zone
  exists, the full-window drop overlay lets drags through to the page below it
  (`pointer-events: none`) and hides itself while the pointer is over a zone; a drop the
  zone handled (`defaultPrevented`) is not opened again by the window. The island
  runtime does not forward a drop whose target is inside a zone. With no zone the
  overlay behaves as before, and drops anywhere else still open the files. A zone may
  name the types it takes (`data-file-drop="image/png image/jpeg"`): the island runtime
  then leaves a drop to it only when every dropped file is of those types, and any other
  drop opens as before. Docs' page is such a zone for the pictures it inserts at the drop
  point (PNG, JPEG, GIF, WebP; editors.md, Docs); a document dropped on it still opens in
  its own tab. The Sheets grid is one for PNG, JPEG, GIF, WebP and AVIF, at the cell under the pointer,
  several pictures one row and column further each (each opened in a tab until 2026-12-24).
  Acceptance:
  `shell drop overlay lets a drop reach a file drop zone`
  (`apps/web/tests/components/drop-overlay.test.ts`), `the island runtime leaves a drop
on a file drop zone to the zone, a typed zone only its types` (`apps/web/tests/editor-runtime-drop-zone.test.ts`),
  `a picture dropped on a Docs page is inserted where it lands; a document dropped there opens
in its own tab` (`e2e/web/docs-picture-drop.spec.ts`), `the grid is a file drop zone for the
pictures it inserts, each at its own cell, also while a cell is edited`
  (`apps/sheets/tests/picture-paste.test.ts`), `a picture dropped on the grid lands in the sheet;
a workbook dropped there opens in its own tab` (`e2e/web/sheets-output.spec.ts`).

- The shell fetches an editor's code when a tab of that editor opens (Files, Opening),
  and its likely parts once it has mounted (No editor before the first
  open, below), with same-origin fetches it reads to the end: each file is
  fetched once per page, by the prefetch or by an opening tab's download,
  whichever asks first, and a file the service worker already holds is not
  fetched again (test: `a file the service worker already holds is counted, not
fetched again`). Engine WASM, once downloaded, is compiled in one
  worker, never on the page's thread, and that worker is closed once every compile it
  was given has finished. Test: `a file the prefetch and an opening tab both ask for
is fetched once`.
  Test: `closes the WASM compile worker once every compile it was given has finished`.
- **Offline after the first visit, however slowly the service worker installs.** On a
  first visit the prefetch can start before the worker controls the page; such fetches
  pass the worker by and only the HTTP cache keeps them. Each file fetched while no
  worker controlled the page is fetched once more, at low priority, once one does
  (`controllerchange`, or at once when control came while it downloaded), so the
  worker stores it for offline use; the HTTP cache answers that second fetch, and the
  file still counts as fetched once for the session. Tests:
  `a file prefetched before the service worker takes control is fetched again through it`,
  `a file prefetched under the service worker is not fetched again`.
- **Home works offline after any first visit.** The shell precache includes Home's own
  files, the template shelf and the template catalogue (about 460 KB), also when the
  first visit was an editor link (`/new/docs`, a deep link) that never showed Home, so
  Home opens offline afterwards (owner decision, 2026-11-10: keep it; do not trim it from
  an editor link's first visit). It also holds the routing of a file its name does not
  place (`unknown-file.ts`, with the legacy-text check), so such a file dropped offline
  still opens, as hex at the least (E2E `offline.spec.ts`: `hex: an unknown file opens as
hex for the first time offline`), and in the same chunk the look at an `.html` or `.zip`
  for a HyperFrames composition (`hyperframes.ts`).
- **No editor before the first open** (owner decision, 2026-11-10, after a comparison
  with another web office suite; it replaces the idle prefetch of every editor of
  2026-10-28). On desktop Chromium, an unmetered first visit that opened one editor
  downloaded 9 to 11 MB, every editor's code, against 2.5 to 5 MB with Save-Data on.
  - In a browser tab, a page downloads no editor code while it loads or while the user
    is busy, and nothing on hover, focus or touch of an editor's card or a recent file.
  - Preloading what is very likely needed is fine, strictly while the page is idle
    (`requestIdleCallback`, after the first paint), at low priority, a few files at a
    time (owner refinement, 2026-11-10). Safari has no `requestIdleCallback`: there an idle
    moment is a 50 ms timer (an idle period's length), so the installed app's prefetch
    and the offline download do not wait seconds between files. Opening an editor pauses it: the speculative
    fetches the opening does not need are aborted and wait for the next idle moment
    after the opening's download.
  - **Idle preload of the main editors** (owner decision, 2026-11-10, refining this
    rule after measuring second-editor first opens without it: Sheets +2 s at 40 Mbit/s
    and +7 s at 10 Mbit/s, PDF +1.4 s and +6 s, Slides +0.2 to +1.2 s). In a browser
    tab, on any page (Home or an editor), once the page has fully loaded (the `load`
    event; with an editor tab active, that editor has mounted and its likely parts are
    in) and the user has been idle for 10 s, an unmetered connection (below) prefetches
    the opening files of Docs, PDF and the artboard editor (Slides, Design and Website &
    App share it: one download covers the three), then of every other editor this
    browser used before (the history below: Sheets, Code, Music only once used), the
    editors of open tabs skipped. A metered connection prefetches nothing. A first
    visit without history fetches Docs, PDF and the artboard editor only. The desktop
    and mobile app shells (`platform.app`) serve every file from their own bundle and
    prefetch nothing, neither this preload nor an editor's likely parts (coordinator
    note, 2026-11-10).
    - **The first edit of a document** (decision 2026-12-24) asks for its editor's offline
      list (`editor-preload.json` → `editors`: what the installed app keeps, with the code of a
      recovery copy and Save, a document's embedded fonts included) at once, low priority, without the 10 s idle; if
      part of it fails to load, an edit 10 s later or more asks again. On a metered connection it
      asks for what a Save and a recovery copy run alone (`save` in `editor-preload.json`).
      It leaves out the AVIF encoder (0.97 MB of Image's 1.32 MB) and the AAC encoder. Those,
      and what no list has (BMP, ICO), come from the host's kept
      files when a save needs them after a release. So work begun in this window can be saved and recovered whatever is
      released afterwards; in a browser without a service worker the HTTP cache holds the
      files. A window that opens an editor only after a release finds that code on the host,
      which keeps the files of the last ten releases (docs/RELEASE.md, Files of earlier
      releases): the idle preload therefore stores openings alone.
    - Acceptance: `an opened editor's save code is fetched while idle, on a metered connection with
the first edit and nothing else` and `the save code that failed to load is asked for again by a later edit, once at a
time, without the AVIF encoder` (`apps/web/tests/prefetch.test.ts`), `each edit asks for its
editor's save and recovery code, an open file does not` (`apps/web/tests/workspace-recovery.test.ts`); E2E, for every editor of the
      registry that holds work, `after a release, work begun in a <kind> window is recovered and
saved` (`e2e/web/stale-chunk.spec.ts`).
    - Measured 2026-11-10 against next without it (production build, Chromium, cold
      cache, CPU 2x, 40 ms RTT, median of 3 alternating runs, load average 3 to 26):
      Home on a first visit, idle 15 s after load, 2.56 → 6.45 MB Brotli (editor code
      0.55 → 4.44 MB). Second editor after a blank Doc and a 15 or 30 s stay, click to
      ready: PDF 1.8 → 0.75 s at 40 Mbit/s and 6.1 → 0.75 s at 10 Mbit/s (6.5 to 6.9 MB
      no longer fetched at the click); Slides 1.15 → 0.7 to 0.85 s at 40 Mbit/s, 1.85 →
      1.5 s at 10 Mbit/s; Sheets (not preloaded without history) and Docs unchanged
      within the noise.
    - The idle preload first fetches the on-use parts of the editors of open tabs: code
      an editor loads on first use, never at its opening, that the user very likely
      reaches soon (Docs' ribbon tabs other than Home, its dialogs and panels; editors.md,
      Docs, First open). They are listed per editor with their reason (`onUseAfterOpen`
      in its `kindBuild` entry, `apps/web/src/shell-registry.ts`, written to
      `editor-preload.json` → `onUse`), are kept
      for offline use like the likely parts, and follow every rule of the idle preload:
      unmetered only, low priority, after 10 s idle, paused by user activity (`the idle
preload fetches the on-use parts of open editors first`, `an editor's on-use files
are prefetched for offline use and not part of its opening`). The player of PowerPoint's own
      animations is such a part of Slides and Design (2027-01-01; `Slides and Design open without
the player of PowerPoint's own animations, and keep it offline`,
      `apps/web/tests/editor-preload.test.ts`).
    - A worker script is an emitted file that the build puts on every list whose code
      names it. One that an editor starts only on use is listed with its reason
      (`workersOnUse` in its `kindBuild` entry) and is one of its on-use parts, never part
      of its opening: the PowerPoint save worker of Slides and Design starts with the first
      save of a .pptx, and the embedded-font worker when an opened deck has embedded fonts,
      although the PowerPoint capability that names both is in their openings (2026-11-26:
      Slides' modelled first open 8,425 → 6,596 ms; `a worker an editor starts on use is
not part of its opening`, `tools/tests/check-web-build.test.mjs`).
    - A worker's own lazy parts are emitted files only the worker's code names, outside
      the page's chunk graph, so no list holds them by default (Music's synthesizer
      instruments alone are 75 files). Those an offline first use needs are listed with
      their reason (`workerPartsOnUse` in the kind's `kindBuild` entry, a module path as
      for `onUseAfterOpen`): of the workers in the editor's offline list, the parts holding
      a matching module, with their imports and the WebAssembly files their code names,
      join its offline list and its on-use parts, never its opening. Music keeps its score importer (`onUseAfterOpen`, with the import
      Worker its code names) and the ZIP checks that Worker loads with the first compressed
      MusicXML (.mxl), so a first offline .mxl import finds them (2026-12-04, after the
      ZIP checks left Music's first open; `a Music import finds the import Worker and its
ZIP checks offline, not the synthesizer's instruments`,
      `apps/web/tests/editor-preload.test.ts`; E2E `a compressed MusicXML file opens for the
first time offline once the installed app prefetched Music`, `e2e/web/offline.spec.ts`).
      Docs keeps the field check, the OOXML repair and the SHA-256 (paragraph ids and new
      picture names) its save worker imports on every Save, so a first offline save finds
      them, and the parts it imports only for some documents, the chart patches (a chart
      edited), the data bindings (bound content controls) and the 3D save pass (a 3D picture;
      docs-model3d.md, Laziness and budgets), so a first offline save of such
      a document finds them too (`a Docs file saved for the first time offline finds the .docx
build Worker's lazy part %s`,
      `apps/web/tests/editor-preload.test.ts`; E2E `a first offline DOCX save finds the save
worker's own lazy chunks in the offline copy`, `e2e/web/offline.spec.ts`).
    - Every `likelyAfterOpen`, `onUseAfterOpen` and `workerPartsOnUse` rule of an editor in
      the build, and every top-level alternative of its pattern, matches a module of the
      build (the page's chunks or a worker's); the build fails on one that matches nothing,
      so a renamed or deleted module never leaves a dead rule behind. An alternative naming
      an editor switched off in this build (`/apps/svg/` with SVG off) is not checked
      (`the build fails on a preload rule or alternative that matches no module`,
      `apps/web/tests/editor-preload.test.ts`).
    - Every part a Save or a recovery copy loads is in the kind's offline list: a save whose
      part does not load is refused, and a browser keeps a failed `import()` failed for as
      long as the page is open. One table, `apps/web/src/save-code.ts`, names for each kind the
      formats it writes, the recovery copy and a text file's other encodings among them, and the
      modules that write them (`starts`, on the page and in every worker that saves). The build
      follows the code from there, through what those modules import and every part they load, to
      the end, and fails on a part it reaches, or a file such a part imports, that the list leaves
      out. The formats are the app's own (`savedFormats`: what a kind of `kindRegistry` opens and
      writes back, its Open with formats, and its Save As types in `conversions.json`): the build
      fails on one the table does not name, and on a named one the kind does not write. A format
      whose writer is not kept is named with the reason and its save is refused without a line
      (`online`: the office converter's, and M4A outside the installed app), as is one that is
      only opened (`never`). A part no
      save runs is an exception (`leaves`): one module, never a pattern, with its reason. A start
      or an exception that is no longer in the build fails it. A kind that saves and is not in
      the table does not compile. On the page the modules of the kind's opening are not followed,
      as they load the parts of every other command. So the rule for the code: what a save loads,
      a dialog of Save As too, it loads from a module the walk follows, never through another
      module of the opening.
      The build cannot tell when the code breaks this rule, nor see an `import()` of a name put
      together at run time, so an E2E test goes through the same table: format by format it opens
      a document, waits for the likely parts alone (for a format of `idle` for the on-use parts
      too), cuts the line, edits, sees the recovery copy, saves with Save and with Save As and
      reads the edit back; it fails on a script of the editor that is asked for after the edit
      and is in neither the opening nor the save's list, even when it happens to be there (one that
      ran earlier it does not see). The page and
      each worker have copies of their own, and each is asked for its own (`the build fails on a
part of a kind's save that its offline copy leaves out`, `the build also fails on a part that only a
part of the save loads`, `every format a kind saves in, from the app's own lists, has a start or a
reason`, `a new part, a new part of a part and a new package in the save of %s fail the build`,
      `a first offline save of %s finds the page's last steps, the document properties and the
macros left out`, the same
      file; E2E `<kind>: the first edit after the line is gone has a recovery copy and saves as
<format>`, the usual format of each kind in `e2e/web/offline-saves.spec.ts`, the others in
      `offline-saves.nightly.spec.ts`, as is `sheets: the question before a workbook is saved as
<format> comes with the line gone`; `a .pptx opens, presents and saves with a new picture for
the first time offline`, `e2e/web/offline.spec.ts`).
    - What opens a file is asked for its parts in the same way: a second table in
      `save-code.ts`, `openCode`, names for each kind the workers that read its files, and for
      Code the module that loads the colours, and the build fails on a part they load that the
      list leaves out. Docs keeps the parts of its Markdown worker, so "Edit as a document" opens
      a .md for the first time offline, and Code the colours of Markdown; Image keeps the finder
      of a camera RAW's preview, the CAD viewer the legacy code pages of a DXF and Music the check
      of a long score that keeps its voices. Docs, Slides and Design keep their workers' TIFF
      decoder (35 KB each): without it a .docx or .pptx with a TIFF picture does not open
      (decision 2027-01-02). Left out with the reason: the colours of the other languages, whose
      files open as plain text (`the build fails on a part of what opens a file that the offline copy leaves out`,
      `apps/web/tests/editor-preload.test.ts`; E2E `a Markdown file opens as text and as a
document for the first time offline`, `a .docx with a TIFF picture opens for the first time
offline` and `a .pptx with a TIFF picture opens for the first time offline`,
      `e2e/web/offline.spec.ts`).
    - An export's code need not be kept: without a line the export is refused with the reason and
      the document stays as it was (E2E `an export whose code is not there is refused with the
reason and keeps the document`, `e2e/web/offline-saves.spec.ts`).
    - Those files are the first of the opened editor's likely parts, so a document opened
      online gets its recovery copy and saves when the connection is lost before its first
      edit. The writer of a format few documents have (`idle` in the table: Markdown and HTML,
      .gladdoc, AVIF, Code & Text's data formats) comes with the on-use parts instead, and on
      a metered connection with the first recovery copy or save that needs it (`what a save runs is
fetched while idle, before the other likely parts`, the same file; E2E `a .docx edited on a metered
line has a recovery copy and saves once the line is gone`, `e2e/web/bad-networks.spec.ts`). Two
      limits: a .docx saved with Embed fonts and a PDF text in a font of ours read a WOFF2 font,
      which itself comes from the network, as does the code that reads it. On a metered
      connection a Slides or Design save made offline does not embed fonts it has not embedded
      before (font-embedding.md, 4; decision 2026-12-25).
    - A connection lost before they came refuses the save, and the next one asks again. On the
      page, an `import()` starts only when its files have been
      read: a browser keeps a failed one as failed until the page is loaded again, also under
      another address when a file it imports was the one missing (Chromium, Firefox and WebKit,
      2026-12-24). In the shell's page this holds from the first opening on, so Try again
      works after a line that dropped while the first document opened; the files the opening
      brought are not read again. In an editor's frame it holds once the editor has mounted, as
      a frame that failed is loaded anew. The build puts this around Vite's own helper, so it
      holds for every lazy
      part (`apps/web/config/whole-imports.ts`; `a part whose %s does not arrive is not
imported, and loads once the connection is back`, `a file the opening's download brought is not
read again`, `apps/web/tests/whole-imports.test.ts`; `a file that did not arrive for an opening is
not counted as there, so its import asks again`, `apps/web/tests/prefetch.test.ts`; E2E `a flapping
connection ends in the editor or in Try again, never an endless spinner`, and,
      for every editor of the registry that holds work, `a new <kind> document whose recovery
copy lost the connection saves once it is back`). A
      worker that could not load a part is replaced once it has no other call (`a worker that
could not load a part of its code is replaced for the next call, as it keeps the failed
import`, `packages/platform/tests/timed-worker.test.ts`; the same in Image's
      `format-pool.test.ts` and artboard's `pptxSaver.test.ts`), and Sheets, whose engine
      worker holds the open workbooks, runs the task in a worker of its own (`a save whose code
could not load in the engine worker is written in a worker of its own`,
      `apps/sheets/tests/web-bridge.test.ts`; E2E `a workbook whose save lost the connection
before its code came saves once it is back`).
    - Design and Website & App run in the Slides editor and share its opening, but an open
      design's on-use parts are its own (`the idle preload fetches an open design's own
on-use parts, not Slides'`, `apps/web/tests/prefetch.test.ts`).
    - Low priority, a few files at a time. Typing, clicking, scrolling or dragging, in
      the shell or in an editor's frame, restarts the 10 s; while it runs no further
      file starts. Opening an editor aborts the speculative fetches its opening does not
      need; they start again at the next idle period, after the opened editor has
      mounted and fetched its likely parts. A file the preload could not fetch (offline,
      with no cached copy; a refusal from the host) is asked for again after 1 s, then
      2 s (the delay doubles, at most 60 s), never at once in a loop; after 3 failures the
      preload leaves it until an opening fetches it or the browser's `online` event
      (coordinator decision, 2026-12-05; build 25: offline, one chunk was requested 8,754
      times in 20 s; `offline, the idle preload asks for each file at most 3 times in 60 s,
then again once online`, `apps/web/tests/prefetch.test.ts`). The `online` event also asks
      again for the preload list itself when its request failed (`a preload list that
failed offline is asked for again once online`).
  - Opening an editor (a card, a file, a drop, a `/new` link, a restored tab) downloads
    the files its opening needs (Opening, Download progress). Once that editor has
    mounted, it fetches while idle, on any connection, its likely parts: what it is
    very likely to need soon (Save, Print and Export as PDF, the common dialogs and what
    the Home tab uses at once). Rare or heavy parts (OCR, the office converter, AI,
    other interface languages, rare dialogs) load on first use, so offline they need a
    first use online. The likely parts are listed per editor in one place, each with
    its reason (`likelyAfterOpen` in its `kindBuild` entry, `apps/web/src/shell-registry.ts`,
    written to `editor-preload.json` → `likely`); `tools/check-web-build.mjs` checks that they are
    in the editor's offline list and not in its opening (`an editor's likely files are
prefetched for offline use and not part of its opening`).
  - Measured 2026-11-10 (production build, Chromium, cold cache, unmetered, 40 Mbit/s,
    median of 3, Brotli q11; opening a blank document from `/new`, until 2 s quiet or
    30 s): Docs 9.47 → 2.66 MB, Sheets 9.34 → 3.92 MB, Slides 8.93 → 1.69 MB, PDF 8.88 →
    2.44 MB; Home with a recent Docs file and a cold cache, idle 10 s: 11.31 → 5.15 MB
    (Home's own pictures and template strip included).
  - **Installed app** (Install: `display-mode` standalone, window-controls-overlay,
    minimal-ui or fullscreen, or iOS `navigator.standalone`): the install dialog promises
    that the app opens offline after the first visit, so after the first paint it
    prefetches editors while idle, all their files: every editor on an unmetered
    connection (every kind editor-preload.json lists, the viewers included: `the installed
app's offline copy holds every editor the build lists`); on a metered one only the editors this browser used most and last (one
    or two), and nothing without a history. This is the "Web app · light" choice; "Web
    app · full" adds the converter, OCR and Remove Background files (Install).
  - A connection is metered when the browser says so: Save-Data on
    (`navigator.connection.saveData`), a cellular connection (`connection.type`
    `cellular`), or a slow one (`effectiveType` `slow-2g`, `2g` or `3g`). Only Chromium
    browsers have `navigator.connection`, and `type` mostly only on Android and
    ChromeOS; Firefox and Safari (every iOS browser) give no signal. Without a signal
    (no `navigator.connection`, or no `type`), the device decides: a coarse primary
    pointer (`matchMedia('(pointer: coarse)')`, phones and tablets) counts as metered,
    any other device (desktop) as unmetered (owner decision, 2026-10-28). A connection
    that turns metered stops the rest of the installed app's prefetch.
  - The history is a count and a time per editor kind in
    `localStorage['gladoffice.shell.editorUse']`, recorded when a tab is created (not when a
    session restores one); it never leaves the browser and holds no file names. Blocked
    storage means no history: nothing is prefetched.
  - The preload works out its list of files once while the open editors and the history
    stay the same, not again after each file it fetched (2026-11-28: the whole list each
    time, a URL per file, was up to 1.4 s of main-thread work while a search ran).
  - Tests: `the idle preload works out its files once, not again after each file`, `a browser tab prefetches the main editors' openings after 10 s idle, once
loaded`, `the idle preload waits for the opened editor to mount and fetch its likely
parts`, `the idle preload runs on an unmetered connection only`, `the idle preload skips
the editors of open tabs`, `the idle preload adds the editors used before`, `user activity
restarts the 10 s and pauses the idle preload`, `the app shells prefetch nothing`, `an opened editor fetches its likely parts
while idle on any connection, not its rare ones`, `a speculative fetch gives way to an
opening tab and resumes at the next idle period`, `lists every editor used before, last
used first`,
    `the installed app prefetches every editor while idle on an unmetered
connection`, `the installed app on a metered first visit prefetches nothing while idle`,
    `the installed app on a metered connection prefetches only the editors used most and
last`, `Save-Data, cellular and slow connections count as metered`, `without a
connection type a coarse pointer counts as metered, a desktop as unmetered`, `reads the
pointer from matchMedia when the connection gives no type`, `records editor use locally
and survives blocked storage`, `without requestIdleCallback an idle moment is a short
timer` (`apps/web/tests/prefetch.test.ts`), `an opened editor
fetches its likely parts once it has mounted`
    (`apps/web/tests/workspace-opening-progress.test.ts`), `records editor use when a tab
is created, not when a session restores one` (`apps/web/tests/workspace-tabs.test.ts`),
    (E2E, `e2e/web/prefetch.spec.ts`; the third in Chromium only) `a first visit idle 10 s on Home fetches
the Docs, PDF and artboard openings and not Sheets`, `Home with Save-Data fetches no
editor code while idle`, `opening an editor during the idle preload gets its files
first`, `the installed app on a metered connection prefetches the editor used before`,
    `the installed app on an unmetered connection prefetches the editors`.

## New links

`https://gladoffice.com/new/<type>` opens a new, unsaved document of one kind. The
types are the Home cards and the Subtitle editor; an alias is another way to write a type, matched
case-insensitively (`/new/DOCX` is `/new/docx`):

| Type     | Opens       | Aliases                                                |
| -------- | ----------- | ------------------------------------------------------ |
| `doc`    | Docs        | `docs`, `docx`, `word`, `document`                     |
| `sheet`  | Sheets      | `sheets`, `xlsx`, `csv`, `xls`, `excel`, `spreadsheet` |
| `slides` | Slides      | `slide`, `pptx`, `ppt`, `powerpoint`, `presentation`   |
| `pdf`    | PDF         |                                                        |
| `design` | Design      |                                                        |
| `site`   | Web & App   | `app`, `website`, `web`, `mobile`                      |
| `video`  | Video       | `movie`, `clip` (the Video viewer is `player`)         |
| `text`   | Code & Text | `txt`, `md`, `markdown`, `code` (no `html`)            |
| `music`  | Music       | `sound`, `song`                                        |

- **Which document.** The same as the card's New on Home (`homeCategories`): a new
  document of that kind, named "Untitled …" in the interface language. `/new` alone,
  `/new/`, and a type nobody knows go to Home, with no error page.
- **Format aliases choose the first save.** A plain name saves in the editor's default
  format (`.glad` for Slides and Design, `.docx`, `.xlsx`, `.txt`). An alias that names a
  format starts the document in it, so the first Save suggests that extension:
  `pptx`, `ppt` and `powerpoint` give `.pptx` (the new deck is a blank `.pptx` Slides
  opened, so it rebuilds as one); `xlsx`, `xls` and `excel` give `.xlsx`, and `docx` and
  `word` give `.docx` (the defaults of Sheets and Docs); `md` and `markdown` give
  `Untitled.md`, so Code & Text starts in Markdown. `csv` gives `.xlsx`: new Sheets
  documents start as workbooks; opened CSV/TSV files save back in their text format
  (editors.md, CSV and TSV Save). `.ppt`, `.xls` and `.doc` are
  never a first save; they are reached through Save As. In every case the first Save
  asks where, as for a template.
- **No brand names in the interface.** Word, Excel and PowerPoint are only aliases in
  the address; no label, title or message shows them.
- **Viewers.** Each viewer has a link too (`ebook`, `archive`, `font`, `email`, `calendar`,
  `notebook`, `player`, `model`, `paged`, `cad`; `newTypes` in `kindRegistry`). A viewer
  makes no document: its link asks for a file of its formats, or, when the browser allows no
  picker because the link came without a click, shows the Other viewers page (viewers.md,
  The viewer frame).
- **PDF.** There is no blank PDF; `/new/pdf` opens the PDF editor as its New button on
  Home does, at its start state (open or create).
- **A library piece** (owner, 2026-10-31). `#/new/music?piece=<id>` opens a copy of the
  music library's piece `<id>` in a new music tab, as the library's Open does (named after
  the piece, its first save asks where); Home's Music strip links to it. An id the
  catalogue does not know, or a piece that cannot load, leaves Home with a notice
  (`musicPieceNotFound`). Test: `a music new link may name a library piece`
  (`apps/web/tests/new-links.test.ts`).
- **A website with articles** (decision 2027-01-01). `#/new/site?project=astro` (or `hugo`) opens a
  blank website with its standard pages on and that project set for Publish (site-content.md, 1);
  the template gallery takes the same `project` (libraries.md, 1). Another value, or another type, is a
  plain new document. Test: `a website new link may name the project it is published as`
  (`apps/web/tests/new-links.test.ts`).
- **Libraries** (owner, 2026-11-18): `#/new/image?library`, `#/new/svg?assets` and
  `#/new/audio?sounds` are rewritten to the library addresses `#/image-lib`, `#/svg-lib` and
  `#/sound-lib` (libraries.md, 1); the two items below describe them before that change.
- **Sound effects** (owner, 2026-11-17). `#/new/audio?sounds` opens a new Audio tab with its
  Sound effects list open, as the Home Audio card's count does (audio.md, Sound effects); the
  shell's tab template is `sounds`, as `library` is the Image tab's. Only Audio takes it; on
  any other type it is ignored. Test: `the sounds new link makes an Audio tab with the sound
effects template` (`apps/web/tests/new-links.test.ts`).
- **Routing.** The address is `/#/new/<type>` inside the app (`#/new/<type>` is the hash
  route). The app opens the document on load and on `hashchange`, and replaces the
  address with `#/home`, so the new tab's own entry follows and Back never opens
  another document. The static host turns `/new/<type>` into that hash address
  (`apps/web/public/_redirects` for Cloudflare Pages, 302; `/new` goes to `/`);
  `vite dev` and `vite preview` do the same, and the service worker redirects an
  offline `/new/…` navigation to the cached shell's hash address
  (`apps/web/STATIC-HOSTING.md`).
- **Install shortcuts.** `manifest.webmanifest` lists `shortcuts` for New document, New
  spreadsheet, New presentation, New design and New song, as `./#/new/<type>`. A
  manifest cannot take the interface language, so their labels are English.
- Tests: `new links name a document and its first format`, `a new link ignores case and
sends an unknown type to Home` (`apps/web/tests/new-links.test.ts`), `the dev and
preview servers redirect /new links`, `redirects /new links to the shell,
offline too` (`apps/web/tests/service-worker-cache.test.ts`), `the manifest has the install shortcuts`
  (`apps/web/tests/manifest.test.ts`); acceptance (`e2e/web/new-links.spec.ts`): `/new/doc
opens a new document`, `/new/xlsx saves as .xlsx`, `/new/pptx saves as .pptx`,
  `/new/md saves as .md`, `/new/music opens a new song`, `an unknown /new type opens Home`,
  `/new opens Home`, `a viewer's new link without a click opens the Other viewers/editors page`.

## Website content card (decision 2027-01-01)

- **The card.** "Website content" (`label_content`, `description_content` "Write articles, change
  pictures, import Word files, publish to your website"), a link to the content manager
  ([site-content.md](site-content.md), 1), directly after Website & App. Its glyph is a newspaper on
  Website & App's green. No format bubbles, no template count; Hide and Move like the other cards.
- **Only with a website.** The card is there only while this device knows a website
  (`knownSites()`); everybody else's Home stays as it is. It comes in when Home is shown again after a
  website was opened or published, without a reload, and at once after that happened in another browser
  tab (the `storage` event).
- **One website** opens at once, at its list (`contentRoute`); more open "Your websites".
- **In the registry.** Its entry of `homePageCards` has `after: 'web'`, its place among the create
  cards, and `needs: 'website'`, its condition. `pageCards()` (`apps/web/src/page-cards.ts`) gives the
  page cards this device has now, each with the address it opens; Home, its hidden items, the
  layout's card list and the command palette (after the New entries, before Tools) read that.
  A saved layout keeps its order and gets the card after Website & App, wherever that stands.
- Tests: `a page card that needs a website is there once one is known, after Website & App`,
  `a layout with its own order gets Website content after Website & App`
  (`apps/web/tests/home-layout.test.ts`), `Website content comes in when Home is shown again after a
website was connected` and `Home shows a website that another browser tab connected`
  (`apps/web/tests/components/home.test.ts`), `the command palette offers Website
content once a website is known` (`apps/web/tests/components/command-palette.test.ts`), `palette Website
content, Tools, Batch convert and a tool leave the editor for their page` (`command-palette-run.test.ts` there); E2E `Home has
Website content once a website is known, and it opens its list` (`e2e/web/site-content.spec.ts`).

## Tools card (decision 2027-01-01)

- **The card.** The last create card, after Other viewers/editors: **Tools** (`label_tools`,
  `description_tools` "Batch convert, calculator, QR codes, calendar, time tools, etc."; a card that
  is too narrow cuts it off), a link to `#/tools` ([tools.md](tools.md)). Its tile is the **logo's red
  and blue, split diagonally**, with a wrench (Kind colours, above). No format bubbles, no template
  count; Hide and Move like the other cards.
- **It was Batch convert** (until 2027-01-01): a saved layout that names `convert` has Tools in the same
  place, hidden if Batch convert was (`renamed-kinds.ts`); a layout saved before either existed gets it
  after Other viewers/editors.
- **Page cards.** Other viewers/editors, Tools and Website content (above): each is one entry of
  `homePageCards` in `apps/web/src/home-cards.ts` (`id`, `route`, `icon`), which Home, its hidden-items
  list, the layout's card list (`home-layout.ts`) and the command palette read; nothing else names them
  one by one.
- Tests: `Home ends with Other viewers/editors and Tools, both page cards from the registry`
  (`apps/web/tests/components/home.test.ts`), `the page cards are registry entries`
  (`apps/web/tests/shell-registry.test.ts`), `a layout saved with Batch convert has Tools in its place,
hidden if it was`, `a layout saved before Tools gets it after Other viewers/editors`
  (`apps/web/tests/home-layout.test.ts`).

## Batch convert page (owner, 2026-11-16, Alpha)

- **Reached** from the largest tile of Tools, files dropped there, and "Batch convert"
  (`label_convert`) in the command palette; until 2027-01-01 it had a card of its own.
- **The page** (`#/convert`; conversions.md, 10): shown in Home's place, in the frame of the tools
  (tools.md, 1) with the heading "Batch convert"; its component, runner and
  data load the first time it opens. Its address follows the links-to-routes rule: the tile is an
  `<a href="#/convert">` handled in-app only for an unmodified primary click (`plainClick`).
- **Prefilled route.** `#/convert?to=<ext>&from=<ext>[,<ext>…]` (conversions.md, 10.4):
  `to` preselects One format for all with that target, `from` limits Add files. Help
  pages link to it. With `&quality=` it is Compress pictures (tools.md, 2).
- **Recipes.** Use a recipe, the third choice under Convert to, and `#/convert?recipe=…`
  (conversions.md, 10.9).
- **Path redirects on the main site** (as New links; owner, 2026-11-16): the exact path
  `/convert` goes to `/#/convert` and `/viewers` to `/#/viewers`, 302, keeping the query
  (`/convert?to=pdf` reaches the page with `to=pdf`: the app reads the query from the hash
  or, as a host may leave it, from the search). Never `/convert/*`: the converter's files
  live under `/convert/manifest.json` and `/convert/<module>.<hash>/`. The Help site's
  conversion pages moved from `/convert` to `/conversions` so that `/convert` is the app's
  (help-site.md). The app itself has no language paths (a deep link takes `?lang=`),
  so no redirect is repeated under a language prefix. `apps/web/public/_redirects` holds the
  rules; `vite dev`, `vite preview` (`config/new-links.ts`), the static server used for
  previews and the 4179 routing (`tools/serve-static.mjs`, which reads `_redirects` with
  exact-path matching), the deploy check and the service worker's offline navigation do the
  same (`apps/web/STATIC-HOSTING.md`).
- **Other viewers page.** Its Batch convert images button is gone (viewers.md, Shell).
- Tests: `the command palette offers Tools, Batch convert, every tool and every shortcut` and `the command palette
finds the tools by what people type, best first` (`apps/web/tests/components/command-palette.test.ts`), `the page starts with the files dropped on the
Tools page, once`, `the way back leads to Tools` (`apps/web/tests/components/convert-page.test.ts`), `the convert
route reads to and from from the hash or the search` (`apps/web/tests/convert-route.test.ts`),
  `/convert and /viewers redirect to their hash routes with the query, /convert/ files do
not` (`apps/web/tests/new-link-redirect.test.ts`), `the dev and preview servers redirect
/convert and /viewers` and the service worker's offline redirect
  (`apps/web/tests/service-worker-cache.test.ts`); E2E `e2e/web/batch-convert.spec.ts`
  (conversions.md, 10.5) and `/convert?to=pdf opens Batch convert with PDF chosen`.

## Deep links (owner decisions, 2026-10-28)

Other sites of ours (the style site, `docs/spec/styles-site.md`) link into the app with two
query parameters. Both work on any app address (`/`, `/?lang=fr#/templates/<id>`, the targets
of New links); the static site pages (About, Privacy, …) do not read them.

- **`?lang=<code>`.** When `<code>` is an interface language (`LANGS`, matched without regard
  to case: `zh-tw` is `zh-TW`), the app starts in it and saves it as the reader's choice in
  `localStorage['gladoffice.ui.language']`, replacing any earlier choice, exactly as choosing it in the
  language menu does (Header, Language). Storage that throws is ignored: the visit still uses
  the language. An unsupported or malformed code is ignored and the usual rules apply (the saved
  choice, else the browser's languages).
- **`?template=<id>`** creates a new document from that template, as **Use this template**
  does: the template knows its kind (deck, design, website, app…), and the editor loads it in the
  interface language when the template has it, else in its own (Home › Templates › Preview
  language). The document opens over Home once the session is back, as a New link's does. An id
  the catalogue does not know opens Home and says so in a notice (`templateNotFound`). With a
  New link's route as well (`/new/doc?template=…`), the template wins and no other document is
  made. `?template=` and `?lang=` combine: `?template=<id>&lang=fr` opens the template in a
  French interface.
- **`?format=<format>&style=<id>`: Start blank in a style** (owner decision, 2026-11-02; the
  style site's Start blank in this style, styles-site.md, Style page). A new, unsaved blank
  document of that format, opened over Home once the session is back, as a New link's is, and
  dressed in the style as its editor opens it (editors/design-styles.md, Start blank in a style). The
  formats (`BLANK_FORMATS`, `apps/web/src/blank-formats.ts`), each the size most of the
  catalogue's templates of that kind have: `presentation` (Slides, 1920 × 1080),
  `website` (a website, 1440 × 1024, as Home's card), `poster` (1296 × 1728), `social-post`
  (1080 × 1080), `doc` (816 × 1056), `flyer` (794 × 1123), `social-story` (1080 × 1920),
  `invitation` (1000 × 1400), `mobile-app` (an app, 390 × 844), and since 2026-11-02
  `resume` (816 × 1056), `infographic` (800 × 2000), `business-card` (525 × 300) and
  `certificate` (1123 × 794), the sizes of their template categories; a design is named "Untitled
  design", a website or an app "Untitled website", a presentation "Untitled presentation".
  The format is matched without regard to case; an unknown one is ignored (the usual start),
  and so is a style without a format. A style that is not a style id (lower-case words joined
  by hyphens) is left out and the blank stays plain; so is one the style data does not know
  (no notice). `?template=` wins over `?format=`: one document, never two; a New link's route
  with it (`/new/doc?format=…`) makes only the format's document. Like `template`, `format` and
  `style` leave the address before the first render. `/new?format=poster&style=<id>&lang=fr` is
  the shareable form (the host keeps the query, below).
- **`/new?template=<id>`** is the shareable form. The host keeps the query when it redirects a
  New link (`/new?template=<id>&lang=fr` → `/?template=<id>&lang=fr`; Cloudflare Pages'
  `_redirects` keeps it, `vite dev` and `vite preview` do in `config/new-links.ts`, and so does
  `tools/serve-static.mjs`, which follows the build's `_redirects`; nginx needs
  `$is_args$args`; `apps/web/STATIC-HOSTING.md`). The service worker answers the same redirect
  offline and serves the cached shell for a navigation to the app's own address with a query.
- **`/#/install`** opens the Install dialog over Home, from any page or site of ours
  (Install › Address); unlike the parameters above it stays in the address while the dialog
  is open.
- **Used once.** Before the first render the app removes `lang`, `template`, `format` and `style` from the address
  with `history.replaceState`, keeping the hash route and any other parameter, so a reload or
  Back never switches the language again or makes a second document; the new document's tab then
  takes the address as a New link's does.
- Tests (`apps/web/tests/deep-links.test.ts`): `a lang parameter names a supported interface
language in any case`, `an unsupported or malformed lang is ignored`, `the address loses lang and
template and keeps its route and other parameters`, `a template parameter names the template
to create`, `a format parameter names a blank format, and a style the style it starts in`,
  `the address loses format and style too`; `the dev and preview servers keep a new link's query`
  (`apps/web/tests/new-link-redirect.test.ts`); `redirects /new links to the shell, offline too`,
  `serves the shell for the app's address with a query, offline too`
  (`apps/web/tests/service-worker-cache.test.ts`); acceptance (`e2e/web/deep-links.spec.ts`,
  Chromium): `lang overrides a stored choice and leaves the address`, `/new?template= opens a
document from the template`, `an unknown template opens Home with a notice`, `/new?format=poster&style= opens a blank poster in the style`.

## Files

- **Opening.** Open (Ctrl/⌘O), from the file picker, a drop, or the PWA file handler.
  Until the editor has mounted, the shell covers the tab with its loading screen,
  except while the editor shows its own opening progress (`EditorContext.onOpeningProgress`,
  sent as `opening-progress`): a Docs file converting through the office converter
  shows its phase and Cancel, which must stay in front of the user.
  An editor that has not loaded after 15 s, or that fails to start, gets a panel with
  "Could not open …" and Try again, worded in the current language (an editor's own
  failure reason is shown as it came), and Report on GitHub, which opens a prefilled
  GitHub issue without the file's name (quality.md › Bug reports); an editor that loads
  after all removes the panel. A save asked of an island before its editor loaded fails with the shell's
  own "not ready" text, and so does a capture the editor declines because its document
  is still opening (`EditorNotReadyError`, sent as `failed` with `notReady`); a
  recovery capture declined that way is never reported and is taken again with the
  next edit. An editor that mounted while its file still loads and then cannot open
  it says so through
  `EditorContext.onOpenFailed(message)`, sent as `failed` without a request: the tab
  shows the failure panel with that message and Try again, and is no longer mounted
  (no save, capture or recovery copy; a late `mounted` does not clear the panel).
  A known browser limit is not a fault (owner decision, 2026-11-13): an editor that
  cannot open a file because this browser lacks what the format needs (HEIC without an
  HEVC decoder, JPEG XL without its decoder: image-editor.md, Formats) throws
  `BrowserLimitError` from `@gladoffice/platform` with its message, which says what to
  use instead; it crosses to the shell as `failed` with `limit: true`. The panel then
  states the limit plainly in its heading ("This browser can't open {name}"), shows the
  message, and offers neither Try again nor the bug-report links. Tests: `a known
browser limit shows the plain heading and no Try again or bug report`, `a page
editor's browser limit reaches the panel as a limit`, `a HEIC this browser cannot
decode fails as a browser limit`.
  Tests: `an editor that loads after the 15 s limit clears its failure panel`, `a
capture before the editor has loaded fails as not ready, without English text`, `an
editor whose file fails to open after mounting shows the failure panel and never
saves`, `a late mounted report never clears an editor failure message`.
  - **Download progress.** An editor's code that is not in the browser yet (a first
    open on a slow connection: Sheets is about 13 MB with its engine) is downloaded by
    the shell before the editor starts: the files its opening needs
    (its kind's `editor-opening/<kind>.json`, as `editor-preload.json` → `opening` and
    `sizes` have them: `an opening reads its own kind’s opening list, never the whole
preload list`), through the same
    deduplicated fetches as the prefetch, so a file is downloaded once and the editor
    then loads it from the browser's cache or the service worker. Meanwhile the
    loading screen shows, under "Opening…", a determinate bar (a native
    `<progress max="100">` drawn with theme tokens, so its role and value come from the
    element; captioned "Downloading the Spreadsheet editor… 45%" in the current language
    and number format) that grows as the bytes arrive, counted against the sizes the
    build recorded (in whole KiB, rounded up: every first open reads the list, and
    byte counts made it longer). The bar appears only once a download has run
    for 300 ms and, at its pace since its first bytes, has more than a second to go
    (with no bytes yet, after a second), so an editor read from the browser's caches
    shows nothing extra, even when the service worker takes a few hundred
    milliseconds to answer; once shown, it goes when the download ends or the editor
    mounts. It lives in the tab's panel: the rest of the shell stays
    usable. The tab itself shows the same share as a 2 px line along its bottom edge,
    filling from its inline start (right to left in RTL languages), drawn over the
    tab's own border so the strip never moves: the download stays visible from Home or
    another tab. That line is decoration (`aria-hidden`); the tab is `aria-busy` until
    its editor mounts, and its description (the tooltip, "_name_ — _state_ — _Kind_") carries
    the caption with the share in place of "Opening…", while the panel holds the
    progressbar. Without a preload list (the dev server) the editor loads its code
    itself, without a bar. Tests: `the opening download share counts each listed file up to its
recorded size`, `the opening download waits 300 ms before showing its share and
clears it when it ends`, `a download about to end never shows its share`, `a download with no bytes yet shows
its empty bar after a second`, (E2E, `e2e/web/editor-download.spec.ts`) `a slow first
open shows a download bar that advances and is gone at mount`, `the tab's own
download line advances while Home is shown`, `an editor opened from a warm cache
never shows a download bar`.
  - A download that keeps moving never trips the 15 s limit: each progress report
    restarts it, as the office converter's do (docs/spec/architecture.md), and so does
    any file the page finishes downloading meanwhile (on a slow connection the editor's
    files can wait behind the page's own; quality.md, Bad networks); a download that
    stops moving for 15 s does. An editor whose code did not arrive shows the panel's
    own connection text, never the browser's error. Tests: `a download that keeps moving outlives the
15 s limit`, `a download that stops moving trips the 15 s limit`.
- **Picked sources are not recent files.** A file an editor picks to use, not to open
  in a tab (a picture to insert, an AI attachment, a workbook to merge, a document to
  compare, pages to insert into a PDF), is read with `files.open({ record: false })`:
  it never appears in Recent files and leaves nothing in browser storage. Test:
  `a file picked with record false never becomes a recent file`.
- **Saving.** Save (Ctrl/⌘S) and Save As (Ctrl/⌘⇧S) go through `@gladoffice/platform`:
  - Either one asked for while the tab's editor still loads (the key, in the shell or inside
    the editor's frame, or the command palette; `requestSave`) is kept (the last one), and runs
    once the editor has mounted, if the tab is still in front; an editor that cannot open
    drops it. Tests: `a save asked for while the editor loads runs once it has mounted, in the
front tab only`, `a kept save is dropped when the editor could not open in time`
  - Every editor tells the shell of every edit (`onEdit(rev)`, Save state), also one made while the
    document is already unsaved, never only when its unsaved state turns: a Save clears
    the tab only if no edit was told while it wrote, so an edit made during the write keeps
    the tab unsaved. Test in Docs, Design, Image, Audio, Music, Code & Text, SVG Vector and
    3D: `an edit made while a save writes keeps the tab unsaved`
  - With the File System Access API, the file is written in place.
  - **A file changed on disk** (2026-12-24). No Save replaces a file that is not as this tab last
    read or wrote it, unless the person says so: Ctrl/⌘S, the save in a close question, an
    agent's, a package folder's, on the web and in the desktop app.
    - The check is one place, `packages/platform/src/write-guard.ts` (`folder-changes.ts` for a
      package folder), once the write permission is granted and right before the write. It
      compares the size, then the bytes in pieces of 4 MB up to the first that differs, with
      `SaveOptions.base`: the bytes the tab last read or wrote. Never a date: a sync changes it,
      a copy keeps it, and the desktop app's handles tell none. Opening a file costs
      nothing more, and no further copy of it is held in memory. An unchanged file is read once per Save,
      however large; one of another size is not read at all.
    - Its own writes never raise the question: a file that already holds the bytes being saved
      passes (a save written though it was reported as failed), and so does one a sync wrote
      again unchanged. A file no longer there is written anew. A folder's text entries that
      differ only in their line ends are the same.
    - Reading a large folder and planning its save take a while, so the texts the save replaces or
      removes are compared once more right before the first write (`a Save looks once more right
before its first write`, `packages/platform/tests/disk-changes.test.ts`).
    - The question names the file, with **Replace**, **Save As** (the primary button, so Enter
      never replaces) and **Cancel**. Save As opens the picker on that button's own click; if
      the browser no longer counts it, "ready to save" asks for another (above), and closes when
      the AI run that waits for it is stopped (`dialog-frame.test.ts`). After Replace
      the version history also keeps what was replaced (version-history.md). An agent gets the
      error `stale` with the reason instead of a question, and nothing is written.
    - A file whose drive or folder is gone (unplugged, offline, renamed) is said to be so
      (`folder-missing`, `errorFolderMissing`), never to be unreadable for its version. In the
      desktop app the native check tells it, and only of a path that was granted (`a granted file
whose folder is gone says so`, `apps/desktop/native/core/src/grants.rs`; `a Save to a drive or
folder that is gone says so`). A save to a disk without room says that the disk is
      full (`disk-full`, `errorDiskFull`), never that browser storage is, which would send the user
      to the wrong place (`a Save to a full disk says so, never that browser storage is full`).
    - A recovery copy carries the digest of the file its edits were made on (`OfficeFile.base`).
      A tab restored from it on any other file asks at its next Save. The digest is counted
      ahead, as the file opens (which a second pick needs anyway) and after each save, in a
      worker from 1 MB on, so no recovery copy waits for it; a copy written before it is
      counted goes without as the file opens, and the stored copy then counts as the file; after a save
      it says `unknown`, and its tab asks (`a crash at any moment of a save never lets older work
replace the saved file unasked`, `save-model.test.ts`).
    - What a tab opens is the file as it is on disk now, where it can be read without a
      prompt: from Recent files, and as a tab without unsaved work comes back after a restart;
      the stored copy follows it. It is tied to the file its stored handle names, never to one an
      unrecorded save of it wrote (`a file opened from Recent files is never tied to the file an
unrecorded save of it wrote`, `save-model.test.ts`). An id is the file its tab has now: until
      storage has recorded a Save As, what it holds under that id is the file before, which
      opens under an id of its own (`a file opened again from the picker before the Save As of its
tab is recorded opens in a tab of its own`, also from Recent files). Where reading it would ask, the stored copy opens and the
      check above protects the file. So it does for a file that is gone or was emptied (a save
      picker empties the file it is given): the copy may be the only one left. So it does, too, for a
      file whose length changes while it is read from Recent files, and for one whose reading fails.
      In all these cases Save asks before it replaces a file that differs from the copy. A network
      drive or a cloud folder that does not answer is given 3 s, then the stored copy opens too.
      A package folder's drive that was silent once is asked nothing more in that opening (`a folder
whose listing is asked for again opens from its copy without a second wait`).
      When the copy opens because the file could not be read (no answer, changed while it was read,
      a failed reading, a file that is gone), one notice names the file and says so, and that the
      file may be newer (`openedStoredCopy`; decision 2026-12-25): once per opening, and for the
      tabs of the last session one with all the names, in the notice about restored work if there
      is one. There is none where reading would ask for permission (every reload would say it), for
      a file that was emptied (it was read), where a tab that is already open is only shown, or
      where unsaved work comes back. It gives no time: the stored one is that of the last opening
      or save, whichever came later. A package folder whose last save was cut off gets a notice in
      the same way (`openedCutOffSave`; gladdoc.md, Opened after a cut-off save; `a folder whose last
save was cut off says so once per opening`). A file
      the person opens from Recent files is read as it comes, and the 3 s count from the last part
      that came (in the desktop app, parts of 1 MB), so a large one on a slow drive that does answer
      opens as it is on disk, however long it takes. After 1 s a notice says that it is opening, with
      Cancel; other work goes on, and whoever has gone to another tab stays there when it opens. A
      reading given up stores nothing and changes no handle, and a file whose handle was set
      meanwhile (another opening of it, a save) is read again, never opened from the older copy. A
      package folder is read the same way: each listing, size and part of a file has the 3 s, and
      work on what was read does not count. The last
      session's files have 3 s in all, as the tabs wait for them; they are
      read together, so several such files are waited for once. Only the read
      for the version Replace keeps has no limit. Opening a changed file that a tab already shows (a double
      click, a pick, Recent files) opens it again in that tab's place when the tab has no
      unsaved changes, and else keeps them and says so (`changedOnDiskOpen`). When storage refuses that
      look, the tab shows as it is (`a file opened again shows its tab when storage refuses the
look for a change`).
    - Tests: `packages/platform/tests/disk-changes.test.ts` (`a file changed on disk`, `a package
folder changed on disk`, `on a slow drive, opened from Recent files`, `a package folder on a slow
drive, opened from Recent files`, `tells a copy opened for a file that could not be read from any other`), `a slow recent file says
that it is opening, and can be given up or left to open` (`apps/web/tests/recent-open.test.ts`), `apps/web/tests/disk-changes.test.ts`, `shell: the question about a
file changed on disk answers Replace, Save As or nothing`
      (`apps/web/tests/components/dialog-frame.test.ts`), `e2e/web/disk-changes.spec.ts`.
  - A save whose destination the user picked (Save As, or a Save the picker had to place: a
    file with no handle) onto a file already known under another id (another tab shows it,
    or a recent file) makes the saving tab's id the one that writes that file: the other id
    loses its file handle, so its tab's next Save asks where instead of writing the same
    file under a second identity and version history, and opening the file again finds the
    saving tab's id. A plain Save checks that its handle is still stored for its id before
    writing, so a window whose handle another window's Save As took asks where too. The
    save's result says it picked (`SaveResult.picked`), which drops the tab's opening
    fingerprint as Save As does (2026-12-16 review). Tests:
    `Save As onto a file known under another id leaves that id no handle`,
    `a Save in another window whose file a Save As took asks where`,
    `a plain Save that picks its destination takes it over too, and says it picked`
    (`packages/platform/tests/platform.test.ts`).
  - Without it, the file is downloaded, and the shell says so.
  - A save picker that fails to open is never silent. Chrome on Linux shows its picker
    through the desktop's file-chooser portal; when the portal is broken (a missing
    backend, 2026-11-13), the picker rejects with the same `AbortError` as a closed
    dialog, within milliseconds and with no dialog shown. A picker that rejects that way
    within 500 ms of opening was not closed by the user (no one reads and closes a save
    dialog that fast): Save, Save As and every export then download the file instead,
    and the shell says that the browser's save dialog did not open, besides the usual
    "Download started". A later cancel stays a cancel. Tests:
    - `a save picker that aborts at once falls back to a download and says so`
    - `an export whose picker aborts at once is downloaded and says so`
    - `a picker closed after the dialog showed stays a cancel`
    - `Save As opens the picker before any await`
  - Renaming is not converting: a picked name must keep the file's extension, in every
    editor, before anything is written. Plain text (Code & Text: UTF-8 with no NUL byte
    anywhere, or UTF-16 with a BOM) may take any name,
    except RTF, which stays a document, and a design (`.glad`), which stays a design. Tests:
    - `rejects a workbook saved under a .csv name before opening a writer`
    - `rejects a .glad design saved under a .pdf name before opening a writer`
    - `lets plain text take another extension`

    Exports follow the same rule without the plain-text exception (below).

  - **Save state** (owner-approved design, 2026-12-07; TODO.md: Shell save state machine).
    One small model replaces the flags (`dirty`, `generation`, `saveAsFirst` read as "never had
    a file", `reopenedOnSave`, the recovery file in `tab.file`). Until every editor reports
    `onEdit` (every editor that can edit does, 2026-12-09; the hidden editors and the CLI's page
    pass no `onEdit`), a legacy `onDirty(true)` counts as one revision and a legacy capture holds the
    revision reported before it was asked; `saveAsFirst` remains for a file the tab keeps as `own` but
    must not save over unasked (a rename the file cannot follow, an import report, a newer file). The model follows, after its two exceptions to "another
    format is a copy" (kept from the earlier rules, coordinator decision 2026-12-07); a loss
    warning's choice of another format (`saveAsFormat`) is judged by the same rules once the
    capture answers:
    - **Exception: the editor's own project** (`SaveFormat.project`, Audio's project) is an own target from
      any format (Save as type, below; owner decision, 2026-12-02). Reason: the project holds the
      whole document (every track, label and setting), so it loses nothing; leaving the tab on
      the WAV it opened would make the next Save flatten the work the user just kept.
    - **Exception: a change of form only** (a package's ZIP file and its folder) is a copy in a git folder
      and otherwise an own target that editors other than Image, Audio and Music reopen on.
      Reason: both forms hold the same document in the same format, so nothing is lost and the
      tab follows the form the user chose; in a git folder the tracked form is the one versions
      are made of, so the other form is a copy that makes no version (git-folder.md, Opening).
    - **Revisions.** The editor numbers its document: `rev` starts at 0 and grows by one on every
      change the user or an agent makes, an undo and a redo included, never back
      (`documentEdits`, which counts for the AI's gate too: agent-rpc.md, Places). It reports
      `onEdit(rev)` (replacing `onDirty`; a clean report no longer exists). The tab keeps
      `editRev` (last reported), `savedRev` (what its own file holds) and `copy.rev` (what its
      recovery copy holds). **Unsaved is `editRev > savedRev`**, nothing else; an undo back to
      the saved text is still unsaved until a Save, as in Audio today. One exception: an
      editor that reopens the tab's own file and drops every edit (Sheets' Reopen as…) reports
      `onReverted()`, and a tab with its own file counts as saved at its last revision; a
      document in no file stays unsaved. Reload must also forget the discarded edits
      (`reverting to the saved file clears the discarded recovery copy`). Acceptance: `an editor's revert to the tab's file
marks the tab saved, but not a document in no file` (`apps/web/tests/save-state.test.ts`).
      A save asks what the tab knows as it starts. A rename in the middle of it can leave the tab
      a file whose next save asks where (`saveAsFirst`): if its type also loses something, the
      running save gives up its capture and starts over, so the question says so; it waits for a
      rename still being stored (`a rename while a save runs that makes it ask where still says
what an .odt loses`, `a save waits for a rename still being stored, which may make it ask where`,
      `save-model.test.ts`).
    - **Captures.** A capture answers `{ bytes, rev, captureId }`. The editor reads the
      committed document and its `rev` in one synchronous step before any await (never a live
      preview, an open dialog's or tool's state, or a mesh in edit), then encodes from that
      snapshot. An editor whose capture must first wait (a queue, a renderer, a dialog) reads
      `rev` in the step that reads the document, after those waits: Sheets just before the
      renderer reads its edit journal, PDF in the step in which PDFium writes the
      document, Docs with its save snapshot (after its operation queue and its fonts
      settle), Audio with the state its encoder mixes. Reading `rev` earlier is only ever safe
      (the tab stays unsaved for an edit the file already holds); later never is. The viewers
      cannot edit: they report no revision, and a capture of theirs is a copy. A late answer to a capture the shell stopped waiting for (timeout, closed host)
      is dropped by its `captureId`; it never replaces kept bytes or answers a later `saved`.
      Sheets starts a capture only after the renderer's run before it has ended, also one whose
      capture timed out, so that run's older workbook never answers with the newer revision (`a
save after one that timed out waits for the old run and never takes its bytes`, `a converted
workbook still losing its values after its save timed out never answers the next save`).
    - **The tab's file.** `own`: the tab's file (id, handle, name, format, form) or none. A
      recovery copy is a separate record (`copy`, with its revision) and is never assigned to
      `own`; Open with, rename, Save As and Discard read `own` only. Open with goes on with the
      tab's own record, not with storage's, which may lack its last save (`Open with after a Save
As storage did not record goes on with the saved document, and asks where`). An editor that has
      not heard of a save yet answers with the id of the file before: the shell puts the tab's own
      there (`a Save after an outside tool's save never writes the file the tab had before, whatever
its editor knows`).
    - **A tab that takes another's place** (Open with, Restore, Inspect document, Try again)
      follows from two things, read once the old tab has closed, as a Save in its question changes
      them (`goOn`). Where the document belongs goes on whole: its file and name, or its link, and
      the first version kept. The rest follows from the content it opens: Open with always
      opens what the document was last saved as, an older version (Restore) and the unsaved work
      (Inspect document, Try again) are the others. Every save records that content in the tab's
      file and `base` (`took`), a linked tab's too: `a linked picture saved before Open with goes on
as it is in the document`. What a Save asks only because of the content an editor opened
      (`saveAsFirst: 'opened'`: an import, a newer file, a recovery copy that lacks some of the
      file) goes once the file itself is opened, not when a version is: `a CSV opened with another editor after its workbook copy was
discarded saves over its file unasked`. A restored tab takes its name from
      its file unless the user renamed it, as the session may be older than the last Save As.
      Tests: `a version restored after Save in its question asks nothing about its own file`,
      `a tab closed right after a Save As comes back under the file it saves to`.
    - **What the next Save asks** (`Tab.asks`, 2026-12-24) is one value (`SaveQuestions`): where to
      save (`saveAsFirst`), whether to end a signature behind a password (`signedInside`), whether
      the version Restore opened replaces the file (`restoredFrom`). The session and the recovery
      copy keep it whole; a written file empties it. On a file
      just written where the user picked it, it is `null`: what the editor reports as it opens
      then asks nothing. A signature behind a password is known from opening the file only, so its
      question stays for as long as the file keeps the same bytes, after an outside tool's save too.
      Tests: `a signed file behind a password still asks after an outside tool's save of it
unchanged`, `a version git Restore opened still asks before it replaces the file
once inspected` (`apps/web/tests/save-model.test.ts`).
    - **Phases.** `idle` → `choosing` (type dialog, picker) → `writing` → `idle`. Before the
      editor is asked, the shell decides the target once: **own** (Save, or Save As in the same
      format), **copy** (another format while `own` exists, an export format, a viewer: a new id,
      the tab unchanged; also a linked tab's Save As, which stays linked and unsaved, unless it is the
      editor's own project: `a Save As of a linked tab leaves no edit its document lacks behind a
saved dot`), or **adopt** (another format while `own` is none: Image, Audio, Music
      and Audio's project take it in place; other editors reopen on it). Cancel, a failure or a
      timeout returns to `idle` with nothing changed. Success: `own` becomes the destination as
      written (`took`, for an outside tool's save too; the write decides it; a failed store of the
      record only warns, and if the save asked where, the tab's next Save asks again, since after a
      reload the stored record still names the file it came from; else the session keeps the digest
      of what was written, and a restored tab whose stored copy is still the older one is unsaved
      and says that its file changed on disk: `a file written though its record failed is not shown
as it was before`; one restored with later edits knows its file by the digest only, so its Save asks
      even though nothing else changed the file),
      `savedRev = max(savedRev, capture.rev)`, and the editor gets `saved({ rev, captureId })`
      to mark exactly that step of its history saved. Recovery captures wait in `choosing` and
      `writing`; a recovery copy is removed only if its revision is `<= savedRev`, by the write that
      records the saved file (`SaveOptions.obsolete`), so a crash leaves one or the other.
    - **Seeded tabs** (a template, a library piece, a duplicate, a version preview, a linked
      picture whose host closed, a derived document an editor opens, such as Docs' New Window or
      a design's generated page) have `own` none plus `seed` (the file they started from, for the
      dialog's folder and name and the Save as type preselection), so their first Save asks where
      and is an adopt; a rename never changes this. A duplicate also keeps its document's
      `saveAsFirst`: one of an .odt that lost something as it opened may be saved over that .odt by
      hand, so its first Save warns as the original's does (`a duplicate of an .odt that lost
something warns on its first Save, as the original does`), also after the document was saved under
      another name, which still lacks it (`a duplicate of an .odt that lost something warns after
its Save As under another name too`; until the app is reloaded). An import report and a newer file keep their
      file as `own` with `saveAsFirst` instead (the session keeps it across a reload), because features that act on the document's file
      (Inspect document, versions and Restore, Remove from list) must work for these tabs.
    - **Linked tabs**: a host that closes during `writing` fails the save (`idle`, `savedRev`
      unchanged); the editor's Save stays enabled while the tab is unsaved. A linked save
      reports itself, never the name of a copy an earlier Save As wrote.
      An adopt that reopens a host whose linked tabs have unsaved changes asks the host's close
      question once the file is written; Cancel keeps the tab on what it had (no file of its
      own, unsaved, its next Save asking where), and the written file is a copy (owner
      decision, 2026-12-08).
    - **Restore.** A restored tab starts at `editRev = 0` with `savedRev = 0`, or `-1` when it
      holds unsaved work (the session says so, or its recovery copy differs from its file), and,
      when it shows its recovery copy, `copy.rev = editRev`, so the copy is taken again only
      after an edit. The session is stored with each recovery copy and each save, not a moment later:
      after a crash right after a Save As an older one would ask where to save again (`a crash right
after a Save As leaves no question where to save`, `save-model.test.ts`), and a
      never-saved tab has no file to compare its copy with, and the page may be going (`a linked
tab typed in as the page goes comes back unsaved, so closing it asks`,
      `save-model.test.ts`). It also says which tabs had edits (`edited`): one of them that comes
      back without a recovery copy shows its file as it was before them, so the notice names it as
      opened without its latest changes, never as restored, at each start until it is saved (`a
tab whose recovery copy is gone is said to be without its changes, also after the next start`,
      `disk-changes.test.ts`). A version opened from the history and a tab tried again count too.
      A document in no file yet that nobody edited is its stored file and
      counts as restored. A recovery copy may be in another format than the tab's own file (an
      `.xls` file's `.xlsx`): the editor opened
      that format, so a plain Save of such a tab names the own file's format to the editor,
      marked `ownFormat`, as nobody chose it (so does a Save of a tab that was not restored, once
      it has such a copy, but not for a copy marked `asNew`, which is no version of the file: `a copy
that is a document of its own never chooses the format of a plain Save`; `a restored tab whose recovery copy is in another format saves in its own file's
format`), and the tab keeps its file's name when that editor reports the copy's. In the
      browser: `a FLAC tab restored after a reload saves over the file with its cover and
comments`, `a mono 22.05 kHz MP3 saves over its file as one, unasked, after a reload` and `… once it
has a recovery copy` (`e2e/web/save-over-original.spec.ts`). A copy marked `asNew` holds what
      the file's own format cannot (a .md's .docx): a restore makes it the copy of a new,
      unsaved document, stored under an id of its own before the old one goes (with no room for it
      the old one stays, and is offered again). The document opens in the editor of the copy's
      format, named as the tab was with the copy's extension, and has nothing in common with the
      file from then on: opening the file opens the file, and a Save leaves it in Recent files. The
      mark alone decides this, never the tab's name, a rename or the editor the file opens in
      (`apps/web/tests/workspace-recovery.test.ts`: `a copy in another format is restored as a new
document of that format, whatever its tab is named`, `a crash while a copy becomes a document of its
own leaves one`, `a file opened again beside the document restored from its copy leaves that one
alone`). A copy that lacks what the file holds makes that first Save a Save As
      (`saveAsFirst`): a sound's WAV copy without the tags of its MP3, FLAC or Opus (audio.md,
      Recovery; `a restored sound saves over its file only when its copy kept the tags`), or
      the workbook of a JSON, CSV or TSV file (conversions.md, 6; spreadsheet.md, CSV and TSV
      Save; `a text file restored from a workbook copy is never saved over unasked`), or an image
      or 3D copy without a `base`, which 1.0.0-alpha.0.dev.4 and older wrote: it does not say
      whether its file held parts a save leaves out (`a picture or 3D model restored from an older
copy without its base asks where to save`). The session keeps the tab's own file's id beside the recovery copy's when an
      editor gave the document a new id (an import: `Song.mid` as `Song.gladmusic`), so the
      restored tab keeps its source. Removing a recovery copy compares it with the one this tab
      wrote or opened (`autosave.remove(id, own)`), so another window's newer copy under the same
      id stays. Try again after an editor failed to load reopens the tab on the same file and
      recovery copy and asks nothing: its editor never showed anything that could be lost.
      A restored tab that was never saved has no start point left (its seed is its recovery
      copy), so Open with asks only Save or Cancel, never Discard: a Discard would reopen the
      very text it claims to drop (owner decision, 2026-12-08).
    - **Captures kept by the host.** A copy's capture is dropped from the editor's host once
      the copy is written (`capture-dropped`), since no `saved` names it; a recovery capture that
      answers with the very bytes of a capture the shell still holds never takes over that
      capture's id.

    It closes TODO "Shell save state machine" (all its sub-items: recovery vs own file, seeded vs
    never-saved, the reopen cases now only for adopt, decided-before-capture, storage failure,
    the capture keeper, and the editor items through the revision rule: 3D's saved step, undo
    during a write, a capture read before its await, previews kept out of captures, Code & Text's
    encoding choice as a change) and TODO "SVG save during a slow save". Acceptance (shell,
    `apps/web/tests/save-state.test.ts`): `unsaved is only an edit revision past the saved one`,
    `an edit made while a save writes keeps the tab unsaved`, `an undo back to the saved state
while a save writes keeps the tab unsaved`, `a save marks saved only the revision its capture
holds`, `a late answer to a capture the shell gave up on is dropped`, `the target own, copy or
adopt is decided before the editor is asked`, `a recovery copy never becomes the file a Save
As or Open with reads`, `a seeded tab's first Save asks where and adopts the file`,
    `Inspect document › Remove on an imported PowerPoint removes the notes`, `the first save of an
imported file keeps the version it overwrites`, `Remove from list keeps an open deck's versions`, `a rename
the file cannot follow never makes a media Save As adopt a flattened copy`, `a linked tab whose
host closes while it encodes neither waits forever nor clears its own dirty flag`, `the capture
keeper names only a capture its host still keeps`, `a recovery copy does not stop a new picture
adopting its first file in another format`, `a linked save never reports an older copy's name`,
    `a cross-format Save As cancelled at a linked host's question keeps the tab on its own file`,
    `a copy's capture is let go once the copy is written`, `a background capture never takes over
an agent capture's id`, `a derived document has no file of its own, so its first Save As adopts
the file`; in `apps/web/tests/workspace-recovery.test.ts`: `Try again after an editor failed to
load keeps a restored tab's recovery copy`, `Open with on a restored never-saved tab offers no
Discard`, `a restored import keeps the file it was imported
from`; across a reload (same file): `a newer file's tab still asks where after a reload`, `a
failed Save As record never lets Save write the source`; in
    `apps/web/tests/workspace-git-folder.test.ts`: `a conversion that ends as a copy keeps
the source tab's pending git edits`; per editor (Docs, Design, Image, Audio,
    Music, Code & Text, SVG Vector, 3D): `an edit made while a save writes is in the next save,
after that save completes`, `a capture reads the committed document before it awaits`, and the
    editor tests listed under the TODO line keep their names. One shared test runs the rule
    against an editor (`tools/testing/edit-during-save.mjs`: an edit while the capture is
    pending and one while the shell writes keep the tab unsaved, and the next capture holds
    the newest revision), in Sheets (a workbook and a CSV), Slides, PDF, Docs (Word and
    Markdown) and Audio: `an edit made while a save writes keeps the tab unsaved`; in Image:
    `a capture reads the committed document before it awaits: an edit while it encodes keeps
the tab unsaved` (its queue turn holds the picture); Docs' unchanged file: `a save of the
unchanged file answers its own bytes with the revision read with them`; Docs' Save As in another
    format reads it where its encoder reads the document: `a Save As in another format answers the
revision read with the document`.
    - **The model test** (2026-12-24, `apps/web/tests/save-model.test.ts`). Random sequences of
      edits, saves, Save As, a text file whose copy is a Word document, closes answered with Save, Discard or Cancel, linked tabs, failures,
      other programs' writes, crashes at any await and restarts run against the workspace code and
      the platform; the browser's storage may be full, and another window (played, with the same
      Web Locks and storage) may edit, save and close a file this one shows. After every step: no edit is lost; nothing is
      overwritten unasked; what the dot shows is true; a failed or cancelled save changes nothing;
      Replace keeps a version of what it replaced. `SAVE_MODEL_RUNS` and `SAVE_MODEL_SEED` run
      more, or one sequence again. A fault it finds gets a test of its own there.
- **Version history.** Every save of a tab's own file keeps a local version of it, and
  File › Version history… lists, previews, restores and, in Docs and PDF, compares them
  ([version-history.md](version-history.md)).
- **Printing.** Ctrl/⌘P asks the active editor to print (`{ type: 'print' }`); the
  editor prints with its own dialog or page, never the shell page. An editor mounted
  in the shell page gets it as an `gladoffice-print-request` event on its own container.
  Hidden editors do not receive another tab's print command. Acceptance:
  `a print request targets only its Code editor and excludes hidden document content`. A key the editor
  already handled (Code's own Ctrl/⌘P in its text) is not sent again. Test:
  `Ctrl+P from the shell reaches an in-page editor as one print request`.
- **Save as type.** An editor that writes more than one format lists them
  (`EditorHandle.saveFormats`, sent to the shell as `save-formats` after mounting).
  An editor may also select another advertised format in its loss warning
  (`EditorCapture.saveAsFormat`); the shell then uses Save As, as for an explicit type choice.
  A Save As in another format never reopens the tab (owner decision, 2026-12-05): it always
  writes a copy, under its own new id, and the tab keeps its own file, name, format, unsaved
  state and undo history, unless the tab has no file of its own yet (never saved, seeded
  with a file it never saved, or opened by an editor as a new copy in another format, such as
  Sheets' `.xlsx` of an `.xlsb`, which says so with `EditorContext.onOpenedAsCopy` and leaves
  the opened file the tab's seed; Saving › Save state: copy or adopt). Such a tab takes the written file as its own:
  Image, Audio and Music without reopening, every other editor (which writes one format per
  document) reopened on it in the same place. A package's other form (its ZIP file or its
  folder, gladdoc.md › Folder form) is not another format: outside a git folder it still
  reopens the tab on the written form. An AI's Save As that writes a copy answers with the
  copy's name and method, not the tab's (`the shell control saves in the chosen format without
the type dialog`, `apps/web/tests/control-host.test.ts`). Acceptance: `a cross-format Save As writes a
copy and the tab stays on its own file`, `a never-saved document's cross-format Save As reopens
the tab on the saved file`, `a file opened as a new copy in another format is not the tab's own:
its cross-format Save As reopens the tab` (`apps/web/tests/workspace-save-as.test.ts`).
  Save As then first shows a dialog with a "Save as type" list, preselected on the
  current format: the format the open file's bytes are (a GladOffice package's stored
  `mimetype`, with its folder form: an Audio project named `Interview.wav` or a folder named
  `Interview` is the project, not a WAV), else the one the editor's title names, else the tab's
  file name's (an editor that opened a file as a new copy in another format, such as Sheets'
  `.xlsx` copy of an `.xlsb`, edits that copy); "the same format" of a Save As is judged the
  same way. Acceptance: `Save As judges the format by the document's bytes, not its name`
  (`apps/web/tests/workspace-save-as.test.ts`). The dialog also shows the selected type's caution (macros removed, formatting lost,
  converted). A command search entry "Save as <type>" (command-search.md › Save as and export
  types) starts the same dialog on its type instead: `saveTab(tab, true, { preselect: id })`,
  fed by the `gladoffice-save-as-request` event (`detail: { format }`) that an editor in this
  page sends to the shell and an editor frame passes on as the `save-as` command with `format`;
  the type is only the dialog's first choice (the person can change it, and an id the tab does
  not offer is ignored), so everything below is unchanged. The shell offers each File menu the
  tab's types for those entries (`file-menu` offer, `saveTypes`: id and the name the dialog
  shows, in the interface language and in English), only where the dialog is asked (more than
  one type). Acceptance: `the shell offers the Save As types of an editor that writes more
than one` (`apps/web/tests/workspace-file-menu.test.ts`), `Save As starts its type list on
the type a search entry asked for` and `an in-page editor's Save as type request opens Save
As on that type` (`apps/web/tests/workspace-save-as.test.ts`), `New, New from template and
Open with reach the shell from an editor frame` (`apps/web/tests/editor-runtime-file-menu.test.ts`,
  which also sends the `save-as` command with `format`). A lossy type's caution names what it loses by the type's MIME family: a
  picture's quality (`image/*`), a sound's (`audio/*`), a video's picture and sound
  (`video/*`), a 3D scene's materials, lights, cameras, sliders and animation (`model/*`:
  OBJ and STL from the 3D editor), else a document's formatting. Acceptance: `a lossy
type's notice names what it loses: text, picture, sound, video or 3D scene`. A type that
  also drops the document's macros (`SaveFormat.macros`: a `.docm` as `.odt` or `.md`, an
  `.xlsm` as `.csv`, a `.pptm` as `.ppt`) shows the macros caution after its own
  ([conversions.md](conversions.md), 11); the shell keeps the flag when it checks an
  editor's list (`a format list keeps the macros caution`, `a type that also drops the macros
shows the macros caution after its own`). The chosen format travels in the capture
  request (`serialize.format`, `EditorSaveOptions.format`) so the editor encodes in it; the save picker offers only
  that format's extensions, and a picked name with another extension is rejected
  before anything is written (`SaveOptions.extensions`). **Media keep their document**
  (owner decision, 2026-11-13, option A): in the Image, Audio and Music editors
  (`image`, `audio`, `music`) a save in another format than the tab's writes the file as
  a copy, as an export format does (`SaveFormat.export`): the tab is not reopened and keeps
  its layers, its lossless sound, its undo history, its file, name, format and saved
  state, and the editor keeps its own name and format for the next Save (it takes a new
  name only in `saved`, which a copy never calls). A copy (this one, an export format's,
  a viewer's converted file) is stored under its own new id, never under the tab's file,
  so recent files keep both and the tab's next Save still writes its own file. A tab with
  no file yet (never saved) has nothing to keep: it takes the written file as its own,
  still without reopening; so does a tab seeded with a file it never saved (a music-library
  piece, a template, a `/new/` link, a Duplicate: `saveAsFirst`). **The editor's own project
  is the exception** (owner decision, 2026-12-02): a format marked `SaveFormat.project` (Audio's
  `.gladaudio`, file or folder) holds the whole document, so a Save As in it makes the written
  file the tab's own, without reopening, even from an opened file (audio.md, Project file);
  every flat or lossy format (WAV, FLAC, MP3, M4A, Ogg) still writes a copy. Acceptance:
  `an Audio Save As in its own project format takes the written project as the tab’s own
without reopening`. **A document its own format no longer holds** (2026-12-24): once more than
  one track of an Audio tab holds sound, every sound file is only their mix, so the editor marks
  the sound formats `export` (`EditorContext.onSaveFormats` tells the shell). `tab-format.ts`
  then answers the project for Save, Save As, Duplicate and an outside tool alike: Save asks
  where, on the project first; a sound file is a copy, the tab stays unsaved and closing asks.
  Acceptance: `Save of a sound with more than one track asks for the project first, and a sound
file leaves the tab unsaved`, `Duplicate and an outside tool take a sound with more than one
track as its project`.
  Acceptance: `an Image, Audio or Music Save As in another format writes a copy and the
tab keeps its document`, `an Image, Audio or Music Save As in another format writes its
copy under a new id, so the tab's next Save writes its own file`, `a never-saved picture's
Save As in another format names the tab without reopening it`, `a music-library piece's
first Save As in another format takes the written file as the tab's own`, `a duplicated
picture's first Save As in another format takes the written file as the tab's own`. **A workbook keeps its sheets** (owner decision, 2026-11-13): in
  Sheets the text types CSV, TSV and JSON, which hold neither several sheets nor formatting
  nor formulas, are export formats (`SaveFormat.export`) unless they are the tab's own
  format: Save As in one writes the copy, and the tab stays on its workbook (its file,
  name, format, unsaved state and undo history), a never-saved workbook included, which
  stays unsaved and untitled rather than taking the copy's name. The full-fidelity types
  (xlsx, xlsm, xls, ods) and the loss warning's **Save as .xlsx** follow the rule above: a
  copy, unless the workbook has no file of its own yet. Acceptance: `a Sheets Save As in a text type writes a copy
and the tab keeps its workbook`, `a never-saved workbook saved as CSV stays an unsaved
workbook`. **A lossy Save As writes a copy** (owner decision, 2026-11-13): one rule now
  holds for every editor: a Save As to a format that cannot hold the whole document writes
  a copy and never replaces the tab. In Docs the text types txt, md and html are export
  formats unless they are the tab's own format (a file opened as Markdown, text or HTML
  still saves in place); docx, docm, dotx, dotm, doc, odt and rtf follow the rule above
  ([docs-format-entry.md](docs-format-entry.md)). In Code & Text every conversion is an
  export format except JSON to YAML, which holds every JSON value
  ([conversions.md](conversions.md), 5). The tab keeps its file, name, format, unsaved
  state and undo history, a never-saved tab included, which stays unsaved. Acceptance:
  `a Docs Save As in a text type writes a copy and the tab keeps its document`,
  `a Code & Text lossy conversion writes a copy and the tab keeps its file`
  (`apps/web/tests/workspace-save-as.test.ts`). In the other editors a tab with no file of its
  own yet is reopened on the file a save in another format wrote, in the same place
  (docs/spec/docs-format-entry.md); an edit made while it was written keeps the tab as it was,
  unsaved, instead. The file a tab reopens on (another format, or a package's other form) is
  written under its own new id, as a copy is: the source keeps its Recent entry and the
  written file gets its own; when the tab reopens on it, the source's versions move to it, so
  the history follows the document (`a file the tab reopens on under a new id takes over its
source’s versions`, `apps/web/tests/version-store.test.ts`), and a tab left on its
  source by such an edit saves the source in place (`an adopt left for an edit made while it
was written: the written form has its own id, and the next Save writes the source in
place`, `apps/web/tests/save-state.test.ts`). The reopened tab edits the file its editor just
  wrote, where the user picked it: its next Save writes there without asking, also in
  Slides, whose import report otherwise makes an opened file's first save ask where
  (PowerPoint files, below). Acceptance: `a tab reopened after a cross-format Save As
saves in place`. What that format changed (`EditorCapture.notices`,
  already translated) is shown as shell notices once the file is written, since the
  editor's own status bar closes with the reopened tab; the notes are never written into
  the file. Acceptance: `the notes a cross-format capture carries are shown once the
file is written`, `Save As preselects the format the editor's title names`. Save,
  background recovery and editors without a format list are unchanged. Docs and Sheets
  have a list today.
- **Exports.** Every editor export (PDF, images, HTML, CSV, Word, PowerPoint, zips…)
  goes through the shell: the editor calls `EditorContext.exportFile(file)`, which posts
  `{ type: 'export' }` to the shell, and the shell writes it with
  `platform.files.export` from its own page. No editor downloads, opens a save picker
  of its own or calls `platform.files.save` for an export.
  - The shell owns the destination: the File System Access picker, a download (the
    shell says "Download started"), or the native save dialog on the desktop. When the
    editor's work outlasted the click, the shell first asks for a fresh one.
  - `exportFile` resolves `true` when the file was written and `false` when the user
    closed the dialog. A cancel is not an error: the editor shows no failure, nothing is
    written and the tab stays clean. A real failure rejects with the reason, in the UI
    language for an editor in the shell page as for an island. Test:
    `a page editor export under a wrong extension rejects with the shell’s text`. The
    editor or viewer that asked always shows that reason, never drops it.
  - Renaming is not converting, as for a save: the picker offers only the export's
    format, and a picked name must end in the export's own extension (any case; `.jpg`
    and `.jpeg`, `.html` and `.htm`, `.md` and `.markdown` are one format each), or the
    export fails with the save's `wrong-extension` error before anything is written.
    Chromium's save picker has by then made the file, or emptied the one that had the name
    (after its own question): the empty file is removed, for a save and an export alike. The
    page cannot tell the two apart, so the message speaks of the name only. Test: `a name
refused for its extension leaves no empty file behind`.
    An export is a format the user chose, so this holds for plain text too (CSV, HTML,
    Markdown, SVG…): only Save lets plain text take any name. A download keeps the
    export's own name. Tests:
    - `rejects a PDF exported under another extension before opening a writer`
    - `rejects a design exported under another extension before opening a writer`
    - `rejects a CSV exported under another extension, though it is plain text`
    - `rejects an HTML page exported under another extension, though it is plain text`
    - `exports under the format’s own extension in any case, and either spelling of JPEG`
    - `exports plain text under either spelling of its extension`
  - A name whose last part is no extension a picker takes (an attachment named `Contract
v2.1 signed`, `x.code-workspace`, `.clang-format`) is offered with no type filter and saved
    under any name (`a file whose last part is no extension exports with no type filter,
under any name`).
  - An export never becomes a recent file, never changes the tab's file or name and
    never clears its unsaved state.
  - Exceptions, which are not exports: PDF's "edit image in another app" keeps a live
    file handle to watch the user's edits (Chromium only).
- **Office files to PDF** (`EditorContext.convertToPdf`; editors/pdf.md, PDF ribbon and
  adding pages). An island editor asks for a Word, Excel or PowerPoint file (any format
  Docs, Sheets or Slides opens) as a PDF. The island runtime loads `office-pdf.ts` on
  first use; it adds an `editor.html` frame inside the asking frame, laid out at a real
  size but transparent, inert and behind the editor, initializes it like a tab (the
  file's editor kind, the light theme so the export never depends on the theme, the
  current language, a new agent session id, no AI) and, once it has mounted, asks for
  the agent RPC export `exportAs({ format: 'pdf' })` (the same export as File › Export
  PDF; of a workbook, every visible sheet: conversions.md, Which sheets), asking again while
  the editor answers that it is not ready or busy. Export
  progress reaches `onProgress(done, total)`. The frame is disposed and removed when the
  export arrives, fails, times out or the signal aborts. That editor talks only to the
  asking frame, never to the shell: it opens no tab and leaves no recent file or
  recovery copy. Failures reject with an `Error` already in the user's language; an
  abort rejects with an `AbortError`. The hidden frame is `apps/web/src/hidden-editor.ts`
  (`openHidden`), shared with Batch convert (conversions.md 10.3), which also mounts page
  kinds in a hidden container of the shell page. Acceptance: `shell converts an Office file to PDF
in a hidden editor` (`apps/web/tests/components/office-pdf.test.ts`), `a Word document becomes a
PDF through the PDF editor's platform` (`e2e/web/pdf-office-convert.spec.ts`).
- **Capture timeout.** A capture fails after 120 s without an answer. An editor whose
  save step is slow but moving (a format conversion downloading, starting or running)
  reports `capture-progress` (`EditorSaveOptions.onProgress`), and each report restarts
  the 120 s. Tests: `a slow save that keeps reporting progress outlives the capture
timeout`, `a save that stops reporting progress still times out`.
- **Recovery.**
  - A recovery copy is written within seconds of each edit. A document that exists
    nowhere else (a new document, one made from a template) also gets one shortly
    after it opens. An opened or saved file the user has not edited gets none:
    editors re-zip or stamp an untouched document, so its copy would come back as
    unsaved work. Test: `an opened file viewed without edits gets no recovery copy
and comes back clean`.
  - Only a successful save clears a tab's unsaved state. An editor reporting a clean
    state (after an undo, or while serializing) does not.
  - Open tabs come back after a reload. A tab comes back unsaved only if it was
    unsaved, or its recovery copy differs from its saved file.
  - Navigating while the session is restoring takes precedence over its saved active
    tab and startup route. This includes an address-bar hash change, Back or Forward,
    and a Home button press, even while Home is already visible before the tabs return.
    Recovery still brings the tabs and their contents back in the background and keeps
    the navigation's address and history entry. With no intervening navigation, the
    startup Home or restored-tab route wins; an unknown startup route uses the saved
    active tab. Tests: `a Home hash navigation during session recovery stays on Home`
    (`apps/web/tests/workspace-recovery.test.ts`, `e2e/web/session-recovery.spec.ts`),
    `a Home button navigation during session recovery stays on Home`,
    `session recovery follows the startup route or saved active tab without navigation`
    (`apps/web/tests/workspace-recovery.test.ts`).
  - The startup route is the address as the shell mounts, read in the same task, not as the
    page's script starts: an address changed while the interface strings load (a link
    followed, `#/templates` typed) is the one that opens, never lost before the shell listens
    for hash changes (`the style card chooses from the keyboard`,
    `e2e/web/style-picker.spec.ts`, which goes to `/#/templates` right after `/`).
  - A background capture the editor declines or cancels (it is busy, or edits keep
    landing) is retried later and never shown as an error. Test: `a background
capture the editor cancels is not reported as a recovery failure`.
  - Closing a tab with unsaved changes asks Save, Discard or Cancel.
  - A successful save removes the tab's recovery copy, unless the user edited during
    the save (the next recovery copy then follows). A recovery copy written before the
    save is older than the saved file and is never restored over it. Test:
    `a successful save removes an older recovery copy so a reload opens the saved file`.
  - Saving, and discarding at close, remove only the recovery copy that tab wrote or
    opened from, atomically checking its contents; a copy another window wrote since is
    newer work and stays. Tests: `saving keeps a newer recovery written by another
window`, `discarding keeps a newer recovery written by another window`, `discarding
removes the recovery copy this tab wrote`, `saving a tab restored from a recovery copy
removes that copy`.
  - Recovery copies no restored tab claims (another window's session, an interrupted
    close) are offered once, in one notice for all of them, as Word's Document
    Recovery and Chrome's Restore pages do: with one copy it names the file, with more
    it counts them. **Restore** opens them all as unsaved tabs; **Discard** removes
    them (each only if no window rewrote it since, and none that another window edits). Dismissing the notice keeps them for
    the next start. Test: `recovery copies no tab claims are offered in one notice,
to restore or discard`.
  - A stored record the browser cannot read hides no other. At the start such a recovery copy is
    left out of that notice, stays in storage and is named in the console; a tab with an
    unreadable copy or file is named as not reopened, and the tabs after it come back; a copy whose
    file cannot be read is offered as a document without one. Clear all data and a backup, which
    must know every copy, still fail (`autosave.list()` without a callback). Tests: `a stored
record the browser cannot read hides no other recovery copy and stays in storage`, `the list of
recovery copies passes over the ones it cannot read only for who asks`
    (`packages/platform/tests/storage.test.ts`).
  - Opening a file that has a recovery copy asks, with Restore, Discard and Cancel. Only
    **Discard** removes the copy (unless another window replaced it meanwhile, or edits the
    file: the copy is then that window's) and opens the saved file, also after a reload. Cancel, × and Escape open nothing, as edits made in the
    file would replace the copy, and keep it: opening the file asks again, and the next start
    offers it in the notice above. Tests: `a discarded recovery copy is not restored after a
reload`, `a recovery question closed by Cancel, × or Escape keeps the copy and asks again`.
  - Opening a file that a tab already shows switches to that tab (one changed on disk since:
    Saving, A file changed on disk), also when another kind of editor is asked for, and asks
    nothing about its recovery copy, which is that tab's (`a file with unsaved work, opened in
another kind of editor, shows its tab and asks nothing`, `save-model.test.ts`): the same platform
    file, or, when the browser gives no file handle, the same name, time, size and
    content. Name, time and size alone never make two files one. A save that asked where
    (Save As, or a Save the picker placed) and an outside tool's save drop that
    fingerprint: the tab no longer shows the
    file it was opened from, so picking that file again opens it in its own tab, never in
    the Save As tab, whose saves would go to the other file (2026-12-16 review). Tests: `two different
files with the same name, time and size open in two tabs`, `an identical copy in another
folder, opened through its own file handle, opens in a tab of its own`, `after Save As, reopening the
original opens it in a tab of its own` (also after a Save that asks where).
  - Closing a clean tab removes only the last recovery copy written by that tab,
    atomically checking its contents before removal. A copy written by another window
    survives. Acceptance: `closing a clean window preserves another window recovery`
    and `closing a clean tab preserves a newer recovery written by another window`. This includes a tab with no
    saved file (a new document, or a converted copy of an opened CSV or XLSB file, or
    of an XLS or ODS where the office converter cannot write it back). Tests: `closing an untouched new document leaves no recovery copy`,
    `closing a clean tab removes its recovery copy, so an older copy is never offered
as newer`. A first copy still being written is removed once it is, and the tab closes at once: `closing an untouched new
document while its first recovery copy is written leaves none`
    (`apps/web/tests/workspace-recovery.test.ts`).
  - Unsaved work is in a recovery copy until another holds it (2026-12-24). A tab that stays open
    after its copy was removed (a Restore given up, an edit made meanwhile) takes one again at once.
    A tab that reopens with its unsaved work (Inspect document › Remove) puts that work in the
    place of its copy in one write, before the old tab goes; given up, a tab without unsaved work
    keeps no copy, and a read-only window writes none. A linked tab's Save hands its copy to
    its document, which removes it once its own copy or file holds the edit, the linked tab
    closed or not. Tests: `a tab that stays open once its
recovery copy was removed gets one again`, `a Remove given up on a document without unsaved work
leaves no recovery copy`, `a read-only window's Remove leaves the editing window's recovery copy`,
    `Discard in a read-only window leaves the editing window's recovery copy`, `Discard of an offered
recovery copy leaves another window's`, `unsaved work that goes on in a reopened tab is in a
recovery copy at every moment`, `a linked tab's recovery copy goes only once its document has one
with the edit` (`apps/web/tests/save-state.test.ts`), `a linked tab closed right after its Save
leaves its work in a copy until its document has one`, `a linked tab's copy does not outlive its
document's Save` (`apps/web/tests/save-model.test.ts`).
  - Discarding changes and reopening the file in its other editor (Markdown in Docs,
    CSV as text) opens the saved file, not the discarded edit. Test: `reopening in
the other editor after Discard opens the saved file, not the discarded edit`.
- Every editor shows the same **File** menu: Open, Save, Save As, then that editor's
  export items.
- **PowerPoint files** open in a Slides tab, with a strip above the editor when the
  import changed how something looks (docs/spec/editors.md, Opening PowerPoint files).
  A PowerPoint file Slides rebuilds (`.pptx`, and a `.ppt` or `.odp` it keeps as
  itself) asks where on its first save, suggesting its own name, unless the tab was
  just reopened on it after a cross-format Save As (Save as type).
- **A file that must not be saved over** (a `.gladdoc`, `.gladsheet` or `.gladmusic` made by
  a newer GladOffice: same `schema`, higher `minor`; docs/format; a 3D model with parts a save
  leaves out, which stays editable: scene3d.md, Saving and opening) opens read-only until Save As:
  the editor shows its own notice and calls `EditorContext.onSaveAsFirst()` once as it
  opens; a frame sends `{ type: 'save-as-first' }`. The shell then makes the tab's first
  Save a Save As (`saveAsFirst`), under the same condition as a PowerPoint import report:
  not in a tab just reopened on the file the user picked after a cross-format Save As.
  Acceptance: `an editor that reports save-as-first makes the first Save a Save As`,
  `a tab reopened after a cross-format Save As ignores save-as-first`
  (`apps/web/tests/workspace-save-as.test.ts`), `an editor frame sends save-as-first to
the shell` (`apps/web/tests/editor-runtime-save-as-first.test.ts`).
- **A file of a newer version** (owner decision, 2026-11-30): a file of a higher major
  version than this GladOffice reads (docs/format/README.md, Versions and extensions). Every
  reader throws one error for it, `NewerFormatError` (`code: 'newer_format'`, `format`,
  `fileSchema`, `appSchema`; `@gladoffice/platform/newer-format`), and the shell words it
  once, whatever the format and whichever editor read it. What an old version says to a file
  from a newer one cannot be changed after it ships, so the words are the shell's own, in the
  user's language, never an engine's English message.
  - **Refused** (`.glad`, `.gladdoc`, `.gladsheet`, `.gladmusic`): the editor's mount
    rejects with the error, or an error whose `cause` is it, and the shell finds it there
    (`newerFormatOf`, `newerField`; its code and the panel's load only with such a failure,
    in no first open); a frame sends it as `newer` on its `failed` message. The tab shows the
    newer-file panel in place of Could not open: "{name} needs a newer GladOffice" and "This
    file was made with a newer version of GladOffice. Update GladOffice to open it."
    (`newerFileTitle`, `newerFile`), with no Try again and no bug report. Every reader runs in
    the editor, so this panel is the one place the shell says it.
  - **Opened read-only** (the SVG editor's drawing and the 3D scene, which open what they
    read of it: the markup, the plain geometry): the editor calls
    `EditorContext.onNewerFormat(newer)` (a frame sends `{ type: 'newer-format', newer }`);
    the shell makes the first Save a Save As, as for save-as-first, and shows a strip above
    the editor with the newer-minor sentence (`importNewer`, `importNewerLabel`). The same
    strip shows for a newer minor that an editor reports through `onImportReport` without a
    strip of its own (the SVG editor, 3D; Slides and Design say it in their import strip).
    A linked tab (shell.md, Linked tabs) that opens such a file, or any file it must not save
    over, drops its link: its Save never writes what this version read back into the host.
    The command line refuses to write a drawing of a newer minor over itself (`svg apply`
    without `--out`, `unsupported`), and a batch convert skips a newer file with
    `newer_format`.
  - Both have **Get the latest GladOffice** (`newerFileGet`): an `<a href="#/install">` that
    opens the Download & storage dialog (the desktop app's Updates & storage, whose Check for
    updates runs its updater; desktop.md, Updates). A host with neither dialog shows no link.
  - Acceptance: `a newer file's failure shows the translated newer-file panel with a link to
get the latest version`, `a newer file opened read-only shows the strip and its first save
asks where`, `a failure the editor wrapped is still a newer file`
    (`apps/web/tests/newer-format.test.ts`), `a newer file's panel says so in the user's
language and links to get the latest version`, `a newer file opened read-only shows the strip
with the same link` (`apps/web/tests/components/newer-file-notice.test.ts`), `an SVG or 3D file
of a newer minor shows the newer-file strip` (`apps/web/tests/components/editor-panel-newer.test.ts`),
    `a linked newer GladOffice file is never saved back into its host: Save asks where`
    (`apps/web/tests/linked-tabs.test.ts`), `an editor frame
sends save-as-first to the shell` (with the newer file as data;
    `apps/web/tests/editor-runtime-save-as-first.test.ts`); each reader's own test that a
    higher major is the `newer_format` error.

## Same file in several windows (owner decision, 2026-11-30, Alpha)

One file is edited in one window at a time. When a tab shows a file that another browser tab
or window of the app already has open, this tab is read-only and says so; **Edit here** moves
editing to it, and the other window becomes read-only with the same notice. Nothing else
passes between the windows: no live sync of content, and each window keeps its own unsaved
state (Recovery, above).

- **The lock.** Each tab that shows a file holds a Web Lock (`navigator.locks`) named
  `gladoffice-file:<id>`, where `<id>` is the file's browser-local id: the one the session
  (`shell.session`, `fileId`) and its recovery copy are kept under. A file picked again from
  disk keeps that id (`isSameEntry` against the stored handles), so two windows that open the
  same file, or restore the same session, ask for the same lock. A new document holds one too
  once its first recovery copy gives it an id. Viewers take none: they never write their file
  (the shared `gladoffice-open:<id>` lock they do take keeps their stored copy; Recent files, A
  limit on the kept copies).
  The lock goes with the tab (closed, reopened elsewhere or the page unloaded), and follows the
  tab's file when a save gives it another id. A tab reopened in its own place (another editor,
  a cross-format Save As) keeps the lock its window already holds. Within one window a file is
  only ever in one tab (Recovery, Opening a file that a tab already shows).
- **Read-only.** A tab whose lock request is refused (`ifAvailable`) is read-only: a strip
  above the editor says "This file is open in another window. It is read-only here." with
  **Edit here**. The tab can still be viewed, scrolled, searched, copied from, printed and
  exported. Its Save and Save As are refused with a notice that names the file and says to
  choose Edit here first (`openElsewhereSaveBlocked`, without Report on GitHub), the AI's and an outside tool's saves
  included, and so are Restore, Inspect document's Remove and the Save of a tab linked to it:
  their unsaved result would take the place of the editing window's recovery copy (`a read-only
window's Remove leaves the editing window's recovery copy`,
  `apps/web/tests/save-state.test.ts`; `Save in a linked tab whose document is open in another
window is refused and names it`, `apps/web/tests/linked-tabs.test.ts`). The editor is told through `EditorHandle.setReadOnly(true)` (`{ type: 'read-only' }`
  to a frame, sent again when the editor mounts) and blocks edits with the read-only mode it
  already has:
  - **Docs** opens its Read mode (the reading view, in which the document is not editable), and
    neither loading a document nor Escape leaves it; its Exit button is not shown. Edit here leaves
    it again, unless the user had chosen Read mode themselves. What is still being typed in a
    header, text box, cell or equation is committed first and its editing ends (`drafts are committed
before the right to edit goes, and nothing edits the document after`,
    `apps/docs/tests/read-only-elsewhere.test.ts`; `a text box being typed in ends its editing, with
its text, as another window edits the file`, `apps/docs/tests/move-mode.test.ts`). From then on the
    editor refuses every change of the document but loading and layout, whoever asks: Undo by an
    assistant in another tab, a picture dragged, a field updated in Page Preview. Read mode hides
    the Find panel, so Ctrl+F there is the browser's own search (`Ctrl+F in Read mode is the
browser's own search, as the panel is not shown`).
  - **Music** refuses every edit, Undo and Redo and the AI's ops included, as for a file of a
    newer version (music/editor.md, Files of a newer version; `MusicController.lockedElsewhere`),
    with its plain "That change could not be made." (the strip says why).
  - **Sheets, Slides, PDF, Design (and Website & App, Video), Code & Text, Image, SVG Vector,
    Audio and 3D** have no read-only mode yet: they stay editable, and only the shell's block
    holds (no save, no recovery copy over another window's newer one).
- **Edit here.** It asks for the lock with `steal: true`, so it never waits for the other
  window. The window that held it sees its own lock request fail (`AbortError`) and becomes
  read-only with the same strip. The editor takes the focus, as the strip goes with its button.
  Edit here does not reload the file: the tab keeps what it
  shows. When the other window saved meanwhile, the next save here writes over it; that window's
  save is still a version of the file (version-history.md).
- **Data safety.** The lock never decides what is kept. A tab that loses the lock keeps its
  unsaved state and writes its recovery copy at once if it holds an edit its last copy does
  not; so unsaved work is in the copy by the time the other window edits. After that, and in a tab
  that was read-only from the start, it writes none (2026-12-30): the copy is the editing window's,
  and an edit made in an editor without a read-only mode would replace newer work. Such an edit
  stays in its tab, closing asks about it, and Edit here lets it be copied and saved. A copy still
  being made as the lock went, and one made by a tab without an edit since its last copy (a Reload
  after Edit here), is not written over a stored copy newer than the tab's own (`a copy still being
made as editing goes never replaces the newer one of the other window`, `Reload after Edit here
leaves the other window's newer copy, unless this tab was edited`). A Save that was already
  running asks the lock again just before it writes over the tab's own file; one to a file picked
  for it goes on, as that file is the user's choice and a picker may have emptied it (`a Save over
the file is refused if editing went while it ran; one to another file is not`). For the moment
  before a restored tab's lock is refused, a Save that ends without one (cancelled or failed)
  copies nothing its own copy already holds (`a Save cancelled right after Restore leaves the
editing window's recovery copy`, `apps/web/tests/save-model.test.ts`). Closing it
  follows Recovery as before: Save is refused, and Discard leaves the recovery copy, which is the
  editing window's.
- **Without Web Locks** (a page outside a secure context, an old browser): no lock, no strip,
  every tab editable, as before this section; Recovery's rules alone keep the work.
- **The desktop app** is one window (desktop.md, One instance): a second launch hands its
  files to it, and a file already in a tab switches to that tab, so its locks are always
  granted and the strip never shows there. The same code runs in its webview; when it gets more
  than one window, the lock holds across them as in a browser.
- **Loading.** The lock code and the strip are one lazy chunk, loaded with the session's first
  file after the tab opens; no editor's first open and not the shell's initial JavaScript. The
  shell precaches it, so a file opened offline is locked too.

Acceptance (`apps/web/tests/workspace-file-lock.test.ts`): `a tab takes the lock of its file
and releases it when it closes`, `a tab whose file is locked elsewhere is read-only and its
save is refused`, `Edit here steals the lock and the tab that lost it becomes read-only`,
`a tab that loses the lock writes its unsaved edit to its recovery copy`, `a read-only tab
writes no recovery copy, not even of an edit made in it`, `a tab reopened in place keeps its
window's lock`, `the lock follows the tab’s file when a save gives it another id`, `the
editor hears read-only when it mounts and when the lock changes`, `viewers take no lock`, `without Web Locks every tab stays editable`;
(`apps/music/tests/read-only.test.ts`) `a score open in another window refuses edits, Undo and
Redo`; (`apps/docs/tests/read-only-elsewhere.test.ts`) `a document loaded in
a window without the right to edit stays in Read mode until Edit here`, `Edit here keeps the Read
mode the user chose`;
(`apps/web/tests/editor-runtime-read-only.test.ts`) `an editor frame passes read-only to its
editor`; (E2E, `e2e/web/multi-tab.spec.ts`) `a file open in another window is read-only
here with Edit here`, `Edit here moves editing to this window and the other becomes
read-only`, `a Word file edited in another window takes no typing, and that window's recovery copy
stays`.

## Linked tabs (owner, 2026-11-11)

A tab may be linked to a part of another tab's document: a picture (image-editor.md,
Linked tab), a page's background music in the Music editor, a sound clip in the Audio
editor (audio.md, Linked tabs), or any SVG picture in the SVG Vector editor, as its `.svg`
file (svg-editor.md, Artwork in Design and Video; a linked `.svg` always opens there). The editor of the host asks the shell through its context:

```ts
openLinked?(file: OfficeFile, link: {
  /** what the chip and the title name, e.g. the picture's name */
  label: string
  /** writes the saved file back; 'gone' when the target no longer exists */
  save(file: OfficeFile): Promise<'saved' | 'gone'>
}): void
```

The shell opens the file in a new tab of its kind, remembers the host tab, and routes that
tab's Save to `link.save` (Save As stays a file save). A Save As in the editor's own project
(an Audio tab saved as `.gladaudio`) makes that project the tab's file and drops the link, so
the next Save writes the project and never puts its ZIP into the host as the clip's sound. When
the part was deleted from its document, Save says so and offers Save As, which makes the tab an
ordinary one first, so that it can be saved and closed (`Save As of a linked tab whose part was
deleted makes it a document of its own`, `save-model.test.ts`). It shows the "Linked to <document>"
chip, tells the linked tab when the host closes (the link is dropped), asks before closing a
host whose linked tabs have unsaved changes, and shows the host's notice after a save.
What `save` writes back is part of the host document and is saved with it: the picture,
or the music's clip with its edited score (editors/design-objects.md, Background music). Links
live in memory only: after a reload the restored tab is an ordinary one. Everything stays
in the page: no storage, no messages between windows.

## Long actions give immediate, visible progress (owner decision, 2026-11-12)

Any action that can take noticeable time (an export, a save, a conversion, an open, an AI
run, a render) shows visible feedback at once and progress until it finishes, fails or
is cancelled. A click never seems to do nothing. In every editor and in the shell:

- **At once.** The click handler itself (or the next frame) shows the feedback, before any
  heavy wait: a status line, a busy control (`aria-busy="true"`), a progress bar or an
  opening overlay. Feedback that appears only after the work, or after loading the code
  that does it, is too late.
- **A live region.** A status line that carries progress is a live region
  (`role="status"`) that exists before its first message, so screen readers announce the
  progress and tests can see it; Docs' status bar message is one.
- **Where the user looks, never covered.** Feedback shows above whatever covers the
  editor: an overlay that hides the status bar (a page preview, a full-screen view)
  shows the same progress in its own bar.
- **Progress, not just a spinner.** Work with countable steps names the step ("page 3 of
  12"); the words name the action actually running (exporting images, not exporting PDF).
- **A second request joins.** Starting an action that is already running joins it: it
  shows the running action's progress and starts nothing new. It never returns silently.
- **Closing never cancels silently.** Closing a view that a running action depends on
  either keeps the action going with its progress still visible, or asks before
  cancelling it. Each editor says which in its spec. An editor whose action stops with its
  tab reports it while it runs (`EditorContext.onBusy`, a sentence in the user's language
  saying what closing stops; null when it ends); closing that tab first asks in the shell's
  confirm dialog: title "Close {name}", that sentence, **Close anyway** and Cancel, which
  keeps the tab and the action. Reloading or closing the page asks too, as for unsaved
  changes (`beforeunload`), as do the update's Reload, with that sentence, and the desktop
  window's close, with the tab's own question (`a recording under way asks before the page or
the window closes`, `apps/web/tests/close-window.test.ts`). Reported, in the words the
  editor already shows: a recording until its take is in the document (Audio, a design's
  screen recording, a video's Voice lane, Music's Record melody)
  and an export from the design editors' and SVG Vector's Export dialogs, Docs' PDF and page
  images, Sheets' PDF, a PDF's page operations and conversions, a 3D model's video, Music's
  exports; an export stays busy until its file is saved. A close an AI asked for with `discard` does not ask. A
  reloaded editor starts with nothing running.
- **One more click, made plain.** When the work outlasted the browser's user activation
  and the browser needs a fresh click to choose where a file goes, the shell's "Your file
  is ready" dialog says so in one sentence and offers **Save file** (focused, so Enter
  saves) and Cancel. The desktop app never shows it: its dialogs are the system's, opened by
  the main process, which needs no click of the page's (desktop-electron.md, Tests:
  `an MP4 export is H.264` saves with no extra click).

Acceptance tests observe the order of events, not wall time: the export is slowed with
CPU throttling (CDP `Emulation.setCPUThrottlingRate`), the feedback is visible within
about a second of the click, before the result, and stays visible until the download, the
written file or the "Your file is ready" dialog (quality.md, Long actions). Docs:
docs-pdf-export.md, Progress. Tests:

- `Docs Export PDF shows its progress above the preview at once and keeps it until the file arrives`
- `the preview's Export PDF joins the running export and shows its progress`
- `Docs Export Pages as Images says it is exporting images, page by page`
- `closing the preview during an export keeps it going with visible progress`
- `an export that outlasts the click asks once with Save file and writes the file`
- `Docs Export HTML (single file) paints its progress in the status live region before the file arrives`,
  the same for `HTML (website folder .zip)` and `EPUB (.epub)`
- `the status message is a live region that is there before any message`
  (`apps/docs/tests/svelte-status-bar.test.ts`)
- `closing a tab whose editor reports a running action asks first, and Cancel keeps it`
  (`apps/web/tests/workspace-busy.test.ts`)

### Saving shows on the tab

While a Save or Save As runs (`Tab.saving`: Save, Save As in any format, a viewer's
conversion, a linked tab's save into its host, an outside AI tool's save), the tab shows
a small busy ring where the unsaved dot sits (theme tokens, labelled "Saving…",
`statusSaving`) and is `aria-busy="true"`; with reduced motion the ring stands still. The
shell awaits `nextPaint` before it asks the editor for its content. A save that runs
longer than 1 s also tells the editor (`{ type: 'saving', status }`, then
`{ type: 'saving' }` when it ends; the `gladoffice-saving` event in an editor frame): Docs
(its status bar) and Sheets (its status message) show "Saving…" until the save ends. The
others (PDF, Slides, Design, Website & App, Code & Text, Music, the picture, sound and
video editors, the viewers) show the ring alone. While the user chooses (the Save-as-type
dialog, the "ready to save" prompt or the file picker is open: `Tab.phase` is `choosing`, reported by
`SaveOptions.onPick` and `onWrite`) the ring, `aria-busy` and "Saving…" are off, but
another save, a close or a capture is still refused (`Tab.saveRunning`). Owner decision,
2026-11-14: the ring and "Saving…" mean real work, so they come back only once the user has
picked the file and the write starts; a cancelled picker or Save-as-type dialog shows no
ring, no "Saving…" and no notice. Tests:

- `a saving tab shows a busy mark in place of the unsaved dot and aria-busy` and `the tab
shows no busy ring while the save type or the file picker is open`
  (`apps/web/tests/components/tab-saving.test.ts`)
- `a second save is refused while the save type or the file picker is open`
  (`apps/web/tests/workspace-saving.test.ts`)
- `save says when its picker opens and when it writes, in that order`
  (`packages/platform/tests/platform.test.ts`)
- `a save longer than 1 s shows Saving in the editor until it ends`
  (`apps/web/tests/workspace-saving.test.ts`)
- `the tab is busy only while the file is written, not while the save type or the picker
is open` and `a cancelled picker leaves the tab with no busy ring and no notice`
  (`e2e/web/save-busy-ring.spec.ts`, Chromium: a stubbed `showSaveFilePicker`)
- `the saving message reaches the editor frame as an event`
  (`apps/web/tests/editor-runtime-saved.test.ts`)

## Notices

Status messages, errors and offers such as "Update ready · Reload" appear in one live
region (`#notices`, `aria-live="polite"`; each notice is `role="status"`, or `alert` for
an error). Plain status messages leave after 7 s; errors, notices with actions (one
or more buttons) and notices that name what an import left out stay until dismissed: the
user must not miss them, and a slow opening could outlast the timer. A notice never takes focus. The shell's own notices are worded when
shown, so one that stays follows a language switch; a note an editor already translated
is shown as written. Two offers of the same thing are one notice: a notice raised with a key is
not shown while one with that key is (the service worker's "Update ready · Reload" and the
stale-chunk "Reload to continue" both offer the new release, key `new-release`; whichever
comes first stays). Tests: `a notice that stays follows a language switch; an editor
note stays as written`, `a plain notice leaves after 7 s; one asked to stay waits to be dismissed`,
`a notice with a key is not shown again while one with that key is`.

- **Wide windows:** a stack at the bottom inline-end corner, over the page. While the editor
  in front has a dialog open in its frame, the notices are the strip of the phones instead, so
  a notice never lies over the dialog's buttons (2026-12-31: Export could not be pressed until
  the notice was closed). An editor in the shell's own page needs none of it: its dialog is in
  the top layer, over the notices. Tests: `the notices are a strip while the editor's dialog is
open, and go back to the corner after it` (`apps/web/tests/components/notices-strip.test.ts`);
  E2E `a notice never covers the buttons of an open dialog in a wide window`
  (`e2e/web/notice-dialog.spec.ts`).
- **Phones (650px and narrower):** a strip between the header and the editor, in the
  page flow, so it never covers an editor. An editor's dialogs live inside its frame and
  cannot move out of the way of something the shell draws over the frame; the strip
  shrinks the frame instead. The strip takes at most a quarter of the window's height
  and scrolls when more notices stack up; a notice's buttons wrap below its message when
  they would squeeze it, so a single notice fits whole. Header menus (Language and the
  others) open over the strip, never under it.
- Acceptance: `shell notices never cover an editor dialog at 390 × 844` and
  `… at 320 × 640` (`e2e/web/narrow.spec.ts`): with a notice shown, every button of a
  Docs dialog (Font) and a Sheets dialog (Format Cells) is on screen and the point a
  tap lands on belongs to the editor frame.
- Acceptance: `header menus open over the notice strip at 390 × 844` and
  `… at 320 × 640` (`e2e/web/narrow.spec.ts`): with a notice shown, every item of the
  Language menu lies wholly inside the window and takes the click.
- **One editor toast** (owner, 2026-11-20). Every editor shows its toasts through the one
  shared toast (`@gladoffice/ui/svelte/ToastHost.svelte`, sent with `showToast` from
  `@gladoffice/ui/toast-bus`): Docs, Sheets, PDF, SVG Vector and the artboard editors
  (Design, Slides, Website and App, Video). No editor keeps a toast of its own. An editor
  frame mounts one host; SVG Vector runs in the shell page, so its tabs share one host there,
  outside the tabs' containers (a hidden tab hides what it holds). The host loads with the first toast
  (`lazyToastHost`, `@gladoffice/ui/svelte/lazy-part`), so no editor's first open holds it, and
  the shell precaches it, so a toast sent offline shows too; that
  toast waits for it and shows, also one sent before the editor mounted (a template's pictures
  that did not download are reported while it opens). It is a
  pill at the top centre, right under the top bar (`--shell-bar-height`, Header › Height; in
  an editor frame, which has no bar, at the frame's top); one toast shows at a time and a new one
  replaces it. Its kind is success (a tick), info or error (an exclamation mark); an
  error toast is announced at once (role `alert`), the others politely (role `status`).
  It is a manual popover, so it shows over an open modal dialog, and while one is open it sits
  inside it (everything outside a modal dialog is inert): its buttons work and a screen reader
  hears it; when the dialog closes it moves back out and stays for its time. A live region put
  into the page is announced again, so a toast already shown loses its role before it moves, and
  the next toast is a new element with its role (`an error toast that moves out of a closed dialog
is not announced again, and the next one is`). It waits while the
  pointer or the keyboard focus is on it, and gives the focus back where it was when it goes.
  Notices raised together
  (the warnings of one import, the alerts of one form script) are one toast, one notice
  per line. A toast may carry one action button (the artboard's Undo): the toast then
  takes the pointer, the button runs the action and closes the toast. An Undo takes back only
  the change its toast tells of: the toast goes as soon as anything else is changed or undone
  (`stale`, `toastWithUndo`). A success toast
  shows for 2 s, an info or error one for 4 s, an error with Copy error details for 8 s
  and one with an action for 5 s; a caller may ask for longer (the artboard's missing
  pictures notice, 8 s; spelling's Undo, 10 s). Tests: `the first toast loads the host, which then shows it`, `an error toast is an alert and
the others are a status`, `a toast shows in the top layer`, `a toast over a modal dialog sits
inside it, so its button works, and outlives it`, `a toast waits while the keyboard focus is on
it, then gives the focus back`, `a toast's action button runs
its action and closes the toast`, `a toast whose Undo would take back a later change goes at
once, and its button does nothing`, `notices raised together are one toast, one per line`
  (`packages/ui/tests/toast-host.test.ts`); `PDF toasts go through the shared toast`
  (`apps/pdf/tests/app/shared-toast.test.ts`), `SVG toasts go through the shared toast`
  (`apps/svg/src/components/shared-toast.test.ts`), `artboard toasts go through the
shared toast` (`packages/artboard/src/components/overlays.test.ts`), `a deletion's toast goes once
Undo would take back something else` (`actions.test.ts`).
- **Editor toasts wrap.** The shared toast wraps a long message onto more lines instead
  of cutting it off, and stays inside the window with 16 px to spare on each side (a
  390 px phone included). Test: `a long toast wraps and stays inside the window`
  (`packages/ui/tests/toast-host.test.ts`).
- **A save while browser storage is full** never leaves the older browser copy behind: a
  restart would open it as the file, and the next Save would write it over the newer file on
  disk. When the file was written through its handle, the older copy is dropped and the new
  one tried once more. If it still does not fit, only the handle and the record are kept: after a
  restart the tab opens the file from disk where the app may read it without asking (the desktop
  app, a browser that remembers the permission). Elsewhere the tab does not come back, and one notice that
  stays names every such file and points to Recent files, where a click may ask for the permission
  (`a tab whose file is only on disk and may not be read is named, not dropped in silence`,
  `apps/web/tests/workspace-recovery.test.ts`); a file without a handle, removed from Recent files,
  is not named. After a download the older copy stays, as it may be all there is. Tests (`packages/platform/tests/platform.test.ts`,
  `a save with browser storage full`): `never brings the older copy back after a restart`,
  `without leave to read the file, a restart has no copy rather than the older one`,
  `keeps the new copy when it fits once the older one is gone`.
- **Platform errors in the UI language.** A failure from `@gladoffice/platform` carries a
  stable `code` and the `params` its text needs: a wrong extension carries the
  `extension` to use, a failed read or write the browser's own `detail`. The shell shows
  the code's string in the UI language, never the platform's English message; a save
  whose browser copy failed shows that reason the same way. Tests:
  `a wrong extension rejects with a stable code and the extension to use`,
  `platform errors are shown in the shell language` (`apps/web/tests/error-message.test.ts`).
  A save or a recovery copy that could not load a part of the app says that files could not be
  downloaded and to check the connection, never the browser's own words with a file's address
  (`a save that lost the connection asks to check it`, there too).

## Settings

The app's own preferences in one dialog (owner decision, 2026-11-20). The top bar's Settings
button (Header) and its row in the narrow bar's Menu open it. It is a shell dialog with the
Install dialog's frame and look (`shell-dialog gladoffice-dialog`, the title bar with its close button, the content in
`.shell-dialog-body`), titled **Settings**; its code and its strings load only when first
opened (`SettingsDialog.svelte`; the strings in `apps/web/src/settings/locales/`, English
with it, other languages fetched when needed). Each choice is stored as soon as it changes,
one localStorage key each, as `gladoffice.ui.theme` is, holding only a choice that differs from
the default (`apps/web/src/settings/store.ts`, loaded with the dialog; Home and the top bar
read the Home choices from `ui`, `apps/web/src/lib/ui.svelte.ts`); without storage the defaults apply and
a change lasts for the visit. A change applies at once, without a reload. Theme and language
keep their own controls in the top bar.

- **Address** (owner decision, 2026-11-25). The dialog's address is `#/settings`
  (`SETTINGS_ROUTE`, `apps/web/src/lib/ui.svelte.ts`) and works as the Install dialog's
  does (Install › Address, the same `hashOverlay`): the top bar's gear and the Menu's row
  are `<a href="#/settings">` links that open it in place on an unmodified primary click
  (`openSettings`), over whatever is in front, with a history entry of their own, so Back or
  closing returns to the address it was opened over. Opening the address (a cold load, an
  edited address, Back or Forward) shows it over Home, and closing it then leaves Home's
  address. Any other address closes it.
- **Sections**, in this order (owner decisions, 2026-11-25 and 2026-12-07): Home, Links,
  Comments, Region, Motion, Back up.
- **Home**:
  - **Show the Home heading**, a checkbox, on by default (`gladoffice.home.heading` =
    `hidden` when off). Off hides Home's heading (the title, the subtitle and the Open
    button, `.home-heading`). It changes nothing else: the top bar's "+" (Header › New tab)
    is always shown (owner decision, 2026-12-05).
  - **Show descriptions on Home cards**, a checkbox, on by default
    (`gladoffice.home.descriptions` = `hidden` when off). Off hides each create card's
    description (`.card-description`) at every height.
  - **Restore default Home layout**, a button: every hidden card, section and the install
    hint come back and the cards and sections return to their default order (the layout of
    a first visit, `gladoffice.home.layout` removed). A notice says "Home layout restored."
    with **Undo**, which brings back the layout it replaced.
- **Links** (web only; the desktop app has no such section): **Open links in a new browser
  tab on middle click**, a checkbox, off by default (`gladoffice.shell.middleClick` = `browser`
  when on). Off, the app's rule for middle, Ctrl and ⌘ clicks applies (Home › Links to
  routes); on, they are the browser's.
- **Comments** (owner decisions, 2026-11-20; moved after Home and renamed from You / Your name
  on 2026-11-21, as the name is used only there): **Name on comments**, a text field, empty by default
  (`gladoffice.ui.userName`; `@gladoffice/ui/user-name`). It is the one name the app puts on what
  you author: the PDF editor's annotations and the Design and Slides comments. At startup
  the stored-key migration takes the most recent shared name, then the comment author's
  name, then the PDF annotation author's name, in that order. The Comments
  panel's name box edits the same name, and an open editor follows a change made elsewhere
  (the `storage` event). Names already in documents and exported files stay as they were.
- **Region** (owner decision, 2026-12-07): the shared Select, named by the section's
  heading, of every region `Intl.DisplayNames` names (the two-letter codes, less groupings
  such as EU and UN), each by its name in the interface language and sorted by it
  (i18n.md, Names of countries and regions; `gladoffice.ui.region` = the code; `@gladoffice/platform/region`).
  By default nothing is stored and the region follows the system: in the desktop app the
  operating system's regional format (the `system_region` command, read at startup:
  Windows' user locale, macOS's current locale, on Linux `LC_ALL`, `LC_TIME` or `LANG`;
  kept in `gladoffice.desktop.systemRegion`, never exported), else the
  browser's first language decides: the region it names (`de-DE` → DE), else its main one
  (`de` → DE, as Firefox lists `de, en-US, en`). A bare `en` says nothing of a region: there
  the first later language that names one counts, else US. A browser without languages gives
  the interface language's region. Choosing the default region stores nothing. A choice
  that storage refuses holds for the visit, marked on the shell's root (`data-region`), which
  editors in the shell's frames read from the shell's document, not their own; an import of
  the settings drops that mark, so the imported Region (or Region default) applies. Editors
  read the region when they need it (`region()`), so a change applies to what is made or
  opened next. The Region and Default paper shown in an open Settings dialog follow an import
  and another tab's change. The region brings:
  - **the default paper**: Letter in the Letter regions (US, CA, MX, PH, LR, MM, PR, CL,
    CO, VE, GT, CR, PA, DO), A4 elsewhere (`paperForRegion`), for a new Docs document, a
    Word section without a page size (docs-word-fidelity.md, 4), a sheet without a paper size
    (editors/spreadsheet.md, Paper of a sheet that names none) and a score PDF
    (music/interchange.md, Score PDF and image). Design, Slides and the PDF editor's
    picture pages keep their own paper choices. The CLI has no Region setting: Word files stay
    A4, a score PDF takes its locale's paper, and `convert` and `pdf apply` take `--region`.
  - **Default paper (Docs)** (owner decision, 2026-12-07), under the Region Select: the
    shared Select of **Region default** (the default, nothing stored), then the Docs Size
    gallery's papers (`PAPER_SIZES`: Letter, Legal, Executive, A3, A4, A5, B4 and B5 (JIS),
    Tabloid, Statement, the envelopes; `gladoffice.docs.defaultPaper` = the paper's key).
    A chosen paper takes the Region's place for a new Docs document and a Word section
    without a page size (`defaultPaper()`); Sheets, the score PDF, Design, Slides, the PDF editor
    and the CLI keep their rules.
  - **dates and numbers in Sheets** (editors/spreadsheet.md, Region formats): Excel's
    region-dependent built-in formats are shown, and typed numbers, dates and CSV files
    are read, with the region's date formats and decimal and group separators, from `Intl`
    for the region's main language (`de-CH`, `en-US`), the Gregorian calendar and Latin
    digits; Save as CSV writes semicolons where the decimal is a comma, and copied cells are
    their shown text (owner decision, 2026-12-09);
  - **numbers in chart tables** (the Edit data dialog of Slides and Design, a Docs chart's
    cells and its Insert dialog; `@gladoffice/platform/typed-number`): typed and pasted
    numbers are read, and shown, with the region's separators by the reader Sheets uses
    (`@gladoffice/platform/region-number`: whole or not at all, with a currency sign, a
    percent or brackets), in any script's digits. In Germany `1.234,50` is 1234.5 and `1.5`
    is no number. A text is read by the region of the moment it is typed, and a cell nobody
    typed in keeps its number, whatever the region is when the document is saved. A text that is
    none is never guessed at: the dialogs say how many cells held one, and a Docs chart cell
    shows its number again.
  - **dates in documents**: an updating date in Slides and Design, a PDF header's `{date}` and
    `{time}`, a Sheets print header's `&D` and `&T`, and in Docs the dates of a document that names
    no language (`writtenDate`), Gregorian and with Latin digits.

  Acceptance (`packages/platform/tests/region.test.ts`): `a typed or pasted number is read as
the Region writes it, or not at all`, `the region follows the system,
then the browser's languages, then the interface language`, `the first of the browser's languages
decides the region, in every browser's default list`, `a stored region wins and an
unknown one is ignored`, `Letter regions print on Letter and the rest on A4`, `Region
default follows the region`, `an editor frame reads the shell's refused Region choice, not its
own document's`, `a written date is Gregorian with Latin digits, in the document's language
or the Region's`;
  (`apps/web/tests/components/settings-dialog.test.ts`) `Region lists named regions and
stores only a change from the default`, `Default paper (Docs) starts with Region default and
stores only a chosen size`, `Region and Default paper follow another tab, and an import drops a
Region choice storage refused`.

- **Motion** (owner decisions, 2026-11-20; a dropdown in place of radio buttons on
  2026-11-25): **Follow the system** (the default, nothing stored), **Full motion**,
  **Reduced motion** or **No motion**: the shared Select (UI consistency: Selects are our
  own; the shared closed-select look, the pointer cursor on hover) named by the
  section's heading, for the player's levels (`gladoffice.ui.motion` = `full`, `reduced` or
  `off`; motion/principles.md, 1.5 Reduced motion). By default the system's
  `prefers-reduced-motion` decides; a choice overrides it. The player reads it each time it
  plays (`motionLevel()`), so it applies at once.

- **Back up** (owner decision, 2026-11-20): **Export settings** and **Import settings…**,
  everything in the code loaded with the dialog (`apps/web/src/settings/transfer.ts`, the
  key list in `transfer-keys.ts`).
  - **The file.** `gladoffice-settings-<YYYY-MM-DD>.json`, saved like an exported document
    (`platform.files.export`): `{ "gladoffice-settings": 1, "exported": <ISO time>,
"version": <the app's version>, "categories": { <category>: { "local": {<key>: <value>},
"stored": {<key>: <value>}, "updateMode": … } } }` (an older file's `"recent"`, the recent files' names, is ignored). The categories:
    **settings** (this dialog's choices: middle click, Home heading, card descriptions, your
    name, Region, Motion), **home** (the Home layout: card and section order and what is hidden, and
    the recent files' sort), **appearance** (theme and interface language), **ocr** (the
    text recognition language), **editors** (every editor's own preferences: Docs, Sheets,
    PDF, Design and Slides, Video, SVG, Music, Ebook; the 3D timeline's height lasts a tab
    only and is not kept), **ai** (the assistant's instructions and review choice and its
    panel preferences), **offline** (full or light, and which editor opens a format two
    editors open), **updates** (the desktop app's update setting, in the desktop app). The
    exported and the never-exported keys are one list (`transfer-keys.ts`); a key the app
    stores and neither list names fails a test.
  - **Never exported**, whatever a file says: AI provider keys and endpoints
    (`gladoffice.ai.configuration` in IndexedDB and the system keychain entry), the grants the app was given
    (connected hosts, the page bridge), signatures and trusted certificates, reading
    positions, recent-use lists, caches, the session and thumbnails. A line under the button
    says "AI provider keys are never exported."
  - **Also back up documents stored in this browser**, a checkbox, off by default (the web
    app only): the export becomes a zip, `gladoffice-backup-<YYYY-MM-DD>.zip`, with
    `settings.json` and the documents of the browser's storage, each as its bytes and a
    small JSON of its metadata: the recent files' copies (`documents/files/`) and the
    recovery copies of unsaved documents (`documents/recovery/`); never the file handles.
    Its estimated size, of the stored copies only, shows beside the checkbox (`a choice of two
lines stands beside its checkbox on a narrow screen`). A recent file
    kept on disk only (`away`) is read from there when the browser may do so without asking;
    after the export a notice that stays says how many were left out (`settingsExportLeftOut`)
    (moved, deleted, or not to be read without asking) and how to get them in. Only leave to
    read is needed, not to write (`a file that may be read but not written is read without
asking`, `packages/platform/tests/copy-limit.test.ts`). Tests: `a backup counts the files it leaves out, whose copy went and
whose read has to ask`, `a backup without some files says how many, and a whole one says
nothing` (`apps/web/tests/components/settings-backup.test.ts`). The zip is written with fflate, which the
    repository already uses.
  - **Import** takes the `.json` or the `.zip`. A file that is not one (not JSON, not a zip
    with `settings.json`, another version, a wrong shape, a zip over the limits: more than
    20,000 entries or one declaring over 1 GiB or all over 2 GiB, checked before anything
    is expanded, `a backup zip is read within the zip limits`) is refused with "This is not a
    GladOffice settings file." and nothing changes. Otherwise the dialog lists what the file
    holds, by category, each with a checkbox, all checked, the documents counted, and warns
    "This replaces your current settings for the checked categories."; **Import** applies
    them: in each checked category the current keys go and the file's come in, only keys
    of that category's list (anything else in the file is dropped, a key never exported
    included). Theme, language, Home, your name and Motion apply at once; an editor's
    preferences when it next opens. Documents are added to the recent files and to the
    recovery copies (offered when GladOffice next opens); a document whose id is already
    stored is kept beside it, the new one under a new id with " (restored)" after its name. The
    recovery copy of a restored file takes that file's id, so opening the file from
    Recent offers the copy. An imported theme is the choice from then on, no longer the system's.
    Acceptance (`apps/web/tests/settings-transfer.test.ts`): `every stored settings key is
exported or excluded`, `settings export and import round trip by category`, `keys never
exported are neither written nor read back`, `invalid files are refused with nothing
changed`, `a backup zip carries settings and documents and restores them beside existing
ones`, `a restored recovery copy belongs to its restored file, whatever id that one got`;
    (`apps/web/tests/components/theme-toggle.test.ts`) `an imported theme is the choice at once, also
when it is the one the system shows`; (`apps/web/tests/components/settings-backup.test.ts`) `exporting shows the size and
importing lists the categories with the warning`; (`e2e/web/settings.spec.ts`) `settings
export and import round trip in the browser`.

Acceptance (`apps/web/tests/components/settings.test.ts`): `each setting defaults to the owner's
choice and stores only a change`, `settings survive blocked storage for the visit`;
(`packages/ui/tests/user-name.test.ts`) `the shared name is stored trimmed and can be cleared`,
`a name changed in another
document reaches this one`; (`packages/artboard/src/components/panels/CommentsPanel-name.test.ts`)
`the Comments panel shows and edits the one name`; (`packages/artboard/src/animation/reduce.test.ts`)
`the app's Motion setting overrides the system's and is read on each play`;
(`apps/web/tests/components/settings-dialog.test.ts`) `the Settings dialog lists Links and
Home and applies each change at once`, `settings sections are Home, Links, Comments, Region,
Motion, Back up`, `the desktop app has no Links section`, `Name on comments and Motion are stored at
once and Follow the system stores nothing`, `motion is a select with the same choices`, `Restore
default Home layout resets the layout and Undo brings it back`;
(`apps/web/tests/components/home-settings.test.ts`) `hiding the Home heading and the card
descriptions applies at once`, `hiding card descriptions hides them on every card`, `a
restored layout reaches Home at once`; (`apps/web/tests/components/header-open.test.ts`)
`hiding the Home heading shows the top bar's Open button, which opens the file picker`; (`apps/web/tests/components/top-bar.test.ts`) `the Settings button links its
address after Download & storage and opens in place on a plain click`;
(`apps/web/tests/components/dialog-routes.test.ts`) `#/settings opens Settings`,
`settings opens at #/settings and closing returns to the previous route`, `the #/settings
address opens Settings over Home, and closing it leaves Home`;
(`e2e/web/settings.spec.ts`) `Settings opens from the top bar and the Menu and its choices
apply at once and survive a reload`, `settings opens at #/settings and closing returns to the
previous route`, `a middle click on a Home card opens a new document
in the app unless the browser setting is on`.

## Version

The build carries its version: the root `package.json` version and, when the build
ran in a git checkout, the short commit (`import.meta.env.GLADOFFICE_VERSION`, set in
`apps/web/vite.config.ts`). It shows in the GladOffice logo's tooltip and in the title of
the **Download & storage** dialog (Install), after its name: "Version 1.0.0-alpha.1 (8c36c41c7c)"
(`versionLabel`, the version a left-to-right isolate), in the muted text colour (owner
decision, 2026-11-20). A prerelease version also shows its release name, "Alpha" or
"Beta", as a small badge after the version, never translated
([architecture.md](architecture.md) → Releases and version numbers). The dialog's
accessible name is its name alone, "Download & storage" (owner decision 2026-11-20; it was
"Install GladOffice"). The About dialog that showed it before is
gone (Header, Information): its pages are the Information menu's, the licence files and
the source are linked from the Licences & credits page, and its offline-files line is part
of Install › Storage. Acceptance: `the Install dialog title names the release from the
prerelease tag` (`apps/web/tests/release-name.test.ts`), `the Install dialog's title shows
the version after its name` (`apps/web/tests/components/install-title.test.ts`), `the
Install dialog shows the version` (`e2e/web/shell-basics.spec.ts`).

## Install

The Alpha release offers the desktop app for Linux and Windows and the web app (the PWA
manifest, docs/spec/architecture.md) in two sizes. The shell shows the choice in one
dialog, without ever blocking the page (owner decision, 2026-11-10: it replaces the
"Install app" guide of 2026-10-25).

- **Entries.** The top bar's **Download & storage** button (Header), **Install
  GladOffice** in the command palette, and a one-time hint on Home (a quiet line above the
  footer, never a modal). All three open the Install dialog, titled **Download & storage**
  (`downloadStorage`, the button's name), a shell dialog whose code loads only
  when first opened. Inside the desktop or mobile app (`platform.app`) none of them
  exists; the desktop app's Download button and palette offer
  **Updates & storage** there
  ([desktop.md](desktop.md#updates-and-storage)). Where GladOffice already runs installed (`display-mode: standalone`,
  `window-controls-overlay`, `minimal-ui` or `fullscreen`, or `navigator.standalone` on
  iOS), the hint is gone and the palette entry reads **Offline use**; it and the Download
  button open
  the same dialog in its installed state. Installing (`appinstalled`) switches them at
  once.
- **Address** (owner decision, 2026-11-16). The dialog has a fixed, linkable hash route,
  `#/install` (`INSTALL_ROUTE`, `apps/web/src/install.ts`), so other pages can link to it
  (the Help site's "Works offline" card links to `/#/install`). Opening that address
  (a cold load, an edited address, Back or Forward) shows the dialog over Home; closing it
  leaves Home's address. Every entry that opens the dialog sets the address too: the
  Download button and the hint's **How to install** are `<a href="#/install">` links that handle only an unmodified
  primary click in place (`plainClick`, Links to routes), over whatever is in front, with a
  history entry of their own, so Back or closing returns to the address it was opened over;
  a modified click opens the address in a new tab. The palette's entry and the hidden-items
  dropdown's Open do the same through `openInstall`. Any other address closes the dialog.
  The music library's address works the same way (`apps/web/src/lib/hash-overlay.ts`).
  In the desktop app the address opens Updates & storage, the dialog in its place.
- **The hint** has a close button; closing it puts it in Home's hidden-items dropdown
  and stores the choice with the Home layout. Restore returns the hint; Open shows the
  dialog. It never shows where the browser cannot install (desktop Firefox outside
  Windows) unless the browser offered its install prompt.
- **The comparison table.** One compact table, a column per way to install and a row
  per feature group; the model (`apps/web/src/install-offer.ts`) also has a **Phone app**
  column, hidden until a phone app ships.

  |                                                                                | Desktop app                                  | Web app · full         | Web app · light       |
  | ------------------------------------------------------------------------------ | -------------------------------------------- | ---------------------- | --------------------- |
  | (action row)                                                                   | Linux, Windows, macOS downloads              | Install (about 190 MB) | Install (about 50 MB) |
  | All editors (music's instrument sounds included: they are synthesised in code) | ✓                                            | ✓                      | ✓                     |
  | Open and save old formats (.doc .ppt .xls .odt …)                              | ✓                                            | ✓                      | ○                     |
  | Scanned-text recognition (OCR)                                                 | ✓                                            | ✓                      | ○                     |
  | Remove background                                                              | ✓                                            | ✓                      | ○                     |
  | Fonts, templates, image library, music library                                 | ○                                            | ○                      | ○                     |
  | AI                                                                             | needs internet (one cell across the columns) |                        |                       |

  The legend under it: ✓ works offline after install; ○ downloads on first use, then
  works offline. The music library's pieces (about 120 MB in all) load when opened and
  stay offline from then on, like fonts, templates and pictures.

- **Sizes come from the build.** The build writes `offline-plan.json` last, after the
  converter and Remove Background's files, so it is never precached
  (`apps/web/config/offline-plan.ts`): `light`, the bytes of the shell's precached files
  and every editor's files (what the installed app keeps), and `files`, every file the
  full mode adds with its bytes on disk: the converter (`convert/manifest.json` and each
  module folder, its licences and patches left out), the OCR folder of all 21 languages
  (`pdf/tessdata/<hash>/`) and Remove Background's list and model (`cutout/<hash>/`) with
  the shared runtime's WebAssembly build (`ort/<hash>/`: `files.json`, `ort.wasm.min.mjs`
  and its glue and binary pieces), and the bundled AAC encoder's code, Worker and
  WebAssembly with the M4A writers' chunks, on the page and in the Workers (found by their
  modules in the Workers' graphs, with their static imports), where no editor's list holds
  them (`aacCode`; video.md, 4 › The bundled AAC encoder). Speech's files are not in the plan (they download on first use). The WebGPU runtime is left out: without it the cut-out falls back to
  WebAssembly, so it works offline everywhere, and a device with a GPU still fetches it
  on first use. The dialog reads the plan when it opens and rounds each size: to the
  megabyte under 10 MB, to 5 MB under 100 MB, to 10 MB above (`roundedMegabytes`). A
  plan that cannot be read (offline, the dev server) leaves the sizes out.
- **Desktop downloads.** A button for each desktop system that has shipped, the
  visitor's own system first (`navigator.userAgentData.platform`, else the user agent; any
  other system keeps the order Linux, Windows, macOS). A system has shipped when
  `apps/web/src/desktop-releases.json`, committed after its first desktop release, names
  the release tag that carries its packages (`{ "linux": "v1.0.0-alpha.2", "windows":
null, "macos": null }`; null = not yet). The web app goes live before any desktop
  release (owner's release order, 2026-12-14), so a system not yet shipped is not shown,
  and with none shipped the Desktop column is hidden. The dialog asks no other site
  which releases exist (AGENTS.md, No third-party requests at runtime): the file is part
  of the build, so a system appears with the next web deploy after its release. Linux
  offers two links, .deb first (Debian and Ubuntu) and AppImage, with a short note under them
  that the AppImage must be allowed to run as a program (`installAppImageNote`), as a
  downloaded file is not. Each link opens that release's download in a new
  tab (`target="_blank" rel="noopener noreferrer"`):
  `https://github.com/gladoffice/gladoffice/releases/download/<tag>/<asset>`, so a later
  release without that system's packages never breaks it; the app it installs updates
  itself to newer releases. The asset
  names live in one constant, `DESKTOP_DOWNLOADS` in `apps/web/src/install-offer.ts`,
  and the desktop release must upload its bundles under exactly these names, without a
  version:
  - Linux AppImage: `GladOffice-linux-x86_64.AppImage`;
  - Linux deb: `GladOffice-linux-amd64.deb`;
  - Windows (NSIS): `GladOffice-windows-x64-setup.exe`. The installer is not
    signed yet (decision 2026-12-23), so a short note under the Windows button says what to do
    when Windows warns (SmartScreen: More info › Run anyway); it goes once the installer is
    signed;
  - macOS (Apple silicon): `GladOffice-macos-arm64.dmg`, unsigned too (decision 2026-12-27).
    A short note under its button says so and how to open it (`installMacNote`: System Settings ›
    Privacy & Security › Open Anyway); it goes once the app is signed.

  The names match `apps/desktop/release-assets.json` (the desktop release's own list).

- **Web app · full and light are one install.** A site installs once per browser; the
  two columns differ only in what the app keeps for offline use. Light is the installed
  app as described under Offline (No editor before the first open › Installed app).
  Full adds **download all features for offline**: the files of `offline-plan.json`,
  fetched by the page at low priority, two at a time, each started when the page is
  idle, into the existing on-use caches (`gladoffice-convert`, `gladoffice-ocr`,
  `gladoffice-cutout`, architecture.md, Heavy files on use), through the service worker
  exactly as a first use would store them. A file fetched while no worker controlled the
  page is fetched again once one does (Offline after the first visit). The download shows
  a progress bar (the share of the plan's bytes held) and **Cancel**; Cancel stops it and
  turns the choice back to light (files already kept stay, Storage's Clear offline
  downloads deletes them).
  It is resumable: a file the caches already hold is skipped and counted as done, so a
  closed window, a lost connection or a new release continues where it stopped. It is done
  only once the caches hold every file of the plan (a full Cache Storage loses a write
  without failing the answer, and with no worker in control nothing is kept); otherwise it
  ends as failed, and the next Download fetches what is missing
  (`apps/web/tests/components/offline-full-download.test.ts`: `the full download is done only
once the caches hold every file`, `without a worker in control the full download is never
done`).
- **The choice** is stored in `localStorage['gladoffice.shell.offlineMode']` (`full` or
  `light`; light without it or with blocked storage). It is taken when an install
  button is pressed: with the browser's install prompt, an accepted prompt stores it and,
  for full, starts the download in that window; without the prompt it is stored and the
  dialog shows the install steps. The installed app with full stored resumes the
  download after the first paint while idle. The dialog in its installed state has no
  intro: in the action row the web column of the mode in use shows **Installed** (a
  check icon and a label, not a button), and the other web column a button to switch,
  **Switch to full (about 190 MB)** or **Switch to light** (owner decision,
  2026-11-10); the desktop column stays the same. Below the table: the progress and
  Cancel, and "Everything here works offline" once the plan is held.
- **Metered connections** (as Offline defines them: Save-Data, cellular, 2G or 3G, or a
  phone or tablet that gives no connection type): full never downloads without a
  confirmation. Choosing full on one asks first, in the dialog, "This connection may
  charge for data. Download about 190 MB now?" with **Download** and **Not now**. The
  installed app with full stored does not start or resume on a metered connection; the
  dialog then asks the same question. Not now keeps the choice: the download waits for a
  start on an unmetered connection or a later Download. A confirmed download goes on
  when the connection turns metered; an unconfirmed one stops (`needsMeteredConfirm`).
- **Storage** (owner decision, 2026-11-10; amended 2026-11-20). Under the table, installed or
  not, a **Storage** section (`apps/web/src/lib/offline-files.ts`):
  - "Used about {size}": `navigator.storage.estimate().usage`, rounded like the install
    sizes; left out where the browser gives no estimate. Under it, where the Cache API is
    there, a breakdown of the `gladoffice-*` caches, each part "about {size}"
    (`offlineDownloadGroups`): **App & editors** (the shell's and the editors' files,
    `gladoffice-shell-<version>` and `gladoffice-assets-<version>`), **Templates, pictures &
    fonts** (`gladoffice-templates`, `gladoffice-fonts`) and **Tool files (older formats,
    OCR, background removal, AI fill, speech)** (`gladoffice-convert`, `gladoffice-ocr`,
    `gladoffice-cutout`, which also holds the AI fill model, and speech's `gladoffice-tts`
    with the shared runtime's `gladoffice-ort`). A part of 0 is left out, and
    the whole breakdown where the Cache API is not available.
  - **Clear offline downloads (about {size})** deletes every `gladoffice-*` cache except
    the shell's (`gladoffice-shell-<version>`, without which the app would not open
    offline): the editors' files (`gladoffice-assets-<version>`), the converter, OCR and
    Remove Background caches, and the cached templates, pictures and fonts. It never
    touches IndexedDB (recent files, recovery copies, settings), localStorage or the AI
    keys. A line under it says so: "Everything downloaded for offline use goes, and
    downloads again when next used. Your documents, settings and AI keys stay."
    (`installClearOfflineNote`). Pressed, it says how much it freed. An
    install in the full mode switches to light at the same time, so the idle download
    does not bring everything back at once; the message says so, and choosing full again
    downloads it all. This replaces the About dialog's "Offline files for older formats,
    text recognition and background removal" line and its **Remove**, which cleared a
    part of the same caches (owner decision, 2026-11-20).
  - **Clear all data…** (danger style: the danger colour on its label and border, no
    fill), with a line under it: "Also clears settings, recent files, AI keys and recovery
    copies of unsaved documents. Files saved on your computer are not affected."
    (`installClearAllNote`). It opens a confirmation in the dialog listing what goes: settings, the
    recent-files list, AI provider keys, the recovery copies of unsaved documents (in the
    danger colour: they cannot be brought back), and the offline downloads and the app's
    offline files; files saved on the computer are not affected. With a tab that has
    unsaved changes it refuses ("Save or close them first") and offers no confirm button;
    so it does when another window shows a document that has a recovery copy (its file's
    Web Lock held by that window, Same file in several windows; `unsavedInOtherWindows`),
    checked when the confirmation opens and again on confirm: that window's unsaved work
    would go with the databases. A check that fails (its module or the recovery copies
    cannot be read) says so ("Browser storage is unavailable: …") and offers no confirm
    button either. A recovery copy no window shows is what it deletes.
    Confirmed, it unregisters the service worker and deletes every Cache Storage cache,
    every IndexedDB database of the origin (`indexedDB.databases()`, else
    `gladoffice-browser-v1`, `gladoffice-versions-v1` and `gladoffice-content-v1`), localStorage and sessionStorage,
    then loads a fresh Home at the app's base address. A database it cannot list or delete
    may still hold documents and keys: the rest is cleared, the dialog says what failed
    ("Some data could not be cleared: …") and nothing reloads (2026-12-16 review). Tests:
    `clearing all data reports a database it could not delete, after clearing the rest`,
    `Clear all data refuses while another window has unsaved work`,
    `Clear all data refuses with unsaved changes in this window and offers no confirm button`,
    `Clear all data asks the other windows again on confirm and refuses when one has unsaved work by then`,
    `Clear all data stays refused when the other windows cannot be asked`,
    `another window with an unsaved document blocks Clear all data; this window’s own do not`.
  - **How to uninstall**, only in the installed app: a disclosure saying that a web app
    cannot remove itself, then the steps: Chrome or Edge on a computer (the app window's
    ⋮ › Uninstall GladOffice), Android (touch and hold the icon › Uninstall), iPhone and
    iPad (touch and hold › Remove App), Safari on a Mac (remove it from the Dock and from
    Applications), the desktop app (the system's Apps settings or package manager).
- **Install buttons and the browser.** Where the browser fires `beforeinstallprompt`
  (Chrome, Edge, Opera, Brave, Samsung Internet), the shell keeps the event from the
  start and both web-app buttons call `prompt()`. Without the event (Safari, every iOS
  browser, Firefox, or a Chromium that did not offer it) the buttons show the install
  steps for the reader's browser under the table, with an "Other browsers" disclosure:
  - Chrome on a computer: the install icon at the end of the address bar, or ⋮ › Cast,
    save and share › Install page as app…;
  - Edge on a computer: … › Apps › Install this site as an app;
  - Opera, Brave and other Chromium browsers: the install icon in the address bar or
    Install in the browser menu;
  - Safari on a Mac (macOS 14 Sonoma or later): File › Add to Dock;
  - iPhone and iPad (every iOS browser): Share › Add to Home Screen;
  - Android (Chrome, Edge, Samsung Internet): ⋮ › Install app (or Add to Home screen);
  - Firefox for Android: ⋮ › Install (or Add to Home screen);
  - Firefox on Windows: the "Add to taskbar" icon in the address bar (Taskbar Tabs,
    Firefox 143 and later, 150 and later for the Microsoft Store build; the
    guide names both and tells readers without the icon to update Firefox);
  - Firefox on a Mac or Linux: cannot install web apps; the guide says so plainly and
    suggests Chrome, Edge or Safari.
    The browser and system come from `navigator.userAgentData` where available, else the
    user agent (iPadOS reports a Mac with a touch screen).
- **Layout.** The dialog is at most 680 px wide; on a narrow screen the table scrolls
  sideways inside the dialog, never the page, with the feature column fixed. The title
  and the close button stay at the top of the dialog; only the content under them
  scrolls, with its own scrollbar (owner decision, 2026-11-10; the shared frame's
  `.shell-dialog-body`, which any shell dialog may use). On a short screen (at most
  720 px high) the paddings, margins and table rows tighten so the table fits on one
  screen where it can; nothing is ever clipped. The marks in the table and the legend
  are icons, not characters (owner decision, 2026-11-10): Lucide `check` for "works
  offline after install" and Lucide `cloud-check` for "downloads on first use, then works
  offline" (vendored, the shell's other icons' stroke, about the size of the table text;
  the choice lives in one place, `markIcon` in `InstallDialog.svelte`). Each mark cell
  carries its meaning as its accessible label and title. Colours come from the theme
  tokens; every button and link has the pointer cursor.
- Tests (`apps/web/tests/install.test.ts`): `the install route names the Install dialog and
nothing else`, `detects the browser and system from client
hints, else the user agent`, `an iPad asking for the desktop page gets the iOS steps`,
  `each browser and system gets its own steps first`, `an installed app or the desktop
app shows no install entry`, `the hint hides once dismissed and where installing is
impossible`; (`apps/web/tests/install-offer.test.ts`) `the desktop downloads put the
visitor's own system first`, `the desktop downloads come from the latest GitHub release
under fixed names`, `the table hides the phone column until a phone app ships`, `rounds
the install sizes`, `computes the light and full sizes from the offline plan`, `the full
download skips files already held and counts them as done`, `a metered connection needs
a confirmation before the full download`, `the offline choice survives blocked storage`; (`apps/web/tests/offline-files.test.ts`) `measures the offline
caches in three groups: app and editors, templates pictures and fonts, and tool files`, `clearing offline
downloads deletes every cache but the shell's and nothing else`, `clearing all data deletes
every cache, database and storage of the origin and unregisters the worker`;
  (`apps/web/tests/offline-plan.test.ts`) `the offline plan lists the converter, every OCR
language and the cut-out's WebAssembly build with their sizes`, `the full web app keeps the
upscale model` (the image editor's Smart Upscale & Enhance, 2.4 MB, beside Remove Background's
  model; owner decision, 2026-12-02), `the full web app keeps the models' code: Smart Upscale &
Enhance runs offline on first use` (the cut-out's and the upscale's chunks and the models
  worker, which no editor's list holds), `the full web app keeps the Image menu and the Crop
flyout that reach Smart Upscale & Enhance` (each loads on use, `MODEL_ENTRIES`), `every module
that imports Smart Upscale & Enhance is one of the entries the plan keeps`, `every package
module the way to Smart Upscale & Enhance loads on use is kept too` (the Crop flyout's press
  gesture, `@gladoffice/ui/press-menu`), `the full web app keeps the bundled AAC encoder: its
code, its Worker and its WebAssembly` (video.md, 4 › The bundled AAC encoder; no editor's
  list holds it), `a PNG or JPEG opens offline in the full web app: the modules its decode loads on use are kept` (the format sniff, the format worker, a PNG's Info reader, the check of a 16-bit picture and an animated PNG's decoder), `the agent's surface, which opens a picture for the AI, is kept too`. Home storage acceptance:
  `Home choices remain usable when browser storage is blocked` (`apps/web/tests/components/home.test.ts`);
  (`apps/web/tests/components/storage-section.test.ts`) `Storage shows the used size, the
breakdown without empty parts and an explanation under each button`, `without the Cache API
Storage shows no breakdown`;
  (`apps/web/tests/components/install-route.test.ts`) `opening Install adds #/install, and
closing it returns to the address it was opened over`, `the #/install address opens Install
over Home, and closing it leaves Home`. Acceptance
  (`e2e/web/install-guide.spec.ts`, Chromium): `the Download button opens the
comparison with the reader's system first`, `without an install prompt the install
buttons show the reader's steps`, `without an install prompt the install buttons show the
reader's steps (Safari emulated)`, `the Install dialog keeps its title and close button
visible while its content scrolls`, `clearing offline downloads keeps a recovery copy`, `clearing all data
removes the recovery copy after the confirmation`, `the full web app downloads every feature with
progress and Cancel`, `the installed app shows the full and light switch`, `the Home
install hint opens the dialog and stays dismissed after a reload`, `the #/install address
opens the Install dialog over Home from a cold load and closing it leaves Home`, `the
Download button is a link to #/install and Back closes the dialog`.

## Focus

An editor frame never takes focus from the shell on its own. Inside its frame an
editor moves focus freely while the frame has focus, while it handles a key or pointer
press of the user, or just after the shell hands focus over (activating its tab). Any other
programmatic focus is ignored, so a menu, the palette or a dialog of the shell stays
open while an editor updates in the background (`apps/web/src/focus-guard.ts`).
The shell hands the focus over only when it is not there already: a click on the open tab
hands nothing over, and neither does a frame's `mounted` when the frame holds the focus. A
busy frame answers a hand-over late, and on GitHub's runner one took the focus from the
name field a double click on the open tab had just opened, so the typed name went into the
document (ci.yml burn-ins, 2026-12-20). Acceptance: `a frame that says mounted with the focus
is not handed it again` (`apps/web/tests/workspace-mounted-focus.test.ts`); E2E `a double
click renames the tab and the page title` (`e2e/web/tab-names.spec.ts`).
Nor does it hand the focus over while it is in one of the shell's open dialogs: the dialog
keeps it. A modal dialog makes the frame inert, and WebKit still takes the focus out of the
dialog for the frame's focus call and leaves it on the page's body: a dropped MIDI file's
Conversion report no longer answered Enter (release suite, WebKit, 2026-12-21). Acceptance:
`a focus in an open shell dialog is not handed to the editor`
(`apps/web/tests/workspace-mounted-focus.test.ts`); E2E `matrix.mid dropped opens without a
focus ring and Tab shows one` (`e2e/web/focus-on-open.spec.ts`).
The open tab's editor takes the focus as it mounts; the first key pressed on a shown
editor reaches it: the shell asks for the focus right after `initialize`, and the editor
takes it before it reports `mounted`, not a round trip later (`apps/web/src/editor-runtime.ts`;
`apps/web/tests/editor-runtime-focus.test.ts` `a focus asked while the editor loads is taken
as it mounts, before mounted`).
A focus the shell hands over shows no focus ring: it is not the user's keyboard focus. The
hand-over focuses with `focusVisible: false`, in an island's frame and to an editor or viewer
mounted in the page alike (`focusWithoutRing` in `apps/web/src/focus-guard.ts`, around the
editor's `EditorHandle.focus`). A browser shows a script's focus as keyboard focus when no
pointer press came first: a file dropped on Home opened the Audio, Music and SVG editors and
the E-book, Comic, Hex, CAD and 3D model viewers with their focus ring round the whole editor
or canvas (2026-11-17). A new frame takes a script's first focus as keyboard focus in Chromium and
WebKit, so the PDF editor's page stage, which keeps the browser's own ring, showed it around
the whole document on open (2026-11-17). The editor still holds the focus, so its shortcuts
work at once, and a focus the user moves with Tab shows its ring as before; the Audio editor,
whose whole editor takes the keys, showed none and now draws an inset ring in its accent.
The shell's confirm dialog focuses the OK of an editor's message or an untitled question the
same way, with `focusVisible: false`: a dropped MIDI file's Conversion report showed a ring on
OK (2026-12-10); Enter still answers it and Tab shows the ring.
Acceptance: `a focus handed over shows no focus ring` and `a focus handed over to an editor in
the page shows no focus ring` (`apps/web/tests/focus-guard.test.ts`), `an editor's message
focuses its OK without a focus ring` (`apps/web/tests/components/dialog-frame.test.ts`);
E2E `e2e/web/focus-on-open.spec.ts`: `<card> opens without a focus ring and Tab shows one`
over Home's create cards, the Other viewers page and Batch convert, `<kind> opens a file
without a focus ring and Tab shows one` over the viewers, `<file> dropped opens without a focus
ring and Tab shows one` over the editors and viewers mounted in the page, `PDF keys work right after opening
without a focus ring` and `PDF Tab back into the page stage shows its ring`.

The editor takes a focus handed over with the selection it holds: a picture selected in Docs
stays selected with its Picture Format tab, even when the focus was in one of that tab's
fields before Save As (full E2E pass, 2026-11-18: the page's selection replaced it and the tab
closed). Acceptance: `Docs focus hand-over keeps the selection the editor holds`
(`apps/docs/tests/native-web-entry.test.ts`); E2E `Docs Picture Format saves rotation flip
alignment wrap and exact sizes` (`e2e/web/docs-picture-tab.spec.ts`).

After a Save or Save As the focus goes back to the editor of the tab it saved when the shell
dialogs and the file picker left it nowhere (on the page's body), as a tab switch hands it
over: the next keys reach the document. Docs and Sheets lost it there (coverage E2E pass,
2026-11-18: Ctrl+Z after Save As undid nothing); a focus still in the editor's frame (its File
button) stays where it is. Firefox gives the focus back to the editor's frame with the page
inside it focused on its body: that is nowhere too, and the editor gets it back (full E2E pass,
2026-11-18). A cancelled Save As does the same. The focus goes back as soon as the user has
chosen (the dialog or the picker closes), not when the save ends: a save in the background
(capture, write, recovery cleanup) took seconds while the keys went to the page's body, and a
Ctrl+Z pressed right after Save As was lost (release E2E, 2026-12-15). A focus still on a
control of the closed dialog is nowhere too. Acceptance: `a Save As that
leaves the focus on the page hands it back to the editor`, `a Save As hands the focus back
before the file is written`, `a Save As whose closed dialog still holds the focus hands it back
to the editor`, `a Save As that leaves the focus on
its frame's own page hands it back to the editor`, `a Save As leaves a focus on a control in
the editor's frame where it is`, `a Save As leaves a focus that is
somewhere else where it is` (`apps/web/tests/workspace-save-as.test.ts`); E2E `after Save As
the focus is back in the document` (`e2e/web/docs-save-as-formats.spec.ts`), `Docs a floating
picture drags to a new place that saves and reopens there, and undo puts it back`
(`e2e/web/docs-picture-select.spec.ts`).

## UI consistency (owner decisions, 2026-11-17)

Phase 1 of the UI consistency work, from the audit of 2026-11-17 (measured data and
screenshots in `../tmp/ui-consistency/`). Phase 2 is listed in TODO.md under Alpha.

- **Three editor families.** Office: Docs, Sheets and PDF (ribbon). Artboard: Design,
  Slides, Website & App and Video (context toolbar, labelled rail). Everything else
  (Image, Audio, Music, Code & Text, the viewers) follows the SVG editor's top toolbar.
  All three share the tokens of `packages/ui/src/tokens.css`, the File row and the rules
  below.
- **Editor dialogs over the whole window** (owner report, 2026-12-07). A full-size dialog
  an editor opens in its frame (the template library, Template library in the editor in
  editors/design.md) shows as the shell's own dialogs do: centred on the editor's frame (a
  frame's dialog reaches no further), its frame's backdrop dimming the editor, and the
  shell dimming everything else, the top bar included, which takes no clicks meanwhile; F6
  stays in an editor's open modal dialog instead of leaving for the top bar. Going Back to
  Home with it open leaves Home undimmed (`wholeWindow` in `@gladoffice/ui/modal` marks the frame `data-editor-modal`;
  `apps/web/src/panels.css`). Acceptance: `marks the frame of a whole-window dialog while
it shows, so the page around it dims` (`packages/ui/tests/modal.test.ts`), `an empty
design's Choose a template opens the library over the whole window`
  (`e2e/web/editor-template-library.spec.ts`).
- **Right to left.** In Arabic and Hebrew an icon that points back, on, or into a closed branch is
  turned round (`mirrors` of `@gladoffice/ui/svelte/Icon.svelte`), rows and menu items start at the
  right (`text-align: start`, never `left`, in the chrome), nested rows are indented from there, and
  the left and right arrow keys follow what is on the screen. An arrow about the document (indent,
  move in a row, merge or insert at a side) follows the document's direction, an arrow about the
  interface (back, on, into a branch, the show's Next) the interface's; the key goes where its arrow
  points (`an arrow about the document follows the document, whatever the interface`, `a closed
group opens with the key its chevron points to`,
  `packages/artboard/src/components/panels/right-to-left.test.ts`; `in a right-to-left interface Left
is next, as its arrow points`, `packages/artboard/src/components/show/tools.test.ts`). A file name on a tab or in a list keeps
  its own direction (`<bdi>`: "2026.docx", not "docx.2026"; `a tab’s file name keeps its own
direction`, `apps/web/tests/components/tab-saving.test.ts`). The text arrows ‹ and › are turned by
  the browser itself and need no rule (`a submenu’s › is turned by the browser alone, never a second
time`). Keys ("Ctrl + ← ↑ → ↓") and the letters inside an icon stay left to right. Acceptance:
  `an icon that points on is turned round right to left` (`packages/ui/tests/icon-mirrors.test.ts`),
  `keys keep their order in a right-to-left language`,
  `the letters inside a ribbon icon are placed from the left in every language`,
  `rows of the chrome start at the side the language starts at`,
  `a document’s printed page keeps its margins in a right-to-left interface`,
  `a slide drawn smaller than it is keeps its place in a right-to-left interface`
  (`packages/ui/tests/right-to-left-css.test.ts`),
  `code runs left to right in every language, prose follows the interface`
  (`apps/code/tests/mount.test.ts`),
  `left and right change places right to left, the rows keep their order`
  (`packages/ui/tests/color-palette.test.ts`).
- **One UI font.** Every editor's chrome, the shell bar, the File row and tooltips use
  `var(--font-ui)`; no editor names its own stack ('Segoe UI' first, Inter first or Arial
  first). Form controls take `font: inherit`, so none falls back to the browser's Arial.
  Document content keeps its own fonts. `--font-ui` is Inter, then the system stack
  (`system-ui`, -apple-system, Segoe UI, Roboto, Noto Sans…): Inter covers Latin, Latin
  Extended, Vietnamese, Cyrillic and Greek, and every other script (CJK, Arabic, Hebrew,
  Devanagari, Thai…) falls back to the system fonts. Code, paths, formulas and other
  monospaced chrome text use `--font-mono`: JetBrains Mono for Latin, then `ui-monospace`,
  SFMono-Regular, Menlo, Consolas, `monospace`; no chrome names a monospace stack of its own.
  Both fonts ship with the app (owner decision, 2026-12-19): the upright variable WOFF2
  slices of the hosted families (`packages/fonts/hosted/inter`, `jetbrainsmono`), copied
  to `packages/ui/src/fonts/` and registered by `packages/ui/src/fonts/ui.css`, which the
  app's page (`main.ts`) and `editor.html` (`editor-runtime.ts`) import, not `tokens.css`,
  whose chunk every editor's first open counts: Inter's five slices (weights 100–900) and JetBrains Mono's Latin one
  (100–800), each with its unicode-range, so a page fetches only the slices its text needs,
  and `font-display: swap`. They are files of the app's own origin, precached with the
  shell, so the UI looks the same offline and on any device, and no request goes to the
  font site for them. The app's page and `editor.html` preload Inter's Latin slice (one
  `<link rel="preload" as="font" crossorigin>` the build adds with the hashed name), so the
  UI paints in Inter from the first frame instead of switching fonts (owner decision,
  2026-12-19; `node tools/check-web-build.mjs`). There is no italic face: chrome has no
  italic text of its own (the few italic spots, such as Docs' Italic button, draw a
  synthesized oblique). The style, Help and docs sites import `ui.css` after `tokens.css`
  and serve the same files from their own origin; the static pages (About, Privacy,
  Connector, Licences) inline their CSS and allow only `font-src data:`, so they do without
  and draw `--font-ui` with the system fonts after Inter. Acceptance
  (`packages/ui/tests/ui-consistency.test.ts`): `the UI fonts ship with the app: Inter and
JetBrains Mono before the system stacks`, `app chrome names no monospace stack of its own
but --font-mono`; (`apps/web/tests/site-meta.test.ts`) `the app page and editor.html preload
the Inter Latin slice, once, before their CSS`.
- **Neutral greys.** Dark chrome is the suite's neutral grey (`--surface` #1e1e1e,
  `--surface-subtle` #2a2a2a, `--border` #3a3a3a), never a blue-grey slate. The artboard
  editor's theme (`packages/artboard/src/theme.css`) points its surface and ink scale at
  the shared tokens in both themes; light borders likewise.
- **The document canvas is always light.** The Docs page, Sheets cells, Slides, Design,
  Website & App and Video pages and the PDF page look the same in both themes, like Word:
  only the interface around them goes dark. Document content never reads chrome tokens.
- **One focus ring.** A control focused from the keyboard shows a 2 px solid
  `var(--accent)` outline, offset 2 px: one shared `:focus-visible` rule in the base layer
  of `tokens.css`, which components do not redefine. Each editor and viewer sets
  `--accent` (and `--accent-dark`) to its kind colour on its root. A full-bleed surface
  that takes the keys (the PDF page stage, the Audio editor) draws the same ring inset.
- **The File button is the kind colour** at rest and on hover, in both themes, in every
  editor and viewer. No editor's blanket `button` or `button:hover` rule may reach the
  shared File trigger or the quick-access buttons; `file-menu.css` states the trigger's
  colours with a doubled class so a single-class blanket rule cannot win.
- **Primary buttons** in dialogs (OK, Apply, Export, Convert, Save) are filled with the
  kind colour (`--accent`, text `--on-accent` or `--surface`), never black, blue or green
  of their own. The shell's dialogs that serve one tab (Save as type, the "ready to save"
  Save file prompt, the unsaved-changes Close question) take that tab's kind colour, the colour of its Home card; the others
  keep the shell accent.
- **Form controls** (`packages/ui/src/form-controls.css`, opted into with the
  `gladoffice-form` class on a container): the UI font (`font-family: inherit`) at 13 px
  (`--text-md`); text, number and search fields
  28 px (`--control-height`), 1 px `--border-strong`, `--radius-md`,
  on `--surface` (a select is the shared Select, which brings the same closed look:
  Selects are our own); number fields show no spin buttons; a range has a CSS track and a thumb in
  `--accent`; a radio is drawn in CSS, its dot and the dialogs' × in system colours in
  high contrast (`high contrast shows which radio is chosen and the dialog close button`); a
  checkbox stays native with `accent-color: var(--accent)`. Every rule has zero specificity, so a component's own
  styles win. Following the owner's native-controls rule (2026-11-17), only controls
  confirmed or very likely to look different across Chromium, WebKit and WebKitGTK are
  restyled; the rest stay native.
- **Units inside number fields** (owner decisions, 2026-12-05, revised 2026-12-07: the
  2026-12-07 rule supersedes "every numeric field"). A field shows its unit for an angle
  (°), a percentage (%), a time (s, ms), a multiplier (×, a line height of 1.25), a length in
  a dialog or a property panel (pt, cm, mm, in, px) and the font size everywhere (pt in
  Docs, Sheets and Slides, px in Design, Website & App, Video, SVG Vector and Image, so it
  always says which). It shows none for a plain length in a narrow toolbar (a line width, a
  corner radius, a border width, Image's options bar sizes) and for the position and size
  fields of a canvas that is px only (X, Y, W and H in Design, Website & App, Video and SVG
  Vector; a video keyframe's X and Y); a deck's X, Y, W and H keep px beside its pt text. Docs' ribbon
  lengths keep their unit, which follows the measurement-unit preference. The unit is
  written inside the field at its end (the right in left-to-right languages) in
  `--text-secondary`; it takes no pointer, is not selectable and typing never changes it. It
  is the field's accessible description (`aria-describedby` on the unit). A letter unit
  keeps a space's width from the number (12 px, 2.5 cm, 300 ms) and °, % and × sit against
  it (90°, 50%, 1.5×), in the field (the room `UnitBox` keeps before the unit) and wherever a
  value is written with its unit in text. The symbols are the same in every UI language and
  are never translated: pt, px, cm, mm, in, pi, em, °, %, s, ms, × (a label that only
  repeated the unit, such as "Size (pt)", drops it). The one exception is Docs' characters
  and lines (decision 2026-12-10): `ch` and `line` in every language but Chinese,
  Japanese and Korean, which show the words Word's Paragraph dialog uses there (the
  character and line words of Simplified and Traditional Chinese, Japanese and Korean); one
  table holds them (`CJK_LABELS` and `unitLabel` in `packages/ui/src/units.ts`), so a
  change of wording is one line, and every one of them parses when typed
  (docs-format-dialogs-ui.md, Indents in characters, spacing in lines). Typing a
  value with a unit converts it to the field's unit, with or without a space: `16px`,
  `12 px`, `0.5cm`, `12pt`, `12` with the Chinese point word, `1in`, `2,5 cm`,
  and the localized unit words a user may type (Chinese, Japanese, Korean, Russian, Hebrew,
  Arabic, Hindi, Thai and the others the dictionaries used, listed in `units.ts`); a unit that
  cannot convert (`em` into a pt field) leaves the value as it was. Where the shared box and
  parser do not fit an editor's first-open budget (quality.md, Budgets), the field keeps a
  lighter form: Docs' ribbon font size draws its unit with the box loaded just after the first
  paint and reads another unit than pt with the parser loaded with the focus; SVG
  Vector's Properties and colour picker keep their own field with the unit written at its end
  (`property-suffix`, px unless another; X, Y, W and H convert px without writing it) and load
  the parser when a field takes the focus. In both, a bare number applies at once; only a value
  with a unit committed before the parser is there waits for it, shown as typed, and then
  applies, unless the document (another field's value too) or the selection changed, Escape was pressed or (in Docs, whose
  size applies on Enter only) the field was left meanwhile; a save in that moment does not have
  it yet, and the document is unsaved again once it applies. Where the parser cannot load, the
  field goes back to its value (`a value typed with a unit before the parser is there applies
once it is`, `PropertiesPanel.units-cold.test.ts`; `a size typed in another unit before the
parser is there applies once it is`, `apps/docs/tests/svelte-font-group.test.ts`). SVG Vector's
  timeline fields stay number fields that take a bare number (typed units there are Beta); the status bar's zoom field keeps its % while edited and takes a number with or
  without %, never another unit. A slider field whose typing ends unreadable (`12em`) goes back
  to its value from before the typing; a field whose change rewrites the file (PDF annotation
  opacity) applies once the typing or the drag is done. Each editor keeps its
  domain unit: Docs, Sheets, Slides (the deck) and PDF use pt; Design, Website & App, Video,
  SVG Vector and Image use px. Slides stores px and shows font sizes and paragraph spacing in
  pt (px / 2, `packages/artboard/src/utils/fontSteps.ts`).
  Docs' length fields follow its measurement-unit preference. A typed number may be in ASCII,
  full-width, Arabic-Indic, Persian, Devanagari or Thai digits, with a point, a comma, their
  full-width forms or the Arabic decimal mark (U+066B) before the decimals. A comma before exactly
  three digits at the number's end (`1,920`; `1,920.5`) groups thousands instead where the Region
  groups with a comma, and `0,500` stays a half everywhere (decision 2026-12-30; `a comma before three
digits groups thousands in a field where the Region groups with a comma`,
  `packages/platform/tests/region.test.ts`); one reader
  (`typedNumber`, `@gladoffice/platform/digits`) serves the unit parser, the status bar's zoom and
  the page and preview-size fields, and typed dates share its digits. Acceptance:
  `full-width, Arabic-Indic and Persian digits and decimal marks read as numbers`
  (`packages/ui/tests/units.test.ts`). The reader takes scientific notation too, `1e-2`, as a
  number field does: `scientific notation is a number, as a number field took it (PDF
Measure)`. PDF Measure's m and ft fields show four places, more for a tiny length, never 0
  for one that is not. One helper parses, converts
  and formats (`@gladoffice/ui/units`), and one box draws the unit (`UnitBox.svelte`; the
  number field with a unit, `UnitField.svelte`; `SliderField` and `EditableMenuSelect` use the
  box). The arrows step a field with a unit: ArrowUp and ArrowDown add or take one step and
  apply it, as a number field's arrows do; an editable size box (`EditableMenuSelect`) does
  so when given a `step` (Sheets' Format Cells size, 1 pt; owner rule, 2026-12-05), each step
  a commit that its own check may refuse (a size past 409 pt stays as it was). Acceptance:
  `an editable size box with a step steps its value with the arrows`
  (`apps/sheets/tests/editable-menu-select.test.ts`). Audio's fields in s, ms or % (a
  compressor's and a limiter's Attack and Release in ms, ducking's Attack and Release,
  Crossfade's Length, Remove silence's Minimum length and Echo's Delay in s, Speed, Reverb's
  Room size, Damping and Mix and Echo's Decay in %, De-click's Longest click in ms) are
  `UnitField`s; dB, Hz and the like are no units of this list and stay in their labels,
  and 3D's Rotation, a spotlight's Angle and a camera's Field of view show ° in their number
  field (its `unit`); none of their labels names the unit (owner rule, 2026-12-05). Acceptance:
  `audio: the fields with a unit show s, ms or % inside, never in their label`
  (`apps/audio/tests/effects-more.test.ts`), `3D: rotation, spot angle and field of view show °
inside, never in their label` (`apps/scene3d/tests/properties.test.ts`).
  Acceptance (`packages/ui/tests/units.test.ts`, `packages/ui/tests/unit-field.test.ts`):
  `a typed value with a unit converts to the field unit`, `localized unit words convert`,
  `a unit that cannot convert is refused`, `the unit sits inside the field, muted, and
describes it`, `a letter unit keeps a space from the number; °, % and × sit against it`
  (drawn, `e2e/web/unit-gap.spec.ts`);
  `artboard: a design's X, Y, W and H show no unit, a deck's show px`; per editor, `<editor>: the font size field shows its unit` (Docs, Sheets,
  SVG Vector, PDF), `artboard: the font size field shows pt in a deck and px in a design`
  (`packages/artboard/src/components/toolbar/text-format.test.ts`) and `image: the text
tool's font size shows px` (`packages/image-editor/tests/units.test.ts`).
- **When a typed value applies** (2026-12-22): a number field (`UnitField`, `SliderField`,
  `EditableMenuSelect`, the artboard's `typedUnit` fields, SVG Vector's number field) applies
  what was typed once, to the object it was typed for, on Enter, an arrow step, a press
  outside the field or the focus leaving it. The press counts as it starts: the field is left
  in the capture phase of `pointerdown`, before a canvas selects the next object or a popover
  closes and removes the field (the browser's own blur comes later, and Firefox and WebKit
  fire none for a removed field). A press on a part of the control itself (the slider, the
  caret and its list) is no press outside. Escape drops the typed text and does nothing else; the next Escape
  closes the popover or dialog around the field (a slider field, whose value is already live,
  keeps it). In SVG Vector an arrow step waits in the field like typed text, so several steps
  are one undo step, applied and dropped in the same ways (`a stepped value applies to its
layer before a press selects another`, `Escape drops a typed or stepped value and keeps the
selection`, `PropertiesPanel.multi.test.ts`). A field that previews its value live (`oninput`) goes back to the value from
  before the typing on Escape and when it is left empty or unreadable (`a live field goes back
to its value from before the typing`); such fields change a dialog's draft or a tool's
  setting, never the document, so typing adds no undo step. A field previews live only where
  nothing else in the dialog follows from its value: going back restores one value, not what
  others took from it. So Docs' lengths apply when they are left, Paper size's alone while
  typing (its errors and OK follow), and a refused `2em` changes nothing: no other length, and
  no paragraph of a mixed selection (`a refused length leaves the indents of mixed paragraphs as
they were`, `a refused length moves no other length of the Multilevel dialog`, `a live length
left unreadable goes back to its value from before the typing`). Typing the shown value again
  still counts as a choice for a mixed selection. A field of the artboard that may be empty (a
  keyframe's properties, Advance after) goes back to empty after text that is no value, once it
  was emptied (`text that is no value goes back to what an emptied field was left with`,
  `typed-unit.test.ts`). When the object changes in another way while text waits (an undo, an AI edit),
  the text is dropped, never applied to the new object: a field of a selection names it
  (`target`). A field marks waiting text with `markTyped`
  (`@gladoffice/ui/popover-dismiss`), whose press listener is the one place that leaves it.
  Text fields that apply when they are left (a PDF note's author and contents, a form field's
  properties) mark theirs too (2026-12-30); Escape does not drop it there. Sheets' chart Format
  pane needs none: it stays with the chart it was opened for.
  Docs' ribbon font name and size apply on Enter only. Acceptance
  (`packages/ui/tests/unit-field.test.ts`): `a press outside applies the typed value before
the press selects something else`, `a popover that closes on the press applies the value
first`, `Escape drops the typed value before it closes a popover around the field`, `a value
typed for one target is dropped when another takes its place without a press`; in the editors,
  in all three engines, `e2e/web/typed-fields.spec.ts`.
- **Selects are our own** (owner decision, 2026-12-05, after the native-controls audit: the
  native list is drawn by the system, a GTK menu window as wide as the longest label and as
  tall as the list in WebKitGTK, and an option's text never wraps; the AI settings' "Copy the
  prompt to my own AI tool (connected to GladOffice through MCP)", since shortened, made it wider than a phone).
  Every select is the shared `Select` (`packages/ui/src/svelte/Select.svelte`), built on the
  suite's one list, `MenuSelect` (`packages/ui/src/svelte/MenuSelect.svelte`), which the
  ribbons and the Convert and Save As format menus use directly. `Select` behaves as a bound
  native select, so a conversion changes the markup only: `bind:value` with string or number
  values (an undefined binding takes the first enabled option; a value that is no option shows
  and submits nothing and stays in the binding); `options` (value, label, `disabled`,
  `group`; options may share a value, the first of them is shown); `disabled` (no list,
  nothing submitted); a `name` sent with a form as a hidden field while an enabled option holds
  the value and the select is enabled; every other attribute (`id`, `class`, `title`, `style`,
  `aria-*`, `data-*`, focus and key listeners) on the trigger; `label`, `labelledby`,
  `aria-label`, `aria-labelledby` or a `<label for>` for its name (the list's too);
  `bind:this` gives `focus()`. A pick sets the binding, the trigger's `value` (the chosen
  value as text) and the form field, then fires `input` and `change` on the trigger
  (`oninput`, `onchange`), bubbling and composed (they leave a shadow root), before Svelte
  redraws, so a pick that removes the select still reaches the form; after the listeners the
  trigger and the form field follow the binding as they left it (a listener that sets it back
  sends that value, as a native select does). A pick-to-run select (`action`: insert a style,
  add a piece) fires the events with the picked value, also for the value it shows, and keeps
  showing the value it is given, so the same choice runs again; the code never writes the
  value back on the element. A row picked after the options changed is checked by its typed
  value (a row `1` replaced by `"1"` is no pick), and the focused row keeps the focus while
  rows or groups before it come and go (rows are keyed by their group and their value with its
  type), or, when it goes or becomes disabled, passes it to the nearest row that stays and is
  enabled, by the old order (next, then previous), else the trigger. `isEditableTarget` counts the trigger (`[role="combobox"]`) as a select; in Design, Slides, Video, Website, Image, SVG Vector and 3D model Undo and Redo act there all the same (`isUndoOnSelect`), as the focus stays on it after a pick (`Ctrl+Z and Ctrl+Y act with the focus on a Select, whose other keys stay its own`). Options or `disabled` changed while the list
  is open are honoured: the list follows, a removed or disabled row is no pick, and a disabled
  select closes its list. The one difference: when the chosen option is removed, a native
  select falls back to its first enabled option on screen and in the form while its binding
  keeps the removed value; `Select` shows and submits nothing. It is the ARIA select pattern: a `combobox` trigger with `aria-haspopup`,
  `aria-expanded` and `aria-controls`, a `listbox` of `option`s (a group is a labelled
  `group`); a list opened by a pointer scrolls to the chosen row, the focus staying on the
  trigger (`Select › a list opened by a pointer scrolls to the chosen row (the Calendar year
list)`); ArrowDown or ArrowUp on the trigger opens the list at the chosen row, typing
  letters opens it at the first match and jumps to the next match while open (each opening
  starts a new search), arrows, Home,
  End and Page Up/Down (ten rows, or on to the next enabled row) move over the enabled rows,
  Enter or Space picks, Escape closes, Tab closes and moves on; after a pick by key or pointer
  the focus is on the trigger. The list is fixed to its trigger, at least as wide as it and at
  most the window, or the `contain: strict` editor pane that holds it, less the menu margin
  (also when either narrows while it is open, and it follows its trigger when only the pane
  resizes, also across a shadow root), kept
  inside the window (Menus stay in the window, `dropdownOf`), and scrolls when long; a long row wraps;
  rows are 44 px under a coarse pointer. The closed look is the shared closed select
  (`@gladoffice/ui/menu-select.css`, zero specificity, light and dark tokens), which `Select`
  puts into its own document or shadow root (the AI settings panel) once, so it needs no
  stylesheet import and no `gladoffice-form` container. A field an editor shows at its
  opening (a ribbon or toolbar field, an always-open panel) is `LazySelect`
  (`packages/ui/src/svelte/LazySelect.svelte`), so the opening never waits for the list code
  (first-open budgets): it draws the closed Select at once with the same markup, in the
  closed look of its own small sheet (`menu-select-closed.css`, which `menu-select.css`
  imports), and loads `Select` while the page is idle (the kind lists it in
  `likelyAfterOpen`; the shell precaches it too, so a field works offline in every editor) or
  at the field's first focus, press or key; then `Select` takes its
  place and the focus stays on it. Before that, a press, Enter, Space, an arrow or Alt+Down
  only asks for the list (the field takes the focus and shows it as expanded, so a popover
  leaves Escape to it); the list opens once `Select` is in if the field still has the focus;
  Escape or a second press takes the request back; typed letters and other keys are not
  replayed and reach the page uncancelled (coordinator decision, 2026-12-07: an emulation of
  the open list before it exists kept missing cases). While a press is down on the drawn
  field `Select` waits, so the browser's own click (none after a scroll) reaches it.
  Like a native select, a `Select` takes the focus when its list opens (WebKit leaves it
  outside a clicked button) and closes the list when the focus goes elsewhere, also inside a
  shadow root. Focus that moves to an element around the Select (a dialog) is not elsewhere:
  Safari focuses no clicked option but the nearest focusable element around it, and the list
  must stay for the click to land. Ribbon menus (`MenuSelect` without `combobox`) keep the document's focus.
  Options may carry `lang` for a label in another language (a language named in its own
  words). Tests: `Select › takes the focus when its list opens (WebKit leaves it outside a
clicked button), so Escape closes the list and only it`, `Select › closes its list when the
focus goes elsewhere (a dialog opened by a shortcut), as a native select`, `Select › closes
its list when the focus moves to another field of its shadow root (AI settings)`, `Select ›
keeps its list when a press moves the focus to the dialog around it (Safari)`,
  `LazySelect before Select is in › waits for a held press: its click on the drawn field opens
the Select`, `… › opens nothing for a held press that became a scroll`, `… › leaves letters,
modified keys and Escape on a closed field to the page, uncancelled`, `… › opens nothing
and takes no focus once the user has gone on to another field`. The Home recent sort, the image
  editor's Layers blend mode and the SVG editor's Properties and Effects fields are `LazySelect`s
  too (2026-12-07); where one breaks a budget, other opening code moves to a later tier, never a
  raise (AGENTS.md, pitfall 9). Its props, binding and events are
  `Select`'s (the parity table runs on it too; `LazySelect › opens the list of a click given
before Select was in, with focus on the field`). A list is not virtualised until a
  measured list needs it. Tests: the parity table `Select parity with a native select`
  (`packages/ui/tests/select-parity.test.ts`: each row runs on a bound native select and on
  `Select`), `Select › picks with the keys a select has and skips disabled rows`, `Select ›
Page keys reach the next enabled row however far it is`, `Select › an open list follows its
options: a removed or disabled row is no pick`, `Select › a pick fires its events across a
shadow root`, `Select › a stale row whose value changed type is no pick`, `Select › the
focused row keeps the focus while other rows come and go`, `Select › an action select runs
each pick and keeps showing the value it is given`, `Select › every other attribute a select
carried goes on the trigger; aria-label names it`, `Select › focus() focuses the trigger, as on
a select`, `Select › a change listener that sets the binding back leaves the form at that
value` (parity table), `Select › the focused row keeps the focus when a group before it goes`,
  `Select › each opening starts a new type-ahead search`, `Select › a row keeps the focus when an
equal-looking value of another type goes in another group`, `Select › a removed focused row
passes the focus to the next enabled row, else the previous one`, `Select › a removed focused row
passes the focus to the nearest row that stays, in the old order`, `Select › a focused row that
becomes disabled passes the focus on, as a removed one does`, `Select › a focused row stays
focused when the plain runs around a removed group join`, `Menus stay in the window › dropdownOf
finds its pane across a shadow root (the AI settings)`, `Select › the trigger's value
follows a change listener that sets the binding back`, `Select › an action select runs a pick
of the value it shows too`, `Menus stay in the window › dropdownOf follows its trigger when only
the pane it opens in resizes`, `editable-target › the shared Select counts as a select: its trigger takes typed
letters`, `Select › a pointer pick leaves the focus on
the trigger, as a native select does`, `Select › brings its look into a shadow root and names
itself by labelledby`,
  `MenuSelect › a long row wraps inside the window`, `provider-settings › the provider menu is
the shared Select`, `narrow-shell-dialogs › Shell phone AI settings apply and forget a
custom provider`.
- **Dates are a shared field** (owner decisions, 2026-12-05: native date, time and month inputs
  look and work differently in Chromium, WebKit and WebKitGTK, where no calendar opens). A date
  is the shared `DateField` (`packages/ui/src/svelte/DateField.svelte`): a text field that
  shows and reads the date in the interface language's order (`Intl.DateTimeFormat`
  `formatToParts`, Gregorian, a four-digit year in the language's own digits, which are read
  too; a date
  typed as digits only reads two for the day and the month and the rest as the year, in the
  language's order, as a phone's number keyboard has no separator), takes and gives an ISO
  `YYYY-MM-DD` value for the years 1 to 9999 (counted as calendar days, so no time zone's
  skipped day and no year below 100 moves it; a text that is no date gives the last one back), and a button that opens
  a month grid kept in the window (`dropdownOf`). The grid is an ARIA grid: arrows move a day
  or a week (mirrored right to left), Page Up and Page Down a month (with Shift a year), Home
  and End the week's first and last day, Enter or Space picks, Escape closes the grid but not
  the dialog around it, and focus goes back to the button; leaving the grid (Tab, Shift+Tab back to the button, a
  click on the text field or elsewhere) closes it; days before year 1 or after 9999 in the first
  or last month's grid are blank and no move reaches them; the week starts on the language's
  first day (`Intl.Locale` week info, Monday when unknown). The date helpers are
  `@gladoffice/i18n/calendar`, shared with the Calendar viewer's month view. Our own, not a
  library: bits-ui's DatePicker with `@internationalized/date` measured 244 KB (58 KB gzip)
  in a minified build against 14 KB (5 KB gzip) for `DateField` with its helpers and the
  shared menu positioning; the owner asked for no wholesale library and Intl instead of a
  date library. A time field is written the same way when the first one is needed; none
  exists. Tests: `DateField › parses a typed date in the language's order`, `DateField › the
month grid moves with the arrow and page keys`, `DateField › keeps a year before 100 in its
own century in the field and the grid`, `DateField › leaving the grid with Tab closes it, so a
later Escape reaches the dialog`, `DateField › a day past 9999 or before year 1 cannot be picked or
reached`, `DateField › moving back to the field or the calendar button closes the grid`,
  `calendar › writes and reads a date in the language's
order`, `calendar › reads a date typed as digits only, in the language's order`, `calendar ›
a month's grid has every day once in any time zone`.
- **Colours are the shared picker; no browser dialogs** (owner decisions, 2026-12-05): a
  native `type="color"` input opens a separate GTK colour dialog in WebKitGTK, so colours are
  the shared `ColorDropdown` or `ColorPicker`. A colour field is `ColorDropdown`'s well: its
  palette's More Colors opens our own colour square and hex field in the panel; a field with a
  live preview picks as the colour moves, one without (`live={false}`) shows it in the well and
  picks once when the palette closes, one undo step, as the native input's `change` did; the
  palette's strings are its own, every language in `packages/ui/src/strings-color-picker.ts`, the
  Office swatches' names (tooltip and accessible name) too, in the words of Docs' ribbon palette
  (`the swatches are named in the page's language`, `packages/ui/tests/color-dropdown.test.ts`;
  `the shared palette names its swatches as the ribbon does, in every language`,
  `apps/docs/tests/ribbon-color-names.test.ts`).
  A palette that closes on every pick (Docs' ribbon palette) gets an Apply button under the
  square, and the colour waits for it. Escape closes the palette before a popover around the
  field (`Escape closes the palette before a popover around the field`), and the keyboard
  leaving a palette that holds a colour closes it and picks the colour, so it goes to what it was chosen for
  (`a held colour is picked when the keyboard leaves the open palette`,
  `packages/ui/tests/color-dropdown.test.ts`). The palette loads on the field's first open, and the
  square on More Colors' first press, so a field costs only its well when an editor opens.
  A first open still loading is given up by Escape, a press elsewhere or the well again, so a
  slow palette never opens after the user moved on; one that failed to load is asked for again by
  the next press (`a palette that failed to load is asked for again by the next press`,
  `color-dropdown-offline.test.ts`); a field given a CSS colour that is not
  `#rrggbb` (SVG's `rgba()` project background) shows it opaque in the palette (`a palette
still loading when the user pressed Escape or clicked away does not open`,
  `color-dropdown-slow.test.ts`; `a value given as CSS rgba() shows as that colour in the
palette, not black`).
  Tests: `ColorPicker keyboard grid › More Colors opens our own colour square and hex field,
never a native picker`, `ColorDropdown colour field › without live, More Colors shows in the well
and picks once when the palette closes`. `alert`, `window.confirm` and `window.prompt` are
  an unlocalised overlay in WebKitGTK and broken in the desktop app's main frame, so messages
  are the shared toast or notice and questions the shell's confirm dialog. An editor asks through
  the platform's `dialogs` (`confirm`, and `alert` with only an OK button), which the shell backs
  with that dialog (`setDialogHost`); an editor frame sends the question to the shell (`confirm`,
  answered by `confirmed`), so the browser's dialog is never reached, in the desktop app either.
  A newer question replaces the one shown (answering it no); a message waits until the shell's
  file dialog shown closes (a question or message, Save As, Close, the save click, the
  bridge prompt: `dialogs.svelte.ts`), so two MusicXML imports with reports show both.
  Settings and the shell's other modals are not in that queue.
  Tests: `platform › asks the registered dialog host, never the browser`, `editor-file-bridge ›
a frame's question is the shell's dialog: the answer comes back, a closed frame says no`,
  `an editor's message waits for the dialog shown, so two reports show one after the other`
  (`apps/web/tests/save-gesture.test.ts`). File inputs stay
  native: each is hidden behind our own button and opens the system's file dialog.
- **The check.** `bun run check:native-controls` (`tools/check-native-controls.mjs`, in CI and
  in `test:affected`) refuses, in `.svelte`, `.ts` and `.tsx` files, a `<select>` (markup,
  JSX or an HTML string) or `createElement('select')`, counted as a `listbox` (its own kind and
  plan) when it has a `multiple` or `size` attribute; an `<input>` whose `type` attribute (in
  any case; not `data-type`) is date, time, datetime-local, month, week or color, or such a
  `.type = '…'`; and `alert(…)`,
  `window.confirm(…)` and `window.prompt(…)` (also through `globalThis`, `self` and `?.`; a
  bare `confirm(…)` is usually our own function and is not read). A tag is read to its real
  end, past the `>` of a Svelte expression. Svelte markup, and each tag found in code, is read by
  Svelte's own parser (`svelte/compiler` `parse`), so attributes are what Svelte reads (text
  inside a value, `title="set type=color"`, is none) and HTML comments are none; JS comments in
  scripts and code are skipped, but `//` inside a string is no comment; a dialog in a markup
  expression (a handler) counts; a tag Svelte cannot read alone (typed TSX) is read plainly.
  The check is a ratchet, not a proof: a computed tag name or type, an alias of a dialog or
  markup inside `{@html}` is not seen (the tool's header lists its limits). Files still to convert are listed in
  `tools/native-controls-pending.json` with a count per kind; the list only shrinks: a file
  with more than its count fails, a count above what the file holds fails until it is lowered,
  and an entry or a kind added or raised against the list at the merge base with `next` (the
  parent commit on `next` itself; in CI the base the workflow computed, `NATIVE_CONTROLS_BASE`, the
  only one then; `none` on the repository's first push, when nothing is compared) fails, each
  kind on its own. With no merge base (a shallow clone, no `next`) the check fails and says
  how to fetch it, never comparing the list with itself; a merge base without the list means
  the change brings it. It is empty before Alpha. Document content stays native for good, in
  the check's own `NATIVE` list with its reason (owner decision, 2026-12-07): the PDF's combo
  and list form fields (they lie transparent over the page picture and show their text only
  while focused) and a design's form select on the canvas (the exported site writes it
  native). Tests: `check-native-controls › document content on the native list stays native,
one control more fails`, `check-native-controls › a
native select, date input or colour input fails`, `check-native-controls › a Svelte
expression with > in the tag does not hide its type`, `check-native-controls › a control
built in code fails too`, `check-native-controls › a browser dialog fails, our own confirm
function does not`, `check-native-controls › a second control in a pending file fails`,
  `check-native-controls › the list may not grow against the base branch`,
  `check-native-controls › only the type attribute counts, in any case, whatever comments look
like`, `check-native-controls › a multiple-choice list is a listbox, a kind of its own`,
  `check-native-controls › text inside an attribute value is not an attribute`,
  `check-native-controls › markup is read as Svelte reads it`, `check-native-controls › a browser
dialog in a markup expression fails too`, `check-native-controls › a tag Svelte cannot read
alone (typed TSX) is still read`, `check-native-controls › a first push has no base: the growth
rule is skipped with a note`, `check-native-controls › a base
the workflow names is the only one used`,
  `check-native-controls › each kind is compared on its own: a listbox may not become a second
select`, `check-native-controls › the base is the list at the real merge base with next`,
  `check-native-controls › with no merge base the check fails closed, never comparing the list
with itself`, `check-native-controls › a merge base without the list: this change brings it,
so nothing can have grown`, `check-native-controls › on next itself the base is the parent
commit`, `check-native-controls › without a list to compare with, the check fails rather than
skip the rule`. In the built app, every editor and viewer opens with none in its chrome, and
  Save As's dialog holds none (E2E `ui-consistency.spec.ts`: `<tile>: no native select, date,
time or colour field in its chrome`). Offline, the shared `Select` and the editors' toast are
  in the shell's precache, and each kind's offline list holds its colour palette and the
  dialogs and panels with a shared field that it loads on use (`kind-build-rules.ts`), so an
  editor fetched once shows them offline.
- **Menus** (dropdowns, context menus, popovers): radius 8, padding 4, 29 px rows
  (`7px 10px`, radius 5), `--shadow-menu`, 1 px `--border`, so the edge shows in dark too;
  hover is the neutral `--hover`, never a tint of the accent.
- **Dialogs**: `--radius-lg` and a 1 px `--border`.
- **Secondary text** (`--text-secondary`, `--text-tertiary`, `--text-muted`, `--text-dim` and
  their `--color-text-*` names) reaches 4.5:1 on every chrome surface up to the hover fills in
  both themes (light #606366 and #646970, dark #acacac; the UI sweep of 2026-11-17 measured
  3.0-3.3:1), and no editor uses a grey of its own for text or dims secondary text further with
  `opacity` (the Docs and Sheets status message did; the UI sweep of 2026-11-18 measured 4.2:1).
- **Selected rows** (active layer, current history step, checked tool) fill with
  `--bg-selected`, a token visibly darker than `--hover` in both themes.

- **One dialog frame** (phase 2, owner 2026-11-17; `packages/ui/src/dialog-frame.css`).
  Every editor's dialogs share one frame: `--surface` with a 1 px `--border`, `--radius-lg`,
  `--shadow-modal-strong`, 20 px padding, at most the window less 16 px on each side. The
  title bar is one row: the title at the start (15 px, `--text-lg`, weight 600) and a
  28 px close button (×, drawn in CSS, 16 px glyph, `data-close`, so the dialog's first focus
  goes to its first real control; named Close in every editor, Audio and Music included, and reachable with Tab) at the end, 16 px above the body. The
  actions sit at the bottom end, 8 px apart, 20 px below the body: secondary actions first
  and the primary (filled with the kind colour, `--accent`) last, so it is at the end edge
  in both directions; each button 32 px tall, radius `--radius-md`. A dialog takes the frame
  with the classes `gladoffice-dialog`, `-dialog-header`, `-dialog-title`, `-dialog-close`,
  `-dialog-actions` and `-dialog-primary` (zero specificity, like the form controls). The
  shell loads the stylesheet for itself and every editor mounted in the page; Docs, Sheets
  and PDF inline it into their frame's stylesheet; the artboard island, whose first-open
  CSS has a byte budget, states the same values in its own dialog styles: `Modal.svelte` for
  every artboard dialog and the choice dialog (`ChoiceDialog.svelte`), whose close is the editor's 28 px
  icon button so the first-open CSS does not grow (`the artboard modal states the shared
dialog frame` and the other tests in `packages/artboard/src/components/ui/Modal-frame.test.ts`;
  `e2e/web/dialog-frame-artboard.spec.ts`), the × in a system colour in high contrast included.
  The shell's dialogs (Close, Save,
  confirm, the bridge question, Save as type, Install, App updates) take
  the whole frame; the command palette, the template gallery, SVG assets and the music
  library take its box and close button and keep their own size and edge-to-edge body;
  Remove background (`packages/cutout`) takes the whole frame in every host. The shell's
  element defaults (`button` font and colour, `h2`) leave the frame's buttons and title
  alone, so its zero-specificity values apply.
- **One tooltip look and timing** (phase 2, quick version). Every tooltip the suite draws
  itself (the ScreenTip, Home's card tooltips) takes the `--tooltip-*` tokens (font, radius, width)
  and the shared colours: the UI font at 12 px, `--surface` with a 1 px `--border-strong`,
  `--radius-md`, `--shadow-menu`, at most 280 px wide; and one timing, `TOOLTIP_DELAY_MS` 500 ms to show and 100 ms to reshow while
  warm (`packages/ui/src/tooltip-timing.ts`). A native `title` tooltip is drawn by the
  browser and keeps its own look and delay.

Acceptance:

- `the dialog frame carries zero specificity and the shared values`, `a dialog's close button
never takes the dialog's first focus` and `tooltips take one look and one timing` (`packages/ui/tests/ui-consistency.test.ts`); `<editor>: <dialog>
uses the shared dialog frame` (`e2e/web/ui-consistency.spec.ts`; the shell's in
  `e2e/web/dialog-frame-shell.spec.ts`, unit tests `shell: …`, `cutout: …` and
  `music-library: …` in `apps/web/tests/components/dialog-frame.test.ts`,
  `packages/cutout/tests/look.test.ts` and `packages/music-library/tests/dialog-frame.test.ts`).
- `the shared focus ring is 2px of the accent, offset 2`, `the form controls carry zero
specificity and inherit the font`, `the File trigger outranks blanket button rules` and
  `the UI font is one token` and `secondary text tokens reach 4.5:1 on every chrome surface
in both themes` (`packages/ui/tests/ui-consistency.test.ts`).
- `the File button is the kind colour at rest and on hover in <theme>`
  (`e2e/web/file-button-colour.spec.ts`), every editor and viewer: at rest its kind's
  `--kind-<k>-accent`, hovered and with its menu open `--kind-<k>-accent-hover` (Docs, Sheets
  and PDF: their own `--accent` and `--accent-dark`), the label at least 4.5:1 in each state.
- `every kind's Save as type, Save file and Close dialogs fill the primary button with its kind
colour` (`apps/web/tests/components/save-format-labels.test.ts`).
- `the shared menu carries zero specificity inside a gladoffice-form container`
  (`packages/ui/tests/menu-select-css.test.ts`); `Save as type is the shared menu: a pick sets
the type; Save is the kind colour` (`apps/web/tests/components/save-format-labels.test.ts`).
- `the document canvas stays light in dark mode: <kind>`: Docs, Sheets and PDF in
  `e2e/web/document-canvas-light.spec.ts`; Slides and Design in
  `e2e/web/artboard-canvas-light.spec.ts` (the page's pixels are the same in both themes).
- `artboard dark chrome uses the neutral greys` (`packages/artboard/src/theme.test.ts`):
  the artboard theme points at the shared tokens, which the island loads with it (the
  audience window copies the island's styles). The island does not load form-controls.css
  (it would cost Slides' first-open CSS budget), so `.artboard-number` and
  `.artboard-range` (`editor.css`) state the number field's and the range's look
  themselves, and every number field and range in the artboard package carries its class
  with no rule of its own for border, padding, background, outline or height. Its selects
  are the shared Select (LazySelect in the context toolbar), which brings the closed-select
  look itself, and the editor keeps no select look of its own; a form element drawn on the
  page is document content and keeps its own look (`the panels' selects are the shared
Select, with no look of the editor's own`, `every number field and range in the editor
takes the shared look`).
- The Office family (`apps/docs/tests/ui-consistency.test.ts`,
  `apps/sheets/tests/ui-consistency.test.ts`, `apps/pdf/tests/app/ui-consistency.test.ts`):
  `the <editor> chrome uses the shared UI font`, `the <editor> chrome draws no focus ring
of its own` (Docs keeps the ring inset on its full-width navigation rows and draws it on
  the visible part of its custom check boxes; PDF draws it inset on the page stage and the
  sidebar's resize bar), `the <editor> dialogs fill their primary button with the kind
colour`, `the Sheets dialogs give their native controls the shared form look`, `no
blanket button rule reaches the File trigger or quick access` (Sheets) and `the PDF
menus take the shared menu look with a neutral hover`. The Docs page follows only an
  explicit dark document theme or View › Dark Mode, never the UI theme (`Docs native theme
switching preserves authored content and serialized document parts`; `absent
data-doc-theme keeps the page light in a dark UI theme` and `with no attributes at all a
dark OS preference keeps the page light`, `apps/docs/tests/doc-page-theme.test.ts`); the Sheets grid
  paints its colours as they are over white paper while Univer's interface follows the
  theme (`the grid paints its colours as they are in a dark interface`,
  `apps/sheets/tests/light-canvas.test.ts`; `the grid shows white paper behind its
transparent cells in a dark interface`). The formula bar is interface, not paper (decision
  2026-12-27): it takes `--surface` in both themes, its field included. Text there keeps the
  colour it has in the cell or the formula where that reads on the surface (4.5:1); otherwise
  black, white and greys become `--text` and any other colour is mixed with it until it reads.
  The caret follows the same rule, and the selection is a tint of at most 30 %, as Univer
  paints it over the text; the cell editor on the grid stays as it is
  (`apps/sheets/tests/formula-bar-colors.test.ts`: `every text colour of the formula bar reads
on its surface in both themes`; E2E, `document-canvas-light.spec.ts`: `the Sheets formula bar
is dark with readable text in dark mode`).
- **Shell dialogs open one way.** The shell dialogs opened by a state (the close, save,
  confirm, format and bridge questions, Settings, Install, App updates, the
  Library, the command palette and the template gallery) are native `<dialog>` elements
  opened by `showModalWhen(dialog, wanted, { cancel, close })` (`@gladoffice/ui/show-modal`):
  `showModal()` once while it is wanted, after setting `returnValue` to `cancel`, so
  Escape (a close without a value) answers Cancel (Deny for the bridge) and never an
  earlier answer; with `close`, a dialog no longer wanted closes (owner decisions,
  2026-11-20 and 2026-12-03). Hidden data and Version history open from the same state that
  reloads their content, so they keep their own `showModal()`. Acceptance
  (`packages/ui/tests/show-modal-when.test.ts`): `a wanted dialog opens once with its
cancel answer`, `an open dialog is left alone`, `a dialog no longer wanted closes only
with close`.

## Interface motion

What the interface's own motion does today (2026-12-31). Motion in documents (docs/spec/motion.md)
is not part of it, and Icon hover motion (Header) has its own rules.

- **One token.** `--transition-fast` (`packages/ui/src/tokens.css`) is 150 ms on
  `cubic-bezier(0.4, 0, 0.2, 1)`: hover, pressed and selected states. The artboard's
  components write the same time and curve out. New code uses the token.
- **Short.** A change of state takes at most 300 ms: menus 100 to 200 ms, a card's lift
  200 ms. Only a decoration on Home, a call for attention (a flash, a shake, the spotlight), the
  audience window's hints and a template card's scroll take longer; the test lists them. A
  spinner turns once in about a second and a pulse takes 2 s, for as long as the wait lasts.
- **Curves.** The token's, a CSS keyword, or one of the seven the test lists; a caret blinks in
  steps.
- **Reduced motion** (the Motion setting at Reduced or No motion, else
  `prefers-reduced-motion: reduce`; the same level as Icon hover motion). One rule,
  `packages/ui/src/reduced-motion.css`, stops every transition and animation of the interface in the
  shell's page and in every editor's frame, which the shell marks with its `data-motion` as the
  frame loads and whenever the level changes. A spinner stands still, a caret stays shown, and a
  wait that shows only after 200 ms still does (`--reduced-animation`). A document's own motion
  goes on: the rule loses to an inline style and to the Web Animations API, which slides, videos
  and previews use, and leaves out what is inside a drawing (`svg *`). So the interface writes its
  motion in stylesheets, without `!important`, and not inline.
- Acceptance (`packages/ui/tests/interface-motion.test.ts`, over every stylesheet and component of
  `apps/` and `packages/`): `a change of state takes at most 300 ms, but for the listed ones`,
  `a motion uses the token curve, a keyword or a listed curve`, `reduced motion holds the interface
of the shell and of every editor frame in one rule`; (`editor-panel-file-menu.test.ts`) `an editor's
frame carries the page's motion level and follows its changes`. Motion started from script (the
  theme's reveal, Home's card moves, smooth scrolling) is not read.

## Stored settings keys

Owner decision, 2026-11-27. Persisted formats and names are finalized before Alpha.
Changes after Alpha preserve compatibility. Browser localStorage keys use
`gladoffice.<area>.<key>`: a lower-case owning area and a camelCase key. A per-item
suffix follows a colon, as in `gladoffice.artboard.panelWidth:design` and
`gladoffice.music.accompaniment:<songId>`. The areas in use are `ai`, `artboard`,
`docs`, `ebook`, `export`, `help`, `home`, `music`, `pdf`, `sheets`,
`shell`, `styles`, `svg`, `ui` and `video`. Shared Slides, Design and Website & App
preferences belong to `artboard`. Editor-specific preferences use their editor's area.

At startup, before the shell and editors read preferences, one migration moves each
old key to its new name, carrying through any per-item suffix. If the new key is already
present, its value wins. The migration removes the old key after the value is secured,
can run again safely, and tolerates unavailable storage. The theme script does this
for the theme before first paint and reads the new value first. Settings exports list
the new names. Import translates old names before checking which keys each category
accepts, and a file containing both names uses the value under the new name.
The Styles and Help pages also migrate their own preferences before reading them.
The browser's remembered AI configuration moves within IndexedDB to
`gladoffice.ai.configuration`.

Acceptance (`apps/web/tests/settings-transfer.test.ts`): `startup migration moves stored
values and removes old keys`, `startup migration keeps existing new values and is
idempotent`, `startup migration preserves values when storage refuses writes`,
`settings export and import round trip by category`, `settings import accepts legacy names
and prefers new names when both are present`, `runtime sources use only the new stored
key names`, `remembered AI configuration moves within IndexedDB without entering localStorage`.
Acceptance (`apps/web/tests/site-pages.test.ts`): `the app sets the theme
before startup and migrates the old choice`.

## Stored data from older versions

The Image editor's kind id was `picture` until 2026-11-14 (image-editor.md). A browser keeps
what an older version stored, so the shell reads the old id as the new one in one place,
`currentKind` (`apps/web/src/renamed-kinds.ts`, the only table of renamed ids), and writes
only the new id:

- **Open tabs.** A session (`shell.session` in the IndexedDB settings) with a tab of kind
  `picture` restores it in Image, with its file, name and unsaved state.
- **Home layout.** A layout (`localStorage['gladoffice.home.layout']`) whose `cards` or
  `hidden` list the card `picture` keeps the Image card in its place, hidden or not; the next
  write stores `image`.
- **Editor use.** `localStorage['gladoffice.shell.editorUse']` counts kept under `picture` count
  for `image` (added to any under `image`; the later time wins); the next use writes the
  whole value again with `image` only.
- **Open with choices.** A remembered editor (`localStorage['gladoffice.shell.openWith:<format>']`,
  such as `gladoffice.shell.openWith:svg`) of `picture` opens the file in Image.
- **New links.** `#/new/picture` and `#/new/photo` stay aliases of `#/new/image` (New links).

Nothing else stored the kind id: recent files and recovery copies are files whose kind
comes from their name and bytes, a `.glad` file's `kind` is `deck`, `site`, `app` or `video`,
no localStorage key and no IndexedDB store was named after it, and the image editor itself
stores nothing. Its agent tools were always `image_read` and `image_apply` (CLI `image`;
`guide("image", …)`); `picture_search` is the template image library, not this editor.
`tab_list` reports such a tab's kind as `image`.

Acceptance: `a session saved with a picture tab restores it in Image`
(`apps/web/tests/workspace-recovery.test.ts`), `a Home layout saved with the picture card
keeps the Image card` (`apps/web/tests/components/home.test.ts`), `editor use counted under
picture counts for image` (`apps/web/tests/prefetch.test.ts`), `a remembered image editor
choice opens in Image` (`apps/web/tests/file-kind.test.ts`), `the old kind id picture reads
as image and every other value as it is` (`apps/web/tests/renamed-kinds.test.ts`).

## Keys a browser keeps

A page in a browser tab never receives Ctrl+N, Ctrl+Shift+N, Ctrl+W, Ctrl+T or
Ctrl+PgUp/PgDn (Chrome, Edge, Firefox: the browser opens or closes a window or tab, or
switches tabs). These keys are never listed on the web: not in a Shortcuts sheet, a menu
hint or a screen tip (owner decision, 2026-11-11). Where an editor needs the command on
the keyboard, it gets a second key the browser leaves alone:

- Docs lists no New Window or Close key; its File menu and the shell's tabs do these.
  Every editor's File › New lists Ctrl+N only in the app, where the shell runs it
  (Shared editor File menu › New and Open with).
- Sheets switches to the previous or next sheet with Alt+PgUp / Alt+PgDn in a browser, as
  Google Sheets does. Ctrl+PgUp/PgDn work too wherever the page receives them (the desktop
  app); there Alt+PgUp/PgDn keep Excel's meaning, a screen left or right.
- PDF shows its File menu's Ctrl+N hint only in a GladOffice app (`Platform.app`), as every
  editor's File › New does.
- The image editor pairs each such key with one that always works (image-editor.md,
  Keyboard).

Acceptance: `never lists keys a browser keeps` (Docs registry),
`Sheets Alt+PgUp and Alt+PgDn switch sheets in a browser and scroll a screen sideways in the app`,
`PDF File menu shows the New key only in the app, as a browser keeps Ctrl+N`,
`Sheets Alt+PgDn and Alt+PgUp switch sheets in a browser tab` (`e2e/web/sheets-focus.spec.ts`).

## Command palette

Ctrl/⌘K opens the palette, unless the focused editor has its own Ctrl/⌘K (Docs and
Sheets insert a link; Design, Slides, Website & App and Video open their command search,
command-search.md, which replaced the design editor's own Commands palette on 2026-11-20):
the editor's meaning wins, as
in the desktop suites, and the palette opens from any editor that leaves the key
unused. It offers: a new document for each of Home's create cards and for the Subtitle editor, in Home's order, with the
card's name and action, then Website content where a website is known (Website content card, above), Tools, Batch convert, and each tool and shortcut of the Tools page ([tools.md](tools.md)) (`homeCategories`, `createNew`: New Website opens a blank website as the
Website & App card does, New Video a blank video; owner decision, 2026-11-14), open file (any, or a PDF), Install
app (see Install), save and save as (while an editor tab is active), Home, switch tab, theme, language,
and one AI entry, "Open AI assistant" or "Close AI assistant", which does what the AI button
does, with or without a provider (owner decision, 2026-11-30). Recent files are on Home; editor commands are in each
editor's own menus. The closed palette creates no command list or dialog DOM;
commands are first evaluated when it opens. Escape or a second Ctrl/⌘K cancels an opening that
has not finished. Acceptance (component):
`the command palette builds commands when opened and runs the chosen command` and
`the command palette offers New for every Home card and New Website opens a website`
(`apps/web/tests/components/command-palette.test.ts`), `the palette has one AI entry: it opens
and closes the agent dock, with or without a provider`
(`apps/web/tests/components/command-palette-run.test.ts`), `Escape and a second Ctrl+K cancel a
command palette opening that has not finished`
(`apps/web/tests/components/palette-cancel.test.ts`).

## Agent dock

The shared agent panel (`packages/ai-web` `AgentPanel.svelte`,
docs/spec/ai-panel-runtime-ui.md) is mounted by the shell in one dock,
`apps/web/src/components/AgentDock.svelte`, beside the active editor.

- **One AI button, two tabs** (owner design, 2026-12-05, replacing the collapsed settings
  of 2026-11-30). The header's AI button, its Menu row and the palette's AI entry open and
  close the dock. The dock code loads lazily the first time a usable configuration exists or
  the AI button opens it; the initial bundle carries only the button.
  - **The head** (`.agent-dock-head`): the title **AI** (`aiPanelTitle`) at the inline
    start, then two icon tabs, then the close button at the inline end. The tabs are a
    `tablist` of two `tab`s with the dock's content as their `tabpanel`:
    - the **key** tab (lucide `key-round`; name and tooltip "AI provider and key settings",
      `aiKeyTab`): the AI settings (`AiSettings.svelte` mounting `mountAiPanel` of
      `@gladoffice/ai-web`; ai.md, Where they show), under the "AI in use" choice when
      both AIs are set up (`aiInUse`, `aiInUseApp`, `aiInUseOutside`; ai.md, One AI at a
      time);
    - the **robot** tab (lucide `bot`; name and tooltip "AI assistant", `agentDock`): the
      assistant. It exists only while a usable configuration exists (ai.md, Usable
      configuration), or while the active conversation still has a transcript or an Undo
      run after Forget.
    - Both look like the top bar's file tabs, from the same rules (`styles.css`, the tab
      shape: rounded top corners and foot curves; the dock's tabs only size themselves to
      their icon): the selected one is filled with the dock's colour and opens into the
      content under it. With a usable configuration the key tab's icon carries the small
      check mark the AI button carries (`.ai-ready-check`).
    - Arrow keys move between the two tabs, Home and End too (the shared `tab-keys`).
  - **Which tab opens.** Without a usable configuration the AI button opens the key tab,
    even while a kept conversation still shows the assistant tab after Forget (`the AI
button opens the key tab until a usable configuration exists, history or not`,
    `header-open.test.ts`); with one it always opens the assistant tab. The settings are read
    after the first paint: a dock the button opened before that moves to the assistant tab once
    they prove usable (`the AI button pressed before the settings are read moves to the
assistant once they prove usable`, `header-open.test.ts`). The user can switch to the
    key tab while the dock is open; the next open is on the assistant again. The
    `#/ai-settings` address opens the dock on the key tab. An explicit open focuses the
    provider menu on the key tab and the composer on the assistant tab; Escape on the key
    tab closes the dock and returns the focus to the AI button.
  - **Ready.** When "Use these settings" passes its connection test and no usable
    configuration existed before, the shell shows a modal (the shared dialog), title "The AI
    assistant is ready" (`aiReadyTitle`), the line "Congratulations! You can now ask the AI
    assistant about this page, find any control or let it do the work." (`aiReadyMessage`),
    buttons **Go to AI assistant** (`aiReadyGo`, the dock switches to the assistant tab and
    focuses its composer) and **Cancel** (stays on the key tab).
  - **Everywhere** (owner, 2026-12-05; a tab still opening: 2026-12-25). The assistant exists on Home and in every editor and
    viewer. On an editor tab with an agent surface it is that tab's conversation, with the
    editor's tools and the workspace tools. On Home, and on a tab whose editor has no agent
    surface (an editor whose `agent-ready` says `available: false`, or whose session could
    not load, a tab that failed to open), it is the **shell conversation**. A tab still
    opening shows "Opening your workspace…" and no composer until its own conversation is
    there, as words typed into the shell's would be swapped away
    (`a tab still opening waits for its own conversation, never the shell one`).
    The shell conversation is one session kept for the page
    (`shell-conversation.ts`, domain `shell`, thinking off), with no editor tools, the
    workspace tools of the Home conversation (`dockWorkspace(undefined)`: find and show a
    control, new documents, templates, recent files, tabs; loaded at each Send, as an editor
    tab's are) and a context line naming Home
    or the tab the user is in. Every API conversation's system prompt ends with the
    assistant guide (`assistant-guide.ts`, the session's `systemSuffix`): it tells the
    model to find a control with `find_control`, point at it with `show_control` and
    explain the steps by the names the user sees, or to do the work with its tools when
    asked. Per-editor differences are small: extra composer actions and
    chips only where that editor is open. While the shell conversation runs, the dock stays
    on it even when its own tools bring a document tab forward (`tab_activate`); when the run
    ends it follows the active tab again (`a Home run that brings a document forward keeps
running in the shell conversation`). Meanwhile the document's own chips, Style and tool
    buttons stay hidden and an editor launch waits for the document's conversation. A panel
    the dock remounts (a conversation change) never takes the focus: only an open asked for
    after it mounted does (`a panel mounted with an earlier focus request never takes the
focus`, `packages/ai-web/tests/agent-panel.test.ts`). A copied prompt and a local agent's first prompt in
    the shell conversation name where the user is and the live workspace tools, never a
    document (ai-copy-prompt.md, ai-acp.md). If the shell conversation or its session cannot load (offline),
    the assistant tab says "The AI assistant could not load" with Try again; reopening the
    dock tries again too.
  - If the configuration is removed (Forget) while the dock is open, the dock stays open on
    the key tab: a conversation with a transcript or an Undo run keeps the assistant tab,
    its composer replaced by the panel's "configure a provider" note; without one the
    assistant tab goes.
  - Acceptance (`apps/web/tests/components/agent-dock.test.ts`): `without a usable configuration
the dock is the key tab alone, on a tab and on Home`, `with a usable configuration the dock
opens on the assistant tab, on Home too`, `the key tab and the AI button show a check with a
usable configuration`, `after Forget the dock keeps the conversation, then shows only the key
tab`, `a passing Use these settings offers the ready modal, and Go to AI assistant switches
tabs`, `a tab whose editor has no agent session shows the shell conversation, and closing a tab
removes its panel`, `a shell conversation that could not load says so, and Try again or
reopening loads it again`; (`apps/web/tests/shell-conversation.test.ts`) `the shell surface has
no editor tools and names where the user is`, `the shell conversation loads its workspace tools
only when a Send needs them`; (`apps/web/tests/components/top-bar.test.ts`) `the
AI button shows a check once a usable configuration exists`;
    (`apps/web/tests/components/dialog-routes.test.ts`) `#/ai-settings opens the agent
dock on its key tab`; (`e2e/web/ai-panel-tabs.spec.ts`) `no key: the AI button opens the key
tab and there is no assistant tab`, `a passing key: check marks, the ready modal and the
assistant tab by default`, `the assistant is there on Home, Docs, Sheets, Design, PDF, Music
and a viewer`, `a kept conversation sends nothing after a failed replacement key, then sends
with the next passing key`, `the first request after a reload carries the remembered key`,
    `a Home run's tab_activate brings Docs forward and the run answers in Home's conversation`.
- **Placement.** On wide screens the dock is a fixed-width column at the inline end of
  the editor area (mirrored in right-to-left languages); the editor keeps the rest of
  the width. At phone width (650px and narrower) it is a bottom sheet over the editor,
  at most 85% of the viewport height, without horizontal overflow; the AI button is then
  the Menu's AI assistant row (Header, Narrow bar).
- **One model per tab session.** Each tab's editor mount owns one `AgentSession`
  (docs/spec/workspace-agent-host.md). The dock creates one `createAgentPanelModel`
  for it, keyed by that session, and shows the active tab's model. Switching tabs swaps
  models, deactivates the previous model (stopping its run) and keeps every tab's draft,
  transcript and runs. A session that ends (tab closed, editor remounted) disposes
  its model and launcher. On Home the dock shows the shell conversation (above).
- **Editors without an agent surface** (the editor's `agent-ready` says `available: false`)
  get the shell conversation, as Home does (One AI button, two tabs › Everywhere).
- **Opening.** The AI button, its Menu row, the palette entry and an editor's own AI action
  open the dock and focus the composer (the provider menu on the key tab). Nothing else moves focus: switching tabs, a session
  becoming ready, streaming updates, language and theme changes never take focus from
  the editor. Closing the dock (its close button, or Escape while idle) returns focus
  where it was. Opening, closing, switching tabs and changing language or theme never
  send a provider request.
- **Editor launches.** An editor's `AgentHostPort.requestAgent` (compose with a
  captured selection, or a trusted preset) is routed through one
  `createAgentPanelLauncher` per tab session; the launcher inspects the captured
  selection itself. Launch requests for an inactive tab are ignored by the workspace. A failed
  launch shows a notice and leaves the composer untouched. PDF tabs get the trusted,
  localized PDF presets; other editors' launches without a preset compose only. The
  dock's PDF chips are every whole-document preset, Fill form included: the PDF ribbon's
  Ask AI and Suggested prompts are gone (owner design, 2026-12-05), so the dock is their
  one place, and on a PDF without a form the model finds no fields and says so
  (docs/spec/pdf-agent.md, Presets). Acceptance (`apps/web/tests/components/agent-dock.test.ts`):
  `the pdf dock chips are every whole-document preset, Fill form included`.
- **One place for an editor's AI** (owner design, 2026-12-05). Editors, viewers and Home have
  no AI entry of their own beside the dock, except Ask AI on a selection (Docs, Sheets, PDF),
  which captures the selection where it is. What those entries did lives in the assistant,
  shown only while that editor's tab is active: PDF's suggested prompts are its chips (shown
  in the empty conversation), Annotate is a composer tool button, and Music's AI button is
  gone because Send already reads the live selection (music/editor.md, Agent surface).
- **Composer tool buttons** (`agent-dock-actions.ts`, the panel's `actions`). On a Design,
  Website & App, Slides or Video tab (the artboard editors) and on a PDF tab the composer has **Annotate**
  (a pen-on-page icon, tooltip "Mark up this page for the AI") while the editor offers
  annotate mode (an AI is reachable, Slide Master view is off, a PDF allows copying; the editor reports it,
  `EditorContext.onAnnotate`). It toggles the editor's annotate mode (`EditorHandle.annotate`,
  shell message `annotate`) and is pressed while the mode is on; the annotate bar's Send then
  hands the marks to the dock as the user's message (ai.md, Annotate for AI). Acceptance
  (`apps/web/tests/agent-dock-actions.test.ts`): `annotate is a composer tool only on an
artboard or PDF tab that offers it`, `the annotate tool toggles the editor's mode and shows it
pressed`; (`apps/web/tests/components/agent-dock.test.ts`) `the dock composer shows Annotate
on an artboard tab while the editor offers it`; (`e2e/web/annotate.spec.ts`, started from the
  dock's Annotate) `annotating a slide sends the marks and pictures to the dock`.
- **Suggested-prompt chips for whole-document actions** (owner decision, 2026-11-30). Docs'
  chips are AI Summarize, AI Polish and AI Format (`docs.summarize`, `docs.polish`,
  `docs.tidy`), Sheets' AI Check and AI Analyze (`sheets.check`, `sheets.analyze`): the
  one-shot buttons those editors' ribbons had, moved here with the exact prompts they sent.
  A chip puts its prompt in the composer and Send sends it (ai-panel-runtime-ui.md: a preset
  only fills the draft). Acceptance (`apps/web/tests/components/agent-dock.test.ts`): `the
docs dock chips are the whole-document actions and send the prompts the ribbon sent`, `the
sheets dock chips are the whole-document actions and send the prompts the ribbon sent`.
- **Attachments.** The panel's Attach button and paste accept only files the user picks
  or pastes. They are registered with the tab session's
  `createAgentAttachmentRegistry` (docs/spec/ai-local-attachments.md); a refused file
  shows the localized reason (unsupported, too large, too many, image without OCR)
  and is not attached. A file the composer and "Use last prompt" no longer offer is removed
  from the registry (`releaseAttachment`), so its size and count are freed. An OCR checkbox beside Attach, off for each new tab session,
  opts that session into on-device text recognition for images and scanned PDF pages
  (docs/spec/ai-local-attachments.md, Shell dock OCR toggle).
- **Language and theme** follow the shell live: the panel's dictionaries load lazily
  and swap with `lang` together (right-to-left through `htmlDir`), and the panel uses
  the shell's effective theme.
- **New chat.** The dock footer's New chat button starts a fresh conversation for the
  active tab. In order it hard-cancels any Docs write (`abandonWriter()`, so the live
  draft disappears and no Keep is offered), releases every captured selection still
  waiting in the composer, stops an active run and waits for its settlement, then
  clears the session's conversation (`AgentSession.clear`,
  docs/spec/ai-session-runtime.md). Earlier runs stay listed and undoable; the unsent
  draft text, its attachments and the editor-owned batch edit queue are kept. New
  chat never sends a provider request and never moves focus out of the dock.
- **Batch edit queue.** A Docs tab's editor-owned queue of anchored edits (added with
  the Docs "Ask AI" popover) is shown in the dock's Queued edits section and driven
  from there: Locate, instruction editing, Discard, Clear and one batch Send act on
  the Docs queue through the tab's channel (docs/spec/workspace-agent-host.md, Edit
  queue channel). Rows update live when the user adds, edits or removes items in
  Docs. Clear asks first in a shell dialog (never a browser `confirm`).
- **Released captures.** An editor keeps each captured selection until the shell
  releases it. The shell sends a release for an editor launch that fails or is
  dropped (inactive tab, replaced by a newer launch, tab switched before routing),
  for a composer selection the user removes, and for every queued selection on New
  chat. A selection used by an accepted Send is not released: "Use last prompt" can
  restore it.

## Shared editor File menu

Owner decision, 2026-10-27: Docs, Sheets, Slides, Design, Website & App, PDF,
Code & Text, Music and Image use `packages/ui/src/FileMenu.svelte` and its single
`file-menu.css`. The reference is Docs' File menu
(`apps/docs/src/web-svelte/DocumentMenu.svelte` and its styles): preserve its original
look rather than redesigning Docs during unification. Every other editor matches
Docs' button, menu, item/submenu treatment, states and keyboard behaviour.
Editor wrappers supply commands only. Only the trigger's background colours vary by editor, through
`--file-menu-background` and `--file-menu-background-hover`.
The shared component owns the font, size, padding, radius, border, text colour,
hover/active/focus effects, transitions, opening and closing motion, positioning,
menu width, item height, separators, checked items and keyboard behaviour. No editor
overrides these styles. Every `file-menu.css` rule that sets an element's margin, padding
or border has at least two classes' specificity, so an editor's scoped reset
(`.gladoffice-artboard *` sets them to zero) cannot tie with it and win by load order;
every focus rule that sets an outline outranks an editor's keyboard focus rule (Artboard's
`.gladoffice-artboard .artboard-root :where(button, …):focus-visible`, three classes' weight).
Acceptance: `the File menu's box rules outrank an editor's scoped reset` and `the File
menu's focus rings outrank an editor's keyboard focus rule`
(`packages/ui/tests/file-menu.test.ts`). Menu command lists may differ. File menus and submenus are
implemented in this shared component. Docs' File › Export
submenu contains the two HTML formats; PDF and page-image exports keep their File entries
([docs-export-lifecycle.md](docs-export-lifecycle.md)). Opening with a click or the
directional arrow focuses the first enabled export; the opposite arrow or Escape
returns to Export, and choosing a format closes both menus. Acceptance:
`Docs File Export submenu supports keyboard entry, return and format selection`
(`apps/docs/tests/svelte-file-menu.test.ts`).

The menu opens in the browser top layer, above the ribbon, formula bar, grid and
panels, outside ancestor clipping and stacking contexts. It aligns to the trigger's
inline start with a 4 px gap and stays inside the viewport, scrolling when needed.
These rules apply at desktop, tablet and phone widths, in both themes and directions.
Enter, Space or ArrowDown opens at the first enabled item; ArrowUp opens at the last.
Up/Down wrap past disabled items; Home/End select the first/last enabled item. Escape in the main menu
closes and returns focus to File; Tab closes and continues normal focus traversal;
outside presses, window blur and shell chrome presses close it. Selecting an item
closes before dispatching its command. As in the Docs reference, the trigger is plain
text without a caret, the menu opens and closes immediately, and hover/active/focus
changes have no added motion. The original Docs font stack, natural line heights,
24 px item gap, theme surface text on the trigger and 230 px menu width are shared.
While open, the menu keeps its navigation keys even if the editor controller
programmatically refocuses its own input. In Sheets, a selection the grid sets on its own
(Univer's start-up sync, which can land after the menu opened or closed) leaves the focus on
the File menu or its trigger while the user's last press was there, on a ribbon button whose
menu that press opened (the Number format list flashed and was gone, 2026-12-23; `Sheets cell
focus leaves an open ribbon menu the focus until a row is picked`), on a row of that list while keys
go through it (`Sheets cell focus leaves an open ribbon list the focus while keys go through its
rows`), and on any control of the
ribbon or status bar that Tab, F6, an arrow key or the shell's hand-over gave it; a press anywhere else, a
cell or a menu's row included, and a Ctrl/⌘ chord on File (handed to the grid, editors.md, Sheets chrome) give
the grid its focus back (`apps/sheets/src/web/editor-focus-guard.ts`; editor-focus-guard.test.ts).
The grid never takes the focus from another window or the shell, but it takes it for the rest
of the task in which the focus arrives in Univer's own parts of the editor's page: Firefox
fires `focusin` on the grid's canvas, for the click that brings its window back, before
`document.hasFocus()` turns true, and the cell editor's input never got the focus Univer
hands it then, so typing and Ctrl+V missed the cell being edited (2026-12-17;
`Sheets cell focus follows focus that arrives in the editor's page`).

A viewer's File menu ([viewers.md](viewers.md), The viewer frame) has Open, Open with and
Save As only: `FileMenu`'s `viewer` property leaves New, Save and Rename out, since a
viewer never edits its file and has no new document. Save (Ctrl+S) in a viewer is Save As.

### New and Open with

Owner decision, 2026-11-11. The shared File menu of every editor (Docs, Sheets, Slides,
Design, Website & App, PDF, Code & Text, Music, Image, Audio) starts with the items below.
A viewer's File menu (viewers.md, The viewer frame) has no New and no New from template:
it starts with Open and Open with.

1. **New**: a new, blank document of the tab's own kind in a new tab, made exactly as
   Home's create card of that kind makes it (`createNew`, `apps/web/src/lib/new-link.svelte.ts`).
   The kind is the tab's tile kind (`tileKind`): a deck in the design editor makes a new
   presentation, a website or app a new Website & App canvas, a video a new 16:9 video. PDF keeps its own New (a
   blank page, only while nothing is loading); it is the shared item, not a second one.
   Its key, Ctrl+N (⌘N on a Mac), is listed and works only in a GladOffice app
   (`Platform.app`), never in a browser (Keys a browser keeps).
2. **New from template…**, in the editors with a template library (Slides, Design,
   Website & App, Video): the template gallery over Home, on that editor's entry
   (Category groups), as the template count on its Home card opens it
   (`categoryGalleryRoute`); in 3D, its sample scene list. The SVG Vector editor has
   **New from asset…** in its place (the file-menu offer's `fromAsset`): the SVG assets
   dialog, whose choice opens in a new SVG tab ([svg-editor.md](svg-editor.md), SVG assets;
   owner decision, 2026-11-14). The Image editor has **New from image library…** there
   (owner decision, 2026-11-17): the image library picker, whose choice opens as a new
   image in a new tab; it replaces the former "Open from image library" elsewhere in the
   Image editor. Both ride the same file-menu offer, not a second mechanism.

   The rule (owner decision, 2026-11-17): **New from X…** makes a new document and lives
   in the File menu, directly under New; **Insert** adds to the current document and lives
   in the editor (Image's Insert from image library, SVG's assets in insert mode, Audio's
   Sound effects). Acceptance: `File lists New, then New from X…, then New from template…`
   (`packages/ui/tests/file-menu.test.ts`).

3. **Open…**, then **Open with**, a submenu, for a document whose format more than one
   editor opens: each of those editors by its kind name (`label_<kind>`), the current one
   checked. Choosing another reopens the document there in the same place (asking about
   unsaved changes first), as the editor-choice strip does (`reopenIn`), and remembers the
   choice for the format in the same `localStorage['gladoffice.shell.openWith:<format>']` key.
   A document of a format with one editor, and a new document, shows no Open with.
4. **Open folder…**, directly under Open… (owner decision, 2026-11-24), **in the desktop app
   only** (`Platform.app === 'desktop'`): the app's folder dialog (`pick_folder`), and the
   picked folder opens as a package through `@gladoffice/platform/package-folder`
   ([gladdoc.md](gladdoc.md), Folder form): a `.gladdoc` folder now, any package whose
   `mimetype` the package-folder code accepts. A folder that is not a package shows the
   notice `errorNotAPackage`; a closed dialog does nothing. A browser never lists it, even
   where `showDirectoryPicker` exists: there a folder opens by dropping it on the window and
   from Recent files. The row is the shell's offer (`FileMenuOffer.openFolder`, the label in
   the interface language, as Version history), so the File menu holds no string of it and an
   editor on its own shows no row. Acceptance: `File lists Open folder… under Open only when
the shell offers it` (`packages/ui/tests/file-menu.test.ts`), `the File menu offers Open
folder… only in the desktop app` (`apps/web/tests/workspace-file-menu.test.ts`), `Open folder
opens a package folder and says when a folder is not one`
   (`packages/platform/tests/platform-folders.test.ts`).

The editors per format, the first being the default, are one list,
`editorChoices` in `apps/web/src/file-kind.ts` (editors/code-text.md, Code & Text › Editor choice):

| Format                          | Editors                                                       |
| ------------------------------- | ------------------------------------------------------------- |
| `.csv`, `.tsv`                  | Sheets, Code & Text                                           |
| `.md`, `.markdown`              | Code & Text, Docs                                             |
| `.html`, `.htm`                 | Code & Text, Docs (Docs converts the page into a document)    |
| `.svg`                          | SVG (edits it as a drawing), Code & Text, Image (rasterised)  |
| `.txt`                          | Code & Text, Docs (conversions.md, 8. PDF)                    |
| `.json`                         | Code & Text, Sheets (a JSON table; conversions.md, 6. Sheets) |
| `.srt`, `.vtt`                  | Subtitle editor, Code & Text (subtitles.md, 9)                |
| `.mp4`, `.webm`, `.mov`, `.m4v` | the Video viewer, Audio (its sound; viewers.md, Video)        |

A HyperFrames composition is not an editor choice: an `.html`/`.htm` file with a
`data-composition-id` root in its first 256 KiB, or a `.zip` whose index page (`index.html`
at its top or one folder down, read from the zip's central directory) has one, opens as a
new video document named after it, whose first save asks where, as a template does
([video.md](video.md), 5, Import; `apps/web/src/hyperframes.ts`). Every other `.html` and
`.zip` keeps the routing above and loads none of the import's code.

Images (`.png`, `.jpg`, `.webp`, `.gif`, `.bmp`, `.avif`…) open in Image only: Code &
Text is never offered for a binary format. Other plain text (`.css`, `.yaml`, `.xml`…)
opens in Code & Text only. PDF opens in PDF only: the app has no path that opens a PDF
in Docs (PDF's Export as Word writes a file, it opens nothing), so none is offered.

Home's recent files offer the same choice: a right click on a recent file whose format
more than one editor opens, or the context-menu key or Shift+F10 on it, opens a menu in the
tab menu's look with **Open with <editor>** for each editor, the default first. Choosing
one remembers it for the format and opens the file there; a file already open in a tab
reopens in that tab's place and comes to the front. A recent file of a one-editor format keeps the browser's
own context menu. The file picker (Open…) is the platform's own dialog: the editor is
chosen afterwards, through Open with or the strip.

The editor and the shell talk through window events, as Rename does:
`gladoffice-new-request` without a kind (New), `gladoffice-new-template-request` and
`gladoffice-open-with-request` (`detail.kind`). An editor frame forwards them to the
shell (`apps/web/src/editor-runtime.ts`); an editor in the page reaches the shell's own
listeners. The shell tells each editor what to offer (`file-menu`: New from template and
the Open with editors, in the interface language), and every File menu in a page reads
it as it opens from the page global `gladofficeFileMenu` (typed in
`packages/ui/src/file-menu-host.ts`), together with `app` for the New key. A global, not a
shared module: a module both the shell and the editors import would be one more file in
every editor's first open (quality.md, Budgets).

Acceptance:

- `File starts with New, and New from template in the template editors`
  (`apps/docs/tests/svelte-file-menu.test.ts`)
- `File lists the New key only in the app` (`apps/docs/tests/svelte-file-menu.test.ts`)
- `Open with lists the format's editors and asks the shell for the one chosen`
  (`apps/docs/tests/svelte-file-menu.test.ts`)
- `formats more than one editor opens list their editors, the default first`
  (`apps/web/tests/file-kind.test.ts`)
- `New, New from template and Open with reach the shell from an editor frame`
  (`apps/web/tests/editor-runtime-file-menu.test.ts`)
- `File New opens a blank document of the tab's kind; Open with reopens and remembers`,
  `Home's Open with opens a recent file in the chosen editor and remembers it`
  (`apps/web/tests/workspace-file-menu.test.ts`)
- `Open with opens a recent CSV in Code & Text and remembers it` and
  `File Open with switches a Markdown tab to Docs` (`e2e/web/file-new-open.spec.ts`)
- File › New in Docs and Code & Text: `every File entry of docs does what its spec says` and
  `every File entry of code does what its spec says` (`e2e/web/file-menu-actions.spec.ts`)

### The File row

Owner decision, 2026-11-09: File sits in exactly the same place in all eight editors,
and the row that holds it is equally tall with equally tall buttons. Code & Text's
toolbar is the reference. That row carries the shared `gladoffice-file-row` class from
`file-menu.css`, which owns its geometry and which no editor overrides:

- 40 px tall (`--toolbar-height`), including a 1 px bottom line whose colour each editor
  chooses (transparent where it shows none); an editor that chooses none gets the
  `--border` token, never the text colour (`a File row without its own colour draws its
line in the border token`, `packages/ui/tests/file-menu.test.ts`);
- 8 px inline padding (`--space-3`) and 5.5 px block padding, so the row's 28 px
  controls (`--control-height`) are centred in the 39 px above the line;
- File is first in the row: its box starts 8 px from the editor's inline-start edge
  (the right edge in right-to-left languages) and 7 px below the row's top;
- File keeps the font's natural line height but is never taller than the 28 px controls:
  a font with a taller line (Firefox on Linux puts Noto Sans CJK in place of the stack's
  Microsoft YaHei, 20 px at 13 px) centres its label in 28 px instead of growing the row
  (`File is never taller than the row's controls`, `packages/ui/tests/file-menu.test.ts`);
- every other button in the row is 28 px tall. Docs' and Sheets' ribbon tabs are these
  buttons: centred like the others, their active underline under the label.
- a labelled field in the row is never taller than the 28 px controls either: with its
  Arabic label in Firefox on Linux, Music's tempo field grew to 30 px, which moved File 1 px
  down (full E2E pass, 2026-11-18; `the tempo field is never taller than the toolbar's
controls`, `apps/music/tests/ui2.test.ts`). Code's syntax control is the shared menu bar's
  button, which keeps 28 px.

A row that wraps (Music's toolbar on desktop widths) keeps this first line; its later
lines follow at the toolbar's own gap. Every editor's frame starts at the same place
below the shell header, so the box is the same on the page. The frameless-window paddings
that Docs and Sheets inherited (`ribbon-tabs-mac`, `ribbon-tabs-win`) are deleted: no
host opens an editor in a frameless window.

Acceptance:

- `File preserves the Docs plain text trigger and opens its document commands`
  (`apps/docs/tests/svelte-file-menu.test.ts`).
- `every editor mounts the shared File menu` (`packages/ui/tests/file-menu.test.ts`).
- `File keyboard navigation skips disabled items and returns focus to the trigger`
  (`apps/docs/tests/svelte-file-menu.test.ts`).
- `File menus match Docs and stay topmost at <width>px in <theme> <direction>`
  (`e2e/web/file-menu.spec.ts`), covering all eight editor kinds at 1280, 768 and
  390 px, light/dark and LTR/RTL, including checked items and separators.
- `every editor's File row uses the shared row geometry` (`packages/ui/tests/file-menu.test.ts`).
- `File sits in the same box in every editor at <width>x<height> in <language>`
  (`e2e/web/file-menu.spec.ts`), at 1440×900 and 1280×720 in English and Arabic: the
  File box agrees within 0.5 px, each one-line row is 40 px tall and the buttons on
  File's line are 28 px tall.

### Quick access

Owner decision, 2026-11-10: like Office's Quick Access Toolbar, every editor (Docs,
Sheets, Slides, Design, Website & App, PDF, Code & Text, Music) shows Save, Undo and Redo
right after File in the File row. The group is one shared component,
`packages/ui/src/QuickAccess.svelte`, styled by `file-menu.css` beside the row; it belongs
to no ribbon tab, so it shows whatever tab is open, and no editor restyles it:

- three icon buttons in this order: Save (lucide `save`), Undo (`undo-2`), Redo
  (`redo-2`), each 28 px tall (`--control-height`) and 30 px wide with a 16 px glyph in
  `--text-primary`; hovering an enabled one paints `--hover`; a 1 px `--border-strong`
  divider follows the group where more controls follow it in the row;
- each has an accessible name (Save, Undo, Redo, from the File menu's labels in the
  interface language) and a tip with its shortcut in the platform's notation: Save ⌘S
  / Ctrl+S, Undo ⌘Z / Ctrl+Z, Redo ⇧⌘Z on macOS and Ctrl+Y elsewhere. Docs, Sheets and PDF
  show it as their ScreenTip, the other editors as the native tooltip;
- Undo and Redo are disabled when the editor's history has nothing to undo or redo; Save
  is disabled when the document has no unsaved changes. A document that was never saved
  counts as unsaved once it has content (a template, an import, a merged PDF, the Music
  starter score), an empty new one does not. So does a tab that has something to save
  before its first edit, though it opened with a file: a copy whose file exists nowhere
  yet (a music library piece: the tab's `saveAsFirst`) or one the shell already counts
  as unsaved (the example song, a derived copy): the shell tells an in-page editor so
  as it mounts (`EditorContext.unsaved`), and Save agrees with Ctrl/⌘+S (tests:
  `an in-page editor hears that its file exists nowhere yet`,
  `apps/web/tests/workspace-busy.test.ts`; Music: `a never-saved library copy enables
quick access Save`, `apps/music/tests/mount.test.ts`; Design and Slides, whose bar also says
  "Unsaved changes" then: `a design the shell counts as unsaved opens with Save on, until it is
saved`, `packages/artboard/src/mount.test.ts`; Audio, Code & Text, 3D and Image, with one shared
  shape, `tools/testing/save-when-unsaved.mjs`: `Save is on for a document the shell counts as
unsaved, as one restored after a reload`). Disabled buttons take the shared disabled
  look (Disabled controls, above); enabled ones show the pointer;
- the buttons run the same commands as the editor's keyboard shortcuts: Save asks the
  shell to save (as File › Save does), Undo and Redo step the editor's own history;
- in right-to-left languages the group follows File on the right and keeps its order;
- a fourth button, **Search commands** (Alt+Q; ⌃⌘U on macOS), comes last, after Redo, in every
  editor that has a command search: it finds a command and shows it in its menu, toolbar or
  ribbon without running it ([command-search.md](command-search.md), owner, 2026-11-20).

The Undo and Redo buttons the editors had elsewhere in their toolbars are gone (PDF's
Edit tab, the design editors' top bar, Music's Edit group); Docs' and Sheets' own
quick-access buttons are this component. Keyboard shortcuts and context menus are
unchanged.

Acceptance:

- `Quick access shows Save Undo and Redo with their shortcuts` and
  `Quick access disables what has nothing to do and runs the commands`
  (`packages/ui/tests/quick-access.test.ts`).
- `every editor shows quick access right after File` (`packages/ui/tests/file-menu.test.ts`).
- `<editor>: quick access sits right after File, undoes an edit and enables Save`
  (`e2e/web/quick-access.spec.ts`), for all eight editors: the group's box follows
  File's at the same place in every editor (LTR and RTL), Undo and Save start disabled
  in a new empty document, an edit enables them, Undo reverts the edit and enables Redo.

### Editor families

Owner decision, 2026-11-17: the editors fall into three families, each consistent within
itself.

1. **Office:** Docs, Sheets and PDF, the ribbon editors (Ribbon tabs, below).
2. **Artboard:** Design, Slides, Website & App and Video, on the artboard's top bar.
3. **SVG family:** Image, Audio, Subtitles, Music, Code & Text, SVG Vector and every Other viewer.
   Their top row follows the SVG Vector editor's, which is the reference.

The SVG family's row is the File row (above): File, then Quick access right after it, then
the editor's own menus and toolbar buttons, all in one row. The pieces are shared, from
`packages/ui`, and no editor restyles them:

- **Menu buttons** (`menu-bar.css`, `.gladoffice-menubar-button`): plain text, 28 px tall,
  8 px inline padding, 6 px radius (`--radius-md`), 13 px `--font-ui` (1.35 leading,
  tabular figures) in `--text-secondary`,
  no border box and no chevron; hovering paints `--hover` with `--text`, the open one
  `--pressed`. While one menu is open, pointing at another opens that one; a click outside
  or Escape closes it and Escape gives its button the focus back; the arrow keys move
  through the rows and Tab closes the menu. A menu that takes the focus as it opens (Audio's, More, `MenuButton`)
  marks its first row only when the keyboard opened it: Safari focuses no button on a mouse
  press, so it took that focus for the keyboard's and showed the row as chosen
  (`focusFirstRow`, `packages/ui/src/svelte/menu.ts`; 2026-12-22; `a menu opened with the
mouse marks no row where a press focuses no button (Safari)`, `packages/ui/tests/menu-button.test.ts`).
  A row chosen with the keyboard gives the focus to
  the menu's button before it runs, so a dialog it opens returns it there; one chosen with the
  mouse does not, so Space still reaches the canvas (the toolbar's More menu too). Acceptance:
  `a row chosen with the keyboard hands the focus to the menu button before it runs; Tab
closes` (`packages/ui/tests/menu-bar.test.ts`).
- **Menus** (`.gladoffice-menu`): the File menu's surface: `--surface`, 1 px `--border`,
  8 px radius, `--shadow-menu`, 4 px padding, at least 224 px wide and as wide as its longest row,
  2 px below the button and kept in the window: on a phone it moves in from the edge with
  an 8 px margin (Menus stay in the window; `menuAt`, `packages/ui/src/menu-position.ts`);
  rows 7 px 10 px with a 5 px radius, `--hover` on hover and
  keyboard focus, the shortcut in 12 px `--text-dim` at the row's end, a check in the kind
  colour on checkbox and radio rows, a danger row (Delete) in `--danger` with the same
  `--hover` fill, separators 1 px `--border`; 44 px rows on a touch
  screen; a 100 ms fade-in unless the user asks for reduced motion.
- **Toolbar buttons** (`.gladoffice-tool-button`): 28 px square icon buttons with a 16 px
  lucide glyph in `--text-secondary`, no border box, a 6 px radius, `--hover` on hover;
  the current or pressed one is in the kind colour on a 14 % fill of it. Each has an
  accessible name and a tooltip naming it (with its shortcut, if it has one). Groups are
  parted by a 1 px × 16 px `--border` divider (`.gladoffice-tool-separator`). A command
  with no obvious icon goes in a menu rather than becoming a text button.
- `packages/ui/src/svelte/MenuBar.svelte` draws the menus from a list of entries
  (label, shortcut, disabled, checked, danger, separator) with this behaviour; an editor
  with a row the list cannot express (Image's Feather field) uses the same classes in its
  own markup.
- **Submenus** (owner decision, 2026-11-21, for Image's Adjustments and Image rotation): an
  entry with `entries` instead of `run` (`MenuBarSubmenu`) is a row that opens a submenu:
  `role="menuitem"`, `aria-haspopup="menu"`, `aria-expanded`, a `›` at its end; the submenu
  is a `role="menu"` panel with the menu's surface and rows (shortcuts and separators as in
  any menu), placed beside the row on the reading side and on the other side when the window
  has no room (`submenuOf`, `packages/ui/src/menu-position.ts`, as the right-click menus'
  submenus), so it opens toward the window's middle. It opens on hover, a click, Enter,
  Space or → (← right to left, the focus on its first row); ↑ ↓ Home End move in it; ← (→
  right to left) or Escape closes it only and gives its row the focus back (the menu bar's
  own Escape leaves a key from inside a submenu to it); pointing at or focusing another row
  of the menu closes it; a row runs and closes the whole menu. Its code
  (`packages/ui/src/svelte/MenuBarSubmenu.svelte`) is the entry's `view`, imported by the
  editor with its own lazily loaded rows, so the bar in every first open carries only the
  few bytes that draw it (about 80 B Brotli with the Escape rule) and an editor whose menus
  have none never loads it. Acceptance: `a submenu row opens its menu beside
it on hover, click or the arrow key, and Escape closes only the submenu`
  (`packages/ui/tests/menu-bar.test.ts`).
- **Library button** (owner decision, 2026-11-17): right after Quick access, Music, Image,
  SVG and Audio show one button that opens their library to insert from it, drawn by the
  shared `packages/ui/src/svelte/LibraryButton.svelte`: a 16 px stroked icon of one family
  (Music's library icon is the reference), a short label beside it (hidden at 760 px and
  narrower, where the name stays its accessible name), and a tooltip. Music: **Library**
  (the music library; unchanged look); Image: **Image library** (the image library picker in
  insert mode); SVG: **Assets** (the SVG assets picker in insert mode); Audio: **Sound
  effects** (the built-in sound effects at the playhead; Audio's former Sound effects
  button moves here, Import audio stays). Music's, Image's and SVG's buttons open a route, so
  each is a link to the library's address (Links to routes; Image and SVG: the insert
  address from the host's `libraryHref`); a modified click is the browser's. Acceptance: `the library button shows its icon,
short label and tooltip` (`packages/ui/tests/library-button.test.ts`), `<editor>: the
library button sits right after quick access` (`e2e/web/quick-access.spec.ts`, Image,
  SVG, Audio and Music), `Insert from image library opens the shell's image library to insert
here` (`packages/image-editor/tests/library.test.ts`) and `the Assets button is a link to the
shell library's insert address` (`apps/svg/src/components/MenuBar/MenuBar.svelte.test.ts`).
- **Slider field** (owner decisions, 2026-11-23 and 2026-11-24;
  `packages/ui/src/svelte/SliderField.svelte`): a value with a slider is a number field with a
  small dropdown arrow, exactly Photoshop's Opacity control. The field takes a typed value (an
  empty or half-typed field, or one out of range while typing, changes nothing; Enter or
  leaving the field clamps it to the range and sets it) and ArrowUp/ArrowDown step it. An
  optional unit (%, px, °) sits inside the field's box, right after the number, which then
  ends at the box's end; the arrow sits outside the box. Only the number is text: the unit
  lies over the field and takes no pointer, so a press, a double click or Select all reaches
  the number alone, the caret never enters the unit and typing never changes it (a press on
  the unit lands in the field's end, the caret after the number).
  The slider shows, in a popover under the field kept in the window (`dropdownOf`, Menus
  stay in the window), and above it where it would lie on a dialog's buttons (`the slider never
covers the buttons of its dialog`), whenever the focus is in the component (the number, the slider, the
  arrow) and hides when the focus leaves it or on a press outside. Showing it never moves the
  focus: it stays in the number, so typing works at once. Escape hides it and keeps (or
  gives back) the focus in the number, and goes no further (it never closes a dialog around
  it); a press in the number, the arrow or Alt+ArrowDown shows it again. The slider is out of
  the Tab order, so the field is one Tab stop; as in the ARIA combobox pattern with a dialog
  popup, Alt+ArrowDown in the number moves the focus into the slider, the arrow keys move it,
  and Enter or Escape gives the number the focus back. The arrow is a visual affordance out
  of the Tab order: a press on it shows the slider and focuses the number (on touch it takes
  no focus, so no on-screen keyboard rises; a press outside hides it), and a press while the
  slider shows hides it. The value follows the slider live (`oninput`), and `onchange` comes
  once when a drag ends, so an undoable value is one step a drag; a typed value reports it
  once too, when the field is left (`leaving the field reports a typed value once, also
without a change event (WebKit)`), and one typed back to what it was reports nothing
  (`a value typed back to what it was reports nothing when the field is left`). A mixed field applies
  a typed value even when it matches the slider's starting value. Props: value (bindable),
  min, max, step, unit, label (shown, or only the accessible name with `hideLabel`),
  oninput, onchange, disabled and data attributes for the field and the slider. The image
  editor uses it for every slider it has (image-editor.md, Look). Acceptance
  (`packages/ui/tests/slider-field.test.ts`): `the slider field takes a typed value and
ignores a half-typed one`, `the slider field clamps on Enter and steps with the arrow
keys`, `the slider shows while the focus is in the field and Escape hides it`, `a slider
drag sets the value live and changes once at the end`, `the unit sits inside the field and
only the number is text`; (`e2e/web/image-editor-layer-lock.spec.ts`, Chromium) `the layers
header row sets the opacity in one undo step`.
- **Loading** (2026-11-18, quality.md, Budgets): the pieces' code rides the File menu's chunk,
  so no first open gains a request, but their stylesheet (`menu-bar.css`) is not in that
  chunk's CSS: the first family piece drawn in a document puts it in that document's head,
  once, before every other stylesheet (`menuBarStyles`, `packages/ui/src/menu-bar-styles.ts`),
  so the Office and Artboard editors, which load the File menu but draw none of these
  pieces, load none of it. WebKit applies such a stylesheet late (below), when the buttons
  are already drawn, so the menu, toolbar and library buttons have no transition: with SVG
  Vector's blanket 150 ms colour fade they faded in from the browser's own grey on open.
  Their hover changes at once in every editor of the family. Acceptance: `the menu bar's
stylesheet goes into the document once, first, when a piece is drawn`, `the family's
buttons never fade in from the browser's own colours` (`packages/ui/tests/menu-bar.test.ts`).
- Each editor keeps its kind colour (`--accent`, or `--tool-accent` where the editor uses
  `--accent` for something else); colours come only from the theme tokens, light and dark;
  the row mirrors in right-to-left languages.
- Audio's row, which holds its whole toolbar, never wraps into a second line (Music's and
  Image's rows keep their wrapping for now). Where it is too narrow, its trailing toolbar
  groups fold into a "More" (…) menu at the row's end
  (`packages/ui/src/svelte/ToolbarOverflow.svelte`), which lists the folded commands as
  menu rows, and stays in the window, scrolling where it is longer; it closes when groups fold or unfold (`dropdownOf`; Acceptance:
  `a menu open while groups fold or unfold closes, and its button takes the focus`,
  `audio: the last command of the folded toolbar can be reached on a phone`,
  `e2e/web/audio.spec.ts`); the tab title and the shell's end of the header keep their room at 1280 and
  390 px. Each group carries its content width on the element itself (an inline
  `width: max-content`): WebKit does not apply a stylesheet put into the document while
  another one is still loading, so the row can be fitted while it is still a block, where a
  group is as wide as the row; a group folded on that measure is not measured again (the
  Slides status bar folded every view into More at 1280 px, and at 390 px left them out past
  the window's edge). For the same reason the row's gap is added to the groups' widths at
  each fit, not stored with a folded group's last width. Acceptance:
  `each group carries its content width on the element`,
  `a folded group is fitted with the row gap of the fit, not of its last measure`
  (`packages/ui/tests/toolbar-overflow.test.ts`); in WebKit, `e2e/web/slides-rail.spec.ts`,
  `slides-master.spec.ts` and `narrow.spec.ts` (Slides).

Acceptance: `the menu bar opens, switches and closes its menus like SVG's` and `menu rows
show shortcuts, checks and separators` (`packages/ui/tests/menu-bar.test.ts`); `the SVG
family's menu buttons, menus and toolbar buttons share one style` (`e2e/web/toolbar-family.spec.ts`,
Chromium, light and dark, at 1440 and 390 px, LTR and RTL: Image, Audio, Music, Code & Text,
SVG and a viewer match SVG's computed menu button, menu panel, row and toolbar button
values); the SVG editor's look is unchanged (`e2e/web/visual-diff.spec.ts`).

### Ribbon tabs

Owner decisions, 2026-11-09: the PDF and Sheets editors' ribbon tabs look like Docs'
tabs. Docs is the reference; all three carry the shared `gladoffice-ribbon-tab` class
from `packages/ui/src/file-menu.css` (beside the File row), and no editor restyles it:

- a 28 px button in the File row (above), 9 px inline padding, 13 px semibold label in
  the File menu's font and the ribbon's text colour (`--text-primary`), no fill and no
  border box;
- hovering tints the label in the editor's accent (`--accent`: blue in Docs, green in
  Sheets, red in PDF) and paints no box; the browser's own focus ring shows keyboard
  focus;
- the current tab's label is in the accent, with a 2.5 px accent underline as wide as
  the label, at the button's foot. While the ribbon is collapsed no tab is marked.
  Sheets' contextual tabs (Chart Design) keep their accent-coloured label;
- the File row and the command panel below it share one background, so the current
  tab is not a folder tab joined to the panel; a 1 px line closes the ribbon.

Acceptance:

- `Docs, Sheets and PDF ribbon tabs share one style` (`packages/ui/tests/file-menu.test.ts`).
- `Sheets and PDF ribbon tabs look like Docs' in <theme> <language>`
  (`e2e/web/file-menu.spec.ts`), light/dark and English/Arabic: the current and an idle
  tab agree in font, padding, height, colours, border and underline, and the File row
  shares the panel's background.

## Acceptance (test names)

- `home lists the eleven categories in order`
- `every editor has a File menu on <platform>`, Linux and macOS: a new document of each
  kind, and an opened PDF, shows the File menu (`e2e/web/file-menu.spec.ts`)
- `the language menu opens on hover and on tap`
- `switching language updates shell and open editors without a reload`
- `switching language keeps unsaved work in place`
- `a first visit follows the system theme; a choice persists`
- `right-to-left languages mirror the header`
- `dropping a file opens it in the matching editor`
- `an editor's own opening progress lifts the loading screen until it ends`
- `the file picker includes Design projects and all registered editors`
- `an unknown text file opens in Code & Text`
- `unsaved work survives a reload and is offered on close`
- `Ctrl+K opens the command palette and runs a command`
- `an editor's own Ctrl+K wins over the command palette`
- `an editor never pulls focus out of an open shell menu`
- `the initial JavaScript stays under the budget` and
  `editor code in the initial shell fails the build check`
  (`tools/tests/check-web-build.test.mjs`; `tools/check-web-build.mjs` applies them to
  every web build)
- `<Editor> <export> goes through the shell and stays out of recent files`, one per
  editor (`e2e/web/shell-exports.spec.ts`): Docs Export HTML, Sheets Export CSV, PDF
  Convert to images, Code Export as Word, Design Export PNG, Slides Export PowerPoint.
  Each cancels at the shell's picker first (nothing written, no error), then saves; the
  editor frame never opens a picker or starts a download of its own. Unit:
  `a page editor exports through the shell export, never a save`
  (`apps/web/tests/workspace-page-export.test.ts`).
- `no agent dock loads until a provider is configured or the AI button opens it`
- `the Docs dock chip AI Summarize sends its trusted prompt`, `the Sheets dock chip AI Check
sends its trusted prompt`
- `the agent dock runs a mocked Docs edit and undoes the whole run`
- `Undo run says to undo later edits first when the run is not the latest change`
- `Stop cancels a slow agent stream`
- `each tab keeps its own agent conversation and closing a tab disposes it`
- `a PDF chip in the empty dock fills the trusted prompt and Send sends it`
- `the agent dock fits a phone screen as a bottom sheet`
- `the agent dock follows the shell language and theme live`
- `the command palette opens the agent dock`
- `New chat clears the conversation and keeps Undo run`
- `the Docs batch edit queue is shown and sent from the dock`

Unit tests (`apps/web/tests/agent-dock.test.ts`):

- `dock creates one model per session and disposes it when the session ends`
- `switching tabs deactivates the previous model and keeps each history`
- `one launcher per tab session routes editor launches`
- `a launch whose tab becomes inactive while it inspects is refused`
- `launch failures leave the composer untouched and are reported once`
- `send-preset resolves only trusted presets for the tab kind`
- `attachments register only picked files with the tab session registry`
- `removing an attachment chip frees it in the tab session registry`
- `dispose releases every model`
- `a failed launch releases its captured selection`
- `New chat abandons the writer, releases queued selections and clears the session`
- `a Docs tab's model drives the remote edit queue and confirms Clear`
- `the OCR toggle reaches only its own tab session`

Component tests (`apps/web/tests/components/agent-dock.test.ts`, client-compiled
Svelte in jsdom):

- `the dock never sends on mount, tab switch, language or theme change`
- `an explicit open focuses the composer; Escape closes and returns focus`
- `an editor launch opens the dock with the captured selection`
- `a failed editor launch leaves the dock closed and reports it`
- `the attach button registers picked files with the tab session registry`
- `after Forget the dock keeps the conversation, then shows only the key tab`
- `without a usable configuration the dock is the key tab alone, on a tab and on Home`
- `with a usable configuration the dock opens on the assistant tab, on Home too`
- `a tab whose editor has no agent session shows the shell conversation, and closing a tab removes its panel`
- `a Home run that brings a document forward keeps running in the shell conversation`
- `New chat in the dock footer clears the transcript and keeps the draft`
- `queue Clear asks in a shell dialog and Cancel keeps every row`
