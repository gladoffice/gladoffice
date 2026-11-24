<!-- SPDX-License-Identifier: Apache-2.0 -->

# Office suite: GladOffice and the alternatives

As of 2026-11-24. GladOffice is described as it is on the `motion/batch37` branch (Alpha,
`1.0.0-alpha.1`). "?" means we could not confirm the fact. Method and the shared rules
for every table: [README.md](README.md).

| | GladOffice (Alpha) | Microsoft 365 | Google Workspace | LibreOffice | ONLYOFFICE | WPS Office | GenOffice |
|---|---|---|---|---|---|---|---|
| Open source / licence | Yes: Apache-2.0 | No: proprietary | No: proprietary | Yes: MPL-2.0 | Yes: AGPL-3.0 (Desktop Editors, Docs Community); paid Enterprise/Developer editions | No: proprietary, freemium | Yes: Apache-2.0; `ee/` directory under a separate enterprise licence |
| Price | Free; no paid tier | Personal $9.99/mo, Family $12.99/mo (US); Premium $19.99/mo; free web apps with a Microsoft account | Free personal Google account; Business $7 / $14 / $22 per user per month (annual), $8.40 / $16.80 / $26.40 (flexible) | Free | Desktop free; Docs server Community free (self-hosted); cloud and Enterprise paid | Free with ads; Pro about $2.99/mo ($35.88/yr); WPS AI about $9.99/mo (sources disagree) | Free; AI through a Genspark sign-in (Genspark plans) or the user's own key |
| Web version | Yes, no sign-in | Yes, Microsoft account required | Yes, Google account required | No (Collabora Online is a separate product) | Yes, through DocSpace/Workspace or a self-hosted Docs server; account on that server | Yes, account required | No |
| PWA (installable, offline) | Yes: installable; "Download & storage" keeps each editor (or everything) for offline use | Installable web app; editing offline needs the desktop apps | Installable; offline editing through Chrome's Docs Offline setting | n/a | ? | ? | n/a |
| Desktop app | Windows, Linux (macOS planned for Beta) | Windows, macOS | None (Drive for desktop syncs files only) | Windows, macOS, Linux | Windows, macOS, Linux | Windows, macOS, Linux | Windows, macOS, Linux |
| Mobile app | No native app (an Android build is planned for Beta); the web app has a phone layout | iOS, Android | iOS, Android | No official app (Collabora Office for Android/iOS is based on it) | iOS, Android | iOS, Android | No |
| Account required | No | For web, mobile and subscription; desktop apps need activation | Yes | No | No for Desktop Editors; yes for cloud/server | Not for basic desktop use; yes for cloud, sync and paid features | No for local editing; Genspark sign-in or own key for AI |
| Works offline | Yes after install (PWA or desktop); templates, library pictures and fonts load from GladOffice's own sites when first used | Desktop apps yes; web no | Limited (Docs Offline in Chrome) | Yes | Desktop yes | Desktop yes | Yes (editing) |
| Where files live | On the device (files on disk; recents and recovery copies in browser storage, never synced) | OneDrive by default; local files on desktop | Google Drive | On the device | On the device (desktop) or the chosen server/cloud | Local or WPS Cloud | On the device |
| Privacy: no tracking | No telemetry, analytics or ads; no third-party request at runtime except the user's own AI provider after they set a key and press Send, and embeds after Preview; the desktop app checks GitHub for updates about once a day (can be turned off) | Required diagnostic data is always sent; optional data can be turned off; Microsoft says Microsoft 365 Copilot does not train foundation models on tenant data (consumer plans: ?) | Usage data collected; Google states Workspace data is not used for ads and Gemini for Workspace does not train models outside the customer's domain (business editions; consumer: ?) | No telemetry by default; optional update check | ? | Free tier shows ads; data practices: ? | Official builds send limited usage analytics by default (no content, names or paths, per the README); can be turned off in Settings |
| Security: scripts and macros | VBA in docm/xlsm/pptm is kept as data and never run; PDF form calculate/validate scripts run in a QuickJS sandbox in a worker with no host access; outside HTML/SVG is parsed into our model or shown in a sandboxed frame without same-origin; a separate content origin (`usercontent.gladoffice.com`) is in progress for Alpha | VBA runs on the desktop when enabled; macros in files from the internet are blocked by default; the web apps do not run VBA | Apps Script bound to a file asks for authorization before it runs; Office macros do not run | Macros (Basic, Python) do not run unless signed by a trusted source at the default "High" security level | Own JavaScript macros; VBA is not run | VBA in some editions; defaults: ? | ? |
| Main formats | docx/xlsx/pptx and their macro/template variants, doc/xls/ppt, odt/ods/odp, rtf, csv, PDF; opens Pages, Numbers, Keynote, Visio, Publisher | OOXML, legacy Office, ODF, PDF | Google formats; imports and exports OOXML, ODF, PDF | ODF native; OOXML, legacy Office, PDF export | OOXML native; ODF, legacy Office, PDF | OOXML, legacy Office, PDF; own formats | docx/xlsx/pptx (byte-preserving), PDF, Markdown, HTML; doc/xls/ppt, ODF and Hancom open as converted copies |
| Editors in the suite | Document, Spreadsheet, Presentation, PDF, Design, Website & App, Video, Image, SVG Vector, Code & Text, Music, Audio, and viewers | Word, Excel, PowerPoint, Outlook, OneNote, Clipchamp, Designer and more | Docs, Sheets, Slides, Forms, Vids, Gmail, Meet and more | Writer, Calc, Impress, Draw, Base, Math | Documents, Spreadsheets, Presentations, PDF editor, forms | Writer, Spreadsheets, Presentation, PDF | Docs, Sheets, Slides, PDF, Markdown and HTML; CLI and agent skill |
| AI features | Optional assistant in every editor, hidden until set up; edits are ordinary undoable edits; on-device background removal, AI fill, OCR and offline text to speech | Copilot (metered AI credits on consumer plans) | Gemini in every Business edition | None built in | AI module (beta in 10.0) | WPS AI (paid add-on) | Built-in agent; AI edits shown as tracked changes or diffs; Ask AI over starred files |
| Bring your own key | Yes: Anthropic, OpenAI, Gemini, DeepSeek, OpenRouter, any OpenAI-compatible endpoint; also local ACP agents, Copy prompt, and an MCP server/CLI for outside agents | No | No | n/a | Yes: the AI plugin/agent takes the user's own provider keys and local models | No | Yes: many providers and any OpenAI-compatible endpoint |
| Templates / assets | About 12,100 templates, 1,100 styles, 33,700 CC0 pictures, 2,100 SVG assets, 1,500 music pieces | Large template and stock library | Template gallery | Small; extensions site | Template gallery | Large template library, many paid | ? |
| Languages | 21 interface languages, switched live | 90+ | Many | 100+ | ? | ? | ? |
| Collaboration | None: no sharing, co-editing or cloud; comments and tracked changes in files only | Real-time co-authoring | Real-time co-editing, the reference | None built in | Real-time co-editing with a server | Cloud co-editing | None real-time; local MCP/HTTP server for agents |
| Notable limits | Alpha; few real users yet; Save As to another format drops undo history; Document pagination differs from Word for some files; parts of Spreadsheet do not follow the dark theme | Subscription for desktop apps; files in the cloud by default | Fidelity of Office files after round trips; needs a Google account | No real-time collaboration; no web version | AGPL obligations for modified server deployments | Ads in the free tier; privacy practices unclear | "In active development"; no web or mobile version; legacy formats never saved back |

