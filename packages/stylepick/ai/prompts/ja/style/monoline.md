---
id: monoline
dimension: style
name: "モノライン"
summary: "線幅を1種類にそろえ、線端と接合部を丸くした、塗りのない開放的なベクター線画です。"
swatch: ["#F7F5F0", "#22313F", "#E4572E", "#A3B1BD"]
winsBack: [svg-illustration]
finish: [matte]
tier: short
---

## 手法
主題を全体で同じ線幅にし、アイコンサイズで約2px、線端と接合部を丸くして、塗りなしで描いてください。形を少数の連続したパスに簡略化してください。線同士は触れる直前で止め、アクセントカラー1色はストロークの5分の1以下に使ってください。形の内側と周囲に十分な余白を取ってください。SVGでは40本未満のパスを目指し、幅300pxでレンダリングを確認してください。

## アクセントとして使う場合
均一で丸いストロークだけを、アイコンや小さな線画に取り入れてください。

## 避けること
異なる線幅の混在、ベタ塗り、小さくすると詰まる細部、丸い角と尖った角の混在、線のグラデーション。

## 画像生成プロンプトのテンプレート
`Monoline vector illustration of {subject}: single uniform stroke weight, rounded caps and joins, no fills, simplified continuous paths with small gaps, dark line on off-white with one accent colour, generous empty space. No text, no logos, no faces.`
