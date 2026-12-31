// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Informationen: {topic}',
  notReady:
    'Gespeichert, aber der KI-Assistent bleibt ausgeschaltet, bis die Verbindung erfolgreich getestet wurde.',
  byokNote:
    'GladOffice hat weder einen eigenen KI-Server noch ein KI-Konto oder Guthaben. Nur über „Diese Einstellungen verwenden“, „Verbindung testen“, „Senden“ und die von Ihnen gestarteten KI-Befehle wird eine Verbindung zum gewählten Anbieter hergestellt, der die Nutzung in Rechnung stellen kann.',
  provider: 'Anbieter',
  customProvider: 'Benutzerdefiniert, OpenAI-kompatibel',
  customBaseUrl: 'Basis-URL der benutzerdefinierten API',
  hostsLabel: 'Weitere Hosts, mit denen sich die App verbinden darf (einer pro Zeile)',
  hostsNote: 'Hinzugefügte Hosts gelten, nachdem Sie die Seite neu geladen haben.',
  hostNotAllowed:
    'Diese Seite darf sich nicht mit {host} verbinden. Fügen Sie ihn unter “Weitere Hosts, mit denen sich die App verbinden darf” hinzu und laden Sie die Seite dann neu.',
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
  savedRemembered:
    'In diesem Browser gespeichert. Es wird nichts gesendet, bis Sie auf Senden oder Verbindung testen klicken oder einen KI-Befehl starten.',
  savedSession:
    'Bereit. Der Schlüssel bleibt erhalten, bis diese Seite geschlossen oder neu geladen wird. Es wird nichts gesendet, bis Sie auf Senden oder Verbindung testen klicken oder einen KI-Befehl starten.',
  sessionNotStored:
    'Für diese Sitzung bereit. Der neue Schlüssel wurde nicht gespeichert, aber ein früher gespeicherter Schlüssel kann im Browserspeicher verbleiben und nach dem Neuladen zurückkehren. Löschen Sie die Daten dieser Website in den Browsereinstellungen, um ihn zu entfernen.',
  saveFailed: 'Einstellungen konnten nicht gespeichert werden.',
  forgotten: 'Der Schlüssel wurde gelöscht.',
  forgetPartial:
    'Der Schlüssel ist für diese Seite deaktiviert, aber ein früher gespeicherter Schlüssel kann im Browserspeicher verbleiben. Löschen Sie die Daten dieser Website in den Browsereinstellungen, um ihn zu entfernen.',
  forgetFailed:
    'Der Browserspeicher konnte nicht geleert werden. Löschen Sie die Daten dieser Website in den Browsereinstellungen.',
  help_anthropic:
    'Anfragen gehen direkt an api.anthropic.com. Ihr Schlüssel und der Text, den Sie senden, gehen nur dorthin.',
  help_openai:
    'Anfragen gehen direkt an api.openai.com. Der Schlüssel bleibt in diesem Browser, wo andere Skripte und Erweiterungen auf dieser Website ihn lesen könnten. Verwenden Sie daher einen Schlüssel, den Sie widerrufen können.',
  help_gemini:
    'Anfragen gehen direkt an generativelanguage.googleapis.com. Der Schlüssel wird in einem Header übertragen, nie in der Adresse.',
  help_custom:
    'Für jeden Dienst, der wie die Chat-API von OpenAI funktioniert. Geben Sie seine Basis-URL ein, die meist auf /v1 endet. Der Dienst muss Anfragen von Webseiten akzeptieren; Verbindung testen zeigt Ihnen, ob das nicht der Fall ist. Einfaches http:// funktioniert nur für localhost.',
  error_provider: 'Wählen Sie einen unterstützten KI-Anbieter.',
  error_key: 'Geben Sie Ihren eigenen API-Schlüssel ein.',
  error_model: 'Geben Sie eine Modell-ID Ihres Anbieters ein.',
  error_modelSpaces: 'Eine Modell-ID darf keine Leerzeichen enthalten.',
  error_baseUrl:
    'Geben Sie die vollständige Basis-URL des Dienstes ein, zum Beispiel https://api.example.com/v1.',
  error_ipv6:
    'Verwenden Sie für lokale HTTP-Endpunkte http://localhost oder http://127.0.0.1. HTTP über IPv6 wird durch die Sicherheitsrichtlinie des Browsers blockiert.',
  error_https: 'Benutzerdefinierte Endpunkte müssen HTTPS verwenden (oder HTTP auf localhost).',
  error_endpointParts:
    'Der Endpunkt darf keine Anmeldedaten, Abfrageparameter oder Fragmente enthalten.',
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
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Schlüssel im System-Schlüsselbund merken',
  rememberNoteDesktop:
    'Nicht aktiviert: nur im Arbeitsspeicher, gelöscht beim Schließen von GladOffice oder Neuladen dieses Fensters. Aktiviert: im System-Schlüsselbund gespeichert (Keychain unter macOS, Anmeldeinformationsverwaltung unter Windows, Secret Service unter Linux), bis Sie den Schlüssel löschen. Verwenden Sie niemals einen gemeinsam genutzten Schlüssel.',
  storageUnavailableDesktop:
    'Der System-Schlüsselbund ist nicht verfügbar. Schlüssel können weiterhin im Arbeitsspeicher verwendet werden.',
  savedRememberedDesktop:
    'Im System-Schlüsselbund gespeichert. Es wird nichts gesendet, bis Sie auf Senden oder Verbindung testen klicken oder einen KI-Befehl starten.',
  sessionNotStoredDesktop:
    'Für diese Sitzung bereit. Der neue Schlüssel wurde nicht gespeichert, aber ein früher gespeicherter Schlüssel kann im System-Schlüsselbund verbleiben und nach einem Neustart zurückkehren. Löschen Sie den GladOffice-Eintrag in Ihrer Schlüsselbund-App, um ihn zu entfernen.',
  forgetPartialDesktop:
    'Der Schlüssel ist in diesem Fenster deaktiviert, aber ein früher gespeicherter Schlüssel kann im System-Schlüsselbund verbleiben. Löschen Sie den GladOffice-Eintrag in Ihrer Schlüsselbund-App, um ihn zu entfernen.',
  forgetFailedDesktop:
    'Der System-Schlüsselbund konnte nicht geleert werden. Löschen Sie den GladOffice-Eintrag in Ihrer Schlüsselbund-App.',
  help_customDesktop:
    'Für jeden Dienst, der wie die Chat-API von OpenAI funktioniert. Geben Sie seine Basis-URL ein, die meist auf /v1 endet. Einfaches http:// funktioniert nur für localhost.',
  instructionsNoteApp:
    'Dauerhafte Anweisungen, denen die KI in einem Editor folgt, etwa Zahlenformate oder Markenregeln. Sie werden in GladOffice auf diesem Gerät gespeichert und mit jeder Anfrage aus diesem Editor gesendet.',
  instructionsSavedApp: 'Auf diesem Gerät gespeichert.',
  rememberMobile: 'Schlüssel auf diesem Gerät merken',
  rememberNoteMobile:
    'Nicht aktiviert: nur im Arbeitsspeicher, gelöscht beim Schließen von GladOffice. Aktiviert: im sicheren Speicher dieses Geräts gespeichert (Android Keystore oder iOS Keychain), bis Sie den Schlüssel löschen. Verwenden Sie niemals einen gemeinsam genutzten Schlüssel.',
  storageUnavailableMobile:
    'Der sichere Speicher dieses Geräts ist nicht verfügbar. Schlüssel können weiterhin im Arbeitsspeicher verwendet werden.',
  savedRememberedMobile:
    'Im sicheren Speicher dieses Geräts gespeichert. Es wird nichts gesendet, bis Sie auf Senden oder Verbindung testen klicken oder einen KI-Befehl starten.',
  sessionNotStoredMobile:
    'Für diese Sitzung bereit. Der neue Schlüssel wurde nicht gespeichert, aber ein früher gespeicherter Schlüssel kann auf diesem Gerät verbleiben und nach einem Neustart zurückkehren. Löschen Sie den Speicher von GladOffice in den Geräteeinstellungen, um ihn zu entfernen.',
  forgetPartialMobile:
    'Der Schlüssel ist vorerst deaktiviert, aber ein früher gespeicherter Schlüssel kann auf diesem Gerät verbleiben. Löschen Sie den Speicher von GladOffice in den Geräteeinstellungen, um ihn zu entfernen.',
  forgetFailedMobile:
    'Der sichere Speicher dieses Geräts konnte nicht geleert werden. Löschen Sie den Speicher von GladOffice in den Geräteeinstellungen.',
  help_customMobile:
    'Für jeden Dienst, der wie die Chat-API von OpenAI funktioniert. Geben Sie seine Basis-URL ein, die meist auf /v1 endet. Einfaches http:// funktioniert nur für localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Anfragen gehen direkt an api.deepseek.com. Einen Schlüssel erstellen Sie unter platform.deepseek.com. deepseek-flash kann Bilder lesen und sich daher gerenderte Seiten ansehen; deepseek-v4-pro liest nur Text.',
  help_openrouter:
    'Anfragen gehen direkt an openrouter.ai, das sie an das von Ihnen gewählte Modell weitergibt. Einen Schlüssel erstellen Sie unter openrouter.ai; Verbindung testen listet die Modell-IDs auf.',
  thinkingMode: 'Nachdenken',
  thinkingAuto: 'Automatisch (je nach Editor)',
  thinkingOn: 'Immer an',
  thinkingOff: 'Immer aus',
  thinkingModeNote:
    'Nachdenken ist langsamer, macht aber weniger Fehler. Automatisch denkt das Modell in Dokumenten, Tabellen, PDF und Code nach, wo es auf Genauigkeit ankommt, und antwortet in Designs, Websites, Apps, Präsentationen und Musik schneller.',
  pictures: 'Dieses Modell kann Bilder lesen',
  picturesNote:
    'Aktivieren Sie das Kontrollkästchen, wenn das Modell Bilder verarbeitet (gerenderte Seiten, angehängte Bilder, Anmerkungen). Verbindung testen aktiviert es, wenn der Anbieter es angibt.',
  modelReadsPictures: 'liest Bilder',
  modelTextOnly: 'nur Text',
  testConnection: 'Verbindung testen',
  testing: 'Verbindung wird getestet…',
  testOk: 'Verbunden. Der Schlüssel funktioniert und das Modell “{model}” ist verfügbar.',
  testPictures: 'Es kann Bilder lesen und sich daher gerenderte Seiten ansehen.',
  testNoPictures: 'Es kann keine Bilder lesen und sich daher keine gerenderten Seiten ansehen.',
  testModelMissing:
    'Verbunden, und der Schlüssel funktioniert, aber dieser Anbieter führt das Modell “{model}” nicht auf. Wählen Sie eine seiner Modell-IDs.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Der Anbieter hat den API-Schlüssel abgelehnt. Prüfen Sie, ob Sie den ganzen Schlüssel kopiert haben und ob er noch aktiv ist.',
  problem_rateLimit:
    'Das Anfragelimit oder Kontingent des Anbieters ist erreicht. Warten Sie einen Moment oder prüfen Sie Ihren Tarif und Ihr Guthaben beim Anbieter.',
  problem_notFound:
    'Unter dieser Adresse wurde nichts gefunden. Prüfen Sie die Basis-URL: Sie endet meist auf /v1, ohne /chat/completions.',
  problem_model:
    'Der Anbieter kennt diese Modell-ID nicht. Prüfen Sie die Modell-ID in den KI-Einstellungen.',
  problem_tooLarge:
    'Die Anfrage war für das Modell zu groß. Beginnen Sie eine neue Unterhaltung oder hängen Sie weniger oder kleinere Dateien an.',
  problem_badRequest:
    'Der Anbieter hat die Anfrage abgelehnt. Prüfen Sie die Modell-ID in den KI-Einstellungen; manche Modelle verarbeiten keine Bilder oder Werkzeuge.',
  problem_server: 'Beim Anbieter ist ein Problem aufgetreten. Versuchen Sie es gleich noch einmal.',
  problem_unreachable:
    'Der Anbieter war nicht erreichbar. Prüfen Sie Ihre Verbindung und die Adresse. Manche Dienste nehmen keine Anfragen von Webseiten an.',
  problem_unreachableDesktop:
    'Der Anbieter war nicht erreichbar. Prüfen Sie Ihre Verbindung und die Adresse in den KI-Einstellungen.',
  problem_connectionLost:
    'Die Verbindung zum Anbieter ist abgebrochen, bevor die Antwort fertig war. Versuchen Sie es erneut.',
  problem_invalidResponse:
    'Der Anbieter hat eine Antwort gesendet, die GladOffice nicht lesen konnte. Versuchen Sie es erneut; falls es weiter passiert, wählen Sie ein anderes Modell.',
  localAgent: 'Lokaler Agent (ACP)',
  help_acp:
    'GladOffice nutzt einen Programmieragenten, den Sie auf diesem Computer installiert haben und bei dem Sie sich angemeldet haben. Ihr Abonnement beim Anbieter deckt die Nutzung ab. GladOffice startet den Agenten erst, wenn Sie auf Senden klicken.',
  acpAgent: 'Agent',
  acpCustomAgent: 'Benutzerdefinierter Agent',
  acpCommand: 'Befehl',
  acpTermsNote: 'Hier gelten die Nutzungsbedingungen des Agentenanbieters.',
  acpChecking: 'Agent wird gesucht…',
  acpFound: 'Gefunden: {path}',
  acpNotFound: 'Agent auf diesem Computer nicht gefunden. Installieren Sie ihn:',
  acpLogin: 'Melden Sie sich anschließend an:',
  acpNeedsExtension:
    'Sie benötigen die GladOffice-Browsererweiterung und den GladOffice-Konnektor.',
  acpConnectorLink: 'Erweiterung und Konnektor herunterladen',
  acpSetup: 'Richten Sie anschließend den Konnektor ein:',
  acpNeedsConnector: 'Sie benötigen den GladOffice-Konnektor. Richten Sie ihn ein:',
  copyCommand: 'Kopieren',
  commandCopied: 'Kopiert',
  error_agent: 'Wählen Sie einen lokalen Agenten.',
  acpProblem_noHost:
    'Für lokale Agenten benötigen Sie die GladOffice-Browsererweiterung und den GladOffice-Konnektor oder die Desktop-App. Sehen Sie in den KI-Einstellungen nach.',
  acpProblem_notFound:
    'Der Startbefehl des Agenten wurde auf diesem Computer nicht gefunden. Sehen Sie in den KI-Einstellungen nach.',
  acpProblem_noConnector:
    'Der Agent kann keine Verbindung zu GladOffice herstellen. Der Konnektor ist nicht eingerichtet. Sehen Sie in den KI-Einstellungen nach.',
  acpProblem_start: 'Der Agent ist nicht gestartet oder hat nicht geantwortet.',
  acpProblem_login: 'Melden Sie sich im Terminal beim Agenten an und versuchen Sie es erneut:',
  acpProblem_exited: 'Der Agent wurde unerwartet beendet. Versuchen Sie es erneut.',
  acpProblem_refused: 'Der Agent hat die Anfrage abgelehnt.',
  acpProblem_protocol: 'Der Agent hat eine Antwort gesendet, die GladOffice nicht lesen konnte.',
  acpProblem_off:
    'Die lokalen Agenten sind deaktiviert oder dieser Agent ist nicht ausgewählt. Aktivieren Sie die Funktion und markieren Sie den Agenten in den Einstellungen der GladOffice-Erweiterung.',
  acpProblem_offDesktop:
    'Die lokalen Agenten sind deaktiviert oder dieser Agent ist nicht ausgewählt. Aktivieren Sie die Funktion und markieren Sie den Agenten in den KI-Einstellungen unter „Lokale Agenten auf diesem Computer“.',
  acpOff: 'Aktivieren Sie die lokalen Agenten in den Einstellungen der GladOffice-Erweiterung.',
  acpOffDesktop:
    'Aktivieren Sie die lokalen Agenten unten im Abschnitt „Lokale Agenten auf diesem Computer“.',
  acpNoneTicked: 'Markieren Sie in den Einstellungen der GladOffice-Erweiterung einen Agenten.',
  acpNoneTickedDesktop: 'Markieren Sie unten einen Agenten.',
  acpOpenSettings: 'Erweiterungseinstellungen öffnen',
  acpLocalTitle: 'Lokale Agenten auf diesem Computer',
  acpSwitch: 'GladOffice die Nutzung lokaler KI-Agenten erlauben',
  acpNoticeLead:
    'Wenn diese Funktion aktiviert ist, können GladOffice-Seiten die unten ausgewählten KI-Agenten auf diesem Computer starten. Die Agenten verwenden Ihr Konto und Ihr Abonnement, um Ihre Dokumente zu bearbeiten.',
  acpNoticeTrust:
    'Sie müssen gladoffice.com vertrauen. Der auf dieser Website ausgeführte Code kann die von Ihnen ausgewählten Agenten starten und in Ihrem Namen auf deren Berechtigungsanfragen antworten.',
  acpNoticeTerms:
    'Prüfen Sie vor der Nutzung eines Agenten, ob die Nutzungsbedingungen des Anbieters den Einsatz Ihres Abonnements in einer Drittanbieter-App erlauben. Manche Anbieter untersagen das. Beispielsweise können Claude-Abonnements von Anthropic hier nicht genutzt werden.',
  acpNoticeResponsible:
    'Sie tragen die Verantwortung für die Folgen eines Verstoßes gegen die Nutzungsbedingungen eines Anbieters, etwa wenn Ihr Konto eingeschränkt oder geschlossen wird.',
  acpNoticeTurnOff: 'Deaktivieren Sie diese Funktion, wenn Sie sie nicht brauchen.',
  acpUnderstand: 'Ich habe den Hinweis verstanden',
  acpAllowed: 'Agenten, die GladOffice starten darf',
  acpSaveFailed: 'Die Einstellung konnte nicht gespeichert werden.',
  acpSaved: 'Gespeichert.',
  acpSaveCancelled: 'Speichern abgebrochen. Es wurde nichts geändert.',
  copyPromptProvider: 'Prompt in mein KI-Werkzeug kopieren (über MCP)',
  help_prompt:
    'Von hier aus wird nichts gesendet. Jede KI-Aktion kopiert eine Anweisung. Fügen Sie sie in Ihr eigenes KI-Tool ein, das mit dem MCP-Server von GladOffice verbunden ist. Das Tool bearbeitet dann das geöffnete Dokument. Richten Sie die Verbindung mit dem Befehl „npx gladoffice setup“ ein.',
  problem_offline:
    'In den Einstellungen ist „Vollständig offline arbeiten“ aktiviert. Es wurde nichts gesendet. Deaktivieren Sie die Option, um diesen Anbieter zu nutzen.',
  acpProblem_offline:
    'In den Einstellungen ist „Vollständig offline arbeiten“ aktiviert. Lokale Agenten starten deshalb nicht. Deaktivieren Sie die Option, um einen lokalen Agenten zu verwenden.',
  encryptKey: 'API-Schlüssel mit einer Passphrase verschlüsseln',
  encryptKeyNote:
    'Der Schlüssel wird verschlüsselt gespeichert, und die App fragt einmal pro Seite vor der ersten Anfrage nach der Passphrase. Eine vergessene Passphrase lässt sich nicht wiederherstellen: Wählen Sie „Schlüssel löschen“ und geben Sie den Schlüssel erneut ein.',
  passphrase: 'Passphrase',
  passphraseConfirm: 'Passphrase bestätigen',
  passphraseKeep: 'Leer lassen, um die aktuelle Passphrase beizubehalten',
  error_passphrase: 'Geben Sie in beide Felder dieselbe Passphrase ein.',
  error_locked:
    'Der Schlüssel ist noch gesperrt. Geben Sie seine Passphrase ein, um diese Einstellungen zu ändern.',
  unlockTitle: 'API-Schlüssel entsperren',
  unlockText:
    'Geben Sie die Passphrase ein, mit der Ihr API-Schlüssel in diesem Browser verschlüsselt ist.',
  unlockWrong: 'Die Passphrase ist falsch.',
  unlockButton: 'Entsperren',
  unlockCancel: 'Abbrechen',
  problem_quota:
    'Das Konto bei diesem Anbieter hat kein Guthaben oder Kontingent mehr. Prüfen Sie beim Anbieter Ihren Tarif und Ihr Guthaben.',
} satisfies AiPanelStrings
