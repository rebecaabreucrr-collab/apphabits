# Como continuar o app "Minha Rotina"

Guia para quem (pessoa ou IA) for continuar este projeto. Leia inteiro antes de mexer.

## O que é
App pessoal de rotina, hábitos e autocuidado (PWA em português do Brasil), usado no iPhone e no PC.
Roda como **plugin do WordPress** (endereço `seusite/minha-rotina/`), que também faz a sincronização entre aparelhos e a ligação com o Google Agenda.
Sem framework e sem etapa de build: HTML + CSS + JavaScript (módulos ES) puros.

- Repositório: `rebecaabreucrr-collab/apphabits`, ramo de trabalho **`claude/serene-bardeen-0zh7iw`**.
- Versão atual: app `APP_VERSION = 76` (`js/config.js`), cache do service worker `minharotina-v76` (`sw.js`), plugin **1.25.0** (`wordpress/minha-rotina/minha-rotina.php`, em `Version:` e `MR_VERSION`).
- v76 (toque no item, menos botões): Exportar direto (`A.finExport`: Visão geral = PDF com lançamentos, Movimentações = planilha); "Importar extrato" também aceita a planilha do próprio app (`sheetImport`); regra de nomes do extrato foi para Orçamento; Relatório com Ano e Período (`repYear`/`repPer`, inclui Esta semana e Semana passada); Estudo/Inglês: tocar retoma, arrastar edita/exclui; `tapHead` (ui.js) = cabeçalho de cartão clicável; `swipeHint` (drag.js) = dica que some depois do primeiro arrasto. Ela não quer botão que repita o toque no próprio item.

## Como entregar uma mudança (sempre igual)
1. Fazer a mudança e testar (veja "Testes").
2. **Subir as três versões juntas**: `APP_VERSION` +1, `CACHE` do `sw.js` +1, plugin (as duas linhas do PHP). Se arquivo JS novo, incluir na lista `ASSETS` do `sw.js`.
3. Commit em português e push no ramo `claude/serene-bardeen-0zh7iw`.
4. Gerar o zip do plugin: `bash wordpress/build.sh <pasta-de-saída>` → `minha-rotina.zip`. Enviar o zip para a usuária.
5. **Subir direto na Hostinger** (pedido dela em 02/01/2027: toda mudança pronta e testada já vai para o site; só este plugin, nada mais no site). Pelo conector da Hostinger: `hosting_websites_list` dá o domínio; conferir a versão atual com `wordpress_plugins_list-installed`; pedir `hosting_files_generate-upload-url` e passar url, auth_key e rest_auth_key (uma por linha, na entrada padrão) para `wordpress/enviar.sh <zip> https://<domínio>`, que envia só o que mudou, com o PHP por último. Depois conferir a versão instalada e se o site abre. Os ícones sempre parecem diferentes porque a CDN comprime imagens. **Nunca excluir nem desinstalar o plugin: o `uninstall.php` apaga os dados dela.** Antes de subir, guardar o zip da versão que está no ar (dá para gerar pelo commit anterior) para poder voltar.
6. Explicar em português simples o que mudou; no celular: Mais → Atualizar o app agora. Se a Hostinger não estiver ligada na conversa: WordPress → Plugins → Adicionar novo → Enviar plugin → **Substituir o atual**.

Nunca fazer commit de backup com dados pessoais (`*.json` de backup, `includes/backup-inicial.php`, zips) — o `.gitignore` já cobre.

