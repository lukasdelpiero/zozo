// Transferência entre contas cadastradas (painel da transação › Transferência › "Entre contas cadastradas"):
// duas transações ligadas, a saída na conta 1 e a entrada na conta 2. Editar muda os dois lados, excluir exclui os
// dois e o tipo não muda.
//   node --test ui/tests/servico-transferencia.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { carregar } from "./carregar.mjs";

const pad = (n) => String(n).padStart(2, "0");
const hoje = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const codigo = (c) => (e) => { assert.equal(e.code, c); return true; };

async function montar() {
  const t = carregar();
  const conta = async (nome, saldo) => (await t.req(t.A.createConta, { conta: { nome, tipo: "corrente", saldo } })).conta;
  const itau = await conta("Itaú", 1000), nubank = await conta("Nubank", 200), caixa = await conta("Caixa", 0);
  const { perfil: ana } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { perfil: bia } = await t.req(t.A.createPerfil, { perfil: { nome: "Bia" } });
  const base = { data: hoje(), descricao: "Reserva", valor: 300, tipo: "interno", sentido: "saida", contaId: itau.id, perfilId: ana.id, notas: "mês" };
  const criar = (extra, destino = nubank.id) => t.req(t.A.createLancamento, { lancamento: Object.assign({}, base, extra), contaDestinoId: destino });
  const lista = async () => (await t.req(t.A.getLancamentos)).lancamentos;
  const saldo = async (c) => (await t.req(t.A.getContas)).contas.find((x) => x.id === c.id).valor;
  return { t, itau, nubank, caixa, ana, bia, base, criar, lista, saldo };
}

test("entre contas: cria a saída na conta 1 e a entrada na conta 2, ligadas, e os dois saldos mudam", async () => {
  const { t, itau, nubank, criar, lista, saldo } = await montar();
  const { lancamento } = await criar({ sentido: "entrada" });              // o sentido pedido não vale: a conta 1 sempre sai
  const ls = await lista();
  assert.equal(ls.length, 2);
  const saida = ls.find((l) => l.contaId === itau.id), entrada = ls.find((l) => l.contaId === nubank.id);
  assert.equal(lancamento.id, saida.id);
  assert.deepEqual([saida.tipo, saida.sentido, entrada.tipo, entrada.sentido], ["interno", "saida", "interno", "entrada"]);
  for (const campo of ["descricao", "valor", "data", "perfilId", "notas"]) assert.equal(entrada[campo], saida[campo], campo);
  assert.equal(saida.transferencia.grupo, entrada.transferencia.grupo);
  assert.equal(saida.parTransferencia, entrada.id);
  assert.equal(entrada.contaPar, itau.id);
  assert.equal(await saldo(itau), 700);
  assert.equal(await saldo(nubank), 500);
  assert.equal(t.Z.servico.atende(t.A.createLancamento), true);
});

test("entre contas: mesma conta, conta de destino inexistente, sem conta 1 ou tipo que não é transferência são recusados sem criar nada", async () => {
  const { t, itau, nubank, criar, lista } = await montar();
  await assert.rejects(criar({}, itau.id), codigo("TRANSFER_ACCOUNTS"));
  await assert.rejects(criar({}, "c-de-outra-conta"), codigo("TRANSFER_ACCOUNTS"));
  await assert.rejects(criar({ contaId: null }), codigo("TRANSFER_ACCOUNTS"));
  await assert.rejects(criar({ tipo: "regular" }), codigo("TRANSFER_ACCOUNTS"));
  await assert.rejects(criar({ tipo: "debito" }, nubank.id), codigo("TRANSFER_ACCOUNTS"));
  assert.equal((await lista()).length, 0);
});

test("entre contas: editar um lado muda o outro; cada lado fica com a sua conta e o seu sentido", async () => {
  const { t, itau, nubank, caixa, bia, base, criar, lista, saldo } = await montar();
  await criar({});
  const entrada = (await lista()).find((l) => l.contaId === nubank.id);
  // editado pela entrada: nome, valor, data, perfil e observação vão para a saída; o sentido pedido é ignorado
  await t.req(t.A.updateLancamento, { id: entrada.id, lancamento: Object.assign({}, base, { contaId: nubank.id, sentido: "saida",
    descricao: "Poupança", valor: 120, perfilId: bia.id, notas: "ajuste" }) });
  let ls = await lista();
  const saida = ls.find((l) => l.contaId === itau.id), depois = ls.find((l) => l.contaId === nubank.id);
  assert.deepEqual([saida.descricao, saida.valor, saida.perfilId, saida.notas, saida.sentido], ["Poupança", 120, bia.id, "ajuste", "saida"]);
  assert.equal(depois.sentido, "entrada");
  assert.equal(await saldo(itau), 880);
  assert.equal(await saldo(nubank), 320);
  // trocar a conta de um lado: vale outra conta, não a do outro lado
  await assert.rejects(t.req(t.A.updateLancamento, { id: saida.id, lancamento: Object.assign({}, base, { valor: 120, contaId: nubank.id }) }), codigo("TRANSFER_ACCOUNTS"));
  await assert.rejects(t.req(t.A.updateLancamento, { id: saida.id, lancamento: Object.assign({}, base, { valor: 120, contaId: null }) }), codigo("TRANSFER_ACCOUNTS"));
  // a Caixa está zerada: a saída não passa para ela até ter saldo
  const paraCaixa = () => t.req(t.A.updateLancamento, { id: saida.id, lancamento: Object.assign({}, base, { valor: 120, perfilId: bia.id, contaId: caixa.id }) });
  await assert.rejects(paraCaixa(), codigo("TRANSFER_INSUFFICIENT"));
  await t.req(t.A.updateConta, { id: caixa.id, saldo: 500 });
  await paraCaixa();
  ls = await lista();
  assert.deepEqual(ls.map((l) => l.contaId).sort(), [caixa.id, nubank.id].sort());
  assert.equal(await saldo(itau), 1000);
  assert.equal(await saldo(caixa), 380);
});

