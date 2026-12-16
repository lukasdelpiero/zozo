// Regressões da auditoria do Zo (docs/AUDITORIA_ZO.md, 03/11/2026): cada probe que falhava (P01–P10) e os controles
// novos (lote tudo ou nada, confirmação de uso único, proposta vencida, argumentos fora do esquema, conversa vigente).
//   node --test ui/tests
import test from "node:test";
import assert from "node:assert/strict";
import { carregar } from "./carregar.mjs";

const args = (o) => JSON.stringify(o);
const DIA = "2026-11-03";

async function cenario(opcoes = {}) {
  const t = carregar({ recursos: { perfis: false, boleto: false, pix: false, cambio: false } });
  const { conta: banco } = await t.req(t.A.createConta, { conta: { nome: "Sintética", tipo: "corrente", saldo: 1000 } });
  const { conta: cartao } = await t.req(t.A.createConta, { conta: { nome: "Cartão", tipo: "cartao", saldo: 0, fechamento: 3, vencimento: 10 } });
  const { categoria: k } = await t.req(t.A.createCategoria, { categoria: { nome: "Teste" } });
  const zo = t.Z.zoFerramentas.criar((a, d) => t.req(a, d), Object.assign({ perfis: () => false }, opcoes));
  const base = { descricao: "Teste", valor: 10, tipo: "debito", conta_id: banco.id, categoria_id: k.id, data: DIA };
  const lancs = async () => (await t.req(t.A.getLancamentos)).lancamentos;
  return { t, zo, banco, cartao, k, base, lancs };
}
const falha = (t) => new t.Z.messages.BridgeError("OPERATION_FAILED", "falha simulada");

test("ZO-01: receita (e estorno, transferência) não vira recorrência nem parcela; nada é gravado", async () => {
  const { t, zo, base, lancs } = await cenario();
  for (const tipo of ["receita", "estorno", "transferencia_entrada"]) {
    for (const extra of [{ recorrencia: "mensal" }, { parcelas: 3 }]) {
      const r = await zo.executar("criar_transacao", args({ ...base, tipo, valor: 100, ...extra }));
      assert.equal(r.tipo, "leitura", tipo);
      assert.equal(JSON.parse(r.resultado).erro, "dados_invalidos");
    }
  }
  assert.equal((await lancs()).length, 0);
  // e o serviço recusa direto (a tela "Nova recorrência" também passava por aqui)
  const { lancamento } = await t.req(t.A.createLancamento, { lancamento: { data: DIA, descricao: "Salário", valor: 100, tipo: "receita", contaId: base.conta_id } });
  await assert.rejects(t.req(t.A.tornarRecorrente, { id: lancamento.id, recorrencia: "mensal" }), (e) => e.code === "RECURRENCE_TYPE");
  const resumo = JSON.parse((await zo.executar("resumo_do_mes", args({ mes: "2026-11" }))).resultado);
  assert.deepEqual([resumo.gasto, resumo.recebido], [0, 100]);
  // despesa e débito continuam repetindo
  const ok = await zo.executar("criar_transacao", args({ ...base, recorrencia: "mensal" }));
  assert.equal(JSON.parse(await ok.confirmar()).ok, true);
});

test("ZO-02: criar + parcelar é tudo ou nada (falha numa etapa não deixa a transação pela metade)", async () => {
  const pre = await cenario();
  const { t, base, lancs } = pre;
  const zo = t.Z.zoFerramentas.criar((a, d) => t.req(a, d), {
    perfis: () => false,
    lote: (passo) => t.Z.servico.lote((x) => passo((a, d) => { if (a === t.A.tornarRecorrente) throw falha(t); return x(a, d); })),
  });
  const r = await zo.executar("criar_transacao", args({ ...base, descricao: "Parcial", parcelas: 3 }));
  const res = JSON.parse(await r.confirmar());
  assert.equal(res.erro, "OPERATION_FAILED");
  assert.deepEqual((await lancs()).filter((l) => l.descricao === "Parcial"), []);
});

