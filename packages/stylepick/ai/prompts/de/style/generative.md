---
id: generative
dimension: style
summary: "Tausende feiner Linien, durch ein Strömungsfeld mit festem Seed gezogen; ihre Dichte baut die Umrisse des Motivs auf."
source: {"summary":"52e91c3b","how":"faf4325c","accent":"4afd1425","avoid":"f5e810f9","prompt":"45f833b2"}
---

## How it works
Zeichnen Sie dies mit Code, nicht mit einem Bildmodell. Definieren Sie aus einem festen Seed ein glattes, rauschbasiertes Vektorfeld, sodass derselbe Seed stets dasselbe Bild ergibt, und ziehen Sie Tausende dünner Linien oder Partikel entlang davon. Liniendichte und Linienlänge bilden die Silhouette des Motivs: außen locker, innen dicht. Verwenden Sie ein oder zwei Tinten auf Papierweiß oder tiefem Marineblau, Linien von 0.5 bis 1 px bei geringer Deckkraft. Lassen Sie einen breiten, ruhigen Rand.

## As an accent
Übernehmen Sie nur einen Streifen fließender Seed-Linien als Hintergrundtextur.

## Avoid
Zufall ohne Seed, der sich bei jedem Laden ändert, dicke Striche, regenbogenfarbiger Farbwechsel, ein so gleichmäßiges Feld, dass keine Form entsteht, eine Bitmap, die die Linien nur vortäuscht.

## Image prompt template
`Generative Strömungsfeld-Zeichnung von {subject}: Tausende dünner Linien, durch ein glattes Rauschfeld gezogen, die Liniendichte formt die Silhouette des Motivs, ein oder zwei Tintenfarben auf Papierweiß, Überlagerungen mit geringer Deckkraft, breiter ruhiger Rand. Kein Text, keine Logos, keine Gesichter.`
