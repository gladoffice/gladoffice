---
name: "Symbolism"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#5A9E6A"
  secondary: "#4E594F"
  ground: "#F0FAF2"
  panel: "#E0EEE2"
  text: "#101F13"
  text-secondary: "#606E62"
typography:
  display:
    fontFamily: "Gloock, serif"
    fontSize: "76.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Newsreader, serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "4px"
  control: "4px"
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

# Design System: Symbolism

## Overview

**Creative North Star: "Symbolism"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#5A9E6A): main accent.
- **Secondary** (#4E594F): second accent.
- **Ground** (#F0FAF2) and **Panel** (#E0EEE2): surfaces. **Text** (#101F13), **Secondary text** (#606E62).
- Dark mode: ground #0D160F, text #E4EEE6, primary #66AB76.

## Typography

**Display Font:** Gloock
**Body Font:** Newsreader
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout gallery, density medium. Dials: variance 7, density 5, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 1px 2px rgb(0 0 0 / 0.06)`.

## Shapes

Radius 4px (controls 4px); border 1px solid var(--bd-ink-2).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 4px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 4px.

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