## Notes for GladOffice

- Leads on: no account, no tracking, local files, the breadth of editors in one free app,
  bring-your-own-key AI and MCP access for outside agents, and the libraries.
- GladOffice is based on GenOffice (Apache-2.0); GenOffice is a desktop app with five
  editors, GladOffice adds the web/PWA, the creative editors and the libraries, and has no
  telemetry.
- Lags on: collaboration (none), maturity (Alpha), no mobile app yet, no macOS desktop app
  yet, and Office fidelity that has not been tested by many users.

## Sources

- GenOffice: <https://github.com/genspark-ai/genoffice> (README, read 2026-11-24)

- Microsoft 365 prices and Copilot credits: <https://office-watch.com/2026/microsoft-365-plans-overview/>,
  <https://microsoft.com/microsoft-365/blog/2025-01-16/copilot-is-now-included-in-microsoft-365-personal-and-family>,
  <https://microsoft.com/microsoft-365/blog/2025-10-01/meet-microsoft-365-premium-your-ai-and-productivity-powerhouse>
- Google Workspace prices: <https://workspace.google.com/pricing>,
  <https://knowledge.workspace.google.com/admin/billing/ai-features-and-pricing-updates-for-google-workspace-business-editions>
- LibreOffice 26.8.3 (2026-11-12) and its no-AI stance: <https://www.libreoffice.org/release-notes/>,
  <https://cybernews.com/tech/libreoffice-new-version/>
- ONLYOFFICE Desktop Editors 10.0 (2026-10) and its AI module: <https://www.onlyoffice.com/blog/2026/10/onlyoffice-desktop-editors-10>,
  <https://onlyoffice.com/blog/2025/08/meet-the-new-ai-agent-for-onlyoffice>
- WPS pricing and ads: <https://www.wps.com/blog/wps-office-the-deepseek-office-suite/>,
  <https://www.capterra.com/p/126794/WPS-Office/pricing/>, <https://www.techrepublic.com/article/news-libreoffice-vs-wps-office-free/>
- GladOffice: `README.md`, `docs/HANDOVER.md`, `docs/spec/architecture.md` (Outside content,
  OOXML family), `docs/spec/docs-format-entry.md`, `apps/pdf/src/engine/forms/sandbox.ts`,
  `.github/workflows/desktop-release.yml`, `docs/spec/mobile.md`.