test("entre contas: cartão de crédito não entra em nenhum lado, nem ao criar nem ao editar", async () => {
  const { t, itau, nubank, criar, lista, base } = await montar();
  const { conta: visa } = await t.req(t.A.createConta, { conta: { nome: "Visa", tipo: "cartao", saldo: 300 } });
  await assert.rejects(criar({}, visa.id), codigo("TRANSFER_CARD"));
  await assert.rejects(criar({ contaId: visa.id }, nubank.id), codigo("TRANSFER_CARD"));
  assert.equal((await lista()).length, 0);
  await criar({});
  const entrada = (await lista()).find((l) => l.contaId === nubank.id);
  await assert.rejects(t.req(t.A.updateLancamento, { id: entrada.id, lancamento: Object.assign({}, base, { contaId: visa.id }) }), codigo("TRANSFER_CARD"));
  const saida = (await lista()).find((l) => l.contaId === itau.id);
  await assert.rejects(t.req(t.A.updateLancamento, { id: saida.id, lancamento: Object.assign({}, base, { contaId: visa.id }) }), codigo("TRANSFER_CARD"));
  assert.equal((await t.req(t.A.getContas)).contas.find((c) => c.id === visa.id).valor, 300);
});

test("entre contas: sem saldo na conta de saída nada é gravado, e a mensagem diz qual conta", async () => {
  const { t, itau, nubank, criar, lista, saldo, base } = await montar();
  await assert.rejects(criar({ valor: 1000.01 }), (e) => { assert.equal(e.code, "TRANSFER_INSUFFICIENT"); assert.match(e.friendly, /Itaú/); return true; });
  assert.equal((await lista()).length, 0);
  assert.equal(await saldo(itau), 1000);
  await criar({ valor: 1000 });                                               // o saldo inteiro passa
  assert.equal(await saldo(itau), 0);
  // editar para mais: só cabe o que esta transferência já tirou (1000), e pelo lado da entrada também
  const entrada = (await lista()).find((l) => l.contaId === nubank.id);
  await assert.rejects(t.req(t.A.updateLancamento, { id: entrada.id, lancamento: Object.assign({}, base, { contaId: nubank.id, valor: 1000.5 }) }), codigo("TRANSFER_INSUFFICIENT"));
  await t.req(t.A.updateLancamento, { id: entrada.id, lancamento: Object.assign({}, base, { contaId: nubank.id, valor: 400 }) });
  assert.equal(await saldo(itau), 600);
  assert.equal(await saldo(nubank), 600);
});

test("entre contas: o tipo não muda (painel, lote e recorrência), e nada é gravado", async () => {
  const { t, base, criar, lista } = await montar();
  const { lancamento } = await criar({});
  const outro = (await lista()).find((l) => l.id !== lancamento.id);
  await assert.rejects(t.req(t.A.updateLancamento, { id: lancamento.id, lancamento: Object.assign({}, base, { tipo: "regular" }) }), codigo("TRANSFER_LOCKED"));
  await assert.rejects(t.req(t.A.updateLancamentosEmLote, { ids: [outro.id], tipo: "receita" }), codigo("TRANSFER_LOCKED"));
  const { lancamento: origem } = await t.req(t.A.createLancamento, { lancamento: { data: hoje(), descricao: "Aluguel", valor: 50, tipo: "regular" } });
  await t.req(t.A.tornarRecorrente, { id: origem.id, recorrencia: "mensal" });
  await assert.rejects(t.req(t.A.vincularRecorrencia, { id: outro.id, serieId: origem.id }), codigo("TRANSFER_LOCKED"));
  assert.deepEqual((await lista()).filter((l) => l.transferencia).map((l) => l.tipo), ["interno", "interno"]);
});

