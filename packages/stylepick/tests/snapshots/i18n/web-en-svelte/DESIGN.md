---
name: "Onggi earthenware"
description: "Onggi earthenware, with a little Independent craftsperson; Neutral plus one accent; Pixel; Editorial layout, medium density; Sketchy; overall nostalgic, mature."
colors:
  primary: "#008FF4"
  secondary: "#4D5660"
  ground: "#F2F7FD"
  panel: "#E3EAF3"
  text: "#141B24"
  text-secondary: "#636A73"
typography:
  display:
    fontFamily: "Silkscreen, sans-serif"
    fontSize: "86.1px"
    lineHeight: 1.05
  body:
    fontFamily: "Pixelify Sans, sans-serif"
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

# Design System: Onggi earthenware

## Overview

**Creative North Star: "Onggi earthenware"**

Onggi earthenware, with a little Independent craftsperson; Neutral plus one accent; Pixel; Editorial layout, medium density; Sketchy; overall nostalgic, mature.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#008FF4): main accent.
- **Secondary** (#4D5660): second accent.
- **Ground** (#F2F7FD) and **Panel** (#E3EAF3): surfaces. **Text** (#141B24), **Secondary text** (#636A73).
- Dark mode: ground #0D151C, text #E4ECF5, primary #299CFF.

## Typography

**Display Font:** Silkscreen
**Body Font:** Pixelify Sans
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.4: sm 11.4px, base 16px, lg 22.4px, xl 31.4px, 2xl 43.9px, 3xl 61.5px, 4xl 86.1px.

## Layout

Layout editorial, density medium. Dials: variance 8, density 5, energy 7. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
