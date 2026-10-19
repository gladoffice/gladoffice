---
name: "Child's crayon drawing"
description: "Child's crayon drawing, with a little Ndebele-inspired painting; From the illustration; Rounded; Full bleed layout, medium density; Ink outline; overall light, bold."
colors:
  primary: "#6B3FA0"
  secondary: "#2F6DB8"
  ground: "#F2EDE4"
  panel: "#E5E0D7"
  text: "#1E1C1A"
  text-secondary: "#696765"
typography:
  display:
    fontFamily: "Fredoka, sans-serif"
    fontSize: "67.3px"
    lineHeight: 1.05
  body:
    fontFamily: "Nunito, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "6px"
  control: "6px"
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

# Design System: Child's crayon drawing

## Overview

**Creative North Star: "Child's crayon drawing"**

Child's crayon drawing, with a little Ndebele-inspired painting; From the illustration; Rounded; Full bleed layout, medium density; Ink outline; overall light, bold.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#6B3FA0): main accent.
- **Secondary** (#2F6DB8): second accent.
- **Ground** (#F2EDE4) and **Panel** (#E5E0D7): surfaces. **Text** (#1E1C1A), **Secondary text** (#696765).
- Dark mode: ground #15121B, text #EDE9F4, primary #AA7FE6.

## Typography

**Display Font:** Fredoka
**Body Font:** Nunito
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.333: sm 12px, base 16px, lg 21.3px, xl 28.4px, 2xl 37.9px, 3xl 50.5px, 4xl 67.3px.

## Layout

Layout bleed, density medium. Dials: variance 6, density 5, energy 5. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

No shadows; depth comes from tone and borders.

## Shapes

Radius 6px (controls 6px); border 2.5px solid var(--bd-ink).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 6px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 6px.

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
