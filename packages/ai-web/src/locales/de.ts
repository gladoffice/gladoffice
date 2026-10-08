// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'KI-Anbieter und lokale Schlüsseleinstellungen',
  byokTitle: 'Eigenen Schlüssel verwenden',
  byokNote:
    'GladOffice hat keinen KI-Server, kein Konto und kein Guthaben. Nur ein Klick auf Senden kontaktiert den gewählten Anbieter und kann dessen API-Kosten verursachen.',
  provider: 'Anbieter',
  customProvider: 'Benutzerdefiniert, OpenAI-kompatibel',
  customBaseUrl: 'Basis-URL der benutzerdefinierten API',
  modelId: 'Modell-ID',
  modelPlaceholder: 'Eine Modell-ID Ihres Anbieters verwenden',
  apiKey: 'API-Schlüssel',
  remember: 'Schlüssel in diesem Browser merken',
  rememberNote:
    'Nicht aktiviert: nur im Arbeitsspeicher, gelöscht beim Schließen oder Neuladen der Seite. Aktiviert: unverschlüsselt in diesem Browserprofil gespeichert, bis Sie ihn vergessen oder die Websitedaten löschen. Skripte dieser Herkunft und Browsererweiterungen können darauf zugreifen. Verwenden Sie niemals einen geteilten Schlüssel.',
  useSettings: 'Diese Einstellungen verwenden',
  forgetKey: 'Schlüssel vergessen',
  askTitle: 'KI fragen',
  askNote:
    'Antworten sind Vorschläge. Prüfen Sie sie vor der Verwendung. Dieses Fenster bearbeitet Dokumente nicht automatisch.',
  conversation: 'KI-Unterhaltung',
  yourMessage: 'Ihre Nachricht',
  promptPlaceholder:
    'Schreiben Sie eine Anfrage oder fügen Sie den Text ein, bei dem Sie Hilfe möchten',
  includeContext: 'Text des aktuellen Dokuments in diese Anfrage aufnehmen',
  send: 'An Anbieter senden',
  stop: 'Stopp',
  storageUnavailable:
    'Der Browserspeicher ist nicht verfügbar. Schlüssel können, sofern erlaubt, weiterhin im Arbeitsspeicher verwendet werden.',
  savedRemembered: 'In diesem Browser gespeichert. Es wurde keine Netzwerkanfrage gesendet.',
  savedSession: 'Für diese Sitzung bereit. Es wurde keine Netzwerkanfrage gesendet.',
  sessionNotStored:
    'Für diese Sitzung bereit. Der neue Schlüssel wurde nicht gespeichert, aber ein früher gespeicherter Schlüssel kann im Browserspeicher verbleiben und nach dem Neuladen zurückkehren. Löschen Sie die Daten dieser Website in den Browsereinstellungen, um ihn zu entfernen.',
  saveFailed: 'Einstellungen konnten nicht gespeichert werden.',
  forgotten: 'Schlüssel und diese Unterhaltung wurden gelöscht.',
  forgetPartial:
    'Der Schlüssel ist für diese Seite deaktiviert, aber ein früher gespeicherter Schlüssel kann im Browserspeicher verbleiben. Löschen Sie die Daten dieser Website in den Browsereinstellungen, um ihn zu entfernen.',
  forgetFailed:
    'Der Browserspeicher konnte nicht geleert werden. Löschen Sie die Daten dieser Website in den Browsereinstellungen.',
  chooseProviderFirst:
    'Wählen Sie zuerst einen Anbieter und übernehmen Sie oben Ihre Schlüsseleinstellungen.',
  waitingFor: 'Warten auf {provider}…',
  you: 'Sie',
  ai: 'KI',
  noText: 'Es wurde kein Text zurückgegeben.',
  maxTokens: 'Der Anbieter hat am Ausgabe-Token-Limit angehalten.',
  requestFailed: 'Die KI-Anfrage ist fehlgeschlagen.',
  help_anthropic:
    'Direkte Anfragen enthalten den von Anthropic verlangten Header direct-browser-access. Ihr Schlüssel und der gewählte Text gehen nur an api.anthropic.com.',
  help_openai:
    'Direkte Anfragen gehen an api.openai.com. OpenAI empfiehlt, Schlüssel serverseitig zu halten; ein eigener Schlüssel im Browser ist für Skripte und Erweiterungen sichtbar. Die CORS-Unterstützung kann je nach Endpunkt oder Konto variieren.',
  help_gemini:
    'Direkte Anfragen gehen an generativelanguage.googleapis.com, mit dem Schlüssel in einem Header, nie in der URL. Google empfiehlt, Produktionsschlüssel serverseitig zu halten.',
  help_custom:
    'Verwenden Sie einen vertrauenswürdigen Endpunkt. Er muss POST /chat/completions und OPTIONS-Preflight-Anfragen unterstützen, die Ihre Herkunft, Content-Type und Authorization erlauben. GladOffice kann CORS nicht umgehen. HTTP ist nur für localhost oder 127.0.0.1 erlaubt, abhängig von den Berechtigungen des Browsers für lokale Netzwerke.',
  error_provider: 'Wählen Sie einen unterstützten KI-Anbieter.',
  error_key: 'Geben Sie Ihren eigenen API-Schlüssel ein.',
  error_model: 'Geben Sie eine Modell-ID Ihres Anbieters ein.',
  error_modelSpaces: 'Eine Modell-ID darf keine Leerzeichen enthalten.',
  error_baseUrl: 'Geben Sie die vollständige Basis-URL der benutzerdefinierten API ein.',
  error_ipv6:
    'Verwenden Sie für lokale HTTP-Endpunkte http://localhost oder http://127.0.0.1. HTTP über IPv6 wird durch die Sicherheitsrichtlinie des Browsers blockiert.',
  error_https: 'Benutzerdefinierte Endpunkte müssen HTTPS verwenden (oder HTTP auf localhost).',
  error_endpointParts:
    'Der Endpunkt darf keine Anmeldedaten, Abfrageparameter oder Fragmente enthalten.',
} satisfies AiPanelStrings
