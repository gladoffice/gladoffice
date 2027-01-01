// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Abrir {brand}',
  navAbout: 'Acerca de',
  navPrivacy: 'Privacidad',
  navLicenses: 'Licencias',
  navStyles: 'Estilos',
  navHelp: 'Ayuda',
  navDocs: 'Documentación técnica',
  opensInNewTab: 'se abre en una pestaña nueva',

  // Not found (404.html)
  notFoundTitle: 'Página no encontrada',
  notFoundText:
    'No hay nada en esta dirección. Puede que el enlace esté desactualizado o mal escrito.',

  // About
  aboutTitle: 'Acerca de {brand}',
  aboutDescription:
    'Qué es esta aplicación y qué hace, qué versión está en línea, dónde están su código fuente y sus licencias, y cómo contactarnos.',
  aboutIntro:
    '{brand} es una suite ofimática gratuita y de código abierto para el navegador y el escritorio.',
  aboutApps:
    'Incluye herramientas para documentos, hojas de cálculo, presentaciones, PDF, diseño, prototipos de sitios web y aplicaciones, vídeo, imágenes, dibujos vectoriales, música, audio, código y texto.',
  aboutNoAccount: 'No necesitas una cuenta y no hay rastreo.',
  aboutOffline: 'Funciona sin conexión.',
  aboutLocal: 'Tus archivos permanecen en tu dispositivo.',
  aboutFormats: 'Abre y guarda archivos Word, Excel, PowerPoint y PDF.',
  aboutAi:
    'La IA es opcional y puedes usar tu propio proveedor. El reconocimiento de texto, la eliminación de fondos y objetos y la conversión de texto a voz se ejecutan en tu dispositivo.',
  versionHeading: 'Versión',
  version: 'Versión {version}',
  licensesPointer: 'Código fuente, licencias y permisos: {licenses}.',
  footerLicence: 'Texto {text} · Imágenes {pictures} · Código {code}',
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
    'GladOffice es de código abierto y se distribuye bajo la Apache License 2.0 ({license}). El código fuente está en {github}. Los componentes de terceros conservan sus propias licencias.',
  ownershipHeading: 'Tus archivos te pertenecen',
  ownershipText:
    'Los documentos y las demás obras que creas son tuyos. No reclamamos ningún derecho sobre ellos.',
  permissionHeading: 'Permiso adicional para tus obras',
  permissionText:
    'Además, los documentos, diapositivas, sitios web, vídeos, música y demás obras que crees con las plantillas, imágenes, iconos, música y sonidos de GladOffice se pueden utilizar para cualquier fin, incluido el comercial, sin atribución ni aviso de licencia.',
  permissionScope:
    'Este permiso se refiere a tus obras. Las fuentes y los componentes de terceros conservan sus propias licencias.',
  templatesHeading: 'Plantillas',
  templatesText: 'Los colaboradores de GladOffice crean sus plantillas con ayuda de la IA.',
  websiteTextHeading: 'Textos de los sitios web e instrucciones para la IA',
  websiteText:
    'Los textos que solo aparecen en los sitios web de GladOffice, es decir, las descripciones de estilos del sitio Estilos y los artículos del sitio de ayuda, se publican bajo la licencia {ccBySa}. Los textos que también se distribuyen con la aplicación o la herramienta de línea de comandos, como las guías de IA y la ayuda integrada, se rigen por la licencia Apache 2.0, al igual que el código.',
  promptsText:
    'Las instrucciones que puedes copiar en el sitio de estilos y en la aplicación se dedican al dominio público bajo {cc0}.',
  promptsCheck:
    'Revisa lo que genera la IA a partir de una instrucción antes de usar el resultado y comprueba que no infrinja los derechos de nadie.',
  picturesHeading: 'Imágenes',
  picturesText:
    'Los colaboradores de GladOffice crean sus imágenes con ayuda de la IA y las dedican al dominio público bajo CC0 1.0 Universal.',
  illustrationsText:
    'Algunos personajes de la biblioteca de recursos SVG son dibujos de cuatro colecciones dedicadas al dominio público bajo CC0 1.0. Se trata de Humaaans y Open Peeps, de Pablo Stanley, y de Toon Characters 1 y Shape Characters, de Kenney. Gracias a sus autores. Para GladOffice, los dibujos se volvieron a recortar en piezas separadas y se les añadió un esqueleto de animación. Las figuras de Open Peeps se colorearon con la paleta oficial de esa colección. La fuente de cada dibujo figura en {assets}.',
  iconsHeading: 'Iconos',
  iconLibrariesText:
    'Los iconos proceden de bibliotecas de iconos de terceros: Phosphor Icons, Octicons y Fluent UI System Icons bajo la licencia MIT, y Lucide bajo la licencia ISC. Sus licencias completas se encuentran en {notices}.',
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
    'El sintetizador de GladOffice genera el sonido en tu navegador (código Apache-2.0). Los sonidos de los instrumentos se definen en archivos de parámetros del sintetizador que forman parte del software Apache-2.0. Estos parámetros se ajustaron a partir de grabaciones bajo CC0 o de dominio público que no se distribuyen con el software. Las fuentes se encuentran en {notice} y {assets}.',
  musicEffects:
    'El sintetizador genera los efectos de sonido a partir de parámetros de síntesis definidos en el código (Apache-2.0). Algunos de estos parámetros se obtuvieron analizando grabaciones de referencia que no se distribuyen con el software. Consulta la sección «Sound effects analysed from recordings» en {assets}.',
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
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract y QuickJS (PDF; Tesseract también reconoce texto en imágenes);',
  builtOnCode: 'CodeMirror, marked, KaTeX y Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow y tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz y Mediabunny (diseño de página, fuentes y vídeo);',
  builtOn3d: 'three.js (modelos y escenas 3D);',
  builtOnPictures:
    'ONNX Runtime, U²-Net (eliminación de fondos de imágenes) y MI-GAN (eliminación de objetos e imperfecciones; se entrenó con el conjunto de datos Places2, que sus autores ofrecen para la investigación académica y la educación);',
  builtOnUpscale:
    'Real-ESRGAN (ampliación de imágenes; sus autores lo entrenaron con los conjuntos de imágenes DF2K y OST. DIV2K forma parte de DF2K y «se ofrece exclusivamente para la investigación académica»);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba y pypinyin (síntesis de voz sin conexión; los datos de entrenamiento de las voces en chino de Kokoro se obtuvieron bajo licencia de LongMaoData);',
  builtOnSpeechToText: 'Whisper, Silero VAD y OpenCC (voz a texto sin conexión);',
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
    'No se envían cookies ni datos similares a ningún servidor. GladOffice solo guarda en el navegador lo necesario para que la aplicación funcione: tu configuración (como el idioma, el tema y el nombre que indiques para los comentarios), la lista de archivos recientes y las copias de recuperación. Estos datos permanecen en el navegador, nunca se sincronizan entre dispositivos y se eliminan si borras los datos de este sitio en el navegador. En Configuración puedes exportar tus ajustes a un archivo, incluir los documentos guardados en el navegador si lo deseas y volver a importarlos. El archivo permanece donde lo guardes y nunca se exportan las claves de los proveedores de IA. El sitio es estático; la aplicación se ejecuta localmente en tu navegador.',
  noneFonts:
    'Sin fuentes externas. Todas las fuentes se alojan en nuestro propio dominio; no usamos Google Fonts ni ningún otro servicio de fuentes.',
  noneResources:
    'Sin recursos externos. Las plantillas y los demás archivos se alojan en nuestro propio dominio; no cargamos ni incrustamos contenido de otros sitios.',
  documentsHeading: 'Tus documentos',
  documentsText:
    'Los documentos que abres, creas y editas nunca salen de tu dispositivo. Aparte de lo que se envía a un proveedor de IA (más abajo), hay tres excepciones, y las tres las inicias tú. Cuando otro sitio web envía un archivo a GladOffice y aceptas abrirlo, al guardar se devuelve el archivo editado a ese sitio web. El mando con el móvil de la aplicación de escritorio envía las diapositivas y tus notas del orador al móvil por la red local, sin cifrado. Cuando publicas un sitio web, sus archivos se envían al servicio que has elegido (más abajo).La lista de archivos recientes y las copias de recuperación que protegen el trabajo sin guardar se conservan en el almacenamiento del navegador (IndexedDB). La caché sin conexión contiene solo la aplicación y los archivos que descarga de nuestros propios sitios (plantillas, imágenes, música y fuentes, además del conversor, los datos de reconocimiento de texto, los modelos de IA y las voces una vez que los hayas usado), nunca tus documentos.',
  aiHeading: 'IA',
  aiText:
    'La IA está desactivada de forma predeterminada. Una vez que configures tu propio proveedor de IA, el contenido solo se le envía, directamente desde tu navegador, cuando pulsas Enviar o inicias un comando de IA, como Traducir documento, Revisar ortografía o Generar una imagen. Probar conexión y Usar estos ajustes envían una prueba breve. No hay ningún servidor nuestro de por medio y tus claves se quedan en tu dispositivo. El reconocimiento de texto, el reconocimiento de voz, la eliminación de fondos, la eliminación de objetos con IA, la ampliación y mejora inteligentes, la reducción de ruido inteligente y la conversión de texto a voz no necesitan proveedor: se ejecutan en tu dispositivo, con modelos y datos descargados de nuestro propio sitio la primera vez que los usas, y lo que procesan se queda en tu dispositivo.',
  externalHeading: 'Contenido externo en los documentos',
  externalText:
    'Las imágenes que un documento enlaza desde otros sitios no se cargan: GladOffice muestra un marcador de posición o un enlace. Así, al abrir un documento no se establece contacto con ningún otro sitio. El contenido que tú insertes en Design, Website & App y Slides, como un vídeo o un mapa, solo se carga desde su sitio al pulsar Vista previa; si exportas un sitio, este carga el contenido de la forma habitual. Cuando firmas un documento con un sello de tiempo, solo se envía una huella digital de la firma al servidor de sellado de tiempo que indiques.',
  publishHeading: 'Publicación de un sitio web',
  publishText:
    'Cuando pulsas Publicar, GladOffice envía los archivos del sitio web y tu token de acceso o tu inicio de sesión directamente desde tu dispositivo al servicio que has elegido, Cloudflare o GitHub, y a nadie más. Cuando pulsas «Iniciar sesión», o abres o guardas los artículos de un sitio web publicado, GladOffice también se comunica directamente con ese servicio. Por lo demás, no se envía nada antes de que pulses Publicar. Cualquiera puede abrir el sitio publicado, y todo el mundo puede ver los archivos de un repositorio público.',
  publishToken:
    'El token o el inicio de sesión nunca forma parte de un documento ni de una copia de seguridad de los ajustes. En la aplicación de escritorio se guarda en el llavero del sistema o, si no hay ninguno, solo hasta que cierras la aplicación; la línea de comandos guarda su inicio de sesión en un archivo que solo tú puedes leer. En la aplicación web, que solo publica en GitHub, el token se guarda en memoria hasta que cierras o recargas la página o, si decides recordarlo, sin cifrar en este navegador hasta que borres los datos del sitio. «Olvidar token» o «Cerrar sesión» lo elimina en cualquier momento.',
  publishKept:
    'El documento recuerda dónde está el sitio web: en Cloudflare, la cuenta, el nombre y la dirección; en GitHub, el repositorio, la rama y la carpeta. El repositorio contiene además el identificador interno del documento y una lista de los archivos del sitio web.',
  logsHeading: 'Registros del servidor',
  logsText:
    'El sitio consta de páginas estáticas alojadas en Cloudflare; no operamos ningún servidor propio ni conservamos registros de acceso. Para servir las páginas y bloquear ataques, Cloudflare procesa datos técnicos de cada visita (como la dirección IP y datos del navegador, y una cookie de seguridad cuando es necesaria) de acuerdo con {cloudflarePolicy}, fuera de nuestro control. Hemos desactivado todas las funciones opcionales de estadísticas de Cloudflare (como Web Analytics y las métricas de rendimiento del navegador), y nuestras páginas no contienen ningún script de analítica; el panel solo muestra los totales integrados en la plataforma, nunca visitantes individuales.',
  cloudflarePolicy: 'su propia política de privacidad',
  logsOtherSites:
    'Los demás sitios que tenemos en gladoffice.com (los de plantillas, tmpl…; los de fuentes, font…; los de imágenes, img…; las imágenes del sitio de estilos, thumb… y preview…; y el repositorio de paquetes de la aplicación de escritorio, apt…) y los archivos del conversor de documentos se alojan del mismo modo.',
  extensionHeading: 'Extensión del navegador y herramientas de IA en tu ordenador',
  extensionText:
    'La extensión de navegador de GladOffice es opcional. Solo funciona en gladoffice.com, solicita dos permisos (para comunicarse con un programa de tu ordenador y guardar sus propios ajustes), no recopila nada y no envía nada a Internet. Se limita a transmitir mensajes entre la página de GladOffice y la herramienta de línea de comandos de GladOffice en tu ordenador; esta última permite que una herramienta de IA que tú mismo ejecutes lea y edite los documentos abiertos en la página. No se establece ninguna conexión hasta que lo permitas en la página; mientras haya una herramienta conectada, la página lo indica y puedes desconectarla en cualquier momento. La aplicación de escritorio admite las mismas conexiones, solo desde tu propio ordenador. Lo que una herramienta de este tipo envíe a su proveedor de IA depende de esa herramienta y de ese proveedor.',
  extensionSees:
    'Una vez que has permitido una herramienta así, lee sin volver a preguntarte. Eso incluye dos listas. Tus pestañas abiertas en GladOffice: el nombre y el tipo de cada una, si tiene cambios sin guardar, los formatos en los que se puede guardar y qué está reproduciendo. Tus archivos recientes: el nombre, el tipo, el tamaño y la fecha del último cambio de cada uno, si lo marcaste con una estrella y si está abierto. Las listas no contienen nada de lo que hay dentro de los archivos.',
  extensionOpenCheck:
    'Un programa de tu ordenador que nombre un archivo por su ruta completa puede saber, sin preguntarte, si ese archivo está abierto en GladOffice y tiene cambios sin guardar. Así se evita que sobrescriba tu trabajo.',
  extensionLimitedUse:
    'El uso de la información por parte de GladOffice Bridge cumple la Política de Datos de Usuario de Chrome Web Store, incluidos los requisitos de uso limitado (Limited Use).',
  desktopHeading: 'Aplicaciones de escritorio y móviles, línea de comandos',
  desktopText:
    'Las aplicaciones de escritorio y para móviles y la herramienta de línea de comandos no recopilan ningún dato. En las aplicaciones, la IA funciona como se ha descrito, salvo que las solicitudes se envían desde la aplicación y no desde un navegador, y las claves que decidas recordar se guardan en el almacenamiento seguro del sistema. Aproximadamente una vez al día, la aplicación de escritorio busca una versión nueva en GitHub, donde se publican sus versiones. No envía ningún identificador aparte del número de versión. En Actualizaciones y almacenamiento puedes elegir que se te avise antes o que no se busquen actualizaciones. La herramienta de línea de comandos solo descarga las imágenes cuya dirección le indiques, así como plantillas, música, imágenes y archivos de reconocimiento de texto de nuestros propios sitios cuando un comando los necesita; su comando verify-site también lee el sitio que indiques y la lista de versiones en GitHub. Sus comandos publish y content se conectan a Cloudflare o GitHub con tu token de acceso cuando los ejecutas, para publicar un sitio web o para leer y guardar sus artículos.',
  changesHeading: 'Cambios',
  changesText: 'Cuando esta página cambia, actualizamos la fecha que aparece al final.',
  questionsHeading: 'Sugerencias y preguntas',
  questionsText:
    'Puedes dejar sugerencias y preguntas en las incidencias y los debates de GitHub ({github}) o enviarlas por correo a {email}.',
  updated: 'Última actualización: {date}',
} satisfies SiteStrings
