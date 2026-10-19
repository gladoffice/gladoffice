---
name: "Memphis"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#413450"
  secondary: "#2B3022"
  ground: "#879372"
  panel: "#788464"
  text: "#14180E"
  text-secondary: "#24271F"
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

# Design System: Memphis

## Overview

**Creative North Star: "Memphis"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#413450): main accent.
- **Secondary** (#2B3022): second accent.
- **Ground** (#879372) and **Panel** (#788464): surfaces. **Text** (#14180E), **Secondary text** (#24271F).
- Dark mode: ground #12150C, text #E9EDE2, primary #9F91B2.

## Typography

**Display Font:** Sora
**Body Font:** Figtree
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
