---
id: voronoi-cells
dimension: style
summary: "Das Motiv in unregelmäßige konvexe Zellen zerlegt, klein an den Rändern und groß in ruhigen Bereichen, jede in einer flachen Farbe."
source: {"summary":"33925a51","how":"2f9964d6","accent":"b7fb1f0a","avoid":"177e9e68","prompt":"f5364d6a"}
---

## How it works
Streuen Sie Ausgangspunkte über das Bild, dicht entlang der Kanten und Details des Motivs, spärlich in leeren Bereichen, und geben Sie jedem Punkt das Gebiet der Ebene, das ihm am nächsten liegt. Füllen Sie jede Zelle mit einer flachen Farbe, die dem Motiv an dieser Stelle entnommen ist, getrennt durch dünne helle Lücken. Einige hundert Zellen genügen: Das Motiv erschließt sich beim Blinzeln, während jede Zelle ein sauberes konvexes Polygon bleibt.

## As an accent
Übernehmen Sie nur ein Feld großer heller Voronoi-Zellen als Hintergrund.

## Avoid
Regelmäßige Sechsecke oder Dreiecke, überall gleich große Zellen, Verläufe innerhalb der Zellen, Texturen wie aufgesprungener Schlamm.

## Image prompt template
`{subject} als Voronoi-Mosaik dargestellt: das Bild in unregelmäßige konvexe Polygonzellen um verstreute Ausgangspunkte zerlegt, kleinere Zellen entlang von Kanten und Details, größere Zellen in flachen Bereichen, jede Zelle mit einer flachen Farbe gefüllt, dünne helle Lücken zwischen den Zellen. Kein Text, keine Logos, keine Gesichter.`
