---
id: signature-canvas
dimension: motion
name: "Canvas 2D"
summary: "Particules, physique ou dessin génératif sur un canvas 2D."
---

## Mode d’emploi
Utilisez un canvas 2D pour des particules, une physique simple ou des motifs génératifs, pilotés par requestAnimationFrame et un générateur aléatoire à graine. Gardez un nombre de particules raisonnable sur mobile et arrêtez la boucle hors écran. Ajustez le canvas à son conteneur et plafonnez le ratio de pixels à 2.

## À éviter
Un aléatoire sans graine, une consommation CPU sans fin, du texte dans le canvas sans équivalent dans le DOM.
