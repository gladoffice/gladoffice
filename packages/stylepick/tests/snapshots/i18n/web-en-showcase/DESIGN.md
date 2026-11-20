---
name: "Beirut vintage signage"
description: "Beirut vintage signage, with a little Asmara modernist architecture; Three-ink overprint; Retro display; Dense layout, medium density; Neo-brutal; overall light, nostalgic."
colors:
  primary: "#FB4BA5"
  secondary: "#3657A8"
  ground: "#FAFAF7"
  panel: "#EDEDEA"
  text: "#3657A8"
  text-secondary: "#5370B2"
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

# Design System: Beirut vintage signage

## Overview

**Creative North Star: "Beirut vintage signage"**

Beirut vintage signage, with a little Asmara modernist architecture; Three-ink overprint; Retro display; Dense layout, medium density; Neo-brutal; overall light, nostalgic.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#FB4BA5): main accent.
- **Secondary** (#3657A8): second accent.
- **Ground** (#FAFAF7) and **Panel** (#EDEDEA): surfaces. **Text** (#3657A8), **Secondary text** (#5370B2).
- Dark mode: ground #1B1014, text #F4E7EC, primary #FB4BA5.

## Typography

**Display Font:** Shrikhand
**Body Font:** Hanken Grotesk
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.4: sm 11.4px, base 16px, lg 22.4px, xl 31.4px, 2xl 43.9px, 3xl 61.5px, 4xl 86.1px.

## Layout

Layout dense, density medium. Dials: variance 4, density 6, energy 7. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
