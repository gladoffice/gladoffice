<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF: GladOffice PDF and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md).

| | GladOffice PDF | Adobe Acrobat | Foxit PDF Editor | Smallpdf | Stirling-PDF | LibreOffice Draw | PdfCraft (ArtCraft) |
|---|---|---|---|---|---|---|---|
| Open source / licence | Yes: MIT and Apache-2.0 | No: proprietary (Reader free) | No: proprietary (Reader free) | No: proprietary | Partly: MIT-based core plus files under a non-free Stirling PDF User License (build flags leave them out) | Yes: MPL-2.0 | Yes: MIT OR Apache-2.0 |
| Price | Free | Acrobat Pro about $19.99/mo (annual) | Editor about $159.99/yr (Editor+ per Foxit's teams page); monthly from about $10.99 | Free tier; Pro about $12 to $15/mo (sources disagree) | Free self-hosted up to 5 users; Pro $8, Enterprise $12 per user/mo | Free | Free |
| Web version | Yes, no sign-in | Yes, account | Yes, account | Yes (free tier limited) | Yes, self-hosted server | No | WebAssembly build |
| PWA | Yes, offline after install | No | No | ? | ? | n/a | ? |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS | Windows, macOS, Linux (?) | Windows, macOS | Desktop app: ? (mainly a server) | Windows, macOS, Linux | Windows, macOS, Linux, FreeBSD |
| Mobile app | No (phone layout on the web) | iOS, Android | iOS, Android | iOS, Android | No | No | No |
| Account required | No | For Pro and cloud | For subscriptions | Beyond the free tier | Depends on the server's set-up | No | No |
| Works offline | Yes after install | Desktop | Desktop | No (web upload) | On the own server | Yes | Yes |
| Where files live | On the device; processed in the browser | Local or Adobe cloud | Local or Foxit cloud | Uploaded to Smallpdf's servers | On the own server | On the device | On the device |
| Privacy: no tracking | No telemetry, analytics or ads | Usage data; ? | ? | ? | Says it tracks nothing without consent; one flag turns analytics off (a 2025 tracking controversy reported by a reviewer) | No telemetry by default | ? |
| Security: PDF JavaScript | Form calculate and validate scripts run in QuickJS in a worker with a memory, stack and time cap and no host access; other document JavaScript is not run | PDF JavaScript runs; can be turned off in preferences | PDF JavaScript runs; can be turned off | n/a (server-side) | ? | Imports PDFs as drawings; no PDF scripts | Form JavaScript runs in a sandbox |
| Main formats | PDF; exports DOCX, PPTX, XLSX, PNG, JPG, text | PDF; exports Office, images | PDF; exports Office, images | PDF; converts to and from Office and images | PDF; converts to and from many formats | Opens PDF for editing as a drawing; exports PDF | PDF; DOCX export loses layout |
| Edit text in place | Yes | Yes | Yes | Basic | No (tools, not an editor) | Yes, layout often changes | Weak (its README) |
| Annotate, forms, sign | Annotations, form filling and field creation, signatures with certificates (PKCS#12) and verification | Full; Acrobat Sign | Full | Annotate, fill, e-sign | Some tools | Basic | Annotations strong; forms good (no XFA); basic digital signatures |
| OCR, redaction, compare | OCR (Tesseract, 21 languages, data from our own origin), redaction, compare | Yes | Yes | OCR (Pro) | OCR, redaction (tools) | No | OCR (limited beyond Latin), redaction |
| Pages and conversion | Insert, delete, rotate, reorder, merge; PDF to DOCX/PPTX/XLSX including scanned pages | Yes | Yes | Merge, split, compress, convert | Merge, split, compress, convert, many more | Page by page | Merge and split strong; no Office export |
| AI features and BYOK | Assistant edits the PDF through undoable operations; BYOK, ACP, Copy prompt, MCP | AI Assistant (paid add-on; no BYOK) | AI Assistant (no BYOK) | AI PDF chat (no BYOK) | ? | None | None stated |
| Languages | 21 | Many | Many | Many | Many (community) | 100+ | ? |
| Collaboration | None | Shared review, comments | Shared review | Sharing | Server users | None | None |
| Notable limits | Alpha; no XFA forms (warns) | Cost; account | Cost | Files leave the device; limits in free tier | Licence mix; server to run | Not a PDF editor at heart | Alpha; weak text editing |

## Sources

- Acrobat, Foxit, Smallpdf prices: <https://xodo.com/blog/adobe-acrobat-pricing-explained>, <https://www.foxit.com/teams>,
  <https://dupple.com/pricing/foxit>, <https://www.capterra.com/p/172606/Smallpdf/pricing/>
- Stirling-PDF licence, prices, telemetry: <https://stirlingpdf.com/pricing>, <https://docs.stirlingpdf.com/analytics-telemetry/>,
  <https://docs.stirlingpdf.com/FAQ/>, <https://isitreallyfoss.com/projects/stirling-pdf/>
- PdfCraft: <https://github.com/storytold/pdfcraft>
- GladOffice: `docs/spec/editors/pdf.md`, `docs/spec/pdf-form-filling.md`, `docs/spec/pdf-office-ocr.md`,
  `docs/spec/pdf-xfa-warning.md`, `apps/pdf/src/engine/forms/sandbox.ts`, `apps/pdf/src/engine/sign/`.
