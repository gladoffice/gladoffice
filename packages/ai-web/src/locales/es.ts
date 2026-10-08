// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Proveedor de IA y ajustes de clave local',
  byokTitle: 'Usa tu propia clave',
  byokNote:
    'GladOffice no tiene servidor de IA, cuenta ni créditos. Solo al hacer clic en Enviar se contacta con el proveedor elegido, lo que puede generar sus cargos de API.',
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
  askNote:
    'Las respuestas son sugerencias. Revísalas antes de usarlas. Este panel no edita documentos automáticamente.',
  conversation: 'Conversación con la IA',
  yourMessage: 'Tu mensaje',
  promptPlaceholder: 'Escribe una petición o pega el texto con el que quieres ayuda',
  includeContext: 'Incluir el texto del documento actual en esta petición',
  send: 'Enviar al proveedor',
  stop: 'Detener',
  storageUnavailable:
    'El almacenamiento del navegador no está disponible. Las claves aún pueden usarse en memoria cuando esté permitido.',
  savedRemembered: 'Guardado en este navegador. No se hizo ninguna solicitud de red.',
  savedSession: 'Listo para esta sesión. No se hizo ninguna solicitud de red.',
  sessionNotStored:
    'Listo para esta sesión. La nueva clave no se guardó, pero una clave guardada antes puede seguir en el almacenamiento del navegador y volver tras recargar. Borra los datos de este sitio en los ajustes del navegador para eliminarla.',
  saveFailed: 'No se pudieron guardar los ajustes.',
  forgotten: 'Se borraron la clave y esta conversación.',
  forgetPartial:
    'La clave está desactivada en esta página, pero una clave guardada antes puede seguir en el almacenamiento del navegador. Borra los datos de este sitio en los ajustes del navegador para eliminarla.',
  forgetFailed:
    'No se pudo borrar el almacenamiento del navegador. Borra los datos de este sitio en los ajustes del navegador.',
  chooseProviderFirst: 'Primero elige un proveedor y aplica arriba los ajustes de tu clave.',
  waitingFor: 'Esperando a {provider}…',
  you: 'Tú',
  ai: 'IA',
  noText: 'No se devolvió ningún texto.',
  maxTokens: 'El proveedor se detuvo en el límite de tokens de salida.',
  requestFailed: 'La solicitud a la IA falló.',
  help_anthropic:
    'Las solicitudes directas incluyen el encabezado direct-browser-access que exige Anthropic. Tu clave y el texto elegido solo se envían a api.anthropic.com.',
  help_openai:
    'Las solicitudes directas van a api.openai.com. OpenAI recomienda mantener las claves en el servidor; usar tu propia clave en un navegador la expone a scripts y extensiones. La compatibilidad con CORS puede variar según el endpoint o la cuenta.',
  help_gemini:
    'Las solicitudes directas van a generativelanguage.googleapis.com, con la clave en un encabezado, nunca en la URL. Google recomienda mantener las claves de producción en el servidor.',
  help_custom:
    'Usa un endpoint de confianza. Debe admitir POST /chat/completions y solicitudes previas OPTIONS que permitan tu origen, Content-Type y Authorization. GladOffice no puede eludir CORS. HTTP solo se permite para localhost o 127.0.0.1, sujeto a los permisos de red local del navegador.',
  error_provider: 'Elige un proveedor de IA compatible.',
  error_key: 'Introduce tu propia clave de API.',
  error_model: 'Introduce un ID de modelo de tu proveedor.',
  error_modelSpaces: 'Un ID de modelo no puede contener espacios.',
  error_baseUrl: 'Introduce la URL base completa de la API personalizada.',
  error_ipv6:
    'Para endpoints HTTP locales, usa http://localhost o http://127.0.0.1. La política de seguridad del navegador bloquea HTTP sobre IPv6.',
  error_https: 'Los endpoints personalizados deben usar HTTPS (o HTTP en localhost).',
  error_endpointParts:
    'El endpoint no puede contener credenciales, parámetros de consulta ni un fragmento.',
} satisfies AiPanelStrings
