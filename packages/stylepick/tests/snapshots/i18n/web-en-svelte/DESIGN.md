---
name: "Blueprint"
description: "Blueprint, with a little Patent drawing; Two inks; Pixel; Dense layout, medium density; Glass; overall mature."
colors:
  primary: "#173AE3"
  secondary: "#242321"
  ground: "#E9E9E5"
  panel: "#DCDCD8"
  text: "#242321"
  text-secondary: "#62615F"
typography:
  display:
    fontFamily: "Silkscreen, sans-serif"
    fontSize: "76.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Pixelify Sans, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "16px"
  control: "12px"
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

# Design System: Blueprint

## Overview

**Creative North Star: "Blueprint"**

Blueprint, with a little Patent drawing; Two inks; Pixel; Dense layout, medium density; Glass; overall mature.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#173AE3): main accent.
- **Secondary** (#242321): second accent.
- **Ground** (#E9E9E5) and **Panel** (#DCDCD8): surfaces. **Text** (#242321), **Secondary text** (#62615F).
- Dark mode: ground #0F141D, text #E6EBF6, primary #6692FF.

## Typography

**Display Font:** Silkscreen
**Body Font:** Pixelify Sans
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout dense, density medium. Dials: variance 3, density 6, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 8px 32px rgb(0 0 0 / 0.18)`.

## Shapes

Radius 16px (controls 12px); border 1px solid rgb(255 255 255 / 0.35).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 12px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 16px.

## Do's and Don'ts

### Do:
- **Do** keep the chosen style, palette and type exactly as specified in STYLE.md.

### Don't:
- **Don't** fake product screenshots built from rectangles.
- **Don't** text drawn into images.
- **Don't** real brands, identifiable people, or imitation of a named living artist in images.
- **Don't** invented precise data and commercial claims (customers, awards, benchmarks).
- **Don't** a small, tracked, all-caps eyebrow label above headings.
- **Don't** decorative section numbers (01 —, 001 · About) unless the order itself is information.
- **Don't** pagination labels (02 / 06) and version stamps (v2.0, BETA).
- **Don't** em or en dashes used as separators in English copy; native punctuation in other languages (such as Chinese ——) is fine.
- **Don't** middle-dot strips (A · B · C · D).
- **Don't** rotated vertical side text and decorative word strips.
- **Don't** pills or tags laid over images, and fake photo credits as decoration.
- **Don't** rows of coloured blocks with nothing in them.
