<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Een browserkantoorsuite die lokaal werken vooropstelt, voor documenten, spreadsheets, presentaties, PDF, Markdown en HTML. De startpagina opent direct de werkomgeving. Er is geen account, applicatieserver, reclame of analyse nodig. AI is optioneel en gebruikt een sleutel die je rechtstreeks bij je gekozen aanbieder inzet.

Gebaseerd op GenOffice van Mainfunc, Inc., onder Apache-2.0. De oorspronkelijke geschiedenis blijft bewaard via de remote `upstream`; zie UPSTREAM.md voor de exacte uitgangsversie.

## Ontwikkelomgeving inrichten

Voor een snelle kloon haalt `git clone --filter=blob:none https://github.com/gladoffice/gladoffice` de bestanden van oudere commits pas op wanneer een opdracht ze nodig heeft.

Voer na het klonen, en opnieuw na elke pull, beide opdrachten uit vanuit de hoofdmap van de repository:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git bevat de sjabloonafbeeldingen en gehoste lettertypen niet (packs.json koppelt ze aan pakketten in de `assets-*`-releases van de repository [gladoffice/assets](https://github.com/gladoffice/assets)), dus `bun install` alleen laat ze ontbreken en de build stopt met een foutmelding. Het eerste ophalen downloadt ongeveer 8,5 GB; andere klonen en worktrees op dezelfde machine hergebruiken de gedownloade pakketten. Daarna start `bun run dev` de ontwikkelserver.

## Bouwen op Ubuntu

Gebruik Node 22.12+ (24 aanbevolen), Bun 1.4+, Rust stable, het wasm32-doelplatform en wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

De statische website wordt gegenereerd in `dist/`. Serveer deze via een HTTP-server; index.html als bestand openen biedt niet de benodigde module- en serviceworker-API's. Productie vereist HTTPS. Zie apps/web/STATIC-HOSTING.md voor de configuratie van cache, MIME-typen en headers. Binnen deze projecttaak is geen website uitgerold.

## Bestanden en privacy

Open lokale bestanden of sleep ze naar de suite. Waar ondersteund wordt de File System Access API van de browser gebruikt; Firefox/Safari vallen terug op bestandsselectie en expliciet downloaden. Recente documenten, instellingen en herstelmomentopnamen worden lokaal in de browser opgeslagen in IndexedDB. Browseropslag kan worden gewist of door een quotum worden beperkt, dus bewaar gedownloade kopieën van belangrijke documenten. Offlinegebruik vereist dat de benodigde bestanden eerder zijn geladen en gecachet; wanneer je een editor voor het eerst opent, zijn de bijbehorende bestanden nodig.

AI-sleutels blijven standaard alleen in het geheugen en kunnen op uitdrukkelijk verzoek lokaal worden onthouden. Ze worden nooit naar een GladOffice-server gestuurd. De geselecteerde aanbieder ontvangt de inhoud die je verstuurt en kan kosten rekenen voor API-gebruik. CORS-beleid van de browser of aanbieder kan sommige aangepaste eindpunten blokkeren. Stel je sleutel niet bloot op een onbetrouwbare host.

## Verificatie en beperkingen

Dit is een lopende portering, zonder garantie van volledige gelijkwaardigheid in de browser. Lees docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md en het web-README van elke editor voor metingen en expliciet niet-ondersteunde native functies. Het definitieve overdrachtsrapport onderscheidt geslaagde, mislukte en niet-uitgevoerde controles. Bestaande native broncode en tests kunnen ter vergelijking bewaard blijven buiten de afgedwongen browser-buildgraaf; Electron, de native CLI, updateservices en enterprise-code zijn geen webafhankelijkheden.

    bun run check:web
    bun run test:e2e:web

De door Playwright ondersteunde browsers en de Linux-systeemafhankelijkheden moeten op de testmachine zijn geïnstalleerd. Voer `bunx playwright install --with-deps chromium firefox webkit` uit vóór de testsuite voor de drie browsers. Beschouw een ontbrekende browser niet als een geslaagde test.

## Licenties

De code van GladOffice, inclusief de van upstream afgeleide broncode, valt onder de licentie Apache-2.0 (LICENSE), en gewijzigde upstream-bestanden zijn gemarkeerd. Sjablonen (`packages/templates`) vallen onder MIT; afbeeldingen en partituren uit de muziekbibliotheek vallen onder CC0-1.0; teksten die alleen op de websites staan, vallen onder CC BY-SA 4.0, en prompts die beschikbaar zijn om te kopiëren, vallen onder CC0-1.0. Lettertypen, bibliotheken en meegeleverde code van derden behouden hun eigen auteursrechten en licenties. NOTICE.md en gegenereerde kennisgevingen over derden worden met de statische distributie meegeleverd. De enterprise-map `ee/` is verwijderd. Wettelijke naamsvermeldingen en de exacte upstream-herkomst blijven behouden, ook wanneer ze het oorspronkelijke project noemen.
