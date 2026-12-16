/* =============================================================
   ZoZo — Navegação SPA (seção 58)
   Troca apenas o conteúdo da área principal; shell e sidebar
   permanecem. Cada página expõe:
     titulo, carregar(ctx, force), deps(state), render(state, ctx),
     topbar?(ctx), selecionar?(sel, ctx)
   TypeScript: tipos em src/globais.d.ts (PaginaZoZo, ZoZoRouter).
   ============================================================= */
(function (ZoZo: ZoZoGlobal) {
  "use strict";
  const { mount } = ZoZo.dom;

  /** Seletor que reencontra o elemento focado depois de a página ser redesenhada (null: não dá para reencontrar) */
  function seletorDoFoco(el: HTMLElement): string | null {
    if (el.dataset.fk) return '[data-fk="' + CSS.escape(el.dataset.fk) + '"]';
    if (el.dataset.id && el.tagName === "BUTTON") return 'button[data-id="' + CSS.escape(el.dataset.id) + '"]';
    return null;
  }

  function create(ctx: ContextoApp, topbar: BarraSuperior, mainEl: HTMLElement): Roteador {
    let page: PaginaZoZo | null = null;
    let assinatura: unknown[] | null = null;
    let assinaturaLinhas: unknown[] | null = null;
    let entrada = false;
    let entradaEm = 0;     // quando a navegação começou

    function render(state: EstadoZoZo) {
      if (!page || !state.session.authenticated) return;
      const deps = page.deps(state);
      const linhas = page.depsLinhas ? page.depsLinhas(state) : [];
      const iguais = (a: unknown[] | null, b: unknown[]) => !!a && a.length === b.length && a.every((d, i) => d === b[i]);
      if (iguais(assinatura, deps)) {
        if (iguais(assinaturaLinhas, linhas)) return;
        // só mudou o que afeta algumas linhas (ex.: abrir uma transação): troca essas linhas no lugar — redesenhar
        // milhares de linhas a cada clique travava a tela
        assinaturaLinhas = linhas;
        const ativo = document.activeElement as HTMLElement | null;
        const focoLinha = ativo && mainEl.contains(ativo) ? seletorDoFoco(ativo) : null;
        if (page.atualizarLinhas && page.atualizarLinhas(state, ctx)) {
          if (focoLinha && (!ativo || !ativo.isConnected)) mainEl.querySelector<HTMLElement>(focoLinha)?.focus();
          return;
        }
      }
      assinatura = deps;
      assinaturaLinhas = linhas;
      const scroll = mainEl.scrollTop;
      const ativo = document.activeElement as HTMLElement | null;
      // quem tinha o foco volta a tê-lo depois do redesenho: pela chave (data-fk) ou, nas linhas das listas, pelo item
      // (sem isso, abrir uma transação pelo teclado jogava o foco no <body> e o Tab recomeçava do topo)
      const foco = ativo && mainEl.contains(ativo) ? seletorDoFoco(ativo) : null;
      // Anima ao entrar na página; um redesenho logo em seguida (dados novos) continua a mesma animação
      const desdeEntrada = Date.now() - entradaEm;
      const animar = entrada || desdeEntrada < 800 || !!mainEl.querySelector('[aria-busy="true"]');
      const entradaAgora = entrada;
      entrada = false;
      // redesenho logo após entrar com gráfico já na tela: os gráficos novos continuam a animação em curso
      // (só a desta entrada: ao entrar na página o início anterior é esquecido)
      if (entradaAgora) ZoZo.charts.ultimoInicio = null;
      const tinhaGrafico = !entradaAgora && !!mainEl.querySelector(".line-chart__svg, .donut");
      // gráficos animam ao entrar na página e quando aparecem pela 1ª vez (ex.: dados que chegaram depois);
      // um redesenho com o gráfico já na tela (dados atualizados) não reanima
      ZoZo.charts.permitirAnimacao = animar || !tinhaGrafico;
      ZoZo.charts.continuarDe = animar && tinhaGrafico ? ZoZo.charts.ultimoInicio : null;
      const conteudo = page.render(state, ctx);
      ZoZo.charts.permitirAnimacao = true;
      ZoZo.charts.continuarDe = null;
      if (animar) {
        conteudo.classList.add("page--entrar");
        if (!entradaAgora && desdeEntrada < 800) {
          conteudo.style.animationDelay = -desdeEntrada + "ms";                                   // continua de onde parou
          conteudo.style.setProperty("--entrada-decorrida", -desdeEntrada + "ms");                // e os blocos também
        }
      }
      mount(mainEl, conteudo);
      mainEl.scrollTop = scroll;
      if (foco) { const el = mainEl.querySelector<HTMLElement>(foco); if (el) el.focus(); }
    }

    function refreshTopbar() {
      if (!page) return;
      topbar.setPage(page.titulo, page.topbar ? page.topbar(ctx) : [], page.prefixo ? page.prefixo(ctx) : null);
    }

    let navegacoes = 0;
    function navigate(id: string, opts?: OpcoesNavegar) {
      const o = opts || {};
      const alvo = Object.hasOwn(ZoZo.pages, id) ? ZoZo.pages[id] : undefined;
      if (!alvo) return;
      // Página de um recurso que a conta não tem (ex.: Perfis): vai para o Dashboard (no lugar, sem deixar a rota no histórico)
      if (alvo.recurso && !ZoZo.recursos[alvo.recurso]()) { if (id !== "dashboard") navigate("dashboard", { historico: "substituir" }); return; }
      // Endereço (#/pagina) e título da aba: Voltar/Avançar, atualizar e link direto (auditoria de UI/UX 03/11, F06).
      // Só o nome da página vai para a URL, nunca dados.
      const destino = "#/" + id;
      if (o.historico !== "nao" && location.hash !== destino) {
        const url = location.pathname + location.search + destino;
        if (o.historico === "substituir" || !page) history.replaceState(null, "", url); else history.pushState(null, "", url);
      }
      document.title = alvo.titulo + " · ZoZo";
      ZoZo.menu.fechar();
      ctx.detail.close({ silencioso: true });
      const mudou = !page || page !== alvo;
      page = alvo;
      assinatura = null;
      assinaturaLinhas = null;
      entrada = true;
      entradaEm = Date.now();
      ZoZo.store.set({ currentPage: id });
      document.getElementById("app")!.dataset.pagina = id;   // ex.: Dashboard não tem painel de informações
      refreshTopbar();
      if (mudou) mainEl.scrollTop = 0;
      render(ZoZo.store.get());
      // a seleção vale só para ESTA navegação: saiu e voltou à mesma página antes de carregar, a seleção antiga
      // não abre o painel na visita nova (auditoria de UI de 03/12, D03)
      const minha = ++navegacoes;
      Promise.resolve(alvo.carregar(ctx, !!o.force)).then(() => {
        if (o.select && minha === navegacoes && page === alvo && alvo.selecionar) alvo.selecionar(o.select, ctx);
      }).catch(() => { /* erro já refletido no estado */ });
    }

    ZoZo.store.subscribe(render);

    return { navigate, refreshTopbar, current: () => page };
  }

  /** Página pedida no endereço (#/pagina). Os outros hashes (#recuperar=, #confirmar=, #design/) são do app.ts */
  function rotaDoEndereco(): string | null {
    const m = /^#\/([a-z]+)$/.exec(location.hash);
    return m && Object.hasOwn(ZoZo.pages, m[1]) ? m[1] : null;
  }

  const api: ZoZoRouter = { create, rotaDoEndereco };
  ZoZo.router = api;
  ZoZo.pages = ZoZo.pages || {};
})(window.ZoZo);
