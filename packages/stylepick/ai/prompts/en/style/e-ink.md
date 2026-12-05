---
id: e-ink
dimension: style
name: "E-ink screen"
summary: "The look of an electronic paper display: a matte paper-white ground, soft grey text and images in a few grey levels, low contrast, no colour and faint ghosts of the previous page."
swatch: ["#E9E8E3", "#B8B7B2", "#7A7975", "#3E3E3B", "#1F1F1D"]
tier: full
---

## How it works
Everything sits on a matte, slightly warm paper-white ground that never glows. Text is a dark charcoal grey rather than black, set in a calm book serif or a plain sans at reading sizes, with wide margins like a page. Pictures are converted to a few grey levels (about sixteen), slightly flattened, with fine ordered dithering in smooth areas. There is no colour at all: hierarchy comes from size, weight, rules and grey panels. A faint ghost of the previous page (a pale grey trace of old lines and shapes) may linger under the current one. Controls are plain outlined boxes and underlined text, as on a reader or a paper-display sign.

## Texture and composition
Low contrast, matte, calm. Use single-column page layouts with page numbers, running heads or a thin progress bar, and simple framed panels for a status line or a list. Changes happen in steps, never in smooth fades: a page flashes once and the new one appears.

## As an accent
Borrow only a paper-white panel with charcoal text and one greyscale dithered picture.

## Avoid
Pure black on pure white and other high-contrast screen looks (that is monochrome interface design); only black and white pixels (1-bit dithering); glowing backlights, gradients, shadows, glossy surfaces and any colour; smooth animated transitions; seven-segment digits (LCD).

## Image prompt template
`Image shown on an electronic paper display, {subject}: matte paper-white ground, soft charcoal and a few grey levels only, low contrast, fine ordered dithering in smooth areas, slightly flattened tones, no backlight glow, a faint ghost of a previous image, calm and quiet. No colour, no text, no logos, no people, no faces.`

## Code notes
Use a ground around `#E9E8E3` and text around `#2B2B29`; keep every colour a neutral grey. Convert images with a greyscale filter and reduced contrast (`filter: grayscale(1) contrast(0.85)`), or posterise them to sixteen levels. Use `steps()` timing or no animation at all; a page change can flash once to light grey. Avoid `box-shadow` and gradients.
