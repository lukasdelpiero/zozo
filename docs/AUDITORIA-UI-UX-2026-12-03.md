# Auditoria de frontend e UI/UX do ZoZo

**03/12/2026 · ZoZo 3.20.0 · ramo `correcao-login-e-seguranca`, HEAD `6f4b2c0`**

Tailwind CSS e TypeScript funcionam na versão auditada. Os dois builds foram gerados e a suíte JavaScript passou com **208 testes**. No navegador, com dados fictícios, a navegação entre páginas, o retorno de foco do painel móvel e os nomes dos interruptores de Investimentos funcionaram nos cenários testados.

As correções mais urgentes são restaurar o foco visível na edição de contas, ajustar o texto do botão que abre o ZoZo no portfólio móvel e impedir que uma leitura antiga reabra um painel depois que a pessoa já saiu da página. O carrossel do portfólio também solicita animação de rolagem quando a pessoa prefere movimento reduzido.

## Escopo e procedimento

A auditoria cobre o aplicativo, suas páginas públicas e o portfólio, incluindo a fronteira do formulário de contato. O typecheck examinou os arquivos configurados e a leitura manual foi guiada pelos fluxos e pelos achados. O código lido inclui as alterações locais preexistentes em `ui/portfolio.html`, `ui/src/portfolio.css` e `vite.config.ts`. Elas fazem parte dos resultados. As referências de linha apontam para essa cópia. A análise da API se limita aos testes e aos contratos usados pela interface.

1. Inventariei as entradas HTML, CSS, TypeScript, testes e configuração de CI. Comparei os achados anteriores com o estado atual e com a [resposta de novembro](AUDITORIA-RESPOSTA-2026-11-03.md).
2. Executei typecheck, testes Node e builds separados. Inspecionei os arquivos gerados para verificar prefixo, camadas, variantes, tamanho e vinculação entre HTML e CSS.
3. Usei o Chromium integrado com Vite local e a conta fictícia do **Modo teste**. A porta atingível pelo navegador foi a 5178. Inspecionei DOM, estilos calculados, foco, árvore de acessibilidade e apresentação visual em viewports selecionados.
4. Exercitei em Node, com os módulos reais e dependências mínimas simuladas, a resolução fora de ordem no roteador e a opção de rolagem usada pelo carrossel.
5. Revisei o código que sustenta formulários, rotas, animações, seleção e renderização de listas, além dos contratos entre TS, JS, HTML e a API.

### Verificações executadas

| Verificação | Resultado |
|---|---|
| `npm run typecheck` | Sem diagnósticos |
| `npm test` | **208 aprovados**, 0 falhas, 0 ignorados, aproximadamente 29,7 s |
| `npm run build` | Build do aplicativo concluído. Aviso de chunk acima de 500 kB |
| `npm run build:portfolio` | Build independente concluído |
| `git diff --check` antes do relatório | Sem alertas nas alterações locais |
| Roteador e carrossel em Node | Os defeitos D03 e D04 foram reproduzidos |
| API local, suite `test_*.py` | **177 aprovados**, aproximadamente 18,2 s |

Versões observadas na execução. Node 26.10.0, npm 11.19.1, Vite 8.3.3, Tailwind e plugin 4.3.3, TypeScript 7.0.2. Os builds foram direcionados para pastas temporárias. Para as evidências de produto, usei a versão servida pelo Vite. Os tamanhos de produção vieram dos artefatos minificados.

### Cobertura no navegador

