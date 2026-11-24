<!-- SPDX-License-Identifier: Apache-2.0 -->

# Design: GladOffice Design and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). ArtCraft lists FigCraft (interface design, early alpha) and
DesignCraft (layout, in development); neither was mature enough to compare here.

| | GladOffice Design | Canva | Figma | Adobe Express |
|---|---|---|---|---|
| Open source / licence | Yes: Apache-2.0 | No: proprietary | No: proprietary | No: proprietary |
| Price | Free | Free; Pro $144/yr or $18/mo; Business $250/person/yr | Free Starter; Professional $16 per Full seat/mo (annual); Organization $55, Enterprise $90 | Free (250 generative credits/mo); Premium $9.99/mo; Firefly Pro $19.99/mo |
| Web version | Yes, no sign-in | Yes, account | Yes, account | Yes, account |
| PWA | Yes, offline after install | ? | No | ? |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS | Windows, macOS | No (web) |
| Mobile app | No (phone layout on the web) | iOS, Android | iOS, Android (viewing, mirroring) | iOS, Android |
| Account required | No | Yes | Yes | Yes |
| Works offline | Yes after install | Partly (scope: ?) | No | No |
| Where files live | On the device (.glad) | Canva cloud | Figma cloud | Adobe cloud |
| Privacy: no tracking | No telemetry, analytics or ads | AI training setting; default for Free/Pro disputed | Content training on by default for Starter/Professional teams (admins can turn it off), off for Organization/Enterprise | Adobe states it does not train Firefly on customer content |
| Security: scripts | Embeds load only after Preview, in sandboxed frames without same-origin; SVG scripts never run | n/a (cloud documents) | Plugins run in a sandbox with user approval | n/a |
| Main formats | .glad; opens Visio and Publisher files; exports PNG, JPG, PDF, SVG, HTML, PPTX, DOCX, MP4, WebM, GIF, APNG, WebP | Exports PNG, JPG, PDF, SVG, MP4, GIF, PPTX | .fig; exports PNG, JPG, SVG, PDF | Exports PNG, JPG, PDF, MP4 |
| Templates and styles | About 12,100 templates (posters, social posts, resumes, invitations, cards…), 1,100 styles with "start blank in a style" | Very large (part paid) | Community files | Large (part paid) |
| Pictures and assets | 33,700 CC0 pictures, 2,100 SVG assets with skeletons, icons; works may be used for any purpose without attribution | Large stock library (part paid) | Community assets; Unsplash plugin etc. | Adobe Stock (part paid) |
| Background removal, picture editing | On-device background removal; full image editor on any picture | Yes (Pro) | Yes (AI) | Yes |
| Animation and video export | Animate panel, auto-animate, MP4/WebM/GIF export | Yes | Prototype animation; no video export | Yes |
| Print and brand features | Print and PDF; no brand kit or print service | Brand kit, print orders | Variables, libraries | Brand kits (Premium) |
| AI features and BYOK | Assistant designs and edits through undoable operations; design review; BYOK, ACP, Copy prompt, MCP; no image generation | Magic Studio, Canva AI (no BYOK) | Figma AI, Make (credits; no BYOK) | Firefly generation (credits; no BYOK) |
| Languages | 21 | 100+ (?) | ? | ? |
| Collaboration | None | Real-time, comments | Real-time, the reference | Shared projects |
| Notable limits | Alpha; no collaboration; no generative pictures | Cloud only; account | Interface design focus; cloud only | Cloud only; account |

## Sources

- Canva: <https://piktochart.com/blog/canva-pricing-2026-costs-raised/>, <https://www.canva.com/en_in/trust/privacy/>,
  <https://redact.dev/blog/canva-ai-training-opt-out>
- Figma prices and AI training defaults: <https://www.figma.com/pricing/>, <https://www.figma.com/pricing-faq/>,
  <https://www.figma.com/ai/our-approach/>, <https://help.figma.com/hc/en-us/articles/17725942479127>
- Adobe Express: <https://www.adobe.com/express/pricing>
- GladOffice: `docs/spec/editors/design.md` and its parts under `docs/spec/editors/`,
  `docs/spec/stylepick.md`, `docs/spec/libraries.md`, `README.md` (Libraries, Licence).
