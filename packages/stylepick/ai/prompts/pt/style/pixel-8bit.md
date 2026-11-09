---
id: pixel-8bit
dimension: style
summary: "Pixels grossos e visíveis, poucas cores por sprite e fundos chapados, como num videogame doméstico de meados dos anos 1980."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Trabalhe numa grade muito pequena, com cerca de 128 pixels de largura, e amplie com vizinho mais próximo, de modo que cada pixel seja um quadrado nítido. Dê a cada sprite três cores mais transparência, de uma paleta fixa de cerca de 25 cores, sem anti-aliasing nem degradês com dithering. Os fundos são de cor chapada ou de blocos simples que se repetem; o assunto é uma silhueta legível com algumas dezenas de pixels de altura. As imagens geradas são reduzidas, quantizadas e ampliadas do mesmo modo.

## As an accent
Aproveite apenas um sprite grosso ou uma fileira de blocos quadrados de pixels.

## Avoid
Pixels borrados ou irregulares, degradês suaves, mais de quatro cores por sprite, tamanhos de pixel misturados, detalhes em alta resolução.

## Image prompt template
`Pixel art de 8 bits de {subject}: resolução muito baixa, pixels quadrados grossos, três cores por sprite de uma paleta limitada, sem anti-aliasing, sem dithering, fundo de cor chapada ou blocos simples, silhueta legível. Sem texto, sem logotipos, sem rostos.`
