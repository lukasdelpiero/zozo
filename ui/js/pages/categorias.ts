/* =============================================================
   ZoZo — Categorias (seções 34–40)
   Visual em Tailwind (tabela T abaixo; as linhas estão em components/list.ts).
   Continuam no CSS antigo só as peças compartilhadas com outras telas: seção,
   cartão de resumo com a rosca, cabeçalho do painel, pílula da
   categoria, barra de progresso e a árvore do grupo (também no Dashboard).
   page--categorias fica como gancho (resumo com o orçamento desligado).
   ============================================================= */
(function (ZoZo: ZoZoGlobal) {
  "use strict";
  const { h, mount } = ZoZo.dom;
  const UI = ZoZo.ui;
  const L = ZoZo.list;
  const C = ZoZo.pagesComum;
  const F = ZoZo.format;
  const A = ZoZo.messages.ACTIONS;

  /* ---------------- Visual (Tailwind; classes escritas por inteiro) ---------------- */
  const COLUNA = "tw:text-[13px] tw:font-[620] tw:uppercase tw:tracking-[0.04em] tw:text-zz-muted tw:area420:hidden";
  // campo do painel: edição "invisível" (sem borda nem fundo, também com foco); erro = texto vermelho
  const T = {
    // painel da categoria: bolinha de cor 8×8 e ícone 32×32
    edicaoCategoria: "tw:[&_.ponto-cor]:size-2 tw:[&_.icon-pick]:size-8! tw:[&_.icon-pick]:text-[20px]!",
    lista: "tw:flex tw:flex-col tw:mb-2",
    // GASTO (à direita) e RESERVADO (à esquerda) alinhados com as colunas das linhas: a MESMA grade de
    // CategoryRow (components/list.ts) em todas as larguras — antes, com a área estreita (painel aberto),
    // as linhas passavam a 3 colunas e o cabeçalho não: o título quebrava e "Gasto" saía do lugar
    cabecalho: "tw:grid tw:grid-cols-[minmax(8em,1.4fr)_112px_minmax(80px,2fr)_104px] tw:gap-4 tw:px-4 "
      + "tw:area620:grid-cols-[minmax(0,1fr)_112px_104px] tw:area420:grid-cols-[minmax(0,1fr)_112px]",
    cabecalhoLead: "tw:-ml-4 tw:whitespace-nowrap tw:overflow-hidden",          // título numa linha só
    colGasto: COLUNA + " tw:text-right",
    colEspaco: COLUNA + " tw:area620:hidden",
    colReservado: COLUNA + " tw:text-left",
    vazioInicio: "tw:min-h-[280px]",
    subtitulo: "tw:text-zz-secondary tw:text-[15px] tw:font-[450]",
    // pílulas das categorias + "+N" no topo dos painéis de grupo e de "todas"
    leadPilha: "tw:flex-col tw:items-start tw:gap-1.5",
    // pílulas e "+N" sempre lado a lado: as pílulas encolhem (com "…") antes de quebrar a linha
    // (flex-row: o topo do painel põe os seus blocos em coluna, e as pílulas ficavam empilhadas e centralizadas)
    pilulas: "tw:flex tw:flex-row tw:flex-nowrap tw:items-center tw:gap-1.5 tw:min-w-0 tw:max-w-full tw:*:min-w-0",
    /* Topo dos painéis em linhas: [ícones | pílulas] ↔ rótulo, [nome] ↔ valor, [grupo] ↔ dica — cada par na mesma
       linha (as duas colunas viram uma grade só; "contents" deixa os filhos de cada lado irem direto para ela) */
    topoLinhas: "tw:grid-flow-row-dense tw:items-center tw:gap-y-1",
    colEsq: "tw:contents tw:*:col-start-1",
    colDir: "tw:contents tw:*:col-start-2 tw:*:justify-self-end tw:*:text-right",
    colDirEditando: "tw:col-start-2 tw:row-start-1 tw:row-span-3 tw:self-start",
    mais: "tw:flex-none tw:inline-grid tw:place-items-center tw:h-[22px] tw:px-2 tw:py-0 tw:[border:0] tw:rounded-(--radius-pill) tw:bg-(--color-neutral-soft) "
      + "tw:text-(--color-neutral) tw:text-[11px] tw:font-semibold tw:cursor-pointer tw:hover:bg-zz-primary-soft tw:hover:text-zz-primary "
      + "tw:[&.is-open]:bg-zz-primary-soft tw:[&.is-open]:text-zz-primary",
    // editar orçamento no painel
    orcArea: "tw:gap-1.5",
    orcModo: "tw:inline-flex tw:items-center tw:gap-1.5 tw:h-7 tw:px-2.5 tw:py-0 tw:border tw:border-zz-border tw:rounded-lg tw:bg-zz-surface "
      + "tw:text-[13px] tw:font-medium tw:hover:border-zz-border-strong",
    // valor do orçamento editável no lugar (mesma cara do valor no topo do painel)
    orcCampo: "tw:w-[170px] tw:text-right tw:text-[20px] tw:font-[550]",
    grupoCampoValor: "tw:w-[150px] tw:text-[17px] tw:font-semibold",
    // painel do grupo
    // [pílulas] ↔ botão do modo, [nome] ↔ valores (no painel, área estreita: o lado direito alinhado à esquerda)
    grupoOrc: "tw:contents tw:*:col-start-2 tw:*:justify-self-end tw:area420:*:justify-self-start",
    grupoNome: "tw:self-end",
    grupoValores: "tw:grid tw:grid-flow-col tw:gap-5",
    grupoItem: "tw:grid tw:justify-items-end tw:gap-0.5 tw:area420:justify-items-start",
    grupoRotulo: "tw:text-[12px] tw:text-zz-secondary",
    grupoValor: "money tw:text-[17px] tw:font-semibold",
    // tabela "Todas as categorias regulares"
    tabela: "tw:flex tw:flex-col",
    tabelaLinha: "tw:grid tw:grid-cols-[minmax(0,1.4fr)_1fr_1fr_1fr] tw:gap-2 tw:items-center tw:min-h-[34px] tw:px-2 tw:py-0 tw:[border:0] "
      + "tw:rounded-lg tw:bg-transparent tw:text-left tw:text-[13px]",
    tabelaLinhaBotao: "tw:hover:bg-zz-surface-hover",
    tabelaCab: "tw:text-zz-secondary tw:font-semibold",
    tabelaNome: "tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:overflow-hidden tw:whitespace-nowrap tw:text-ellipsis",
  };

  /**
   * Mês do orçamento na página (null = o mês atual). As setas ao lado de "gasto em" vão para o mês anterior e, só
   * enquanto o mês visto é anterior ao atual, para o seguinte: não há orçamento de mês que ainda não chegou.
   */
  let mesOrcamento: string | null = null;
  const mesDeHoje = () => F.iso(new Date()).slice(0, 7);
  function somarMesIso(mes: string, n: number) {
    const [a, m] = mes.split("-").map(Number), d = new Date(a, m - 1 + n, 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  }
  function irParaMes(ctx: ContextoApp, mes: string) {
    mesOrcamento = mes >= mesDeHoje() ? null : mes;
    ctx.detail.close();                                     // o painel aberto era do mês anterior
    ctx.loadData("categorias", A.getCategorias, mesOrcamento ? { mes: mesOrcamento } : null, { force: true }).catch(() => null);
  }
  function rotuloGastoMes(mesIso: string, ctx: ContextoApp): HTMLElement {
    const d = F.parseData(mesIso + "-01") || new Date();
    const doAno = d.getFullYear() === new Date().getFullYear();
    const nome = F.mesNome(d.getMonth()) + (doAno ? "" : " " + d.getFullYear());
    const seta = (dir: -1 | 1) => h("button", { type: "button", class: ZoZo.pecasFn.botaoIcone("", true) + " tw:size-6!",
      "aria-label": dir < 0 ? "Mês anterior" : "Próximo mês", "data-fk": dir < 0 ? "orcamento-mes-anterior" : "orcamento-mes-seguinte",
      onClick: () => irParaMes(ctx, somarMesIso(mesIso, dir)) }, ZoZo.icons.icon(dir < 0 ? "chevron-left" : "chevron-right", { size: 14 }));
    return h("span", { class: "tw:inline-flex tw:items-center tw:gap-1" },
      seta(-1),
      h("span", { "aria-live": "polite" }, "gasto em " + (doAno ? F.mesAbrev(d.getMonth()) : F.mesAbrev(d.getMonth()) + " " + d.getFullYear()),
        h("span", { class: "tw:sr-only" }, " (" + nome + ")")),
      mesIso < mesDeHoje() ? seta(1) : null);
  }
  /** Nome do mês por extenso (painéis: "Gasto em Outubro") */
  function mesNomeDe(mesIso: string | null | undefined) {
    const d = F.parseData((mesIso || "") + "-01") || new Date();
    return F.mesNome(d.getMonth());
  }

  /** Categorias na ordem da lista: soltas e grupos (com os totais do grupo) na posição da 1ª categoria de cada grupo.
      infoGrupos (do serviço): "não atribuído" de cada grupo, que entra no orçamento do grupo */
  function estruturar(categorias: CategoriaTela[], infoGrupos: Record<string, GrupoTela> | null | undefined): BlocoCategorias[] {
    const blocos: BlocoCategorias[] = [];
    const grupos = new Map<string, BlocoGrupoCategorias>();
    categorias.forEach((c) => {
      if (c.grupo) {
        let g = grupos.get(c.grupo);
        if (!g) {
          g = { tipo: "grupo", nome: c.grupo, itens: [], gasto: 0, naoAtribuido: 0, reservado: 0, quantidade: 0 };
          grupos.set(c.grupo, g);
          blocos.push(g);
        }
        g.itens.push(c);
      } else blocos.push({ tipo: "categoria", cat: c });
    });
    // Totais do grupo = soma das categorias do grupo (seções 36 e 38)
    grupos.forEach((g) => {
      g.gasto = g.itens.reduce((s, c) => s + F.numero(c.gasto), 0);
      const info = (infoGrupos || {})[g.nome];
      g.naoAtribuido = info && g.itens.some((c) => c.status === "regular") ? F.numero(info.naoAtribuido) : 0;
      g.reservado = g.itens.reduce((s, c) => s + F.numero(c.reservado), 0) + g.naoAtribuido;
      g.quantidade = g.itens.length;
    });
    return blocos;
  }

  function linhas(categorias: CategoriaTela[], excluida: boolean, state: EstadoZoZo, ctx: ContextoApp) {
    const sel = state.selectedItem && state.selectedItem.tipo === "categoria" ? state.selectedItem.id : null;
    const fechados = state.ui.gruposFechados;
    const out: HTMLElement[] = [];
    const grupoSel = state.selectedItem && state.selectedItem.tipo === "grupo" ? state.selectedItem.id : null;
    estruturar(categorias, state.data.categorias && state.data.categorias.grupos).forEach((b) => {
      const linha = (c: CategoriaTela, filho: boolean) => L.CategoryRow(c, { excluida, filho, selected: c.id === sel, onClick: () => abrirDetalhe(c, ctx) });
      if (b.tipo === "categoria") { out.push(linha(b.cat, false)); return; }
      const key = "cat:grp:" + (excluida ? "x:" : "r:") + b.nome;
      const fechado = !!fechados[key];
      out.push(L.CategoryGroupRow(b, { excluida, fechado, onToggle: () => UI.alternarGrupo(key), selected: grupoSel === b.nome,
        onClick: () => abrirGrupo(b.nome, ctx) }));
      if (!fechado) out.push(UI.corpoArvore(key, h("div", { class: ZoZo.pecas.arvoreGrupo }, b.itens.map((c) => linha(c, true)))));
    });
    return out;
  }

  /** Formulário da categoria (nova, com preset opcional, ou edição); voltar = seta "voltar" e destino ao salvar/cancelar */
  function abrirFormCategoria(ctx: ContextoApp, cat: CategoriaPainel | null, preset?: Partial<Categoria> | null, voltar?: () => void) {
    const novo = !cat;
    const dadosCats = ZoZo.store.get().data.categorias;
    const todas = (dadosCats && dadosCats.categorias) || [];
    const grupos = Array.from(new Set(todas.map((c) => c.grupo).filter((g): g is string => !!g)));
    ZoZo.forms.abrir(ctx, {
      titulo: novo ? "Nova categoria" : "Editar categoria",
      voltar,
      selected: cat ? { tipo: "categoria", id: cat.id } : null,
      valores: cat ? { nome: cat.nome, icone: cat.icone, grupo: cat.grupo || "", status: cat.status, reservado: cat.reservado, cor: cat.cor }
        : Object.assign({ status: "regular", icone: "", cor: ZoZo.regras.corSugerida() }, preset || {}),
      campos: [
        { nome: "nome", rotulo: "Nome", obrigatorio: true, placeholder: "Ex.: Mercado", max: ZoZo.regras.limiteNome },
        { nome: "icone", rotulo: "Ícone", tipo: "emoji" },
        { nome: "grupo", rotulo: "Grupo", tipo: "lista", opcoes: grupos, placeholder: "Ex.: Alimentação", dica: "Opcional. Categorias do mesmo grupo aparecem juntas e somadas.", max: 60 },
        // Excluída (fora do orçamento): só para categoria sem transações (a regra também está no serviço)
        cat && cat.usada && cat.status !== "excluida" ? null : { nome: "status", rotulo: "Tipo de categoria", tipo: "selecao", opcoes: [
          { value: "regular", label: "Regular (entra no orçamento)" },
          { value: "excluida", label: "Excluída (não entra no orçamento)" },
        ] },
        { nome: "reservado", rotulo: "Valor reservado por mês", tipo: "dinheiro", mostrarSe: (x: Record<string, unknown>) => x.status === "regular" },
        { nome: "cor", rotulo: "Cor", tipo: "cor" },
      ].filter(Boolean) as CampoForm[],
      validar: (d) => (typeof d.reservado === "number" && Number.isFinite(d.reservado) && d.reservado < 0 ? "O valor reservado não pode ser negativo." : null),
      salvar: (d) => {
        if (!Number.isFinite(d.reservado)) d.reservado = 0;
        const req = cat ? ctx.bridge.request(A.updateCategoria, { id: cat.id, categoria: d }) : ctx.bridge.request(A.createCategoria, { categoria: d });
        return req.then(() => { ctx.toast(novo ? "Categoria criada." : "Categoria salva."); return ctx.recarregarTudo(); });
      },
    });
  }

  /** Gráfico de barras dos últimos 12 meses (uma categoria ou todas as regulares) */
  function graficoMeses(ctx: ContextoApp, categoriaId: Id | null, alvo: HTMLElement) {
    ctx.bridge.request(A.getCategoriaSerie, { categoriaId: categoriaId || null }).then((r) => {
      ZoZo.charts.renderBarChart(alvo, r.meses.map((m, i) => {
        const dt = F.parseData(m.mes + "-01") || new Date();
        return { rotuloMes: F.mesAbrev(dt.getMonth()), rotuloAno: dt.getMonth() === 0 || i === 0 || i === r.meses.length - 1 ? String(dt.getFullYear()) : "",
          titulo: F.mesNome(dt.getMonth()) + " " + dt.getFullYear(), valor: m.gasto, destaque: i === r.meses.length - 1 };
      }), { limite: r.reservado, nomeValor: "Gasto", ariaLabel: "Gasto nos últimos 12 meses" });
    }).catch(() => mount(alvo, h("p", { class: "tw:text-zz-muted" }, ZoZo.messages.FRIENDLY.LOAD_FAILED)));
  }

  function resumoGasto(gasto: number | undefined, reservado: number | undefined) {
    const dif = F.numero(gasto) - F.numero(reservado);
    if (!(F.numero(reservado) > 0)) return null;
    return h("span", { class: dif > 0 ? ZoZo.pecas.painelTopoDicaAcima : ZoZo.pecas.painelTopoDica }, F.moeda(Math.abs(dif)) + (dif > 0 ? " acima" : " disponíveis"));
  }

  const orcamentoAtivo = () => { const cfg = ZoZo.store.get().data.config; return !(cfg && cfg.orcamentoAtivo === false); };

  /** Categoria do mês (CategoriaTela) ou recém-criada (sem gasto nem orçamento do mês ainda) */
  const daLista = (id: Id) => { const d = ZoZo.store.get().data.categorias; return ((d && d.categorias) || []).find((c) => c.id === id); };

  function abrirDetalhe(cat: CategoriaPainel, ctx: ContextoApp, opts?: OpcoesPainelCategoria) {
    const dadosCats = ZoZo.store.get().data.categorias;
    const mes = (dadosCats && dadosCats.mes) || F.iso(new Date()).slice(0, 7);   // aberto de outro painel antes de carregar Categorias
    const excluir = () => ZoZo.feedback.confirmarExclusao("Excluir categoria?",
      "A categoria “" + cat.nome + "” e o histórico de orçamentos dela serão apagados. Essa ação não pode ser desfeita. As transações dessa categoria serão movidas para “Outros”.")
      .then((ok) => ok && ctx.bridge.request(A.deleteCategoria, { id: cat.id }).then(() => { ctx.detail.close({ silencioso: true }); ctx.toast("Categoria excluída."); return ctx.recarregarTudo(); })
        .catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" })));

    // Alterações rápidas pelo menu (grupo, tipo) e reabertura do painel atualizado
    const alterar = (dados: Partial<Categoria>, msg: string) => ctx.bridge.request(A.updateCategoria, Object.assign({ id: cat.id }, dados)).then(() => {
      ctx.toast(msg);
      return ctx.recarregarTudo().then(() => {
        const atual = daLista(cat.id);
        if (atual) abrirDetalhe(atual, ctx, opts);
      });
    }).catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" }));

    const grupos = () => {
      const d = ZoZo.store.get().data.categorias;
      return Array.from(new Set(((d && d.categorias) || []).map((c) => c.grupo).filter((g): g is string => !!g))).sort((a, b) => a.localeCompare(b, "pt-BR"));
    };

    /* ---------- Editar orçamento (modo de edição no próprio painel) ---------- */
    const editando = !!(opts && opts.editandoOrcamento);
    const mesAtualIso = mes || F.iso(new Date()).slice(0, 7);
    let modo = cat.orcamentoPorMes ? "mes" : "fixo";
    // como o valor da transação: exibido; clicou, apaga e digita (grava no "Salvar orçamento")
    const valorOrc = ZoZo.inline.dinheiroCampo({ valor: cat.reservado || 0, rotulo: "Valor do orçamento", classe: T.orcCampo, aoEnter: () => salvarOrcamento() });
    const rotuloMes = h("span", { class: ZoZo.pecas.painelTopoRotulo });
    const modoBtn = h("button", { type: "button", class: T.orcModo, "aria-haspopup": "menu" });
    const pintarModo = () => {
      ZoZo.dom.mount(modoBtn, h("span", null, modo === "fixo" ? "Orçamento mensal fixo" : "Orçamentos por mês"), ZoZo.icons.icon("chevron-down", { size: 13, stroke: 2.25 }));
      const dt = F.parseData(mesAtualIso + "-01") || new Date();
      rotuloMes.textContent = modo === "mes" ? "Orçamento para " + F.mesNome(dt.getMonth()) + " " + dt.getFullYear() : "";
      valorOrc.definir(modo === "fixo" ? (cat.reservadoFixo || 0) : (cat.reservado || 0));
    };
    modoBtn.addEventListener("click", () => ZoZo.menu.abrir(modoBtn, [
      { label: "Mesmo orçamento para todos os meses", check: modo === "fixo", onClick: () => { modo = "fixo"; pintarModo(); } },
      { label: "Diferentes orçamentos por mês", check: modo === "mes", onClick: () => { modo = "mes"; pintarModo(); } },
    ], { posicao: "direita", checkEsquerda: true, largura: 290, label: "Tipo de orçamento" }));
    pintarModo();
    const areaOrcamento = h("div", { class: [ZoZo.pecas.painelTopoNumero, T.orcArea, T.colDirEditando] }, modoBtn, rotuloMes, valorOrc.el);
    function salvarOrcamento() {
      const v = valorOrc.ler();
      if (!(v >= 0)) { valorOrc.campo.setAttribute("aria-invalid", "true"); valorOrc.editar(); return; }
      const dados = modo === "fixo" ? { reservado: v, modoOrcamento: "fixo" } : { orcamentoMes: { mes: mesAtualIso, valor: v } };
      ctx.bridge.request(A.updateCategoria, Object.assign({ id: cat.id }, dados)).then(() => {
        ctx.toast("Orçamento salvo.");
        return ctx.recarregarTudo().then(() => {
          const atual = daLista(cat.id);
          if (atual) abrirDetalhe(atual, ctx, Object.assign({}, opts, { editandoOrcamento: false }));
        });
      }).catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" }));
    }

    ctx.detail.open({
      title: "Categoria",
      selected: { tipo: "categoria", id: cat.id },
      voltar: opts && opts.voltar,
      botoes: editando
        ? [{ label: "Cancelar", onClick: () => abrirDetalhe(cat, ctx, Object.assign({}, opts, { editandoOrcamento: false })) },
          { label: "Salvar orçamento", primario: true, onClick: () => salvarOrcamento() }]
        : (cat.status === "regular" && orcamentoAtivo() ? [{ label: "Editar orçamento", onClick: () => abrirDetalhe(cat, ctx, Object.assign({}, opts, { editandoOrcamento: true })) }] : []),
      menu: [
        { label: "Grupo de categorias", checkEsquerda: true, submenu: () => grupos().map((g): ItemMenu => ({ label: g, check: cat.grupo === g, onClick: () => alterar({ grupo: g }, "Grupo alterado.") }))
          .concat([{ label: "Sem grupo", check: !cat.grupo, onClick: () => alterar({ grupo: "" }, "Categoria sem grupo.") }, { separador: true },
            { icone: "mais", label: "Criar novo grupo", onClick: () => ZoZo.modais.criarGrupo((nome: string) => alterar({ grupo: nome }, "Grupo criado.")) }]) },
        // Tirar do orçamento só quando a categoria não tem nenhuma transação
        cat.usada && cat.status !== "excluida" ? null : { label: "Tipo de categoria", checkEsquerda: true, submenu: () => [
          { label: "Regular", check: cat.status === "regular", onClick: () => alterar({ status: "regular" }, "Categoria regular.") },
          { label: "Excluída", check: cat.status === "excluida", onClick: () => alterar({ status: "excluida" }, "Categoria excluída do orçamento.") },
        ] },
        // Cancelar/salvar voltam para este painel (com os dados atualizados)
        { label: "Editar categoria", onClick: () => abrirFormCategoria(ctx, cat, null, () => {
          const atual = daLista(cat.id);
          if (atual) abrirDetalhe(atual, ctx, Object.assign({}, opts, { editandoOrcamento: false })); else ctx.detail.close({ silencioso: true });
        }) },
        { separador: true },
        { label: "Excluir categoria", perigo: true, onClick: excluir },
      ],                                   // itens null (condicionais) são ignorados pelo painel
      render(body: HTMLElement) {
        const listaEl = h("div", { class: ZoZo.pecas.painelLista }, UI.Skeleton(3, { short: true }));
        const grafico = h("div", { class: ZoZo.pecas.painelGrafico });
        const acima = F.numero(cat.gasto) > F.numero(cat.reservado);
        mount(body,
          h("div", { class: [ZoZo.pecas.painelTopo, T.topoLinhas] },
            // Cor (bolinha), ícone e nome editáveis no lugar
            h("div", { class: [ZoZo.pecas.edicaoTopo, T.colEsq, T.edicaoCategoria] },
              h("div", { class: ZoZo.pecas.edicaoTopoLinha },
                ZoZo.inline.corDot(cat.cor, (c) => alterar({ cor: c }, "Cor alterada.")),
                ZoZo.modais.seletorIcone(cat.icone, (e) => alterar({ icone: e }, "Ícone alterado."))),
              ZoZo.inline.texto({ valor: cat.nome, rotulo: "Nome da categoria", max: ZoZo.regras.limiteNome, aoSalvar: (v) => alterar({ nome: v }, "Nome alterado.") }),
              cat.grupo ? h("span", { class: T.subtitulo }, cat.grupo) : null),
            editando ? areaOrcamento : h("div", { class: [ZoZo.pecas.painelTopoNumero, T.colDir] },
              h("span", { class: ZoZo.pecas.painelTopoRotulo }, "Gasto em " + mesNomeDe(mes)),
              h("span", { class: [ZoZo.pecas.painelTopoValor, "money"] }, F.moeda(cat.gasto)),
              cat.status === "excluida" || !orcamentoAtivo() ? null : resumoGasto(cat.gasto, cat.reservado))),
          grafico,
          cat.status === "excluida" ? null : C.detalheSecao(null,
            C.detalheLinha("Orçamento mensal", F.moeda(cat.reservado)),
            UI.ProgressBar(F.numero(cat.reservado) > 0 ? F.numero(cat.gasto) / F.numero(cat.reservado) : (F.numero(cat.gasto) > 0 ? 1 : 0), {
              tone: acima ? "over" : "ok", grande: true, label: acima ? "Gasto acima do orçamento" : "Gasto dentro do orçamento",
            })),
          C.detalheSecao("Transações do mês", listaEl));
        graficoMeses(ctx, cat.id, grafico);
        ctx.loadData("lancamentos", A.getLancamentos).then((d) => {
          const itens = d.lancamentos.filter((l) => l.categoriaId === cat.id && (!mes || l.data.startsWith(mes)));
          mount(listaEl, itens.length
            // a transação abre aqui mesmo, com a seta para voltar a esta categoria
            ? L.ListaPainel(itens, { onClick: (l: LancamentoTela) => { ZoZo.lancamentoPainel.abrir(l, ctx, { voltar: () => abrirDetalhe(daLista(cat.id) || cat, ctx, Object.assign({}, opts, { editandoOrcamento: false })) }); } })
            : UI.EmptyState("Nenhuma transação nesta categoria no mês."));
        }).catch((e: ErroPonte) => mount(listaEl, UI.ErrorState(e.friendly)));
      },
    });
  }

  /* ---------- Painel do grupo de categorias ----------
     Subcategorias = soma dos orçamentos das categorias do grupo (não editável aqui).
     Não atribuído = orçamento do próprio grupo. Total do grupo = subcategorias + não atribuído.
     Ao salvar o não atribuído, o que falta para uma categoria do grupo sair do vermelho no mês sai dele. */
  function abrirGrupo(nome: string, ctx: ContextoApp, opts?: OpcoesPainelGrupo) {
    const o = opts || {};
    const d: Partial<RespostaCategorias> = ZoZo.store.get().data.categorias || {};
    const mes = d.mes || F.iso(new Date()).slice(0, 7);
    const cats = (d.categorias || []).filter((c) => c.grupo === nome);
    if (!cats.length) { ctx.detail.close({ silencioso: true }); return; }
    // grupo só com categorias excluídas não vem do serviço: sem "não atribuído"
    const subcategorias = cats.filter((c) => c.status === "regular").reduce((s, c) => s + F.numero(c.reservado), 0);
    const info: GrupoTela = (d.grupos || {})[nome] || { nome, naoAtribuido: 0, naoAtribuidoBase: 0, naoAtribuidoFixo: 0, porMes: false, coberto: 0, subcategorias, total: subcategorias };
    const total = F.numero(info.subcategorias) + F.numero(info.naoAtribuido);
    const gasto = cats.filter((c) => c.status === "regular").reduce((s, c) => s + F.numero(c.gasto), 0);
    const editando = !!o.editando;
    const reabrir = (extra: OpcoesPainelGrupo) => ctx.recarregarTudo().then(() => abrirGrupo(nome, ctx, Object.assign({}, o, extra)));

    let modo = info.porMes ? "mes" : "fixo";
    const dt = F.parseData(mes + "-01") || new Date();
    const rotuloModo = () => (modo === "fixo" ? "Orçamento para todos os meses" : "Orçamento de " + F.mesNome(dt.getMonth()) + " " + dt.getFullYear());
    const modoBtn = h("button", { type: "button", class: T.orcModo, "aria-haspopup": "menu" });
    // como o valor da transação: exibido; clicou, apaga e digita (grava no "Salvar orçamento")
    const valorNA = ZoZo.inline.dinheiroCampo({ valor: 0, rotulo: "Valor não atribuído", classe: T.grupoCampoValor, aoEnter: () => salvar() });
    const pintarModo = () => {
      mount(modoBtn, h("span", null, rotuloModo()), editando ? ZoZo.icons.icon("chevron-down", { size: 13, stroke: 2.25 }) : null);
      valorNA.definir(modo === "fixo" ? info.naoAtribuidoFixo : (info.porMes ? info.naoAtribuidoBase : info.naoAtribuidoFixo));
    };
    if (editando) modoBtn.addEventListener("click", () => ZoZo.menu.abrir(modoBtn, [
      { label: "Mesmo orçamento para todos os meses", check: modo === "fixo", onClick: () => { modo = "fixo"; pintarModo(); } },
      { label: "Orçamento só deste mês", check: modo === "mes", onClick: () => { modo = "mes"; pintarModo(); } },
    ], { posicao: "direita", checkEsquerda: true, largura: 290, label: "Tipo de orçamento" }));
    pintarModo();
    function salvar() {
      const v = valorNA.ler();
      if (!(v >= 0)) { valorNA.campo.setAttribute("aria-invalid", "true"); valorNA.editar(); return; }
      ctx.bridge.request(A.updateGrupo, { nome, naoAtribuido: v, modo, mes }).then((r: { coberto: number; restante: number }) => {
        ctx.toast(r.coberto > 0 ? "Orçamento salvo. " + F.moeda(r.coberto) + " cobriram categorias acima do orçamento; " + F.moeda(r.restante) + " ficaram sem atribuir."
          : "Orçamento do grupo salvo.", { duration: r.coberto > 0 ? 7000 : 3200 });
        return reabrir({ editando: false });
      }).catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" }));
    }
    function desagrupar() {
      ZoZo.feedback.confirmarExclusao("Desagrupar categorias?", "O valor não planejado do grupo será apagado. Os orçamentos das categorias individuais continuam valendo. Essa ação não pode ser desfeita.",
        { confirmar: "Desagrupar" })
        .then((ok) => ok && ctx.bridge.request(A.desagruparCategorias, { nome }).then(() => {
          ctx.detail.close({ silencioso: true }); ctx.toast("Categorias desagrupadas."); return ctx.recarregarTudo();
        }).catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" })));
    }

    const ordenadas = cats.slice().sort((a, b) => F.numero(b.gasto) - F.numero(a.gasto));
    const figura = (rotulo: string, conteudo: FilhoDom) => h("div", { class: T.grupoItem }, h("span", { class: T.grupoRotulo }, rotulo), conteudo);
    ctx.detail.open({
      title: "Grupo de categorias",
      selected: { tipo: "grupo", id: nome },
      voltar: o.voltar,
      botoes: editando
        ? [{ label: "Cancelar", onClick: () => abrirGrupo(nome, ctx, Object.assign({}, o, { editando: false })) }, { label: "Salvar orçamento", primario: true, onClick: salvar }]
        : (orcamentoAtivo() ? [{ label: "Editar orçamento", onClick: () => abrirGrupo(nome, ctx, Object.assign({}, o, { editando: true })) }] : []),
      menu: [{ label: "Desagrupar categorias", onClick: desagrupar }],
      render(body: HTMLElement) {
        const listaEl = h("div", { class: ZoZo.pecas.painelLista }, UI.Skeleton(3, { short: true }));
        mount(body,
          h("div", { class: [ZoZo.pecas.painelTopo, T.topoLinhas] },
            h("div", { class: [ZoZo.pecas.painelTopoInicio, T.leadPilha, T.colEsq] },
              h("div", { class: T.pilulas }, ordenadas.slice(0, 2).map((c) => UI.CategoryLabel(c, { pill: true })),
                maisCategorias(ordenadas, 2)),
              h("span", { class: [ZoZo.pecas.painelTopoNome, T.grupoNome] }, nome)),
            orcamentoAtivo() ? h("div", { class: T.grupoOrc },
              modoBtn,
              h("div", { class: T.grupoValores },
                figura("Subcategorias", h("span", { class: T.grupoValor }, F.moeda(info.subcategorias))),
                figura("Não atribuído", editando ? valorNA.el
                  : h("span", { class: T.grupoValor }, F.moeda(info.naoAtribuido))))) : null),
          orcamentoAtivo() ? C.detalheSecao(null,
            C.detalheLinha("Orçamento total do grupo", F.moeda(total)),
            C.detalheLinha("Gasto em " + mesNomeDe(mes), F.moeda(gasto)),
            UI.ProgressBar(total > 0 ? gasto / total : (gasto > 0 ? 1 : 0), { tone: gasto > total ? "over" : "ok", grande: true,
              label: gasto > total ? "Gasto acima do orçamento do grupo" : "Gasto dentro do orçamento do grupo" })) : null,
          C.detalheSecao("Categorias do grupo", h("div", { class: "tw:flex tw:flex-col" },
            ordenadas.map((c) => L.CategoryRow(c, { excluida: c.status === "excluida", onClick: () => abrirDetalhe(c, ctx, { voltar: () => abrirGrupo(nome, ctx, o) }) })))),
          C.detalheSecao("Transações do mês", listaEl));
        ctx.loadData("lancamentos", A.getLancamentos).then((dl) => {
          const ids = new Set(cats.map((c) => c.id));
          const itens = dl.lancamentos.filter((l) => !!l.categoriaId && ids.has(l.categoriaId) && l.data.startsWith(mes));
          mount(listaEl, itens.length
            // a transação abre aqui mesmo, com a seta para voltar a este grupo
            ? L.ListaPainel(itens, { onClick: (l: LancamentoTela) => { ZoZo.lancamentoPainel.abrir(l, ctx, { voltar: () => abrirGrupo(nome, ctx, Object.assign({}, o, { editando: false })) }); } })
            : UI.EmptyState("Nenhuma transação deste grupo no mês."));
        }).catch((e: ErroPonte) => mount(listaEl, UI.ErrorState(e.friendly)));
      },
    });
  }

  /** "+N": abre a lista (só leitura) das categorias que não couberam nas pílulas */
  function maisCategorias(lista: CategoriaTela[], visiveis: number) {
    if (lista.length <= visiveis) return null;
    const btn = h("button", { type: "button", class: T.mais, "aria-haspopup": "menu",
      "aria-label": "Ver as outras " + (lista.length - visiveis) + " categorias" }, "+" + (lista.length - visiveis));
    btn.addEventListener("click", () => ZoZo.menu.abrir(btn, lista.map((c): ItemMenu => ({
      render: () => h("div", { class: ZoZo.estrutura.menuItemEstatico, role: "menuitem", "aria-disabled": "true" }, UI.CategoryLabel(c, { pill: true })),
    })), { posicao: "esquerda", label: "Categorias", class: "tw:min-w-0! tw:w-max" }));       // largura das pílulas, sem sobra
    return btn;
  }

  /** Painel "Todas as categorias regulares" (ao clicar no gráfico) */
  function abrirTodas(ctx: ContextoApp) {
    const d = C.carregado(ZoZo.store.get(), "categorias");
    const regulares = (d.categorias || []).filter((c) => c.status === "regular");
    ctx.detail.open({
      title: "Categorias regulares",
      selected: { tipo: "categoria", id: "*" },
      render(body: HTMLElement) {
        const grafico = h("div", { class: ZoZo.pecas.painelGrafico });
        const tags = regulares.slice().sort((a, b) => b.gasto - a.gasto);
        mount(body,
          h("div", { class: [ZoZo.pecas.painelTopo, T.topoLinhas] },
            h("div", { class: [ZoZo.pecas.painelTopoInicio, T.leadPilha, T.colEsq] },
              h("div", { class: T.pilulas }, tags.slice(0, 2).map((c) => UI.CategoryLabel(c, { pill: true })),
                maisCategorias(tags, 2)),
              h("span", { class: ZoZo.pecas.painelTopoNome }, "Todas as categorias regulares")),
            h("div", { class: [ZoZo.pecas.painelTopoNumero, T.colDir] },
              h("span", { class: ZoZo.pecas.painelTopoRotulo }, "Gasto em " + mesNomeDe(d.mes)),
              h("span", { class: [ZoZo.pecas.painelTopoValor, "money"] }, F.moeda(d.resumo.gasto)),
              resumoGasto(d.resumo.gasto, d.resumo.reservado))),
          grafico,
          C.detalheSecao(null,
            h("div", { class: T.tabela, role: "table", "aria-label": "Categorias regulares" },
              h("div", { class: [T.tabelaLinha, T.tabelaCab], role: "row" },
                h("span", { role: "columnheader" }, "Categoria"), h("span", { role: "columnheader", class: "tw:text-right" }, "Gasto"),
                h("span", { role: "columnheader", class: "tw:text-right" }, "Orçamento"), h("span", { role: "columnheader", class: "tw:text-right" }, "Restante")),
              regulares.map((c) => {
                const resto = F.numero(c.reservado) - F.numero(c.gasto);
                return h("button", { type: "button", class: [T.tabelaLinha, T.tabelaLinhaBotao], role: "row", onClick: () => abrirDetalhe(c, ctx) },
                  h("span", { class: T.tabelaNome, role: "cell" }, h("span", { class: ZoZo.pecas.catPonto, style: { background: F.cor(c.cor, "var(--palette-16)") } }), h("span", null, c.icone ? [ZoZo.dom.emoji(c.icone), " "] : null, c.nome)),
                  h("span", { class: "money", role: "cell" }, F.moeda(c.gasto)),
                  h("span", { class: "money", role: "cell" }, F.moeda(c.reservado)),
                  h("span", { class: ["money", resto < 0 && "money--negative"], role: "cell" }, (resto < 0 ? "−" : "") + F.moeda(resto)));
              }))));
        graficoMeses(ctx, null, grafico);
      },
    });
  }

  /** "+": pesquisa em modelos prontos + "Nova categoria" (como no Copilot) */
  function botaoNovaCategoria(ctx: ContextoApp) {
    const btn = UI.IconButton("mais", "Nova categoria", { onPrimary: true, expanded: false });
    btn.setAttribute("aria-haspopup", "menu");
    btn.addEventListener("click", () => ZoZo.menu.abrir(btn, { largura: 270, render(el, api) {
      const dados = ZoZo.store.get().data.categorias;
      const existentes = new Set(((dados && dados.categorias) || []).map((c) => c.nome.toLowerCase()));
      const modelos = (ZoZo.regras.modelosCategoria || ZoZo.regras.categoriasSugeridas || []).filter((m) => !existentes.has(m.nome.toLowerCase()));
      const norm = (t: unknown) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      let termo = "";
      const busca = h("input", { type: "search", class: ZoZo.estrutura.menuPesquisaCampo, placeholder: "Pesquisar", "aria-label": "Pesquisar modelos" });
      const lista = h("div", { class: ZoZo.estrutura.menuListaRolagem });
      const desenhar = () => {
        const itens = modelos.filter((m) => !termo || norm(m.nome).includes(termo));
        mount(lista, h("div", { class: ZoZo.estrutura.menuSecao }, "Modelos de categoria"),
          itens.length ? itens.map((m) => h("button", { type: "button", class: ZoZo.estrutura.menuItem, onClick: () => {
            api.fechar();
            ctx.bridge.request(A.createCategoria, { categoria: Object.assign({ reservado: 0, status: "regular", grupo: null }, m) }).then((r: { categoria: Categoria }) => {
              ctx.toast("Categoria criada.");
              return ctx.recarregarTudo().then(() => abrirDetalhe(daLista(r.categoria.id) || r.categoria, ctx));
            }).catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" }));
          } }, h("span", { class: ZoZo.estrutura.menuEmoji }, ZoZo.dom.emoji(m.icone)), h("span", { class: ZoZo.estrutura.menuRotulo }, m.nome)))
            : h("p", { class: ZoZo.estrutura.menuVazio }, termo ? "Nenhum modelo encontrado." : "Todos os modelos já foram criados."));
      };
      busca.addEventListener("input", () => { termo = norm(busca.value.trim()); desenhar(); });
      mount(el, h("div", { class: ZoZo.estrutura.menuPesquisa }, ZoZo.icons.icon("pesquisar", { size: 14 }), busca), lista,
        h("div", { class: ZoZo.estrutura.menuSeparador }),
        h("button", { type: "button", class: ZoZo.estrutura.menuItem, onClick: () => { api.fechar(); ZoZo.modais.novaCategoria(ctx, { nome: termo ? busca.value.trim() : "", aoCriar: (c: Categoria) => abrirDetalhe(daLista(c.id) || c, ctx) }); } },
          ZoZo.icons.icon("mais", { size: 16, class: ZoZo.estrutura.menuIcone }), h("span", { class: ZoZo.estrutura.menuRotulo }, "Nova categoria")));
      desenhar();
      requestAnimationFrame(() => busca.focus());
    } }, { posicao: "direita", largura: 270, label: "Nova categoria", focar: false }));
    return btn;
  }

  ZoZo.categoriasShared = { abrirFormCategoria, abrirDetalhe, estruturar, abrirGrupo };

  ZoZo.pages.categorias = {
    titulo: "Categorias",
    topbar: (ctx) => [botaoNovaCategoria(ctx)],
    carregar: (ctx, force) => ctx.loadData("categorias", A.getCategorias, mesOrcamento ? { mes: mesOrcamento } : null, { force }),
    deps: (s) => [s.data.categorias, s.errors.categorias, s.ui.gruposFechados, s.selectedItem],
    render(state, ctx) {
      const espera = C.estadoCarregamento(state, ["categorias"], () => this.carregar(ctx, true), {
        skeleton: h("div", null, h("div", { class: ZoZo.pecas.esqueletoCardBaixo }), UI.Skeleton(8)),
      });
      if (espera) return C.pagina("page--categorias", espera);
      const d = C.carregado(state, "categorias");
      const todas = d.categorias || [];
      const regulares = todas.filter((c) => c.status === "regular");
      const excluidas = todas.filter((c) => c.status === "excluida");

      if (!todas.length) {
        return C.pagina("page--categorias", h("div", { class: [ZoZo.pecas.vazio, T.vazioInicio] },
          ZoZo.icons.icon("categorias", { size: 22, class: ZoZo.pecas.vazioIcone }),
          h("p", { class: ZoZo.pecas.vazioTexto }, "Nenhuma categoria cadastrada."),
          h("div", { class: ZoZo.pecas.painelAcoes },
            UI.Button("Criar categorias sugeridas", { variant: "primary", icon: "categorias", onClick: (e) => {
              (e.currentTarget as HTMLButtonElement).disabled = true;
              ctx.bridge.request(A.createCategoriasSugeridas).then(() => { ctx.toast("Categorias criadas."); return ctx.recarregarTudo(); })
                .catch((err: ErroPonte) => ctx.toast(err.friendly, { tone: "error" }));
            } }),
            UI.Button("Nova categoria", { icon: "mais", onClick: () => ZoZo.modais.novaCategoria(ctx, {}) }))));
      }

      return C.pagina("page--categorias",
        C.cardResumoDonut({
          ariaLabel: "Distribuição dos gastos por categoria",
          esquerda: { valor: d.resumo ? d.resumo.gasto : 0, label: rotuloGastoMes(d.mes || mesDeHoje(), ctx) },
          direita: { valor: d.resumo ? d.resumo.reservado : 0, label: "orçamento total" },
          segmentos: regulares.map((c) => ({ label: c.nome, cor: c.cor || undefined, valor: c.gasto })),
          onClick: () => abrirTodas(ctx),
        }),
        UI.Section({ key: "cat:regulares", title: "Categorias regulares", classeCabecalho: T.cabecalho, classeLead: T.cabecalhoLead,
          aside: [h("span", { class: T.colGasto }, "Gasto"), h("span", { class: T.colEspaco }), h("span", { class: T.colReservado }, "Reservado")] },
          regulares.length ? h("div", { class: T.lista }, linhas(regulares, false, state, ctx)) : UI.EmptyState("Nenhuma categoria regular.", { icon: "categorias" })),
        UI.Section({ key: "cat:excluidas", title: "Categorias excluídas" },
          excluidas.length ? h("div", { class: T.lista }, linhas(excluidas, true, state, ctx)) : UI.EmptyState("Nenhuma categoria excluída.", { icon: "categorias" })));
    },
    // vindo de outra tela (ex.: Top categorias do Dashboard): abre o painel da categoria
    selecionar(sel, ctx) {
      const dados = ZoZo.store.get().data.categorias;
      const c = ((dados && dados.categorias) || []).find((x) => x.id === sel.id);
      if (c) abrirDetalhe(c, ctx);
    },
  };
})(window.ZoZo);
