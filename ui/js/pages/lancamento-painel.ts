/* =============================================================
   ZoZo — Painel do lançamento (criar e editar no lugar)
   ------------------------------------------------------------
   • Tipo no título com menu (regras de troca abaixo)
   • Data, nome, valor e observação: clique e edite; salva ao sair do campo
   • Despesa/Estorno · Saída/Entrada acima do valor
   • Conta, categoria e recorrência abrem no próprio painel com "voltar"
   • Transferência nova: "Entre contas cadastradas" mostra a conta de destino (conta 1 → conta 2) e cria as duas
     transações ligadas (saída e entrada). Depois de criada, o painel mostra as duas contas; editar muda os dois
     lados e excluir exclui os dois
   • Histórico do mesmo nome no mesmo formato da lista principal
   ============================================================= */
(function (ZoZo: ZoZoGlobal) {
  "use strict";
  const { h, mount } = ZoZo.dom;
  const { icon } = ZoZo.icons;
  const UI = ZoZo.ui;
  const L = ZoZo.list;
  const F = ZoZo.format;
  const A = ZoZo.messages.ACTIONS;
  const store = ZoZo.store;

  /** Transação sendo criada ou editada no painel (a nova ainda não tem id) */
  type Rascunho = Omit<Lancamento, "id"> & { id?: Id };
  /** Recorrência escolhida antes de criar a transação: ligar a uma existente ou criar uma nova */
  type RecorrenciaPendente = { vincular?: LancamentoTela; nova?: { recorrencia?: string; parcelaAtual?: number; parcelaTotal?: number } } | null;
  type TipoDaTransacao = Pick<Lancamento, "tipo" | "sentido" | "debito">;
  /** O que o rótulo da recorrência precisa (transação de origem ou a escolha ainda não gravada) */
  type ComRecorrencia = Pick<Lancamento, "recorrencia" | "parcelaAtual" | "parcelaTotal">;

  const NOMES: Record<string, string> = { regular: "Regular", estorno: "Regular", interno: "Transferência", receita: "Receita", debito: "Débito", recorrente: "Recorrente", fatura: "Fatura" };

  /** Tipos para os quais uma transação pode mudar */
  function tiposPermitidos(l: TipoDaTransacao, novo: boolean): string[] {
    if (novo) return ["regular", "interno", "receita", "debito"];
    if (l.tipo === "recorrente" || l.tipo === "fatura") return [];   // permanece "Recorrente" / "Fatura" (pagamento de fatura)
    if (l.tipo === "regular" || l.tipo === "estorno") return ["regular", "interno", "receita", "debito"];
    if (l.tipo === "interno") return ["interno", "regular", "receita", "debito"];
    if (l.tipo === "receita") return ["receita", "interno", "regular", "debito"];
    if (l.tipo === "debito") return ["debito", "regular", "interno", "receita"];
    return [];
  }
  const ehVerde = (d: TipoDaTransacao) => d.tipo === "receita" || d.tipo === "estorno" || (d.tipo === "interno" && d.sentido === "entrada");
  // Débito: como Receita, mas é saída (sem verde) e tem Categoria e Recorrência
  const temCategoria = (d: TipoDaTransacao) => d.tipo === "regular" || d.tipo === "estorno" || d.tipo === "recorrente" || d.tipo === "debito" || d.tipo === "fatura";
  // Débito e pagamento de fatura saem de uma conta (cartão não)
  const ehDebito = (d: TipoDaTransacao) => d.tipo === "debito" || d.tipo === "fatura" || (d.tipo === "recorrente" && d.debito === true);
  // Contas que cada tipo oferece: Regular (despesa e estorno) só cartão de crédito; Receita e Débito só contas de
  // dinheiro; Transferência, todas. Recorrente e pagamento de fatura seguem a regra do débito (cartão não)
  const CONTAS_DINHEIRO: readonly string[] = ["corrente", "poupanca", "investimento", "outros"];
  const CONTAS_DO_TIPO: Record<string, readonly string[]> = { regular: ["cartao"], estorno: ["cartao"], receita: CONTAS_DINHEIRO, debito: CONTAS_DINHEIRO };
  function aceitaConta(d: TipoDaTransacao, c: { tipo: string }): boolean {
    const tipos = CONTAS_DO_TIPO[d.tipo];
    return tipos ? tipos.includes(c.tipo) : !ehDebito(d) || c.tipo !== "cartao";
  }
  /** A regra de contas do tipo numa frase (null: o tipo aceita qualquer conta) */
  function regraDaConta(d: TipoDaTransacao): string | null {
    if (d.tipo === "regular" || d.tipo === "estorno") return "Regular usa um cartão de crédito.";
    if (d.tipo === "receita" || d.tipo === "debito") return NOMES[d.tipo] + " usa uma conta corrente, poupança, de investimento ou outros.";
    return ehDebito(d) ? ZoZo.messages.FRIENDLY.DEBIT_ACCOUNT : null;
  }
  const NOVAS_CONTAS: Array<{ tipo: TipoConta; icone: string; label: string }> = [
    { tipo: "corrente", icone: "banco", label: "Conta corrente ou poupança" }, { tipo: "cartao", icone: "cartao", label: "Cartão de crédito" },
    { tipo: "investimento", icone: "investimentos", label: "Investimentos" }, { tipo: "emprestimo", icone: "emprestimo", label: "Empréstimos" },
    { tipo: "outros", icone: "carteira", label: "Outros" }];
  const norm = (t: unknown) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  function dataLonga(iso: string) {
    const d = F.parseData(iso);
    return d ? F.diaSemana(d) + ", " + d.getDate() + " " + F.mesAbrev(d.getMonth()) + " " + d.getFullYear() : "";
  }

  function carregarBase(ctx: ContextoApp) {
    return Promise.all([
      ctx.loadData("perfis", A.getPerfis), ctx.loadData("categorias", A.getCategorias), ctx.loadData("contas", A.getContas),
      ctx.loadData("lancamentos", A.getLancamentos), ctx.loadData("recorrencias", A.getRecorrencias),
    ].map((p) => p.catch(() => null)));
  }

  /** Recorrências existentes (origens), para o menu de vínculo */
  function origens() {
    const dados = store.get().data.lancamentos;
    const ls = (dados && dados.lancamentos) || [];
    return ls.filter((l) => l.tipo === "recorrente" && l.recorrencia && (!l.serieId || l.serieId === l.id));
  }
  function rotuloRecorrencia(r: ComRecorrencia | null) {
    if (!r) return "";
    if (r.recorrencia === "parcelada") return "Parcelado" + (r.parcelaTotal ? " · " + r.parcelaAtual + "/" + r.parcelaTotal : "");
    const f = r.recorrencia && Object.hasOwn(ZoZo.servico.FREQUENCIAS, r.recorrencia) ? ZoZo.servico.FREQUENCIAS[r.recorrencia] : null;
    return f ? f.rotulo : "Mensal";
  }

  /** l: a transação (ou só o id dela, depois de gravar); null = nova */
  function abrir(l: { id: Id } | null, ctx: ContextoApp, opts?: OpcoesPainelLancamento) {
    return carregarBase(ctx).then(() => {
      const dados = store.get().data.lancamentos;
      const achada = l ? ((dados && dados.lancamentos) || []).find((x) => x.id === l.id) : undefined;
      const atual = achada || (l && "descricao" in l ? (l as LancamentoTela) : null);
      if (l && !atual) { ctx.detail.close({ silencioso: true }); return; }     // a transação não existe mais
      renderizar(atual, ctx, opts || {});
    });
  }

  function renderizar(original: LancamentoTela | null, ctx: ContextoApp, opts: OpcoesPainelLancamento) {
    const novo = !original;
    // a transação gravada (só é lida quando !novo: editar, excluir, dividir, histórico)
    const gravada = original as LancamentoTela;
    const st = store.get();
    // Listas lidas de novo a cada desenho: uma categoria/perfil criado no meio da transação aparece na hora
    const listas = () => { const s = store.get().data; return { contas: (s.contas && s.contas.contas) || [], cats: (s.categorias && s.categorias.categorias) || [], perfis: (s.perfis && s.perfis.perfis) || [] }; };
    let { contas, cats, perfis } = listas();
    const filtroPerfil = ((st.ui.filtros && st.ui.filtros.perfis) || []);
    // Perfil (campo, regra de perfil obrigatório e divisão entre perfis): só contas com o recurso de Perfis
    const comPerfis = ZoZo.recursos.perfis();
    const d: Rascunho = novo
      ? Object.assign({
        tipo: "regular", data: F.iso(new Date()), descricao: "", valor: 0,
        contaId: (contas.find((c) => !c.oculta) || { id: null }).id,
        categoriaId: (cats.find((c) => c.status === "regular") || { id: null }).id,
        perfilId: comPerfis && filtroPerfil.length === 1 ? filtroPerfil[0] : null, notas: "", sentido: "saida" as Sentido,
      }, opts.preset || {})
      : Object.assign({}, original);
    d.sentido = d.sentido || "saida";
    // nova: começa na primeira conta que o tipo aceita (Regular = o primeiro cartão)
    if (novo && !contas.some((c) => c.id === d.contaId && aceitaConta(d, c))) d.contaId = (contas.find((c) => !c.oculta && aceitaConta(d, c)) || { id: null }).id;
    let pendenteRec: RecorrenciaPendente = null;      // recorrência escolhida antes de criar o lançamento
    let pendenteDiv: ParteDivisao[] | null = null;    // divisão escolhida antes de criar (gravada junto com a transação)
    // Transferência entre contas cadastradas: ao criar, a caixa e a conta de destino; depois, o outro lado gravado
    let entreContas = false;
    let contaDestinoId: Id | null = null;
    const pareada = !novo && !!gravada.transferencia && !!gravada.parTransferencia;
    const comDuasContas = () => (novo ? d.tipo === "interno" && entreContas : pareada);
    /** a divisão escolhida ainda fecha com o valor e a data da transação nova? */
    const divisaoFecha = () => !!pendenteDiv && pendenteDiv.reduce((s, p) => s + Math.round(p.valor * 100), 0) === Math.round((d.valor || 0) * 100)
      && pendenteDiv.every((p) => p.data === d.data);
    const semEntrada = Object.assign({}, opts, { recemCriada: false });
    const reabrir = () => abrir(novo ? null : { id: gravada.id }, ctx, semEntrada);
    const voltarParaCa = () => { abrir(novo ? null : { id: gravada.id }, ctx, semEntrada); };

    /* ---------- gravação ---------- */
    const statusEl = h("span", { class: ZoZo.pecas.lpSituacao, "aria-live": "polite" });
    function payload() {
      return {
        data: d.data, descricao: d.descricao, valor: d.valor, tipo: d.tipo, contaId: d.contaId || null,
        categoriaId: temCategoria(d) ? d.categoriaId || null : null, perfilId: d.perfilId || null, notas: d.notas || "",
        recorrencia: d.tipo === "recorrente" ? d.recorrencia : null, parcelaAtual: d.parcelaAtual || null, parcelaTotal: d.parcelaTotal || null,
        sentido: d.tipo === "interno" ? d.sentido : null, debito: d.tipo === "recorrente" && d.debito === true ? true : undefined,
      };
    }
    let fila: Promise<unknown> = Promise.resolve();
    function salvar(desfazer?: () => void) {
      if (novo) return Promise.resolve();
      if (!d.descricao.trim() || !(d.valor > 0)) { if (desfazer) desfazer(); statusEl.textContent = "Nome e valor são obrigatórios."; statusEl.className = ZoZo.pecas.lpSituacaoErro; return Promise.resolve(); }
      statusEl.textContent = "Salvando…"; statusEl.className = ZoZo.pecas.lpSituacao;
      fila = fila.then(() => ctx.bridge.request(A.updateLancamento, { id: gravada.id, lancamento: payload() })
        .then(() => { statusEl.textContent = "Salvo"; statusEl.className = ZoZo.pecas.lpSituacaoOk; return ctx.recarregarTudo(); })
        .catch((e: ErroPonte) => { if (desfazer) desfazer(); statusEl.textContent = e.friendly; statusEl.className = ZoZo.pecas.lpSituacaoErro; }));
      return fila;
    }

    /* ---------- título: tipo com menu ---------- */
    const permitidos = pareada ? [] : tiposPermitidos(original || d, novo);   // transferência entre contas continua transferência
    const tituloTxt = h("span", null, NOMES[d.tipo] || "Transação");
    const tituloBtn = h("button", { type: "button", class: permitidos.length ? ZoZo.pecas.tipoSelecao : ZoZo.pecas.tipoSelecaoFixo, "aria-haspopup": permitidos.length ? "menu" : undefined },
      tituloTxt, permitidos.length ? icon("chevron-down", { size: 14, stroke: 2.25 }) : null);
    if (permitidos.length) {
      tituloBtn.addEventListener("click", () => ZoZo.menu.abrir(tituloBtn, permitidos.map((t) => ({
        label: NOMES[t], check: NOMES[t] === NOMES[d.tipo],
        onClick: () => {
          if (NOMES[t] === NOMES[d.tipo]) return;
          const antes = { tipo: d.tipo, contaId: d.contaId, sentido: d.sentido };
          d.tipo = t;
          if (t !== "interno") d.sentido = "saida";
          // Cada tipo aceita certas contas (aceitaConta): a escolhida não serve — ao criar ou ao editar — troca
          // para a primeira que serve; sem nenhuma, avisa em vez de falhar calado
          const regra = regraDaConta(d);
          const c = contas.find((x) => x.id === d.contaId);
          if (regra && (!c || !aceitaConta(d, c))) {
            const conta = contas.find((x) => !x.oculta && aceitaConta(d, x));
            if (!conta) { Object.assign(d, antes); ctx.toast(regra + " Nenhuma conta assim está cadastrada.", { tone: "error" }); return; }
            d.contaId = conta.id;
            if (!novo) ctx.toast(regra + " A transação passou para " + conta.nome + ".");
          }
          if (novo) desenhar(); else salvar(() => Object.assign(d, antes)).then(() => reabrir());
        },
      })), { posicao: "esquerda", label: "Tipo de transação", checkEsquerda: true }));
    }

    /* ---------- campos ---------- */
    // Entrada suave ao começar uma transação nova e logo depois de criá-la (não a cada campo salvo)
    const corpo = h("div", { class: [ZoZo.pecas.lp, (novo || opts.recemCriada) && "lp--entrar"] });

    function campoData() {
      const rotulo = h("button", { type: "button", class: ZoZo.pecas.lpData, title: "Alterar data" }, dataLonga(d.data));
      rotulo.addEventListener("click", () => ZoZo.calendario.abrir(rotulo, d.data, (v) => {
        const antes = d.data; d.data = v;
        rotulo.textContent = dataLonga(d.data);
        salvar(() => { d.data = antes; rotulo.textContent = dataLonga(antes); });
      }, { rotulo: "Data da transação" }));
      return rotulo;
    }

    function campoNome() {
      const input = h("input", { type: "text", class: ["lp-name", ZoZo.pecas.lpNome], placeholder: "Nome", value: d.descricao, maxlength: String(ZoZo.regras.limiteNome), "aria-label": "Nome" });
      if (novo) input.dataset.autofocus = "";
      input.addEventListener("input", () => { if (novo) d.descricao = input.value; });
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); input.blur(); } });
      input.addEventListener("blur", () => {
        const v = input.value.trim();
        if (novo) { d.descricao = v; return; }
        if (v === d.descricao) return;
        const antes = d.descricao; d.descricao = v;
        salvar(() => { d.descricao = antes; input.value = antes; });
      });
      return input;
    }

    function campoValor() {
      // editando, o símbolo da moeda continua na frente do valor (data-com-simbolo)
      const input = h("input", { type: "text", inputmode: "decimal", class: ["lp-value", ZoZo.pecas.lpValor, "money", ehVerde(d) && "money--income"], "aria-label": "Valor",
        value: F.moeda(d.valor || 0), "data-com-simbolo": "" });
      // sem selecionar tudo; transação nova (sem valor): o símbolo da moeda já aparece ("R$ "), pronto para digitar
      input.addEventListener("focus", () => { input.value = d.valor ? F.valorParaEditar(input, d.valor) : F.simbolo() + " "; F.cursorNoFim(input); });
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); input.blur(); } });
      input.addEventListener("blur", () => {
        const v = F.parseMoeda(input.value);
        const valido = v > 0 && v < 1e12;
        if (!valido && /\d/.test(input.value)) { statusEl.textContent = "Valor inválido: use só números, como 1.234,56."; statusEl.className = ZoZo.pecas.lpSituacaoErro; }
        if (valido && Math.round(v * 100) !== Math.round((d.valor || 0) * 100)) {
          const antes = d.valor; d.valor = Math.round(v * 100) / 100;
          salvar(() => { d.valor = antes; input.value = F.moeda(antes); });
        }
        input.value = F.moeda(d.valor || 0);
      });
      // transação nova: já é o campo, pronto para digitar; existente: mostra o valor (com o "R$" pequeno) e edita ao clicar
      if (novo) return input;
      return ZoZo.inline.vitrine(input, "Valor").el;
    }

    /** "Despesa ▾" / "Saída ▾" acima do valor */
    function subtipo() {
      if (d.tipo === "debito" || d.tipo === "receita" || d.tipo === "recorrente" || d.tipo === "fatura") return null;    // débito é sempre saída: sem rótulo
      const regular = d.tipo === "regular" || d.tipo === "estorno";
      const opcoes = regular ? [["regular", "Despesa"], ["estorno", "Estorno"]] : [["saida", "Saída"], ["entrada", "Entrada"]];
      const atual = regular ? d.tipo : d.sentido;
      const rotulo = (opcoes.find(([v]) => v === atual) || opcoes[0])[1];
      const btn = h("button", { type: "button", class: ZoZo.pecas.lpSub, "aria-haspopup": "menu" }, rotulo, icon("chevron-down", { size: 13, stroke: 2.25 }));
      // entre contas: sempre sai da conta 1 e entra na conta 2; o seletor some, mas guarda o lugar (o valor não se move)
      if (comDuasContas()) { btn.classList.add("tw:invisible"); btn.setAttribute("aria-hidden", "true"); btn.tabIndex = -1; return btn; }
      btn.addEventListener("click", () => ZoZo.menu.abrir(btn, opcoes.map(([v, t]) => ({
        label: t, check: v === atual,
        onClick: () => {
          if (v === atual) return;
          const antes = { tipo: d.tipo, sentido: d.sentido };
          if (regular) d.tipo = v; else d.sentido = v as Sentido;
          if (novo) desenhar(); else salvar(() => Object.assign(d, antes)).then(() => reabrir());
        },
      })), { posicao: "direita", label: regular ? "Despesa ou estorno" : "Saída ou entrada", checkEsquerda: true, class: ZoZo.estrutura.menuCompacto }));
      return btn;
    }

    /** Seta ao lado de uma pílula: mostra no painel de informações a conta, categoria, perfil ou recorrência
        (com "voltar" para esta transação). Não mexe nos filtros da lista de Transações. */
    function seta(rotulo: string, abrirPainel: () => void, tamanho = 14) {
      if (novo) return null;
      return h("button", { type: "button", class: [ZoZo.pecasFn.botaoIcone("", true), "lp-ver", ZoZo.pecas.setaVer], "aria-label": "Ver " + rotulo, title: "Ver " + rotulo,
        onClick: abrirPainel }, icon("chevron-right", { size: tamanho }));
    }

    /** Botão de uma conta (ponto da cor + nome), com o menu das contas que podem ser escolhidas */
    function botaoConta(id: Id | null | undefined, vazioTxt: string, opcoes: ContaTela[], rotulo: string, aoEscolher: (c: ContaTela) => void) {
      const conta = contas.find((c) => c.id === id);
      const btn = h("button", { type: "button", class: ZoZo.pecas.lpConta, "aria-haspopup": "menu", title: rotulo },
        h("span", { class: ZoZo.pecas.lpContaPonto, style: { background: F.cor(conta && conta.cor, "var(--palette-16)") } }),
        h("span", null, conta ? conta.nome + (conta.ultimos4Digitos ? " " + conta.ultimos4Digitos : "") : vazioTxt));
      btn.setAttribute("aria-label", rotulo + ": " + (conta ? conta.nome : vazioTxt));
      btn.addEventListener("click", () => ZoZo.menu.contas(btn, { contas: opcoes, atual: id || null,
        aoEscolher: (c: ContaTela) => { if (c.id !== id) aoEscolher(c); }, vazio: "Cadastre outra conta para transferir entre contas" }));
      return btn;
    }
    /** Transferência entre contas: conta 1 → conta 2. Cada lado lista as contas visíveis, menos a do outro lado */
    function campoDuasContas() {
      // cartão de crédito não entra (abater a fatura é o Pagar fatura); a conta já gravada continua na lista
      const visiveis = (atual: Id | null | undefined, outra: Id | null | undefined) => contas.filter((c) => c.id === atual || (!c.oculta && c.tipo !== "cartao" && c.id !== outra));
      let origem: Id | null | undefined, destino: Id | null | undefined;
      let trocarOrigem: (c: ContaTela) => void, trocarDestino: (c: ContaTela) => void;
      if (novo) {
        origem = d.contaId; destino = contaDestinoId;
        trocarOrigem = (c) => { d.contaId = c.id; if (contaDestinoId === c.id) contaDestinoId = null; desenhar(); };
        trocarDestino = (c) => { contaDestinoId = c.id; desenhar(); };
      } else {
        // a transação aberta pode ser a saída ou a entrada; a outra é atualizada pelo id dela (o serviço espelha o resto)
        const saida = gravada.transferencia && gravada.transferencia.lado === "saida";
        const daqui = (c: ContaTela) => { const antes = d.contaId; d.contaId = c.id; salvar(() => { d.contaId = antes; }).then(reabrir); };
        const doPar = (c: ContaTela) => {
          statusEl.textContent = "Salvando…"; statusEl.className = ZoZo.pecas.lpSituacao;
          fila = fila.then(() => ctx.bridge.request(A.updateLancamento, { id: gravada.parTransferencia,
            lancamento: Object.assign(payload(), { contaId: c.id, sentido: saida ? "entrada" : "saida" }) })
            .then(() => ctx.recarregarTudo()).then(reabrir)
            .catch((e: ErroPonte) => { statusEl.textContent = e.friendly; statusEl.className = ZoZo.pecas.lpSituacaoErro; }));
        };
        origem = saida ? d.contaId : gravada.contaPar; destino = saida ? gravada.contaPar : d.contaId;
        trocarOrigem = saida ? daqui : doPar; trocarDestino = saida ? doPar : daqui;
      }
      return h("div", { class: ZoZo.pecas.lpContasPar },
        botaoConta(origem, "Sem conta", visiveis(origem, destino), "Conta de saída", trocarOrigem),
        h("span", { class: ZoZo.pecas.lpContasSeta, "aria-hidden": "true" }, icon("seta-direita", { size: 14, stroke: 2.25 })),
        botaoConta(destino, novo ? "Conta de destino" : "Sem conta", visiveis(destino, origem), "Conta de entrada", trocarDestino));
    }
    /** "Entre contas cadastradas": só ao criar uma transferência */
    function campoEntreContas() {
      if (!novo || d.tipo !== "interno") return null;
      const input = h("input", { type: "checkbox", class: ZoZo.pecas.lpEntreContasEntrada, "data-entre-contas": "" }) as HTMLInputElement;
      input.checked = entreContas;
      input.addEventListener("change", () => {
        entreContas = input.checked;
        if (entreContas) {
          d.sentido = "saida";
          // a conta de saída também não pode ser um cartão: passa para a primeira conta que serve
          const atual = contas.find((c) => c.id === d.contaId);
          if (!atual || atual.tipo === "cartao") d.contaId = (contas.find((c) => !c.oculta && c.tipo !== "cartao") || { id: null }).id;
        }
        statusEl.textContent = "";
        desenhar();
        corpo.querySelector<HTMLInputElement>("[data-entre-contas]")?.focus();
      });
      return h("label", { class: ZoZo.pecas.lpEntreContas }, input,
        h("span", { class: ZoZo.pecas.lpEntreContasQuadro, "aria-hidden": "true" }, icon("check", { size: 7, stroke: 4 })),
        h("span", null, "Entre contas cadastradas"));
    }

    /** Conta: escolhida no menu (ao criar e depois, em qualquer tipo); a seta ao lado lista as transações dela */
    function campoConta() {
      if (comDuasContas()) return campoDuasContas();
      const conta = contas.find((c) => c.id === d.contaId);
      const conteudo = [h("span", { class: ZoZo.pecas.lpContaPonto, style: { background: F.cor(conta && conta.cor, "var(--palette-16)") } }),
        h("span", null, conta ? conta.nome + (conta.ultimos4Digitos ? " " + conta.ultimos4Digitos : "") : "Sem conta")];
      const btn = h("button", { type: "button", class: ZoZo.pecas.lpConta, "aria-haspopup": "menu", title: "Trocar conta" }, conteudo);   // clicar na conta abre a lista
      // só as contas que o tipo aceita; a atual continua na lista (transação antiga numa conta de outro tipo)
      const escolhiveis = contas.filter((c) => c.id === d.contaId || (!c.oculta && aceitaConta(d, c)));
      const novas = NOVAS_CONTAS.filter((n) => aceitaConta(d, n));
      const regra = regraDaConta(d);
      btn.addEventListener("click", () => ZoZo.menu.contas(btn, {
        contas: escolhiveis, atual: d.contaId,
        aoEscolher: (c: ContaTela) => {
          if (c.id === d.contaId) return;
          const antes = d.contaId; d.contaId = c.id;
          if (novo) desenhar(); else salvar(() => { d.contaId = antes; }).then(reabrir);
        },
        vazio: regra || "Nenhuma conta cadastrada",
        // "Nova conta" oferece só os tipos que servem (Regular: direto o cartão)
        rodape: [novas.length === 1
          ? { icone: "mais", label: "Nova conta", onClick: () => novaConta(novas[0].tipo) }
          : { icone: "mais", label: "Nova conta", submenu: novas.map((n) => ({ icone: n.icone, label: n.label, onClick: () => novaConta(n.tipo) })) }],
      }));
      return h("div", { class: ZoZo.pecas.lpContaLinha }, btn,
        conta ? seta(conta.nome, () => ZoZo.contasShared.abrirDetalheConta(conta, ctx, { voltar: voltarParaCa }), 16) : null);
    }
    /** Cria a conta e já a escolhe nesta transação */
    function novaConta(tipo: TipoConta) {
      ZoZo.modais.novaConta(ctx, tipo, { aoCriar: (c: { id: Id }) => {
        const antes = d.contaId; d.contaId = c.id;
        ctx.loadData("contas", A.getContas, null, { force: true }).catch(() => null).then(() => {
          if (novo) desenhar(); else salvar(() => { d.contaId = antes; }).then(reabrir);
        });
      } });
    }

    /** Menu de categorias (pesquisa, seta → painel da categoria, + Nova categoria) */
    function menuCategorias(anchor: HTMLElement) {
      ZoZo.menu.abrir(anchor, { largura: 280, render(el, api) {
        let termo = "";
        const busca = h("input", { type: "search", class: ZoZo.estrutura.menuPesquisaCampo, placeholder: "Pesquisar", "aria-label": "Pesquisar categoria" });
        const lista = h("div", { class: ZoZo.estrutura.menuListaRolagem });
        const escolher = (id: Id) => { api.fechar(); const antes = d.categoriaId; d.categoriaId = id; if (novo) desenhar(); else salvar(() => { d.categoriaId = antes; }).then(() => reabrir()); };
        const desenharLista = () => mount(lista, cats.filter((c) => !termo || norm(c.nome).includes(termo)).map((c) => h("div", { class: [ZoZo.estrutura.menuItemDividido, c.id === d.categoriaId && "is-checked"] },
          h("button", { type: "button", class: ZoZo.estrutura.menuDivididoPrincipal, onClick: () => escolher(c.id) }, UI.CategoryLabel(c, { pill: true })),
          novo ? null : h("button", { type: "button", class: ZoZo.pecasFn.botaoIcone("", true), "aria-label": "Ver categoria " + c.nome, title: "Ver categoria",
            onClick: () => { api.fechar(); ZoZo.categoriasShared.abrirDetalhe(c, ctx, { voltar: voltarParaCa }); } }, icon("chevron-right", { size: 14 })))));
        busca.addEventListener("input", () => { termo = norm(busca.value.trim()); desenharLista(); });
        mount(el, h("div", { class: ZoZo.estrutura.menuPesquisa }, icon("pesquisar", { size: 14 }), busca), lista, h("div", { class: ZoZo.estrutura.menuSeparador }),
          h("button", { type: "button", class: ZoZo.estrutura.menuItem, onClick: () => { api.fechar(); ZoZo.modais.novaCategoria(ctx, { nome: termo ? busca.value.trim() : "",
            // recarrega as categorias antes de escolher: a nova já aparece selecionada no painel
            aoCriar: (c: { id: Id }) => ctx.loadData("categorias", A.getCategorias, null, { force: true }).catch(() => null).then(() => escolher(c.id)) }); } },
            icon("mais", { size: 16, class: ZoZo.estrutura.menuIcone }), h("span", { class: ZoZo.estrutura.menuRotulo }, "Nova categoria")));
        desenharLista();
        requestAnimationFrame(() => busca.focus());
      } }, { posicao: "esquerda", largura: 280, label: "Categoria", focar: false });
    }

    /** Menu de recorrências — o mesmo ao criar e ao editar: as recorrências (a atual marcada, seta → painel
        dela), "Sem recorrência" logo abaixo da última quando há uma, e "+ Nova recorrência". */
    function menuRecorrencia(anchor: HTMLElement) {
      const recorrente = !novo && d.tipo === "recorrente";
      const ehOrig = recorrente && (!d.serieId || d.serieId === gravada.id);
      const atualId = recorrente ? (ehOrig ? gravada.id : d.serieId) : (pendenteRec && pendenteRec.vincular ? pendenteRec.vincular.id : null);
      const temRecorrencia = recorrente || !!pendenteRec;
      // a origem de uma série não pode entrar em outra série (os membros dela ficariam órfãos)
      const lista = origens().filter((o) => !ehOrig || o.id === gravada.id);
      const itens = lista.map((o): ItemMenu => ({ render: (api) => h("div", { class: [ZoZo.estrutura.menuItemDividido, o.id === atualId && "is-checked"] },
        h("button", { type: "button", class: ZoZo.estrutura.menuDivididoPrincipal, onClick: () => { api.fechar(); if (o.id !== atualId) vincular(o); } },
          h("span", { class: ZoZo.pecas.letra }, o.recorrencia === "parcelada" ? "P" : "R"), h("span", { class: ZoZo.estrutura.menuRotulo }, o.descricao), h("small", { class: ZoZo.estrutura.menuDica }, rotuloRecorrencia(o))),
        novo ? null : h("button", { type: "button", class: ZoZo.pecasFn.botaoIcone("", true), "aria-label": "Ver recorrência " + o.descricao, onClick: () => { api.fechar(); abrirRecorrencia(o.id); } }, icon("chevron-right", { size: 14 }))) }));
      if (temRecorrencia) itens.push({ label: "Sem recorrência", onClick: semRecorrencia });
      // membro de uma série: "Nova recorrência" só depois de sair dela (Sem recorrência)
      if (!recorrente || ehOrig) {
        if (itens.length) itens.push({ separador: true });
        // parcelado: o valor da transação é o TOTAL da compra (o ZoZo divide pelas parcelas)
        itens.push({ icone: "mais", label: "Nova recorrência", onClick: () => ZoZo.modais.frequencia(ctx, novo ? null : gravada.id,
          novo ? { valor: d.valor, aoEscolher: (dados: NonNullable<RecorrenciaPendente>["nova"]) => { pendenteRec = { nova: dados }; desenhar(); } } : { valor: d.valor, aoTerminar: reabrir }) });
      }
      ZoZo.menu.abrir(anchor, itens, { posicao: "esquerda", largura: 290, label: "Recorrência" });

      function semRecorrencia() {
        if (novo) { pendenteRec = null; desenhar(); return; }
        const desfazer = () => ctx.bridge.request(A.desvincularRecorrencia, { id: gravada.id })
          .then(() => { ctx.toast("Recorrência removida desta transação."); return ctx.recarregarTudo().then(reabrir); })
          .catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" }));
        if (!ehOrig) return desfazer();
        // origem: as parcelas futuras somem e as já lançadas deixam de fazer parte da série
        ZoZo.feedback.confirmarExclusao("Remover recorrência?", "As parcelas e ocorrências futuras desta série serão excluídas. As transações já lançadas continuam, sem recorrência. Essa ação não pode ser desfeita.",
          { confirmar: "Remover" }).then((ok) => { if (ok) desfazer(); });
      }
    }
    function vincular(o: LancamentoTela) {
      if (novo) { pendenteRec = { vincular: o }; desenhar(); return; }
      ctx.bridge.request(A.vincularRecorrencia, { id: gravada.id, serieId: o.id })
        .then(() => { ctx.toast("Transação ligada à recorrência."); return ctx.recarregarTudo().then(reabrir); })
        .catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" }));
    }
    function abrirRecorrencia(serieId: Id | null | undefined) {
      ctx.loadData("recorrencias", A.getRecorrencias, null, { force: true }).then((r) => {
        const oc = r.recorrencias.concat(r.proximas, r.arquivadas).find((x) => x.serieId === serieId);
        if (oc) ZoZo.recorrenciasShared.abrirDetalhe(oc, ctx, { voltar: voltarParaCa });
        else ctx.toast("Esta recorrência não tem ocorrência neste mês.", { tone: "aviso" });
      });
    }

    const perfilAtual = () => perfis.find((x) => x.id === d.perfilId) || null;
    function campoPerfil() {
      const p = perfilAtual();
      const btn = p ? h("button", { type: "button", class: ZoZo.pecas.lpPilulaBotao, "aria-haspopup": "menu" }, UI.Tag(p.nome, p.cor, { class: "tag--upper" }))
        : h("button", { type: "button", class: ZoZo.pecas.lpMais, "aria-label": "Adicionar perfil", "aria-haspopup": "menu" }, icon("mais", { size: 14 }));
      // sem "Sem perfil": nas contas com Perfis toda transação tem perfil (regra do serviço)
      btn.addEventListener("click", () => ZoZo.menu.perfis(btn, ctx, {
        perfis: perfis.filter((x) => !x.arquivado || x.id === d.perfilId), atual: d.perfilId,
        aoEscolher: (x: { id: Id }) => { const antes = d.perfilId; d.perfilId = x.id; if (novo) desenhar(); else salvar(() => { d.perfilId = antes; }).then(reabrir); },
        aoCriar: (np: { id: Id }) => {
          const antes = d.perfilId; d.perfilId = np.id;
          ctx.loadData("perfis", A.getPerfis, null, { force: true }).catch(() => null).then(() => {
            if (novo) desenhar(); else salvar(() => { d.perfilId = antes; }).then(reabrir);
          });
        },
      }));
      return btn;
    }

    function campoNotas() {
      const t = h("textarea", { class: ZoZo.pecas.lpNotas, rows: "1", placeholder: "Adicionar uma observação...", "aria-label": "Observação", maxlength: "2000" });
      t.value = d.notas || "";
      const ajustar = () => { t.style.height = "auto"; t.style.height = Math.max(24, t.scrollHeight) + "px"; };
      t.addEventListener("input", () => { ajustar(); if (novo) d.notas = t.value; });
      t.addEventListener("blur", () => {
        if (novo) { d.notas = t.value; return; }
        if (t.value === (d.notas || "")) return;
        const antes = d.notas; d.notas = t.value;
        salvar(() => { d.notas = antes; t.value = antes || ""; });
      });
      requestAnimationFrame(ajustar);
      return t;
    }

    /** Histórico: lançamentos com o mesmo nome (lista agrupada por mês e dia) */
    function historico() {
      if (novo) return null;
      const dados = store.get().data.lancamentos;
      const todos = (dados && dados.lancamentos) || [];
      const itens = todos.filter((x) => x.id !== gravada.id && norm(x.descricao) === norm(gravada.descricao)).slice(0, 40);
      if (!itens.length) return null;
      return h("section", { class: ZoZo.pecas.lpHistorico }, L.ListaPainel(itens, { onClick: (x: LancamentoTela) => { abrir(x, ctx, { voltar: voltarParaCa }); } }));
    }

    /* ---------- montagem ---------- */
    function desenhar() {
      ({ contas, cats, perfis } = listas());
      tituloTxt.textContent = NOMES[d.tipo] || "Transação";               // o título acompanha o tipo escolhido
      const recAtual: (ComRecorrencia & { id?: Id; descricao: string }) | null = !novo && d.tipo === "recorrente"
        ? origens().find((o) => o.id === (d.serieId && !String(d.serieId).startsWith("removida:") ? d.serieId : gravada.id)) || d : null;
      const chipRec = recAtual
        ? h("button", { type: "button", class: ZoZo.pecas.lpRec, "aria-haspopup": "menu" }, h("span", { class: ZoZo.pecas.letraPequena }, recAtual.recorrencia === "parcelada" ? "P" : "R"), rotuloRecorrencia(recAtual))
        : pendenteRec
          ? h("button", { type: "button", class: ZoZo.pecas.lpRec, "aria-haspopup": "menu" }, h("span", { class: ZoZo.pecas.letraPequena }, "R"),
            pendenteRec.vincular ? pendenteRec.vincular.descricao : rotuloRecorrencia(Object.assign({}, pendenteRec.nova)))
          : h("button", { type: "button", class: ZoZo.pecas.lpMais, "aria-label": "Adicionar recorrência", "aria-haspopup": "menu" }, icon("mais", { size: 14 }));
      chipRec.addEventListener("click", () => menuRecorrencia(chipRec));

      const cat = cats.find((c) => c.id === d.categoriaId);
      const chipCat = cat ? h("button", { type: "button", class: ZoZo.pecas.lpPilulaBotao, "aria-haspopup": "menu" }, UI.CategoryLabel(cat, { pill: true }))
        : h("button", { type: "button", class: ZoZo.pecas.lpMais, "aria-label": "Adicionar categoria", "aria-haspopup": "menu" }, icon("mais", { size: 14 }));
      chipCat.addEventListener("click", () => menuCategorias(chipCat));
      const perfil = perfilAtual();

      mount(corpo,
        h("section", { class: ZoZo.pecas.lpTopo },
          h("div", { class: ZoZo.pecas.lpTopoEsquerda }, campoData(), campoNome(), campoConta(), campoEntreContas()),
          h("div", { class: ZoZo.pecas.lpTopoDireita }, subtipo(), campoValor())),
        h("section", { class: ZoZo.pecas.lpProps },
          temCategoria(d) ? h("div", { class: [ZoZo.pecas.lpProp, ZoZo.pecas.ctxPilulasPainel] }, h("span", { class: ZoZo.pecas.lpPropRotulo }, "Categoria"),
            h("div", { class: ZoZo.pecas.lpPilula }, chipCat, cat ? seta(cat.nome, () => ZoZo.categoriasShared.abrirDetalhe(cat, ctx, { voltar: voltarParaCa })) : null)) : null,
          comPerfis ? h("div", { class: [ZoZo.pecas.lpProp, ZoZo.pecas.ctxPilulasPainel] }, h("span", { class: ZoZo.pecas.lpPropRotulo }, "Perfil"),
            h("div", { class: ZoZo.pecas.lpPilula }, campoPerfil(), perfil ? seta(perfil.nome, () => ZoZo.perfilShared.abrirDetalhe(perfil, ctx, { voltar: voltarParaCa })) : null)) : null,
          // recorrência: só despesa e débito (estorno repetido viraria gasto; o serviço recusa: RECURRENCE_TYPE)
          temCategoria(d) && d.tipo !== "fatura" && d.tipo !== "estorno" ? h("div", { class: [ZoZo.pecas.lpProp, ZoZo.pecas.ctxPilulasPainel] }, h("span", { class: ZoZo.pecas.lpPropRotulo }, "Recorrência"),
            h("div", { class: ZoZo.pecas.lpPilula }, chipRec, recAtual ? seta(recAtual.descricao || "recorrência", () => abrirRecorrencia(recAtual.id || d.serieId)) : null)) : null,
          // Divisão entre perfis: rachada → resumo; senão o "+" (igual ao da recorrência; também em recorrentes já criadas)
          podeDividir ? h("div", { class: [ZoZo.pecas.lpProp, ZoZo.pecas.ctxPilulasPainel] }, h("span", { class: ZoZo.pecas.lpPropRotulo }, "Divisão"),
            novo && pendenteDiv
              ? h("span", { class: "tw:inline-flex tw:items-center tw:gap-1 tw:min-w-0" },
                h("button", { type: "button", class: ZoZo.pecas.lpRec, onClick: abrirDivisao, title: "Dividido em " + pendenteDiv.length + " partes" },
                  icon("dividir", { size: 12 }), h("span", { class: "tw:min-w-0 tw:overflow-hidden tw:text-ellipsis" },
                    (divisaoFecha() ? "" : "Conferir: ") + "dividido em " + pendenteDiv.length + " partes")),
                h("button", { type: "button", class: ZoZo.pecasFn.botaoIcone("", true), "aria-label": "Remover divisão", onClick: () => { pendenteDiv = null; desenhar(); } }, icon("fechar", { size: 12 })))
            : d.divisao
              // texto longo encolhe com "…" em telas estreitas (antes passava da borda do painel); inteiro no title
              ? h("button", { type: "button", class: ZoZo.pecas.lpRec, onClick: abrirDivisao, title: F.moeda(d.divisao.total) + " dividido em " + d.divisao.partes + " partes" },
                icon("dividir", { size: 12 }), h("span", { class: "tw:min-w-0 tw:overflow-hidden tw:text-ellipsis" }, F.moeda(d.divisao.total) + " dividido em " + d.divisao.partes + " partes"))
              : h("button", { type: "button", class: ZoZo.pecas.lpMais, "aria-label": "Adicionar divisão", title: "Adicionar divisão", onClick: abrirDivisao }, icon("mais", { size: 14 }))) : null),
        h("section", { class: ZoZo.pecas.lpNotasArea }, campoNotas()),
        statusEl,
        historico());
    }

    /* ---------- criar ---------- */
    function criar(btn: HTMLButtonElement) {
      const nomeAtual = corpo.querySelector<HTMLInputElement>(".lp-name");
      if (nomeAtual) d.descricao = nomeAtual.value.trim();
      const valorEl = corpo.querySelector<HTMLInputElement>(".lp-value");
      if (valorEl && document.activeElement === valorEl) valorEl.blur();
      if (!d.descricao) { statusEl.textContent = "Informe o nome."; statusEl.className = ZoZo.pecas.lpSituacaoErro; if (nomeAtual) nomeAtual.focus(); return; }
      if (!(d.valor > 0)) { statusEl.textContent = "Informe um valor maior que zero."; statusEl.className = ZoZo.pecas.lpSituacaoErro; if (valorEl) valorEl.focus(); return; }
      if (temCategoria(d) && !d.categoriaId) { statusEl.textContent = "Escolha uma categoria."; statusEl.className = ZoZo.pecas.lpSituacaoErro; return; }
      if (comPerfis && !d.perfilId) { statusEl.textContent = "Escolha um perfil."; statusEl.className = ZoZo.pecas.lpSituacaoErro; return; }
      const entre = comDuasContas();
      const regra = regraDaConta(d);
      if (regra && !entre && !contas.some((c) => c.id === d.contaId && aceitaConta(d, c))) { statusEl.textContent = regra; statusEl.className = ZoZo.pecas.lpSituacaoErro; return; }
      if (entre && (!d.contaId || !contaDestinoId || d.contaId === contaDestinoId)) {
        statusEl.textContent = d.contaId && !contaDestinoId ? "Escolha a conta de destino." : ZoZo.messages.FRIENDLY.TRANSFER_ACCOUNTS;
        statusEl.className = ZoZo.pecas.lpSituacaoErro; return;
      }
      if (entre) d.sentido = "saida";
      const divisao = comPerfis && d.tipo !== "fatura" && pendenteDiv ? pendenteDiv : null;
      if (divisao && !divisaoFecha()) {
        statusEl.textContent = "O valor ou a data mudou depois da divisão. Abra a divisão de novo para conferir as partes.";
        statusEl.className = ZoZo.pecas.lpSituacaoErro; return;
      }
      btn.disabled = true;
      const rec = pendenteRec;
      // transação, recorrência e divisão numa gravação só: ou entra tudo, ou nada
      ZoZo.servico.lote((exec) => {
        // entre contas: a saída na conta 1 e a entrada na conta 2, ligadas (a divisão vale para as duas)
        const id = exec(A.createLancamento, { lancamento: payload(), contaDestinoId: entre ? contaDestinoId : undefined }).lancamento.id;
        if (rec && rec.vincular) exec(A.vincularRecorrencia, { id, serieId: rec.vincular.id });
        if (rec && rec.nova) exec(A.tornarRecorrente, Object.assign({ id }, rec.nova));
        if (divisao) exec(A.dividirLancamento, { id, partes: divisao.map((p) => Object.assign({}, p, { data: d.data })) });
        return id;
      }).then((id: Id) => {
        ctx.toast(entre ? "Transferência criada nas duas contas." : "Transação criada.");
        return ctx.recarregarTudo().then(() => abrir({ id }, ctx, { recemCriada: true }));
      }).catch((e: ErroPonte) => { btn.disabled = false; statusEl.textContent = e.friendly; statusEl.className = ZoZo.pecas.lpSituacaoErro; });
    }

    const excluir = () => {
      const origemParcelada = gravada.recorrencia === "parcelada" && (!gravada.serieId || gravada.serieId === gravada.id);
      ZoZo.feedback.confirmarExclusao(pareada ? "Excluir transferência?" : "Excluir transação?", pareada ? "As duas transações desta transferência serão excluídas." : "Tem certeza de que deseja excluir esta transação?" +
        (origemParcelada ? " As parcelas futuras desta compra também serão excluídas. As parcelas já pagas continuam." : ""))
        .then((ok) => ok && ctx.bridge.request(A.deleteLancamento, { id: gravada.id }).then(() => {
          ctx.detail.close({ silencioso: true }); ctx.toast(pareada ? "Transferência excluída nas duas contas." : "Transação excluída."); return ctx.recarregarTudo();
        }).catch((e: ErroPonte) => ctx.toast(e.friendly, { tone: "error" })));
    };

    // a transação como está gravada AGORA (depois das edições deste painel, que só mudam o rascunho d): a divisão
    // usa o valor, a data, a categoria e o perfil atuais, nunca os de quando o painel abriu
    const abrirDivisao = () => {
      if (novo) {
        if (!(d.valor > 0)) { statusEl.textContent = "Informe o valor antes de dividir."; statusEl.className = ZoZo.pecas.lpSituacaoErro; return; }
        const rascunho = Object.assign({ id: "nova", nomeConta: "", ultimos4Digitos: "", categoria: null, perfil: null }, d, { descricao: d.descricao || "Nova transação" }) as LancamentoTela;
        ZoZo.dividir.abrir(rascunho, ctx, undefined, { partes: divisaoFecha() ? pendenteDiv : null,
          aoConfirmar: (partes) => { pendenteDiv = partes; statusEl.textContent = ""; desenhar(); } });
        return;
      }
      fila.then(() => ctx.loadData("lancamentos", A.getLancamentos)).catch(() => null).then(() => {
        const dl = store.get().data.lancamentos;
        const fresca = ((dl && dl.lancamentos) || []).find((x) => x.id === gravada.id) || (Object.assign({}, gravada, d) as LancamentoTela);
        ZoZo.dividir.abrir(fresca, ctx, (id) => { abrir({ id }, ctx, opts); });
      });
    };
    // Dividir: qualquer transação já criada — inclusive recorrente (origem: uma série por parte;
    // ocorrência já lançada: divide só aquele mês, as partes continuam na série)
    const podeDividir = comPerfis && d.tipo !== "fatura";                      // pagamento de fatura não se divide

    ctx.detail.open({
      tituloNode: tituloBtn,
      title: NOMES[d.tipo],
      selected: novo ? null : { tipo: "lancamento", id: gravada.id },
      voltar: opts.voltar,
      botoes: novo ? [{ label: "Criar", icone: "check", primario: true, onClick: (e: MouseEvent) => criar(e.currentTarget as HTMLButtonElement) }]
        : podeDividir && d.divisao ? [{ label: "Editar divisão", rotuloCurto: "Divisão", icone: "dividir", onClick: abrirDivisao }] : [],
      menu: novo ? undefined : [{ label: "Excluir transação", perigo: true, onClick: excluir }],
      render(body: HTMLElement) { desenhar(); mount(body, corpo); },
    });
  }

  ZoZo.lancamentoPainel = { abrir };
})(window.ZoZo);
