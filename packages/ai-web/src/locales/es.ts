// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Ajustes del proveedor de IA y de la clave local',
  byokTitle: 'Usa tu propia clave',
  byokNote:
    'GladOffice no tiene servidor de IA, cuenta ni créditos. Solo al hacer clic en Enviar se contacta con el proveedor elegido, que puede cobrar por el uso de su API.',
  provider: 'Proveedor',
  customProvider: 'Personalizado compatible con OpenAI',
  customBaseUrl: 'URL base de la API personalizada',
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
  savedRemembered: 'Guardado en este navegador. No se hizo ninguna solicitud de red.',
  savedSession: 'Listo para esta sesión. No se hizo ninguna solicitud de red.',
  sessionNotStored:
    'Listo para esta sesión. La nueva clave no se guardó, pero una clave guardada antes puede seguir en el almacenamiento del navegador y volver tras recargar. Borra los datos de este sitio en los ajustes del navegador para eliminarla.',
  saveFailed: 'No se pudieron guardar los ajustes.',
  forgotten: 'Se borró la clave.',
  forgetPartial:
    'La clave está desactivada en esta página, pero una clave guardada antes puede seguir en el almacenamiento del navegador. Borra los datos de este sitio en los ajustes del navegador para eliminarla.',
  forgetFailed:
    'No se pudo borrar el almacenamiento del navegador. Borra los datos de este sitio en los ajustes del navegador.',
  help_anthropic:
    'Las solicitudes directas incluyen el encabezado direct-browser-access que exige Anthropic. Tu clave y el texto elegido solo se envían a api.anthropic.com.',
  help_openai:
    'Las solicitudes directas van a api.openai.com. OpenAI recomienda mantener las claves en el servidor; usar tu propia clave en un navegador la expone a scripts y extensiones. La compatibilidad con CORS puede variar según el punto de conexión o la cuenta.',
  help_gemini:
    'Las solicitudes directas van a generativelanguage.googleapis.com, con la clave en un encabezado, nunca en la URL. Google recomienda mantener las claves de producción en el servidor.',
  help_custom:
    'Usa un punto de conexión de confianza. Debe admitir POST /chat/completions y solicitudes previas OPTIONS que permitan tu origen, Content-Type y Authorization. GladOffice no puede eludir CORS. HTTP solo se permite para localhost o 127.0.0.1, sujeto a los permisos de red local del navegador.',
  error_provider: 'Elige un proveedor de IA compatible.',
  error_key: 'Introduce tu propia clave de API.',
  error_model: 'Introduce un ID de modelo de tu proveedor.',
  error_modelSpaces: 'Un ID de modelo no puede contener espacios.',
  error_baseUrl: 'Introduce la URL base completa de la API personalizada.',
  error_ipv6:
    'Para puntos de conexión HTTP locales, usa http://localhost o http://127.0.0.1. La política de seguridad del navegador bloquea HTTP sobre IPv6.',
  error_https: 'Los puntos de conexión personalizados deben usar HTTPS (o HTTP en localhost).',
  error_endpointParts:
    'El punto de conexión no puede contener credenciales, parámetros de consulta ni un fragmento.',
  decisionsTitle: 'Decisiones',
  decisionsNote:
    'Algunos pasos consisten en elegir en vez de escribir, por ejemplo, qué diseño encaja mejor. Tu modelo de chat se encarga de ellos, salvo que elijas Jev, un modelo de decisiones, a través de OpenRouter.',
  decisionsChatModel: 'Usar el modelo de chat',
  decisionsJev: 'Jev a través de OpenRouter',
  openRouterKey: 'Clave de API de OpenRouter',
  help_jev:
    'Las solicitudes de decisión se envían entonces a openrouter.ai con esta clave, solo cuando un paso necesita una decisión. La opción de recordar la clave indicada arriba también se aplica a esta clave.',
  error_decisionsKey: 'Introduce tu clave de API de OpenRouter para Jev.',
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
  error_decisionsKeyRejected:
    'OpenRouter rechazó la clave para las decisiones de Jev. Revisa la clave en los ajustes de IA.',
  rememberDesktop: 'Recordar mis claves en el llavero del sistema',
  rememberNoteDesktop:
    'Sin marcar: solo en memoria; se borra al cerrar GladOffice o recargar esta ventana. Marcada: se guarda en el llavero del sistema (Keychain en macOS, Administrador de credenciales en Windows, Secret Service en Linux) hasta que la olvides. Nunca uses una clave compartida.',
  storageUnavailableDesktop:
    'El llavero del sistema no está disponible. Las claves aún pueden usarse en memoria.',
  savedRememberedDesktop:
    'Guardado en el llavero del sistema. No se hizo ninguna solicitud de red.',
  sessionNotStoredDesktop:
    'Listo para esta sesión. La nueva clave no se guardó, pero una clave guardada antes puede seguir en el llavero del sistema y volver tras reiniciar. Elimina la entrada de GladOffice en la app de llaveros para borrarla.',
  forgetPartialDesktop:
    'La clave está desactivada en esta ventana, pero una clave guardada antes puede seguir en el llavero del sistema. Elimina la entrada de GladOffice en la app de llaveros para borrarla.',
  forgetFailedDesktop:
    'No se pudo borrar el llavero del sistema. Elimina la entrada de GladOffice en la app de llaveros.',
  help_customDesktop:
    'Usa un punto de conexión de confianza. Debe admitir POST /chat/completions. La app de escritorio envía las solicitudes por sí misma, así que CORS no se aplica. HTTP solo se permite para localhost o 127.0.0.1.',
  decisionsNoteDesktop:
    'Algunos pasos consisten en elegir en vez de escribir, por ejemplo, qué diseño encaja mejor. Tu modelo de chat se encarga de ellos, salvo que elijas Jev, un modelo de decisiones, a través de OpenRouter o TypeSafe.',
  decisionsJevTypeSafe: 'Jev a través de TypeSafe',
  typeSafeKey: 'Clave de API de TypeSafe',
  help_jevTypeSafe:
    'Las solicitudes de decisión se envían entonces a api.typesafe.ai con esta clave, solo cuando un paso necesita una decisión. La opción de recordar la clave indicada arriba también se aplica a esta clave.',
  error_decisionsKeyTypeSafe: 'Introduce tu clave de API de TypeSafe para Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe rechazó la clave para las decisiones de Jev. Revisa la clave en los ajustes de IA.',
  instructionsNoteApp:
    'Instrucciones permanentes que la IA sigue en un editor, como formatos de número o reglas de marca. Se guardan en GladOffice en este dispositivo y se envían con cada solicitud de ese editor.',
  instructionsSavedApp: 'Guardado en este dispositivo.',
  rememberMobile: 'Recordar mis claves en este dispositivo',
  rememberNoteMobile:
    'Sin marcar: solo en memoria; se borra al cerrar GladOffice. Marcada: se guarda en el almacenamiento seguro de este dispositivo (Android Keystore o iOS Keychain) hasta que la olvides. Nunca uses una clave compartida.',
  storageUnavailableMobile:
    'El almacenamiento seguro de este dispositivo no está disponible. Las claves aún pueden usarse en memoria.',
  savedRememberedMobile:
    'Guardado en el almacenamiento seguro de este dispositivo. No se hizo ninguna solicitud de red.',
  sessionNotStoredMobile:
    'Listo para esta sesión. La nueva clave no se guardó, pero una clave guardada antes puede seguir en este dispositivo y volver tras reiniciar. Borra el almacenamiento de GladOffice en los ajustes del dispositivo para eliminarla.',
  forgetPartialMobile:
    'La clave está desactivada por ahora, pero una clave guardada antes puede seguir en este dispositivo. Borra el almacenamiento de GladOffice en los ajustes del dispositivo para eliminarla.',
  forgetFailedMobile:
    'No se pudo borrar el almacenamiento seguro de este dispositivo. Borra el almacenamiento de GladOffice en los ajustes del dispositivo.',
  help_customMobile:
    'Usa un punto de conexión de confianza. Debe admitir POST /chat/completions. La app envía las solicitudes por sí misma, así que CORS no se aplica. HTTP solo se permite para localhost o 127.0.0.1.',
} satisfies AiPanelStrings
