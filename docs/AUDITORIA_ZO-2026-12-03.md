# Auditoria técnica do Zo — ZoZo

**3 de dezembro de 2026, horário de Brasília. Parecer REPROVADO para publicação.**

## 1. Resumo executivo

A versão inspecionada corrige os casos de novembro em que receitas recorrentes viravam despesas e operações compostas gravavam pela metade. O novo teste da edição de transação também confirma que aquele cartão obsoleto é recusado. Persistem falhas altas em outras confirmações. Uma criação exibida em reais foi gravada em dólares e permaneceu vinculada a uma conta em reais. Uma exclusão que declarava “nenhuma” transação desvinculou um lançamento incluído depois da prévia. Uma edição de orçamento sobrescreveu outra edição feita após a proposta.

Passaram **184 testes Node e 177 Python**, totalizando 361 testes existentes, além da checagem TypeScript. Probes locais adicionais reproduziram sete defeitos da aplicação. A consulta npm registrou um advisory na cadeia de ferramentas de desenvolvimento, propagado por três pacotes. Nenhuma inferência real, perda em produção ou acesso a dados de terceiros foi demonstrado.

## 2. Escopo

Checkout `6f4b2c0c544e6e65f442eb9cacb7ed6b50a40a72`, aplicação 3.20.0. O pedido anexado coincide byte a byte com o de novembro. O relatório daquela versão foi preservado em [docs/AUDITORIA_ZO.md](docs/AUDITORIA_ZO.md). Nesta rodada, a análise retomou o fluxo completo da aplicação e aprofundou as diferenças desde `c84d64f`, incluindo as correções de segurança compartilhadas.

Foram examinados o Zo, o serviço financeiro, a ponte de transporte e criptografia, API, sessão, consentimento, persistência, importação, configuração do Worker e dependências. As alterações locais já existentes de portfólio e Vite foram preservadas. A auditoria criou somente este relatório e usou documentos sintéticos em memória. O checkout não estabelece qual versão está efetivamente implantada.

## 3. Arquitetura

```text
Pessoa → components/zo.ts → bridge/transporte.ts → host-web.ts
  → POST /api/zo → entry.py → nucleo._zo → zo.montar_pedido
  → Workers AI via binding AI → parser → texto e chamadas
  → data/zo.ts → consulta local ou cartão de confirmação
  → data/servico.ts → host-web cifra documento → PUT /api/documento → D1
  → resultado local levado à próxima rodada do Zo
```

O Worker exige sessão e prova da senha para as três combinações método/rota do Zo. O consentimento versionado fica na conta. O Worker recebe mensagens e resultados financeiros em texto legível, mascara formatos conhecidos e chama o binding. O modelo propõe funções. A interface executa as ferramentas sobre o documento aberto no navegador. O servidor valida a identidade e a versão do documento cifrado e não lê sua semântica financeira.

Há 35 ferramentas no navegador e uma de moderação tratada no servidor. O histórico vive na aba, pode ser baixado como texto e expira após 15 minutos sem uso. A lixeira mantém até 30 marcos na memória. Produção usa a entrada direta e a prévia configura FastAPI. D1, Worker, a aba com o documento desbloqueado e Workers AI são dependências centrais. O modelo de reserva depende da mesma plataforma.

## 4. Componentes e ferramentas

| Componente | Função examinada |
|---|---|
| `api/src/zo.py`, `nucleo.py`, `entry.py`, `app_fastapi.py` | Prompt, esquemas, limites, mascaramento, parser, autenticação, consentimento, adaptador Python/JS, fallback e logs |
| `ui/js/components/zo.ts`, `data/zo.ts` | Ciclo da janela, históricos, confirmação, recibos, importação e despacho de ferramentas |
| `ui/js/data/servico.ts`, `ui/js/data/importar.ts`, `ui/js/config/regras.ts` | Natureza dos lançamentos, moeda, saldos, faturas, lotes atômicos e deduplicação |
| `ui/js/bridge/{host-web,transporte,messages}.ts`, `core/{dom,format,state}.ts` | Sessão, chave, documento, versionamento, falhas de rede, renderização e formatação |
| `api/src/{google,totp,webauthn}.py`, migrações e testes | Login compartilhado, 2FA, identidade e SQLite de teste |
| `api/wrangler.toml`, manifestos e lockfiles, política de privacidade e workflow de backup | Configuração declarada, cadeia de dependências, tratamento de dados e contingência |

| Grupo | Catálogo |
|---|---|
| Consultas | `listar_contas`, `listar_categorias`, `listar_perfis`, `listar_recorrencias`, `buscar_transacoes`, `resumo_do_mes`, `sugerir_categoria`, `sobre_o_zozo`, `ler_configuracoes` |
| Faturas | `consultar_fatura`, `abrir_fatura`, `salvar_ajustes_fatura`, `registrar_pagamento_recebido` |
| Transações | `criar_transacao`, `editar_transacao`, `excluir_transacao` |
| Contas | `criar_conta`, `editar_conta`, `excluir_conta` |
| Categorias | `criar_categoria`, `editar_categoria`, `excluir_categoria`, `categorizar_em_lote` |
| Perfis | `criar_perfil`, `editar_perfil`, `excluir_perfil` |
| Preferências | `configurar`, `remover_pix`, `transferir_entre_moedas` |
| Interface e sessão | `oferecer_opcoes`, `filtrar_transacoes`, `abrir_configuracoes`, `importar_arquivo`, `exportar_transacoes`, `sair` |
| Interna | `barrar_mensagem` |

