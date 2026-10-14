---
name: "Neo-Pharaonic revival"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#D567B5"
  secondary: "#00A26A"
  ground: "#F7F7F7"
  panel: "#E9E9E9"
  text: "#1B1B1B"
  text-secondary: "#6A6A6A"
typography:
  display:
    fontFamily: "Caveat, cursive"
    fontSize: "86.1px"
    lineHeight: 1.05
  body:
    fontFamily: "Source Sans 3, sans-serif"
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

# Design System: Neo-Pharaonic revival

## Overview

**Creative North Star: "Neo-Pharaonic revival"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#D567B5): main accent.
- **Secondary** (#00A26A): second accent.
- **Ground** (#F7F7F7) and **Panel** (#E9E9E9): surfaces. **Text** (#1B1B1B), **Secondary text** (#6A6A6A).
- Dark mode: ground #1A1017, text #F3E7EE, primary #D96AB8.

## Typography

**Display Font:** Caveat
**Body Font:** Source Sans 3
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.4: sm 11.4px, base 16px, lg 22.4px, xl 31.4px, 2xl 43.9px, 3xl 61.5px, 4xl 86.1px.

## Layout

Layout split, density medium. Dials: variance 5, density 5, energy 7. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