## Estrutura
- `index.html`, `manifest.webmanifest`, `sw.js` (offline, rede primeiro), `css/styles.css` (um arquivo só; cores em variáveis `--c-*`, paleta rosa/roxo/azul, 4 layouts), `icons/`.
- `lib/`: Tesseract.js + PDF.js locais (leitura de fotos/PDF/extratos nas Finanças, grátis, no aparelho).
- `js/app.js`: roteador por hash (`#/hoje`, `#/agenda`…), barra de abas, junta as `routes` de cada tela.
- `js/store.js`: estado único em `localStorage` (`minharotina.v1`), `save()`, `migrate()` (ajustes de versões antigas — adicionar migração aqui quando mudar formato/abas).
- `js/defaults.js`: estado inicial, `TAB_DEFS` (abas possíveis), `CARD_NAMES`/`defaultHome` (cards da tela inicial), frases, ícones por categoria.
- `js/ui.js`: `A` (ações de clique `data-act`), `C` (ações de mudança `data-change`), `sheet()` (janela de baixo), `toast()`, `rerender()`.
- `js/invest.js` (contas) e `js/view-invest.js` (tela): Finanças → Poupança. Dados em `finance.invest`, **nunca** entram em receitas/despesas. Cada depósito é um lote com data própria (IR regressivo, IOF < 30 dias, poupança no aniversário). Mudar taxa vale daqui para frente (`rates` com histórico e `item.past`). Taxas atuais: Banco Central, pela rota REST `/taxas` do plugin.
- Tela **Mais** enxuta: "Outras telas" mostra só o que não está na barra de baixo (não repetir); Configurações = Aparência, Tela Hoje, Barra de baixo, Backup e conta. Em Tela Hoje as opções ficam dentro de cada bloco (`BLOCK_OPTS`). Meta de água: no cartão de água e em Tela Hoje → Água. Skincare, cabelo e produtos se configuram em Cuidados.
- Metas = quadro tipo Trello (`view-goals.js` + arrastar em `js/goal-board.js`): coluna = mês de `g.deadline`, mais Atrasadas, Sem mês e Alcançadas. Capa em `g.cover`: foto reduzida (`data:`, até ~60 mil caracteres, porque vai no localStorage e na sincronização) ou `cor:<nome>`. Conclusão real em `g.doneOn`.
- Extrato (`finance-import.js` + `reviewSheet`): lista enxuta, toque para mudar. Texto do banco fica em `entry.orig`; "do seu jeito" = `finance.rules` (`tipo|ruleKey(orig)` → nome e categoria). `entry.bank` evita repetir ao subir o mesmo extrato; se bater com uma conta a pagar (mesmo valor, até 10 dias), marca essa conta como paga. PDF com senha: pede e não guarda.
- Parcelada: um lançamento por parcela, ligados por `entry.inst = { id, n, of, v, key }` (`makeInstallments` em `finance.js`); as futuras nascem "a pagar" e são marcadas como pagas quando a fatura seguinte chega. Se o banco repete a data da compra, `fixInstallments` leva a parcela para o mês certo.
- `js/back.js`: botão "Voltar" (só essa palavra, sem o nome da aba) no topo de toda tela, menos na página inicial (desenhado pelo `app.js`), com a tela em que ela estava antes. Ao excluir o item da própria tela, sair com `leave()` e não `go()`.
- `js/drag.js`: gestos. Mudar a ordem = `<ul data-sort="nome">` + `<li data-si>` com `dragHandle()` + `S.nome = (el) => lista`; a linha toda arrasta (`holdDrag`: mouse na hora, dedo segurando 0,2 s) e não há pontinhos visíveis, a pedido dela; deslizar a linha = `.swipe` com `.sw-body` e `swipeActs()` (abre para os dois lados, ao segurar o dedo e com o mouse em qualquer direção). Não usar setas ↑↓ (a usuária pediu para tirar). A Rotina do dia fica sempre na página inicial.
- Telas limpas (v74): usar `pick()` (caixinha com menu) e `fold()` (parte recolhida, lembra se está aberta), de `js/ui.js`. Não repetir botões: um por ação em cada tela.
- Aparência: `js/look.js` (`settings.look = {main, accent, bg}` ou `null` = visual original de `settings.layout`; `font`, `size`). As cores viram variáveis CSS com contraste calculado. Letras em `fonts/` (licença OFL). Tamanho: no CSS sempre `calc(Npx * var(--fs, 1))`.
- "Cuidados" não existe mais: são as telas/abas `skincare` e `cabelo` (`#/cuidados` abre Skincare). `#/produtos?c=skincare|cabelo`.
- Tela Hoje: blocos em `DASH` (`defaults.js`), desenhados em `blocks` (`view-today.js`). Bloco novo entra desligado pela `migrate()`.
- Finanças: Ano/Período (`periodMonths`), extrato só em Movimentações, sem metas. `finance-export.js` (planilha ida e volta) e `pdf.js` (PDF feito à mão). Poupança: um botão "+ Lançar" e um formulário só (ela não quis abas dentro); resgatar fica dentro do investimento.
- Pausas: `streaks.pauses[dia]` = motivo escrito por ela.
- `js/icons.js`: **todo emoji vira ícone de contorno** (mapa `EMOJI` → desenho em `P`). Emoji novo precisa entrar no mapa, senão aparece colorido (a usuária não quer emoji colorido).
- `js/sync.js`: sincroniza celular e PC pelo WordPress (REST `/minha-rotina/v1/dados`, vence a mudança mais recente; recarrega a página se a chave de segurança do WP vencer).
- Telas: `view-today.js` (Hoje: saudação, quadrados, cards, rotina do dia com Checklist, Editar/Adicionar), `view-care.js` (treino, skincare, cabelo), `view-reading.js` (leitura + caderno + pomodoro), `view-study.js` (estudo e inglês + pomodoro), `view-cycle.js`/`cycle.js` (ciclo menstrual, previsão e atraso), `view-meds.js` (remédios), `view-finance.js`/`finance.js`/`finance-import.js` (finanças, leitor de fotos/arquivos, regra de nomes no extrato), `view-goals.js` (metas + desafio de 20 dias), `view-sleep.js` (sono), `view-streaks.js` (sequências, dentro do Relatório), `view-report.js` (relatório), `view-agenda.js` (agenda), `view-diet.js`/`foods.js` (dieta), `view-more.js` (menu Mais, abas, tela inicial, backup, rotina fixa, treinos).

