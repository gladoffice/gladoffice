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
