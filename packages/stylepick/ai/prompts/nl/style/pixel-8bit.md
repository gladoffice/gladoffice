---
id: pixel-8bit
dimension: style
summary: "Grove zichtbare pixels, een paar kleuren per sprite en vlakke achtergronden, zoals een spelcomputer voor thuis uit het midden van de jaren tachtig."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Werk op een heel klein raster, ongeveer 128 pixels breed, en schaal op met nearest-neighbour zodat elke pixel een hard vierkantje is. Geef elke sprite drie kleuren plus transparantie uit een vast palet van ongeveer 25, zonder anti-aliasing en zonder geditherde verlopen. Achtergronden zijn vlakke kleur of eenvoudige herhalende tegels; het onderwerp is een leesbaar silhouet van enkele tientallen pixels hoog. Gegenereerde beelden worden op dezelfde manier verkleind, gekwantiseerd en weer vergroot.

## As an accent
Leen alleen één grove sprite of een rij vierkante pixeltegels.

## Avoid
Vage of ongelijke pixels, vloeiende verlopen, meer dan vier kleuren per sprite, gemengde pixelgroottes, details in hoge resolutie.

## Image prompt template
`8-bits pixelart van {subject}: zeer lage resolutie, grove vierkante pixels, drie kleuren per sprite uit een beperkt palet, geen anti-aliasing, geen dithering, achtergrond in vlakke kleur of eenvoudige tegels, leesbaar silhouet. Geen tekst, geen logo’s, geen gezichten.`
