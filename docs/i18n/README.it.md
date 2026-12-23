<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Una suite per ufficio nel browser che privilegia il lavoro locale, per documenti, fogli di calcolo, presentazioni, PDF, Markdown e HTML. La pagina iniziale apre direttamente l'ambiente di lavoro. Non sono richiesti account, server applicativi, pubblicità o strumenti di analisi. L'AI è facoltativa e usa una chiave che fornisci direttamente al provider scelto.

Basata su GenOffice di Mainfunc, Inc., con licenza Apache-2.0. La cronologia originale è conservata tramite il remoto `upstream`; consulta UPSTREAM.md per la versione di riferimento esatta.

## Preparazione per lo sviluppo

Per un clone veloce, `git clone --filter=blob:none https://github.com/gladoffice/gladoffice` recupera i file dei commit meno recenti solo quando un comando ne ha bisogno.

Dopo la clonazione, e di nuovo dopo ogni pull, esegui entrambi i comandi dalla radice del repository:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git non contiene le immagini dei modelli né i font ospitati (packs.json li vincola ai pacchetti delle release `assets-*` del repository [gladoffice/assets](https://github.com/gladoffice/assets)), quindi con il solo `bun install` mancano e la compilazione si interrompe con un errore. Il primo recupero scarica circa 8,5 GB; gli altri cloni e worktree sulla stessa macchina riutilizzano i pacchetti scaricati. Poi `bun run dev` avvia il server di sviluppo.

## Compilazione su Ubuntu

Usa Node 22.15+ (24 consigliato), Bun 1.4+, Rust stable, il target wasm32 e wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

Il sito statico viene generato in `dist/`. Servilo tramite un server HTTP; aprire index.html come file non rende disponibili le API necessarie per moduli e service worker. La produzione richiede HTTPS. Consulta apps/web/STATIC-HOSTING.md per la configurazione di cache, tipi MIME e header. Nell'ambito di questa attività del progetto non è stato pubblicato alcun sito web.

## File e privacy

Apri i file locali o trascinali nella suite. Viene usata l'API File System Access del browser dove supportata; Firefox/Safari ricorrono alla selezione dei file e al download esplicito. Documenti recenti, impostazioni e istantanee di recupero usano IndexedDB locale al browser. Lo spazio di archiviazione del browser può essere cancellato o limitato da una quota, quindi conserva copie scaricate dei documenti importanti. L'uso offline richiede che le risorse siano state caricate e memorizzate nella cache in precedenza; aprire un editor per la prima volta richiede le sue risorse.

Per impostazione predefinita, le chiavi AI restano solo in memoria e possono essere ricordate localmente su scelta esplicita. Non vengono mai inviate a un server GladOffice. Il provider selezionato riceve i contenuti che invii e può addebitare l'uso dell'API. Le politiche CORS del browser o del provider possono impedire l'uso di alcuni endpoint personalizzati. Non esporre la tua chiave su un host non affidabile.

## Verifica e limitazioni

Si tratta di un porting in corso, senza garanzia di piena equivalenza nel browser. Leggi docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md e il README web di ciascun editor per le misurazioni e le funzionalità native esplicitamente non supportate. Il rapporto finale di consegna distingue le verifiche superate, fallite e non eseguite. Il codice sorgente e i test nativi esistenti possono rimanere per confronto al di fuori del grafo di compilazione obbligatorio del browser; Electron, la CLI nativa, i servizi di aggiornamento e il codice enterprise non sono dipendenze web.

    bun run check:web
    bun run test:e2e:web

I browser supportati da Playwright e le dipendenze di sistema Linux devono essere installati sulla macchina di test. Esegui `bunx playwright install --with-deps chromium firefox webkit` prima della suite per i tre browser. Non considerare l'assenza di un browser come un test superato.

## Licenze

Il codice di GladOffice, compreso il codice sorgente derivato dal progetto upstream, è distribuito con licenza Apache-2.0 (LICENSE), e i file upstream modificati sono contrassegnati. I modelli (`packages/templates`) sono rilasciati con licenza MIT; le immagini e gli spartiti della raccolta musicale con licenza CC0-1.0; i testi che compaiono solo sui siti web con licenza CC BY-SA 4.0, e i prompt disponibili per la copia con licenza CC0-1.0. Font, librerie e copie integrate di codice di terze parti conservano i propri diritti d'autore e licenze. NOTICE.md e gli avvisi di terze parti generati accompagnano la distribuzione statica. La directory enterprise `ee/` è rimossa. Le attribuzioni legali e la provenienza upstream esatta sono conservate anche quando citano il progetto originale.
