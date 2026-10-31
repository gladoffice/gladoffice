// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Abrir GladOffice',
  navAbout: 'Acerca de',
  navPrivacy: 'Privacidad',
  navLicenses: 'Licencias y créditos',
  navStyles: 'Estilos',
  opensInNewTab: 'se abre en una pestaña nueva',

  // Not found (404.html)
  notFoundTitle: 'Página no encontrada',
  notFoundText:
    'No hay nada en esta dirección. Puede que el enlace esté desactualizado o mal escrito.',

  // About
  aboutTitle: 'Acerca de GladOffice',
  aboutDescription:
    'GladOffice es una suite ofimática gratuita que funciona en tu navegador, sin cuenta. Tus archivos permanecen en tu dispositivo.',
  aboutIntro: 'GladOffice es una suite ofimática gratuita que funciona en tu navegador.',
  aboutApps:
    'Incluye documentos, hojas de cálculo, presentaciones, PDF, diseño, maquetas de sitios web y aplicaciones, y código y texto.',
  aboutNoAccount: 'No necesitas una cuenta.',
  aboutOffline: 'Funciona sin conexión.',
  aboutLocal: 'Tus archivos permanecen en tu dispositivo.',
  aboutFormats: 'Abre y guarda archivos Word, Excel, PowerPoint y PDF.',
  aboutAi: 'IA opcional con tu propio proveedor.',
  versionHeading: 'Versión',
  version: 'Versión {version}',
  licensesPointer: 'Código fuente, licencias y permisos: {licenses}.',
  connectorPointer:
    'Las herramientas de IA de tu ordenador, como Claude Code o Codex, pueden trabajar en GladOffice a través del {connector}.',
  licenseLink: 'Licencia',
  thirdPartyNotices: 'Avisos de terceros',
  noticeLink: 'Avisos',
  converterText:
    'El conversor opcional abre y guarda archivos antiguos de Office y archivos OpenDocument (doc, xls, ppt, odt, ods, odp y rtf) mediante LibreOffice, compilado para WebAssembly y distribuido bajo la Mozilla Public License 2.0. Su código fuente: {libreoffice}. Nuestras modificaciones y los scripts de compilación: {buildScripts}.',
  contactHeading: 'Contacto',
  contactText: 'Puedes enviar tus preguntas y sugerencias a {email}.',
  privacyPointer: 'Cómo trata GladOffice tus datos: {privacy}.',

  // Licences & credits
  licensesTitle: 'Licencias y créditos',
  licensesDescription:
    'Licencias, permisos y créditos de GladOffice, sus bibliotecas y las obras que creas con él.',
  openSourceHeading: 'Código abierto',
  openSourceText:
    'GladOffice es de código abierto bajo la licencia Apache-2.0: {license}. Código fuente: {github}. Los componentes de terceros conservan sus propias licencias.',
  ownershipHeading: 'Tus archivos te pertenecen',
  ownershipText:
    'Los documentos y las demás obras que creas son tuyos. No reclamamos ningún derecho sobre ellos.',
  permissionHeading: 'Permiso adicional a la licencia Apache-2.0',
  permissionText:
    'Además de lo previsto en la licencia MIT, los documentos, diapositivas, sitios web, vídeos, música y demás obras que crees con las plantillas, imágenes, iconos, música y sonidos de GladOffice se pueden utilizar para cualquier fin, incluido el comercial, sin atribución y sin incluir ningún aviso de licencia.',
  permissionScope:
    'Este permiso se refiere a tus obras. Las fuentes y los componentes de terceros conservan sus propias licencias.',
  templatesHeading: 'Plantillas',
  templatesText: 'Los colaboradores de GladOffice crean sus plantillas con ayuda de la IA.',
  templatesGallery:
    'Las plantillas de sitios web de la colección TheGallery están adaptadas de TheGallery de Kyle Provost (licencia MIT, copyright 2026 Kyle Provost), también creado con ayuda de la IA. Todas las plantillas tienen licencia MIT, con el permiso adicional anterior para las obras que crees con ellas.',
  picturesHeading: 'Imágenes',
  picturesText:
    'Los colaboradores de GladOffice crean sus imágenes con ayuda de la IA y las dedican al dominio público bajo CC0 1.0 Universal.',
  picturesGallery:
    'Las imágenes de las plantillas de sitios web TheGallery proceden del código de los propios sitios y tienen licencia MIT: TheGallery, copyright 2026 Kyle Provost. Gracias. La atribución y la licencia completas se encuentran en {notice}.',
  iconsHeading: 'Iconos',
  iconsText:
    'Phosphor Icons es una biblioteca de iconos de terceros bajo la licencia MIT. Su licencia completa se encuentra en {notices}.',
  fontsHeading: 'Fuentes',
  fontsText:
    'Todas las familias de fuentes incluidas en GladOffice tienen licencia SIL Open Font License (OFL) o Apache 2.0. Está permitido incrustarlas en documentos. Los nombres de fuente reservados (Reserved Font Names) y los cambios locales de nombre se documentan en {notice} y en las licencias de las fuentes en {notices}. Los archivos de fuentes OFL no se pueden vender por separado.',
  musicHeading: 'Música y sonidos',
  musicIntro:
    'La música y los sonidos de GladOffice se almacenan como partituras o parámetros de síntesis en el código, no como grabaciones.',
  musicScores:
    'Un archivo .gladmusic contiene datos musicales: notas, ritmo y elección de instrumentos. Los archivos de partituras tanto de las piezas originales como de las clásicas están bajo CC0 1.0 Universal; consulta {scoreLicense}.',
  musicSources:
    'Las partituras clásicas proceden de ediciones impresas de dominio público y de codificaciones bajo CC0 o de dominio público. Gracias a OpenScore, PDMX, Mutopia y las demás fuentes enumeradas en {notice}.',
  musicSynth:
    'El sintetizador de GladOffice genera el sonido en tu navegador (código Apache-2.0). Los sonidos de los instrumentos son archivos de parámetros de ese sintetizador, forman parte del software Apache-2.0 y se ajustaron a partir de grabaciones bajo CC0 o de dominio público que no se distribuyen con el software. Las fuentes se encuentran en {notice} y {assets}.',
  musicEffects:
    'El sintetizador genera los efectos de sonido a partir de parámetros de síntesis definidos en el código (MIT). Algunos de estos parámetros se obtuvieron analizando grabaciones de referencia que no se distribuyen con el software; consulta «Sound effects analysed from recordings» en {assets}.',
  musicExports:
    'La música y los sonidos que exportes o añadas a tus presentaciones son tus obras y están cubiertos por el permiso adicional anterior. Esto incluye MP3, WAV, FLAC, M4A, partituras PDF/PNG/SVG y vídeos.',
  builtOnHeading: 'Proyectos utilizados y código fuente',
  builtOnIntro:
    'GladOffice utiliza principalmente los siguientes motores y bibliotecas de terceros (entre otros):',
  builtOnSvelte: 'Svelte (casi toda la interfaz, excepto Sheets);',
  builtOnText:
    'GenOffice de Mainfunc, Inc. (Genspark), Apache-2.0 (el editor de documentos y los motores que leen, escriben y convierten archivos .docx, .xlsx y .pptx);',
  builtOnDocs: 'Tiptap y ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc y Calamine (Sheets);',
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract y QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX y Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow y tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz y Mediabunny (diseño de página, fuentes y vídeo);',
  enginesText:
    'Sus licencias y créditos se encuentran en {notices}; hay más agradecimientos en {notice}.',
  mtxText:
    'El decodificador MicroType Express (MTX) está bajo MPL-2.0. Su código fuente se encuentra en el repositorio, en {mtx}.',
  trademarksHeading: 'Declaración',
  trademarksText:
    'GladOffice es un proyecto independiente. No está afiliado a Microsoft, Adobe, Genspark ni a ninguna otra empresa u organización. Word, Excel, PowerPoint, PDF y los demás nombres mencionados son marcas de sus respectivos propietarios y se utilizan únicamente para describir la compatibilidad de formatos de archivo.',
  sourceStatementText:
    'Este proyecto no ha desensamblado ni aplicado ingeniería inversa a ningún software propietario de código cerrado. Todo el código y las bibliotecas externas que utiliza son software libre y de código abierto, bajo licencias permisivas (como MIT, Apache 2.0 y BSD) o de copyleft débil (MPL 2.0); no utiliza código bajo licencias de copyleft fuerte como GPL, AGPL o LGPL.',
  copyrightHeading: 'Cuestiones de derechos de autor',
  copyrightText:
    'Si tienes alguna inquietud sobre derechos de autor, contacta con {email} e indica el elemento y los detalles para que podamos investigarlo.',
  scoreLicenseLink: 'Licencia de las partituras (CC0 1.0)',
  assetModificationsLink: 'Modificaciones de los recursos',

  // Connector (connector.html)
  connectorTitle: 'Conector de GladOffice',
  connectorDescription:
    'Instala el conector de GladOffice, un pequeño programa que permite a las herramientas de IA de tu ordenador trabajar con GladOffice.',
  connectorIntro:
    'Las herramientas de IA de tu ordenador, como Claude Code, Codex o Cursor, trabajan con GladOffice a través de un pequeño programa en ese mismo ordenador: el conector de GladOffice. Ese programa no puede ser una página web ni una extensión del navegador, así que lo instalas una sola vez, fuera del navegador.',
  connectorInstallHeading: 'Instalar',
  connectorNode:
    'El conector necesita Node.js 22.12 o posterior. Ejecuta en una terminal el comando para tu sistema: conecta tus navegadores y tus herramientas de IA en un solo paso.',
  connectorMacLinux: 'macOS y Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Desarrolladores (npm)',
  connectorAfter:
    'Después, reinicia las herramientas de IA que ya estaban en ejecución para que detecten el conector y selecciona Reintentar en la extensión de navegador de GladOffice.',
  connectorRemoveHeading: 'Eliminar',
  connectorRemove: 'Para desconectar tus navegadores y herramientas de IA, ejecuta:',
  connectorReleases:
    'Los scripts de instalación forman parte de cada versión de GladOffice ({releases}). Comprueban si Node.js está instalado y luego ejecutan el comando de configuración anterior.',
  copy: 'Copiar',
  copied: 'Copiado',

  // Privacy
  privacyTitle: 'Privacidad',
  privacyDescription:
    'GladOffice no recopila ninguna información sobre ti. Tus documentos nunca salen de tu dispositivo.',
  privacyIntro:
    'GladOffice funciona en tu navegador. No recopilamos ninguna información sobre ti y tus documentos nunca salen de tu dispositivo.',
  noneHeading: 'Lo que no tenemos',
  noneAnalytics: 'Ningún tipo de analítica ni estadísticas.',
  noneTracking: 'Sin publicidad ni seguimiento mediante complementos de redes sociales.',
  noneAccounts: 'Sin cuentas.',
  noneCookies:
    'No se envían cookies ni datos similares a un servidor. Lo que GladOffice guarda en tu navegador (ajustes como el idioma y el tema, archivos recientes y copias de recuperación) solo sirve para que la aplicación funcione: permanece en tu navegador, nunca se sincroniza entre dispositivos y se elimina cuando borras los datos de navegación de este sitio. El sitio en sí es estático; la aplicación se ejecuta localmente en tu navegador.',
  noneFonts:
    'Sin fuentes externas. Todas las fuentes se alojan en nuestro propio dominio; no usamos Google Fonts ni ningún otro servicio de fuentes.',
  noneResources:
    'Sin recursos externos. Las plantillas y los demás archivos se alojan en nuestro propio dominio; no cargamos ni incrustamos contenido de otros sitios.',
  documentsHeading: 'Tus documentos',
  documentsText:
    'Los documentos que abres, creas y editas nunca salen de tu dispositivo. La lista de archivos recientes y las copias de recuperación que protegen el trabajo sin guardar se conservan en el almacenamiento de tu navegador (IndexedDB). La caché sin conexión solo contiene la aplicación, las plantillas y las fuentes, nunca tus documentos.',
  aiHeading: 'IA',
  aiText:
    'La IA está desactivada por defecto. Solo después de configurar tu propio proveedor de IA y pulsar Enviar se envía el contenido, directamente desde tu navegador a ese proveedor, según su política de privacidad. Ninguno de nuestros servidores actúa como intermediario y tus claves permanecen en tu dispositivo.',
  externalHeading: 'Contenido externo en los documentos',
  externalText:
    'No se cargan las imágenes que un documento enlaza desde otros sitios: GladOffice muestra un marcador de posición o un enlace en su lugar, por lo que abrir un documento nunca conecta con otro sitio.',
  logsHeading: 'Registros del servidor',
  logsText:
    'El sitio consta de páginas estáticas alojadas en Cloudflare; no operamos ningún servidor propio ni conservamos registros de acceso. Para servir las páginas y bloquear ataques, Cloudflare procesa datos técnicos de cada visita (como la dirección IP y datos del navegador, y una cookie de seguridad cuando es necesaria) de acuerdo con {cloudflarePolicy}, fuera de nuestro control. Hemos desactivado todas las funciones opcionales de estadísticas de Cloudflare (como Web Analytics y las métricas de rendimiento del navegador), y nuestras páginas no contienen ningún script de analítica; el panel solo muestra los totales integrados en la plataforma, nunca visitantes individuales.',
  cloudflarePolicy: 'su propia política de privacidad',
  logsOtherSites:
    'Nuestros otros sitios bajo gladoffice.com (los sitios de plantillas, tmpl…; de fuentes, font…; de imágenes, img…) y los archivos del conversor de documentos se alojan de la misma manera.',
  extensionHeading: 'Extensión del navegador y herramientas de IA en tu ordenador',
  extensionText:
    'La extensión de navegador de GladOffice es opcional. Solo funciona en gladoffice.com, solicita un único permiso (para comunicarse con un programa de tu ordenador), no recopila nada y no envía nada a Internet. Solo transmite mensajes entre la página de GladOffice y la herramienta de línea de comandos de GladOffice de tu ordenador, mediante la cual una herramienta de IA que ejecutes tú puede leer y editar los documentos abiertos en la página. No se establece ninguna conexión hasta que lo permitas en la página; mientras haya una herramienta conectada, la página lo indica y puedes desconectarla en cualquier momento. La aplicación de escritorio acepta las mismas conexiones, solo desde tu propio ordenador. Lo que una herramienta de este tipo envíe a su proveedor de IA depende de esa herramienta y de ese proveedor.',
  desktopHeading: 'Aplicaciones de escritorio y móviles, línea de comandos',
  desktopText:
    'Las aplicaciones de escritorio y móviles y la herramienta de línea de comandos no recopilan nada. En las aplicaciones, la IA funciona como se describe arriba, salvo que las solicitudes se envían desde la aplicación en lugar del navegador y las claves que decides recordar se guardan en el almacenamiento seguro del sistema. La herramienta de línea de comandos no realiza solicitudes de red por sí misma.',
  changesHeading: 'Cambios',
  changesText: 'Cuando esta página cambia, actualizamos la fecha que aparece al final.',
  questionsHeading: 'Sugerencias y preguntas',
  questionsText:
    'Puedes dejar sugerencias y preguntas en las incidencias y los debates de GitHub ({github}) o enviarlas por correo a {email}.',
  updated: 'Última actualización: {date}',
} satisfies SiteStrings
