---
id: glitch
dimension: style
name: "Glitch art"
summary: "RGB channel splits, pixel sorting, corrupted blocks and scanlines, a broken signal made beautiful."
swatch: ["#0B0B12", "#F2F2F2", "#FF2E63", "#08D9D6", "#7A5CFF"]
winsBack: [cyan-neon-on-black]
finish: [matte]
tier: full
---

## How it works
Start from a clear image of the subject and corrupt it on purpose. Shift the red, green and blue channels a few pixels apart so edges fringe in colour. Smear horizontal bands with pixel sorting. Replace rectangles with displaced or repeated blocks, as a broken video file does. Overlay fine scanlines. The subject must still be recognisable under the damage.

## Texture and composition
Damage works best in bands: a few horizontal stripes of heavy distortion and calm areas between them. Keep the background dark so colour fringes glow. Let one strong shape remain intact as the anchor. Put text on a calm, undistorted band on the left. Choose two accent colours for the channel fringes and keep everything else desaturated, so the damage reads as deliberate rather than noisy.

## As an accent
Borrow only an RGB-split edge on one heading or image, applied once.

## Avoid
Glitching everything until the subject disappears, readable text in the corruption, random noise without structure, constant animated flicker.

## Image prompt template
`Digital glitch art of {subject}: RGB channel splits, horizontal pixel sorting, datamosh blocks and fine scanlines over a recognisable image, dark background, a few calm undistorted bands. No text, no logos, no people, no faces.`

## Code notes
Generated rasters carry the main images. Small effects can be CSS: duplicated text layers offset by 2 px in cyan and magenta with `mix-blend-mode: screen`. Never animate flicker by default; respect reduced motion. Monospace is allowed for data, not as decoration.
