// Regressões da auditoria de 15/12/2026 (Codex): os bloqueadores do serviço de dados e do Zo
// (A2, D15-01 a D15-04) e a conta de cada tipo de transação, conferida no serviço (não só no painel).
//   node --test ui/tests
import test from "node:test";
import assert from "node:assert/strict";
import { carregar } from "./carregar.mjs";

const args = (o) => JSON.stringify(o);
const DIA = "2026-12-10";
const codigo = (c) => (e) => { assert.equal(e.code, c); return true; };
const lanc = (extra) => ({ lancamento: Object.assign({ data: DIA, descricao: "Compra", valor: 10 }, extra) });

async function contas(t) {
  const conta = async (nome, tipo, saldo = 0) => (await t.req(t.A.createConta, { conta: { nome, tipo, saldo } })).conta.id;
  return {
    corrente: await conta("Itaú", "corrente", 1000), poupanca: await conta("Caixa", "poupanca"), investimento: await conta("XP", "investimento"),
    outros: await conta("Carteira", "outros"), cartao: await conta("Nubank", "cartao"), emprestimo: await conta("Crédito", "emprestimo"),
  };
}

/* ---------------- Conta de cada tipo de transação ---------------- */

test("conta do tipo: despesa e estorno só em cartão; receita e débito só em conta de dinheiro; transferência em qualquer uma", async () => {
  const t = carregar();
  const c = await contas(t);
  const dinheiro = [c.corrente, c.poupanca, c.investimento, c.outros];
  for (const id of [...dinheiro, c.emprestimo]) {
    await assert.rejects(t.req(t.A.createLancamento, lanc({ tipo: "regular", contaId: id })), codigo("EXPENSE_ACCOUNT"));
    await assert.rejects(t.req(t.A.createLancamento, lanc({ tipo: "estorno", contaId: id })), codigo("EXPENSE_ACCOUNT"));
  }
  for (const id of [c.cartao, c.emprestimo]) {
    await assert.rejects(t.req(t.A.createLancamento, lanc({ tipo: "receita", contaId: id })), codigo("INCOME_ACCOUNT"));
    await assert.rejects(t.req(t.A.createLancamento, lanc({ tipo: "debito", contaId: id })), codigo("DEBIT_ACCOUNT"));
  }
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 0);          // nada foi gravado
  await t.req(t.A.createLancamento, lanc({ tipo: "regular", contaId: c.cartao }));
  await t.req(t.A.createLancamento, lanc({ tipo: "estorno", contaId: c.cartao }));
  for (const id of dinheiro) {
    await t.req(t.A.createLancamento, lanc({ tipo: "receita", contaId: id }));
    await t.req(t.A.createLancamento, lanc({ tipo: "debito", contaId: id }));
  }
  for (const id of Object.values(c)) await t.req(t.A.createLancamento, lanc({ tipo: "interno", sentido: "saida", contaId: id }));
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 2 + 8 + 6);
});

