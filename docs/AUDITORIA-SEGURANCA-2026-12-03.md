# Auditoria de segurança e funcionamento — 03/12/2026

## Resultado e escopo

**O projeto passa nas verificações locais executadas, mas ainda tem riscos de perda de histórico, privacidade e disponibilidade. Não é possível atestar segurança integral da produção.** Há uma vulnerabilidade publicada na ferramenta de desenvolvimento, um problema reproduzido no limite do contato e pendências operacionais descritas abaixo.

Base: checkout `6f4b2c0c544e6e65f442eb9cacb7ed6b50a40a72`, versão 3.20.0, incluindo as alterações locais já existentes em `ui/portfolio.html`, `ui/src/portfolio.css` e `vite.config.ts`. Esta auditoria não alterou a implementação, não atualizou dependências e não publicou versões. Foram acrescentados este relatório, scripts de reprodução e evidências datadas. Os arquivos e relatórios anteriores foram preservados.

Método: revisão dos caminhos de entrada, autenticação, criptografia, banco, exportação, IA, publicação e backup; execução das suítes existentes; reproduções locais adicionais; compilação; consulta de vulnerabilidades; empacotamento Workers; HTTP público e metadados operacionais. Testes locais usam dados fictícios. Não foram executados ataques de carga, exclusões ou alterações de contas reais.

“Verificado” significa que a evidência indicada foi obtida. Não significa cobertura de todos os estados possíveis, auditoria independente de primitivas criptográficas, pentest exaustivo ou certificação. Nenhum item solicitado foi silenciosamente tratado como aprovado: as limitações estão discriminadas por assunto.

## Achados que exigem atenção

### F01 — Dependência vulnerável na cadeia Wrangler/Miniflare

**Prioridade: corrigir em breve. Severidade do advisory: alta; alcance confirmado: ferramentas de desenvolvimento.** `package.json:25` fixa Wrangler 4.157.0; `package-lock.json:2735` inclui `ws` 8.21.0. O `npm audit` de hoje identifica GHSA-37g9-w4hg-h9qr / CVE-2026-140009: exaustão de memória por respostas automáticas Pong, corrigida na linha 8.x em 8.23.0. Os três resultados altos (`ws`, `miniflare`, `wrangler`) representam uma vulnerabilidade propagada, não três falhas independentes. [Advisory do projeto](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr).

O npm aponta atualização do Wrangler para 4.171.0 como solução disponível. Atualizar o pacote e o lockfile, conferir a versão transitiva e repetir testes/builds/dry-run. Não foi demonstrada exploração desse pacote no Worker Python publicado: a dependência está na cadeia local de ferramentas. Expor um servidor de desenvolvimento vulnerável amplia o risco. A versão do Wrangler no workflow de backup também está defasada em relação à versão local; deve ser revisada, sem presumir que `d1 export` exponha um servidor WebSocket.

Evidência: `audit-20261203-deps.json`. Nenhum exploit de esgotamento de memória foi executado.

### F02 — Troca de senha aceita omissão do histórico e apaga cópias existentes

**Prioridade: corrigir em breve. Impacto: perda das versões recuperáveis.** Em `api/src/nucleo.py:861`, a ausência de `historico` vira lista vazia. A troca de senha chama a validação com `completo=False` (`:1625`) e substitui o histórico, começando por apagá-lo (`:892`). Um cliente antigo autenticado consegue trocar a senha com sucesso e eliminar as cópias anteriores sem enviar o histórico recifrado.

Reprodução atual: histórico com 1 versão → `PUT /api/conta/senha` sem histórico → HTTP 200 → histórico com 0 versões. Isso não dá acesso a outra conta e não apaga o documento atual. O cliente atual recifra as cópias legíveis, e seus testes passam. A compatibilidade destrutiva com clientes antigos continua deliberadamente habilitada. Além disso, `ui/js/bridge/host-web.ts:454` descarta silenciosamente as cópias que não consegue decifrar durante a troca.

