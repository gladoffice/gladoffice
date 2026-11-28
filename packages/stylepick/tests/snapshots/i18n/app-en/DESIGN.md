---
name: "Ukhamba pottery"
description: "Ukhamba pottery, with a little Kintsugi; Monochromatic; Humanist sans; Split layout, medium density; Ink outline; overall mature, dark."
colors:
  primary: "#8E96BA"
  secondary: "#8F96B7"
  ground: "#11131D"
  panel: "#1F212B"
  text: "#E8EBF6"
  text-secondary: "#7F8189"
typography:
  display:
    fontFamily: "Alegreya Sans, sans-serif"
    fontSize: "59.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Source Sans 3, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "6px"
  control: "6px"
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

# Design System: Ukhamba pottery

## Overview

**Creative North Star: "Ukhamba pottery"**

Ukhamba pottery, with a little Kintsugi; Monochromatic; Humanist sans; Split layout, medium density; Ink outline; overall mature, dark.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#8E96BA): main accent.
- **Secondary** (#8F96B7): second accent.
- **Ground** (#11131D) and **Panel** (#1F212B): surfaces. **Text** (#E8EBF6), **Secondary text** (#7F8189).
- Dark mode: ground #11131D, text #E8EBF6, primary #8E96BA.

## Typography

**Display Font:** Alegreya Sans
**Body Font:** Source Sans 3
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.3: sm 12.3px, base 16px, lg 20.8px, xl 27px, 2xl 35.2px, 3xl 45.7px, 4xl 59.4px.

## Layout

Layout split, density medium. Dials: variance 4, density 5, energy 4. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

No shadows; depth comes from tone and borders.

## Shapes

Radius 6px (controls 6px); border 2.5px solid var(--bd-ink).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 6px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 6px.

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