test("ZO-02: editar conta com vários campos não grava só a primeira parte", async () => {
  const { t, cartao } = await cenario();
  const zo = t.Z.zoFerramentas.criar((a, d) => t.req(a, d), {
    perfis: () => false,
    lote: (passo) => t.Z.servico.lote((x) => passo((a, d) => { if (a === t.A.updateCicloCartao) throw falha(t); return x(a, d); })),
  });
  const r = await zo.executar("editar_conta", args({ id: cartao.id, nome: "Novo nome", fechamento: 5, vencimento: 12 }));
  assert.equal(JSON.parse(await r.confirmar()).erro, "OPERATION_FAILED");
  const agora = (await t.req(t.A.getContas)).contas.find((c) => c.id === cartao.id);
  assert.equal(agora.nome, "Cartão");
});

test("ZO-02: o lote do serviço desfaz tudo se uma etapa falha (uma gravação só)", async () => {
  const { t, banco, lancs } = await cenario();
  await assert.rejects(t.Z.servico.lote((x) => {
    x(t.A.createLancamento, { lancamento: { data: DIA, descricao: "A", valor: 1, tipo: "debito", contaId: banco.id } });
    x(t.A.updateConta, { id: banco.id, nome: "Mudou" });
    throw falha(t);
  }));
  assert.equal((await lancs()).length, 0);
  assert.equal((await t.req(t.A.getContas)).contas.find((c) => c.id === banco.id).nome, "Sintética");
});

test("ZO-03: cartão preparado antes de outra edição não sobrescreve a edição (proposta vencida)", async () => {
  const { t, zo, base, lancs } = await cenario();
  const c = await zo.executar("criar_transacao", args(base));
  await c.confirmar();
  const l = (await lancs()).find((x) => x.descricao === "Teste");
  const velho = await zo.executar("editar_transacao", args({ id: l.id, valor: 20 }));
  await t.req(t.A.updateLancamento, { id: l.id, lancamento: { ...l, descricao: "Posterior" } });
  const r = JSON.parse(await velho.confirmar());
  assert.equal(r.erro, "STALE_PROPOSAL");
  const agora = (await lancs()).find((x) => x.id === l.id);
  assert.deepEqual([agora.descricao, agora.valor], ["Posterior", 10]);
  // sem edição no meio, a mesma operação grava
  const novo = await zo.executar("editar_transacao", args({ id: l.id, valor: 20 }));
  assert.equal(JSON.parse(await novo.confirmar()).ok, true);
  assert.equal((await lancs()).find((x) => x.id === l.id).valor, 20);
});

test("ZO-04: a mesma confirmação chamada duas vezes grava uma vez só", async () => {
  const { zo, base, lancs } = await cenario();
  const r = await zo.executar("criar_transacao", args(base));
  const [a, b] = await Promise.all([r.confirmar(), r.confirmar()]);
  assert.equal(a, b);
  assert.equal(await r.confirmar(), a);
  assert.equal((await lancs()).length, 1);
});

test("ZO-05: data impossível, parcelas fora da faixa e parcela + recorrência são recusadas (sem trocar por padrão)", async () => {
  const { zo, base, lancs } = await cenario();
  const casos = [
    [{ ...base, data: "2026-02-30" }, ["data"]],
    [{ ...base, parcelas: 1000 }, ["parcelas"]],
    [{ ...base, recorrencia: "todo_dia" }, ["recorrencia"]],
    [{ ...base, parcelas: 3, recorrencia: "mensal" }, ["parcelas", "recorrencia"]],
    [{ ...base, valor: "10" }, ["valor"]],
    [{ ...base, tipo: "salario" }, ["tipo"]],
  ];
  for (const [a, campos] of casos) {
    const r = await zo.executar("criar_transacao", args(a));
    assert.equal(r.tipo, "leitura", JSON.stringify(a));
    const x = JSON.parse(r.resultado);
    assert.equal(x.erro, "dados_invalidos");
    assert.deepEqual(x.campos, campos);
  }
  // mês torto numa leitura também não vira "mês atual"
  assert.deepEqual(JSON.parse((await zo.executar("resumo_do_mes", args({ mes: "2026-13" }))).resultado).campos, ["mes"]);
  assert.equal((await lancs()).length, 0);
});