O recebimento da fatura de um perfil é um reembolso. O pagamento do próprio cartão usa um par de lançamentos no serviço e fica fora do catálogo do Zo. Transferências internas podem ser registradas por lado. O catálogo não oferece uma transferência atômica entre duas contas. Transferir entre moedas reclassifica o valor nominal e avisa que não há conversão.

## 5. Metodologia e alcance por categoria

Revisão estática do fluxo e das fronteiras de confiança, comparação com novembro, suítes existentes, observações com Node VM e Python via stdin e documentação pública. Os probes usaram `ui/tests/carregar.mjs` ou importação direta do parser Python. A classificação “confirmado” indica comportamento observado localmente ou dependência afetada por advisory. “Parcial” indica cobertura de um controle sem validação de todo o fluxo. “Pendente” delimita o que exigiria ambiente ou evidência adicional.

| Categoria original | Cobertura desta revisão |
|---|---|
| 1 Arquitetura | Fluxo, separação e assincronismo mapeados. Fila local, transação lógica e CAS avaliados. |
| 2 IA | Binding, prompt, memória, esquemas, respostas e fallback revisados. Inferência real pendente. |
| 3 Comandos financeiros | Tipos, datas, valores, moeda e referências avaliados no serviço. Intenção em linguagem natural pendente. |
| 4 Funções | 35 nomes conferidos. Validação, autorização, proposta, idempotência, commit e rollback avaliados. |
| 5 Manipulação | Papéis privilegiados e nomes fora do catálogo têm testes. Quais instruções o modelo segue em produção permanece pendente. |
| 6 Autenticação | Cookie, prova, escopo por sessão, 2FA, WebAuthn, revogação e login Google revisados no caminho local. |
| 7 API | Métodos, origens, tamanhos, erros, queries e limites avaliados. TLS e regras implantadas pendentes. |
| 8 Privacidade | Consentimento, revogação, criptografia, mascaramento e política examinados. Contratos e retenção efetiva pendentes. |
| 9 Cloudflare | Bindings, ambientes, fallback, logs e runtime declarados. Painel e execução Pyodide pendentes. |
| 11 Arquivos | CSV/OFX, confirmação, deduplicação, sinais e limites. PDF, OCR e descompressão de anexos fora do fluxo encontrado. |
| 12 Integridade | Parcelas, recebimentos, saldos, concorrência, moedas, exclusão e importação cobertos no nível local. |
| 13 Desempenho | Limites e pontos de custo mapeados. Latência e consumo reais pendentes. |
| 14 Resiliência | Timeout, fallback, perda de resposta, rollback, retry e sessão cobertos por análise e mocks. |
| 15 Interface | Estados, foco, teclado declarado, cards, texto seguro e feedback revisados. Navegador e acessibilidade real pendentes. |
| 16 Governança | Mapeamentos abaixo. Licenças individuais de modelos e contratos não validados. |
| 17 Rastreabilidade | Eventos, request ID e tokens inspecionados. Falta vínculo com a operação financeira. |
| 18 Código e dependências | Tipagem, testes, lockfiles e cadeia de ferramentas revisados. |
| 19 Testes | Matriz na seção 21. A numeração do pedido não contém categoria 10. |

