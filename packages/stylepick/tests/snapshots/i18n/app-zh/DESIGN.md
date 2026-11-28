---
name: "Deep space"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#E0764F"
  secondary: "#C68670"
  ground: "#1C110D"
  panel: "#2A1F1A"
  text: "#F5E8E4"
  text-secondary: "#887F7C"
typography:
  display:
    fontFamily: "Schibsted Grotesk, sans-serif"
    fontSize: "76.4px"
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

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#E0764F): main accent.
- **Secondary** (#C68670): second accent.
- **Ground** (#1C110D) and **Panel** (#2A1F1A): surfaces. **Text** (#F5E8E4), **Secondary text** (#887F7C).
- Dark mode: ground #1C110D, text #F5E8E4, primary #E0764F.

## Typography

**Display Font:** Schibsted Grotesk
**Body Font:** Hanken Grotesk
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout editorial, density medium. Dials: variance 8, density 5, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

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