Recomendação: recusar omissão/incompletude por padrão; permitir descarte somente com confirmação explícita das versões afetadas. A regra deve distinguir histórico enviado em etapas de histórico ausente. Não conservar indefinidamente cópias acessíveis com uma chave comprometida como solução improvisada.

Evidência: `scripts/auditoria-20261203.py` e `audit-20261203-reproducoes.json`. A correção anterior protege o cliente atual, mas não elimina esse risco residual.

### F03 — Um IP pode esgotar a cota compartilhada do formulário de contato

**Prioridade: corrigir em breve. Impacto: indisponibilidade temporária para outros visitantes.** Em `api/portfolio/src/contato.ts:168`, as cotas por IP e compartilhada são consumidas em paralelo, antes da validação dos campos e do CAPTCHA. Mesmo quando o IP já está bloqueado, sua chamada continua consumindo `LIMITE_GERAL`.

Reprodução sem rede, com limitadores simulados seguindo os limites configurados: dez pedidos `{}` do mesmo IP produziram dois HTTP 400 e oito HTTP 429; a primeira tentativa de outro IP recebeu 429. Nenhum CAPTCHA válido foi necessário. Um cliente HTTP pode fornecer `Origin`; essa verificação protege o navegador contra requisições entre origens, mas não autentica robôs.

Recomendação: bloquear por IP antes de consumir a cota compartilhada e separar o limite barato de tentativas da cota de envios efetivamente validados. Preservar limites antes de chamadas pagas. Cobrir o caso de um IP bloqueado não esgotar a cota de outros.

