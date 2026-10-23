// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI-provider en lokale sleutelinstellingen',
  byokTitle: 'Gebruik je eigen sleutel',
  byokNote:
    'GladOffice heeft geen AI-server, account of tegoed. Alleen een klik op Verzenden neemt contact op met de gekozen provider en kan API-kosten veroorzaken.',
  provider: 'Provider',
  customProvider: 'Aangepast, OpenAI-compatibel',
  customBaseUrl: 'Basis-URL van aangepaste API',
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
  savedRemembered: 'Opgeslagen in deze browser. Er is geen netwerkverzoek gedaan.',
  savedSession: 'Klaar voor deze sessie. Er is geen netwerkverzoek gedaan.',
  sessionNotStored:
    'Klaar voor deze sessie. De nieuwe sleutel is niet opgeslagen, maar een eerder opgeslagen sleutel kan in de browseropslag achterblijven en na opnieuw laden terugkomen. Wis de gegevens van deze site in de browserinstellingen om hem te verwijderen.',
  saveFailed: 'Instellingen konden niet worden opgeslagen.',
  forgotten: 'De sleutel is gewist.',
  forgetPartial:
    'De sleutel is uitgeschakeld voor deze pagina, maar een eerder opgeslagen sleutel kan in de browseropslag achterblijven. Wis de gegevens van deze site in de browserinstellingen om hem te verwijderen.',
  forgetFailed:
    'De browseropslag kon niet worden gewist. Wis de gegevens van deze site in de browserinstellingen.',
  help_anthropic:
    'Directe verzoeken bevatten de door Anthropic vereiste header direct-browser-access. Je sleutel en gekozen tekst gaan alleen naar api.anthropic.com.',
  help_openai:
    'Directe verzoeken gaan naar api.openai.com. OpenAI raadt aan sleutels op de server te houden; je eigen sleutel in een browser is zichtbaar voor scripts en extensies. CORS-ondersteuning kan per endpoint of account verschillen.',
  help_gemini:
    'Directe verzoeken gaan naar generativelanguage.googleapis.com, met de sleutel in een header en nooit in de URL. Google raadt aan productiesleutels op de server te houden.',
  help_custom:
    'Gebruik een endpoint dat je vertrouwt. Het moet POST /chat/completions ondersteunen en OPTIONS-preflightverzoeken die je oorsprong, Content-Type en Authorization toestaan. GladOffice kan CORS niet omzeilen. HTTP is alleen toegestaan voor localhost of 127.0.0.1, afhankelijk van de lokale netwerkrechten van de browser.',
  error_provider: 'Kies een ondersteunde AI-provider.',
  error_key: 'Voer je eigen API-sleutel in.',
  error_model: 'Voer een model-ID van je provider in.',
  error_modelSpaces: 'Een model-ID mag geen spaties bevatten.',
  error_baseUrl: 'Voer de volledige basis-URL van de aangepaste API in.',
  error_ipv6:
    'Gebruik voor lokale HTTP-endpoints http://localhost of http://127.0.0.1. HTTP via IPv6 wordt geblokkeerd door het beveiligingsbeleid van de browser.',
  error_https: 'Aangepaste endpoints moeten HTTPS gebruiken (of HTTP op localhost).',
  error_endpointParts: 'Het endpoint mag geen inloggegevens, queryparameters of fragment bevatten.',
  decisionsTitle: 'Beslissingen',
  decisionsNote:
    'Sommige stappen vragen om een keuze in plaats van tekst, bijvoorbeeld welke indeling past. Je chatmodel handelt deze af, tenzij je Jev, een beslismodel, via OpenRouter kiest.',
  decisionsChatModel: 'Het chatmodel gebruiken',
  decisionsJev: 'Jev via OpenRouter',
  openRouterKey: 'OpenRouter-API-sleutel',
  help_jev:
    'Verzoeken om een beslissing gaan dan met deze sleutel naar openrouter.ai, alleen wanneer een stap een beslissing nodig heeft. De bovenstaande instelling voor het onthouden van sleutels geldt ook voor deze sleutel.',
  error_decisionsKey: 'Voer je OpenRouter-API-sleutel voor Jev in.',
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
  error_decisionsKeyRejected:
    'OpenRouter heeft de sleutel voor Jev-beslissingen geweigerd. Controleer de sleutel in de AI-instellingen.',
  rememberDesktop: 'Mijn sleutels onthouden in de sleutelhanger van het systeem',
  rememberNoteDesktop:
    'Uit: alleen in het geheugen, gewist zodra GladOffice sluit of dit venster opnieuw laadt. Aan: opgeslagen in de sleutelhanger van het systeem (Keychain op macOS, Referentiebeheer op Windows, Secret Service op Linux) totdat je hem vergeet. Gebruik nooit een gedeelde sleutel.',
  storageUnavailableDesktop:
    'De sleutelhanger van het systeem is niet beschikbaar. Sleutels kunnen nog in het geheugen worden gebruikt.',
  savedRememberedDesktop:
    'Opgeslagen in de sleutelhanger van het systeem. Er is geen netwerkverzoek gedaan.',
  sessionNotStoredDesktop:
    'Klaar voor deze sessie. De nieuwe sleutel is niet opgeslagen, maar een eerder opgeslagen sleutel kan in de sleutelhanger van het systeem achterblijven en na een herstart terugkomen. Verwijder het GladOffice-item in je sleutelhanger-app om hem te wissen.',
  forgetPartialDesktop:
    'De sleutel is uitgeschakeld in dit venster, maar een eerder opgeslagen sleutel kan in de sleutelhanger van het systeem achterblijven. Verwijder het GladOffice-item in je sleutelhanger-app om hem te wissen.',
  forgetFailedDesktop:
    'De sleutelhanger van het systeem kon niet worden gewist. Verwijder het GladOffice-item in je sleutelhanger-app.',
  help_customDesktop:
    'Gebruik een endpoint dat je vertrouwt. Het moet POST /chat/completions ondersteunen. De desktop-app verstuurt verzoeken zelf, dus CORS is niet van toepassing. HTTP is alleen toegestaan voor localhost of 127.0.0.1.',
  decisionsNoteDesktop:
    'Sommige stappen vragen om een keuze in plaats van tekst, bijvoorbeeld welke indeling past. Je chatmodel handelt deze af, tenzij je Jev, een beslismodel, via OpenRouter of TypeSafe kiest.',
  decisionsJevTypeSafe: 'Jev via TypeSafe',
  typeSafeKey: 'TypeSafe-API-sleutel',
  help_jevTypeSafe:
    'Verzoeken om een beslissing gaan dan met deze sleutel naar api.typesafe.ai, alleen wanneer een stap een beslissing nodig heeft. De bovenstaande instelling voor het onthouden van sleutels geldt ook voor deze sleutel.',
  error_decisionsKeyTypeSafe: 'Voer je TypeSafe-API-sleutel voor Jev in.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe heeft de sleutel voor Jev-beslissingen geweigerd. Controleer de sleutel in de AI-instellingen.',
  instructionsNoteApp:
    'Vaste instructies die de AI volgt in één editor, zoals getalnotaties of merkregels. Ze worden in GladOffice op dit apparaat opgeslagen en met elk verzoek vanuit die editor meegestuurd.',
  instructionsSavedApp: 'Opgeslagen op dit apparaat.',
  rememberMobile: 'Mijn sleutels onthouden op dit apparaat',
  rememberNoteMobile:
    'Uit: alleen in het geheugen, gewist zodra GladOffice sluit. Aan: opgeslagen in de beveiligde opslag van dit apparaat (Android Keystore of iOS Keychain) totdat je hem vergeet. Gebruik nooit een gedeelde sleutel.',
  storageUnavailableMobile:
    'De beveiligde opslag van dit apparaat is niet beschikbaar. Sleutels kunnen nog in het geheugen worden gebruikt.',
  savedRememberedMobile:
    'Opgeslagen in de beveiligde opslag van dit apparaat. Er is geen netwerkverzoek gedaan.',
  sessionNotStoredMobile:
    'Klaar voor deze sessie. De nieuwe sleutel is niet opgeslagen, maar een eerder opgeslagen sleutel kan op dit apparaat achterblijven en na een herstart terugkomen. Wis de opslag van GladOffice in de instellingen van je apparaat om hem te verwijderen.',
  forgetPartialMobile:
    'De sleutel is voorlopig uitgeschakeld, maar een eerder opgeslagen sleutel kan op dit apparaat achterblijven. Wis de opslag van GladOffice in de instellingen van je apparaat om hem te verwijderen.',
  forgetFailedMobile:
    'De beveiligde opslag van dit apparaat kon niet worden gewist. Wis de opslag van GladOffice in de instellingen van je apparaat.',
  help_customMobile:
    'Gebruik een endpoint dat je vertrouwt. Het moet POST /chat/completions ondersteunen. De app verstuurt verzoeken zelf, dus CORS is niet van toepassing. HTTP is alleen toegestaan voor localhost of 127.0.0.1.',
} satisfies AiPanelStrings
