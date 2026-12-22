<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Una suite ofimática en el navegador que prioriza el trabajo local, para documentos, hojas de cálculo, presentaciones, PDF, Markdown y HTML. La página de inicio abre directamente el entorno de trabajo. No se requiere cuenta, servidor de aplicaciones, publicidad ni herramientas de análisis. La AI es opcional y utiliza una clave que proporcionas directamente al proveedor que elijas.

Basada en GenOffice de Mainfunc, Inc., bajo Apache-2.0. El historial original se conserva mediante el remoto `upstream`; consulta UPSTREAM.md para conocer la versión de referencia exacta.

## Configurar el entorno de desarrollo

Para un clon rápido, `git clone --filter=blob:none https://github.com/gladoffice/gladoffice` descarga los archivos de los commits anteriores solo cuando un comando los necesita.

Después de clonar, y de nuevo tras cada pull, ejecuta los dos comandos desde la raíz del repositorio:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git no contiene las imágenes de las plantillas ni las fuentes alojadas (packs.json las fija a paquetes de las releases `assets-*` del repositorio [gladoffice/assets](https://github.com/gladoffice/assets)), así que `bun install` por sí solo las deja sin descargar y la compilación se detiene con un error. La primera descarga ocupa unos 8,5 GB; otros clones y worktrees en la misma máquina reutilizan los paquetes descargados. Después, `bun run dev` inicia el servidor de desarrollo.

## Compilar en Ubuntu

Usa Node 22.12+ (se recomienda 24), Bun 1.4+, Rust estable, el destino wasm32 y wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

El sitio estático se genera en `dist/`. Sírvelo mediante un servidor HTTP; abrir index.html como archivo no proporciona las API de módulos y service workers necesarias. La producción requiere HTTPS. Consulta apps/web/STATIC-HOSTING.md para configurar la caché, los tipos MIME y las cabeceras. No se ha desplegado ningún sitio web como parte de esta tarea del proyecto.

## Archivos y privacidad

Abre archivos locales o arrástralos a la suite. Se utiliza File System Access del navegador cuando es compatible; Firefox/Safari recurren a la selección de archivos y a la descarga explícita. Los documentos recientes, la configuración y las instantáneas de recuperación se guardan en IndexedDB, de forma local en el navegador. El almacenamiento del navegador puede borrarse o estar limitado por una cuota, así que conserva copias descargadas de los documentos importantes. El uso sin conexión requiere que los recursos se hayan cargado y almacenado en caché previamente; abrir un editor por primera vez requiere sus recursos.

Las claves de AI se guardan solo en memoria de forma predeterminada y pueden recordarse localmente por elección explícita. Nunca se envían a un servidor de GladOffice. El proveedor seleccionado recibe el contenido que envías y puede cobrar por el uso de su API. Las políticas CORS del navegador o del proveedor pueden impedir el uso de algunos endpoints personalizados. No expongas tu clave en un alojamiento que no sea de confianza.

## Verificación y limitaciones

Esta es una adaptación en curso, sin garantía de una equivalencia completa en el navegador. Lee docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md y el README web de cada editor para consultar las mediciones y las funciones nativas que no se admiten explícitamente. El informe final de entrega distingue las comprobaciones aprobadas, fallidas y no ejecutadas. El código fuente y las pruebas nativas existentes pueden conservarse para comparación fuera del grafo de compilación obligatorio del navegador; Electron, la CLI nativa, los servicios de actualización y el código empresarial no son dependencias web.

    bun run check:web
    bun run test:e2e:web

Los navegadores compatibles con Playwright y las dependencias del sistema Linux deben estar instalados en la máquina de pruebas. Ejecuta `bunx playwright install --with-deps chromium firefox webkit` antes de la suite para los tres navegadores. No consideres que una prueba ha pasado si falta un navegador.

## Licencias

El código de GladOffice, incluido el código derivado del proyecto original, está bajo la licencia Apache-2.0 (LICENSE), y los archivos originales modificados están identificados. Las plantillas (`packages/templates`) están bajo la licencia MIT; las imágenes y las partituras de la biblioteca musical están bajo CC0-1.0; los textos que solo aparecen en los sitios web están bajo CC BY-SA 4.0, y las instrucciones para IA que se ofrecen para copiar están bajo CC0-1.0. Las fuentes, bibliotecas y copias incorporadas de código de terceros conservan sus propios derechos de autor y licencias. NOTICE.md y los avisos de terceros generados acompañan a la distribución estática. Se ha eliminado el directorio empresarial `ee/`. Se conservan las atribuciones legales y la procedencia exacta del proyecto original, incluso cuando mencionan su nombre.
