<!-- SPDX-License-Identifier: Apache-2.0 -->

# Website & App: GladOffice and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). GladOffice designs websites and app screens and exports
static HTML; it does not host sites. The others are hosted site builders.

| | GladOffice Website & App | Webflow | Framer | Wix | Figma Sites |
|---|---|---|---|---|---|
| Open source / licence | Yes: Apache-2.0 | No: proprietary | No: proprietary | No: proprietary | No: proprietary |
| Price | Free; hosting is the user's own | Free Starter; site plans Basic about $15/mo, Premium about $25/mo (annual, May 2026 restructure); workspace seats extra | Free (non-commercial); Basic about $10/mo, Pro $30/mo (annual) | Free with Wix ads and subdomain; Light $17, Core $29, Business $39, Business Elite $159/mo (annual) | In Figma's Full seat ($16/mo Professional) |
| Web version | Yes, no sign-in | Yes, account | Yes, account | Yes, account | Yes, account |
| PWA | Yes, offline after install | No | No | No | No |
| Desktop app | Windows, Linux (macOS for Beta) | No | ? | No | Windows, macOS (Figma app) |
| Mobile app | No (phone layout on the web) | No | No | Wix app (site management) | No |
| Account required | No | Yes | Yes | Yes | Yes |
| Works offline | Yes after install | No | No | No | No |
| Where files live | On the device (.glad); the exported site wherever the user puts it | Webflow cloud | Framer cloud | Wix cloud | Figma cloud |
| Privacy: no tracking | No telemetry, analytics or ads in the editor; exported sites carry no tracker unless the user adds an embed | ? | ? | Free sites show Wix ads | Content training on by default for Professional teams |
| Security: scripts | Form controls export with no JavaScript; user embeds load only after Preview in the editor; an exported site loads its embeds as usual | Custom code allowed (paid) | Code components | Velo code | ? |
| Main formats | .glad; exports a static site (HTML zip), PNG, JPG, PDF, SVG | Hosted; code export on paid plans | Hosted | Hosted; no export | Hosted on figma.site or a custom domain; no code export |
| Responsive layout | Auto layout and breakpoints; light and dark colours in exported sites; CSS-only responsiveness | Full CSS control, breakpoints | Breakpoints | Responsive editor | Breakpoints |
| Hosting, domains, CMS | None: the user hosts the exported files | Hosting, CMS, custom domains | Hosting, CMS, custom domains | Hosting, CMS, domains, e-commerce | Hosting; custom domains on paid plans (no apex domains, per help page); CMS: ? |
| Forms and interactions | Form controls posting to a form address set by the user; animations and auto-animate | Forms, interactions | Forms, interactions | Forms, apps | Interactions |
| App screens | Mobile app screen templates (design only, no app build) | No | No | No | No (Figma Make builds prototypes) |
| AI features and BYOK | Assistant builds and edits pages as undoable edits; BYOK, ACP, Copy prompt, MCP | AI site builder (credits since 2026-06-29; no BYOK) | AI site builder (credits; no BYOK) | AI site builder (no BYOK) | Figma AI (credits; no BYOK) |
| Templates / assets | Website and app templates in the shared library; CC0 pictures; SVG assets | Template marketplace | Template marketplace | Large template library | Few |
| Languages | 21 (editor) | ? | ? | Many | ? |
| Collaboration | None | Seats, roles | Real-time | Roles | Real-time |
| Notable limits | Alpha; no hosting, CMS, e-commerce or custom code | Cost and complexity | Hosted only | Hosted only, no export | Open beta (no general availability announced); no code export |

## Sources

- Webflow, Framer, Wix prices: <https://www.digidop.com/blog/webflow-site-pricing>, <https://brixtemplates.com/blog/webflow-vs-framer>,
  <https://websitesetup.org/wix-review/>, <https://playcode.io/blog/ai-website-builder-pricing>
- Figma Sites status, domains and export: <https://help.figma.com/hc/en-us/articles/31242845959703>,
  <https://help.figma.com/hc/en-us/articles/31414274019863>,
  <https://forum.figma.com/share-your-feedback-26/config-2025-figma-sites-is-here-let-s-hear-what-you-think-40303>
- GladOffice: `docs/spec/editors/website-app.md`, `docs/spec/auto-layout.md`,
  `docs/spec/responsive-web.md`, `AGENTS.md` (No third-party requests at runtime).
