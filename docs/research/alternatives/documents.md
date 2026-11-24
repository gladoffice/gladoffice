<!-- SPDX-License-Identifier: Apache-2.0 -->

# Documents: GladOffice Document and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). Rows that are the same for the whole suite (price, platforms,
account, privacy) are explained in [office-suite.md](office-suite.md).

| | GladOffice Document | Microsoft Word | Google Docs | LibreOffice Writer | WPS Writer |
|---|---|---|---|---|---|
| Open source / licence | Yes: Apache-2.0 | No: proprietary | No: proprietary | Yes: MPL-2.0 | No: proprietary |
| Price | Free | Microsoft 365 plan; free on the web | Free; Workspace plans | Free | Free with ads; Pro paid |
| Web version | Yes, no sign-in | Yes, Microsoft account | Yes, Google account | No | Yes, account |
| PWA | Yes, offline after install | Installable; no offline editing | Docs Offline in Chrome | n/a | ? |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS | None | Windows, macOS, Linux | Windows, macOS, Linux |
| Mobile app | No (phone layout on the web) | iOS, Android | iOS, Android | No official app | iOS, Android |
| Account required | No | Yes except perpetual desktop | Yes | No | For cloud features |
| Works offline | Yes after install | Desktop | Limited | Yes | Desktop |
| Where files live | On the device | OneDrive or local | Google Drive | On the device | Local or WPS Cloud |
| Privacy: no tracking | No telemetry, analytics or ads | Required diagnostic data | Usage data; not used for ads | No telemetry by default | Ads in free tier; ? |
| Security: scripts and macros | docm/dotm macros kept as data, never run; saving as docx/dotx removes them with a notice | VBA runs when enabled; internet files blocked by default | Apps Script asks for authorization | Macros blocked unless signed and trusted (default) | ? |
| Main formats | Opens docx, docm, dotx, dotm, doc, odt, rtf, Pages, md, html, txt; saves docx/docm/dotx/dotm/doc/odt/rtf; exports PDF, HTML, PNG, Markdown, text, EPUB | docx and variants, doc, odt, rtf, PDF (also edits PDF), html, txt | Google Docs; docx, odt, rtf, PDF, txt, html, EPUB, Markdown | odt native; docx, doc, rtf, PDF, EPUB, html | docx, doc, wps, PDF |
| Track changes and comments | Yes: Track Changes, comments, compare two versions | Yes | Suggestions, comments, version history | Yes | Yes |
| Styles, fields, references | Styles, page setup, headers and footers, columns, fields, references UI | Full | Basic styles, footnotes, citations | Full | Most Word features |
| Word fidelity | Good for most files; pagination differs from Word for some documents (known limit) | Reference | Partial after round trip | Good, layout differences in complex files | Good |
| Mail merge | Only through the CLI/MCP `merge` command | Yes | Add-ons | Yes | Yes |
| Version history | Last 20 saves kept locally; preview, restore and compare | OneDrive versions | Full cloud history | Manual versions in ODF | Cloud history |
| AI features and BYOK | Optional assistant edits the document as undoable edits; BYOK, local ACP agents, Copy prompt, MCP | Copilot (no BYOK) | Gemini (no BYOK) | None | WPS AI (paid; no BYOK) |
| Templates / assets | Shared template library (resumes, letters, reports among about 12,100), CC0 pictures | Large | Gallery | Few | Large, many paid |
| Languages | 21 | 90+ | Many | 100+ | ? |
| Collaboration | None | Real-time co-authoring | Real-time, the reference | None | Cloud co-editing |
| Notable limits | Alpha; pagination differences; .doc/.odt/.rtf go through a converter loaded on use | Subscription; cloud default | Office fidelity; needs an account | No real-time collaboration | Ads; privacy unclear |

## Sources

- See [office-suite.md](office-suite.md) for prices and platforms.
- Word macro blocking (files from the internet): <https://learn.microsoft.com/en-us/microsoft-365-apps/security/internet-macros-blocked>
- LibreOffice macro security levels: <https://help.libreoffice.org/latest/en-US/text/shared/optionen/macrosecurity_sl.html>
- GladOffice: `docs/spec/editors/document.md`, `docs/spec/docs-format-entry.md` (macros),
  `docs/spec/version-history.md`, `docs/spec/cli-merge.md`, `apps/web/src/shell-registry.ts` and `packages/platform/src/conversions.json` (format lists).