Há também uma diferença de configuração: `api/portfolio/wrangler.toml:36` chama o limite de “10 por minuto no total”, porém esse binding é aproximado e separado por localização Cloudflare. Não constitui um teto mundial rígido de custo/envios. Para isso, usar coordenação global apropriada e limites do fornecedor. Essa conclusão decorre da semântica documentada, não de um teste distribuído. [Documentação Cloudflare](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

Evidência: `scripts/auditoria-contato-20261203.mjs` e `audit-20261203-contato.json`.

### F04 — Parâmetros públicos identificam contas legadas PBKDF2

**Prioridade: tratar no plano de migração. Impacto: privacidade.** `api/src/nucleo.py:675` responde `pbkdf2` para uma conta antiga e `argon2id-1` para um e-mail inexistente. Isso permite confirmar a existência das contas ainda não migradas. O limite por IP reduz a velocidade, mas não remove a informação.

Reprodução local confirmou a diferença. Não foi feita enumeração de usuários reais nem medida a população legada. Não expõe diretamente senha ou lançamentos. A migração no próximo login reduz o problema, mas contas inativas podem permanecer identificáveis. Não alterar arbitrariamente sal/KDF de contas existentes: isso pode impedir a abertura dos dados. Planejar uma resposta pública menos discriminatória e a retirada segura do legado.

Evidência: `audit-20261203-reproducoes.json`. Achado já conhecido, ainda presente.

### F05 — Chamadas externas do adaptador Python sem limites efetivos de leitura e espera

**Prioridade: robustez e disponibilidade.** `api/src/entry.py:91`–`:102` aguarda `fetch`/`r.text()` sem timeout explícito nesses métodos. Em `http_post_json`, cortar o texto para 2.000 caracteres ocorre depois da leitura integral. Isso não limita a memória consumida durante a resposta.

Os destinos são serviços fixos, o que reduz a superfície: não foi identificada uma URL arbitrária controlada pelo visitante nesses fluxos. O risco depende de lentidão, resposta anormal ou falha do fornecedor. Limitar tempo, tamanho durante leitura e cancelamento; ensaiar essas mudanças em Pyodide antes de publicar. O timeout específico de IA e o timeout do formulário TypeScript não resolvem estes métodos Python. Constatação estática; não foi provocado travamento de um fornecedor real.

## Verificações solicitadas

### 1. Funcionamento do Vite

`npm run typecheck`, `npm run build` e `npm run build:portfolio` passaram. O teste HTTP local confirmou HTML e transformação TypeScript pelo Vite. Servidor configurado em `127.0.0.1:5173`, porta estrita, sem exposição em todas as interfaces. O build gera os cabeçalhos e separa os arquivos do portfólio. Há alerta de tamanho: pacote principal de aproximadamente 608 kB, 187 kB comprimido. Não é, por si, falha de segurança.

### 2. Integração Vite com Python

`scripts/auditoria-http.py` passou usando banco temporário: proxy `/api` → servidor Python local, cadastro, sessão, gravação/leitura, conflito 409, origem indevida 403, anônimo 401 e `no-store`. Não prova OAuth, e-mail ou CAPTCHA externos. O ambiente local permite simulações deliberadas; não deve ser exposto publicamente.

### 3. Integração Python com Cloudflare

Dry-run de empacotamento do Worker passou em produção e prévia, com 378 módulos, D1 e AI identificados. O adaptador D1 usa `prepare`/`bind` e converte os comandos do SDK antes do batch. O dry-run não executa a aplicação em Pyodide nem valida todos os bindings em uma transação remota.

Produção usa o núcleo diretamente; a prévia habilita FastAPI (`API_FASTAPI=1`). Portanto, sucesso da prévia não implica igualdade de comportamento em todos os pedidos malformados na produção. Ambos os caminhos têm testes locais. As consultas públicas atuais responderam em produção e prévia, sem login.

### 4. Funcionamento da criptografia

Testes exercitam derivação independente de referência, AES-256-GCM, AAD vinculando conta e versão, rejeição de conteúdo adulterado, recuperação de cópias e troca de chave. Argon2id utiliza 64 MiB, três iterações e paralelismo 1; HKDF separa a chave de dados da prova de autenticação. IVs são gerados por WebCrypto. A ativação da proteção avançada agora troca o sal/chave e recifra documento/histórico: os testes confirmam que a custódia antiga não abre os dados novos.

**Limite essencial:** na recuperação padrão, quem obtém o banco e `SEGREDO` consegue recuperar a chave dos dados. É uma exceção deliberada à confidencialidade exclusiva do usuário. Na proteção avançada, a perda da senha pode tornar os dados irrecuperáveis; backups antigos ainda podem conter dados acessíveis com chaves antigas. Não houve auditoria matemática independente das primitivas ou garantia de limpeza completa de memória JavaScript.

### 5. Armazenamento no Cloudflare

O D1 de produção respondeu à consulta autenticada de metadados: 14 tabelas, 712.704 bytes, região ENAM, 1.350 consultas de leitura e 532 de escrita reportadas nas últimas 24 horas. Evidência: `audit-20261203-d1-info.json`. Isso confirma disponibilidade e atividade reportada pelo serviço; não certifica a integridade lógica de cada registro.

Persistência, conflitos e atomicidade foram exercitados em SQLite com as migrações do projeto. Não foi feito CRUD remoto autenticado com conta descartável nem restauração em D1 isolado nesta rodada. Não foram lidos registros privados de usuários.

### 6. Bugs

208 testes JavaScript e 177 testes Python passaram, sem falhas. F02 e F03 foram reproduzidos à parte: uma suíte passar não exclui defeitos fora de suas asserções. O caso de revogação durante gravação agora retorna 409 e preserva a versão anterior, confirmado pela reprodução nova.

### 7. Falhas de segurança

F01–F05 discriminam dependência vulnerável, perda de histórico, disponibilidade, enumeração e robustez externa. Não foi confirmado acesso anônimo aos documentos nem acesso cruzado entre contas nos caminhos testados. Isso não constitui afirmação de ausência de outras vulnerabilidades.

### 8. Perda, comprometimento, adulteração e veracidade dos dados

Versionamento otimista e transações evitam sobrescritas concorrentes nos casos testados; AES-GCM detecta alterações sem a chave. F02 permanece um caminho de perda de cópias. O marcador de versão do navegador ajuda contra rollback, mas não é um registro externo inviolável: um navegador novo não conhece todo o histórico anterior.

Criptografia prova autenticidade em relação à chave, não a veracidade econômica de um lançamento. O cliente autorizado calcula e cifra o documento; quem controla esse cliente/chave pode inserir dados financeiramente falsos na própria conta. O servidor não consegue conferir totais dentro do documento cifrado. Uma necessidade de prova contábil independente exige outra arquitetura de evidências.

O [backup de 03/12](https://github.com/lukasdelpiero/zozo/actions/runs/47056699664) terminou com sucesso, inclusive exportação/conferência/cifragem e upload do artefato. O artefato informado tem 508.823 bytes, não estava expirado e expira em 02/01/2027. A etapa opcional do rclone foi **pulada**. Os outros dois runs mais recentes consultados também tiveram sucesso. Isso não comprova uma segunda cópia externa ou uma restauração funcional; o conteúdo cifrado não foi baixado nem decifrado.

### 9. Proteção e privacidade dos usuários

Documentos financeiros são cifrados; metadados de conta, como e-mail, não têm a mesma proteção. Eventos evitam registrar conteúdo financeiro/senhas nos caminhos revisados. F04 e a custódia padrão impedem afirmar sigilo absoluto. A IA recebe o conteúdo selecionado após consentimento e máscara heurística, que pode falhar; os avisos atuais reconhecem essa limitação.

### 10. Acesso não autorizado

Rotas protegidas obtêm a identidade da sessão e exigem prova de senha; o cliente não escolhe o dono por um campo arbitrário de e-mail. Cookies seguros, verificação de origem, validade das sessões e testes de isolamento estão presentes. API pública de documento respondeu 401 sem sessão em ambos os ambientes. Não foi realizado pentest autenticado remoto entre duas contas.

### 11. Exposição dos dados do usuário e lançamentos

Não foi observado retorno de documentos por acesso anônimo nos testes executados. Chaves da sessão ficam cifradas no armazenamento local, mas um script malicioso executando na origem durante uma sessão pode atuar como o usuário. Custódia, exportações locais e dados voluntariamente enviados à IA são fronteiras relevantes. Não foi feita análise forense do histórico de logs/backups da produção.

### 12. Segurança ao gerar PDF

`ui/js/pages/boleto.ts:313` usa DOM e `window.print()`, sem serviço remoto que receba HTML para converter em PDF. O nome é normalizado; os caminhos revisados não usam interpolação de dados em `innerHTML`. Isso reduz o risco de injeção e SSRF típicos de renderizadores no servidor.

O PDF salvo é legível, sem cifragem nem assinatura digital de integridade financeira. Não foi produzida e inspecionada uma impressão em cada navegador nesta rodada; layout, conteúdo oculto pelas regras de impressão e compatibilidade permanecem verificações de navegador.

### 13. Segurança ao gerar CSV

`ui/js/pages/perfil.ts:283` gera o CSV no aparelho; testes passaram para neutralização de fórmulas, aspas, delimitadores e rejeição de data inválida. Há aviso de arquivo não cifrado. Não foi validado o comportamento em todas as versões/localidades de Excel e LibreOffice, nem a reimportação após edição por terceiros. O arquivo não tem assinatura que impeça adulteração posterior.

### 14. Segurança do login

Revisados sessão, prova, limites de tentativas, Turnstile, TOTP/códigos de backup, WebAuthn, recuperação e Google. Testes negativos incluem assinatura inválida, domínio/ação do CAPTCHA, tokens e códigos reutilizados. F04 continua. Testes externos completos de Google, entrega de e-mail e autenticadores físicos não foram executados nesta rodada.

### 15. SQL Injection em banda

Consultas dos caminhos revisados usam parâmetros; `BancoD1._comando` faz `prepare` e `bind`. As interpolações SQL encontradas no núcleo são expressões internas constantes, sem concatenação de campos HTTP. Não foi identificado um caminho para UNION/error-based injection. A análise não substitui fuzzing completo de todas as rotas.

### 16. SQL Injection inferencial

A separação entre comando SQL e valores é a mesma defesa para condições booleanas e temporais. Não foi encontrada construção de SQL pelo visitante. A enumeração de F04 é diferença funcional explícita na resposta, e não uma SQL Injection. Não foi feito ataque temporal contra a produção.

### 17. SQL Injection fora de banda

Não foi encontrado caminho de entrada controlando SQL ou funções de exfiltração por rede. Não foram enviados payloads OOB nem usados domínios de coleta contra o banco real. Ausência de um caminho identificado não equivale a teste de todas as capacidades do provedor.

### 18. Injeções além do SQL

Busca e revisão dos caminhos de aplicação não encontraram execução de comandos, `eval`, desserialização por pickle ou shell controlado por entrada HTTP. O contato usa destinatário fixo, validação de e-mail e corpo textual, evitando transformá-lo em relay arbitrário ou HTML injetável. Importadores têm validação e limites; as saídas de IA passam por esquema e lista de ferramentas. Esses controles não tornam textos externos confiáveis.

### 19. XSS

DOM construído por nós/texto, CSP restritiva, ausência de sinks de HTML controlados pelo usuário nos caminhos revisados e exportação escapada. `'wasm-unsafe-eval'` serve ao Argon2id e não é a liberação de `eval` JavaScript. A busca encontrou `outerHTML` como leitura em uma ferramenta de design, não atribuição de entrada não confiável. Não houve fuzzing de DOM em múltiplos navegadores.

### 20. Quebra de autenticação e controle de acesso

Isolamento por sessão, provas, proteção da demonstração e revogação concorrente passaram nos testes. Há uma decisão de produto importante: **sem TOTP, sessão válida e prova permitem excluir a própria conta, mesmo com WebAuthn cadastrado, sem uma nova assertion biométrica**. A reprodução retornou 204. A interface não promete biometria em todas essas ações; portanto isso não é reportado como bypass de uma exigência existente. Para reduzir o impacto do roubo de sessão/prova, considerar reautenticação vinculada à ação no servidor. A biometria local do Zo não oferece essa garantia sozinha.

### 21. Falhas de configuração e lógica

Produção exige e-mail configurado, desativa `workers.dev` e URLs de versão; prévia tem banco/domínio próprios e permite cadastro sem e-mail quando o serviço não está configurado. Essas diferenças são deliberadas e exigem segregação operacional. O formulário falha fechado sem os bindings/segredos. F03 mostra uma divergência real entre a cota anunciada e sua semântica. Não foi verificado se cada configuração do painel coincide com os arquivos locais.

### 22. Ataques hackers

A avaliação cobre vetores concretos nas seções de autenticação, autorização, injeção, XSS, dependências, exaustão e manipulação. Não existe resultado técnico “imune a hackers”; comprometimento do dispositivo, conta administrativa ou cadeia de publicação continua fora da proteção oferecida pela cifragem do documento.

### 23. DoS, DDoS e automação por IA

Há limites por IP/conta, tamanho de corpo, histórico, saída e tentativas. Permanecem F01, F03 e F05; limites no Python também consomem trabalho/banco antes de rejeitar. Proteção distribuída requer regras de borda e limites de custo efetivos, que não foram inspecionados no painel. Não foi realizado teste de carga ou DDoS. Um ataque automatizado por IA está sujeito a essas mesmas fronteiras; CAPTCHA não é prova de ausência de automação.

### 24. Segurança do assistente de IA

Consentimento versionado, máscara de dados, rejeição de papel de sistema enviado pelo cliente, esquema fechado de ferramentas, confirmação de escrita, propostas de uso único, verificação de estado e operações compostas atômicas estão cobertos por testes. A revogação do consentimento e a saída impedem gravações tardias nos testes. O texto do modelo não determina sozinho que uma gravação ocorreu.

Ainda existem risco de prompt injection, erro semântico e divulgação de dados não reconhecidos pela máscara. Limites por conta não equivalem a teto global de custo. Não foi rodada bateria adversarial nos modelos reais do Workers AI nesta sessão.

### 25. Certificados, modos e funções que comprometem segurança

As requisições HTTPS públicas concluíram com validação TLS bem-sucedida e cabeçalhos de segurança presentes na raiz. Não foi encontrado `verify=False` nos caminhos revisados. Modo de simulação é restrito pelo host; há teste de ausência em produção. Prévia aberta não deve guardar dados reais. Não foi feita varredura de protocolos/cifras TLS, CAA, DNSSEC, configuração de origem ou renovação. Não foi encontrado segredo reconhecível pelos padrões examinados nos arquivos rastreados; isso não é auditoria de todo o histórico Git. `api/.dev.vars` existe localmente e está fora do rastreamento; seu conteúdo não foi exposto.

### 26. Alteração e manipulação do código

Lockfiles, dependências exatas, instalação limpa na publicação de produção, `--no-install` para Wrangler, scripts npm desabilitados por configuração e Actions fixadas por SHA reduzem risco de cadeia de fornecimento. O verificador de dependências compara metadados, não prova integridade de todo arquivo instalado. F01 demonstra que fixação não dispensa atualização.

A leitura de proteção do branch `main` foi negada ao conector GitHub com HTTP 403, `Resource not accessible by integration`. **Não foi possível verificar branch protection**, revisões obrigatórias ou restrições administrativas. Isso não prova que estejam ausentes. Não foi verificado MFA/escopo de todos os tokens de publicação. Um atacante que publica JavaScript da própria origem pode capturar dados após decifragem; CSP não bloqueia código malicioso autorizado nessa origem.

### 27. Funcionamento das funções

Suítes exercitam dados, faturas, recorrências, importação, lixeira, autenticação, exportação, criptografia e IA. TypeScript e mypy passaram; mypy verificou oito arquivos de origem configurados. Não foi produzido relatório quantitativo de cobertura por função/ramo. Não há base para afirmar que cada função foi executada em todas as condições.

### 28. Comportamento das ações

Testes verificam conflitos, ações compostas, confirmação única, descarte de propostas obsoletas e encerramento da sessão. O teste HTTP confirma efeitos de gravação no banco local. A geração real de PDF, biometria física, entrega de e-mail e toda a navegação visual não foram repetidas de ponta a ponta. O formulário foi testado com fornecedores simulados, sem envio de mensagens reais.

### 29. Inconsistências

Destacam-se F03, a diferença FastAPI/prévia versus núcleo/produção e descrições antigas de PBKDF2: `host-web.ts:39` ainda fala em migração ao trocar a senha, embora exista migração no login. Relatórios de novembro descrevem estados anteriores e não devem ser usados como status atual. O checkout auditado não é necessariamente o código atualmente publicado nem o `main` usado pelo backup.

### 30. Redundâncias

Há validação na interface, no núcleo e adicionalmente no FastAPI. Isso é defesa em profundidade, mas pede testes de equivalência para evitar deriva entre ambientes. Repetição de bindings em ambientes Wrangler é necessária; não deve ser removida como mera duplicação. Não foi feita eliminação de código durante a auditoria.

### 31. Partes legadas

PBKDF2 e versões antigas do documento precisam continuar legíveis até migração segura. A aceitação de cliente antigo em F02 tem consequência destrutiva e merece descontinuação explícita. Scripts de reprodução de novembro afirmam o comportamento vulnerável da época e não são testes de regressão atuais. Não executar suas asserções antigas como critério de aprovação.

### 32. Partes mal escritas ou difíceis de manter

O núcleo concentra muitas rotas e regras; o frontend mantém acoplamento pelo objeto global `ZoZo`. Isso dificulta revisão e teste isolado, sem provar vulnerabilidade por si só. Capturas silenciosas como a omissão de histórico em `host-web.ts:454` escondem perda de material de recuperação. Priorizar contratos explícitos, resultados de erro observáveis e extração gradual de responsabilidades.

### 33. Partes mal otimizadas

O pacote inicial principal excede o aviso de 500 kB do bundler; documento financeiro inteiro é cifrado/transferido em cada salvamento. Essas escolhas podem aumentar latência, memória e custo com contas grandes. O portfólio tem CSS separado, aproximadamente 36,65 kB, e JavaScript pequeno. Não foram feitos benchmarks representativos em celulares, perfis de CPU ou carga multiusuário; otimizar após medição, preservando atomicidade e formato criptográfico.

### 34. Partes mal integradas

Vite/Python local e empacotamento Workers passaram. Os pontos que ainda pedem ensaio integrado são Pyodide/D1 transacional, recuperação real, provedores externos, diferenças entre produção e prévia e restauração de backup. Não há evidência suficiente para declarar esses percursos completamente validados somente pelo build.

## Evidências executadas nesta rodada

| Verificação | Resultado |
|---|---|
| `npm test` | 208 passaram, zero falhas, zero ignorados; `audit-20261203-tests.log` |
| `npm run typecheck` | Passou |
| `npm run build` / `build:portfolio` | Ambos passaram; aviso de tamanho no app |
| `uv run python -m unittest discover -s tests` | 177 passaram; `audit-20261203-api.log` |
| `uv run python -m mypy` | Passou, oito arquivos |
| `scripts/auditoria-http.py` | Integração local passou |
| Worker principal, produção e prévia, `deploy --dry-run` | Ambos passaram; logs `audit-20261203-worker*.log` |
| Worker portfólio, produção, `deploy --dry-run` | Passou; `audit-20261203-portfolio.log` |
| `npm audit --json` | Três pacotes afetados pelo mesmo advisory alto; `audit-20261203-deps.json` |
| Consulta de versões do lock Python ao PyPI | 27 consultadas, zero avisos retornados, zero erros; `audit-20261203-python-deps.json` |
| Reproduções locais adicionais | F02, F03, F04; decisão sobre WebAuthn; correção de revogação |
| HTTP produção/prévia | Público 200, documento anônimo 401, parâmetros de e-mail fictício 200; TLS validado |
| D1 produção | Consulta de metadados bem-sucedida; sem leitura de registros privados |
| GitHub backup | Run atual e artefato confirmados; rclone pulado |
| Proteção do branch GitHub | Não verificável com a permissão do conector (403) |

A consulta PyPI cobre os avisos retornados por essa fonte para as versões exatas, não toda vulnerabilidade possível. Os testes locais substituem serviços externos em diversos caminhos; seus resultados não comprovam entrega externa nem configuração de painel.

## Pendências para encerrar a validação operacional

1. Corrigir F01–F03 e repetir suas reproduções como testes do comportamento desejado; planejar F04 e limitar I/O de F05 no runtime real.
2. Executar fluxo completo na prévia com contas descartáveis: cadastro/confirmar e-mail, Google, TOTP/WebAuthn, gravação/leitura D1, rotação, recuperação, histórico, exportações e isolamento entre duas contas.
3. Restaurar backup cifrado em ambiente isolado e conferir a abertura de documentos e histórico com credenciais de teste. Verificar posse/utilidade da chave privada age, alertas de falha e segunda cópia. Não restaurar sobre o D1 de usuários.
4. Conferir no painel WAF, limites de borda/custo, TLS, domínios do Turnstile, tokens, MFA administrativa e proteção de branch. A permissão negada pelo GitHub precisa ser suprida para essa verificação; não implica autorização para alterar essas regras.
5. Ensaiar carga limitada e falhas de fornecedores em ambiente próprio; validar PDF/CSV nos navegadores e planilhas suportados.

Essas etapas estão declaradas como pendentes, não aprovadas. O relatório não promete ausência de perda, adulteração ou invasão.
