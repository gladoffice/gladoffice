---
id: pixel-8bit
dimension: style
summary: "Pixel grossi e visibili, pochi colori per sprite e sfondi piatti, come su una console casalinga della metà degli anni ’80."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Lavora su una griglia piccolissima, larga circa 128 pixel, e ingrandisci con il nearest-neighbour così che ogni pixel sia un quadrato netto. Dai a ogni sprite tre colori più la trasparenza, presi da una tavolozza fissa di circa 25, senza anti-aliasing e senza sfumature a dithering. Gli sfondi sono colore piatto o semplici tessere ripetute; il soggetto è una silhouette leggibile alta qualche decina di pixel. Le immagini generate vengono ridotte, quantizzate e ingrandite allo stesso modo.

## As an accent
Prendi in prestito solo uno sprite grosso o una fila di tessere di pixel quadrati.

## Avoid
Pixel sfocati o irregolari, sfumature morbide, più di quattro colori per sprite, pixel di dimensioni miste, dettaglio ad alta risoluzione.

## Image prompt template
`Pixel art a 8 bit di {subject}: risoluzione molto bassa, pixel quadrati grossi, tre colori per sprite da una tavolozza limitata, nessun anti-aliasing, nessun dithering, sfondo a colore piatto o semplici tessere, silhouette leggibile. Nessun testo, nessun logo, nessun volto.`
