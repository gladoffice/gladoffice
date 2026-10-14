---
name: "Swiss International Style"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#848CAD"
  secondary: "#484D65"
  ground: "#F2F7FD"
  panel: "#E3EAF3"
  text: "#141B24"
  text-secondary: "#636A73"
typography:
  display:
    fontFamily: "Kaushan Script, cursive"
    fontSize: "59.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Alegreya Sans, sans-serif"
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

# Design System: Swiss International Style

## Overview

**Creative North Star: "Swiss International Style"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#848CAD): main accent.
- **Secondary** (#484D65): second accent.
- **Ground** (#F2F7FD) and **Panel** (#E3EAF3): surfaces. **Text** (#141B24), **Secondary text** (#636A73).
- Dark mode: ground #11131C, text #E8EBF6, primary #8E97B8.

## Typography

**Display Font:** Kaushan Script
**Body Font:** Alegreya Sans
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.3: sm 12.3px, base 16px, lg 20.8px, xl 27px, 2xl 35.2px, 3xl 45.7px, 4xl 59.4px.

## Layout

Layout dense, density medium. Dials: variance 3, density 6, energy 4. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
- **Don't** pagination labels (02 / 06) and version stamps (v2.0, BETA).
- **Don't** em or en dashes used as separators in English copy; native punctuation in other languages (such as Chinese ——) is fine.
- **Don't** middle-dot strips (A · B · C · D).
- **Don't** decorative status dots, and crosshairs or grid lines drawn only to look designed.
- **Don't** rotated vertical side text and decorative word strips.
- **Don't** pills or tags laid over images, and fake photo credits as decoration.
- **Don't** rows of coloured blocks with nothing in them.
