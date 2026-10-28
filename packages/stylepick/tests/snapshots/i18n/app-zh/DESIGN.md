---
name: "Community organization"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#1E1E1E"
  secondary: "#5A5A5A"
  ground: "#C9A87A"
  panel: "#BC9C6E"
  text: "#1E1E1E"
  text-secondary: "#3E3E3E"
typography:
  display:
    fontFamily: "Newsreader, serif"
    fontSize: "67.3px"
    lineHeight: 1.05
  body:
    fontFamily: "Literata, serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "0"
  control: "0"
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

# Design System: Community organization

## Overview

**Creative North Star: "Community organization"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#1E1E1E): main accent.
- **Secondary** (#5A5A5A): second accent.
- **Ground** (#C9A87A) and **Panel** (#BC9C6E): surfaces. **Text** (#1E1E1E), **Secondary text** (#3E3E3E).
- Dark mode: ground #161314, text #EFE9EB, primary #989898.

## Typography

**Display Font:** Newsreader
**Body Font:** Literata
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.333: sm 12px, base 16px, lg 21.3px, xl 28.4px, 2xl 37.9px, 3xl 50.5px, 4xl 67.3px.

## Layout

Layout center, density medium. Dials: variance 3, density 5, energy 5. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `2px 2px 0 var(--bd-ink)`.

## Shapes

Radius 0 (controls 0); border 2px solid var(--bd-ink).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 0.

### Cards / Containers
- **Background:** panel. **Corner Style:** 0.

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
