# Relatório final · 03/12/2026

Este relatório cobre seis pedidos de função, as três auditorias do Codex (UI/UX, segurança do back-end e Zo) e o feedback de um usuário. Tudo está no branch `correcao-login-e-seguranca`, **sem commit**: nada foi publicado.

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

**1. O backup diário ficava como artifact num repositório público.** Correto, e aplicado. O workflow não sobe mais artifact: exige `RCLONE_CONFIG` e `RCLONE_DESTINO` e apaga a cópia local no fim. O script `api/dev/baixar_backup.ps1` saiu e o `docs/RESTAURACAO.md` foi reescrito.

> **Atenção.** Até você configurar o rclone, o backup diário **falha de propósito**: é melhor falhar à vista do que publicar o banco. O artifact é cifrado com age, mas não precisa ficar exposto.

**2. E-mails autorizados num commit antigo do `wrangler.toml`.** O feedback procede. Os commits de `4c2ef62` (estado inicial) até `15cda20` (que removeu a lista) têm a lista no histórico. Não reescrevi o histórico, porque é destrutivo e precisa da sua decisão:

- **Reescrever** (`git filter-repo` mais `push --force` em todos os branches): troca os hashes de todos os commits, quebra clones e PRs abertos, e não apaga cópias que já existem (forks, caches, quem já clonou). O GitHub mantém commits antigos acessíveis pelo hash até o suporte limpar.
- **Aceitar e avisar** as duas pessoas cujos e-mails aparecem. Não há senha nem chave no trecho, só endereços.

Minha recomendação é aceitar e avisar. O ganho de reescrever é pequeno quando o repositório já é público há semanas. Se preferir reescrever, eu preparo o passo a passo e você executa.

**3. As correções de 03/11 não estão na `main`.** Procede. Estão no PR #4 (`correcao-login-e-seguranca`), aberto. O merge e a publicação são seus (seção 8).

## 8. O que fica com você, passo a passo

1. **Revisar e commitar** estas mudanças. Posso fazer o commit e o push no PR #4 quando você pedir.
2. **Configurar o rclone** no GitHub (Settings › Secrets and variables › Actions), seguindo a seção 0 do `docs/RESTAURACAO.md`. Os segredos são `RCLONE_CONFIG` e `RCLONE_DESTINO`. Depois rode o workflow "backup-d1" à mão e confira se o arquivo chegou na nuvem.
3. **Apagar os artifacts antigos**, só depois do primeiro backup na nuvem dar certo:

   ```powershell
   gh api repos/lukasdelpiero/zozo/actions/artifacts --jq '.artifacts[].id'
   ```
   ```powershell
   gh api -X DELETE repos/lukasdelpiero/zozo/actions/artifacts/<id>
   ```
4. **Decidir sobre o histórico** (feedback 2).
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
- **Backup parado até o rclone ser configurado** (seção 7).
- **D08, D10, D11, D12 e DEZ-11 continuam abertos**, como dívida registrada.
