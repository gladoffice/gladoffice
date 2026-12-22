<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Kancelářský balík v prohlížeči, který upřednostňuje místní práci, pro dokumenty, tabulky, prezentace, PDF, Markdown a HTML. Úvodní stránka otevírá přímo pracovní prostředí. Není vyžadován účet, aplikační server, reklama ani analytické nástroje. AI je volitelná a používá klíč, který poskytnete přímo zvolenému poskytovateli.

Vychází z GenOffice od Mainfunc, Inc., pod licencí Apache-2.0. Původní historie je zachována prostřednictvím vzdáleného repozitáře `upstream`; přesnou výchozí verzi najdete v UPSTREAM.md.

## Příprava prostředí pro vývoj

Pro rychlý klon použijte `git clone --filter=blob:none https://github.com/gladoffice/gladoffice`; soubory starších commitů se stáhnou, až když je některý příkaz potřebuje.

Po naklonování a znovu po každém stažení změn (pull) spusťte oba příkazy z kořenového adresáře repozitáře:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git neobsahuje obrázky šablon ani hostovaná písma (packs.json je připíná k balíčkům ve vydáních `assets-*` repozitáře [gladoffice/assets](https://github.com/gladoffice/assets)), takže samotné `bun install` je nechá chybět a sestavení skončí chybou. První stažení si vyžádá zhruba 8,5 GB; ostatní klony a worktrees na stejném počítači využijí již stažené balíčky. Poté `bun run dev` spustí vývojový server.

## Sestavení na Ubuntu

Použijte Node 22.12+ (doporučeno 24), Bun 1.4+, stabilní Rust, cíl wasm32 a wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

Statický web se vytvoří v `dist/`. Zpřístupněte jej přes HTTP server; otevření index.html jako souboru neposkytuje potřebná API modulů a service workerů. Produkční provoz vyžaduje HTTPS. Nastavení mezipaměti, MIME typů a hlaviček najdete v apps/web/STATIC-HOSTING.md. V rámci tohoto projektového úkolu nebyl nasazen žádný web.

## Soubory a soukromí

Otevřete místní soubory nebo je přetáhněte do balíku. Pokud je podporováno, používá se API File System Access prohlížeče; Firefox/Safari využívají výběr souborů a výslovné stažení. Nedávné dokumenty, nastavení a snímky pro obnovení se ukládají místně v prohlížeči do IndexedDB. Úložiště prohlížeče může být vymazáno nebo omezeno kvótou, proto si uchovávejte stažené kopie důležitých dokumentů. Použití offline vyžaduje, aby se prostředky již dříve načetly a uložily do mezipaměti; první otevření editoru vyžaduje jeho prostředky.

Klíče AI se standardně uchovávají pouze v paměti a na základě výslovné volby je lze zapamatovat místně. Nikdy se neposílají na server GladOffice. Vybraný poskytovatel obdrží obsah, který odešlete, a může účtovat použití API. Zásady CORS prohlížeče nebo poskytovatele mohou znemožnit použití některých vlastních koncových bodů. Nevystavujte svůj klíč na nedůvěryhodném hostiteli.

## Ověření a omezení

Jde o probíhající portování, nikoli o záruku úplné funkční shody v prohlížeči. Měření a výslovně nepodporované nativní funkce najdete v docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md a ve webovém README každého editoru. Závěrečná předávací zpráva rozlišuje úspěšné, neúspěšné a neprovedené kontroly. Stávající nativní zdrojový kód a testy mohou zůstat pro srovnání mimo závazný graf sestavení pro prohlížeč; Electron, nativní CLI, aktualizační služby a podnikový kód nejsou webovými závislostmi.

    bun run check:web
    bun run test:e2e:web

Na testovacím počítači musí být nainstalovány prohlížeče podporované Playwrightem a systémové závislosti Linuxu. Před sadou testů pro všechny tři prohlížeče spusťte `bunx playwright install --with-deps chromium firefox webkit`. Chybějící prohlížeč nepovažujte za úspěšný test.

## Licence

Kód GladOffice včetně zdrojového kódu odvozeného z upstreamu je pod licencí Apache-2.0 (LICENSE) a změněné upstream soubory jsou označeny. Šablony (`packages/templates`) jsou pod licencí MIT; obrázky a partitury z hudební knihovny jsou pod licencí CC0-1.0; texty, které se objevují pouze na webech, jsou pod licencí CC BY-SA 4.0 a prompty dostupné ke zkopírování jsou pod licencí CC0-1.0. Písma, knihovny a přibalený kód třetích stran si zachovávají vlastní autorská práva a licence. NOTICE.md a vygenerovaná oznámení třetích stran jsou součástí statické distribuce. Podnikový adresář `ee/` je odstraněn. Právní údaje o autorství a přesný původ z upstreamu zůstávají zachovány, i když uvádějí název původního projektu.
