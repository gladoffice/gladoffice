---
id: pixel-8bit
dimension: style
summary: "Grube widoczne piksele, kilka kolorów na sprite i płaskie tła, jak w domowej konsoli do gier z połowy lat 80."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Pracuj na bardzo małej siatce, szerokiej na około 128 pikseli, i skaluj w górę metodą najbliższego sąsiada, aby każdy piksel był twardym kwadratem. Daj każdemu sprite'owi trzy kolory plus przezroczystość z ustalonej palety około 25 kolorów, bez antyaliasingu i bez gradientów z ditheringiem. Tła to płaski kolor lub proste powtarzalne kafle; temat jest czytelną sylwetką o wysokości kilkudziesięciu pikseli. Wygenerowane obrazy są zmniejszane, kwantyzowane i powiększane w ten sam sposób.

## As an accent
Zapożycz tylko jednego grubego sprite'a lub rząd kwadratowych kafli pikselowych.

## Avoid
Rozmyte lub nierówne piksele, gładkie gradienty, więcej niż cztery kolory na sprite, mieszane rozmiary pikseli, szczegóły w wysokiej rozdzielczości.

## Image prompt template
`8-bitowy pixel art przedstawiający {subject}: bardzo niska rozdzielczość, grube kwadratowe piksele, trzy kolory na sprite z ograniczonej palety, bez antyaliasingu, bez ditheringu, tło w płaskim kolorze lub proste kafle, czytelna sylwetka. Bez tekstu, bez logo, bez twarzy.`
