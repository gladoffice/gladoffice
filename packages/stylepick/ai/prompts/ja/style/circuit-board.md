---
id: circuit-board
dimension: style
name: "プリント基板グラフィック"
summary: "緑の基板上の銅配線で被写体を描き、直線を45度で曲げ、先端を丸いパッドで締めくくります。"
swatch: ["#0F5132", "#1E7A4C", "#C8A25A", "#E8E4D8", "#2B2B2B"]
winsBack: []
finish: [metallic]
tier: short
---

## 表現方法
被写体の輪郭と内部の線を、緑の基板上の銅配線として描いてください。直線で進み、45度か90度でのみ曲がり、先端は丸いパッドやビアにしてください。配線幅は2～3種類に絞り、間隔を一定に保ってください。金色の接点、小さな長方形の部品、白いシルク印刷の輪郭を少し加え、読めるラベルは入れないでください。真上からの平面的な構図にし、均一な光を当て、銅にわずかな光沢を持たせてください。

## アクセントとして使う場合
丸いパッドで終わる折れ線状の配線だけを少し取り入れてください。

## 避けること
ネオンのように発光する配線、有機的に曲がる経路、乱雑に重なる電線、読める部品番号。

## 画像プロンプトのテンプレート
`{subject} drawn as a printed circuit board: copper traces running in straight lines with 45-degree bends across a green solder-mask board, round vias and gold-plated pads, a few small surface-mount components, white silkscreen outlines without readable labels, flat top view, crisp macro detail. No readable text, no logos, no faces.`
