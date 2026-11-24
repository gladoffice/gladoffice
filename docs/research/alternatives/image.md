<!-- SPDX-License-Identifier: Apache-2.0 -->

# Image: GladOffice Image and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md).

| | GladOffice Image | Photoshop | Photopea | GIMP | PhotoCraft (ArtCraft) |
|---|---|---|---|---|---|
| Open source / licence | Yes: MIT and Apache-2.0 | No: proprietary | No: proprietary, freemium | Yes: GPL-3.0 | Yes: MIT OR Apache-2.0 |
| Price | Free | About $22.99/mo single app (third-party figure); in Creative Cloud Pro $69.99/mo | Free with ads; Premium about $5/mo | Free | Free |
| Web version | Yes, no sign-in | Photoshop on the web, Adobe account | Yes, no account | No | WebAssembly build |
| PWA | Yes, offline after install | No | Reports conflict on offline use | n/a | ? |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS | No | Windows, macOS, Linux (3.2, 2026-03) | Windows, macOS, Linux, FreeBSD |
| Mobile app | No (phone layout on the web) | iOS, Android | Mobile browser | No | No |
| Account required | No | Yes | No (Premium needs one) | No | No |
| Works offline | Yes after install | Yes (licence checks) | ? | Yes | Yes |
| Where files live | On the device | Local or Creative Cloud | In the browser (files stay local); optional PeaDrive | On the device | On the device |
| Privacy: no tracking | No telemetry, analytics or ads | Usage data; Adobe states no Firefly training on customer content | Ads in free tier | No telemetry | No telemetry stated |
| Security: scripts | Opened pictures are decoded as data; no scripts | Scripts and plug-ins run with user action | ? | Python/Script-Fu plug-ins run when the user calls them | ? |
| Main formats | Opens PNG, JPEG, WebP, GIF (frames), AVIF, TIFF, PSD, BMP, ICO, TGA, HEIC/HEIF, JPEG XL (where the browser decodes it), camera RAW (embedded preview only), SVG, a PDF page; saves PNG, JPEG, WebP, GIF, AVIF, TIFF, PSD, BMP, TGA; exports ICO | PSD/PSB and all common formats, full RAW through Camera Raw | PSD, XCF, Sketch, XD, AI, many more | XCF; PSD, most raster formats, RAW through darktable/RawTherapee | PSD/PSB, OpenRaster, PNG, JPEG, TIFF, WebP, EXR, HDR and more; reads PDN, XCF, KRA, HEIC, Affinity |
| Layers, groups, masks | Yes: blend modes, layer masks, nested groups, lock | Full, incl. smart objects | Full | Yes, incl. masks and groups | Yes, incl. clipping masks, vector masks, smart objects |
| Adjustment layers and styles | Adjustment layers, layer styles | Full | Yes | Non-destructive filters (since 3.0) | 16 adjustment layers, layer styles |
| PSD round trip | Blend modes, masks, groups, lock and the adjustment layers ag-psd supports kept both ways; others written as pixels | Reference | Strong | Partial | Read and write PSD/PSB |
| Text and shape layers | Text layers, shape layers (vector source) | Full | Yes | Text layers; vector layers (3.2) | Point and paragraph text, shape layers, pen |
| AI fill and selection | On-device AI fill (MI-GAN), background removal (U²-Net), select subject, OCR; no text-prompted generation | Generative Fill and Expand (Firefly credits) | AI features with credits (free use limited) | No built-in AI | Select Subject on device; no generative AI |
| Animation | Frames, timeline, GIF/APNG/WebP export | Timeline | Yes | Layers as frames | ? |
| AI assistant and BYOK | Assistant edits through undoable operations; BYOK, ACP, Copy prompt, MCP | Firefly (no BYOK) | ? | n/a | No |
| Templates / assets | 33,700 CC0 pictures in the image library | Adobe Stock (paid) | Templates (?) | No | Bundled open assets |
| Languages | 21 | Many | 40+ (?) | 80+ (?) | ? |
| Collaboration | None | Cloud documents, comments | None | None | None |
| Notable limits | Alpha; light editor compared with Photoshop; RAW opens as the embedded preview only; no CMYK | Cost; subscription | Ads; closed | Learning curve; no CMYK in the core (?) | Early alpha: "not yet a Photoshop replacement" |

## Sources

- Photoshop price: <https://www.thepricer.org/how-much-does-adobe-creative-cloud-cost/>
- Photopea: <https://en.wikipedia.org/wiki/Photopea>, <https://shotkit.com/photopea-review/>
- GIMP 3.2: <https://gimp.org/news/2026/03/14/gimp-3-2-released>, <https://www.gimp.org/release-notes/gimp-3.2.html>
- PhotoCraft: <https://github.com/storytold/photocraft>
- GladOffice: `docs/spec/image-editor.md` (Full image editor, Formats, AI), `README.md` (On-device AI).
