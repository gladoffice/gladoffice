---
id: dither-1bit
dimension: style
summary: "Apenas pixels pretos e brancos, com cada cinza construído por padrões ordenados ou por pontilhado de difusão de erro."
source: {"summary":"949d3eec","how":"05fbcb9c","accent":"97c92183","avoid":"f72095bf","prompt":"7a85e607"}
---

## How it works
Reduza a imagem a preto e branco em baixa resolução, com cerca de 512 pixels de largura, e depois amplie sem suavização. Construa todos os meios-tons com padrões de pixels: uma grade ordenada de hachura cruzada para áreas lisas, como o céu, e pontilhado de difusão de erro para superfícies orgânicas. Mantenha pelo menos cinco degraus de tom legíveis entre o preto e o branco puros, e ilumine o assunto com forte contraste para que sua silhueta se preserve.

## As an accent
Tome emprestada apenas uma faixa de cinza com dithering como textura.

## Avoid
Pixels cinza ou bordas suavizadas, ampliação borrada, tons de cor, padrões tão finos que parecem cinza chapado.

## Image prompt template
`{subject} como imagem com dithering de 1 bit: apenas pixels pretos e brancos, meios-tons construídos com padrões ordenados de hachura cruzada de Bayer e pontilhado de difusão de erro, pixels quadrados nítidos sem anti-aliasing, baixa resolução, contraste forte. Sem texto, sem logotipos, sem rostos.`
