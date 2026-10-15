---
id: manual-line
dimension: style
name: "取扱説明書の線画"
summary: "均一な太さの輪郭だけで物を簡略化し、白地に太い矢印で各手順を示します。陰影は付けません。"
swatch: ["#FCFCFA", "#222222", "#D6D6D2", "#F2A93B"]
winsBack: ["svg-illustration"]
finish: [matte]
tier: short
---

## 手法
物を、最終サイズで約2pxの均一で整った輪郭線だけで描いてください。陰影、ハッチング、質感は付けないでください。各物を判別できる部品に絞り、単純な斜め前からの4分の3ビューで見せてください。動作は太い矢印、曲線の動作線、小さな拡大円のいずれかで示し、色を使う場合はアクセントカラー1色にしてください。1パネルに1手順とし、白い余白を多く取り、全体の縮尺をそろえてください。SVGでは各物のパスを約30本未満に抑え、svgQualityGateで確認してください。

## アクセントとして使う場合
均一な輪郭の図と、動作を示す矢印1本だけを取り入れてください。

## 避けること
陰影とグラデーション、変化する線幅、装飾的な細部、詰め込みすぎたパネル、絵の中に描き込んだ言葉。

## 画像生成プロンプトのテンプレート
`Instruction-manual line drawing of {subject}: uniform black outlines of equal weight, no shading, friendly simplified objects in a plain three-quarter view, one bold arrow showing the action, plenty of white space. No text, no numbers, no logos, no faces.`
