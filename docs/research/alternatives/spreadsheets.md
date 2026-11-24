<!-- SPDX-License-Identifier: Apache-2.0 -->

# Spreadsheets: GladOffice Spreadsheet and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). Suite-wide rows (price, platforms, account, privacy) are
explained in [office-suite.md](office-suite.md).

| | GladOffice Spreadsheet | Microsoft Excel | Google Sheets | LibreOffice Calc | WPS Spreadsheets |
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
| Security: scripts and macros | xlsm keeps `vbaProject.bin` as it is; macros never run | VBA runs when enabled; internet files blocked by default; Office Scripts in the cloud | Apps Script asks for authorization | Macros blocked unless signed and trusted (default) | VBA in some editions; ? |
| Main formats | Opens xlsx, xlsm, xls, ods, xltx, xltm, xlsb, Numbers, csv, tsv, json; saves xlsx, xlsm, xls, ods; exports PDF, CSV, TSV, HTML, JSON | xlsx and variants, xls, xlsb, ods, csv, PDF | Google Sheets; xlsx, ods, csv, tsv, PDF, html | ods native; xlsx, xls, csv, PDF | xlsx, xls, et, csv, PDF |
| Formulas and recalculation | Excel-compatible formulas, recalculated by a Rust engine compiled to WebAssembly | Reference (incl. dynamic arrays, LAMBDA, Python in Excel) | Large function set, some Google-only | Large function set | Excel-compatible |
| Charts, pivot tables, conditional formatting | Charts, PivotTable dialog (file pivots kept on save), conditional formatting | Full | Yes | Yes | Yes |
| Size limits | Workbook capped at 128 MiB compressed, 256 MiB decoded | 1,048,576 rows × 16,384 columns | 10 million cells per spreadsheet | 1,048,576 rows × 16,384 columns | ? |
| Version history | Last 20 saves kept locally | OneDrive versions | Full cloud history | Manual | Cloud history |
| AI features and BYOK | Optional assistant edits cells and sheets as undoable operations; BYOK, local ACP agents, Copy prompt, MCP | Copilot (no BYOK) | Gemini (no BYOK) | None | WPS AI (paid; no BYOK) |
| Templates / assets | Spreadsheet templates in the shared library | Large | Gallery | Few | Large |
| Languages | 21 | 90+ | Many | 100+ | ? |
| Collaboration | None | Real-time co-authoring | Real-time, the reference | None | Cloud co-editing |
| Notable limits | Alpha; parts of the interface do not yet follow the dark theme; no macro editor or VBA runtime; .xlsb and Numbers open only | Subscription; cloud default | Size limit; Office fidelity | No real-time collaboration | Ads; privacy unclear |

## Sources

- See [office-suite.md](office-suite.md) for prices and platforms.
- Excel limits: <https://support.microsoft.com/en-us/office/excel-specifications-and-limits-1672b34d-7043-467e-8e27-269d656771c3>
- Google Sheets cell limit: <https://support.google.com/drive/answer/37603>
- LibreOffice Calc row and column limit (since 7.4): <https://wiki.documentfoundation.org/ReleaseNotes/7.4>
- GladOffice: `docs/spec/editors/spreadsheet.md` (engine, limits, xlsm), `README.md` (Release
  status), `apps/web/src/shell-registry.ts` and `packages/platform/src/conversions.json` (formats).
