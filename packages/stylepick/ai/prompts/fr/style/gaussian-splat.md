---
id: gaussian-splat
dimension: style
name: "Gaussian splatting"
summary: "Une capture en gaussian splatting : photoréaliste au centre, bords dissous en ellipses colorées translucides, fragments flottants, vide au-delà."
swatch: ["#101114", "#C9B79C", "#5E7A6A", "#B8C7D9", "#D9708F"]
winsBack: []
finish: [matte]
tier: short
source: {"prompt":"7ed96cda"}
---

## Technique
Rendez le centre du sujet comme une capture presque photographique, nette et bien éclairée. Vers les bords, défaites-le en ellipses de couleur translucides qui se chevauchent, étirées dans les directions que les caméras n’ont pas couvertes, comme des coups de pinceau de lumière. Semez quelques fragments flottants suspendus devant le sujet et laissez le sol s’effilocher en un disque déchiqueté. Au-delà de la zone capturée, il n’y a qu’un vide sombre et uniforme.

## En appoint
N’empruntez qu’un bord qui se défait en éclats elliptiques translucides.

## À éviter
Points séparés, fils de fer, détourages propres, blocs de glitch, une image nette d’un bord à l’autre.

## Modèle de prompt d’image
`Capture en gaussian splatting 3D de {subject} : photoréaliste et nette au centre, bords qui se désagrègent en splats elliptiques colorés translucides superposés, traînées étirées dépendant du point de vue là où la couverture est mince, artefacts flottants parasites suspendus dans l’air, le sol s’effilochant en disque déchiqueté, vide sombre au-delà de la zone capturée. Sans texte, sans interface, sans logo, sans personne, sans visage.`
