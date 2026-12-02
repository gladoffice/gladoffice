---
id: vhs
dimension: style
name: "VHS home video"
summary: "A frame from a home videotape of the 1980s and 1990s: soft low-resolution picture, colour bleeding sideways, tracking noise along the bottom, warm washed colours and a blocky on-screen display."
swatch: ["#EDE6D6", "#1C1B22", "#C8483E", "#3C8DBC", "#E7B84A"]
tier: full
---

## How it works
Everything looks recorded on a home video cassette and played back on a television. The picture is soft and low in resolution, with reds and blues smearing a little to the right of their edges and a faint chroma shift between colour channels. A band of tracking noise wobbles along the bottom edge, the frame jitters slightly, and fine horizontal lines and grain run through it. Colours are warm and washed: creamy highlights, lifted blacks, slightly green or magenta casts. Subjects are ordinary moments filmed by hand, such as a birthday table or a beach, with imperfect framing. The interface is a blocky white or green on-screen display in a pixel or monospaced face, with symbols such as play and record.

## Texture and composition
Soft, warm and nostalgic. Frame things at 4:3 inside dark pillar bars, or let the noise run full-bleed. Put a few words in the on-screen display style in a corner, never across the picture.

## As an accent
Borrow only a band of tracking noise with a blocky "play" marker in a corner.

## Avoid
Dread, menace and something wrong hidden in the frame (that is analog horror); the curved tube, phosphor dots and screen glass (CRT screen); digital blocks, pixel sorting and datamoshing (glitch art); film grain with sharp detail (film photography); clean modern sharpness; neon cyberpunk colours; real channel or brand logos; readable fake timestamps in pictures.

## Image prompt template
`Still frame from a 1980s or 1990s home videotape recording of {subject}: soft low-resolution picture, colours bleeding slightly sideways, chroma shift, a wobbling band of tracking noise along the bottom edge, fine horizontal lines and grain, warm washed colours with lifted blacks and a slight colour cast, handheld framing with a slight tilt, 4:3 frame feel. No text, no timestamps, no logos, no faces.`

## Code notes
Layer a noise texture and repeating horizontal lines over pictures, add a small sideways red and blue offset with `text-shadow` or duplicated layers, and animate a tracking band moving up from the bottom in short irregular jumps. Use a pixel or monospaced face for the on-screen display. In motion, cuts are hard and pictures jitter a pixel or two; for reduced motion keep the static noise and drop the jitter.
