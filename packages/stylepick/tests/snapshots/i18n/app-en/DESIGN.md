---
name: "Ndebele-inspired painting"
description: "Ndebele-inspired painting, with a little African wax print; From the illustration; Retro display; Full bleed layout, medium density; Sketchy; overall light, distorted."
colors:
  primary: "#B8432F"
  secondary: "#AF8100"
  ground: "#F2EDE4"
  panel: "#E5E0D7"
  text: "#1E1C1A"
  text-secondary: "#696765"
typography:
  display:
    fontFamily: "Shrikhand, serif"
    fontSize: "76.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Hanken Grotesk, sans-serif"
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

# Design System: Ndebele-inspired painting

## Overview

**Creative North Star: "Ndebele-inspired painting"**

Ndebele-inspired painting, with a little African wax print; From the illustration; Retro display; Full bleed layout, medium density; Sketchy; overall light, distorted.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#B8432F): main accent.
- **Secondary** (#AF8100): second accent.
- **Ground** (#F2EDE4) and **Panel** (#E5E0D7): surfaces. **Text** (#1E1C1A), **Secondary text** (#696765).
- Dark mode: ground #1C110E, text #F5E8E5, primary #E86E58.

## Typography

**Display Font:** Shrikhand
**Body Font:** Hanken Grotesk
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout bleed, density medium. Dials: variance 6, density 5, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

No shadows; depth comes from tone and borders.

## Shapes

Radius 0 (controls 0); border none (drawn with rough.js).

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