| Jornada | Resultado e evidência |
|---|---|
| Entrada e modo fictício | Tela inicial apresentou aviso amigável quando a API estava indisponível. O painel de testes abriu e a opção de dados de exemplo montou o Dashboard |
| Navegação principal | Abertura de Dashboard, Transações, Contas, Investimentos, Categorias, Recorrências e Perfis. Voltar e Avançar entre Recorrências e Perfis ajustaram URL e título |
| Busca de transações | A busca por “Sofá” exibiu ocorrências correspondentes com destaque |
| Gráfico do Dashboard | Home e seta direita mantiveram foco no gráfico e preencheram a região de anúncio com data, gasto e orçamento do ponto |
| Transações a 375 px | Enter em uma linha abriu o painel. O foco entrou no `h2`, o conteúdo coberto ficou `inert` e o botão Fechar devolveu o foco à linha |
| Transações a 320 px | Documento com 320 px de largura. Área principal com 305 px disponíveis e 305 px de largura interna. A jornada amostrada abriu o diálogo da fatura e expôs a região nomeada da prévia |
| Investimentos a 1280 px | Dois interruptores tiveram nomes individuais. Espaço desmarcou uma conta, exibiu “1 conta oculta” e preservou o foco no interruptor |
| Contas e Configurações | Edição de conta confirmou o defeito de foco D01. Configurações abriu com as opções Geral, Conta e Segurança. Esc fechou o diálogo e devolveu o foco ao acionador |
| Salto de navegação | “Pular para o conteúdo” do aplicativo moveu o foco para `main#main` |
| Páginas públicas | Sobre, Termos e Privacidade abriram e expuseram os respectivos títulos na árvore de acessibilidade |
| Portfólio | Cabeçalho medido a 320, 375, 768 e 1280 px. Carrossel avançou a 320 px. Enviar o formulário vazio marcou os quatro campos, exibiu o erro e focou Nome, sem envio |

## Achados e critérios de correção

**Prioridade P1** indica barreira de uso relevante. **P2** indica defeito ou melhoria com efeito direto numa jornada. **P3** indica custo, consistência ou manutenção. A evidência identifica o meio de confirmação de cada item.

| ID | Prioridade | Achado | Evidência |
|---|---|---|---|
| D01 | P1 | O campo de edição no lugar recebe foco sem indicador visual | Navegador e código |
| D02 | P2 | Texto do botão “Abrir o ZoZo” transborda a altura do botão móvel | Navegador, captura e geometria |
| D03 | P2 | Seleção antiga pode abrir o painel após sair e voltar à mesma página | Reprodução isolada do roteador |
| D04 | P2 | Carrossel ignora movimento reduzido na rolagem dos botões | Código e reprodução isolada |
| D05 | P2 | Esteira de tecnologias se move continuamente e pausa apenas com mouse | Código |
| D06 | P2 | Contraste baixo em tokens informativos e de ação | Cálculo e código |
| D07 | P2 | Contato recebe erros do servidor sem levar foco ao campo rejeitado | Código |
| D08 | P2 | Pacote inicial de JS e CSS das páginas públicas carregam código amplo | Artefatos de build |
| D09 | P3 | Navegação de seções desaparece no portfólio abaixo de 900 px | Estilo calculado e HTML |
| D10 | P3 | Arquivos pesados e fontes concorrem no início do portfólio | Artefatos e HTML |
| D11 | P3 | Módulos globais e lacunas de tipagem dificultam o isolamento | Código e configuração |
| D12 | P2 | A CI não exerce navegação, layout e árvore de acessibilidade em Chromium | Workflow e testes |

### D01 · Edição no lugar sem foco visível

