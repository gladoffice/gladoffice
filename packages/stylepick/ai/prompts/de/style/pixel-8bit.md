---
id: pixel-8bit
dimension: style
summary: "Klobige sichtbare Pixel, wenige Farben pro Sprite und flache Hintergründe, wie auf einer Heimkonsole aus der Mitte der 1980er."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Arbeiten Sie auf einem sehr kleinen Raster von etwa 128 Pixeln Breite und skalieren Sie mit Nearest-Neighbour hoch, sodass jedes Pixel ein hartes Quadrat ist. Geben Sie jedem Sprite drei Farben plus Transparenz aus einer festen Palette von etwa 25, ohne Kantenglättung und ohne Dithering-Verläufe. Hintergründe sind flache Farbe oder einfache, sich wiederholende Kacheln; das Motiv ist eine lesbare Silhouette von einigen Dutzend Pixeln Höhe. Erzeugte Bilder werden auf dieselbe Weise verkleinert, quantisiert und vergrößert.

## As an accent
Übernehmen Sie nur einen klobigen Sprite oder eine Reihe quadratischer Pixelkacheln.

## Avoid
Verwischte oder ungleiche Pixel, weiche Verläufe, mehr als vier Farben pro Sprite, gemischte Pixelgrößen, hochauflösende Details.

## Image prompt template
`8-Bit-Pixelart von {subject}: sehr niedrige Auflösung, klobige quadratische Pixel, drei Farben pro Sprite aus einer begrenzten Palette, keine Kantenglättung, kein Dithering, Hintergrund in flacher Farbe oder mit einfachen Kacheln, lesbare Silhouette. Kein Text, keine Logos, keine Gesichter.`