test("conta do tipo: trocar o tipo ou a conta confere de novo; a transação antiga fora da regra continua editável", async () => {
  // dados de antes da regra: uma despesa numa conta corrente
  const documento = { versao: 1, perfis: [], categorias: [], grupos: {}, config: {}, meta: { saldoPorTransacao: 1 },
    contas: [{ id: "c1", nome: "Itaú", tipo: "corrente", cor: "#000", historico: [{ data: "2026-01-01", saldo: 0 }] },
      { id: "c2", nome: "Bradesco", tipo: "corrente", cor: "#000", historico: [{ data: "2026-01-01", saldo: 0 }] },
      { id: "c3", nome: "Nubank", tipo: "cartao", cor: "#000", historico: [{ data: "2026-01-01", saldo: 0 }] }],
    lancamentos: [{ id: "l1", data: DIA, descricao: "Mercado", valor: 80, tipo: "regular", contaId: "c1" }] };
  const t = carregar({ documento });
  const editar = (extra) => t.req(t.A.updateLancamento, { id: "l1", lancamento: Object.assign({ data: DIA, descricao: "Mercado", valor: 80, tipo: "regular", contaId: "c1" }, extra) });
  await editar({ descricao: "Mercado do mês", valor: 90 });                        // mesma conta e tipo: vale
  await assert.rejects(editar({ contaId: "c2" }), codigo("EXPENSE_ACCOUNT"));        // outra conta corrente: não
  await editar({ contaId: "c3" });                                                  // para o cartão: vale
  await assert.rejects(editar({ contaId: "c3", tipo: "receita" }), codigo("INCOME_ACCOUNT"));
  const l = (await t.req(t.A.getLancamentos)).lancamentos[0];
  assert.deepEqual([l.contaId, l.tipo, l.descricao], ["c3", "regular", "Mercado"]);
  // em lote: o tipo novo precisa servir para todas; uma que não serve recusa o lote inteiro
  await assert.rejects(t.req(t.A.updateLancamentosEmLote, { ids: ["l1"], tipo: "debito" }), codigo("DEBIT_ACCOUNT"));
  await t.req(t.A.updateLancamentosEmLote, { ids: ["l1"], tipo: "estorno" });
});

test("conta do tipo: importar num empréstimo e o Zo criando despesa na conta corrente são recusados sem gravar", async () => {
  const t = carregar({ recursos: { perfis: false, boleto: false, pix: false, cambio: false } });
  const c = await contas(t);
  await assert.rejects(t.req(t.A.importarLancamentos, { contaId: c.emprestimo, itens: [{ data: DIA, descricao: "Parcela", valor: 10, tipo: "debito" }] }), codigo("DEBIT_ACCOUNT"));
  const zo = t.Z.zoFerramentas.criar((a, d) => t.req(a, d), { perfis: () => false });
  const r = await zo.executar("criar_transacao", args({ descricao: "Mercado", valor: 10, tipo: "despesa", conta_id: c.corrente, data: DIA }));
  if (r.tipo === "escrita") assert.equal(JSON.parse(await r.confirmar()).erro, "EXPENSE_ACCOUNT");
  else assert.ok(JSON.parse(r.resultado).erro);
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 0);
});

/* ---------------- A2 e D15-04: levar para outra moeda ---------------- */

test("A2: pagamento de fatura vai para a outra moeda com os dois lados (o do cartão não fica para trás)", async () => {
  const t = carregar();
  const { conta: cartao } = await t.req(t.A.createConta, { conta: { nome: "Visa", tipo: "cartao", saldo: 500 } });
  const { conta: banco } = await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 1000 } });
  const { perfil } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { pagamento } = await t.req(t.A.pagarFatura, { cartaoId: cartao.id, contaId: banco.id, valor: 200, perfilId: perfil.id });
  await t.req(t.A.updateConfig, { multicambio: true });
  await t.req(t.A.updateConfig, { moeda: "USD" });
  const r = await t.req(t.A.transferirMoeda, { ids: [pagamento.id] });               // a tela só mostra o lado do pagante
  assert.equal(r.transferidos, 2);
  const par = t.documento().lancamentos.filter((l) => l.pagamento);
  assert.deepEqual(par.map((l) => l.moeda), ["USD", "USD"]);
  const contasUsd = (await t.req(t.A.getContas)).contas;
  assert.deepEqual(par.map((l) => contasUsd.find((c) => c.id === l.contaId).tipo).sort(), ["cartao", "corrente"]);
  const [visivel] = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.ok(visivel.parFatura && visivel.contaPar && visivel.contaPar !== visivel.contaId);
});

