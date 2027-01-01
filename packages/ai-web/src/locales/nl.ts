// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Over {topic}',
  notReady:
    'De instellingen zijn opgeslagen, maar de AI-assistent blijft uit totdat de verbindingstest slaagt.',
  byokNote:
    'GladOffice heeft geen eigen AI-server, account of tegoed. Alleen via ‘Deze instellingen gebruiken’, ‘Verbinding testen’, ‘Verzenden’ en de AI-opdrachten die je start wordt contact opgenomen met de gekozen provider, die kosten in rekening kan brengen.',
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
    'Opgeslagen in deze browser. Er wordt niets verzonden totdat je op Verzenden of Verbinding testen drukt of een AI-opdracht start.',
  savedSession:
    'Klaar. De sleutel blijft bewaard totdat deze pagina sluit of opnieuw laadt. Er wordt niets verzonden totdat je op Verzenden of Verbinding testen drukt of een AI-opdracht start.',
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
    'Opgeslagen in de sleutelhanger van het systeem. Er wordt niets verzonden totdat je op Verzenden of Verbinding testen drukt of een AI-opdracht start.',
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
    'Opgeslagen in de beveiligde opslag van dit apparaat. Er wordt niets verzonden totdat je op Verzenden of Verbinding testen drukt of een AI-opdracht start.',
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
  localAgent: 'Lokale agent (ACP)',
  help_acp:
    'GladOffice gebruikt een programmeeragent die je op deze computer hebt geïnstalleerd en waarbij je bent ingelogd. Het gebruik valt onder je abonnement op die agent. GladOffice start de agent pas als je op Verzenden drukt.',
  acpAgent: 'Agent',
  acpCustomAgent: 'Aangepaste agent',
  acpCommand: 'Opdracht',
  acpTermsNote: 'Voor het gebruik van de agent gelden de voorwaarden van de aanbieder.',
  acpChecking: 'Zoeken naar de agent…',
  acpFound: 'Gevonden: {path}',
  acpNotFound: 'Niet gevonden op deze computer. Installeer de agent:',
  acpLogin: 'Log daarna in:',
  acpNeedsExtension: 'Je hebt de GladOffice-browserextensie en de GladOffice-connector nodig.',
  acpConnectorLink: 'Extensie en connector downloaden',
  acpSetup: 'Stel daarna de connector in:',
  acpNeedsConnector: 'Je hebt de GladOffice-connector nodig. Stel de connector in:',
  copyCommand: 'Kopiëren',
  commandCopied: 'Gekopieerd',
  error_agent: 'Kies een lokale agent.',
  acpProblem_noHost:
    'Voor lokale agenten heb je de GladOffice-browserextensie en de GladOffice-connector nodig, of de desktop-app. Bekijk de AI-instellingen.',
  acpProblem_notFound:
    'De opdracht voor de agent is niet gevonden op deze computer. Bekijk de AI-instellingen.',
  acpProblem_noConnector:
    'De agent kan geen verbinding maken met GladOffice. De connector is niet ingesteld. Bekijk de AI-instellingen.',
  acpProblem_start: 'De agent is niet gestart of heeft niet geantwoord.',
  acpProblem_login: 'Log in bij de agent via een terminal en probeer het opnieuw:',
  acpProblem_exited: 'De agent is onverwacht gestopt. Probeer het opnieuw.',
  acpProblem_refused: 'De agent heeft het verzoek geweigerd.',
  acpProblem_protocol: 'De agent stuurde een antwoord dat GladOffice niet kon lezen.',
  acpProblem_off:
    'Lokale agenten staan uit of deze agent is niet aangevinkt. Schakel de agent in via de instellingen van de GladOffice-extensie.',
  acpProblem_offDesktop:
    'Lokale agenten staan uit of deze agent is niet aangevinkt. Schakel de agent in bij ‘Lokale agenten op deze computer’ in de AI-instellingen.',
  acpOff: 'Schakel deze functie in via de instellingen van de GladOffice-extensie.',
  acpOffDesktop: 'Schakel deze functie hieronder in bij ‘Lokale agenten op deze computer’.',
  acpNoneTicked: 'Vink een agent aan in de instellingen van de GladOffice-extensie.',
  acpNoneTickedDesktop: 'Vink hieronder een agent aan.',
  acpOpenSettings: 'Extensie-instellingen openen',
  acpLocalTitle: 'Lokale agenten op deze computer',
  acpSwitch: 'GladOffice toestaan lokale AI-agenten te gebruiken',
  acpNoticeLead:
    'Als je deze functie inschakelt, kunnen GladOffice-pagina’s op deze computer de AI-agenten starten die je hieronder aanvinkt. Die agenten gebruiken je account en abonnement om je documenten te bewerken.',
  acpNoticeTrust:
    'Je moet gladoffice.com vertrouwen. De code op die site kan aangevinkte agenten starten en namens jou reageren op hun verzoeken om toestemming.',
  acpNoticeTerms:
    'Controleer voordat je een agent gebruikt of de voorwaarden van de aanbieder toestaan dat een app van derden je abonnement op deze manier gebruikt. Sommige aanbieders verbieden dit. Zo kun je Claude-abonnementen van Anthropic hier niet gebruiken.',
  acpNoticeResponsible:
    'Je bent zelf verantwoordelijk voor de gevolgen als je de voorwaarden van een aanbieder schendt. Je account kan bijvoorbeeld worden beperkt of gesloten.',
  acpNoticeTurnOff: 'Schakel deze functie uit als je die niet nodig hebt.',
  acpUnderstand: 'Ik begrijp het',
  acpAllowed: 'Agenten die GladOffice mag starten',
  acpSaveFailed: 'De instelling kon niet worden opgeslagen.',
  acpSaved: 'Opgeslagen.',
  acpSaveCancelled: 'Opslaan geannuleerd. Er is niets gewijzigd.',
  copyPromptProvider: 'Prompt naar mijn AI-hulpmiddel kopiëren (via MCP)',
  help_prompt:
    'Van hieruit wordt niets verzonden. Bij elke AI-actie wordt een prompt gekopieerd. Plak de prompt in je eigen AI-tool die met de MCP-server van GladOffice is verbonden. Die tool bewerkt vervolgens het geopende document. Stel de verbinding in met het commando ‘npx gladoffice setup’.',
  problem_offline:
    '‘Volledig offline werken’ staat aan in Instellingen. Er is niets verzonden. Zet deze optie uit om deze provider te gebruiken.',
  acpProblem_offline:
    '‘Volledig offline werken’ staat aan in Instellingen. Daardoor starten lokale agenten niet. Zet deze optie uit om er een te gebruiken.',
  encryptKey: 'De API-sleutel met een wachtwoordzin versleutelen',
  encryptKeyNote:
    'De sleutel wordt versleuteld opgeslagen en de app vraagt één keer per pagina om de wachtwoordzin, vóór het eerste verzoek. Een vergeten wachtwoordzin kun je niet herstellen: kies ‘Sleutel vergeten’ en voer de sleutel opnieuw in.',
  passphrase: 'Wachtwoordzin',
  passphraseConfirm: 'Wachtwoordzin bevestigen',
  passphraseKeep: 'Laat dit veld leeg om de huidige wachtwoordzin te behouden',
  error_passphrase: 'Voer in beide velden dezelfde wachtwoordzin in.',
  error_locked:
    'De sleutel is nog vergrendeld. Voer de bijbehorende wachtwoordzin in om deze instellingen te wijzigen.',
  unlockTitle: 'API-sleutel ontgrendelen',
  unlockText: 'Voer de wachtwoordzin in waarmee je API-sleutel in deze browser is versleuteld.',
  unlockWrong: 'De wachtwoordzin is onjuist.',
  unlockButton: 'Ontgrendelen',
  unlockCancel: 'Annuleren',
  problem_quota:
    'Het account bij deze aanbieder heeft geen saldo of quotum meer. Controleer je abonnement en saldo bij de aanbieder.',
} satisfies AiPanelStrings
