---
id: pixel-8bit
dimension: style
summary: "Hrubé viditelné pixely, několik barev na sprite a ploché pozadí jako na domácí herní konzoli z poloviny osmdesátých let."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Pracujte na velmi malé mřížce, asi 128 pixelů široké, a zvětšete metodou nejbližšího souseda, aby byl každý pixel tvrdý čtverec. Každému spritu dejte tři barvy plus průhlednost z pevné palety asi 25 barev, bez vyhlazování hran a bez přechodů s ditheringem. Pozadí jsou ploché barvy nebo jednoduché opakující se dlaždice; předmět je čitelná silueta vysoká několik desítek pixelů. Vygenerované obrázky se stejně zmenší, kvantizují a zvětší.

## As an accent
Převezměte jen jeden hrubý sprite nebo řadu čtvercových pixelových dlaždic.

## Avoid
Rozmazané nebo nestejné pixely, hladké přechody, více než čtyři barvy na sprite, smíšené velikosti pixelů, detail ve vysokém rozlišení.

## Image prompt template
`8bitový pixel art, téma: {subject}. Velmi nízké rozlišení, hrubé čtvercové pixely, tři barvy na sprite z omezené palety, bez vyhlazování hran, bez ditheringu, pozadí v ploché barvě nebo z jednoduchých dlaždic, čitelná silueta. Bez textu, bez log, bez tváří.`