## Plugin do WordPress (`wordpress/minha-rotina/`)
- `minha-rotina.php`: serve o app em `/minha-rotina/` só para quem está logado; manifesto e service worker próprios; backup inicial; REST de sincronização; login de 6 meses com "Lembrar-me" (já marcado quando vem do app); painel em "Minha Rotina".
- `includes/google-agenda.php`: Google Agenda com 3 jeitos de ligar — login próprio do Google (Google Cloud, ID e chave no painel), **ponte própria no Apps Script**, ou **ponte do plugin Recontar Gestão** (`RCG_Google`). Lê agendas escolhidas, cria/edita/apaga eventos; a agenda **Aniversários** é só leitura (separa eventos `birthday` da agenda principal).
- `uninstall.php` limpa opções e dados.

## Funções atuais (resumo)
Hoje (rotina, checklist, água, cards configuráveis), Agenda em grade do mês (sincronizada com o Google Agenda; criar/editar pelo app, só Aniversários para ver), Metas e desafio, Sono (classifica pela meta, resumo em barra), Ciclo (previsão, "prevista para hoje", "atrasada X dias", recalcula pelos registros), Remédios, Treinos (dias de academia, trocar treino só no dia), Skincare, Cabelo, Leitura (caderno), Estudo e Inglês (pomodoro com zerar), Finanças (Visão geral com cartões, rosca e 6 meses; Movimentações; Orçamento; despesa **fixa** = lançamento com `billId` ligado a `finance.bills`, repete todo mês; **variável** = só uma vez; metas de dinheiro vêm de `state.goals` tipo `economia`; manual + leitor de foto/PDF/CSV/OFX grátis; "Edy e Rebeca" = metade, só "Rebeca" conta), Relatório (com sequências e dias de pausa), Dieta (meta de calorias por peso/altura/idade/atividade, 194 alimentos, medidas em g/kg/ml/L/colheres/xícara/unidade, cadastrar e **editar** alimentos, editar nome do lançado).

## O que a usuária pediu para TIRAR (não colocar de volta sem ela pedir)
IA paga nas Finanças · aba Looks · scanner da Dieta (prato e tabela) · cardápio pronto da Dieta · revisão semanal · frases com autor · tela própria de Sequências (fica no Relatório) · "+ Adicionar" no quadro do dia da Agenda · aba Contas nas Finanças · link Editar no topo da Rotina do dia (agora desliza a tarefa) · setas de mudar a ordem.

## Preferências da usuária
- Tudo em português do Brasil, explicações simples, passo a passo quando ela precisa fazer algo.
- Nada pago. Se algo precisar de serviço externo, avisar antes, preferir opção grátis.
- Sugestões só com aprovação dela.
- Sempre testar no celular e no PC e mandar imagens de como ficou.
- Visual: ícones de contorno (sem emoji colorido), rosa/roxo/azul.
- Não expor dados pessoais dela (backup tem ciclo, remédios etc.).

## Testes
Não há suíte no repositório: testar com Playwright (já vem instalado no ambiente) contra `python3 -m http.server 8765` na raiz (versão sem WordPress). Fixar a data com `page.clock.setFixedTime(...)` e usar `devices['iPhone 13']`. Conferir também que não sobra emoji colorido na tela (`/\p{Extended_Pictographic}/u` no `innerText`).
Para testar o plugin sem WordPress de verdade, dá para montar um WordPress simulado em PHP (`php -S`) com as funções que o plugin usa.
