---
name: "Early childhood"
description: "Early childhood, with a little Naive doodle; Drenched; Rounded; Image-led layout, medium density; Pixel; overall sweet, light."
colors:
  primary: "#EB9384"
  secondary: "#A4D8E2"
  ground: "#004A54"
  panel: "#005C68"
  text: "#E3F6F9"
  text-secondary: "#A4B3B5"
typography:
  display:
    fontFamily: "Fredoka, sans-serif"
    fontSize: "86.1px"
    lineHeight: 1.05
  body:
    fontFamily: "Nunito, sans-serif"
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

# Design System: Early childhood

## Overview

**Creative North Star: "Early childhood"**

Early childhood, with a little Naive doodle; Drenched; Rounded; Image-led layout, medium density; Pixel; overall sweet, light.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#EB9384): main accent.
- **Secondary** (#A4D8E2): second accent.
- **Ground** (#004A54) and **Panel** (#005C68): surfaces. **Text** (#E3F6F9), **Secondary text** (#A4B3B5).
- Dark mode: ground #004A54, text #E3F6F9, primary #EB9384.

## Typography

**Display Font:** Fredoka
**Body Font:** Nunito
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.4: sm 11.4px, base 16px, lg 22.4px, xl 31.4px, 2xl 43.9px, 3xl 61.5px, 4xl 86.1px.

## Layout

Layout gallery, density medium. Dials: variance 7, density 5, energy 7. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
