---
name: "Quill and bistre wash"
description: "Quill and bistre wash, with a little Pen line and wash; Curated palette; Old-style serif; Editorial layout, medium density; Sharp; overall nostalgic, mature."
colors:
  primary: "#C4CCEF"
  secondary: "#C16048"
  ground: "#0C121A"
  panel: "#1A222E"
  text: "#E0E5EB"
  text-secondary: "#797D81"
typography:
  display:
    fontFamily: "Newsreader, serif"
    fontSize: "67.3px"
    lineHeight: 1.05
  body:
    fontFamily: "Literata, serif"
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

# Design System: Quill and bistre wash

## Overview

**Creative North Star: "Quill and bistre wash"**

Quill and bistre wash, with a little Pen line and wash; Curated palette; Old-style serif; Editorial layout, medium density; Sharp; overall nostalgic, mature.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#C4CCEF): main accent.
- **Secondary** (#C16048): second accent.
- **Ground** (#0C121A) and **Panel** (#1A222E): surfaces. **Text** (#E0E5EB), **Secondary text** (#797D81).
- Dark mode: ground #0C121A, text #E0E5EB, primary #C4CCEF.

## Typography

**Display Font:** Newsreader
**Body Font:** Literata
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.333: sm 12px, base 16px, lg 21.3px, xl 28.4px, 2xl 37.9px, 3xl 50.5px, 4xl 67.3px.

## Layout

Layout editorial, density medium. Dials: variance 8, density 5, energy 5. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

No shadows; depth comes from tone and borders.

## Shapes

Radius 0 (controls 0); border 1px solid var(--bd-ink).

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
