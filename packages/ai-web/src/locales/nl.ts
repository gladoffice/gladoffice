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
  askNote:
    'Antwoorden zijn suggesties. Controleer ze voordat je ze gebruikt. Dit paneel bewerkt documenten niet automatisch.',
  conversation: 'AI-gesprek',
  yourMessage: 'Je bericht',
  promptPlaceholder: 'Schrijf een verzoek of plak de tekst waarbij je hulp wilt',
  includeContext: 'Tekst van het huidige document meesturen met dit verzoek',
  send: 'Naar provider verzenden',
  stop: 'Stoppen',
  storageUnavailable:
    'Browseropslag is niet beschikbaar. Sleutels kunnen nog in het geheugen worden gebruikt waar dat is toegestaan.',
  savedRemembered: 'Opgeslagen in deze browser. Er is geen netwerkverzoek gedaan.',
  savedSession: 'Klaar voor deze sessie. Er is geen netwerkverzoek gedaan.',
  sessionNotStored:
    'Klaar voor deze sessie. De nieuwe sleutel is niet opgeslagen, maar een eerder opgeslagen sleutel kan in de browseropslag achterblijven en na opnieuw laden terugkomen. Wis de gegevens van deze site in de browserinstellingen om hem te verwijderen.',
  saveFailed: 'Instellingen konden niet worden opgeslagen.',
  forgotten: 'De sleutel en dit gesprek zijn gewist.',
  forgetPartial:
    'De sleutel is uitgeschakeld voor deze pagina, maar een eerder opgeslagen sleutel kan in de browseropslag achterblijven. Wis de gegevens van deze site in de browserinstellingen om hem te verwijderen.',
  forgetFailed:
    'De browseropslag kon niet worden gewist. Wis de gegevens van deze site in de browserinstellingen.',
  chooseProviderFirst: 'Kies eerst een provider en pas hierboven je sleutelinstellingen toe.',
  waitingFor: 'Wachten op {provider}…',
  you: 'Jij',
  ai: 'AI',
  noText: 'Er is geen tekst teruggegeven.',
  maxTokens: 'De provider stopte bij de limiet voor uitvoertokens.',
  requestFailed: 'Het AI-verzoek is mislukt.',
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
} satisfies AiPanelStrings
