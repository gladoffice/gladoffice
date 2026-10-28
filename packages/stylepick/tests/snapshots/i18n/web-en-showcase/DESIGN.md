---
name: "Techwear"
description: "Techwear, with a little Cyberpunk; Curated palette; Pixel; Centred layout, medium density; Soft; overall dark, artificial."
colors:
  primary: "#AC3D3D"
  secondary: "#C99A3E"
  ground: "#16110F"
  panel: "#2E221C"
  text: "#F1E6D8"
  text-secondary: "#857D73"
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
  md: "14px"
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

# Design System: Techwear

## Overview

**Creative North Star: "Techwear"**

Techwear, with a little Cyberpunk; Curated palette; Pixel; Centred layout, medium density; Soft; overall dark, artificial.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#AC3D3D): main accent.
- **Secondary** (#C99A3E): second accent.
- **Ground** (#16110F) and **Panel** (#2E221C): surfaces. **Text** (#F1E6D8), **Secondary text** (#857D73).
- Dark mode: ground #16110F, text #F1E6D8, primary #AC3D3D.

## Typography

**Display Font:** Silkscreen
**Body Font:** Pixelify Sans
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout center, density medium. Dials: variance 3, density 5, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 8px 24px rgb(0 0 0 / 0.12)`.

## Shapes

Radius 14px (controls 12px); border none.

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 12px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 14px.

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
- **Don't** decorative status dots, and crosshairs or grid lines drawn only to look designed.
- **Don't** rotated vertical side text and decorative word strips.
- **Don't** pills or tags laid over images, and fake photo credits as decoration.
