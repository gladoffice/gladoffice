---
name: "Kantha stitch"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#003974"
  secondary: "#402800"
  ground: "#C78600"
  panel: "#B37900"
  text: "#1B150C"
  text-secondary: "#312B24"
typography:
  display:
    fontFamily: "Alegreya Sans, sans-serif"
    fontSize: "67.3px"
    lineHeight: 1.05
  body:
    fontFamily: "Source Sans 3, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "4px"
  control: "4px"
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

# Design System: Kantha stitch

## Overview

**Creative North Star: "Kantha stitch"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#003974): main accent.
- **Secondary** (#402800): second accent.
- **Ground** (#C78600) and **Panel** (#B37900): surfaces. **Text** (#1B150C), **Secondary text** (#312B24).
- Dark mode: ground #19130A, text #F1EAE0, primary #669BDE.

## Typography

**Display Font:** Alegreya Sans
**Body Font:** Source Sans 3
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.333: sm 12px, base 16px, lg 21.3px, xl 28.4px, 2xl 37.9px, 3xl 50.5px, 4xl 67.3px.

## Layout

Layout dense, density medium. Dials: variance 4, density 6, energy 5. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 1px 2px rgb(0 0 0 / 0.06)`.

## Shapes

Radius 4px (controls 4px); border 1px solid var(--bd-ink-2).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 4px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 4px.

## Do's and Don'ts

### Do:
- **Do** keep the chosen style, palette and type exactly as specified in STYLE.md.

### Don't:
- **Don't** mock product screenshots made of rectangles.
- **Don't** text drawn into generated images.
- **Don't** real brands, identifiable people, and copying the manner of a living artist by name.
- **Don't** made-up exact figures and commercial claims such as customer counts, awards or benchmarks.
- **Don't** tiny letter-spaced capital labels set above headings.
- **Don't** decorative section numbers such as "01 —" where order carries no information.
- **Don't** version stamps such as v2.0 or BETA and page counters such as "02 / 06" used as ornament.
- **Don't** em and en dashes splitting phrases in English text (other languages keep their own punctuation, such as the Chinese ——).
- **Don't** strips of words joined by middle dots.
- **Don't** purely ornamental status dots, crosshairs and grid lines.
- **Don't** side text turned vertical, and ornamental strips of words.
- **Don't** pill-shaped tags over pictures, and invented photo credits used as ornament.
