---
name: "8-bit pixel art"
description: "8-bit pixel art, with a little Big-flower cotton print; Complementary; Brush script; Editorial layout, medium density; Glass; overall nostalgic."
colors:
  primary: "#E159BB"
  secondary: "#00A36A"
  ground: "#F2F7FD"
  panel: "#E3EAF3"
  text: "#141B24"
  text-secondary: "#636A73"
typography:
  display:
    fontFamily: "Kaushan Script, cursive"
    fontSize: "86.1px"
    lineHeight: 1.05
  body:
    fontFamily: "Alegreya Sans, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "16px"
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

# Design System: 8-bit pixel art

## Overview

**Creative North Star: "8-bit pixel art"**

8-bit pixel art, with a little Big-flower cotton print; Complementary; Brush script; Editorial layout, medium density; Glass; overall nostalgic.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#E159BB): main accent.
- **Secondary** (#00A36A): second accent.
- **Ground** (#F2F7FD) and **Panel** (#E3EAF3): surfaces. **Text** (#141B24), **Secondary text** (#636A73).
- Dark mode: ground #1A1017, text #F3E7EE, primary #E45CBE.

## Typography

**Display Font:** Kaushan Script
**Body Font:** Alegreya Sans
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.4: sm 11.4px, base 16px, lg 22.4px, xl 31.4px, 2xl 43.9px, 3xl 61.5px, 4xl 86.1px.

## Layout

Layout editorial, density medium. Dials: variance 8, density 5, energy 7. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 8px 32px rgb(0 0 0 / 0.18)`.

## Shapes

Radius 16px (controls 12px); border 1px solid rgb(255 255 255 / 0.35).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 12px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 16px.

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
