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
    'Nicht aktiviert: nur im Arbeitsspeicher, gelöscht beim Schließen oder Neuladen der Seite. Aktiviert: unverschlüsselt in diesem Browserprofil gespeichert, bis Sie den Schlüssel oder die Websitedaten löschen. Skripte dieser Website und Browsererweiterungen können darauf zugreifen. Verwenden Sie niemals einen gemeinsam genutzten Schlüssel.',
  useSettings: 'Diese Einstellungen verwenden',
  forgetKey: 'Schlüssel löschen',
  askTitle: 'KI fragen',
  storageUnavailable:
    'Der Browserspeicher ist nicht verfügbar. Schlüssel können, sofern erlaubt, weiterhin im Arbeitsspeicher verwendet werden.',
  savedRemembered: 'In diesem Browser gespeichert. Es wurde keine Netzwerkanfrage gesendet.',
  savedSession: 'Für diese Sitzung bereit. Es wurde keine Netzwerkanfrage gesendet.',
  sessionNotStored:
    'Für diese Sitzung bereit. Der neue Schlüssel wurde nicht gespeichert, aber ein früher gespeicherter Schlüssel kann im Browserspeicher verbleiben und nach dem Neuladen zurückkehren. Löschen Sie die Daten dieser Website in den Browsereinstellungen, um ihn zu entfernen.',
  saveFailed: 'Einstellungen konnten nicht gespeichert werden.',
  forgotten: 'Der Schlüssel wurde gelöscht.',
  forgetPartial:
    'Der Schlüssel ist für diese Seite deaktiviert, aber ein früher gespeicherter Schlüssel kann im Browserspeicher verbleiben. Löschen Sie die Daten dieser Website in den Browsereinstellungen, um ihn zu entfernen.',
  forgetFailed:
    'Der Browserspeicher konnte nicht geleert werden. Löschen Sie die Daten dieser Website in den Browsereinstellungen.',
  help_anthropic:
    'Direkte Anfragen enthalten den von Anthropic verlangten Header direct-browser-access. Ihr Schlüssel und der gewählte Text gehen nur an api.anthropic.com.',
  help_openai:
    'Direkte Anfragen gehen an api.openai.com. OpenAI empfiehlt, Schlüssel serverseitig zu halten; ein eigener Schlüssel im Browser ist für Skripte und Erweiterungen sichtbar. Die CORS-Unterstützung kann je nach Endpunkt oder Konto variieren.',
  help_gemini:
    'Direkte Anfragen gehen an generativelanguage.googleapis.com, mit dem Schlüssel in einem Header, nie in der URL. Google empfiehlt, Produktionsschlüssel serverseitig zu halten.',
  help_custom:
    'Verwenden Sie einen vertrauenswürdigen Endpunkt. Er muss POST /chat/completions und OPTIONS-Preflight-Anfragen unterstützen und dabei die Herkunft dieser App sowie Content-Type und Authorization erlauben. GladOffice kann CORS nicht umgehen. HTTP ist nur für localhost oder 127.0.0.1 erlaubt, abhängig von den Berechtigungen des Browsers für lokale Netzwerke.',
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
  decisionsTitle: 'Entscheidungen',
  decisionsNote:
    'Manche Schritte wählen etwas aus, statt Text zu schreiben, etwa ein passendes Layout. Ihr Chatmodell übernimmt diese Aufgaben, sofern Sie nicht Jev, ein Entscheidungsmodell, über OpenRouter wählen.',
  decisionsChatModel: 'Chatmodell verwenden',
  decisionsJev: 'Jev über OpenRouter',
  openRouterKey: 'OpenRouter-API-Schlüssel',
  help_jev:
    'Entscheidungsanfragen gehen dann mit diesem Schlüssel an openrouter.ai, nur wenn ein Schritt eine Entscheidung benötigt. Die Option zum Merken des Schlüssels oben gilt auch für diesen Schlüssel.',
  error_decisionsKey: 'Geben Sie Ihren OpenRouter-API-Schlüssel für Jev ein.',
  instructionsTitle: 'Anweisungen',
  instructionsNote:
    'Dauerhafte Anweisungen, denen die KI in einem Editor folgt, etwa Zahlenformate oder Markenregeln. Sie werden in diesem Browser gespeichert und mit jeder Anfrage aus diesem Editor gesendet.',
  instructionsEditor: 'Editor',
  instructionsText: 'Anweisungen für diesen Editor',
  instructionsPlaceholder: 'Zum Beispiel: ISO-Datumsangaben und zwei Dezimalstellen verwenden.',
  saveInstructions: 'Anweisungen speichern',
  instructionsSaved: 'In diesem Browser gespeichert.',
  instructionsFailed: 'Die Anweisungen konnten nicht gespeichert werden.',
  editor_docs: 'Dokumente',
  editor_sheets: 'Tabellen',
  editor_slides: 'Präsentationen',
  editor_pdf: 'PDF',
  editor_design: 'Designs, Websites und Apps',
  editor_code: 'Code und Text',
  editor_music: 'Musik',
  error_decisionsKeyRejected:
    'OpenRouter hat den Schlüssel für Jev-Entscheidungen abgelehnt. Prüfen Sie den Schlüssel in den KI-Einstellungen.',
  rememberDesktop: 'Schlüssel im System-Schlüsselbund merken',
  rememberNoteDesktop:
    'Nicht aktiviert: nur im Arbeitsspeicher, gelöscht beim Schließen von GladOffice oder Neuladen dieses Fensters. Aktiviert: im System-Schlüsselbund gespeichert (Keychain unter macOS, Anmeldeinformationsverwaltung unter Windows, Secret Service unter Linux), bis Sie den Schlüssel löschen. Verwenden Sie niemals einen gemeinsam genutzten Schlüssel.',
  storageUnavailableDesktop:
    'Der System-Schlüsselbund ist nicht verfügbar. Schlüssel können weiterhin im Arbeitsspeicher verwendet werden.',
  savedRememberedDesktop:
    'Im System-Schlüsselbund gespeichert. Es wurde keine Netzwerkanfrage gesendet.',
  sessionNotStoredDesktop:
    'Für diese Sitzung bereit. Der neue Schlüssel wurde nicht gespeichert, aber ein früher gespeicherter Schlüssel kann im System-Schlüsselbund verbleiben und nach einem Neustart zurückkehren. Löschen Sie den GladOffice-Eintrag in Ihrer Schlüsselbund-App, um ihn zu entfernen.',
  forgetPartialDesktop:
    'Der Schlüssel ist in diesem Fenster deaktiviert, aber ein früher gespeicherter Schlüssel kann im System-Schlüsselbund verbleiben. Löschen Sie den GladOffice-Eintrag in Ihrer Schlüsselbund-App, um ihn zu entfernen.',
  forgetFailedDesktop:
    'Der System-Schlüsselbund konnte nicht geleert werden. Löschen Sie den GladOffice-Eintrag in Ihrer Schlüsselbund-App.',
  help_customDesktop:
    'Verwenden Sie einen vertrauenswürdigen Endpunkt. Er muss POST /chat/completions unterstützen. Die Desktop-App sendet Anfragen selbst, daher gilt CORS nicht. HTTP ist nur für localhost oder 127.0.0.1 erlaubt.',
  decisionsNoteDesktop:
    'Manche Schritte wählen etwas aus, statt Text zu schreiben, etwa ein passendes Layout. Ihr Chatmodell übernimmt diese Aufgaben, sofern Sie nicht Jev, ein Entscheidungsmodell, über OpenRouter oder TypeSafe wählen.',
  decisionsJevTypeSafe: 'Jev über TypeSafe',
  typeSafeKey: 'TypeSafe-API-Schlüssel',
  help_jevTypeSafe:
    'Entscheidungsanfragen gehen dann mit diesem Schlüssel an api.typesafe.ai, nur wenn ein Schritt eine Entscheidung benötigt. Die Option zum Merken des Schlüssels oben gilt auch für diesen Schlüssel.',
  error_decisionsKeyTypeSafe: 'Geben Sie Ihren TypeSafe-API-Schlüssel für Jev ein.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe hat den Schlüssel für Jev-Entscheidungen abgelehnt. Prüfen Sie den Schlüssel in den KI-Einstellungen.',
  instructionsNoteApp:
    'Dauerhafte Anweisungen, denen die KI in einem Editor folgt, etwa Zahlenformate oder Markenregeln. Sie werden in GladOffice auf diesem Gerät gespeichert und mit jeder Anfrage aus diesem Editor gesendet.',
  instructionsSavedApp: 'Auf diesem Gerät gespeichert.',
  rememberMobile: 'Schlüssel auf diesem Gerät merken',
  rememberNoteMobile:
    'Nicht aktiviert: nur im Arbeitsspeicher, gelöscht beim Schließen von GladOffice. Aktiviert: im sicheren Speicher dieses Geräts gespeichert (Android Keystore oder iOS Keychain), bis Sie den Schlüssel löschen. Verwenden Sie niemals einen gemeinsam genutzten Schlüssel.',
  storageUnavailableMobile:
    'Der sichere Speicher dieses Geräts ist nicht verfügbar. Schlüssel können weiterhin im Arbeitsspeicher verwendet werden.',
  savedRememberedMobile:
    'Im sicheren Speicher dieses Geräts gespeichert. Es wurde keine Netzwerkanfrage gesendet.',
  sessionNotStoredMobile:
    'Für diese Sitzung bereit. Der neue Schlüssel wurde nicht gespeichert, aber ein früher gespeicherter Schlüssel kann auf diesem Gerät verbleiben und nach einem Neustart zurückkehren. Löschen Sie den Speicher von GladOffice in den Geräteeinstellungen, um ihn zu entfernen.',
  forgetPartialMobile:
    'Der Schlüssel ist vorerst deaktiviert, aber ein früher gespeicherter Schlüssel kann auf diesem Gerät verbleiben. Löschen Sie den Speicher von GladOffice in den Geräteeinstellungen, um ihn zu entfernen.',
  forgetFailedMobile:
    'Der sichere Speicher dieses Geräts konnte nicht geleert werden. Löschen Sie den Speicher von GladOffice in den Geräteeinstellungen.',
  help_customMobile:
    'Verwenden Sie einen vertrauenswürdigen Endpunkt. Er muss POST /chat/completions unterstützen. Die App sendet Anfragen selbst, daher gilt CORS nicht. HTTP ist nur für localhost oder 127.0.0.1 erlaubt.',
} satisfies AiPanelStrings