test("ZO-05/10: chamada marcada pelo servidor como fora do esquema não executa", async () => {
  const { zo, base, lancs } = await cenario();
  const r = await zo.executar("criar_transacao", args(base), ["tipo: valor fora da lista", "extra: campo desconhecido"]);
  assert.equal(r.tipo, "leitura");
  assert.deepEqual(JSON.parse(r.resultado).campos, ["tipo: valor fora da lista", "extra: campo desconhecido"]);
  assert.equal((await lancs()).length, 0);
});

test("ZO-06: saldo negativo aparece com o sinal no cartão", async () => {
  const { zo, t } = await cenario();
  const r = await zo.executar("criar_conta", args({ nome: "Negativa", tipo: "corrente", saldo: -500 }));
  assert.equal(Object.fromEntries(r.linhas).Saldo, "-R$ 500,00");
  await r.confirmar();
  assert.equal((await t.req(t.A.getContas)).contas.find((c) => c.nome === "Negativa").valor, -500);
});

test("ZO-07: receita com os mesmos dados de um débito não some na importação; FITID evita duplicar", async () => {
  const { t, banco } = await cenario();
  const it = { data: DIA, descricao: "Mesmo nome", valor: 25, tipo: "debito" };
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [it] }), { importados: 1, repetidos: 0 });
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [{ ...it, tipo: "receita" }] }), { importados: 1, repetidos: 0 });
  // a reimportação exata continua sem duplicar
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [it] }), { importados: 0, repetidos: 1 });
  // com o identificador do banco: duas compras iguais no mesmo dia entram; o mesmo extrato de novo não
  const a = { ...it, descricao: "Café", origemId: "FIT-1" }, b = { ...it, descricao: "Café", origemId: "FIT-2" };
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [a, b] }), { importados: 2, repetidos: 0 });
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [a, b] }), { importados: 0, repetidos: 2 });
});

test("ZO-07: o OFX leva o FITID de cada transação", () => {
  const { Z } = carregar();
  const ofx = "<OFX><BANKMSGSRSV1><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261103<TRNAMT>-25.00<FITID>abc123<MEMO>Café</STMTTRN></BANKMSGSRSV1></OFX>";
  assert.equal(Z.importar.ler(ofx).itens[0].origemId, "abc123");
});

test("ZO-08: valores malformados ou ambíguos são recusados; os formatos de verdade continuam", () => {
  const { Z } = carregar();
  for (const ruim of ["12.34.56", "1,2,3", "1,234", "1.2.3,4", "12,345", "1..5", "1,23.4"]) assert.equal(Z.importar.valor(ruim), null, ruim);
  const bons = { "1.234,56": 1234.56, "1,234.56": 1234.56, "1234.56": 1234.56, "-45,90": -45.9, "R$ 1.234": 1234, "(10,00)": -10, "0,5": 0.5,
    "1.234.567,89": 1234567.89, "1,234,567.89": 1234567.89, "350": 350, "10.5-": -10.5 };
  for (const [txt, v] of Object.entries(bons)) assert.equal(Z.importar.valor(txt), v, txt);
});

test("ZO-12: as leituras dizem a moeda dos valores", async () => {
  const { zo, base } = await cenario();
  await (await zo.executar("criar_transacao", args(base))).confirmar();
  for (const nome of ["listar_contas", "listar_categorias", "listar_recorrencias", "buscar_transacoes", "resumo_do_mes"]) {
    assert.equal(JSON.parse((await zo.executar(nome, "{}")).resultado).moeda, "BRL", nome);
  }
});

test("ZO-11: resultado grande demais continua JSON válido e avisa que foi cortado", async () => {
  const { t, zo } = await cenario();
  for (let i = 0; i < 260; i += 1) await t.req(t.A.createCategoria, { categoria: { nome: "Categoria com nome comprido número " + i } });
  const r = (await zo.executar("listar_categorias", "{}")).resultado;
  assert.ok(r.length <= 18000);
  const x = JSON.parse(r);
  assert.equal(x.cortado, true);
  assert.ok(x.dados.categorias.length > 0 && x.dados.categorias.length < 262);
});

test("ZO-15: conversa que deixou de valer não grava (nova conversa, sair, consentimento retirado)", async () => {
  let vale = true;
  const { zo, base, lancs } = await cenario({ vigente: () => vale });
  const r = await zo.executar("criar_transacao", args(base));
  vale = false;
  assert.equal(JSON.parse(await r.confirmar()).cancelado, true);
  assert.equal((await lancs()).length, 0);
});

