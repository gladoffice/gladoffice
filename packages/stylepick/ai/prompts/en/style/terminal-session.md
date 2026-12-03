---
id: terminal-session
dimension: style
name: "Terminal session"
summary: "A command-line session as design: a dark window of monospaced text with prompts, commands and output, a blinking block cursor, box-drawn panels and a few signal colours."
swatch: ["#0C0F0A", "#C9D1C3", "#4BE36A", "#E5B842", "#5FA8D3"]
tier: full
---

## How it works
Lay everything out as a text terminal: a dark window, a single monospaced face at one size and weight, and a fixed character grid. Content appears as a session: a prompt line with a path or a dollar sign, a short command, then its output as aligned columns, lists, progress bars made of block characters and status lines. Colours are a few signal colours on dark grey or black: green for success and prompts, amber for warnings, blue or cyan for paths and links, red only for errors, with light grey body text. Panels and tables are drawn with box-drawing lines. A block cursor blinks at the end of the last line. Headings are just upper-case lines, comments or a larger banner of block characters.

## Texture and composition
Flat, crisp and matte, no glow or curvature. Use a window with a thin title bar or none at all, a left-aligned column of text and plenty of dark space below the last prompt. Keep line lengths to 80 characters or fewer.

## As an accent
Borrow only one prompt line with a blinking block cursor in a monospaced face.

## Avoid
Pictures drawn out of characters (that is ASCII art); a curved glass tube with scanlines, bloom and phosphor dots (CRT screen); dark product pages with gradients and glowing orbits (dark tech minimal); more than four signal colours; proportional fonts; real product names, real credentials, keys or private paths; long unreadable walls of fake code.

## Image prompt template
`Flat screen view of a command-line terminal session about {subject}: a dark window, crisp monospaced text in light grey, green prompt lines, amber and cyan highlights, aligned output columns and box-drawn panels, a block cursor at the end, no curvature, no glow. Text as blurred unreadable monospaced lines. No readable words, no logos, no people, no faces.`

## Code notes
Use one monospaced family for everything, `ch` units for widths, `white-space: pre` for output blocks and box-drawing characters for panels. Reveal lines with a typing effect (`steps()` animation of width, or characters added one at a time) and blink the cursor at about 1 Hz. Keep the text real and selectable; for reduced motion show the finished session at once with a static cursor.
