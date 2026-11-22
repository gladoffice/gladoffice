// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI-provider en lokale sleutelinstellingen',
  byokTitle: 'Gebruik je eigen sleutel',
  byokNote:
    'GladOffice heeft geen AI-server, account of tegoed. Alleen Verzenden en Verbinding testen nemen contact op met de gekozen provider, die kosten voor het gebruik kan rekenen.',
  provider: 'Provider',
  customProvider: 'Aangepast, OpenAI-compatibel',
  customBaseUrl: 'Basis-URL van aangepaste API',
  hostsLabel: 'Andere hosts waarmee de app verbinding mag maken (één per regel)',
  hostsNote: 'Toegevoegde hosts gelden nadat je de pagina opnieuw hebt geladen.',
  hostNotAllowed:
    'Deze pagina mag geen verbinding maken met {host}. Voeg de host toe onder “Andere hosts waarmee de app verbinding mag maken” en laad de pagina daarna opnieuw.',
  modelId: 'Model-ID',
  modelPlaceholder: 'Gebruik een model-ID van je provider',
  apiKey: 'API-sleutel',
  remember: 'Mijn sleutel onthouden in deze browser',
  rememberNote:
    'Uit: alleen in het geheugen, gewist zodra deze pagina sluit of opnieuw laadt. Aan: onversleuteld opgeslagen in dit browserprofiel totdat je hem vergeet of de sitegegevens wist. Scripts van deze oorsprong en browserextensies kunnen erbij. Gebruik nooit een gedeelde sleutel.',
  useSettings: 'Deze instellingen gebruiken',
  forgetKey: 'Sleutel vergeten',
  askTitle: 'AI vragen',
  storageUnavailable:
    'Browseropslag is niet beschikbaar. Sleutels kunnen nog in het geheugen worden gebruikt waar dat is toegestaan.',
  savedRemembered:
    'Opgeslagen in deze browser. Er wordt niets verzonden totdat je op Verzenden of Verbinding testen drukt.',
  savedSession:
    'Klaar. De sleutel blijft bewaard totdat deze pagina sluit of opnieuw laadt. Er wordt niets verzonden totdat je op Verzenden of Verbinding testen drukt.',
  sessionNotStored:
    'Klaar voor deze sessie. De nieuwe sleutel is niet opgeslagen, maar een eerder opgeslagen sleutel kan in de browseropslag achterblijven en na opnieuw laden terugkomen. Wis de gegevens van deze site in de browserinstellingen om hem te verwijderen.',
  saveFailed: 'Instellingen konden niet worden opgeslagen.',
  forgotten: 'De sleutel is gewist.',
  forgetPartial:
    'De sleutel is uitgeschakeld voor deze pagina, maar een eerder opgeslagen sleutel kan in de browseropslag achterblijven. Wis de gegevens van deze site in de browserinstellingen om hem te verwijderen.',
  forgetFailed:
    'De browseropslag kon niet worden gewist. Wis de gegevens van deze site in de browserinstellingen.',
  help_anthropic:
    'Verzoeken gaan rechtstreeks naar api.anthropic.com. Je sleutel en de tekst die je verstuurt gaan alleen daarheen.',
  help_openai:
    'Verzoeken gaan rechtstreeks naar api.openai.com. De sleutel blijft in deze browser, waar andere scripts en extensies op deze site hem kunnen lezen. Gebruik daarom een sleutel die je kunt intrekken.',
  help_gemini:
    'Verzoeken gaan rechtstreeks naar generativelanguage.googleapis.com. De sleutel gaat mee in een header, nooit in het adres.',
  help_custom:
    'Voor elke dienst die werkt zoals de chat-API van OpenAI. Voer de basis-URL in, die meestal eindigt op /v1. De dienst moet verzoeken van webpagina’s accepteren; Verbinding testen laat je weten als dat niet zo is. Gewoon http:// werkt alleen voor localhost.',
  error_provider: 'Kies een ondersteunde AI-provider.',
  error_key: 'Voer je eigen API-sleutel in.',
  error_model: 'Voer een model-ID van je provider in.',
  error_modelSpaces: 'Een model-ID mag geen spaties bevatten.',
  error_baseUrl: 'Voer de volledige basis-URL van de dienst in, zoals https://api.example.com/v1.',
  error_ipv6:
    'Gebruik voor lokale HTTP-endpoints http://localhost of http://127.0.0.1. HTTP via IPv6 wordt geblokkeerd door het beveiligingsbeleid van de browser.',
  error_https: 'Aangepaste endpoints moeten HTTPS gebruiken (of HTTP op localhost).',
  error_endpointParts: 'Het endpoint mag geen inloggegevens, queryparameters of fragment bevatten.',
  instructionsTitle: 'Instructies',
  instructionsNote:
    'Vaste instructies die de AI volgt in één editor, zoals getalnotaties of merkregels. Ze worden in deze browser opgeslagen en met elk verzoek vanuit die editor meegestuurd.',
  instructionsEditor: 'Editor',
  instructionsText: 'Instructies voor deze editor',
  instructionsPlaceholder: 'Bijvoorbeeld: gebruik ISO-datums en twee decimalen.',
  saveInstructions: 'Instructies opslaan',
  instructionsSaved: 'Opgeslagen in deze browser.',
  instructionsFailed: 'De instructies konden niet worden opgeslagen.',
  editor_docs: 'Documenten',
  editor_sheets: 'Spreadsheets',
  editor_slides: 'Presentaties',
  editor_pdf: 'PDF',
  editor_design: 'Ontwerpen, websites en apps',
  editor_code: 'Code en tekst',
  editor_music: 'Muziek',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Mijn sleutels onthouden in de sleutelhanger van het systeem',
  rememberNoteDesktop:
    'Uit: alleen in het geheugen, gewist zodra GladOffice sluit of dit venster opnieuw laadt. Aan: opgeslagen in de sleutelhanger van het systeem (Keychain op macOS, Referentiebeheer op Windows, Secret Service op Linux) totdat je hem vergeet. Gebruik nooit een gedeelde sleutel.',
  storageUnavailableDesktop:
    'De sleutelhanger van het systeem is niet beschikbaar. Sleutels kunnen nog in het geheugen worden gebruikt.',
  savedRememberedDesktop:
    'Opgeslagen in de sleutelhanger van het systeem. Er wordt niets verzonden totdat je op Verzenden of Verbinding testen drukt.',
  sessionNotStoredDesktop:
    'Klaar voor deze sessie. De nieuwe sleutel is niet opgeslagen, maar een eerder opgeslagen sleutel kan in de sleutelhanger van het systeem achterblijven en na een herstart terugkomen. Verwijder het GladOffice-item in je sleutelhanger-app om hem te wissen.',
  forgetPartialDesktop:
    'De sleutel is uitgeschakeld in dit venster, maar een eerder opgeslagen sleutel kan in de sleutelhanger van het systeem achterblijven. Verwijder het GladOffice-item in je sleutelhanger-app om hem te wissen.',
  forgetFailedDesktop:
    'De sleutelhanger van het systeem kon niet worden gewist. Verwijder het GladOffice-item in je sleutelhanger-app.',
  help_customDesktop:
    'Voor elke dienst die werkt zoals de chat-API van OpenAI. Voer de basis-URL in, die meestal eindigt op /v1. Gewoon http:// werkt alleen voor localhost.',
  instructionsNoteApp:
    'Vaste instructies die de AI volgt in één editor, zoals getalnotaties of merkregels. Ze worden in GladOffice op dit apparaat opgeslagen en met elk verzoek vanuit die editor meegestuurd.',
  instructionsSavedApp: 'Opgeslagen op dit apparaat.',
  rememberMobile: 'Mijn sleutels onthouden op dit apparaat',
  rememberNoteMobile:
    'Uit: alleen in het geheugen, gewist zodra GladOffice sluit. Aan: opgeslagen in de beveiligde opslag van dit apparaat (Android Keystore of iOS Keychain) totdat je hem vergeet. Gebruik nooit een gedeelde sleutel.',
  storageUnavailableMobile:
    'De beveiligde opslag van dit apparaat is niet beschikbaar. Sleutels kunnen nog in het geheugen worden gebruikt.',
  savedRememberedMobile:
    'Opgeslagen in de beveiligde opslag van dit apparaat. Er wordt niets verzonden totdat je op Verzenden of Verbinding testen drukt.',
  sessionNotStoredMobile:
    'Klaar voor deze sessie. De nieuwe sleutel is niet opgeslagen, maar een eerder opgeslagen sleutel kan op dit apparaat achterblijven en na een herstart terugkomen. Wis de opslag van GladOffice in de instellingen van je apparaat om hem te verwijderen.',
  forgetPartialMobile:
    'De sleutel is voorlopig uitgeschakeld, maar een eerder opgeslagen sleutel kan op dit apparaat achterblijven. Wis de opslag van GladOffice in de instellingen van je apparaat om hem te verwijderen.',
  forgetFailedMobile:
    'De beveiligde opslag van dit apparaat kon niet worden gewist. Wis de opslag van GladOffice in de instellingen van je apparaat.',
  help_customMobile:
    'Voor elke dienst die werkt zoals de chat-API van OpenAI. Voer de basis-URL in, die meestal eindigt op /v1. Gewoon http:// werkt alleen voor localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Verzoeken gaan rechtstreeks naar api.deepseek.com. Maak een sleutel aan op platform.deepseek.com. deepseek-flash kan afbeeldingen lezen en dus gerenderde pagina’s bekijken; deepseek-v4-pro leest alleen tekst.',
  help_openrouter:
    'Verzoeken gaan rechtstreeks naar openrouter.ai, dat ze doorgeeft aan het model dat je kiest. Maak een sleutel aan op openrouter.ai; Verbinding testen toont de model-ID’s.',
  thinkingMode: 'Nadenken',
  thinkingAuto: 'Automatisch (per editor)',
  thinkingOn: 'Altijd aan',
  thinkingOff: 'Altijd uit',
  thinkingModeNote:
    'Nadenken is langzamer, maar levert minder fouten op. Bij Automatisch denkt het model na in documenten, spreadsheets, PDF en code, waar nauwkeurigheid telt, en antwoordt het sneller in ontwerpen, websites, apps, presentaties en muziek.',
  pictures: 'Dit model kan afbeeldingen lezen',
  picturesNote:
    'Vink dit aan als het model afbeeldingen accepteert (gerenderde pagina’s, bijgevoegde afbeeldingen, annotaties). Verbinding testen vinkt het aan wanneer de provider het aangeeft.',
  modelReadsPictures: 'leest afbeeldingen',
  modelTextOnly: 'alleen tekst',
  testConnection: 'Verbinding testen',
  testing: 'Verbinding wordt getest…',
  testOk: 'Verbonden. De sleutel werkt en het model “{model}” is beschikbaar.',
  testPictures: 'Het kan afbeeldingen lezen en dus gerenderde pagina’s bekijken.',
  testNoPictures: 'Het kan geen afbeeldingen lezen en dus geen gerenderde pagina’s bekijken.',
  testModelMissing:
    'Verbonden en de sleutel werkt, maar deze provider vermeldt het model “{model}” niet. Kies een van de model-ID’s van de provider.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'De provider heeft de API-sleutel geweigerd. Controleer of je de hele sleutel hebt gekopieerd en of hij nog actief is.',
  problem_rateLimit:
    'De limiet of het quotum van de provider is bereikt. Wacht even, of controleer je abonnement en saldo bij de provider.',
  problem_notFound:
    'Op dit adres is niets gevonden. Controleer de basis-URL: die eindigt meestal op /v1, zonder /chat/completions.',
  problem_model:
    'De provider kent deze model-ID niet. Controleer de model-ID in de AI-instellingen.',
  problem_tooLarge:
    'Het verzoek was te groot voor het model. Begin een nieuw gesprek, of voeg minder of kleinere bestanden toe.',
  problem_badRequest:
    'De provider heeft het verzoek geweigerd. Controleer de model-ID in de AI-instellingen; sommige modellen accepteren geen afbeeldingen of tools.',
  problem_server: 'De provider had een probleem aan zijn kant. Probeer het zo meteen opnieuw.',
  problem_unreachable:
    'De provider was niet bereikbaar. Controleer je verbinding en het adres. Sommige diensten accepteren geen verzoeken van webpagina’s.',
  problem_unreachableDesktop:
    'De provider was niet bereikbaar. Controleer je verbinding en het adres in de AI-instellingen.',
  problem_connectionLost:
    'De verbinding met de provider is verbroken voordat het antwoord klaar was. Probeer het opnieuw.',
  problem_invalidResponse:
    'De provider stuurde een antwoord dat GladOffice niet kon lezen. Probeer het opnieuw; als het blijft gebeuren, probeer dan een ander model.',
  localAgent: 'Local agent (ACP)',
  help_acp:
    'Runs on a coding agent you installed and logged in to on this computer; its own subscription pays. GladOffice starts it only when you press Send.',
  acpAgent: 'Agent',
  acpCustomAgent: 'Custom agent',
  acpCommand: 'Command',
  acpTermsNote: 'The agent vendor’s own terms apply to using it here.',
  acpChecking: 'Looking for the agent…',
  acpFound: 'Found: {path}',
  acpNotFound: 'Not found on this computer. Install it:',
  acpLogin: 'Then log in:',
  acpNeedsExtension: 'Needs the GladOffice browser extension and connector.',
  acpConnectorLink: 'Get the extension and connector',
  acpSetup: 'Then set up the connector:',
  acpNeedsConnector: 'Needs the GladOffice connector. Set it up:',
  copyCommand: 'Copy',
  commandCopied: 'Copied',
  error_agent: 'Choose a local agent.',
  acpProblem_noHost:
    'Local agents need the GladOffice browser extension and connector, or the desktop app. See AI settings.',
  acpProblem_notFound: 'The agent’s command was not found on this computer. See AI settings.',
  acpProblem_noConnector:
    'The agent cannot reach GladOffice: the connector is not set up. See AI settings.',
  acpProblem_start: 'The agent did not start or did not answer.',
  acpProblem_login: 'The agent needs a login. Log in in a terminal, then try again:',
  acpProblem_exited: 'The agent stopped unexpectedly. Try again.',
  acpProblem_refused: 'The agent refused the request.',
  acpProblem_protocol: 'The agent sent an answer GladOffice could not read.',
  acpProblem_off:
    'Local agents are off, or this agent is not ticked. Turn it on in the GladOffice extension settings.',
  acpProblem_offDesktop:
    'Local agents are off, or this agent is not ticked. Turn it on in AI settings, under Local agents on this computer.',
  acpOff: 'Turn this on in the GladOffice extension settings.',
  acpOffDesktop: 'Turn this on below, under Local agents on this computer.',
  acpNoneTicked: 'Tick an agent in the GladOffice extension settings.',
  acpNoneTickedDesktop: 'Tick an agent below.',
  acpOpenSettings: 'Open extension settings',
  acpLocalTitle: 'Local agents on this computer',
  acpSwitch: 'Let GladOffice use local AI agents',
  acpNoticeLead:
    'When this is on, GladOffice pages can start the AI agents you tick below on this computer, and those agents use your account and subscription to edit your documents.',
  acpNoticeTrust:
    'You must trust gladoffice.com: code running on that site can start the agents you tick and answer their permission requests for you.',
  acpNoticeTerms:
    'Before using an agent, check that its provider’s terms allow your subscription to be used this way (by a third-party app). Some forbid it — for example Anthropic’s Claude subscriptions cannot be used here.',
  acpNoticeResponsible:
    'You are responsible for the consequences of breaking a provider’s terms (for example a limited or closed account).',
  acpNoticeTurnOff: 'Turn this off when you don’t need it.',
  acpUnderstand: 'I understand',
  acpAllowed: 'Agents GladOffice may start',
  acpSaveFailed: 'The setting could not be saved.',
} satisfies AiPanelStrings