test("ZO-15: a biometria demorou e a conversa acabou: a exclusão não acontece", async () => {
  let vale = true;
  const tela = { verificarIdentidade: async () => { vale = false; return "ok"; } };
  const { zo, base, lancs } = await cenario({ vigente: () => vale, tela });
  vale = true;
  await (await zo.executar("criar_transacao", args(base))).confirmar();
  const l = (await lancs())[0];
  const r = await zo.executar("excluir_transacao", args({ id: l.id }));
  assert.equal(JSON.parse(await r.confirmar()).cancelado, true);
  assert.equal((await lancs()).length, 1);
});

/* ---------- Auditoria do Zo de 03/12/2026 (AUDITORIA_ZO.md, DEZ-01 a DEZ-07) ---------- */

test("DEZ-01: cartão montado em reais não grava depois da troca para dólar; o serviço recusa referência de outra moeda", async () => {
  const { t, zo, base, lancs } = await cenario();
  await t.req(t.A.updateConfig, { multicambio: true });
  const r = await zo.executar("criar_transacao", args({ ...base, descricao: "Em reais", valor: 31 }));
  assert.equal(r.tipo, "escrita");
  await t.req(t.A.updateConfig, { moeda: "USD" });
  assert.equal(JSON.parse(await r.confirmar()).erro, "STALE_PROPOSAL");
  assert.deepEqual(await lancs(), []);                                          // nada em dólar
  await t.req(t.A.updateConfig, { moeda: "BRL" });
  assert.deepEqual(await lancs(), []);                                          // nem em reais
  // em dólar, uma conta ou categoria do Real não entra numa transação nova (nem pelo serviço direto)
  await t.req(t.A.updateConfig, { moeda: "USD" });
  await assert.rejects(t.req(t.A.createLancamento, { lancamento: { data: DIA, descricao: "X", valor: 5, tipo: "debito", contaId: base.conta_id } }),
    (e) => e.code === "CURRENCY_MISMATCH");
  await assert.rejects(t.req(t.A.createLancamento, { lancamento: { data: DIA, descricao: "X", valor: 5, tipo: "regular", categoriaId: base.categoria_id } }),
    (e) => e.code === "CURRENCY_MISMATCH");
});

test("DEZ-02: exclusão confere, na gravação, o que ela alcança; transação nova depois do cartão impede", async () => {
  const { t, zo, banco, k, base, lancs } = await cenario({ tela: { verificarIdentidade: async () => "ok" } });   // biometria aceita
  const rc = await zo.executar("excluir_conta", args({ id: banco.id }));
  const rk = await zo.executar("excluir_categoria", args({ id: k.id }));
  await (await zo.executar("criar_transacao", args(base))).confirmar();         // entrou depois dos dois cartões
  assert.equal(JSON.parse(await rc.confirmar()).erro, "STALE_PROPOSAL");
  assert.equal(JSON.parse(await rk.confirmar()).erro, "STALE_PROPOSAL");
  assert.ok((await t.req(t.A.getContas)).contas.some((c) => c.id === banco.id));
  assert.ok((await t.req(t.A.getCategorias)).categorias.some((c) => c.id === k.id));
  assert.equal((await lancs())[0].contaId, banco.id);
  // cartão novo, com o impacto de agora: apaga
  const ok = await zo.executar("excluir_conta", args({ id: banco.id }));
  assert.equal(JSON.parse(await ok.confirmar()).ok, true);
  assert.equal((await lancs())[0].contaId, null);
});

test("DEZ-02: perfil com ajuste de fatura novo depois da marca não é apagado", async () => {
  const t = carregar();
  const { perfil } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { marca } = await t.req(t.A.getImpactoExclusao, { tipo: "perfil", id: perfil.id });
  await t.req(t.A.salvarFatura, { perfilId: perfil.id, mes: 11, ano: 2026, contribuicoes: [{ descricao: "Extra", valor: 10 }], descontos: [], arredondamentos: [] });
  await assert.rejects(t.req(t.A.deletePerfil, { id: perfil.id, esperado: marca }), (e) => e.code === "STALE_PROPOSAL");
  assert.equal((await t.req(t.A.getPerfis)).perfis.length, 1);
  const agora = (await t.req(t.A.getImpactoExclusao, { tipo: "perfil", id: perfil.id })).marca;
  await t.req(t.A.deletePerfil, { id: perfil.id, esperado: agora });
  assert.equal((await t.req(t.A.getPerfis)).perfis.length, 0);
});

