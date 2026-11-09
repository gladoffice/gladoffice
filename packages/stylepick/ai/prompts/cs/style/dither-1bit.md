---
id: dither-1bit
dimension: style
summary: "Jen černé a bílé pixely, každá šeď je poskládaná z uspořádaných vzorů nebo zrnění z difuze chyby."
source: {"summary":"949d3eec","how":"05fbcb9c","accent":"97c92183","avoid":"f72095bf","prompt":"7a85e607"}
---

## How it works
Zredukujte obraz na černou a bílou při nízkém rozlišení, asi 512 pixelů na šířku, a poté jej zvětšete bez vyhlazování. Všechny střední tóny poskládejte z pixelových vzorů: uspořádanou mřížku křížového šrafování pro hladké plochy, například oblohu, a zrnění z difuze chyby pro organické povrchy. Mezi plnou černou a bílou ponechte nejméně pět čitelných tónových stupňů a objekt nasvěťte silným kontrastem, aby jeho silueta přežila.

## As an accent
Vypůjčte si jen jedno ditherované šedé pásmo jako texturu.

## Avoid
Šedé pixely nebo vyhlazené hrany, rozmazané zvětšení, barevné nádechy, vzory tak jemné, že splývají v plochou šeď.

## Image prompt template
`{subject} jako 1bitový ditherovaný obraz: jen černé a bílé pixely, střední tóny poskládané z uspořádaných Bayerových křížových vzorů a zrnění z difuze chyby, ostré čtvercové pixely bez vyhlazování, nízké rozlišení, silný kontrast. Bez textu, bez log, bez obličejů.`
