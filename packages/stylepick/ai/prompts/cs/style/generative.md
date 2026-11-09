---
id: generative
dimension: style
summary: "Tisíce jemných čar vedených polem proudění z pevného seedu, jejichž hustota vytváří obrys motivu."
source: {"summary":"52e91c3b","how":"faf4325c","accent":"4afd1425","avoid":"f5e810f9","prompt":"45f833b2"}
---

## How it works
Kreslete to kódem, ne obrazovým modelem. Definujte z pevného seedu hladké vektorové pole založené na šumu, aby stejný seed vždy dal stejný obraz, a podél něj veďte tisíce tenkých čar nebo částic. Hustota a délka čar vytvářejí siluetu motivu: venku řídké, uvnitř husté. Použijte jednu nebo dvě barvy inkoustu na papírově bílém nebo tmavě námořnicky modrém podkladu, čáry 0.5 až 1 px při nízké průhlednosti. Nechte široký, klidný okraj.

## As an accent
Převezměte jen pruh plynoucích čar ze seedu jako texturu pozadí.

## Avoid
Náhodnost bez seedu, která se při každém načtení mění, silné tahy, duhové cyklování barev, pole tak rovnoměrné, že se neobjeví žádný tvar, bitmapa předstírající čáry.

## Image prompt template
`Generativní kresba z proudového pole zobrazující {subject}: tisíce tenkých čar vedených hladkým šumovým polem, hustota čar tvořící siluetu motivu, jedna nebo dvě barvy inkoustu na papírově bílé, překryvy s nízkou průhledností, široký klidný okraj. Žádný text, žádná loga, žádné obličeje.`