test("DEZ-03: orçamento de um mês mudado depois do cartão não é sobrescrito", async () => {
  const { t, zo, k } = await cenario();
  const r = await zo.executar("editar_categoria", args({ id: k.id, orcamento: 200, tipo_orcamento: "mensal", mes: "2026-12" }));
  await t.req(t.A.updateCategoria, { id: k.id, orcamentoMes: { mes: "2026-12", valor: 350 } });
  assert.equal(JSON.parse(await r.confirmar()).erro, "STALE_PROPOSAL");
  const c = (await t.req(t.A.getCategorias, { mes: "2026-12" })).categorias.find((x) => x.id === k.id);
  assert.equal(c.reservado, 350);
});

test("DEZ-04: conversa que acabou enquanto a gravação esperava a fila não grava", async () => {
  let vale = true;
  // a conversa acaba enquanto o marco da lixeira é aberto (a fila do serviço estava ocupada)
  const pre = await cenario();
  const zo = pre.t.Z.zoFerramentas.criar((a, d) => { if (a === pre.t.A.abrirMarco) vale = false; return pre.t.req(a, d); }, { perfis: () => false, vigente: () => vale });
  const r = await zo.executar("criar_transacao", args(pre.base));
  assert.equal(JSON.parse(await r.confirmar()).cancelado, true);
  assert.deepEqual(await pre.lancs(), []);
  // ...ou já dentro do lote, na vez dele: nada muda
  vale = true;
  const zo2 = pre.t.Z.zoFerramentas.criar((a, d) => pre.t.req(a, d), {
    perfis: () => false, vigente: () => vale, lote: (passo) => pre.t.Z.servico.lote((x) => { vale = false; return passo(x); }) });
  const r2 = await zo2.executar("criar_transacao", args(pre.base));
  assert.equal(JSON.parse(await r2.confirmar()).cancelado, true);
  assert.deepEqual(await pre.lancs(), []);
});

test("DEZ-05: o mesmo movimento importado antes sem FITID não duplica quando volta com FITID", async () => {
  const { t, banco } = await cenario();
  const it = { data: DIA, descricao: "Mercado", valor: 80, tipo: "debito" };
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [it] }), { importados: 1, repetidos: 0 });       // CSV ou OFX antigo
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [{ ...it, origemId: "FIT-1" }] }), { importados: 0, repetidos: 1 });
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [{ ...it, origemId: "FIT-1" }] }), { importados: 0, repetidos: 1 });
  // outra compra igual com outro FITID é outra compra: entra
  assert.deepEqual(await t.req(t.A.importarLancamentos, { contaId: banco.id, itens: [{ ...it, origemId: "FIT-2" }] }), { importados: 1, repetidos: 0 });
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 2);
});

test("DEZ-07: espaço entre dígitos e OFX com agrupamento ou fração de centavo são recusados", () => {
  const { Z } = carregar();
  for (const ruim of ["12 34", "1 234,56"]) assert.equal(Z.importar.valor(ruim), null, ruim);
  assert.equal(Z.importar.valor("R$ 12,34"), 12.34);
  const ofx = (v) => "<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261103<TRNAMT>" + v + "<FITID>a<MEMO>Café</STMTTRN></OFX>";
  for (const ruim of ["1.234", "1,234.56", "1.234,56", "12 34", "0.001"]) assert.equal(Z.importar.ler(ofx(ruim)).itens.length, 0, ruim);
  const bons = { "-25.00": -25, "1234.5": 1234.5, "-1234,56": -1234.56, "10.500": 10.5, "+7": 7 };
  for (const [v, n] of Object.entries(bons)) assert.equal(Z.importar.ler(ofx(v)).itens[0].valor, n, v);
});
