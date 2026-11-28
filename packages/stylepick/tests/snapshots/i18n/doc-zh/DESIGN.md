---
name: "CoBrA"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#710903"
  secondary: "#00353C"
  ground: "#00D2EB"
  panel: "#00C0D7"
  text: "#0B191B"
  text-secondary: "#404C4E"
typography:
  display:
    fontFamily: "Fredoka, sans-serif"
    fontSize: "96.7px"
    lineHeight: 1.05
  body:
    fontFamily: "Nunito, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "0"
  control: "0"
spacing:
  sm: "8px"
  md: "16px"
  lg: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ground}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "16px"
---

# Design System: CoBrA

## Overview

**Creative North Star: "CoBrA"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#710903): main accent.
- **Secondary** (#00353C): second accent.
- **Ground** (#00D2EB) and **Panel** (#00C0D7): surfaces. **Text** (#0B191B), **Secondary text** (#404C4E).
- Dark mode: ground #081619, text #E0EEF1, primary #E07565.

## Typography

**Display Font:** Fredoka
**Body Font:** Nunito
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.433: sm 11.2px, base 16px, lg 22.9px, xl 32.9px, 2xl 47.1px, 3xl 67.5px, 4xl 96.7px.

## Layout

Layout split, density medium. Dials: variance 5, density 5, energy 8. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

No shadows; depth comes from tone and borders.

## Shapes

Radius 0 (controls 0); border none (drawn with rough.js).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 0.

### Cards / Containers
- **Background:** panel. **Corner Style:** 0.

## Do's and Don'ts

### Do:
- **Do** keep the chosen style, palette and type exactly as specified in STYLE.md.

### Don't:
- **Don't** mock product screenshots made of rectangles.
- **Don't** text drawn into generated images.
- **Don't** real brands, identifiable people, and copying the manner of a living artist by name.
- **Don't** made-up exact figures and commercial claims such as customer counts, awards or benchmarks.
- **Don't** tiny letter-spaced capital labels set above headings.
- **Don't** decorative section numbers such as "01 —" where order carries no information.
- **Don't** version stamps such as v2.0 or BETA and page counters such as "02 / 06" used as ornament.
- **Don't** em and en dashes splitting phrases in English text (other languages keep their own punctuation, such as the Chinese ——).
- **Don't** strips of words joined by middle dots.
- **Don't** purely ornamental status dots, crosshairs and grid lines.
- **Don't** side text turned vertical, and ornamental strips of words.
- **Don't** pill-shaped tags over pictures, and invented photo credits used as ornament.
