// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Acerca de: {topic}',
  notReady:
    'Se han guardado los ajustes, pero el asistente de IA seguirá desactivado hasta que se supere la prueba de conexión.',
  byokNote:
    'GladOffice no ofrece servidor de IA, cuenta ni créditos. Solo «Usar estos ajustes», «Probar conexión», «Enviar» y los comandos de IA que inicies contactan con el proveedor que elijas, que puede cobrar por su uso.',
  provider: 'Proveedor',
  customProvider: 'Personalizado compatible con OpenAI',
  customBaseUrl: 'URL base de la API personalizada',
  hostsLabel: 'Otros hosts a los que la aplicación puede conectarse (uno por línea)',
  hostsNote: 'Los hosts añadidos se aplican después de recargar la página.',
  hostNotAllowed:
    'Esta página no puede conectarse a {host}. Añádelo en “Otros hosts a los que la aplicación puede conectarse” y vuelve a cargar la página.',
  modelId: 'ID del modelo',
  modelPlaceholder: 'Usa un ID de modelo de tu proveedor',
  apiKey: 'Clave de API',
  remember: 'Recordar mi clave en este navegador',
  rememberNote:
    'Sin marcar: solo en memoria; se borra al cerrar o recargar la página. Marcada: se guarda sin cifrar en este perfil del navegador hasta que la olvides o borres los datos del sitio. Los scripts de este origen y las extensiones del navegador pueden acceder a ella. Nunca uses una clave compartida.',
  useSettings: 'Usar estos ajustes',
  forgetKey: 'Olvidar clave',
  askTitle: 'Preguntar a la IA',
  storageUnavailable:
    'El almacenamiento del navegador no está disponible. Las claves aún pueden usarse en memoria cuando esté permitido.',
  savedRemembered:
    'Guardado en este navegador. No se envía nada hasta que pulses Enviar o Probar conexión, o inicies un comando de IA.',
  savedSession:
    'Listo. La clave se conserva hasta que esta página se cierre o se recargue. No se envía nada hasta que pulses Enviar o Probar conexión, o inicies un comando de IA.',
  sessionNotStored:
    'Listo para esta sesión. La nueva clave no se guardó, pero una clave guardada antes puede seguir en el almacenamiento del navegador y volver tras recargar. Borra los datos de este sitio en los ajustes del navegador para eliminarla.',
  saveFailed: 'No se pudieron guardar los ajustes.',
  forgotten: 'Se borró la clave.',
  forgetPartial:
    'La clave está desactivada en esta página, pero una clave guardada antes puede seguir en el almacenamiento del navegador. Borra los datos de este sitio en los ajustes del navegador para eliminarla.',
  forgetFailed:
    'No se pudo borrar el almacenamiento del navegador. Borra los datos de este sitio en los ajustes del navegador.',
  help_anthropic:
    'Las solicitudes van directamente a api.anthropic.com. Tu clave y el texto que envías van solo allí.',
  help_openai:
    'Las solicitudes van directamente a api.openai.com. La clave se queda en este navegador, donde otros scripts y extensiones de este sitio podrían leerla, así que usa una clave que puedas revocar.',
  help_gemini:
    'Las solicitudes van directamente a generativelanguage.googleapis.com. La clave viaja en un encabezado, nunca en la dirección.',
  help_custom:
    'Para cualquier servicio que funcione como la API de chat de OpenAI. Introduce su URL base, que suele terminar en /v1. El servicio debe aceptar solicitudes de páginas web; Probar conexión te avisa si no lo hace. El http:// sin cifrar solo funciona con localhost.',
  error_provider: 'Elige un proveedor de IA compatible.',
  error_key: 'Introduce tu propia clave de API.',
  error_model: 'Introduce un ID de modelo de tu proveedor.',
  error_modelSpaces: 'Un ID de modelo no puede contener espacios.',
  error_baseUrl:
    'Introduce la URL base completa del servicio, por ejemplo https://api.example.com/v1.',
  error_ipv6:
    'Para puntos de conexión HTTP locales, usa http://localhost o http://127.0.0.1. La política de seguridad del navegador bloquea HTTP sobre IPv6.',
  error_https: 'Los puntos de conexión personalizados deben usar HTTPS (o HTTP en localhost).',
  error_endpointParts:
    'El punto de conexión no puede contener credenciales, parámetros de consulta ni un fragmento.',
  instructionsTitle: 'Instrucciones',
  instructionsNote:
    'Instrucciones permanentes que la IA sigue en un editor, como formatos de número o reglas de marca. Se guardan en este navegador y se envían con cada solicitud de ese editor.',
  instructionsEditor: 'Editor',
  instructionsText: 'Instrucciones para este editor',
  instructionsPlaceholder: 'Por ejemplo: usa fechas ISO y dos decimales.',
  saveInstructions: 'Guardar instrucciones',
  instructionsSaved: 'Guardado en este navegador.',
  instructionsFailed: 'No se pudieron guardar las instrucciones.',
  editor_docs: 'Documentos',
  editor_sheets: 'Hojas de cálculo',
  editor_slides: 'Presentaciones',
  editor_pdf: 'PDF',
  editor_design: 'Diseños, sitios web y apps',
  editor_code: 'Código y texto',
  editor_music: 'Música',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Recordar mis claves en el llavero del sistema',
  rememberNoteDesktop:
    'Sin marcar: solo en memoria; se borra al cerrar GladOffice o recargar esta ventana. Marcada: se guarda en el llavero del sistema (Keychain en macOS, Administrador de credenciales en Windows, Secret Service en Linux) hasta que la olvides. Nunca uses una clave compartida.',
  storageUnavailableDesktop:
    'El llavero del sistema no está disponible. Las claves aún pueden usarse en memoria.',
  savedRememberedDesktop:
    'Guardado en el llavero del sistema. No se envía nada hasta que pulses Enviar o Probar conexión, o inicies un comando de IA.',
  sessionNotStoredDesktop:
    'Listo para esta sesión. La nueva clave no se guardó, pero una clave guardada antes puede seguir en el llavero del sistema y volver tras reiniciar. Elimina la entrada de GladOffice en la app de llaveros para borrarla.',
  forgetPartialDesktop:
    'La clave está desactivada en esta ventana, pero una clave guardada antes puede seguir en el llavero del sistema. Elimina la entrada de GladOffice en la app de llaveros para borrarla.',
  forgetFailedDesktop:
    'No se pudo borrar el llavero del sistema. Elimina la entrada de GladOffice en la app de llaveros.',
  help_customDesktop:
    'Para cualquier servicio que funcione como la API de chat de OpenAI. Introduce su URL base, que suele terminar en /v1. El http:// sin cifrar solo funciona con localhost.',
  instructionsNoteApp:
    'Instrucciones permanentes que la IA sigue en un editor, como formatos de número o reglas de marca. Se guardan en GladOffice en este dispositivo y se envían con cada solicitud de ese editor.',
  instructionsSavedApp: 'Guardado en este dispositivo.',
  rememberMobile: 'Recordar mis claves en este dispositivo',
  rememberNoteMobile:
    'Sin marcar: solo en memoria; se borra al cerrar GladOffice. Marcada: se guarda en el almacenamiento seguro de este dispositivo (Android Keystore o iOS Keychain) hasta que la olvides. Nunca uses una clave compartida.',
  storageUnavailableMobile:
    'El almacenamiento seguro de este dispositivo no está disponible. Las claves aún pueden usarse en memoria.',
  savedRememberedMobile:
    'Guardado en el almacenamiento seguro de este dispositivo. No se envía nada hasta que pulses Enviar o Probar conexión, o inicies un comando de IA.',
  sessionNotStoredMobile:
    'Listo para esta sesión. La nueva clave no se guardó, pero una clave guardada antes puede seguir en este dispositivo y volver tras reiniciar. Borra el almacenamiento de GladOffice en los ajustes del dispositivo para eliminarla.',
  forgetPartialMobile:
    'La clave está desactivada por ahora, pero una clave guardada antes puede seguir en este dispositivo. Borra el almacenamiento de GladOffice en los ajustes del dispositivo para eliminarla.',
  forgetFailedMobile:
    'No se pudo borrar el almacenamiento seguro de este dispositivo. Borra el almacenamiento de GladOffice en los ajustes del dispositivo.',
  help_customMobile:
    'Para cualquier servicio que funcione como la API de chat de OpenAI. Introduce su URL base, que suele terminar en /v1. El http:// sin cifrar solo funciona con localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Las solicitudes van directamente a api.deepseek.com. Crea una clave en platform.deepseek.com. deepseek-flash puede leer imágenes, así que puede mirar las páginas renderizadas; deepseek-v4-pro solo lee texto.',
  help_openrouter:
    'Las solicitudes van directamente a openrouter.ai, que las pasa al modelo que elijas. Crea una clave en openrouter.ai; Probar conexión muestra sus ID de modelo.',
  thinkingMode: 'Pensamiento',
  thinkingAuto: 'Automático (según el editor)',
  thinkingOn: 'Siempre activado',
  thinkingOff: 'Siempre desactivado',
  thinkingModeNote:
    'Pensar es más lento, pero comete menos errores. En automático, el modelo piensa en documentos, hojas de cálculo, PDF y código, donde importa la precisión, y responde más rápido en diseños, sitios web, apps, presentaciones y música.',
  pictures: 'Este modelo puede leer imágenes',
  picturesNote:
    'Márcala si el modelo admite imágenes (páginas renderizadas, imágenes adjuntas, anotaciones). Probar conexión la marca cuando el proveedor lo indica.',
  modelReadsPictures: 'lee imágenes',
  modelTextOnly: 'solo texto',
  testConnection: 'Probar conexión',
  testing: 'Probando la conexión…',
  testOk: 'Conectado. La clave funciona y el modelo “{model}” está disponible.',
  testPictures: 'Puede leer imágenes, así que puede mirar las páginas renderizadas.',
  testNoPictures: 'No puede leer imágenes, así que no puede mirar las páginas renderizadas.',
  testModelMissing:
    'Conectado y la clave funciona, pero este proveedor no incluye el modelo “{model}”. Elige uno de sus ID de modelo.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'El proveedor rechazó la clave de API. Comprueba que copiaste la clave completa y que sigue activa.',
  problem_rateLimit:
    'Se alcanzó el límite de solicitudes o la cuota del proveedor. Espera un momento o revisa tu plan y tu saldo con el proveedor.',
  problem_notFound:
    'No se encontró nada en esta dirección. Comprueba la URL base: suele terminar en /v1, sin /chat/completions.',
  problem_model:
    'El proveedor no reconoce este ID de modelo. Comprueba el ID del modelo en los ajustes de IA.',
  problem_tooLarge:
    'La solicitud era demasiado grande para el modelo. Empieza una conversación nueva o adjunta menos archivos o más pequeños.',
  problem_badRequest:
    'El proveedor rechazó la solicitud. Comprueba el ID del modelo en los ajustes de IA; algunos modelos no admiten imágenes ni herramientas.',
  problem_server: 'El proveedor tuvo un problema por su parte. Inténtalo de nuevo en un momento.',
  problem_unreachable:
    'No se pudo contactar con el proveedor. Comprueba tu conexión y la dirección. Algunos servicios no aceptan solicitudes de páginas web.',
  problem_unreachableDesktop:
    'No se pudo contactar con el proveedor. Comprueba tu conexión y la dirección en los ajustes de IA.',
  problem_connectionLost:
    'Se perdió la conexión con el proveedor antes de que terminara la respuesta. Inténtalo de nuevo.',
  problem_invalidResponse:
    'El proveedor envió una respuesta que GladOffice no pudo leer. Inténtalo de nuevo; si sigue ocurriendo, prueba con otro modelo.',
  localAgent: 'Agente local (ACP)',
  help_acp:
    'GladOffice usa un agente de programación que has instalado en este equipo y en el que has iniciado sesión. Tu suscripción al agente cubre el uso. GladOffice solo lo inicia cuando pulsas Enviar.',
  acpAgent: 'Agente',
  acpCustomAgent: 'Agente personalizado',
  acpCommand: 'Comando',
  acpTermsNote: 'Aquí se aplican las condiciones de uso del proveedor del agente.',
  acpChecking: 'Buscando el agente…',
  acpFound: 'Agente encontrado: {path}',
  acpNotFound: 'No se encontró el agente en este equipo. Instálalo:',
  acpLogin: 'Después, inicia sesión:',
  acpNeedsExtension: 'Necesitas la extensión para el navegador y el conector de GladOffice.',
  acpConnectorLink: 'Obtener la extensión y el conector',
  acpSetup: 'Después, configura el conector:',
  acpNeedsConnector: 'Necesitas el conector de GladOffice. Configúralo:',
  copyCommand: 'Copiar',
  commandCopied: 'Copiado',
  error_agent: 'Elige un agente local.',
  acpProblem_noHost:
    'Los agentes locales requieren la extensión para el navegador y el conector de GladOffice, o la aplicación de escritorio. Consulta los ajustes de IA.',
  acpProblem_notFound:
    'No se encontró el comando del agente en este equipo. Consulta los ajustes de IA.',
  acpProblem_noConnector:
    'El agente no puede conectarse a GladOffice. El conector no está configurado. Consulta los ajustes de IA.',
  acpProblem_start: 'El agente no se inició o no respondió.',
  acpProblem_login: 'Para usar el agente, inicia sesión en un terminal y vuelve a intentarlo:',
  acpProblem_exited: 'El agente se detuvo de forma inesperada. Inténtalo de nuevo.',
  acpProblem_refused: 'El agente rechazó la solicitud.',
  acpProblem_protocol: 'El agente envió una respuesta que GladOffice no pudo leer.',
  acpProblem_off:
    'Los agentes locales están desactivados o la casilla de este agente no está marcada. Activa la función y marca el agente en los ajustes de la extensión de GladOffice.',
  acpProblem_offDesktop:
    'Los agentes locales están desactivados o la casilla de este agente no está marcada. Activa la función y marca el agente en la sección «Agentes locales en este equipo» de los ajustes de IA.',
  acpOff: 'Activa los agentes locales en los ajustes de la extensión de GladOffice.',
  acpOffDesktop:
    'Activa los agentes locales más abajo, en la sección «Agentes locales en este equipo».',
  acpNoneTicked: 'Marca un agente en los ajustes de la extensión de GladOffice.',
  acpNoneTickedDesktop: 'Marca un agente más abajo.',
  acpOpenSettings: 'Abrir los ajustes de la extensión',
  acpLocalTitle: 'Agentes locales en este equipo',
  acpSwitch: 'Permitir que GladOffice use agentes de IA locales',
  acpNoticeLead:
    'Al activar esta opción, las páginas de GladOffice pueden iniciar en este equipo los agentes de IA que marques abajo. Los agentes usan tu cuenta y tu suscripción para editar tus documentos.',
  acpNoticeTrust:
    'Debes confiar en gladoffice.com. El código que se ejecuta en ese sitio puede iniciar los agentes que marques y responder en tu nombre a sus solicitudes de permiso.',
  acpNoticeTerms:
    'Antes de usar un agente, comprueba que las condiciones de su proveedor permiten usar tu suscripción en una aplicación de terceros. Algunos proveedores lo prohíben. Por ejemplo, las suscripciones a Claude de Anthropic no se pueden usar aquí.',
  acpNoticeResponsible:
    'Eres responsable de las consecuencias de incumplir las condiciones de un proveedor (por ejemplo, si se limita o se cierra tu cuenta).',
  acpNoticeTurnOff: 'Desactiva esta opción cuando no la necesites.',
  acpUnderstand: 'Entendido',
  acpAllowed: 'Agentes que GladOffice puede iniciar',
  acpSaveFailed: 'No se pudo guardar el ajuste.',
  acpSaved: 'Guardado.',
  acpSaveCancelled: 'Se canceló el guardado. No se hicieron cambios.',
  copyPromptProvider: 'Copiar el prompt en mi herramienta de IA (mediante MCP)',
  help_prompt:
    'Desde aquí no se envía nada. Cada acción de IA copia una instrucción. Pégala en tu propia herramienta de IA conectada al servidor MCP de GladOffice. La herramienta editará el documento abierto. Configura la conexión con el comando «npx gladoffice setup».',
  problem_offline:
    'La opción «Trabajar totalmente sin conexión» está activada en Configuración, así que no se ha enviado nada. Desactívala para usar este proveedor.',
  acpProblem_offline:
    'La opción «Trabajar totalmente sin conexión» está activada en Configuración, así que los agentes locales no se inician. Desactívala para usar uno.',
  encryptKey: 'Cifrar la clave de API con una frase de contraseña',
  encryptKeyNote:
    'La clave se guarda cifrada y la aplicación pide la frase de contraseña una vez por página, antes de la primera solicitud. Si olvidas la frase, no podrás recuperarla: selecciona «Olvidar clave» e introduce la clave de nuevo.',
  passphrase: 'Frase de contraseña',
  passphraseConfirm: 'Confirmar frase de contraseña',
  passphraseKeep: 'Deja el campo vacío para conservar la frase de contraseña actual',
  error_passphrase: 'Introduce la misma frase de contraseña en ambos campos.',
  error_locked:
    'La clave sigue bloqueada. Introduce su frase de contraseña para cambiar estos ajustes.',
  unlockTitle: 'Desbloquear la clave de API',
  unlockText:
    'Introduce la frase de contraseña con la que se cifró tu clave de API en este navegador.',
  unlockWrong: 'La frase de contraseña es incorrecta.',
  unlockButton: 'Desbloquear',
  unlockCancel: 'Cancelar',
  problem_quota:
    'A la cuenta de este proveedor no le queda saldo ni cuota. Revisa tu plan y tu saldo con el proveedor.',
} satisfies AiPanelStrings
