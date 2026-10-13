---
name: "Cosmic horror"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#42AAB1"
  secondary: "#EE6B3F"
  ground: "#081718"
  panel: "#162526"
  text: "#E0EEEF"
  text-secondary: "#798384"
typography:
  display:
    fontFamily: "Gloock, serif"
    fontSize: "76.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Newsreader, serif"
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

# Design System: Cosmic horror

## Overview

**Creative North Star: "Cosmic horror"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#42AAB1): main accent.
- **Secondary** (#EE6B3F): second accent.
- **Ground** (#081718) and **Panel** (#162526): surfaces. **Text** (#E0EEEF), **Secondary text** (#798384).
- Dark mode: ground #081718, text #E0EEEF, primary #42AAB1.

## Typography

**Display Font:** Gloock
**Body Font:** Newsreader
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout editorial, density medium. Dials: variance 9, density 5, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
