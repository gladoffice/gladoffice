---
id: voronoi-cells
dimension: style
summary: "O assunto quebrado em células convexas irregulares, pequenas nas bordas e grandes nas áreas calmas, cada uma em cor chapada."
source: {"summary":"33925a51","how":"2f9964d6","accent":"b7fb1f0a","avoid":"177e9e68","prompt":"f5364d6a"}
---

## How it works
Espalhe pontos-semente pela imagem, densos ao longo das bordas e dos detalhes do assunto, esparsos nas áreas vazias, e dê a cada ponto a região do plano mais próxima dele. Preencha cada célula com uma única cor chapada, amostrada do assunto naquele ponto, separadas por finas frestas pálidas. Algumas centenas de células bastam: o assunto se lê ao apertar os olhos, enquanto cada célula continua sendo um polígono convexo limpo.

## As an accent
Aproveite apenas um campo de grandes células de Voronoi pálidas como fundo.

## Avoid
Hexágonos ou triângulos regulares, células de tamanho igual em toda parte, degradês dentro das células, texturas de lama rachada.

## Image prompt template
`{subject} renderizado como um mosaico de Voronoi: a imagem dividida em células poligonais convexas irregulares em torno de pontos-semente espalhados, células menores ao longo das bordas e dos detalhes, células maiores nas áreas chapadas, cada célula preenchida com uma única cor chapada, finas frestas pálidas entre as células. Sem texto, sem logotipos, sem rostos.`
