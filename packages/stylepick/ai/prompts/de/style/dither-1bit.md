---
id: dither-1bit
dimension: style
summary: "Nur schwarze und weiße Pixel, jedes Grau aus geordneten Mustern oder Fehlerdiffusions-Rauschen aufgebaut."
source: {"summary":"949d3eec","how":"05fbcb9c","accent":"97c92183","avoid":"f72095bf","prompt":"7a85e607"}
---

## How it works
Reduzieren Sie das Bild bei niedriger Auflösung von etwa 512 Pixeln Breite auf Schwarz und Weiß und vergrößern Sie es dann ohne Glättung. Bauen Sie jeden Mittelton aus Pixelmustern auf: ein geordnetes Kreuzschraffurraster für glatte Flächen wie den Himmel, Fehlerdiffusions-Rauschen für organische Oberflächen. Halten Sie mindestens fünf lesbare Tonstufen zwischen reinem Schwarz und Weiß ein und beleuchten Sie das Motiv mit starkem Kontrast, damit seine Silhouette erhalten bleibt.

## As an accent
Übernehmen Sie nur ein einziges gedithertes Graustufenband als Textur.

## Avoid
Graue Pixel oder geglättete Kanten, unscharfe Vergrößerung, Farbstiche, so feine Muster, dass sie als flaches Grau wirken.

## Image prompt template
`{subject} als 1-Bit-Dithering-Bild: nur schwarze und weiße Pixel, Mitteltöne aus geordneten Bayer-Kreuzschraffurmustern und Fehlerdiffusions-Rauschen, scharfe quadratische Pixel ohne Kantenglättung, niedrige Auflösung, starker Kontrast. Kein Text, keine Logos, keine Gesichter.`
