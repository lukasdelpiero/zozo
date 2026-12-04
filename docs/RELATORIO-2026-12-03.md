# Relatório final · 03/12/2026

Este relatório cobre seis pedidos de função, as três auditorias do Codex (UI/UX, segurança do back-end e Zo) e o feedback de um usuário. Tudo está no branch `correcao-login-e-seguranca` (PR #4, commit `998cf7b` depois da reescrita do histórico). Nada foi publicado em produção. A seção 10 registra o que mudou em 04/12.

## 1. Situação das verificações

| Verificação | Resultado |
|---|---|
| `npm test` (serviço, host web, Zo, roteador, planilhas) | 225 de 225 |
| `npm run typecheck` | sem erros |
| `cd api; uv run python -m unittest discover -s tests` | 182 de 182 |
| `cd api; uv run python -m mypy` | sem erros (8 arquivos, modo estrito) |
| `node --test api/portfolio/tests/` | 25 de 25 |
| `npm run build` e `npm run build:portfolio` | os dois passaram |
| Navegador, app local no Modo teste e portfólio em 320, 375 e 1280 px | conferido (detalhes na seção 6) |

Não foram testados no runtime real: o Worker Python no Pyodide (F05), os modelos do Workers AI e o envio real do formulário de contato. A prévia continua sendo o lugar desses testes.

## 2. Funções pedidas

| Pedido | O que mudou | Onde |
|---|---|---|
| Dividir a compra ao criar | O painel da transação nova abre a divisão em modo rascunho (botão "Confirmar"). Criar, repetir ou parcelar e dividir são gravados juntos por `ZoZo.servico.lote`: se uma parte falha, nada fica gravado. Se o valor mudar depois de dividir, o painel avisa "Conferir" antes de criar | `pages/lancamento-painel.ts`, `components/dividir.ts` |
| Valores que não atualizavam ao dividir uma transação recém-criada | O painel usava uma cópia velha da transação, e o serviço recusava a divisão porque o valor gravado era outro. Agora a divisão espera as gravações pendentes e lê a cópia atual | `pages/lancamento-painel.ts` |
| Setas de mês no orçamento | Setas dos dois lados de "gasto em [mês]". A da direita só aparece quando o mês visto é anterior ao atual. O foco continua na seta depois de trocar | `pages/categorias.ts` |
| "Saldo insuficiente" ao pagar a fatura | O campo vinha com a dívida total do cartão (fechada e aberta), maior que o saldo da conta. Agora vem o valor das faturas fechadas, e a mensagem de saldo insuficiente diz a conta e os dois valores | `data/servico.ts` (`faturasAPagar`), `components/modais.ts` |
| Escolher a fatura a pagar | O seletor lista só as faturas fechadas que ainda não foram pagas, mais "Todas as fechadas" quando há mais de uma. O serviço confere a escolha (`INVOICE_NOT_FOUND` se ela já não está em aberto) | `data/servico.ts`, `components/modais.ts` |
| Baixar a fatura em CSV e XLSX | Dois botões novos na tela da fatura. O CSV usa ponto e vírgula, BOM e vírgula decimal, e neutraliza texto que começa com fórmula. O XLSX é montado no navegador, sem biblioteca nova: texto vai sempre como texto, nunca como fórmula. Um aviso lembra que o arquivo não é cifrado | `core/planilha.ts` (novo), `pages/boleto.ts` |

Testes novos: divisão na criação (atômica) e depois de editar o valor, faturas a pagar e fatura escolhida, CSV e XLSX (fórmula, escape, CRC-32 e estrutura do zip).

## 3. Auditoria de segurança do back-end (F01 a F05)

| Item | Decisão | O que foi feito |
|---|---|---|
| F01 · `ws` vulnerável na cadeia Wrangler/Miniflare | Aplicado | Wrangler 4.171.0 no `package.json`, no lockfile e no workflow de backup |
| F02 · Troca de senha apagava cópias do histórico sem avisar | Aplicado | Toda cópia que fica de fora precisa ser nomeada em `descartadas` (até 10, sem repetir, sem sobrepor as etapas). Se a cobertura não fecha, o servidor responde 409. A tela avisa quantas cópias antigas foram descartadas. Testes negativos em `test_api.py` |
| F03 · Um IP esgotava a cota geral do contato | Aplicado | O limite por IP vem antes, e o limite geral só conta depois da armadilha e logo antes de enviar. Teste novo |
| F04 · Parâmetros públicos revelavam contas antigas (PBKDF2) | Aplicado em parte | O e-mail inexistente agora também recebe às vezes parâmetros PBKDF2, na mesma proporção. Resta um sinal estatístico fraco, explicado na seção 9 |
| F05 · Chamadas externas sem tempo limite nem limite de leitura | Aplicado | `entry.py` desiste em 10 s e lê no máximo 256 KB (tamanho declarado e real). Três testes com módulos simulados. **Falta testar no Pyodide da prévia** |

## 4. Auditoria do Zo (DEZ-01 a DEZ-11)

| Item | Decisão | O que foi feito |
|---|---|---|
| DEZ-01 · Cartão em reais gravava em dólar depois da troca de moeda | Aplicado | Toda gravação do Zo passa por um lote que, já na vez dele na fila, confere se a moeda é a mesma de quando o cartão foi montado (senão `STALE_PROPOSAL`). O serviço também recusa conta, categoria ou perfil de outra moeda numa transação (`CURRENCY_MISMATCH`, vale para qualquer tela). Referências antigas inconsistentes continuam editáveis |
| DEZ-02 · Exclusão alcançava transações criadas depois do cartão | Aplicado | Nova leitura `getImpactoExclusao` gera uma marca do item e de tudo o que muda com ele (transações ligadas e, no perfil, as faturas). As exclusões de conta, categoria e perfil recebem `esperado` e o serviço compara na gravação |
| DEZ-03 · Cartão velho sobrescrevia orçamento mensal | Aplicado | A marca da categoria inclui os orçamentos de cada mês |
| DEZ-04 · Cancelamento depois de clicar não alcançava a gravação | Aplicado | A conversa vigente é conferida de novo depois de abrir o marco da lixeira e, de novo, dentro do lote, antes de qualquer mudança |
| DEZ-05 · Reimportar com FITID duplicava o que veio antes sem FITID | Aplicado | Um item com FITID novo reconhece um lançamento antigo igual sem FITID. O antigo passa a levar o FITID, e dois FITIDs diferentes continuam sendo duas compras |
| DEZ-06 · Máscara quebrava JSON e cortava palavras | Aplicado | Argumentos e resultados de ferramenta são mascarados depois do parse, e o JSON continua válido. "senha" só esconde o que vem depois quando há separador ("senha: x", "senha é x") ou quando o valor parece senha (tem dígito ou símbolo) |
| DEZ-07 · Importação podia mudar a ordem de grandeza | Aplicado | Espaço entre dígitos ("12 34") é recusado. O OFX tem leitor próprio: ponto ou vírgula como decimal, sem separador de milhar e sem fração de centavo. "1.234" no OFX é recusado |
| DEZ-08 · `ws` vulnerável | Aplicado | Coberto pelo F01 |
| DEZ-09 · Aviso dizia "O que você confirmou foi feito" sem conferir | Aplicado | O aviso diz "O que aparece como Gravado acima ficou salvo" ou "Nada foi gravado", conforme o resultado real. O recibo de cada confirmação continua sendo a fonte de verdade |
| DEZ-10 · Revogar o consentimento entre tentativas de modelo | Aplicado | Antes de cada nova tentativa (mesmo modelo ou reserva), o consentimento é lido de novo. Se foi retirado, nada mais sai (403 e evento `zo_consentimento_mudou`). A ida que já saiu não volta atrás, como diz o próprio item |
| DEZ-11 · Métricas sem vínculo com a gravação | Não aplicado agora | Exige telemetria nova por identificador opaco e orçamento de custo, sem conteúdo. Os logs já trazem tempo, modelo e tokens por pedido, e cada conta tem cota diária. Fica como tarefa separada |

Regressões novas: oito testes `DEZ-0x` em `ui/tests/zo-auditoria.test.mjs` e dois em `api/tests/test_api.py` (consentimento retirado entre tentativas; JSON válido e pedidos legítimos intactos).

## 5. Auditoria de UI/UX (D01 a D12)

| Item | Decisão | O que foi feito ou por quê |
|---|---|---|
| D01 · Edição no lugar sem foco visível | Aplicado | A borda já reservada ganha a cor de foco (`noLugar`, mesmo padrão do painel da transação). Conferido no navegador em Contas |
| D02 · "Abrir o ZoZo" transbordava em 320 e 375 px | Aplicado | O botão não quebra linha. Abaixo de 480 px, LinkedIn e GitHub saem da barra, porque estão logo abaixo, na abertura. A 320 px o botão mede 36 px de altura e a página não rola de lado |
| D03 · Seleção de uma navegação antiga abria o painel | Aplicado | Cada navegação tem um número, e a seleção só vale para a navegação que a pediu. Teste com promessas controladas em `router.test.mjs` |
| D04 · Carrossel ignorava o movimento reduzido | Aplicado | Os botões consultam a preferência e pulam direto quando ela está ligada |
| D05 · Faixa em movimento sem pausa acessível | Aplicado | Botão "Pausar a faixa" (teclado e toque), escondido quando o movimento reduzido já desliga a animação. O cursor dos prompts pisca seis vezes e para |
| D06 · Contraste abaixo de 4,5:1 em parte da paleta | Não aplicado | Exceção escolhida pelo produto e registrada no `CLAUDE.md` (cinza `#7f8ba4`, pílulas de variação, vermelho dos menus e botão vermelho) |
| D07 · Erro do servidor no contato não levava o foco ao campo | Aplicado | O foco vai ao primeiro campo recusado, e a validação local agora confere os 64 caracteres antes do @ |
| D08 · JavaScript inicial amplo e CSS do app nas páginas públicas | Adiado | Pede medição com rede e CPU limitadas antes de dividir o pacote. Não há medição de LCP ou INP nesta rodada |
| D09 · Portfólio estreito sem atalhos de seção | Aplicado | Índice compacto abaixo de 900 px, feito com `<details>` (funciona sem script). Escolher uma seção ou apertar Esc fecha o menu e devolve o foco |
| D10 · Imagens e fontes pesadas no início do portfólio | Adiado | Gerar versões menores das telas e rever os preloads pede comparação no painel de rede. Fica com o D08 |
| D11 · Registro global em `window.ZoZo` | Adiado | É a arquitetura do app. A auditoria recomenda mudar aos poucos, quando cada módulo for tocado |
| D12 · CI sem navegador real | Adiado | Pede Playwright ou equivalente na CI, uma dependência nova. Precisa de decisão sua. Nesta rodada a conferência foi manual (seção 6) |

Também corrigi a frase do `CLAUDE.md` que dizia que o formulário era o único JavaScript do portfólio, a inconsistência apontada pela auditoria.

## 6. Conferência no navegador (app local no Modo teste e portfólio)

- **Orçamento:** em dezembro aparece só a seta da esquerda. Em novembro aparecem as duas, o valor muda e o foco fica na seta.
- **Contas:** o campo "Nome da conta" mostra a borda de foco.
- **Pagar fatura (Nubank de exemplo):** o seletor lista "Saldo anterior", outubro, novembro e "Todas as fechadas". A dívida total aparece como dica, e o valor muda com a fatura escolhida.
- **Fatura:** CSV e XLSX ficam desativados até escolher o perfil. Os arquivos saem com nome `fatura-pessoal-novembro-2026.csv` e `.xlsx`, as linhas certas e o tipo de arquivo certo.
- **Transação nova:** a janela de divisão abre em modo rascunho, com o botão "Confirmar".
- **Portfólio:** índice de seções, Esc, botão do app a 320 px, e menu completo com a pausa da faixa a 1280 px.

## 7. Feedback do usuário

**1. O backup diário ficava como artifact num repositório público.** Correto, e aplicado. O workflow não sobe mais artifact: exige `RCLONE_CONFIG` e `RCLONE_DESTINO` e apaga a cópia local no fim. O script `api/dev/baixar_backup.ps1` saiu e o `docs/RESTAURACAO.md` foi reescrito. Essas três mudanças também estão sozinhas no PR #5, para chegarem à `main` sem esperar o PR #4. O rclone foi configurado em 04/12 (seção 10).

> **Atenção.** Sem o rclone configurado, o backup diário **falha de propósito**: é melhor falhar à vista do que publicar o banco. O artifact é cifrado com age, mas não precisa ficar exposto.

**2. E-mails autorizados num commit antigo do `wrangler.toml`.** O feedback procede. Os commits do estado inicial até o que removeu a lista tinham dois endereços pessoais no `api/wrangler.toml`. Não havia senha nem chave no trecho, só endereços.

**Decisão: reescrever.** Você reescreveu o histórico em 04/12 (`git filter-branch` só no `api/wrangler.toml` dos commits afetados, depois `push --force` em todos os branches). O código final de cada branch ficou idêntico, e todos os hashes mudaram. Os dois citados antes agora são `577035a` (estado inicial, era `4c2ef62`) e `cd457f8` (remoção da lista, era `15cda20`). O que ainda falta está na seção 10.

**3. As correções de 03/11 não estão na `main`.** Procede. Estão no PR #4 (`correcao-login-e-seguranca`), aberto. O merge e a publicação são seus (seção 8).

## 8. O que fica com você, passo a passo

1. ~~Revisar e commitar~~ Feito em 04/12, no PR #4.
2. ~~Configurar o rclone~~ Feito em 04/12, e o PR #5 já foi mesclado (seção 10). **Falta:** rodar o workflow "backup-d1" à mão e confirmar que o arquivo chegou ao Drive e abre com a chave.
3. **Apagar os artifacts antigos**, só depois do primeiro backup na nuvem dar certo:

   ```powershell
   gh api repos/lukasdelpiero/zozo/actions/artifacts --jq '.artifacts[].id'
   ```
   ```powershell
   gh api -X DELETE repos/lukasdelpiero/zozo/actions/artifacts/<id>
   ```
4. ~~Decidir sobre o histórico~~ Reescrito em 04/12, e o ruleset "Noforce" foi religado. **Falta:** pedir ao suporte do GitHub a limpeza das cópias antigas (seção 10).
5. **Publicar na prévia e testar** com `.\api\publicar.ps1 previa`:
   - cadastro, login e qualquer coisa que use e-mail ou Turnstile (F05 no Pyodide);
   - pagar fatura escolhendo a fatura;
   - CSV e XLSX abrindo no Excel;
   - setas do orçamento;
   - dividir ao criar;
   - Zo criando, excluindo e trocando de moeda.
6. **Subir a versão e escrever as novidades**, se for publicar. A regra do `CLAUDE.md` pede `ZoZo.sobre.versao`, `package.json`, `pyproject.toml` com `uv lock` e uma entrada em `ui/js/config/novidades.ts`. Posso preparar isso.
7. **Fazer o merge do PR #4 e publicar em produção** com `.\api\publicar.ps1 producao`.

## 9. Riscos que continuam

- **F05 sem teste no runtime real.** O `asyncio.wait_for` e a leitura limitada foram testados com módulos simulados. O comportamento no Pyodide do Worker precisa ser conferido na prévia.
- **F04, sinal estatístico.** A proporção de respostas PBKDF2 para e-mails inexistentes imita a de contas reais só na média. Muitas consultas ao mesmo e-mail ainda podem sugerir algo. Contas antigas reais podem usar outros números de iterações. O sinal some quando a última conta PBKDF2 migrar para Argon2id.
- **DEZ-06, máscara melhor mas imperfeita.** "senha abc" (sem separador, sem dígito nem símbolo) não é mais escondido. Foi a troca para não cortar perguntas comuns. O aviso do Zo já diz que a detecção não é perfeita.
- **DEZ-07.** Um CSV com milhar separado por espaço ("1 234,56") agora fica de fora e aparece como linha ignorada, em vez de virar um número possivelmente errado.
- **DEZ-05.** Um lançamento digitado à mão, igual a um item de OFX com FITID, absorve esse item, que conta como repetido. É o mesmo critério que o CSV já usava.
- **Backup na nuvem ainda sem prova.** O rclone e os segredos estão prontos, mas nenhum backup passou pelo caminho novo. O PR #5 já está na `main`, então o workflow não publica mais artifact.
- **Commits antigos ainda acessíveis.** Os seis commits com os e-mails continuam abrindo pelo hash no GitHub, por meio dos PRs 1 a 4, até o suporte limpar.
- **D08, D10, D11, D12 e DEZ-11 continuam abertos**, como dívida registrada.

## 10. Atualização de 04/12/2026

**Commit e PRs**
- O trabalho deste relatório entrou no PR #4. Depois da reescrita, o commit é o `998cf7b`.
- O PR #4 passou a ter conflito no `README.md`. A `main` recebeu em 02/12 o README em inglês, e o commit do PR levou um rascunho em português que estava sem versionamento. O PR agora usa o mesmo README da `main`.
- O PR #5 (`backup-sem-artifact`) leva só o workflow do backup, o `docs/RESTAURACAO.md` e a remoção do `baixar_backup.ps1`.
- Testes repetidos antes do commit: 225 de 225 no `npm test` (inclui os 25 do portfólio), 182 de 182 na API, typecheck e mypy sem erros.

**Backup**
- A chave do age abre o backup de 03/12. A chave pública cadastrada no GitHub (`BACKUP_AGE_RECIPIENT`) foi recalculada da chave privada em 04/12.
- O remoto `zozo-backup` do rclone usa um client ID próprio no Google Cloud, porque o compartilhado do rclone está sendo desativado. O escopo é `drive.file`, e o app está publicado ("In production"), para que a autorização não expire em 7 dias.
- Os cinco segredos estão cadastrados: `BACKUP_AGE_RECIPIENT`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `RCLONE_CONFIG` e `RCLONE_DESTINO`.
- O token do rclone apareceu no terminal no fim do `rclone config`. Recomendação: remover o acesso do app em myaccount.google.com/connections, rodar `rclone config reconnect zozo-backup:`, criar a pasta de novo e atualizar `RCLONE_CONFIG` e `RCLONE_DESTINO`.

**Histórico reescrito (conferido num clone novo do GitHub)**
- Branches: nenhum commit alcançável tem os dois endereços. Não há tags nem forks.
- O endereço de contato do portfólio continua no código e nos metadados dos commits. Ele é público de propósito e não fazia parte da reescrita.
- O GitHub não deixa atualizar as referências de PRs fechados. Os seis commits antigos continuam abrindo pelo hash, por meio de `refs/pull/1`, `2` e `3/head` e da prévia de merge antiga do PR #4 (`refs/pull/4/merge`). Só o suporte do GitHub remove essas cópias:

| Commit antigo | Assunto | Hash novo |
|---|---|---|
| `4c2ef623e9b4f753291a25c726b0d9e57972dcbc` | ZoZo 2.0.0 (estado inicial) | `577035a` |
| `2c56ffaf11b9f72bbaf2c266fe9cc3cbe126c019` | Corrige login silencioso e reforça segurança | `2054319` |
| `0376b5f723a245d08a447cfed3e15c504b75e28f` | Login mostra o e-mail do Cloudflare Access | `49b0683` |
| `bbebfb4820310b5f2ec001b34e9b7532169278cb` | ZoZo 2.1: login próprio, 2FA… | `1cd856e` |
| `b5b18e67c6888a616a52680ef5a7eb4f04bc4439` | ZoZo 2.2: tela de login nova… | `9b66aa2` |
| `da69cb5bef77f719219020eb3a31e7c35b6d6f91` | Identidade visual: botões com gradiente… | `2728e85` |

- O checkout local foi alinhado ao GitHub. O branch local `backup-sem-artifact` ainda era a versão antiga (mesma árvore) e agora aponta para a reescrita.
- O ruleset "Noforce" do repositório, desligado para a reescrita, foi religado em 04/12.

**O que fica com você**
1. Enviar o pedido de remoção de dados sensíveis ao suporte do GitHub, com o repositório, os PRs 1 a 4 e os seis hashes acima.
2. ~~Religar o ruleset "Noforce"~~ Feito em 04/12.
3. ~~Fazer o merge do PR #5~~ Feito em 04/12 (o workflow da `main` não publica mais artifact). **Falta:** rodar o backup à mão, conferir a cópia no Drive e depois apagar os artifacts antigos.
4. Trocar o token do rclone, como descrito acima.
5. Seguir os passos 5 a 7 da seção 8 (prévia, versão e produção).
