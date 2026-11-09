---
id: gaussian-splat
dimension: style
summary: "Trojrozměrný záznam technikou gaussian splatting: uprostřed fotorealistický, okraje se rozpadají na průsvitné barevné elipsy, plovoucí artefakty a šmouhy, za nimi prázdno."
source: {"summary":"e759b8fb","how":"37b53cf3","accent":"d82b1f85","avoid":"51ac412e","prompt":"7ed96cda"}
---

## How it works
Střed motivu vykreslete jako téměř fotografický záznam, ostrý a správně osvětlený. Směrem k okrajům jej rozbijte na překrývající se průsvitné barevné elipsy, natažené tam, kam kamery nedosáhly, jako rozmazané tahy světla. Zavěste do vzduchu před motiv několik volných plovoucích artefaktů a nechte podklad rozpadnout se do roztřepeného disku. Za zachycenou oblastí je jen tmavé, rovnoměrné prázdno.

## As an accent
Převezměte jen jeden okraj, který se rozpadá na průsvitné eliptické vločky.

## Avoid
Oddělené tečky či body, drátěné modely, čistě vystřižené tvary, glitchové bloky, ostrost od okraje k okraji.

## Image prompt template
`3D záznam technikou gaussian splatting zobrazující {subject}: uprostřed fotorealistický a ostrý, okraje se rozpadají na překrývající se průsvitné barevné eliptické splaty, natažené šmouhy závislé na úhlu pohledu tam, kde je pokrytí slabé, zbloudilé plovoucí artefakty visící ve vzduchu, podklad mizí v roztřepeném disku, za zachycenou oblastí tmavé prázdno. Žádný text, žádné rozhraní, žádná loga, žádní lidé, žádné obličeje.`