test("D15-04: duas contas de mesmo nome e tipo não viram uma só na outra moeda (a transferência continua entre duas contas)", async () => {
  const t = carregar();
  const nova = async () => (await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 100 } })).conta.id;
  const a = await nova(), b = await nova();
  const { lancamento } = await t.req(t.A.createLancamento, { lancamento: { data: DIA, descricao: "Reserva", valor: 30, tipo: "interno", sentido: "saida", contaId: a }, contaDestinoId: b });
  await t.req(t.A.updateConfig, { multicambio: true });
  await t.req(t.A.updateConfig, { moeda: "EUR" });
  await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 0 } });   // já existe um "Itaú" em euro
  await t.req(t.A.transferirMoeda, { ids: [lancamento.id] });
  const ls = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.equal(ls.length, 2);
  assert.notEqual(ls[0].contaId, ls[1].contaId);
  assert.ok(ls.every((l) => l.contaPar && l.contaPar !== l.contaId));
  assert.equal((await t.req(t.A.getContas)).contas.length, 2);                        // o que existia + uma cópia
});

/* ---------------- D15-01: Desfazer só alcança o que o Zo gravou ---------------- */

test("D15-01: gravação de outra tela entre abrir o marco e gravar não é desfeita junto com a do Zo", async () => {
  const t = carregar({ recursos: { perfis: false, boleto: false, pix: false, cambio: false } });
  const { conta } = await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 1000 } });
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Mercado" } });
  const gravadas = [];
  const req = async (a, d) => {
    const r = await t.req(a, d);
    // outra tela grava logo depois de o marco abrir, antes da gravação do Zo entrar na fila
    if (a === t.A.abrirMarco) await t.req(t.A.createLancamento, lanc({ descricao: "Da tela", tipo: "debito", contaId: conta.id }));
    return r;
  };
  const zo = t.Z.zoFerramentas.criar(req, { perfis: () => false, aoGravar: (titulo, marco) => gravadas.push(marco) });
  const r = await zo.executar("criar_transacao", args({ descricao: "Do Zo", valor: 10, tipo: "debito", conta_id: conta.id, categoria_id: categoria.id, data: DIA }));
  assert.equal(r.tipo, "escrita", JSON.stringify(r));
  assert.equal(JSON.parse(await r.confirmar()).ok, true);
  assert.equal(gravadas.length, 1);
  assert.deepEqual(await t.req(t.A.desfazerMarco, { marco: gravadas[0] }), { desfeitas: 1, conflitos: 0 });
  assert.deepEqual((await t.req(t.A.getLancamentos)).lancamentos.map((l) => l.descricao), ["Da tela"]);
});

test("D15-01: o marco do lote só fecha uma vez e não fecha um marco aberto fora dele", async () => {
  const t = carregar();
  const { marco } = await t.req(t.A.abrirMarco);
  await assert.rejects(t.Z.servico.lote((x) => x(t.A.fecharMarco, { marco })), codigo("OPERATION_FAILED"));
  await t.Z.servico.lote((x) => { x(t.A.abrirMarco, { marco }); x(t.A.createCategoria, { categoria: { nome: "Pets" } }); return x(t.A.fecharMarco, { marco }); });
  assert.deepEqual(await t.req(t.A.fecharMarco, { marco }), { fechado: true });       // confirmação de quem abriu
  await assert.rejects(t.Z.servico.lote((x) => x(t.A.fecharMarco, { marco })), codigo("OPERATION_FAILED"));
  assert.deepEqual(await t.req(t.A.desfazerMarco, { marco }), { desfeitas: 1, conflitos: 0 });
});

/* ---------------- D15-02: excluir mostra e confere o que sai junto ---------------- */

async function transferencia() {
  const t = carregar({ recursos: { perfis: false, boleto: false, pix: false, cambio: false } });
  const nova = async (nome) => (await t.req(t.A.createConta, { conta: { nome, tipo: "corrente", saldo: 100 } })).conta.id;
  const itau = await nova("Itaú"), nubank = await nova("Nubank"), caixa = await nova("Caixa");
  const { lancamento } = await t.req(t.A.createLancamento, { lancamento: { data: DIA, descricao: "Reserva", valor: 30, tipo: "interno", sentido: "saida", contaId: itau }, contaDestinoId: nubank });
  const zo = t.Z.zoFerramentas.criar((a, d) => t.req(a, d), { perfis: () => false, tela: { verificarIdentidade: async () => "ok" } });
  return { t, zo, itau, nubank, caixa, saida: lancamento };
}

