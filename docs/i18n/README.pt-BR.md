<!-- SPDX-License-Identifier: Apache-2.0; Modified by GladOffice: browser adaptation and branding. -->

# GladOffice

Uma suíte de escritório no navegador que prioriza o trabalho local, para documentos, planilhas, apresentações, PDF, Markdown e HTML. A página inicial abre diretamente o ambiente de trabalho. Não é necessário ter conta, servidor de aplicativos, publicidade ou ferramentas de análise. A AI é opcional e usa uma chave que você fornece diretamente ao provedor escolhido.

Baseada no GenOffice da Mainfunc, Inc., sob Apache-2.0. O histórico original é preservado por meio do remoto `upstream`; consulte UPSTREAM.md para conhecer a versão de referência exata.

## Compilar no Ubuntu

Use Node 22.12+ (24 recomendado), Bun 1.4+, Rust estável, o destino wasm32 e wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

O site estático é gerado em `dist/`. Sirva-o por um servidor HTTP; abrir index.html como arquivo não fornece as APIs de módulos e service workers necessárias. A produção exige HTTPS. Consulte apps/web/STATIC-HOSTING.md para configurar cache, tipos MIME e cabeçalhos. Nenhum site foi publicado como parte desta tarefa do projeto.

## Arquivos e privacidade

Abra arquivos locais ou arraste-os para a suíte. A API File System Access do navegador é usada quando há suporte; Firefox/Safari recorrem à seleção de arquivos e ao download explícito. Documentos recentes, configurações e instantâneos de recuperação usam IndexedDB local ao navegador. O armazenamento do navegador pode ser apagado ou limitado por uma cota, então mantenha cópias baixadas dos documentos importantes. O uso offline exige que os recursos tenham sido carregados e armazenados em cache anteriormente; abrir um editor pela primeira vez exige seus recursos.

Por padrão, as chaves de AI ficam apenas na memória e podem ser lembradas localmente por escolha explícita. Elas nunca são enviadas a um servidor GladOffice. O provedor selecionado recebe o conteúdo que você envia e pode cobrar pelo uso da API. As políticas CORS do navegador ou do provedor podem impedir o uso de alguns endpoints personalizados. Não exponha sua chave em uma hospedagem não confiável.

## Verificação e limitações

Esta é uma adaptação em andamento, sem garantia de equivalência completa no navegador. Leia docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md e o README web de cada editor para consultar as medições e os recursos nativos explicitamente não suportados. O relatório final de entrega diferencia verificações aprovadas, reprovadas e não executadas. O código-fonte e os testes nativos existentes podem ser mantidos para comparação fora do grafo de compilação obrigatório do navegador; Electron, a CLI nativa, os serviços de atualização e o código empresarial não são dependências web.

    bun run check:web
    bun run test:e2e:web

Os navegadores suportados pelo Playwright e as dependências de sistema Linux devem estar instalados na máquina de testes. Execute `bunx playwright install --with-deps chromium firefox webkit` antes da suíte para os três navegadores. Não considere a ausência de um navegador como um teste aprovado.

## Licenciamento

O código derivado do projeto original permanece sob Apache-2.0 (LICENSE-APACHE), e os arquivos originais alterados são identificados. O novo código original do GladOffice usa Apache-2.0 (LICENSE-APACHE). Fontes, bibliotecas e cópias incorporadas de código de terceiros mantêm seus próprios direitos autorais e licenças. NOTICE e os avisos de terceiros gerados acompanham a distribuição estática. O diretório empresarial `ee/` foi removido. As atribuições legais e a procedência exata do projeto original são preservadas mesmo quando mencionam seu nome.
