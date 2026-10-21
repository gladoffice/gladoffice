---
name: "Les Nabis"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#399463"
  secondary: "#302D2E"
  ground: "#E9E9E5"
  panel: "#DCDCD8"
  text: "#302D2E"
  text-secondary: "#626060"
typography:
  display:
    fontFamily: "Fredoka, sans-serif"
    fontSize: "59.4px"
    lineHeight: 1.05
  body:
    fontFamily: "Nunito, sans-serif"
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

# Design System: Les Nabis

## Overview

**Creative North Star: "Les Nabis"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#399463): main accent.
- **Secondary** (#302D2E): second accent.
- **Ground** (#E9E9E5) and **Panel** (#DCDCD8): surfaces. **Text** (#302D2E), **Secondary text** (#626060).
- Dark mode: ground #0C1710, text #E4EEE7, primary #54AD7B.

## Typography

**Display Font:** Fredoka
**Body Font:** Nunito
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.3: sm 12.3px, base 16px, lg 20.8px, xl 27px, 2xl 35.2px, 3xl 45.7px, 4xl 59.4px.

## Layout

Layout split, density medium. Dials: variance 5, density 5, energy 4. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