test("D15-02: o cartão de excluir uma transferência mostra o outro lado e a conta dele", async () => {
  const { t, zo, saida } = await transferencia();
  const r = await zo.executar("excluir_transacao", args({ id: saida.id }));
  const tambem = r.linhas.find(([rotulo]) => rotulo === "Também sai");
  assert.ok(tambem && /entrada em Nubank/.test(tambem[1]), JSON.stringify(r.linhas));
  assert.equal(JSON.parse(await r.confirmar()).ok, true);
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 0);
});

test("D15-02: mudou o outro lado depois do cartão, nada é excluído (o serviço confere o alcance)", async () => {
  const { t, zo, caixa, saida } = await transferencia();
  const r = await zo.executar("excluir_transacao", args({ id: saida.id }));
  const entrada = (await t.req(t.A.getLancamentos)).lancamentos.find((l) => l.id !== saida.id);
  await t.req(t.A.updateLancamento, { id: entrada.id, lancamento: { data: DIA, descricao: "Reserva", valor: 30, tipo: "interno", contaId: caixa } });
  assert.equal(JSON.parse(await r.confirmar()).erro, "STALE_PROPOSAL");
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 2);
  // direto no serviço: marca que não confere, nada sai
  await assert.rejects(t.req(t.A.deleteLancamento, { id: saida.id, esperado: "outra" }), codigo("STALE_PROPOSAL"));
  const { marca } = await t.req(t.A.getImpactoExclusao, { tipo: "lancamento", id: saida.id });
  await t.req(t.A.deleteLancamento, { id: saida.id, esperado: marca });
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 0);
});

/* ---------------- D15-03: conta, categoria e perfil do cartão ainda valem na hora de gravar ---------------- */

test("D15-03: categoria excluída ou renomeada depois do cartão: nada é gravado (antes virava transação sem categoria)", async () => {
  const t = carregar({ recursos: { perfis: false, boleto: false, pix: false, cambio: false } });
  const { conta } = await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 1000 } });
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Mercado" } });
  const zo = t.Z.zoFerramentas.criar((a, d) => t.req(a, d), { perfis: () => false });
  const base = { descricao: "Feira", valor: 10, tipo: "debito", conta_id: conta.id, categoria_id: categoria.id, data: DIA };
  const lancs = async () => (await t.req(t.A.getLancamentos)).lancamentos;
  const excluida = await zo.executar("criar_transacao", args(base));
  await t.req(t.A.deleteCategoria, { id: categoria.id });
  assert.equal(JSON.parse(await excluida.confirmar()).erro, "STALE_PROPOSAL");
  assert.equal((await lancs()).length, 0);
  const { categoria: lazer } = await t.req(t.A.createCategoria, { categoria: { nome: "Lazer" } });
  const renomeada = await zo.executar("criar_transacao", args({ ...base, categoria_id: lazer.id }));
  await t.req(t.A.updateCategoria, { id: lazer.id, categoria: { nome: "Viagem" } });
  assert.equal(JSON.parse(await renomeada.confirmar()).erro, "STALE_PROPOSAL");
  assert.equal((await lancs()).length, 0);
  // e na edição: a conta sumiu depois do cartão
  const ok = await zo.executar("criar_transacao", args({ ...base, categoria_id: lazer.id }));
  assert.equal(JSON.parse(await ok.confirmar()).ok, true);
  const { conta: outra } = await t.req(t.A.createConta, { conta: { nome: "Caixa", tipo: "poupanca", saldo: 0 } });
  const [l] = await lancs();
  const editar = await zo.executar("editar_transacao", args({ id: l.id, conta_id: outra.id }));
  await t.req(t.A.deleteConta, { id: outra.id });
  assert.equal(JSON.parse(await editar.confirmar()).erro, "STALE_PROPOSAL");
  assert.equal((await lancs())[0].contaId, conta.id);
});