test("entre contas: perfil mudado em lote vai para os dois lados", async () => {
  const { t, bia, criar, lista } = await montar();
  const { lancamento } = await criar({});
  await t.req(t.A.updateLancamentosEmLote, { ids: [lancamento.id], perfilId: bia.id });
  assert.deepEqual((await lista()).map((l) => l.perfilId), [bia.id, bia.id]);
});

test("entre contas: excluir um lado exclui os dois e devolve os dois saldos (também na exclusão em lote)", async () => {
  const { t, itau, nubank, criar, lista, saldo } = await montar();
  await criar({});
  const entrada = (await lista()).find((l) => l.contaId === nubank.id);
  await t.req(t.A.deleteLancamento, { id: entrada.id });
  assert.equal((await lista()).length, 0);
  assert.equal(await saldo(itau), 1000);
  assert.equal(await saldo(nubank), 200);
  const { lancamento } = await criar({});
  await t.req(t.A.deleteLancamentos, { ids: [lancamento.id] });
  assert.equal((await lista()).length, 0);
});

test("entre contas: dividir ao criar divide os dois lados igual; cada parte tem a gêmea, e excluir uma parte exclui a gêmea", async () => {
  const { t, itau, nubank, ana, bia, base } = await montar();
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Transferências" } });
  const partes = [{ descricao: "Reserva", data: hoje(), categoriaId: categoria.id, perfilId: ana.id, valor: 200 },
    { descricao: "Reserva", data: hoje(), categoriaId: categoria.id, perfilId: bia.id, valor: 100 }];
  await t.Z.servico.lote((exec) => {
    const id = exec(t.A.createLancamento, { lancamento: base, contaDestinoId: nubank.id }).lancamento.id;
    exec(t.A.dividirLancamento, { id, partes });
    return id;
  });
  let ls = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.equal(ls.length, 4);
  const lado = (conta) => ls.filter((l) => l.contaId === conta.id).sort((a, b) => a.transferencia.parte - b.transferencia.parte);
  assert.deepEqual(lado(itau).map((l) => [l.valor, l.perfilId, l.sentido]), [[200, ana.id, "saida"], [100, bia.id, "saida"]]);
  assert.deepEqual(lado(nubank).map((l) => [l.valor, l.perfilId, l.sentido]), [[200, ana.id, "entrada"], [100, bia.id, "entrada"]]);
  assert.ok(lado(itau).every((l) => l.divisao && l.divisao.total === 300 && l.divisao.partes === 2));
  // editar o valor da parte da Bia na entrada muda a gêmea na saída
  const biaEntrada = lado(nubank)[1];
  await t.req(t.A.updateLancamento, { id: biaEntrada.id, lancamento: Object.assign({}, base, { contaId: nubank.id, valor: 150, perfilId: bia.id, categoriaId: categoria.id }) });
  ls = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.deepEqual(lado(itau).map((l) => l.valor), [200, 150]);
  assert.ok(lado(itau).every((l) => l.divisao.total === 350));
  // excluir a parte da Ana na saída exclui a gêmea dela na entrada; a parte da Bia continua ligada
  await t.req(t.A.deleteLancamento, { id: lado(itau)[0].id });
  ls = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.deepEqual(ls.map((l) => [l.perfilId, l.valor]), [[bia.id, 150], [bia.id, 150]]);
  assert.equal(ls[0].parTransferencia, ls[1].id);
});

test("transferência comum (sem a conta 2) continua como antes: uma transação, sem ligação", async () => {
  const { t, itau, base, lista } = await montar();
  await t.req(t.A.createLancamento, { lancamento: Object.assign({}, base, { sentido: "entrada" }) });
  const ls = await lista();
  assert.equal(ls.length, 1);
  assert.deepEqual([ls[0].contaId, ls[0].sentido, ls[0].transferencia, ls[0].parTransferencia], [itau.id, "entrada", undefined, null]);
  // e muda de tipo normalmente
  await t.req(t.A.updateLancamento, { id: ls[0].id, lancamento: Object.assign({}, base, { tipo: "receita" }) });
  assert.equal((await lista())[0].tipo, "receita");
});

test("entre contas: levar para outra moeda leva os dois lados juntos, mesmo escolhendo só um", async () => {
  const { t, criar } = await montar();
  const { lancamento } = await criar({});
  await t.req(t.A.updateConfig, { multicambio: true });
  await t.req(t.A.updateConfig, { moeda: "EUR" });
  await t.req(t.A.transferirMoeda, { ids: [lancamento.id] });
  const ls = (await t.req(t.A.getLancamentos)).lancamentos;           // a lista mostra a moeda atual (EUR)
  assert.equal(ls.length, 2);
  assert.deepEqual(ls.map((l) => l.sentido).sort(), ["entrada", "saida"]);
  assert.ok(ls[0].parTransferencia && ls[0].contaPar && ls[0].contaPar !== ls[0].contaId);
});
