---
name: "Rishtan ceramics"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#2058D4"
  secondary: "#011A5B"
  ground: "#F5F1E8"
  panel: "#E8E4DB"
  text: "#2058D4"
  text-secondary: "#3765C6"
typography:
  display:
    fontFamily: "Zilla Slab, serif"
    fontSize: "76.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Source Sans 3, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "2px"
  control: "2px"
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

# Design System: Rishtan ceramics

## Overview

**Creative North Star: "Rishtan ceramics"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#2058D4): main accent.
- **Secondary** (#011A5B): second accent.
- **Ground** (#F5F1E8) and **Panel** (#E8E4DB): surfaces. **Text** (#2058D4), **Secondary text** (#3765C6).
- Dark mode: ground #0F141D, text #E6EBF6, primary #5F94FF.

## Typography

**Display Font:** Zilla Slab
**Body Font:** Source Sans 3
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout gallery, density medium. Dials: variance 7, density 5, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `4px 4px 0 var(--bd-ink)`.

## Shapes

Radius 2px (controls 2px); border 3px solid var(--bd-ink).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 2px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 2px.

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
