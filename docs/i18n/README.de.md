<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Eine lokal ausgerichtete Office-Suite im Browser für Dokumente, Tabellen, Präsentationen, PDF, Markdown und HTML. Die Startseite führt direkt in die Arbeitsumgebung. Es sind weder ein Konto noch ein Anwendungsserver, Werbung oder Analysewerkzeuge erforderlich. AI ist optional und verwendet einen Schlüssel, den Sie direkt bei Ihrem gewählten Anbieter einsetzen.

Basiert auf GenOffice von Mainfunc, Inc., unter Apache-2.0. Der ursprüngliche Verlauf bleibt über das Remote `upstream` erhalten; die genaue Ausgangsversion steht in UPSTREAM.md.

## Für die Entwicklung einrichten

Für einen schnellen Klon holt `git clone --filter=blob:none https://github.com/gladoffice/gladoffice` die Dateien älterer Commits erst ab, wenn ein Befehl sie braucht.

Führen Sie nach dem Klonen und erneut nach jedem Pull beide Befehle im Stammverzeichnis des Repositorys aus:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git enthält die Vorlagenbilder und die gehosteten Schriften nicht (packs.json bindet sie an Pakete der `assets-*`-Releases des Repositorys [gladoffice/assets](https://github.com/gladoffice/assets)); `bun install` allein lässt sie deshalb fehlen, und der Build bricht mit einem Fehler ab. Der erste Abruf lädt etwa 8,5 GB herunter; weitere Klone und Worktrees auf demselben Rechner verwenden die heruntergeladenen Pakete wieder. Anschließend startet `bun run dev` den Entwicklungsserver.

## Unter Ubuntu bauen

Verwenden Sie Node 22.15+ (24 empfohlen), Bun 1.4+, Rust stable, das wasm32-Ziel und wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

Die statische Website wird in `dist/` ausgegeben. Stellen Sie sie über einen HTTP-Server bereit; das Öffnen von index.html als Datei bietet nicht die erforderlichen Modul- und Service-Worker-APIs. Für den Produktionsbetrieb ist HTTPS erforderlich. Die Konfiguration von Cache, MIME-Typen und Headern ist in apps/web/STATIC-HOSTING.md beschrieben. Im Rahmen dieser Projektaufgabe wurde keine Website bereitgestellt.

## Dateien und Datenschutz

Öffnen Sie lokale Dateien oder ziehen Sie sie in die Suite. Wo unterstützt, wird die File System Access API des Browsers verwendet; Firefox/Safari greifen auf Dateiauswahl und ausdrücklichen Download zurück. Zuletzt verwendete Dokumente, Einstellungen und Wiederherstellungsstände werden browserlokal in IndexedDB gespeichert. Browserspeicher kann gelöscht oder durch ein Kontingent begrenzt werden; bewahren Sie deshalb heruntergeladene Kopien wichtiger Dokumente auf. Die Offline-Nutzung setzt voraus, dass die Ressourcen bereits geladen und zwischengespeichert wurden; beim ersten Öffnen eines Editors werden dessen Ressourcen benötigt.

AI-Schlüssel bleiben standardmäßig ausschließlich im Arbeitsspeicher und können auf ausdrücklichen Wunsch lokal gespeichert werden. Sie werden nie an einen GladOffice-Server gesendet. Der ausgewählte Anbieter erhält die von Ihnen übermittelten Inhalte und kann die API-Nutzung berechnen. CORS-Richtlinien des Browsers oder Anbieters können bestimmte benutzerdefinierte Endpunkte verhindern. Geben Sie Ihren Schlüssel auf einem nicht vertrauenswürdigen Host nicht preis.

## Überprüfung und Einschränkungen

Dies ist eine laufende Portierung, keine Zusicherung vollständiger Funktionsgleichheit im Browser. Messwerte und ausdrücklich nicht unterstützte native Funktionen finden Sie in docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md und im Web-README jedes Editors. Der abschließende Übergabebericht unterscheidet bestandene, fehlgeschlagene und nicht ausgeführte Prüfungen. Bestehender nativer Quellcode und native Tests können zum Vergleich außerhalb des verbindlichen Browser-Build-Graphen erhalten bleiben; Electron, die native CLI, Aktualisierungsdienste und Enterprise-Code sind keine Web-Abhängigkeiten.

    bun run check:web
    bun run test:e2e:web

Die von Playwright unterstützten Browser und die Linux-Systemabhängigkeiten müssen auf dem Testrechner installiert sein. Führen Sie `bunx playwright install --with-deps chromium firefox webkit` vor der Testsuite für alle drei Browser aus. Ein fehlender Browser bedeutet keinen bestandenen Test.

## Lizenzierung

Der Code von GladOffice, einschließlich des aus dem Upstream abgeleiteten Quellcodes, steht unter Apache-2.0 (LICENSE); geänderte Upstream-Dateien sind gekennzeichnet. Vorlagen (`packages/templates`) stehen unter MIT; Bilder und Noten aus der Musikbibliothek stehen unter CC0-1.0; Texte, die ausschließlich auf den Websites erscheinen, stehen unter CC BY-SA 4.0, und die zum Kopieren bereitgestellten KI-Anweisungen stehen unter CC0-1.0. Schriftarten, Bibliotheken und eingebundener Code von Drittanbietern behalten ihre jeweiligen Urheberrechte und Lizenzen. NOTICE.md und generierte Drittanbieterhinweise begleiten die statische Distribution. Das Enterprise-Verzeichnis `ee/` wurde entfernt. Rechtliche Zuschreibungen und die genaue Upstream-Herkunft bleiben erhalten, auch wenn sie das ursprüngliche Projekt nennen.
