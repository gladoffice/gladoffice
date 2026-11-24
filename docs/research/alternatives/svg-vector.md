<!-- SPDX-License-Identifier: Apache-2.0 -->

# SVG vector: GladOffice SVG Vector and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). Affinity Designer is now the vector studio of the single
free Affinity app.

| | GladOffice SVG Vector | Illustrator | Inkscape | Affinity (Designer studio) | VectorCraft (ArtCraft) |
|---|---|---|---|---|---|
| Open source / licence | Yes: MIT and Apache-2.0 | No: proprietary | Yes: GPL-2.0-or-later (?) | No: proprietary, free | Yes: MIT OR Apache-2.0 |
| Price | Free | About $22.99/mo single app (?); in Creative Cloud Pro $69.99/mo | Free | Free; AI needs Canva premium | Free |
| Web version | Yes, no sign-in | Illustrator on the web (beta?), account | No | No | WebAssembly build |
| PWA | Yes, offline after install | No | n/a | n/a | ? |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS | Windows, macOS, Linux (1.4.4, 2026-05) | Windows, macOS | Windows, macOS, Linux, FreeBSD |
| Mobile app | No (phone layout on the web) | iPad | No | iPad (2026-11) | No |
| Account required | No | Yes | No | Yes (Canva account) | No |
| Works offline | Yes after install | Yes (licence checks) | Yes | Yes once activated | Yes |
| Where files live | On the device | Local or Creative Cloud | On the device | On the device | On the device |
| Privacy: no tracking | No telemetry, analytics or ads | Usage data | No telemetry | Content not used to train AI (Affinity) | No telemetry stated |
| Security: scripts | SVG import drops scripts, frames, event handlers and `javascript:` addresses (a top-level `<script>` is kept in the file but never run); loads nothing from other sites; Lottie expressions never evaluated | Scripts run on user action | SVG scripts are kept; Inkscape does not run them while editing (?) | ? | ? |
| Main formats | SVG; opens Lottie/dotLottie JSON; exports PNG, PDF, Lottie JSON, dotLottie, MP4, WebM, GIF | AI, PDF, EPS, SVG, raster | SVG native; PDF, EPS, AI (import), PNG, DXF and more | .af; SVG, PDF, EPS, AI (import), PSD | .vectorcraft; SVG, PDF, AI (PDF-compatible), EPS, DXF, PSD export; opens Affinity files |
| Pen, booleans, text | Pen and path editing, booleans, text | Full, Shape Builder | Full, path effects | Full | Pen, Pathfinder, Shape Builder; bidirectional text; CJK vertical missing |
| Animation | Keyframes, bones and inverse kinematics, plays as a standard animated SVG; Lottie import and export | No (After Effects for that) | No | No | Not mentioned |
| Asset library | About 2,100 SVG assets (characters, animals, objects, animated stickers), many rigged to walk or run | Adobe Stock | Open Clip Art (extension) | Few | Bundled icons and fonts |
| AI features and BYOK | Assistant draws and edits through undoable operations (shapes, paths, keyframes, bones); BYOK, ACP, Copy prompt, MCP | Firefly vector generation (credits; no BYOK) | None built in | Canva AI (paid) | MCP server for agents; no generative AI |
| Languages | 21 | Many | 80+ (?) | ? | ? |
| Collaboration | None | Cloud documents, comments | None | None | None |
| Notable limits | Alpha; one artboard per file (?); no CMYK or print prepress | Cost; subscription | Slower with large files (improved in 1.4.4) | Account needed | Alpha |

## Sources

- Inkscape 1.4.4: <https://ubuntuhandbook.org/index.php/2026/05/inkscape-1-4-4-released-with-new-palette-performance-boost/>
- Affinity: <https://canva.com/newsroom/news/all-new-affinity>, <https://www.redsharknews.com/affinity-ipad-free-design-app>
- VectorCraft: <https://github.com/storytold/vectorcraft>
- Illustrator price: <https://www.thepricer.org/how-much-does-adobe-creative-cloud-cost/> (single-app figure not confirmed on Adobe's pages)
- GladOffice: `docs/spec/svg-editor.md` (File format, Import safety, Lottie import, AI),
  `docs/spec/svg-bones.md`, `docs/spec/svg-asset-library.md`.
