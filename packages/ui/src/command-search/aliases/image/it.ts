// SPDX-License-Identifier: Apache-2.0
// Italian aliases of the image command search (docs/spec/command-search.md, Search quality):
// what people type when they do not know our name, keyed by command id.
export default {
  'image.edit.undo': 'annulla, annulla ultima azione, torna indietro, undo',
  'image.edit.redo': 'ripristina, rifai, ripeti azione annullata, redo',
  'image.edit.paste': 'incolla, incolla dagli appunti, inserisci dagli appunti',
  'image.edit.copy': 'copia, copia negli appunti',
  'image.edit.cut': 'taglia, taglia negli appunti, sposta negli appunti',
  'image.select.select-all': 'seleziona tutto, selezione totale, seleziona ogni elemento',
  'image.select.deselect': 'deseleziona, annulla selezione, rimuovi selezione',
  'image.select.reselect': 'riseleziona, ripristina selezione, ultima selezione',
  'image.select.invert': 'inverti selezione, seleziona il resto, selezione inversa',
  'image.select.feather': 'sfuma selezione, sfuma bordo, ammorbidisci bordi selezione, feather',
  'image.select.content-aware-fill':
    'riempimento in base al contenuto, rimuovi oggetto, cancella oggetto, riempi da texture circostante',
  'image.select.selectSubject':
    'seleziona soggetto, seleziona persona, selezione automatica del soggetto',
  'image.image.adjustments': 'regolazioni immagine, correzione colore, correggi toni',
  'image.image.brightnessContrast':
    'luminosità e contrasto, schiarisci immagine, scurisci immagine',
  'image.image.levels': 'livelli tonali, istogramma, punto nero, punto bianco',
  'image.image.curves': 'curve, curva tonale, curva di luminosità, gamma',
  'image.image.hueSaturation': 'tonalità e saturazione, intensità colore, regola tonalità',
  'image.image.hslRanges': 'HSL per colore, intervallo colori, tonalità selettiva',
  'image.image.temperatureTint':
    'temperatura e tinta, bilanciamento bianco, scalda foto, raffredda foto',
  'image.image.colorBalance':
    'bilanciamento colore, bilancia colori, correggi dominante, colori di ombre e luci',
  'image.image.blackAndWhite': 'bianco e nero, monocromatico, scala di grigi',
  'image.image.photoFilter': 'filtro fotografico, filtro caldo, filtro freddo, seppia',
  'image.image.channelMixer': 'miscelatore canale, miscela canali RGB, mixer canali',
  'image.image.invertColors': 'inverti colori, negativo, inversione cromatica',
  'image.image.threshold': 'soglia, soglia bianco e nero, due colori, binarizza',
  'image.image.gradientMap': 'mappa gradiente, mappa sfumatura, duotono, colora per luminosità',
  'image.image.selectiveColor': 'correzione colore selettiva, colore selettivo, regola colori CMYK',
  'image.image.desaturate': 'desatura, togli saturazione, rimuovi colore',
  'image.image.imageSize':
    'dimensioni immagine, ridimensiona immagine, risoluzione foto, scala foto',
  'image.image.canvasSize':
    'dimensioni area di lavoro, estendi tela, aggiungi margini, ridimensiona tela',
  'image.image.fit-canvas':
    'adatta area di lavoro al contenuto, ritaglia bordi trasparenti, ritaglio automatico',
  'image.image.image-rotation': 'ruota immagine, cambia orientamento, capovolgi immagine',
  'image.image.rotate-180': 'ruota di 180 gradi, capovolgi immagine, metti sottosopra',
  'image.image.rotate-right': 'ruota a destra, ruota in senso orario, ruota di 90 gradi a destra',
  'image.image.rotate-left':
    'ruota a sinistra, ruota in senso antiorario, ruota di 90 gradi a sinistra',
  'image.image.rotate-angle':
    'ruota di un angolo, angolo di rotazione, rotazione libera, raddrizza',
  'image.image.flip-horizontal': 'rifletti in orizzontale, capovolgi orizzontalmente, specchia',
  'image.image.flip-vertical': 'rifletti in verticale, capovolgi verticalmente, sottosopra',
  'image.image.remove-background': 'rimuovi sfondo, scontorna, sfondo trasparente, cancella sfondo',
  'image.image.recognise-text':
    'riconosci testo, OCR, estrai testo dall’immagine, copia testo da foto',
  'image.image.libraryInsert': 'importa immagini stock, libreria immagini, clipart',
  'image.filter.liquify': 'fluidifica, liquify, spingi pixel, rimodella immagine',
  'image.filter.gaussianBlur': 'sfocatura gaussiana, sfuma con gaussiana, Gaussian blur',
  'image.filter.unsharpMask':
    'maschera di contrasto, aumenta nitidezza, rendi nitido, unsharp mask',
  'image.filter.addNoise': 'aggiungi disturbo, rumore, grana, puntinatura',
  'image.filter.reduceNoise': 'riduci disturbo, elimina rumore, togli grana, denoise',
  'image.filter.pixelate': 'pixella, pixelizza, mosaico, effetto pixel',
  'image.filter.motionBlur': 'sfocatura movimento, effetto mosso, scia di movimento',
  'image.filter.highPass': 'accentua passaggio, passa alto, high pass, accentua dettagli',
  'image.filter.median': 'filtro mediana, rimuovi puntini, riduci granulosità',
  'image.filter.emboss': 'effetto rilievo, rilievo, goffratura, emboss',
  'image.filter.findEdges': 'trova bordi, rileva contorni, estrai bordi',
  'image.tool.move':
    'sposta, sposta livello, trasformazione libera, scala livello, ruota livello, prospettiva',
  'image.tool.selectRect': 'selezione rettangolare, seleziona rettangolo, riquadro selezione',
  'image.tool.selectEllipse': 'selezione ellittica, selezione circolare, seleziona ovale',
  'image.tool.lasso': 'lazo, selezione a mano libera, disegna selezione',
  'image.tool.lassoPolygon': 'lazo poligonale, selezione con segmenti, selezione per vertici',
  'image.tool.lassoMagnetic': 'lazo magnetico, selezione agganciata ai bordi, seleziona contorno',
  'image.tool.quickSelect': 'selezione rapida, pennello selezione, selezione intelligente',
  'image.tool.selectColor': 'bacchetta magica, seleziona colore, seleziona colori simili',
  'image.tool.crop': 'ritaglia immagine, ritaglia foto, crop, ritaglia per proporzioni',
  'image.tool.picker': 'contagocce, preleva colore, campiona colore, pipetta',
  'image.tool.spotHeal':
    'pennello correttivo al volo, rimuovi imperfezioni, elimina macchie, correzione localizzata',
  'image.tool.heal': 'pennello correttivo, ritocca, correggi imperfezioni',
  'image.tool.patch': 'toppa, strumento toppa, sostituisci area, rattoppa immagine',
  'image.tool.contentAwareFill':
    'riempimento in base al contenuto, rimuovi oggetto, cancella oggetto, riempi da texture circostante',
  'image.tool.brush': 'pennello, dipingi, disegna, tratto pennello',
  'image.tool.stamp': 'timbro clone, clona area, copia zona, timbro duplicatore',
  'image.tool.eraser': 'gomma, cancella pixel, cancella tratti',
  'image.tool.gradient': 'sfumatura, gradiente, riempimento sfumato, transizione colore',
  'image.tool.bucket': 'secchiello, riempi area, riempi con colore, secchiello colore',
  'image.tool.blur': 'strumento sfocatura, sfoca, ammorbidisci',
  'image.tool.sharpen': 'strumento nitidezza, aumenta nitidezza, accentua dettagli',
  'image.tool.smudge': 'sfumino, sfuma con il dito, trascina colore, sbava',
  'image.tool.dodge': 'scherma, schiarisci area, dodge',
  'image.tool.burn': 'brucia, scurisci area, burn',
  'image.tool.text': 'strumento testo, scrivi testo, aggiungi scritta, inserisci caratteri',
  'image.tool.pen': 'penna, disegna tracciato, curva Bézier, penna vettoriale',
  'image.tool.shapeRect': 'rettangolo, quadrato, forma rettangolare',
  'image.tool.shapeRounded':
    'rettangolo arrotondato, quadrato arrotondato, forma con angoli arrotondati',
  'image.tool.shapeEllipse': 'ellisse, cerchio, ovale',
  'image.tool.shapePolygon': 'poligono, triangolo, pentagono, esagono',
  'image.tool.shapeStar': 'stella, forma a stella',
  'image.tool.shapeLine': 'linea, traccia linea, disegna linea retta',
  'image.tool.shapeArrow': 'freccia, linea con freccia, freccia direzionale',
  'image.tool.hand': 'mano, sposta area di lavoro, trascina vista, panoramica',
  'image.zoomTool.in': 'lente, strumento zoom, ingrandisci con clic',
  'image.colors.foreground': 'colore di primo piano, colore primario, colore pennello',
  'image.colors.background': 'colore di sfondo, colore secondario',
  'image.colors.swap': 'scambia colori, inverti primo piano e sfondo',
  'image.colors.reset': 'ripristina colori, colori predefiniti, torna a bianco e nero',
  'image.layers.new': 'nuovo livello, aggiungi livello, livello vuoto',
  'image.layers.add-picture':
    'aggiungi immagine come livello, importa immagine su livello, inserisci foto',
  'image.layers.duplicate': 'duplica livello, copia livello, clona livello',
  'image.layers.move-up': 'porta avanti, sposta sopra di un livello, alza di un livello',
  'image.layers.move-down': 'porta indietro, sposta sotto di un livello, abbassa di un livello',
  'image.layers.merge-down':
    'unisci con livello sotto, fondi con livello sottostante, unisci verso il basso',
  'image.layers.delete': 'elimina livello, rimuovi livello',
  'image.layers.mask': 'maschera di livello, aggiungi maschera, nascondi parte del livello',
  'image.layers.style': 'stile livello, effetti livello, ombra esterna, traccia, bagliore, fx',
  'image.layers.adjustment':
    'livello di regolazione, regolazione non distruttiva, correzione su nuovo livello',
  'image.adjustment.levels':
    'livello di regolazione livelli, livelli tonali, punto di bianco e nero',
  'image.adjustment.curves': 'livello di regolazione curve, curva tonale, regola curva',
  'image.adjustment.hueSaturation':
    'livello di regolazione tonalità, tonalità e saturazione, intensità colore',
  'image.adjustment.blackAndWhite':
    'livello di regolazione bianco e nero, monocromatico, scala di grigi',
  'image.adjustment.temperatureTint':
    'livello temperatura e tinta, bilanciamento bianco, temperatura colore',
  'image.layers.animation': 'crea animazione, livelli in fotogrammi, crea fotogrammi, GIF',
  'image.mode.meshWarp':
    'deformazione a griglia, deforma con griglia, distorsione con trama, mesh warp',
  'image.align.left': 'allinea a sinistra, accosta a sinistra, margine sinistro',
  'image.align.hCenter': 'centra in orizzontale, centra in larghezza, metà larghezza',
  'image.align.right': 'allinea a destra, accosta a destra, margine destro',
  'image.align.top': 'allinea in alto, accosta in alto, margine superiore',
  'image.align.vCenter': 'centra in verticale, centra in altezza, metà altezza',
  'image.align.bottom': 'allinea in basso, accosta in basso, margine inferiore',
  'shortcuts.list': 'scorciatoie da tastiera, tasti di scelta rapida, combinazioni di tasti',
  'zoom.in': 'aumenta zoom, ingrandisci, zoom avanti',
  'zoom.out': 'riduci zoom, rimpicciolisci, zoom indietro',
  'zoom.level': 'livello di zoom, percentuale di zoom, ingrandimento, 100%',
  'zoom.fit-page': 'adatta alla finestra, immagine intera, adatta allo schermo',
  'zoom.fit-width': 'adatta alla larghezza, larghezza immagine, adatta in larghezza',
  'image.key.brushSize':
    'dimensione pennello, diametro pennello, pennello più grande, pennello più piccolo',
  'image.key.amount': 'intensità strumento, opacità pennello, flusso pennello',
  'image.key.deleteSelected':
    'cancella contenuto selezione, elimina pixel selezionati, svuota selezione',
  'image.key.fillForeground':
    'riempi selezione, colora selezione, riempi con colore di primo piano',
  'image.key.layerViaCopy':
    'copia selezione su nuovo livello, duplica selezione, crea livello tramite copia',
  'image.key.repeatFilter': 'ripeti ultimo filtro, riapplica filtro, applica di nuovo il filtro',
  'image.key.actualSize': 'dimensioni effettive, 100%, pixel reali, grandezza reale',
  'image.key.stepBackward': 'annulla, annulla ultima azione, torna indietro, undo',
  'image.key.groupLayers': 'raggruppa livelli, crea gruppo livelli, cartella livelli',
  'image.key.ungroupLayers': 'separa livelli, sciogli gruppo livelli, rimuovi gruppo livelli',
  'image.key.nudge': 'sposta di un pixel, spostamento preciso, sposta con frecce',
  'image.image.upscale':
    'ingrandire con AI, migliorare immagine, aumentare risoluzione, super risoluzione, aumentare nitidezza, alta definizione, togliere sfocatura, ridurre pixelatura',
  'image.filter.blurBackground':
    'bokeh, sfocatura ritratto, modalità ritratto, profondità di campo, sfondo sfocato, sfocatura obiettivo, sfocare dietro il soggetto',
  'image.filter.removeScratches':
    'polvere, graffi, puntini, macchie, togliere imperfezioni, vecchie foto, restauro fotografico, riparare una foto, scansione pellicola, scansione foto',
  'image.filter.smartDenoise':
    'riduzione rumore con IA, denoise, ridurre il rumore, togliere la grana, alti ISO, poca luce, foto notturne, eliminare il rumore digitale',
  'image.filter.colorize':
    'colorazione con IA, colorazione automatica, foto a colori, aggiungere colore, colorare foto, dal bianco e nero al colore, vecchie foto, ripristinare il colore, dare colore alle foto',
  'image.filter.filmGrain':
    'grana della pellicola, grana pellicola, grana, effetto pellicola, foto analogica, rumore',
  'image.filter.vignette':
    'vignettatura, angoli scuri, scurisci i bordi, bordi scuri, caduta di luce',
}
