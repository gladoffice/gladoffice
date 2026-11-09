---
id: voronoi-cells
dimension: style
summary: "Temat rozbity na nieregularne wypukłe komórki, małe wzdłuż krawędzi i duże w spokojnych obszarach, każda w jednym płaskim kolorze."
source: {"summary":"33925a51","how":"2f9964d6","accent":"b7fb1f0a","avoid":"177e9e68","prompt":"f5364d6a"}
---

## How it works
Rozrzuć punkty zalążkowe po obrazie, gęsto wzdłuż krawędzi i detali tematu, rzadko w pustych obszarach, i przydziel każdemu punktowi ten obszar płaszczyzny, który leży do niego najbliżej. Wypełnij każdą komórkę jednym płaskim kolorem pobranym z tematu w tym miejscu, rozdzielone cienkimi bladymi szczelinami. Wystarczy kilkaset komórek: temat daje się odczytać, gdy zmrużysz oczy, a każda komórka pozostaje czystym wypukłym wielokątem.

## As an accent
Zapożycz tylko pole dużych bladych komórek Woronoja jako tło.

## Avoid
Regularne sześciokąty lub trójkąty, jednakowe rozmiary komórek wszędzie, gradienty wewnątrz komórek, tekstury jak spękane błoto.

## Image prompt template
`{subject} jako mozaika Woronoja: obraz podzielony na nieregularne wypukłe wielokątne komórki wokół rozrzuconych punktów zalążkowych, mniejsze komórki wzdłuż krawędzi i detali, większe komórki w płaskich obszarach, każda komórka wypełniona jednym płaskim kolorem, cienkie blade szczeliny między komórkami. Bez tekstu, bez logo, bez twarzy.`