Em Contas → Nubank, com o campo **Nome da conta** focado por Tab, o navegador mostrou `:focus-visible` ativo, `outline-style: none`, `box-shadow: none` e borda transparente. A classe compartilhada `noLugar` remove o destaque e também é reutilizada pelo botão de valor que dá acesso à edição monetária. O efeito é diferente do foco de Nome e Valor no painel principal de transações, que recebeu a correção anterior. [pecas.ts](../ui/js/components/pecas.ts#L357) · [inline.ts](../ui/js/components/inline.ts#L34)

**Aceite.** Ao tabular pelos campos e pelo botão de edição monetária, deve haver destaque perceptível e estável. Uma borda colorida no espaço já reservado mantém a intenção de edição discreta. Verificar o campo normal e o botão de valor antes e depois de ativar a edição. [WCAG 2.2, foco visível](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html)

### D02 · Rótulo do botão transborda em 320 e 375 px

O botão do cabeçalho mede **36 px** de altura. A 320 e 375 px, o rótulo quebra com altura de conteúdo de **43 px**, em linhas de 21,7 px. Na captura de 375 px, “ZoZo” ultrapassou a caixa roxa. A 768 e 1280 px, a altura do conteúdo ficou em 36 px. A regra base dá 36 px de altura aos links de ícone e o CTA reutiliza essa regra, podendo encolher dentro da faixa. [portfolio.css](../ui/src/portfolio.css#L59)

**Aceite.** Priorizar o espaço do CTA no cabeçalho estreito e testar o rótulo completo em 320 px com fonte carregada e com fonte de fallback. Manter área de toque e espaço suficiente para o texto ampliado.

### D03 · Chegada tardia executa seleção de uma navegação antiga

O roteador verifica `page === alvo` depois de `alvo.carregar()`. A mesma instância de página volta a ser corrente após a pessoa sair e retornar. Em Node, iniciei Contas com uma seleção A e uma promessa pendente, fui ao Dashboard, voltei a Contas sem seleção e concluí a primeira promessa. O roteador chamou `selecionar(A)` na nova visita. É um cenário de ordem de resolução reproduzível no módulo. Sua frequência no produto depende do tempo de leitura. Resumo de contas e cartões do Dashboard usam opções de seleção ao navegar. [router.ts](../ui/js/router.ts#L84) · [sidebar.ts](../ui/js/components/sidebar.ts#L78) · [dashboard.ts](../ui/js/pages/dashboard.ts#L247)

**Aceite.** A seleção deve ser vinculada à navegação que a solicitou. Um teste com promessa controlada deve cobrir mudança de página, retorno à mesma página e duas seleções consecutivas de itens diferentes.

### D04 · Movimento reduzido deixa passar a rolagem dos botões

O portfólio desativa `scroll-behavior: smooth` por CSS quando a preferência é reduzir movimento. Os dois botões do carrossel passam `behavior: "smooth"` explicitamente ao chamar `scrollBy`. Com a preferência simulada como ativa, o módulo ainda solicitou rolagem suave. O gráfico do aplicativo tem consulta explícita à preferência e serve de referência para integrar CSS e código. [portfolio.ts](../ui/src/portfolio.ts#L129) · [portfolio.css](../ui/src/portfolio.css#L399) · [charts.ts](../ui/js/components/charts.ts#L23)

**Aceite.** Usar o comportamento padrão controlado pelo CSS ou consultar a preferência ao acionar os botões. Verificar as duas direções, com e sem redução de movimento.

### D05 · Movimento contínuo sem controle acessível na esteira

A faixa de tecnologias roda com ciclo de 45 s e repetição infinita. Em configuração padrão, pausa por `hover`; o código não oferece um comando de pausa focável ou próprio para toque. Também há um cursor decorativo piscando indefinidamente nos cartões de prompts. O CSS já desliga essas animações com movimento reduzido. Avaliar o conteúdo em movimento conforme a duração e a coexistência com outros conteúdos na página. [portfolio.css](../ui/src/portfolio.css#L305) · [esteira](../ui/src/portfolio.css#L339) · [WCAG 2.2, pausar, parar, ocultar](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)

**Aceite.** Disponibilizar uma lista estática de tecnologias ou um controle de pausa operável por teclado e toque. Limitar ou remover a repetição do cursor decorativo.

### D06 · Contraste abaixo do mínimo em parte da paleta

As combinações `#7f8ba4` em branco (**3,42:1**), branco em `#ff1a1a` (**3,88:1**) e `#008a33` em branco (**4,48:1**) ficam abaixo de 4,5:1 para texto normal. A escolha dos tons permanece documentada no projeto. Os valores são para cores sólidas e o contraste de cada pílula precisa considerar o fundo final composto. [tokens.css](../ui/css/tokens.css#L28) · [regra do projeto](../CLAUDE.md) · [WCAG 2.2, contraste mínimo](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

**Aceite.** Revisar com o produto os estados normal, selecionado e de erro, dando prioridade a rótulos que carregam informação e texto de ações. Manter os tons de marca em contextos compatíveis com os limites aplicáveis.

### D07 · Erro do servidor marca o campo sem encaminhar o foco

O formulário do portfólio foca o primeiro erro na validação inicial. Quando o servidor devolve `campos`, só executa `marcar` e exibe o aviso geral. Há regras mais estritas do servidor, como o máximo de 64 caracteres antes de `@`, que o cliente não verifica. Assim, um valor pode passar na validação local e retornar rejeitado, com a pessoa ainda no botão de envio ou com foco perdido ao desabilitá-lo. Os IDs do feedback já estão ligados por `aria-describedby`, o que facilita reutilizar o mesmo caminho de erro. [portfolio.ts](../ui/src/portfolio.ts#L78) · [portfolio.ts](../ui/src/portfolio.ts#L116) · [contato.ts](../api/portfolio/src/contato.ts#L69)

**Aceite.** Um retorno simulado de validação deve levar ao primeiro campo rejeitado e expor sua mensagem. Exercitar também erro de rede ou expiração sem depender de envio real.

### D08 · JavaScript inicial amplo e CSS do app carregado no conteúdo público

O aplicativo gerou **608,01 kB de JavaScript inicial**, ou **187,26 kB gzip**. Em novembro eram 595,02 kB e 182,87 kB. O CSS saiu com **151,72 kB**, ou **26,77 kB gzip**. `index.html`, Sobre, Termos e Privacidade apontam para o mesmo arquivo CSS emitido. O portfólio já demonstrou a separação com CSS de **36,65 kB**, ou **9,58 kB gzip**. O tamanho indica custo potencial de rede e de processamento. Para estimar o efeito na experiência é necessário medir o caminho crítico. [main.ts](../ui/src/main.ts) · [vite.config.ts](../vite.config.ts#L116) · [estilos-portfolio.css](../ui/src/estilos-portfolio.css)

**Aceite.** Medir a abertura do app e das páginas públicas com rede e CPU limitadas. Avaliar uma entrada de estilos público/legal compartilhada e módulos JS sob demanda para fluxos que só aparecem depois da entrada. Comparar bytes, trabalho inicial e primeira abertura de cada fluxo.

### D09 · Portfólio estreito perde atalhos de seção

A navegação de seções fica em `display: none` abaixo de 900 px. O comportamento foi observado a 320, 375 e 768 px, e o menu reapareceu a 1280 px. O atalho de contato e o link para vídeos continuam disponíveis em posições próprias, mas Prompts, Funções e Tecnologias deixam de ter entrada direta na navegação principal. Isso pesa numa página longa. [portfolio.css](../ui/src/portfolio.css#L64) · [portfolio.html](../ui/portfolio.html#L76)

**Aceite.** Disponibilizar um índice compacto ou um menu responsivo com as mesmas seções, incluindo nomes claros e acesso por teclado.

### D10 · Imagens e fontes do portfólio concentram bytes iniciais

Os dois PNGs da abertura são servidos com **435,77 kB** e **230,24 kB**, com resoluções originais de 2880 × 1800 e 1170 × 2532. O HTML usa um arquivo por imagem sem `srcset` ou `sizes`. Os quatro pesos de fonte somam **149,66 kB** e são pré-carregados. O build também copia as duas imagens do case para o pacote estático do app. Elas compõem o volume implantado do app e não foram encontradas como recursos do HTML inicial dele. Os iframes dos vídeos têm títulos, carregamento tardio e proporção reservada. [portfolio.html](../ui/portfolio.html#L110) · [vite.config.ts](../vite.config.ts#L40)

**Aceite.** Comparar tamanhos de imagem adaptados à largura e densidade do dispositivo mantendo os textos legíveis. Usar o painel de rede para identificar quais pesos de fonte precisam de preload e comparar o efeito antes de removê-los.

### D11 · Dependências globais e contratos fora da checagem

O código funcional do app usa TS. `main.ts` mantém imports com efeitos laterais em uma ordem específica, e cada módulo registra parte de `window.ZoZo`. Uma referência pode compilar e ainda depender de registro prévio. O portfólio já executa com entrada própria. `tsconfig.json` cobre a UI e o worker do portfólio, enquanto `vite.config.ts`, testes `.mjs` e scripts de manutenção ficam fora. Há `any` e coerções principalmente nas fronteiras de dados e biblioteca de terceiros. Os mapas de peças passaram a expor chaves reais. [main.ts](../ui/src/main.ts) · [globais.d.ts](../ui/src/globais.d.ts) · [tsconfig.json](../tsconfig.json)

**Aceite.** Tornar explícitas as dependências à medida que cada módulo é tocado. Começar por funções puras e pelas fronteiras que o projeto quer carregar sob demanda. Em paralelo, considerar uma configuração de tipos própria para o build e validação de respostas nas fronteiras com JSON.

### D12 · Testes de comportamento visual ainda ficam fora da CI

A CI executa testes, tipos e builds em cada PR. Há boa cobertura do serviço, busca, troca de estado e roteador. Os testes do roteador usam um DOM simulado, o que explica como tamanho do botão, estilo de foco e movimento podem regredir com a suíte verde. O teste de busca passa com 10 mil registros e mede a consulta. Ele não inclui pintura ou construção do DOM. [workflow](../.github/workflows/testes.yml) · [router.test.mjs](../ui/tests/router.test.mjs) · [busca.test.mjs](../ui/tests/busca.test.mjs)

**Aceite.** Cobrir casos representativos com navegador real em CI, começando por 320/375/1280 px, foco ao editar, histórico, filtros, gavetas, portfólio e movimento reduzido. Fazer asserções de comportamento e geometria onde os defeitos surgem.

## Tailwind, CSS e TypeScript

**Tailwind e CSS.** Vite usa `@tailwindcss/vite`. A entrada importa tema e utilitários com prefixo `tw:`, desativa a busca global com `source(none)` e indica fontes. Preflight é omitido e a base própria fornece reset, foco, fontes e estados comuns. A camada `legado` contém também impressão e movimento. O CSS compilado contém `.tw\\:flex`, container queries e regras de movimento reduzido. A área de Transações retornou `container-type: inline-size` no navegador. O CSS emitido do portfólio está separado e contém apenas o CSS convencional desse build. O cenário de foco D01 mostra por que é necessário conferir a cascata no componente, mesmo com um estilo global presente. [estilos.css](../ui/src/estilos.css) · [tema.css](../ui/src/tema.css) · [detecção de classes do Tailwind](https://tailwindcss.com/docs/detecting-classes-in-source-files)

**TypeScript e JavaScript.** `strict`, `allowJs: false`, `isolatedModules`, `erasableSyntaxOnly` e checagem de declarações não usadas dão consistência à UI. Vite entrega JS compilado ao navegador. Os testes Node usam remoção de tipos para exercitar módulos TS a partir de `.mjs`. Essa integração passou tanto nos testes quanto na execução local. O serviço usa contratos de dados e respostas tipadas, e a análise não encontrou `@ts-ignore` ou `@ts-nocheck` nos arquivos TS de produção pesquisados. Coerções em dependências, JSON e mapas não equivalem a validação em execução. [tsconfig.json](../tsconfig.json) · [carregar.mjs](../ui/tests/carregar.mjs) · [referência de strict](https://www.typescriptlang.org/tsconfig/strict)

**Aplicabilidade.** A combinação de utilitários com CSS próprio é adequada para um aplicativo com UI dinâmica, impressão de fatura e páginas públicas estáticas. Os ganchos sem prefixo continuam usados por seletor, estado, impressão e layout. Os grandes arquivos de classes e as strings repetidas dificultam mudanças quando um estado cruza CSS, TypeScript e breakpoints. Priorizar componentes com comportamento em comum, como foco da edição e mensagens de erro, antes de consolidar diferenças que refletem usos distintos.

## Animações, fluidez e acessibilidade

O aplicativo usa transições curtas, animações de entrada e gráficos animados em SVG. Os gráficos verificam preferência de movimento e cancelam frames ao descartar os elementos. Transações atualiza linhas específicas em mudanças de seleção e aplica `content-visibility: auto` por mês. Essas medidas reduzem trabalho evitável. Comparar coleções inteiras com `JSON.stringify` em `loadData` ainda implica custo proporcional à coleção, e algumas animações de padding, grid ou fundo podem custar layout ou pintura. O portfólio tem movimentos independentes com experiências divergentes conforme D04 e D05. [app.ts](../ui/js/app.ts#L43) · [lancamentos.ts](../ui/js/pages/lancamentos.ts#L59) · [charts.ts](../ui/js/components/charts.ts#L33)

| Indicador | Evidência disponível |
|---|---|
| LCP | Sem trace de carregamento. O tamanho de imagens, fontes, CSS e JS é conhecido pelo build |
| INP | Sem medição de interação em campo. Busca, troca de tela e abertura de painel foram exercitadas no navegador |
| CLS | Sem medição acumulada. A verificação de geometria pegou texto transbordando dentro do cabeçalho do portfólio |
| Frames e memória | Sem captura quantitativa. Descarte e continuidade foram revisados no código |

A árvore de acessibilidade mostrou nomes em controles, áreas de conteúdo e títulos nas jornadas testadas. A inspeção também revelou foco invisível na edição de conta e as lacunas de movimento e contraste descritas acima. Um resultado de axe ou uma árvore de acessibilidade, por si só, cobre apenas parte dos critérios de uso. [Definição dos Core Web Vitals](https://web.dev/articles/vitals) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## Evolução desde novembro

| Itens anteriores | Estado observado em dezembro |
|---|---|
| F01, cache de dados | `stale` volta a `false` explicitamente. Teste de estado aprovado |
| F02, interruptores | Nomes individuais, diálogo nomeado e foco mantido após alteração no navegador |
| F03, foco no painel da transação | Classe revisada inclui indicação. A edição no lugar de Contas apresenta D01 |
| F04, foco nos painéis | Aplicação móvel e devolução de foco confirmadas no fluxo amostrado |
| F05, cores | Decisão de produto permanece e alguns contrastes continuam abaixo do mínimo |
| F06, histórico | Hashes, título, Voltar e Avançar verificados. Seleção tardia em D03 |
| F07–F08, CSS e JS | Portfólio separado. Pacote inicial do app cresceu e páginas estáticas ainda usam o CSS compartilhado |
| F09–F10, tipos e módulos | Chaves de estilos fechadas. Registro global ainda sustenta o aplicativo |
| F11, testes de navegador | Conferência manual nesta auditoria. A CI ainda carece dessa etapa |
| F12–F14, descarte, formulários e documentação | Cancelamento e associações foram revistos no código. Contrato do contato tem a lacuna D07. Comentários e versão Python foram alinhados, com uma inconsistência menor no `CLAUDE.md`, que descreve carrossel e contato e depois diz que o contato é o único JavaScript |

## Sequência recomendada

1. Corrigir o foco da edição, o botão móvel e a seleção obsoleta. Reexecutar teclado e navegação em 320, 375 e 1280 px.
2. Corrigir o movimento reduzido do carrossel e o controle da esteira. Conferir os estados de erro do contato com respostas simuladas.
3. Fechar os pontos de contraste com o produto e levar as jornadas críticas para a CI.
4. Medir carregamento e interações. Usar os resultados para priorizar divisão de JS, CSS público, formatos de imagem e preloads.

A cobertura prática desta rodada abrange Chromium e viewports emuladas. Permanecem pendentes Firefox e Safari, leitores de tela reais, toque físico, zoom e espaçamento de texto, medição de desempenho, impressão e PNG de fatura, reprodução dos vídeos e integrações externas como login, envio de contato e CAPTCHA. A revisão estática e os testes de cada camada ajudam a localizar problemas, mas esses cenários ainda precisam de validação própria.
