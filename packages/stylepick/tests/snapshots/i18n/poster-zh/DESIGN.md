---
name: "Vintage circus"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#C27B53"
  secondary: "#5F524C"
  ground: "#F2F7FD"
  panel: "#E3EAF3"
  text: "#141B24"
  text-secondary: "#636A73"
typography:
  display:
    fontFamily: "Sora, sans-serif"
    fontSize: "76.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Figtree, sans-serif"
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

# Design System: Vintage circus

## Overview

**Creative North Star: "Vintage circus"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#C27B53): main accent.
- **Secondary** (#5F524C): second accent.
- **Ground** (#F2F7FD) and **Panel** (#E3EAF3): surfaces. **Text** (#141B24), **Secondary text** (#636A73).
- Dark mode: ground #1B110C, text #F4E9E2, primary #CC845C.

## Typography

**Display Font:** Sora
**Body Font:** Figtree
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout editorial, density medium. Dials: variance 8, density 5, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
