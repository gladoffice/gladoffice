---
id: dither-1bit
dimension: style
summary: "Alleen zwarte en witte pixels, elk grijs opgebouwd uit geordende patronen of uit de spikkels van foutdiffusie."
source: {"summary":"949d3eec","how":"05fbcb9c","accent":"97c92183","avoid":"f72095bf","prompt":"7a85e607"}
---

## How it works
Reduceer het beeld tot zwart en wit op een lage resolutie, ongeveer 512 pixels breed, en vergroot het daarna zonder afvlakking. Bouw elke middentoon op uit pixelpatronen: een geordend kruisarceerraster voor gladde vlakken zoals lucht, spikkels van foutdiffusie voor organische oppervlakken. Houd minstens vijf leesbare tintstappen tussen massief zwart en wit, en belicht het onderwerp met sterk contrast zodat het silhouet overeind blijft.

## As an accent
Leen alleen één geditherde grijze band als textuur.

## Avoid
Grijze pixels of afgevlakte randen, vage opschaling, kleurtinten, patronen die zo fijn zijn dat ze als vlak grijs lezen.

## Image prompt template
`{subject} als gedithered 1-bitbeeld: alleen zwarte en witte pixels, middentonen opgebouwd uit geordende Bayer-kruisarceerpatronen en spikkels van foutdiffusie, scherpe vierkante pixels zonder anti-aliasing, lage resolutie, sterk contrast. Geen tekst, geen logo’s, geen gezichten.`
