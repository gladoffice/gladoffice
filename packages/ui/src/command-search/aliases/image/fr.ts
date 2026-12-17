// SPDX-License-Identifier: Apache-2.0
// French aliases of the image command search (docs/spec/command-search.md, Search quality):
// what people type when they do not know our name, keyed by command id.
export default {
  'image.edit.undo': 'annuler, revenir en arrière, annuler la dernière action',
  'image.edit.redo': 'rétablir, refaire, rétablir la dernière action',
  'image.edit.paste': 'coller, insérer depuis le presse-papiers, récupérer la copie',
  'image.edit.copy': 'copier, copier la sélection, mettre dans le presse-papiers',
  'image.edit.cut': 'couper, retirer et copier, déplacer la sélection',
  'image.select.select-all': 'tout sélectionner, sélectionner toute l’image',
  'image.select.deselect': 'désélectionner, annuler la sélection, vider la sélection',
  'image.select.reselect': 'resélectionner, restaurer la sélection, dernière sélection',
  'image.select.invert': 'inverser la sélection, sélectionner le complément, prendre le reste',
  'image.select.feather': 'contour progressif, adoucir les bords, estomper la sélection',
  'image.select.content-aware-fill':
    'effacer un objet, supprimer un élément, reconstruire le fond, gomme magique',
  'image.select.selectSubject':
    'détourage automatique, sélectionner une personne, sélection par IA, isoler le sujet',
  'image.image.adjustments': 'corrections de couleur, retouche des couleurs, réglages de tonalité',
  'image.image.brightnessContrast': 'luminosité, contraste, éclaircir, assombrir, exposition',
  'image.image.levels': 'histogramme, point noir, point blanc, niveaux d’entrée, exposition',
  'image.image.curves': 'courbe de tonalité, courbe de contraste, gamma, courbes rvb',
  'image.image.hueSaturation': 'teinte, saturation, vibrance, intensité des couleurs',
  'image.image.hslRanges': 'tsl, hsl, plage de couleurs, teinte sélective, régler une couleur',
  'image.image.temperatureTint':
    'balance des blancs, réchauffer, refroidir, température de couleur, dominante',
  'image.image.colorBalance':
    'balance des couleurs, corriger une dominante, tons foncés, tons moyens, tons clairs',
  'image.image.blackAndWhite': 'niveaux de gris, monochrome, noir et blanc, n&b',
  'image.image.photoFilter': 'filtre réchauffant, filtre refroidissant, teinte photo, sépia',
  'image.image.channelMixer': 'mélange de couches, canaux rvb, mixer les canaux',
  'image.image.invertColors': 'négatif, couleurs inversées, inversion chromatique',
  'image.image.threshold': 'bichromie noir et blanc, bitmap, seuil de luminosité, pochoir',
  'image.image.gradientMap': 'courbe de dégradé, transfert de dégradé, fausses couleurs, bichromie',
  'image.image.selectiveColor': 'correction sélective, cmjn, corriger une couleur',
  'image.image.desaturate':
    'enlever les couleurs, réduire la saturation, niveaux de gris, sans couleur',
  'image.image.imageSize':
    'redimensionner l’image, changer la résolution, dimensions de l’image, agrandir l’image, réduire l’image',
  'image.image.canvasSize':
    'taille de la zone de travail, agrandir le canevas, étendre la toile, ajouter une marge',
  'image.image.fit-canvas':
    'rogner au contenu, rogner la transparence, recadrage automatique du canevas',
  'image.image.image-rotation': 'orienter l’image, faire pivoter l’image, rotation, retournement',
  'image.image.rotate-180': 'retourner à 180°, demi-tour, mettre la tête en bas',
  'image.image.rotate-right': 'tourner vers la droite, rotation horaire, pivoter à droite, 90°',
  'image.image.rotate-left': 'tourner vers la gauche, rotation antihoraire, pivoter à gauche, 90°',
  'image.image.rotate-angle': 'rotation libre, tourner d’un angle, degrés, redresser',
  'image.image.flip-horizontal': 'miroir horizontal, symétrie horizontale, inverser gauche droite',
  'image.image.flip-vertical': 'miroir vertical, symétrie verticale, inverser haut bas',
  'image.image.remove-background':
    'détourer, enlever le fond, fond transparent, effacer l’arrière-plan',
  'image.image.recognise-text':
    'ocr, reconnaissance de texte, extraire le texte, numériser le texte, copier le texte',
  'image.image.libraryInsert': 'banque d’images, photos de stock, bibliothèque d’images, clipart',
  'image.filter.liquify': 'fluidité, déformer l’image, remodeler, amincir, repousser les pixels',
  'image.filter.gaussianBlur': 'flou gaussien, adoucir, lisser l’image, rendre flou',
  'image.filter.unsharpMask':
    'accentuation, renforcer la netteté, masque de flou, détails plus nets',
  'image.filter.addNoise': 'ajouter du bruit, bruit, grain, mouchetures',
  'image.filter.reduceNoise': 'réduire le bruit, débruiter l’image, atténuer le grain, lisser',
  'image.filter.pixelate': 'pixelliser, mosaïque, masquer par pixels, gros pixels',
  'image.filter.motionBlur': 'flou cinétique, flou de bougé, filé, traînée de mouvement',
  'image.filter.highPass': 'passe-haut, détails, contour, accentuer les bords',
  'image.filter.median':
    'médiane, supprimer les petites taches, enlever les poussières, lisser le bruit',
  'image.filter.emboss': 'estampage, relief, gaufrage',
  'image.filter.findEdges': 'détection des contours, dessiner les bords, tracé des contours',
  'image.tool.move':
    'déplacer le calque, position, transformation libre, redimensionner le calque, pivoter le calque, incliner, perspective',
  'image.tool.selectRect': 'sélection rectangulaire, sélectionner un rectangle, cadre de sélection',
  'image.tool.selectEllipse': 'sélection elliptique, sélection ronde, sélectionner un ovale',
  'image.tool.lasso': 'sélection à main levée, dessiner une sélection, lasso libre',
  'image.tool.lassoPolygon': 'lasso polygonal, sélection polygonale, sélectionner par segments',
  'image.tool.lassoMagnetic': 'lasso magnétique, accrocher aux bords, suivre les contours',
  'image.tool.quickSelect': 'sélection rapide, pinceau de sélection, sélection intelligente',
  'image.tool.selectColor':
    'baguette magique, sélectionner par couleur, sélectionner les couleurs proches',
  'image.tool.crop': 'rogner, recadrer l’image, couper les bords, rapport largeur hauteur',
  'image.tool.picker': 'pipette, prélever une couleur, échantillonner une couleur',
  'image.tool.spotHeal':
    'correcteur localisé, enlever une tache, supprimer un défaut, retoucher un bouton',
  'image.tool.heal':
    'correcteur, pinceau de correction, réparer une zone, retoucher une imperfection',
  'image.tool.patch': 'pièce, outil pièce, remplacer une zone, retoucher par pièce',
  'image.tool.contentAwareFill':
    'effacer un objet, supprimer un élément, reconstruire le fond, gomme magique',
  'image.tool.brush': 'pinceau, peindre, dessiner, crayon',
  'image.tool.stamp': 'tampon de duplication, cloner une zone, recopier une zone',
  'image.tool.eraser': 'gomme, gommer, effacer les pixels',
  'image.tool.gradient': 'dégradé, transition de couleurs, fondu de couleurs',
  'image.tool.bucket':
    'pot de peinture, remplir une zone, seau de remplissage, remplissage par aplat',
  'image.tool.blur': 'flouter au pinceau, adoucir, lisser localement',
  'image.tool.sharpen': 'accentuer au pinceau, outil netteté, renforcer les détails',
  'image.tool.smudge': 'doigt, étaler la peinture, estomper, bavure',
  'image.tool.dodge': 'densité moins, éclaircir au pinceau, éclaircir une zone',
  'image.tool.burn': 'densité plus, assombrir au pinceau, foncer une zone',
  'image.tool.text': 'ajouter du texte, écrire sur l’image, insérer une légende, police',
  'image.tool.pen': 'plume, tracé, bézier, courbe vectorielle',
  'image.tool.shapeRect': 'rectangle, carré, boîte rectangulaire',
  'image.tool.shapeRounded': 'rectangle arrondi, coins ronds, forme de bouton',
  'image.tool.shapeEllipse': 'ellipse, cercle, ovale, rond',
  'image.tool.shapePolygon': 'polygone, triangle, pentagone, hexagone',
  'image.tool.shapeStar': 'étoile, forme étoilée, étoile à branches',
  'image.tool.shapeLine': 'ligne droite, trait, segment',
  'image.tool.shapeArrow': 'flèche, pointeur, trait fléché',
  'image.tool.hand': 'main, déplacer la vue, faire défiler, déplacer le canevas',
  'image.zoomTool.in': 'loupe, outil zoom, agrandir la vue',
  'image.colors.foreground': 'premier plan, couleur du pinceau, couleur principale',
  'image.colors.background': 'arrière-plan, couleur secondaire, couleur de fond',
  'image.colors.swap':
    'permuter les couleurs, échanger les couleurs, inverser premier plan et fond',
  'image.colors.reset': 'réinitialiser les couleurs, couleurs par défaut, noir et blanc',
  'image.layers.new': 'nouveau calque, ajouter un calque, calque vide',
  'image.layers.add-picture':
    'insérer une image, placer une image, importer une photo, nouveau calque image',
  'image.layers.duplicate': 'copier le calque, cloner le calque, faire une copie du calque',
  'image.layers.move-up': 'monter le calque, avancer le calque, placer au-dessus',
  'image.layers.move-down': 'descendre le calque, reculer le calque, placer en dessous',
  'image.layers.merge-down':
    'fusionner avec le calque inférieur, fusionner vers le bas, réunir deux calques',
  'image.layers.delete': 'supprimer le calque, effacer le calque, retirer le calque',
  'image.layers.mask': 'masque de fusion, masque de calque, masquer une zone',
  'image.layers.style': 'effets de calque, ombre portée, contour, lueur, fx',
  'image.layers.adjustment': 'calque de réglage, réglage non destructif, correction réversible',
  'image.adjustment.levels': 'calque de niveaux, histogramme, point noir, point blanc',
  'image.adjustment.curves': 'calque de courbes, courbe de tonalité, courbe de contraste',
  'image.adjustment.hueSaturation': 'calque de teinte saturation, vibrance, intensité des couleurs',
  'image.adjustment.blackAndWhite': 'calque noir et blanc, niveaux de gris, monochrome',
  'image.adjustment.temperatureTint':
    'calque température et teinte, balance des blancs, réchauffer, refroidir',
  'image.layers.animation': 'images du gif, animer les calques, bande d’images, images d’animation',
  'image.mode.meshWarp': 'déformation par grille, déformer le calque, maillage, tordre l’image',
  'image.align.left': 'aligner à gauche, caler à gauche, marge gauche',
  'image.align.hCenter': 'centrer à l’horizontale, centrer sur la largeur, milieu en largeur',
  'image.align.right': 'aligner à droite, caler à droite, marge droite',
  'image.align.top': 'aligner en haut, caler en haut, bord du haut',
  'image.align.vCenter': 'centrer à la verticale, centrer sur la hauteur, milieu en hauteur',
  'image.align.bottom': 'aligner en bas, caler en bas, bord du bas',
  'shortcuts.list': 'raccourcis clavier, touches, aide clavier',
  'zoom.in': 'zoom avant, agrandir la vue, augmenter le zoom',
  'zoom.out': 'zoom arrière, réduire la vue, diminuer le zoom',
  'zoom.level': 'niveau de zoom, facteur de zoom, pourcentage de zoom, zoom 100 %',
  'zoom.fit-page': 'adapter à l’écran, image entière, ajuster à la fenêtre, zoom image',
  'zoom.fit-width': 'ajuster à la largeur, largeur de l’image, adapter à la largeur',
  'image.key.brushSize':
    'diamètre du pinceau, taille du pinceau, agrandir le pinceau, réduire le pinceau',
  'image.key.amount': 'opacité du pinceau, intensité de l’outil, transparence, débit',
  'image.key.deleteSelected': 'effacer les pixels sélectionnés, supprimer le contenu sélectionné',
  'image.key.fillForeground':
    'remplir la sélection, peindre la sélection, remplir avec le premier plan',
  'image.key.layerViaCopy':
    'calque par copier, copier dans un nouveau calque, dupliquer la sélection',
  'image.key.repeatFilter':
    'répéter le filtre, réappliquer le dernier filtre, dernier filtre utilisé',
  'image.key.actualSize': 'taille réelle, pixels réels, zoom 100 %',
  'image.key.stepBackward': 'revenir à l’étape précédente, annuler dans l’historique, historique',
  'image.key.groupLayers': 'grouper les calques, dossier de calques, créer un groupe de calques',
  'image.key.ungroupLayers':
    'dégrouper les calques, dissocier les calques, retirer le dossier de calques',
  'image.key.nudge':
    'déplacer avec les flèches, décaler d’un pixel, déplacer la sélection d’un cran',
  'image.image.upscale':
    'agrandir une image, augmenter la résolution, améliorer la netteté, agrandissement par IA, super-résolution, réduire le flou, dépixelliser',
  'image.filter.blurBackground':
    'bokeh, mode portrait, flou de portrait, profondeur de champ, arrière-plan flou, flou d’objectif, fond flou',
  'image.filter.removeScratches':
    'poussière, rayures, taches, points blancs, dépoussiérage, vieille photo, restaurer une photo, réparer une photo, film numérisé, tirage scanné',
  'image.filter.smartDenoise':
    'réduction du bruit, débruiter, débruitage ia, supprimer le bruit, enlever le grain, iso élevé, faible luminosité, photo de nuit',
  'image.filter.colorize':
    'colorisation, coloriser par ia, mettre en couleur, photo noir et blanc en couleur, ajouter des couleurs, colorier une photo, vieille photo, photo ancienne en couleur, restaurer les couleurs',
  'image.filter.filmGrain': 'grain de pellicule, grain argentique, grain, effet argentique, bruit',
  'image.filter.vignette':
    'vignettage, vignetage, coins sombres, assombrir les bords, bords sombres',
}
