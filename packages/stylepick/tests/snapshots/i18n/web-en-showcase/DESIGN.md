---
name: "Deep space"
description: "Deep space, with a little Cyberpunk; Black and white; Condensed display; Editorial layout, medium density; Pill; overall mature, dark."
colors:
  primary: "#989898"
  secondary: "#989898"
  ground: "#161314"
  panel: "#242021"
  text: "#EFE9EB"
  text-secondary: "#848081"
typography:
  display:
    fontFamily: "Big Shoulders Display, sans-serif"
    fontSize: "86.1px"
    lineHeight: 1.05
  body:
    fontFamily: "Hanken Grotesk, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "20px"
  control: "999px"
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

# Design System: Deep space

## Overview

**Creative North Star: "Deep space"**

Deep space, with a little Cyberpunk; Black and white; Condensed display; Editorial layout, medium density; Pill; overall mature, dark.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#989898): main accent.
- **Secondary** (#989898): second accent.
- **Ground** (#161314) and **Panel** (#242021): surfaces. **Text** (#EFE9EB), **Secondary text** (#848081).
- Dark mode: ground #161314, text #EFE9EB, primary #989898.

## Typography

**Display Font:** Big Shoulders Display
**Body Font:** Hanken Grotesk
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.4: sm 11.4px, base 16px, lg 22.4px, xl 31.4px, 2xl 43.9px, 3xl 61.5px, 4xl 86.1px.

## Layout

Layout editorial, density medium. Dials: variance 8, density 5, energy 7. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 2px 6px rgb(0 0 0 / 0.08)`.

## Shapes

Radius 20px (controls 999px); border none.

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 999px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 20px.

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