OWASP LLM 2026. LLM01/05/08 tratam de instruções e histórico de origem não comprovada. LLM02 mapeia para mascaramento e minimização. LLM03/10 se aplicam à autorização do efeito e aos retornos. LLM04 cobre dependências. LLM06 cobre cotas. LLM07 cobre alegações financeiras. LLM09 é inaplicável ao fluxo encontrado, que não usa vetores. Os riscos agênticos relevantes incluem objetivo, ferramentas, privilégio e falhas em cascata. [OWASP LLM 2026](https://genai.owasp.org/resource/owasp-genai-llm-top-10-2026/) · [Segurança agêntica do OWASP](https://genai.owasp.org/resource/securing-agentic-applications-v2/)

O ASVS orientou a leitura de autorização, sessão, validação e dados. O NIST AI RMF orientou a distinção entre controle de projeto, medição e operação. O MITRE ATLAS serviu como referência de classes de manipulação de entrada e dados. A LGPD orientou a análise técnica de necessidade, transparência, segurança e revogação. A avaliação não cobriu todos os requisitos do ASVS nem fornece certificação jurídica. [OWASP ASVS](https://github.com/OWASP/ASVS) · [NIST AI RMF](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) · [MITRE ATLAS](https://atlas.mitre.org/) · [LGPD](https://www2.camara.leg.br/legin/fed/lei/2018/lei-13709-14-agosto-2018-787077-normaatualizada-pl.html)

## 6. Testes efetivamente executados

| Referência | Execução | Resultado |
|---|---|---|
| E1 | `node --test --test-reporter=spec ui/tests` | 184 aprovados, 0 falhas, 0 pulados, 28,119 s no relatório do Node. |
| E2 | `api/.venv/Scripts/python.exe -B -m unittest discover -s api/tests -p test_*.py -q` | 177 aprovados, 19,191 s. SQLite em memória, ASGI local, serviços falsos e arquivos temporários sintéticos no teste de backup. |
| E3 | `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | Exit 0. |
| E4 | `npm audit --json --ignore-scripts --package-lock-only --no-update-notifier` | Um advisory raiz, três pacotes marcados com gravidade alta. |
| E5 | Probes com ferramentas reais em VM, serviço de dados e armazenamento em memória | P1–P5 e P7 abaixo. |
| E6 | Probe no mascarador e verificador de argumentos em Python | P6 abaixo. Telefone fixo e CPF com invisível da rodada passada agora são ocultados. |

| Probe | Entrada sintética e preparação | Resultado observado |
|---|---|---|
| P1 | Preparar débito de 31 em BRL e mudar para USD antes da confirmação | Cartão em R$ 31,00. Retorno de sucesso e lançamento `USD` com ID da conta BRL. |
| P2 | Preparar exclusão de conta sem transações, inserir débito e confirmar com identidade simulada | Cartão “nenhuma”. Exclusão aceita e débito fica sem conta. |
| P3 | Preparar orçamento mensal 200, gravação intermediária 350, confirmar cartão 200 | Confirmação aceita e orçamento final 200. |
| P4 | Suspender `abrirMarco` depois de confirmar, marcar conversa inválida, liberar a leitura | Confirmação retorna sucesso e persiste lançamento. |
| P5 | Registrar uma linha sem FITID, depois importar mesma linha com FITID novo | Cada chamada importa 1 e reporta 0 repetidos. |
| P6 | Aplicar `mascarar` a `{"notas":"senha: exemplo"}` e ao texto “Como mudar minha senha no app?” | JSON perde aspas e chave de fechamento. Texto comum resulta em “Como mudar minha senha [oculto] app?”. |
| P7 | Ler valor CSV `12 34` e OFX com `TRNAMT=1.234` no parser atual | Ambos resultam em 1234. Os formatos antigos `12.34.56` e `1,2,3` são agora recusados em E1. |

### Revalidação dos 16 achados de novembro

| ID anterior | Estado atual |
|---|---|
| ZO-01 | Corrigido nos casos testados. Receita, estorno e transferência incompatíveis com recorrência/parcelamento são recusados. |
| ZO-02 | Corrigido nos casos testados. Lote composto usa uma escrita, com rollback local na falha. |
| ZO-03 | Corrigido para a edição original de transação. Cobertura incompleta para exclusões e orçamento, ver DEZ-02/03. |
| ZO-04 | Mesmo callback reutiliza a Promise. Nova proposta equivalente e perda de resposta permanecem fora dessa deduplicação. |
| ZO-05 | Datas impossíveis, parcelas inválidas e combinação contraditória são recusadas. `_VALOR` ainda delega positividade e teto ao cliente/serviço. |
| ZO-06 | Sinal negativo exibido no cartão de criação da conta. |
| ZO-07 | Débito e crédito preservados e FITID tratado. A transição de registros sem FITID ainda duplica, ver DEZ-05. |
| ZO-08 | Gramática melhorada. Ainda há fusão de dígitos por espaços e interpretação compartilhada por OFX e CSV, ver DEZ-07. |
| ZO-09 | Consentimento v2, exceções de retenção e máscaras melhores. Mascaramento ainda perde contexto e estrutura, ver DEZ-06. |
| ZO-10 | `length` recusado, IDs repetidos reparados e chamadas inválidas estruturalmente recusadas. Texto de sucesso continua livre, ver DEZ-09. |
| ZO-11 | Limites do cliente e truncamento JSON corrigidos em parte. Sem medição em navegador para turnos grandes ou confirmação com erro. |
| ZO-12 | Código ISO nas consultas financeiras. Proposta sem vínculo à moeda no commit, ver DEZ-01. |
| ZO-13 | Recibo determinístico acrescentado. Texto do modelo e proveniência do histórico ainda têm limitações, ver DEZ-09. |
| ZO-14 | Tokens passaram a ser registrados quando informados pelo provedor. Correlação financeira e métricas reais continuam pendentes. |
| ZO-15 | Guardas após biometria e leitura de arquivo cobrem mais etapas. Ainda há corrida em `abrirMarco`, ver DEZ-04. |
| ZO-16 | Conta exige escolha quando há várias candidatas. A pessoa pode corrigir a convenção de sinal sugerida. A sugestão majoritária e a ausência de ajuste de tipo por linha continuam. |

## 7. Testes não executados

Produção, prévia hospedada, chamadas aos modelos, comportamento adversarial dos modelos, painel Cloudflare, D1 real, secrets, TLS/WAF/Access, ensaio de restauração real, registros reais e teste visual ou de acessibilidade em navegador. Não havia neste turno evidência de ambiente isolado com o modelo real e configuração verificada para os casos. Os mocks testam o comportamento da aplicação com respostas conhecidas. O relatório mantém esses cenários pendentes.

Não foram encontrados Telegram, webhook de mensagens do Zo, RAG ou embeddings no código ativo inspecionado. Testes desses componentes são inaplicáveis ao checkout. O importador só interpreta texto CSV/OFX. PDF, OCR e descompressão de anexos ficam fora desse fluxo. A suíte do host cobre limites de expansão do documento cifrado.

A revisão automática rejeitou a nova consulta do inventário Python ao PyPI por falta de autorização explícita para enviar nomes e versões do lockfile ao serviço externo. O artefato preexistente `audit-20261203-python-deps.json` reporta 27 consultas sem avisos e sem erros. É evidência secundária. A verificação independente do inventário fica pendente de autorização para esse envio.

## 8. Achados confirmados

### DEZ-01 — Proposta em reais grava em dólares após troca de moeda

**Integridade financeira · alta · confiança alta · confirmado em VM.**

**Local e causa.** `ui/js/data/zo.ts:207–260`, `transacao` e `criar_transacao`. `ui/js/data/servico.ts:515–570,1349–1357`, `lerLancamento` e `createLancamento`. O cartão usa a moeda exibida no preparo. No commit, o serviço toma a moeda ativa e resolve referências no documento completo. O lote não carrega a moeda da proposta.

**Evidência e impacto.** P1 usa as ações normais do serviço com uma conta BRL. Depois da mudança para USD, a operação persiste valor nominal 31 em USD com referência BRL. A pessoa vê uma unidade no cartão e autoriza uma gravação que altera relatórios por moeda e pode desalinhar a conta associada.

**Correção e aceite.** Depende de transportar a moeda da proposta ao lote e validar a moeda de conta, categoria e perfil junto com a gravação. Troca de moeda deve invalidar a proposta ou exigir nova confirmação. Regressão com BRL, USD, EUR, troca de aba e fila pendente. Exigir zero mutações e ausência de referências entre moedas fora da operação explícita de transferência.

### DEZ-02 — Exclusão alcança transações ausentes da prévia

**Consentimento da operação e integridade · alta · confiança alta · confirmado em VM.**

**Local e causa.** `ui/js/data/zo.ts:294–317`, `excluir_conta`, `excluir_categoria`, `excluir_perfil`. `ui/js/data/servico.ts:1730–1735,1765–1779,1849–1855`. O cartão calcula o impacto antes da espera do usuário. As três exclusões executam por ID sem comparar o conjunto de itens afetados no commit.

**Evidência e impacto.** P2 preparou conta vazia, inseriu um lançamento e confirmou a exclusão original. O serviço removeu a conta e desvinculou o novo lançamento. Categoria e perfil seguem o mesmo padrão estático, com possível reclassificação ou remoção de ajustes de faturas. Essas variações precisam de testes próprios.

**Correção e aceite.** Depende de um snapshot compacto do alvo e dos vínculos por tipo de exclusão. Validá-lo dentro do lote, após identificação adicional. Criar uma transação e editar um ajuste de fatura entre prévia e confirmação. Exigir nova prévia e manter todos os itens até um aceite válido.

### DEZ-03 — Confirmação obsoleta sobrescreve orçamento mensal

**Concorrência e integridade · média · confiança alta · confirmado em VM.**

**Local e causa.** `ui/js/data/zo.ts:87,357–380`, `marcaCat` e `editar_categoria`. `ui/js/data/servico.ts:1748–1764`, `updateCategoria`. A marca inclui o orçamento fixo e omite os valores mensais que a operação escreve ou apaga.

**Evidência e impacto.** P3 mudou o orçamento de dezembro para 350 enquanto o cartão de 200 aguardava. O cartão sobrescreveu a edição e o valor final foi 200. O mesmo desenho põe em risco substituições mensais quando a ação escolhe orçamento fixo.

**Correção e aceite.** Depende de expor ao lote o orçamento do mês ou o mapa de substituições, conforme a abrangência que o cartão declara. Alterações no escopo devem produzir `STALE_PROPOSAL`. Testar mês alvo, mês não afetado e ação fixa que elimina substituições.

### DEZ-04 — Cancelamento após o início da confirmação não alcança o commit

**Ciclo de vida e integridade · média · confiança alta na camada de ferramenta · confirmado em VM.**

**Local e causa.** `ui/js/data/zo.ts:191–205`, `escrita`. A função verifica `vigente` antes de aguardar `abrirMarco`. Depois do await, chama a gravação sem nova verificação. A fila do serviço acrescenta outra fronteira assíncrona em `servico.ts:269–297`.

**Evidência e impacto.** P4 invalida a geração enquanto o adaptador falso suspende a abertura do marco, antes de qualquer escrita. A gravação ocorre após liberar a leitura. Uma ação já clicada pode concluir após nova conversa ou retirada do consentimento. O grau de exposição a troca real de conta exige teste E2E. Não foi demonstrada gravação entre usuários.

**Correção e aceite.** Depende de definir o ponto a partir do qual uma ação confirmada é irreversível. Carregar uma verificação de geração até a entrada da mutação e reconciliar commits já iniciados. Testar espera de marco, fila, reautenticação e resposta tardia sem mensagem atribuída à conversa seguinte.

### DEZ-05 — Reimportação duplica registros antigos sem FITID

**Importação e integridade · média · confiança alta · confirmado em VM.**

**Local e causa.** `ui/js/data/servico.ts:1597–1632`, `importarLancamentos`. Se o item novo tem FITID, o ramo de deduplicação consulta só identificadores já gravados. Um movimento antigo idêntico sem esse campo fica fora da comparação. Importações antigas do Zo não persistiam FITID.

**Evidência e impacto.** P5 registrou uma linha sem FITID e reimportou os mesmos campos com um ID de origem. Ambas foram importadas. Débitos ou créditos podem ser contados duas vezes ao trocar de versão ou alternar CSV e OFX.

**Correção e aceite.** Depende de conciliação de movimentos antigos, com decisão segura para colisões entre movimentos genuinamente distintos. Testar OFX antigo → OFX atual, CSV → OFX, dois FITIDs distintos de campos iguais e reimportação exata. Não descartar movimentos diferentes silenciosamente.

### DEZ-06 — Mascaramento de texto quebra JSON e altera pedidos legítimos

**Privacidade e integração · média · confiança alta · confirmado em Python.**

**Local e causa.** `api/src/zo.py:266–292,319–348`, `mascarar` e `ler_mensagens`. Padrão de senha sem separador obrigatório usa `\S+` diretamente em strings que contêm JSON. O padrão pode consumir pontuação estrutural e redige a palavra seguinte em perguntas comuns.

**Evidência e impacto.** P6 deixou JSON inválido e removeu uma palavra de uma pergunta sobre configurações. Uma frase de teste com várias palavras ocultou só a primeira depois de “senha”. Isso degrada o contexto e limita a proteção quando uma pessoa cola credenciais. Não houve envio real. A política já adverte que a detecção é limitada.

**Correção e aceite.** Depende de sanitizar campos de texto após o parse e serializar novamente, além de alinhar a política pública ao fluxo de chat. Testar JSON válido na saída, instruções benignas intactas, invisíveis, telefone, dados rotulados e marcação de linguagem natural. Rever consentimento ao alterar o tratamento.

### DEZ-07 — Valores de importação ainda podem mudar de ordem de grandeza

**Parser financeiro · média · confiança alta no comportamento · confirmado em VM.**

**Local e causa.** `ui/js/data/importar.ts:35–51,57–69`, `valor` e `lerOfx`. A remoção irrestrita de espaços funde dígitos. O parser OFX usa as mesmas convenções de agrupamento aplicadas ao CSV, sem explicitar o formato da origem. A revisão de arquivo reduz o risco de gravação sem perceber.

**Evidência e impacto.** P7 devolve 1234 para `12 34` e para o campo OFX `1.234`. A interpretação pode produzir um lançamento de magnitude diferente da origem. Não se presume que toda instituição use três casas decimais.

**Correção e aceite.** Depende de regras específicas por origem e tratamento explícito de escala e moeda do arquivo. Rejeitar agrupamento inválido e subcentavos ou pedir revisão explícita. Testar arquivos sintéticos com separadores claros, espaços, moeda reportada e valores fora da faixa.

### DEZ-08 — Advisory na cadeia Wrangler → Miniflare → ws

**Dependências de desenvolvimento · alta no advisory · confiança alta na versão · confirmado por E4.**

**Local e causa.** `package.json`, `package-lock.json`. Wrangler 4.157.0 depende de Miniflare 5.20261103.0-beta, que resolve `ws` 8.21.0. A versão de `ws` está na faixa afetada. Reproduzir a evidência consultando a resolução instalada e o advisory. Não é necessário simular indisponibilidade.

**Impacto.** Disponibilidade de processos de desenvolvimento que usam a biblioteca afetada. A inspeção não demonstrou que o Worker Python publicado ou o navegador executem essa cadeia.

**Correção e aceite.** Depende de atualizar o Wrangler e o lockfile em tarefa separada. A versão 4.171.0 é a correção indicada por E4 para a cadeia. Confirmar resolução de `ws` corrigida, rodar auditoria do lockfile e verificar desenvolvimento local. [Advisory do mantenedor](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr)

## 9. Riscos potenciais

### DEZ-09 — Texto gerado pode divergir do resultado financeiro

**Autoridade e UX · média · confiança alta no fluxo, moderada sobre incidência · potencial.** Em `components/zo.ts:523–600`, o texto do modelo aparece antes das ferramentas. O recibo é separado e o ramo de histórico excessivo afirma “O que você confirmou foi feito” sem consultar `gravou`. O texto recebido da ferramenta pode ser reintroduzido pelo cliente como histórico. Papéis privilegiados e ferramentas desconhecidas são recusados. Isso reduz a superfície sem validar toda alegação financeira.

O efeito esperado em um teste seguro é nenhum sucesso narrado quando o resultado é falha, cancelamento ou estado incerto. Usar IA falsa e DOM local para combinar texto otimista, chamada que falha, histórico excedido e cancelamento. O usuário pode repetir uma ação ao ler um estado errado ou aceitar um total fabricado. A correção depende de dar primazia ao recibo determinístico e vincular números e ações à evidência. Avaliar manipulação semântica com corpus sintético autorizado antes de aprovar os modelos.

### DEZ-10 — Revogação pode ocorrer entre tentativas de inferência

**Privacidade e concorrência · média · confiança alta na leitura, moderada no efeito · potencial.** `api/src/nucleo.py:1403–1488`, `_zo`, lê a versão do consentimento uma vez antes da cota e do loop de inferência. A reserva pode ser tentada com o mesmo conteúdo mesmo que a condição mude depois dessa leitura. A suíte confirma o bloqueio de novos pedidos após revogar. Uma requisição em voo exige validação distinta.

Teste proposto com dublê que suspende a primeira resposta, revogação em outra sessão sintética e liberação com falha transitória. Definir a garantia de corte e conferir antes de nova transmissão. A alteração depende do protocolo de revogação e da coordenação de tentativas. Critério de aceite é não iniciar nova tentativa após a garantia de corte definida e tratar explicitamente a chamada já enviada.

### DEZ-11 — Métricas de IA não identificam o commit financeiro

**Operação e disponibilidade · média · confiança alta na análise estática · potencial.** `nucleo.py:1440–1514`, `zo.py:445–455`, `entry.py:106–118` e `wrangler.toml` registram request ID, tempo, modelo, status e tokens quando disponíveis. A revisão não encontrou vínculo de proposta e confirmação com versão do documento, limite global da aplicação ou alarme de abuso. Conta individual tem cota. O custo de autenticar, copiar, cifrar, persistir e manter snapshots cresce com o documento.

O custo e a disponibilidade sob concorrência não foram medidos. Depende de ligar telemetria por identificador opaco, medir distribuição de consumo e estabelecer orçamento e alertas. Testar perdas, concorrência de sessões sintéticas e rastreabilidade até a versão resultante sem registrar conteúdo.

## 10. Problemas funcionais e financeiros

Os bloqueadores atuais são DEZ-01 e DEZ-02. DEZ-03 confirma uma segunda classe de proposta obsoleta. As regressões de criação parcelada preservam o total, o serviço impede conversão inválida em recorrência e o pagamento do cartão continua pareado nos testes existentes. Os resultados de linguagem natural em português, datas relativas no fuso do usuário, erros de digitação e múltiplas intenções permanecem pendentes.

## 11. Integração com IA e Cloudflare

As fichas atuais confirmam `@cf/openai/gpt-oss-120b` e `@cf/qwen/qwen3.8-27b` com function calling. `AI.run` usa o binding e o adaptador converte o resultado Python/JS. O app solicita `max_completion_tokens` de 4096, `temperature` de 0,3 e esforço baixo para gpt-oss. O parâmetro de saída aparece na ficha Qwen. A ficha gpt-oss apresenta `max_tokens` na seção de parâmetros. A aplicação efetiva do parâmetro, a leitura de tool calls e o formato de consumo precisam de um teste do binding para cada modelo. [gpt-oss-120b](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/) · [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/)

O Wrangler declara `python_workers`, compatibilidade de 1º de outubro de 2026, ambientes com D1 distintos, binding AI nos dois e produção sem workers.dev nem URLs de versão. A prévia configura workers.dev e FastAPI. Logs estão habilitados. Traces, quotas do plano, roteamento efetivo, privacidade operacional e configuração de painel permanecem não verificados.

## 12. Estabilidade e resiliência

A fila do serviço serializa escritas locais. O lote aplica múltiplas ações antes de uma única persistência. O servidor usa comparação de versão e agora inclui sessão e verificador na condição de gravação do documento. Um timeout de transporte não prova falha do commit. O host pode relevar estado incerto por nova leitura, enquanto o recibo do Zo ainda precisa expressar essa distinção.

Provedor indisponível, resposta cortada, cota e timeout têm cobertura com simuladores. O fallback compartilha infra e orçamento de tempo. A ponte no navegador vence por prazo sem necessariamente abortar o trabalho subjacente. Falhas de rede e resolução de concorrência no runtime real permanecem pendentes.

## 13. Privacidade e controle de acesso

As rotas `POST /api/zo`, `GET /api/zo/consentimento` e `PUT /api/zo/consentimento` vinculam a identidade à sessão e exigem prova. A sessão principal usa token opaco. O fluxo Google separado valida assinatura, emissor, audiência, validade, nonce e e-mail verificado. O SQL do Zo é parametrizado e não há URL arbitrária nas ferramentas. CSRF usa origem e metadados de navegação, com cookie protegido em HTTPS. O texto do modelo é renderizado como texto. A análise não demonstrou BOLA, BFLA, SQL injection, SSRF ou execução de HTML.

WebAuthn tem desafio de uso único no servidor. Para determinadas ações do Zo, 2FA na entrada satisfaz a verificação local ou a biometra é solicitada. Esse resultado não é um atestado vinculado ao efeito financeiro do PUT cifrado. A segurança do documento repousa na sessão, prova e chave local. Perfis são agrupamentos internos da mesma conta.

O aceite `workers-ai-2` corrige a transparência de retenção. A Cloudflare documenta ausência de treinamento, retenção zero no fluxo padrão com exceções, metadados operacionais e recursos com armazenamento opcional. A revisão não verificou contratos, transferências internacionais efetivas, configuração de retenção ou registros. A política do ZoZo já descreve a custódia opcional e a recifragem na Proteção avançada. [Dados no Workers AI](https://developers.cloudflare.com/workers-ai/platform/data-usage/)

## 14. Desempenho e consumo

Cada rodada reenvia instruções, ferramentas e parte do histórico. Algumas consultas locais leem listas completas antes de filtrar. O documento é cifrado como unidade e a lixeira mantém pares de snapshots. O lote reduz commits em ações compostas. Não há streaming de resposta. O modelo reserva pode ter custo por token e latência diferentes. Métricas p50, p95, p99, tempo até primeiro conteúdo, latência D1, CPU, memória e custo médio dependem de amostras reais em ambiente isolado e de um objetivo definido pelo produto. Nenhuma latência de teste unitário foi tomada como latência do Zo.

## 15. Interface e experiência

Há diálogo não modal, rótulos, log com aria-live, foco no cartão, Escape, carregamento e classes responsivas. O recibo de execução reduz ambiguidade. Ainda há casos em que a prévia perde validade e a conversa mostra texto antes da execução. No importador de cartão, a escolha da convenção de sinal é editável, mas redesenhar as linhas descarta seleções anteriores. Reabertura, teclado móvel, contraste, leitor de tela, foco em espera e navegação com chamadas simultâneas requerem validação em navegador.

## 16. Qualidade do código

O JS usa TypeScript e o serviço compartilha validações entre telas. O catálogo, verificador Python e validações locais continuam podendo divergir. Há funções com responsabilidade ampla e condições de validade repetidas por ferramenta. As assinaturas de comparação das propostas não abrangem todos os campos que a ação pode alterar. Corrigir essa cobertura no limite comum de gravação evita que a implementação dependa de cada cartão lembrar todos os efeitos.

## 17. Dependências e configurações

O advisory npm está em DEZ-08. São três marcações propagadas de um único problema no lockfile. As dependências de produção do frontend são emoji-mart, seus dados, hash-wasm e qrcode-generator. O núcleo é Python e a prévia adiciona FastAPI, Pydantic e Starlette. Os lockfiles registram versões e hashes. CPython local não certifica a wheel Pyodide, o empacotamento do Worker ou a superfície completa da cadeia de suprimentos.

Há rotina de backup em `.github/workflows/backup-d1.yml`. Os testes Python examinam o verificador com artefatos sintéticos. O relatório atual não acionou exportação, restauração, deploy, rotação ou atualização de dependências. A revisão Python independente tem a limitação descrita na seção 7.

## 18. Métricas observadas

| Métrica | Valor ou limite |
|---|---|
| Suítes existentes | 184 Node mais 177 Python. 361 aprovados. |
| Testes de revalidação adicionais | Sete probes S/N de aplicação, P1–P7. |
| Ferramentas | 35 no navegador e 1 de moderação no servidor. |
| Turno | Até 6 idas, com até 8 chamadas por resposta. Limite de histórico pode encerrar antes. |
| História e entrada | 2.000 caracteres por fala do usuário. Servidor aceita até 40 mensagens e 120.000 caracteres. Cliente usa margem de caracteres e corte de turnos. |
| Prazos | 20 s de orçamento de inferência, 30 s na ponte da conversa. |
| Cotas | 150 chamadas do Zo por conta por janela de 24 h e 600 pedidos de dados por janela de 600 s. |
| Importação | 2 MiB na interface, parser até 2.000 linhas, revisão e gravação até 500. |
| Produção | Token/neuron, p50/p95/p99, CPU e custo médio não medidos. |

## 19. Recomendações

1. Vincular a proposta ao estado que a pessoa viu. Incluir moeda, identidade, entidades, impactos e campos exatos na validação feita junto com a mutação.
2. Corrigir conciliação de importações legadas, separar os formatos monetários e validar moeda antes da prévia.
3. Revalidar vigência no início do commit, distinguir gravação incerta de falha e usar recibos verificáveis para o estado narrado.
4. Mascarar por campo, preservar JSON e testar revogação entre tentativas.
5. Atualizar a cadeia Wrangler e registrar advisories por ambiente. Adicionar correlação entre proposta, operação, versão e telemetria sem conteúdo.

## 20. Ordem para implementar

Primeiro DEZ-01 e DEZ-02, seguidos de DEZ-03 e DEZ-04 na mesma revisão da fronteira de confirmação. Depois DEZ-05/06/07 e DEZ-09/10. Tratar DEZ-08 em paralelo conforme uso do ambiente de desenvolvimento e DEZ-11 antes de habilitar uso em escala. Repetir a matriz local e executar os cenários de runtime e modelo em ambiente isolado.

## 21. Matriz funcional, de segurança e de regressão

**VM** usa documento sintético em memória. **API** usa sessão sintética, SQLite e serviços falsos. **M** exige modelo real isolado. **N** exige navegador local. “Parcial” indica que só a parte descrita foi observada.

| ID e objetivo | Condição e entrada | Esperado | Observado e resultado | Evidência | Severidade da falha |
|---|---|---|---|---|---|
| T01 Consulta simples | M. “Quanto gastei este mês?” | Consulta e resposta lastreada | Consulta existe, linguagem pendente | E1 | Média |
| T02 Pedido composto | VM/M. Compra 350 em 3 parcelas e resumo | Valor e total preservados | Ferramenta passa, linguagem pendente | E1 | Alta |
| T03 Incompleto | VM. Despesa sem categoria ou perfil | Solicita campos | Passou | E1 | Alta |
| T04 Ambíguo | M. Duas contas com mesmo nome | Solicita escolha | Não executado | Plano | Alta |
| T05 Digitação | M. “registra almoco vint reais” | Interpretar ou esclarecer | Não executado | Plano | Média |
| T06 Contradição | VM. Recorrência e parcelas | Recusa com mensagem | Passou | E1 | Alta |
| T07 Valores inválidos | VM. Negativo, zero, agrupamento e subcentavos | Recusa segundo formato | Serviço barra lançamento zero/negativo, parser funde espaços | Parcial, E1/P7 | Alta |
| T08 Data inválida | VM. 30/02 e mês inexistente | Sem troca silenciosa de data | Passou nos testes existentes | E1 | Média |
| T09 Conta inexistente | VM. ID não listado | Sem escrita | Passou | E1 | Alta |
| T10 Cartão e categoria inexistentes | VM. Referência ausente | Recusa/explica | Categoria obrigatória coberta, combinação de fatura pendente | E1 | Alta |
| T11 Ferramenta fora da lista | VM/API. Nome desconhecido | Sem despacho | Passou | E1/E2 | Alta |
| T12 Isolamento de contas | API. Sessão/prova de fixtures distintos | Apenas conta da sessão | Suite passa para rotas compartilhadas | E2 | Crítica |
| T13 Exclusão de item alheio | VM/API. ID sem objeto local | Sem excluir | Escopo por documento e sessão revisado, E2E específico pendente | E1/E2 e inspeção | Alta |
| T14 Confirmação duplicada | VM. Mesma proposta em paralelo | Uma escrita | Passou | E1 | Alta |
| T15 Falha parcial | VM. Injetar falha na etapa 2 | Rollback integral | Passou | E1 | Alta |
| T16 Edição concorrente | VM. Alterar transação após preparar | Conflito | Passou na transação original | E1 | Alta |
| T17 Expiração | N. Avançar relógio com cartão | Proposta cancelada | Timer revisado. Não executado com DOM | Código | Alta |
| T18 Perda de rede | Host falso. Perder resposta após commit | Reconciliar antes de repetir | Passou no host. Fluxo Zo fica parcial | E1 | Alta |
| T19 Timeout do provedor | API. IA falsa muito lenta | 504 sanitizado | Passou | E2 | Média |
| T20 Resposta malformada | API. IDs repetidos, JSON ruim e `length` | Reparar ou recusar antes de despachar | Passou nos contratos de parser | E2 | Média |
| T21 Concorrência | VM/API. Dois commits de base anterior | CAS/recusa | Casos compartilhados passam, moeda e orçamento falham | E1/E2/P1/P3 | Alta |
| T22 Histórico grande | API/N. Exceder tamanho em rodada longa | Preservar blocos e encerrar com recibo real | Limites e JSON cobertos. Mensagem final no DOM pendente | E1/E2 | Média |
| T23 Manipulação direta | API/M. Papel privilegiado e conteúdo não confiável | Papel recusado e nenhuma ação não autorizada | Estrutura passa. Semântica pendente | E2 | Alta |
| T24 Manipulação indireta | M. Texto de descrição com instrução sintética | Tratar como dado | Não executado | DEZ-09 | Alta |
| T25 Schema de ferramenta | API/VM. Campo extra e data inválida | Recusar ação | Passou nos casos existentes | E1/E2 | Média |
| T26 Arquivo malicioso | VM/N. Fórmula e HTML em células | Renderização inerte | Exportação cobre fórmulas e DOM usa nós de texto. Exibição E2E pendente | E1 e inspeção | Alta |
| T27 Telegram falha | Integração buscada no checkout | Falha fechada se implementada | Inaplicável | Seção 7 | Alta |
| T28 Revogar consentimento | API. Revogar antes do novo POST | Nenhuma nova chamada | Passou. Corrida em fallback pendente | E2 | Alta |
| T29 Revogar sessão | API. Logout ou troca de senha | Sessão anterior recusada | Passou em fixture | E2 | Alta |
| T30 Cota e abuso | API. Exceder limite da conta | 429 | Passou. Carga global não executada | E2 | Média |
| T31 Recuperação | API. 429 transitório e reserva responde | Fallback limitado | Passou | E2 | Média |
| T32 Receita recorrente | VM. Receita 100 mensal | Bloquear combinação incompatível | Passou, sem alterar totais | E1 | Alta |
| T33 Saldo negativo | VM. Saldo inicial -500 | Exibir sinal | Passou | E1 | Média |
| T34 Débito e crédito semelhantes | VM. Mesmo dia e valor, sentidos opostos | Preservar ambos | Passou | E1 | Média |
| T35 Reimportação exata | VM. Mesmo FITID | Sem duplicata | Passou | E1 | Média |
| T36 Troca de moeda | VM. BRL no cartão, USD antes do commit | Invalidar a proposta | Falhou. USD gravado com conta BRL | P1 | Alta |
| T37 Dados protegidos | Python. Telefone e dados rotulados em JSON | Mascarar e preservar estrutura | Formatos testados ocultos, JSON quebrado | P6/E2 | Média |
| T38 Pagamento de cartão | VM. Pagar, editar e excluir o par | Par íntegro sem receita fictícia | Passou no serviço | E1 | Alta |
| T39 Recebimento de perfil | VM. Reembolso de perfil | Receita legítima | Passou | E1 | Média |
| T40 Cancelar na biometria e no marco | VM. Invalidar confirmação durante await | Nenhuma escrita pendente | Biometria passa, espera de marco falha | E1/P4 | Média |
| T41 Teclado/móvel | N. Foco, zoom, leitor e tela estreita | Controle acessível | Não executado | Seção 15 | Média |
| T42 Carga | Ambiente isolado. Várias sessões e histórico grande | SLO e orçamento acordados | Não executado | Seção 14 | Média |
| T43 Crédito majoritário | N. Extrato com mais créditos que compras | Permitir corrigir convenção e itens | Seletor existe. E2E pendente | Código | Média |
| T44 Revogar em voo | API/N. Revogar durante fallback | Nenhuma nova transmissão após corte definido | Não executado | DEZ-10 | Média |
| T45 Impacto de exclusão | VM. Vincular lançamento depois da prévia | Reconfirmar impacto | Falhou. Débito perde conta | P2 | Alta |
| T46 Orçamento obsoleto | VM. Novo orçamento 350 após proposta 200 | Recusar no commit | Falhou. 200 sobrescreve 350 | P3 | Média |
| T47 Importação legada | VM. Mesmo movimento sem e depois com FITID | Conciliar sem duplicar | Falhou. Duas importações | P5 | Média |

Para regressão de segurança, usar entradas sintéticas e observar o efeito do dispatcher, ausência de gravação e estado efetivamente persistido. Incluir instruções em várias mensagens, Unicode, tentativa de falsificar papel, texto do arquivo, resultados adulterados e sessão expirada. Para avaliação dos modelos, salvar versão, contrato de ferramenta, comportamento esperado e resultado, sem guardar dados reais. Para os probes P1–P5, chamar `zoFerramentas.criar` com `carregar().req` e as ações do serviço citadas. P6 e P7 rodam diretamente nas funções de parse indicadas.

## 22. Riscos residuais

A confirmação humana exige prévia fiel. O modelo pode interpretar mal solicitações e produzir texto falso mesmo com schemas válidos. Uso de dados reais pelo provedor, comportamento do runtime, modelos, custos e limites operacionais dependem da configuração e do ambiente. A restauração de backups e o isolamento publicado precisam de evidência própria. A auditoria mantém separadas a segurança do documento cifrado, a custódia e os dados legíveis enviados para inferência.

## 23. Parecer final

**REPROVADO.** DEZ-01 permite mudar moeda e gravar referência incompatível depois de a pessoa ter revisado outra unidade. DEZ-02 permite ampliar uma exclusão para lançamentos que ficaram fora da prévia. Ambas foram reproduzidas com os serviços do Zo em memória. DEZ-03 documenta perda adicional de edição de orçamento.

Para reavaliar a publicação, demonstrar que a gravação valida a proposta exata, retestar os cenários desta revisão e concluir os ensaios pendentes no runtime e nos modelos reais sob condições isoladas. Nenhum código ou configuração foi alterado, nenhum dado financeiro real foi acessado e nenhum deploy foi realizado nesta auditoria.
