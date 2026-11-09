---
id: dither-1bit
dimension: style
summary: "Tylko czarne i białe piksele, każda szarość zbudowana z uporządkowanych wzorów lub z ziarna dyfuzji błędu."
source: {"summary":"949d3eec","how":"05fbcb9c","accent":"97c92183","avoid":"f72095bf","prompt":"7a85e607"}
---

## How it works
Zredukuj obraz do czerni i bieli w niskiej rozdzielczości, około 512 pikseli szerokości, a potem powiększ go bez wygładzania. Zbuduj każdy półton ze wzorów z pikseli: uporządkowana siatka kreskowania krzyżowego dla gładkich obszarów, takich jak niebo, ziarno dyfuzji błędu dla powierzchni organicznych. Zachowaj co najmniej pięć czytelnych stopni tonalnych między czystą czernią a bielą i oświetl obiekt mocnym kontrastem, aby jego sylwetka przetrwała.

## As an accent
Zapożycz tylko jeden pas szarości z ditheringu jako teksturę.

## Avoid
Szare piksele lub wygładzone krawędzie, rozmyte skalowanie w górę, kolorowe odcienie, wzory tak drobne, że wyglądają jak płaska szarość.

## Image prompt template
`{subject} jako obraz z ditheringiem 1-bitowym: tylko czarne i białe piksele, półtony zbudowane z uporządkowanych wzorów kreskowania krzyżowego Bayera i ziarna dyfuzji błędu, ostre kwadratowe piksele bez antyaliasingu, niska rozdzielczość, mocny kontrast. Bez tekstu, bez logo, bez twarzy.`
