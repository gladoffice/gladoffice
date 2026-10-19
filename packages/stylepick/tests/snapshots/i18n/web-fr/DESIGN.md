---
name: "Swiss International Style"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#FB4BA5"
  secondary: "#3657A8"
  ground: "#FAFAF7"
  panel: "#EDEDEA"
  text: "#3657A8"
  text-secondary: "#5370B2"
typography:
  display:
    fontFamily: "Caveat, cursive"
    fontSize: "67.3px"
    lineHeight: 1.05
  body:
    fontFamily: "Source Sans 3, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "20px"
  control: "999px"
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

# Design System: Swiss International Style

## Overview

**Creative North Star: "Swiss International Style"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#FB4BA5): main accent.
- **Secondary** (#3657A8): second accent.
- **Ground** (#FAFAF7) and **Panel** (#EDEDEA): surfaces. **Text** (#3657A8), **Secondary text** (#5370B2).
- Dark mode: ground #1B1014, text #F4E7EC, primary #FB4BA5.

## Typography

**Display Font:** Caveat
**Body Font:** Source Sans 3
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.333: sm 12px, base 16px, lg 21.3px, xl 28.4px, 2xl 37.9px, 3xl 50.5px, 4xl 67.3px.

## Layout

Layout split, density medium. Dials: variance 4, density 5, energy 5. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 2px 6px rgb(0 0 0 / 0.08)`.

## Shapes

Radius 20px (controls 999px); border none.

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 999px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 20px.

## Do's and Don'ts

### Do:
- **Do** keep the chosen style, palette and type exactly as specified in STYLE.md.

### Don't:
- **Don't** fake product screenshots built from rectangles.
- **Don't** text drawn into images.
- **Don't** real brands, identifiable people, or imitation of a named living artist in images.
- **Don't** invented precise data and commercial claims (customers, awards, benchmarks).
- **Don't** a small, tracked, all-caps eyebrow label above headings.
- **Don't** pagination labels (02 / 06) and version stamps (v2.0, BETA).
- **Don't** em or en dashes used as separators in English copy; native punctuation in other languages (such as Chinese ——) is fine.
- **Don't** middle-dot strips (A · B · C · D).
- **Don't** decorative status dots, and crosshairs or grid lines drawn only to look designed.
- **Don't** rotated vertical side text and decorative word strips.
- **Don't** pills or tags laid over images, and fake photo credits as decoration.
- **Don't** rows of coloured blocks with nothing in them.
