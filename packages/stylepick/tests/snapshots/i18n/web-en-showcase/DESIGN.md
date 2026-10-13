---
name: "Mughal miniature"
description: "Mughal miniature, with a little Persian miniature; Committed colour; Retro display; Image-led layout, medium density; Glass; overall nostalgic, mature."
colors:
  primary: "#692D00"
  secondary: "#A96F4E"
  ground: "#F7F7F7"
  panel: "#E9E9E9"
  text: "#1B1B1B"
  text-secondary: "#6A6A6A"
typography:
  display:
    fontFamily: "Shrikhand, serif"
    fontSize: "86.1px"
    lineHeight: 1.05
  body:
    fontFamily: "Hanken Grotesk, sans-serif"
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

# Design System: Mughal miniature

## Overview

**Creative North Star: "Mughal miniature"**

Mughal miniature, with a little Persian miniature; Committed colour; Retro display; Image-led layout, medium density; Glass; overall nostalgic, mature.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#692D00): main accent.
- **Secondary** (#A96F4E): second accent.
- **Ground** (#F7F7F7) and **Panel** (#E9E9E9): surfaces. **Text** (#1B1B1B), **Secondary text** (#6A6A6A).
- Dark mode: ground #1B110C, text #F4E9E2, primary #CA855F.

## Typography

**Display Font:** Shrikhand
**Body Font:** Hanken Grotesk
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.4: sm 11.4px, base 16px, lg 22.4px, xl 31.4px, 2xl 43.9px, 3xl 61.5px, 4xl 86.1px.

## Layout

Layout gallery, density medium. Dials: variance 7, density 5, energy 7. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
