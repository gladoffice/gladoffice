---
id: voronoi-cells
dimension: style
summary: "Námět rozbitý na nepravidelné konvexní buňky, malé podél hran a velké v klidných plochách, každá v jedné ploché barvě."
source: {"summary":"33925a51","how":"2f9964d6","accent":"b7fb1f0a","avoid":"177e9e68","prompt":"f5364d6a"}
---

## How it works
Rozptylte po obrazu zárodečné body, hustě podél hran a detailů námětu a řídce v prázdných plochách, a každému bodu přiřaďte oblast roviny, která je mu nejblíže. Každou buňku vyplňte jednou plochou barvou odebranou z námětu na daném místě, oddělenou tenkými světlými mezerami. Stačí několik set buněk: námět je čitelný, když přimhouříte oči, zatímco každá buňka zůstává čistým konvexním mnohoúhelníkem.

## As an accent
Vypůjčte si jen pole velkých světlých Voroného buněk jako pozadí.

## Avoid
Pravidelné šestiúhelníky nebo trojúhelníky, všude stejně velké buňky, přechody uvnitř buněk, textury popraskaného bahna.

## Image prompt template
`Voroného mozaika zobrazující {subject}: obraz rozdělený na nepravidelné konvexní mnohoúhelníkové buňky kolem rozptýlených zárodečných bodů, menší buňky podél hran a detailů, větší buňky v plochých oblastech, každá buňka vyplněná jednou plochou barvou, tenké světlé mezery mezi buňkami. Bez textu, bez log, bez tváří.`
