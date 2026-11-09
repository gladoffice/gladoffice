---
id: gaussian-splat
dimension: style
summary: "Zapis 3D w technice gaussian splatting: w centrum fotorealistyczny, krawędzie rozpuszczają się w półprzezroczyste kolorowe elipsy, unoszące się artefakty i smugi, a dalej pustka."
source: {"summary":"e759b8fb","how":"37b53cf3","accent":"d82b1f85","avoid":"51ac412e","prompt":"7ed96cda"}
---

## How it works
Środek motywu renderuj jako niemal fotograficzny zapis, ostry i poprawnie oświetlony. W stronę krawędzi rozbijaj go na nakładające się półprzezroczyste elipsy koloru, rozciągnięte tam, gdzie nie dotarły kamery, jak rozmazane pociągnięcia światła. Zawieś w powietrzu z przodu kilka luźnych unoszących się artefaktów, a podłożu pozwól strzępić się w postrzępiony dysk. Poza zarejestrowanym obszarem jest tylko ciemna, jednolita pustka.

## As an accent
Zapożycz tylko jedną krawędź rozpuszczającą się w półprzezroczyste eliptyczne płatki.

## Avoid
Oddzielne kropki lub punkty, siatki szkieletowe, czyste wycinanki, bloki glitchu, ostrość od krawędzi do krawędzi.

## Image prompt template
`Zapis 3D w technice gaussian splatting przedstawiający {subject}: fotorealistyczny i ostry w centrum, krawędzie rozpadające się na nakładające się półprzezroczyste kolorowe eliptyczne splaty, rozciągnięte smugi zależne od kąta widzenia tam, gdzie pokrycie jest rzadkie, zbłąkane artefakty unoszące się w powietrzu, podłoże zanikające w postrzępiony dysk, ciemna pusta próżnia poza zarejestrowanym obszarem. Bez tekstu, bez interfejsu, bez logo, bez ludzi, bez twarzy.`
