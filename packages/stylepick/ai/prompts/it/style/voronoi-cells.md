---
id: voronoi-cells
dimension: style
summary: "Il soggetto scomposto in celle convesse irregolari, piccole lungo i bordi e grandi nelle zone calme, ciascuna di colore piatto."
source: {"summary":"33925a51","how":"2f9964d6","accent":"b7fb1f0a","avoid":"177e9e68","prompt":"f5364d6a"}
---

## How it works
Spargi punti seme sull’immagine, fitti lungo i bordi e i dettagli del soggetto, radi nelle zone vuote, e assegna a ogni punto la regione del piano più vicina a esso. Riempi ogni cella con un unico colore piatto prelevato dal soggetto in quel punto, con sottili spazi chiari a separarle. Bastano alcune centinaia di celle: il soggetto si legge socchiudendo gli occhi, mentre ogni cella resta un pulito poligono convesso.

## As an accent
Prendi in prestito solo un campo di grandi celle di Voronoi chiare come sfondo.

## Avoid
Esagoni o triangoli regolari, celle di dimensioni uguali ovunque, sfumature all’interno delle celle, texture da fango screpolato.

## Image prompt template
`{subject} reso come un mosaico di Voronoi: l’immagine divisa in celle poligonali convesse irregolari attorno a punti seme sparsi, celle più piccole lungo i bordi e i dettagli, celle più grandi nelle zone piatte, ogni cella riempita con un unico colore piatto, sottili spazi chiari tra le celle. Nessun testo, nessun logo, nessun volto.`
