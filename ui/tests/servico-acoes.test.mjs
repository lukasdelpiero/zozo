// Testes do serviço de dados (js/data/servico.js) — ações que ainda não tinham teste: entrada inválida,
// fatura, perfis, exclusões, recorrências, lote, gravação que falha e documento que não pode ser regravado.
// Escritos ANTES da conversão do serviço para TypeScript: o comportamento precisa continuar igual.
//   node --test ui/tests
import test from "node:test";
import assert from "node:assert/strict";
import { carregar } from "./carregar.mjs";

const pad = (n) => String(n).padStart(2, "0");
const isoDe = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const hoje = () => isoDe(new Date());
const mesAtual = () => hoje().slice(0, 7);
/** Dia 1 do mês anterior (a série mensal tem ocorrência no mês atual) */
const inicioMesAnterior = () => { const d = new Date(); return isoDe(new Date(d.getFullYear(), d.getMonth() - 1, 1)); };
const codigo = (c) => (e) => { assert.equal(e.code, c); return true; };
const lanc = (extra) => ({ lancamento: Object.assign({ data: "2025-03-10", descricao: "Compra", valor: 10 }, extra) });

test("ações desconhecidas e nomes herdados de Object são recusados sem gravar nada", async () => {
  const t = carregar();
  await t.req(t.A.getContas);                                                    // a 1ª leitura pode gravar a migração
  const gravados = t.salvos.length;
  for (const acao of ["naoExiste", "constructor", "toString", "valueOf", "hasOwnProperty", "__proto__", "__defineGetter__", ""]) {
    await assert.rejects(t.req(acao, {}), codigo("OPERATION_FAILED"), acao);
  }
  assert.equal(t.salvos.length, gravados);
  assert.equal(t.Z.servico.atende("constructor"), false);
  assert.equal(t.Z.servico.atende(t.A.getContas), true);
});

test("transação: valor zero, negativo, acima do limite ou texto numérico incompleto e data inexistente são recusados", async () => {
  const t = carregar();
  await t.req(t.A.getContas);
  const gravados = t.salvos.length;
  const ruins = [{ valor: 0 }, { valor: -5 }, { valor: 0.001 }, { valor: 1e13 }, { valor: "10abc" }, { valor: "1,50" }, { valor: NaN }, { valor: Infinity },
    { data: "2025-02-30" }, { data: "2025-13-01" }, { data: "10/03/2025" }, { data: "" }, { descricao: "" }, { descricao: "   " }];
  for (const r of ruins) await assert.rejects(t.req(t.A.createLancamento, lanc(r)), codigo("OPERATION_FAILED"), JSON.stringify(r));
  assert.equal(t.salvos.length, gravados);
  // texto numérico completo é aceito; o valor fica em centavos
  const { lancamento } = await t.req(t.A.createLancamento, lanc({ valor: "12.345" }));
  assert.equal(lancamento.valor, 12.35);
});

test("transação: conta, categoria e perfil inexistentes viram vazio; nome sem caracteres de controle e no limite", async () => {
  const t = carregar();
  const nomeLongo = "A".repeat(80);
  const { lancamento } = await t.req(t.A.createLancamento, lanc({ descricao: "\u0000Pão\u0007 " + nomeLongo, contaId: "c-de-outra-conta", categoriaId: "k-x", perfilId: "p-x", tipo: "inventado" }));
  assert.equal(lancamento.contaId, null);
  assert.equal(lancamento.categoriaId, null);
  assert.equal(lancamento.perfilId, null);
  assert.equal(lancamento.tipo, "regular");                                      // tipo desconhecido vira o padrão
  assert.ok(lancamento.descricao.startsWith("Pão "));
  assert.equal(lancamento.descricao.length, 50);                                 // regras.limiteNome
  assert.ok(!/[\u0000-\u001f]/.test(lancamento.descricao));
});

test("IDs gerados são imprevisíveis, com o prefixo do tipo e sem repetição", async () => {
  const t = carregar();
  const ids = new Set();
  for (let i = 0; i < 20; i++) {
    const { lancamento } = await t.req(t.A.createLancamento, lanc({ descricao: "L" + i }));
    assert.match(lancamento.id, /^l[0-9a-f]{20}$/);
    ids.add(lancamento.id);
  }
  assert.equal(ids.size, 20);
  const { conta } = await t.req(t.A.createConta, { conta: { nome: "C", tipo: "corrente", saldo: 0 } });
  assert.match(conta.id, /^c[0-9a-f]{20}$/);
});

test("fatura: cartão de crédito e empréstimo do perfil, no mês pedido, em ordem de data", async () => {
  const t = carregar();
  const { perfil: ana } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { perfil: bia } = await t.req(t.A.createPerfil, { perfil: { nome: "Bia" } });
  const conta = async (nome, tipo) => (await t.req(t.A.createConta, { conta: { nome, tipo, saldo: 0 } })).conta.id;
  const cartao = await conta("Visa", "cartao"), emprestimo = await conta("Crédito", "emprestimo"), corrente = await conta("Itaú", "corrente");
  await t.req(t.A.createLancamento, lanc({ data: "2025-03-20", descricao: "Cartão", contaId: cartao, perfilId: ana.id }));
  await t.req(t.A.createLancamento, lanc({ data: "2025-03-02", descricao: "Empréstimo", contaId: emprestimo, perfilId: ana.id, tipo: "interno", sentido: "saida" }));
  await t.req(t.A.createLancamento, lanc({ data: "2025-03-05", descricao: "Na conta corrente", contaId: corrente, perfilId: ana.id, tipo: "debito" }));
  await t.req(t.A.createLancamento, lanc({ data: "2025-03-06", descricao: "De outro perfil", contaId: cartao, perfilId: bia.id }));
  await t.req(t.A.createLancamento, lanc({ data: "2025-04-01", descricao: "Outro mês", contaId: cartao, perfilId: ana.id }));
  await t.req(t.A.createLancamento, lanc({ data: "2025-03-07", descricao: "Sem perfil", contaId: cartao }));
  await t.req(t.A.createLancamento, lanc({ data: "2025-03-08", descricao: "Parcela paga", contaId: emprestimo, perfilId: ana.id, tipo: "interno", sentido: "entrada" }));
  // receita não entra em empréstimo (só conta de dinheiro)
  await assert.rejects(t.req(t.A.createLancamento, lanc({ data: "2025-03-09", descricao: "Receita no empréstimo", contaId: emprestimo, perfilId: ana.id, tipo: "receita" })), codigo("INCOME_ACCOUNT"));
  const f = await t.req(t.A.getBoletoData, { perfilId: ana.id, mes: 3, ano: 2025 });
  assert.deepEqual(f.lancamentos.map((l) => l.descricao), ["Empréstimo", "Cartão"]);     // pagar o empréstimo não é gasto
  assert.deepEqual(f.periodos.map((p) => [p.nome, p.inicio, p.fim, p.semFechamento]),
    [["Visa", "2025-03-01", "2025-03-31", true], ["Crédito", "2025-03-01", "2025-03-31", false]]);
  // escolher só o empréstimo
  const soEmprestimo = await t.req(t.A.getBoletoData, { perfilId: ana.id, cartaoId: emprestimo, mes: 3, ano: 2025 });
  assert.deepEqual(soEmprestimo.lancamentos.map((l) => l.descricao), ["Empréstimo"]);
  assert.equal(soEmprestimo.consulta, true);
  await assert.rejects(t.req(t.A.getBoletoData, { perfilId: ana.id, cartaoId: corrente, mes: 3, ano: 2025 }), codigo("OPERATION_FAILED"));
  assert.equal(f.perfil.nome, "Ana");
  assert.equal(f.consulta, false);
  assert.equal(f.lancamentos[0].ultimos4Digitos, "");
  // período fora da regra
  for (const p of [{ mes: 0, ano: 2025 }, { mes: 13, ano: 2025 }, { mes: 3, ano: 1999 }, { mes: "3x", ano: 2025 }]) {
    await assert.rejects(t.req(t.A.getBoletoData, Object.assign({ perfilId: ana.id }, p)), codigo("OPERATION_FAILED"), JSON.stringify(p));
  }
  // perfil inexistente: fatura vazia (nada de outro perfil vaza)
  const vazia = await t.req(t.A.getBoletoData, { perfilId: "p-inexistente", mes: 3, ano: 2025 });
  assert.equal(vazia.perfil, null);
  assert.deepEqual(vazia.lancamentos, []);
});

test("fatura: fechada entra inteira; em aberto só com a opção e só até hoje; empréstimo sempre, inclusive vencimento futuro", async () => {
  const t = carregar();
  const { perfil: ana } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const cartao = (await t.req(t.A.createConta, { conta: { nome: "Visa", tipo: "cartao", saldo: 0, fechamento: 5, vencimento: 12 } })).conta.id;
  const emprestimo = (await t.req(t.A.createConta, { conta: { nome: "Crédito", tipo: "emprestimo", saldo: 0 } })).conta.id;
  const agora = new Date(), A = agora.getFullYear(), M = agora.getMonth(), D = agora.getDate();
  const dia = (a, m, d) => isoDe(new Date(a, m, d));
  // fatura em aberto = a que tem o dia de hoje (fecha dia 5); a anterior já fechou
  const ab = D <= 5 ? new Date(A, M, 1) : new Date(A, M + 1, 1);
  const fe = new Date(ab.getFullYear(), ab.getMonth() - 1, 1);
  const pedir = (d, extra) => t.req(t.A.getBoletoData, Object.assign({ perfilId: ana.id, mes: d.getMonth() + 1, ano: d.getFullYear() }, extra));
  const compra = (descricao, data) => t.req(t.A.createLancamento, lanc({ data, descricao, contaId: cartao, perfilId: ana.id }));
  await compra("Fechada", dia(fe.getFullYear(), fe.getMonth(), 5));                        // dia do fechamento: entra na fechada
  await compra("Aberta até hoje", hoje());
  const fimAberta = dia(ab.getFullYear(), ab.getMonth(), 5);
  if (fimAberta > hoje()) await compra("Aberta futura", fimAberta);                         // parcela que ainda não chegou
  await t.req(t.A.createLancamento, lanc({ data: dia(ab.getFullYear(), ab.getMonth() + 1, 0), descricao: "Parcela do empréstimo", contaId: emprestimo, perfilId: ana.id, tipo: "interno", sentido: "saida" }));
  const nomes = (f) => f.lancamentos.map((l) => l.descricao);
  assert.deepEqual(nomes(await pedir(fe)), ["Fechada"]);
  const semOpcao = await pedir(ab);
  assert.deepEqual(nomes(semOpcao), ["Parcela do empréstimo"]);                             // em aberto fica de fora; empréstimo futuro entra
  assert.equal(semOpcao.incluirAberto, false);
  assert.deepEqual(semOpcao.periodos.map((p) => [p.nome, p.aberta]), [["Visa", true], ["Crédito", false]]);   // a pessoa vê o que ficou de fora
  const comOpcao = await pedir(ab, { incluirAberto: true });
  assert.deepEqual(nomes(comOpcao).sort(), ["Aberta até hoje", "Parcela do empréstimo"]);  // só até hoje: a futura não entra
  await assert.rejects(pedir(ab, { incluirAberto: "sim" }), codigo("OPERATION_FAILED"));
});

test("fatura com a regra do dia 11: fechamentos e vencimentos de 12/M a 11/M+1 são da fatura de M, sem cobrar nada duas vezes", async () => {
  const t = carregar({ recursos: { perfis: true, boleto: true, pix: true, cambio: false, faturaDia11: true } });
  const { perfil: eu } = await t.req(t.A.createPerfil, { perfil: { nome: "Lukas" } });
  const conta = async (nome, tipo, extra) => (await t.req(t.A.createConta, { conta: Object.assign({ nome, tipo, saldo: 0 }, extra) })).conta.id;
  const nubank = await conta("Nubank", "cartao", { fechamento: 5, vencimento: 12 });       // fecha dia 5 do mês seguinte
  const visa = await conta("Visa", "cartao", { fechamento: 20, vencimento: 27 });           // fecha no próprio mês
  const emp = await conta("Empréstimo", "emprestimo");
  const em = (contaId, descricao, data, extra) => t.req(t.A.createLancamento, lanc(Object.assign({ data, descricao, contaId, perfilId: eu.id }, extra)));
  const parcela = (descricao, data) => em(emp, descricao, data, { tipo: "interno", sentido: "saida" });
  await em(nubank, "Nubank 06/10", "2025-10-06"); await em(nubank, "Nubank 05/11", "2025-11-05"); await em(nubank, "Nubank 06/11", "2025-11-06");
  await em(nubank, "Nubank 05/10", "2025-10-05");
  await em(visa, "Visa 21/09", "2025-09-21"); await em(visa, "Visa 20/10", "2025-10-20"); await em(visa, "Visa 21/10", "2025-10-21");
  await parcela("Parcela 11/10", "2025-10-11"); await parcela("Parcela 12/10", "2025-10-12"); await parcela("Parcela 31/10", "2025-10-31");
  await parcela("Parcela 05/11", "2025-11-05"); await parcela("Parcela 11/11", "2025-11-11"); await parcela("Parcela 12/11", "2025-11-12");
  const doMes = async (mes) => (await t.req(t.A.getBoletoData, { perfilId: eu.id, mes, ano: 2025 })).lancamentos.map((l) => l.descricao).sort();
  // outubro: Nubank que fecha 05/11 (06/10 a 05/11), Visa que fecha 20/10 (21/09 a 20/10), vencimentos de 12/10 a 11/11
  assert.deepEqual(await doMes(10), ["Nubank 05/11", "Nubank 06/10", "Parcela 05/11", "Parcela 11/11", "Parcela 12/10", "Parcela 31/10", "Visa 20/10", "Visa 21/09"]);
  assert.deepEqual(await doMes(9), ["Nubank 05/10", "Parcela 11/10"]);                      // fechou ou venceu até 11/10
  assert.deepEqual(await doMes(11), ["Nubank 06/11", "Parcela 12/11", "Visa 21/10"]);       // 12/11 já é de novembro
  // cada transação em uma fatura só
  const todas = (await doMes(9)).concat(await doMes(10), await doMes(11));
  assert.equal(new Set(todas).size, todas.length);
  assert.equal(todas.length, 13);
  const f = await t.req(t.A.getBoletoData, { perfilId: eu.id, mes: 10, ano: 2025 });
  assert.equal(f.dia11, true);
  assert.deepEqual(f.periodos.map((p) => [p.nome, p.inicio, p.fim]),
    [["Nubank", "2025-10-06", "2025-11-05"], ["Visa", "2025-09-21", "2025-10-20"], ["Empréstimo", "2025-10-12", "2025-11-11"]]);
  // sem o recurso, a mesma conta segue a regra comum (mês do fechamento; empréstimo no mês do calendário)
  const comum = carregar({ documento: t.documento() });
  const outubro = (await comum.req(comum.A.getBoletoData, { perfilId: eu.id, mes: 10, ano: 2025 })).lancamentos.map((l) => l.descricao).sort();
  assert.deepEqual(outubro, ["Nubank 05/10", "Parcela 11/10", "Parcela 12/10", "Parcela 31/10", "Visa 20/10", "Visa 21/09"]);
});

test("regra do dia 11 vale para todos os meses, inclusive na virada do ano e em fevereiro", async () => {
  const t = carregar({ recursos: { perfis: true, boleto: true, pix: true, cambio: false, faturaDia11: true } });
  const { perfil: eu } = await t.req(t.A.createPerfil, { perfil: { nome: "Lukas" } });
  const nubank = (await t.req(t.A.createConta, { conta: { nome: "Nubank", tipo: "cartao", saldo: 0, fechamento: 5, vencimento: 12 } })).conta.id;
  const emp = (await t.req(t.A.createConta, { conta: { nome: "Empréstimo", tipo: "emprestimo", saldo: 0 } })).conta.id;
  const em = (contaId, descricao, data, extra) => t.req(t.A.createLancamento, lanc(Object.assign({ data, descricao, contaId, perfilId: eu.id }, extra)));
  await em(nubank, "Nubank 06/12", "2025-12-06"); await em(nubank, "Nubank 05/01", "2026-01-05"); await em(nubank, "Nubank 06/01", "2026-01-06");
  for (const d of ["2025-12-11", "2025-12-12", "2026-01-11", "2026-01-12", "2026-02-11", "2026-02-28", "2026-03-11", "2026-03-12"]) {
    await em(emp, "Parcela " + d, d, { tipo: "interno", sentido: "saida" });
  }
  const doMes = async (mes, ano) => (await t.req(t.A.getBoletoData, { perfilId: eu.id, mes, ano })).lancamentos.map((l) => l.descricao).sort();
  assert.deepEqual(await doMes(11, 2025), ["Parcela 2025-12-11"]);                                     // novembro: até 11/12
  assert.deepEqual(await doMes(12, 2025), ["Nubank 05/01", "Nubank 06/12", "Parcela 2025-12-12", "Parcela 2026-01-11"]);   // dezembro: 12/12 a 11/01
  assert.deepEqual(await doMes(1, 2026), ["Nubank 06/01", "Parcela 2026-01-12", "Parcela 2026-02-11"]);  // janeiro: 12/01 a 11/02
  assert.deepEqual(await doMes(2, 2026), ["Parcela 2026-02-28", "Parcela 2026-03-11"]);                 // fevereiro de 28 dias: 12/02 a 11/03
  assert.deepEqual(await doMes(3, 2026), ["Parcela 2026-03-12"]);
});

test("fatura e Pix só com os recursos liberados", async () => {
  const sem = carregar({ recursos: { perfis: true, boleto: false, pix: false, cambio: false } });
  await assert.rejects(sem.req(sem.A.getBoletoData, { perfilId: "p", mes: 3, ano: 2025 }), codigo("FEATURE_UNAVAILABLE"));
  await assert.rejects(sem.req(sem.A.updateConfig, { pix: { chave: "ana@exemplo.test", nome: "Ana", cidade: "Recife" } }), codigo("FEATURE_UNAVAILABLE"));
  const semPerfis = carregar({ recursos: { perfis: false, boleto: true, pix: true, cambio: false } });
  await assert.rejects(semPerfis.req(semPerfis.A.getBoletoData, { perfilId: "p", mes: 3, ano: 2025 }), codigo("FEATURE_UNAVAILABLE"));
  // Pix gravado, mas o recurso foi retirado: a fatura e a configuração não o mostram
  const t = carregar();
  await t.req(t.A.updateConfig, { pix: { chave: "ana@exemplo.test", nome: "Ana", cidade: "Recife" } });
  const doc = t.documento();
  const depois = carregar({ recursos: { perfis: true, boleto: true, pix: false, cambio: false }, documento: doc });
  assert.equal((await depois.req(depois.A.getConfig)).pix, null);
  assert.equal((await depois.req(depois.A.getBoletoData, { perfilId: "p", mes: 3, ano: 2025 })).pix, null);
});

test("perfis: nome repetido é recusado (sem diferenciar maiúsculas); excluir tira o perfil das transações", async () => {
  const t = carregar();
  const { perfil: ana } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { perfil: bia } = await t.req(t.A.createPerfil, { perfil: { nome: "Bia" } });
  await assert.rejects(t.req(t.A.createPerfil, { perfil: { nome: "ana" } }), codigo("NAME_IN_USE"));
  await assert.rejects(t.req(t.A.updatePerfil, { id: bia.id, nome: "ANA" }), codigo("NAME_IN_USE"));
  await assert.rejects(t.req(t.A.updatePerfil, { id: bia.id, nome: "  " }), codigo("OPERATION_FAILED"));
  const { lancamento } = await t.req(t.A.createLancamento, lanc({ perfilId: ana.id }));
  await t.req(t.A.deletePerfil, { id: ana.id });
  const l = (await t.req(t.A.getLancamentos)).lancamentos.find((x) => x.id === lancamento.id);
  assert.equal(l.perfilId, null);
  await assert.rejects(t.req(t.A.deletePerfil, { id: ana.id }), codigo("OPERATION_FAILED"));
});

test("perfil arquivado: fica nas transações antigas, mas não entra em novas", async () => {
  const t = carregar();
  const { perfil } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { lancamento } = await t.req(t.A.createLancamento, lanc({ perfilId: perfil.id }));
  await t.req(t.A.arquivarPerfil, { id: perfil.id, arquivar: true });
  await assert.rejects(t.req(t.A.createLancamento, lanc({ perfilId: perfil.id })), codigo("PROFILE_ARCHIVED"));
  await assert.rejects(t.req(t.A.updateLancamentosEmLote, { ids: [lancamento.id], perfilId: perfil.id }), codigo("PROFILE_ARCHIVED"));
  // a transação que já era do perfil pode ser editada sem perder o perfil
  const { lancamento: editado } = await t.req(t.A.updateLancamento, { id: lancamento.id, lancamento: { data: "2025-03-10", descricao: "Compra editada", valor: 12, perfilId: perfil.id } });
  assert.equal(editado.perfilId, perfil.id);
});

test("sem o recurso Perfis: não cria perfil e a edição mantém o perfil já gravado", async () => {
  const t = carregar();
  const { perfil } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { lancamento } = await t.req(t.A.createLancamento, lanc({ perfilId: perfil.id }));
  const s = carregar({ recursos: { perfis: false, boleto: false, pix: false, cambio: false }, documento: t.documento() });
  await assert.rejects(s.req(s.A.createPerfil, { perfil: { nome: "Bia" } }), codigo("FEATURE_UNAVAILABLE"));
  await assert.rejects(s.req(s.A.dividirLancamento, { id: lancamento.id, partes: [] }), codigo("FEATURE_UNAVAILABLE"));
  assert.deepEqual((await s.req(s.A.getPerfis)).perfis, []);
  const { lancamento: editado } = await s.req(s.A.updateLancamento, { id: lancamento.id, lancamento: { data: "2025-03-10", descricao: "Outra", valor: 10, perfilId: null } });
  assert.equal(editado.perfil, null);                                            // não aparece na tela…
  assert.equal(s.documento().lancamentos.find((l) => l.id === lancamento.id).perfilId, perfil.id);   // …mas continua gravado
});

test("excluir conta deixa as transações sem conta; excluir categoria em uso leva as transações para Outros", async () => {
  const t = carregar();
  const { conta } = await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 100 } });
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Mercado" } });
  const { lancamento } = await t.req(t.A.createLancamento, lanc({ contaId: conta.id, categoriaId: categoria.id, tipo: "debito" }));
  await t.req(t.A.deleteConta, { id: conta.id });
  await t.req(t.A.deleteCategoria, { id: categoria.id });
  const l = (await t.req(t.A.getLancamentos)).lancamentos.find((x) => x.id === lancamento.id);
  assert.ok(l, "a transação continua existindo");
  assert.equal(l.contaId, null);
  assert.equal(l.categoria.nome, "Outros");
  const outros = (await t.req(t.A.getCategorias)).categorias.filter((c) => c.nome === "Outros");
  assert.equal(outros.length, 1);
  // sem transações: a categoria simplesmente sai (Outros não é criada de novo)
  const { categoria: vazia } = await t.req(t.A.createCategoria, { categoria: { nome: "Lazer" } });
  await t.req(t.A.deleteCategoria, { id: vazia.id });
  assert.equal((await t.req(t.A.getCategorias)).categorias.filter((c) => c.nome === "Outros").length, 1);
  await assert.rejects(t.req(t.A.deleteConta, { id: conta.id }), codigo("OPERATION_FAILED"));
});

test("categorias sugeridas não duplicam nomes que já existem", async () => {
  const t = carregar();
  const sugeridas = t.Z.regras.categoriasSugeridas || [];
  assert.ok(sugeridas.length > 0);
  await t.req(t.A.createCategoria, { categoria: { nome: sugeridas[0].nome.toUpperCase() } });
  await t.req(t.A.createCategoriasSugeridas, {});
  await t.req(t.A.createCategoriasSugeridas, {});
  const nomes = (await t.req(t.A.getCategorias)).categorias.map((c) => c.nome.toLowerCase());
  assert.equal(nomes.length, new Set(nomes).size);
  assert.equal(nomes.length, sugeridas.length);
});

test("recorrência mensal: pagar a ocorrência do mês duas vezes não duplica; encerrar e reabrir; excluir a série", async () => {
  const t = carregar();
  const { lancamento: origem } = await t.req(t.A.createLancamento, lanc({ data: inicioMesAnterior(), descricao: "Aluguel", valor: 1500 }));
  await t.req(t.A.tornarRecorrente, { id: origem.id, recorrencia: "mensal" });
  const doMes = async () => (await t.req(t.A.getRecorrencias, { mes: mesAtual() })).recorrencias.filter((o) => o.serieId === origem.id);
  assert.equal((await doMes()).length, 1);
  const p1 = await t.req(t.A.pagarRecorrencia, { serieId: origem.id, mes: mesAtual() });
  const p2 = await t.req(t.A.pagarRecorrencia, { serieId: origem.id, mes: mesAtual() });
  assert.equal(p1.lancamentoId, p2.lancamentoId);                                // repetir não cria outro pagamento
  const pagamentos = (await t.req(t.A.getLancamentos)).lancamentos.filter((l) => l.serieId === origem.id && l.id !== origem.id);
  assert.equal(pagamentos.length, 1);
  assert.equal(pagamentos[0].valor, 1500);
  await assert.rejects(t.req(t.A.pagarRecorrencia, { serieId: origem.id, mes: "março" }), codigo("OPERATION_FAILED"));
  await assert.rejects(t.req(t.A.pagarRecorrencia, { serieId: pagamentos[0].id, mes: mesAtual() }), codigo("OPERATION_FAILED"));   // não é a origem

  await t.req(t.A.encerrarRecorrencia, { serieId: origem.id });
  assert.equal((await doMes()).length, 0);
  await t.req(t.A.encerrarRecorrencia, { serieId: origem.id, reabrir: true });
  assert.equal((await doMes()).length, 1);

  await t.req(t.A.excluirRecorrencia, { serieId: origem.id });
  const todas = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.ok(todas.every((l) => l.tipo === "regular" && !l.serieId && !l.recorrencia));
  assert.equal(todas.length, 2);                                                 // os pagamentos já feitos ficam
});

test("vincular uma transação a uma série e desvincular; parte de divisão não entra em recorrência", async () => {
  const t = carregar();
  const { lancamento: origem } = await t.req(t.A.createLancamento, lanc({ data: inicioMesAnterior(), descricao: "Academia", valor: 90 }));
  await t.req(t.A.tornarRecorrente, { id: origem.id, recorrencia: "mensal" });
  const { lancamento: avulso } = await t.req(t.A.createLancamento, lanc({ data: hoje(), descricao: "Academia (pago)", valor: 90 }));
  await t.req(t.A.vincularRecorrencia, { id: avulso.id, serieId: origem.id });
  let l = (await t.req(t.A.getLancamentos)).lancamentos.find((x) => x.id === avulso.id);
  assert.equal(l.serieId, origem.id);
  assert.equal(l.tipo, "recorrente");
  await assert.rejects(t.req(t.A.vincularRecorrencia, { id: origem.id, serieId: origem.id }), codigo("OPERATION_FAILED"));
  await t.req(t.A.desvincularRecorrencia, { id: avulso.id });
  l = (await t.req(t.A.getLancamentos)).lancamentos.find((x) => x.id === avulso.id);
  assert.equal(l.serieId, null);
  assert.equal(l.tipo, "regular");

  const { perfil: a } = await t.req(t.A.createPerfil, { perfil: { nome: "A" } });
  const { perfil: b } = await t.req(t.A.createPerfil, { perfil: { nome: "B" } });
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Saúde" } });
  const { lancamento: conta } = await t.req(t.A.createLancamento, lanc({ data: hoje(), descricao: "Farmácia", valor: 30 }));
  await t.req(t.A.dividirLancamento, { id: conta.id, partes: [
    { data: hoje(), valor: 10, perfilId: a.id, categoriaId: categoria.id }, { data: hoje(), valor: 20, perfilId: b.id, categoriaId: categoria.id }] });
  await assert.rejects(t.req(t.A.vincularRecorrencia, { id: conta.id, serieId: origem.id }), codigo("SPLIT_INVALID"));
});

test("dividir: soma diferente, perfil e categoria repetidos juntos, perfil inexistente, data diferente, sem categoria e partes demais são recusados", async () => {
  const t = carregar();
  const { perfil: a } = await t.req(t.A.createPerfil, { perfil: { nome: "A" } });
  const { perfil: b } = await t.req(t.A.createPerfil, { perfil: { nome: "B" } });
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Mercado" } });
  const { lancamento } = await t.req(t.A.createLancamento, lanc({ valor: 100 }));
  const parte = (extra) => Object.assign({ data: "2025-03-10", valor: 50, perfilId: a.id, categoriaId: categoria.id }, extra);
  const casos = [
    [parte(), parte({ perfilId: b.id, valor: 49.99 })],                          // soma 99,99
    [parte(), parte()],                                                           // mesmo perfil e mesma categoria
    [parte(), parte({ perfilId: "p-de-outra-conta" })],
    [parte(), parte({ perfilId: b.id, data: "2025-03-11" })],
    [parte(), parte({ perfilId: b.id, categoriaId: null })],
    [parte({ valor: 100 }), parte({ perfilId: b.id, valor: 0 })],                 // parte zerada
    [parte({ valor: 150 }), parte({ perfilId: b.id, valor: -50 })],               // parte negativa
    [],
    Array.from({ length: 31 }, () => parte({ valor: 100 / 31 })),
  ];
  for (const partes of casos) await assert.rejects(t.req(t.A.dividirLancamento, { id: lancamento.id, partes }), codigo("SPLIT_INVALID"));
  await assert.rejects(t.req(t.A.dividirLancamento, { id: "l-inexistente", partes: [parte()] }), codigo("SPLIT_INVALID"));
  // nada mudou: a transação continua inteira
  const l = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.equal(l.length, 1);
  assert.equal(l[0].valor, 100);
  assert.ok(!l[0].divisao);
});

test("excluir em lote devolve o efeito no saldo e refaz o total da divisão que sobrou", async () => {
  const t = carregar();
  const { conta } = await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 1000 } });
  const { lancamento: d1 } = await t.req(t.A.createLancamento, lanc({ data: hoje(), descricao: "Débito", valor: 100, tipo: "debito", contaId: conta.id }));
  const perfis = [];
  for (const n of ["A", "B", "C"]) perfis.push((await t.req(t.A.createPerfil, { perfil: { nome: n } })).perfil.id);
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Mercado" } });
  const { lancamento: base } = await t.req(t.A.createLancamento, lanc({ data: hoje(), valor: 90 }));
  await t.req(t.A.dividirLancamento, { id: base.id, partes: perfis.map((p) => ({ data: hoje(), valor: 30, perfilId: p, categoriaId: categoria.id })) });
  const partes = (await t.req(t.A.getLancamentos)).lancamentos.filter((l) => l.divisao);
  assert.equal(partes.length, 3);
  const r = await t.req(t.A.deleteLancamentos, { ids: [d1.id, partes[0].id, "l-inexistente"] });
  assert.equal(r.excluidos, 2);
  assert.equal((await t.req(t.A.getContas)).contas.find((c) => c.id === conta.id).valor, 1000);
  const restantes = (await t.req(t.A.getLancamentos)).lancamentos.filter((l) => l.divisao);
  assert.equal(restantes.length, 2);
  assert.ok(restantes.every((l) => l.divisao.total === 60 && l.divisao.partes === 2));
  // com só uma parte, deixa de ser divisão
  await t.req(t.A.deleteLancamentos, { ids: [restantes[0].id] });
  assert.ok((await t.req(t.A.getLancamentos)).lancamentos.every((l) => !l.divisao));
});

test("leituras de algo que não existe falham sem expor nada", async () => {
  const t = carregar();
  await assert.rejects(t.req(t.A.getContaHistorico, { id: "c-x" }), codigo("LOAD_FAILED"));
  await assert.rejects(t.req(t.A.getSerieRecorrencia, { serieId: "l-x" }), codigo("LOAD_FAILED"));
  await assert.rejects(t.req(t.A.updateLancamento, { id: "l-x", lancamento: lanc().lancamento }), codigo("OPERATION_FAILED"));
  await assert.rejects(t.req(t.A.deleteLancamento, { id: "l-x" }), codigo("OPERATION_FAILED"));
  await assert.rejects(t.req(t.A.updateLancamentosEmLote, { ids: [] }), codigo("OPERATION_FAILED"));
  await assert.rejects(t.req(t.A.updateLancamentosEmLote, { ids: ["l-x"], tipo: "inventado" }), codigo("OPERATION_FAILED"));
});

test("configuração: foto só JPEG em data URL e pequena; moeda só com o multicâmbio ligado e da lista", async () => {
  const t = carregar();
  for (const foto of ["data:image/png;base64,AAAA", "javascript:alert(1)", "data:image/jpeg;base64,<svg>", "data:image/jpeg;base64," + "A".repeat(300000)]) {
    await assert.rejects(t.req(t.A.updateConfig, { foto }), codigo("OPERATION_FAILED"), foto.slice(0, 30));
  }
  await t.req(t.A.updateConfig, { foto: "data:image/jpeg;base64,/9j/AAAA" });
  assert.equal((await t.req(t.A.getConfig)).foto, "data:image/jpeg;base64,/9j/AAAA");
  await t.req(t.A.updateConfig, { foto: null });
  assert.equal((await t.req(t.A.getConfig)).foto, null);
  await assert.rejects(t.req(t.A.updateConfig, { moeda: "EUR" }), codigo("OPERATION_FAILED"));          // multicâmbio desligado
  await t.req(t.A.updateConfig, { multicambio: true });
  await assert.rejects(t.req(t.A.updateConfig, { moeda: "BTC" }), codigo("OPERATION_FAILED"));
  const r = await t.req(t.A.updateConfig, { moeda: "EUR", campoQualquer: "x" });
  assert.equal(r.moeda, "EUR");
  assert.equal(r.primeiraVez, true);
  assert.equal("campoQualquer" in t.documento().config, false);                  // campo desconhecido não é gravado
});

test("demonstração: além do que foi gerado, só um de cada; categorias sugeridas recusadas", async () => {
  const t = carregar({ demo: true });
  await t.req(t.A.createCategoria, { categoria: { nome: "Uma" } });
  await assert.rejects(t.req(t.A.createCategoria, { categoria: { nome: "Duas" } }), codigo("DEMO_LIMIT"));
  await assert.rejects(t.req(t.A.createCategoriasSugeridas, {}), codigo("DEMO_LIMIT"));
  await t.req(t.A.createConta, { conta: { nome: "Conta", tipo: "corrente", saldo: 0 } });
  await t.req(t.A.createConta, { conta: { nome: "Cartão", tipo: "cartao", saldo: 0 } });        // cartão conta separado
  await assert.rejects(t.req(t.A.createConta, { conta: { nome: "Outra", tipo: "poupanca", saldo: 0 } }), codigo("DEMO_LIMIT"));
});

test("gravação recusada por outro dispositivo (conflito): alteração desfeita, aviso e a próxima leitura relê do servidor", async () => {
  const t = carregar();
  await t.req(t.A.createConta, { conta: { nome: "Primeira", tipo: "corrente", saldo: 0 } });
  const original = t.Z.bridge.requestHost;
  t.Z.bridge.requestHost = async (acao, dados) => {
    if (acao === "saveUserData") throw Object.assign(new Error("conflito"), { code: "DATA_CHANGED" });
    return original(acao, dados);
  };
  await assert.rejects(t.req(t.A.createConta, { conta: { nome: "Segunda", tipo: "corrente", saldo: 0 } }), codigo("DATA_CHANGED"));
  assert.ok(t.eventos.some((e) => e.type === "zozo:dados-alterados"));
  t.Z.bridge.requestHost = original;
  assert.deepEqual((await t.req(t.A.getContas)).contas.map((c) => c.nome), ["Primeira"]);
});

test("gravação que falha desfaz a alteração na memória; sem resposta (TIMEOUT) não desfaz às cegas", async () => {
  const t = carregar();
  await t.req(t.A.createConta, { conta: { nome: "Primeira", tipo: "corrente", saldo: 0 } });
  const original = t.Z.bridge.requestHost;
  let falha = "STORAGE_UNAVAILABLE";
  t.Z.bridge.requestHost = async (acao, dados) => {
    if (acao === "saveUserData") throw Object.assign(new Error(falha), { code: falha });
    return original(acao, dados);
  };
  await assert.rejects(t.req(t.A.createConta, { conta: { nome: "Segunda", tipo: "corrente", saldo: 0 } }), codigo("STORAGE_UNAVAILABLE"));
  assert.ok(t.eventos.some((e) => e.type === "zozo:dados-revertidos"));
  assert.deepEqual((await t.req(t.A.getContas)).contas.map((c) => c.nome), ["Primeira"]);
  falha = "TIMEOUT";
  await assert.rejects(t.req(t.A.createConta, { conta: { nome: "Terceira", tipo: "corrente", saldo: 0 } }), codigo("SAVE_UNCONFIRMED"));
  assert.ok(t.eventos.some((e) => e.type === "zozo:dados-alterados" && e.detail && e.detail.codigo === "SAVE_UNCONFIRMED"));
  // a conexão caiu depois do envio (o host diz SAVE_UNCONFIRMED): o mesmo tratamento, relê em vez de "desfeito"
  const antes = t.eventos.length;
  falha = "SAVE_UNCONFIRMED";
  await assert.rejects(t.req(t.A.createConta, { conta: { nome: "Quarta", tipo: "corrente", saldo: 0 } }), codigo("SAVE_UNCONFIRMED"));
  assert.ok(t.eventos.slice(antes).some((e) => e.type === "zozo:dados-alterados" && e.detail && e.detail.codigo === "SAVE_UNCONFIRMED"));
  t.Z.bridge.requestHost = original;
  assert.deepEqual((await t.req(t.A.getContas)).contas.map((c) => c.nome), ["Primeira"]);   // relido do "servidor"
});

test("documento gravado por uma versão mais nova do ZoZo não abre nem é regravado", async () => {
  const t = carregar({ documento: { versao: 999, perfis: [], contas: [], categorias: [], lancamentos: [] } });
  await assert.rejects(t.req(t.A.getContas), codigo("DOCUMENT_NEWER"));
  await assert.rejects(t.req(t.A.createConta, { conta: { nome: "X", tipo: "corrente", saldo: 0 } }), codigo("DOCUMENT_NEWER"));
  assert.equal(t.salvos.length, 0);
});

test("ID ausente, vazio ou que não é texto: abre só para leitura e nunca é regravado com identidade inventada (auditoria C03)", async () => {
  for (const id of [undefined, "", 123]) {
    const documento = { versao: 1, perfis: [{ id, nome: "Original" }], contas: [], categorias: [], lancamentos: [] };
    const t = carregar({ documento });
    await assert.rejects(t.req(t.A.createPerfil, { perfil: { nome: "Novo" } }), codigo("DOCUMENT_INVALID_LOCKED"), String(id));
    assert.equal(t.salvos.length, 0);
    assert.deepEqual(t.documento(), documento);
  }
});

test("documento sumido do servidor (host abre só para leitura): nenhuma alteração é aceita", async () => {
  const t = carregar();
  t.Z.bridge.requestHost = async (acao) => {
    if (acao === "loadUserData") return { documento: null, aviso: "DOCUMENT_MISSING", somenteLeitura: true };
    throw new Error("não deveria gravar");
  };
  assert.deepEqual((await t.req(t.A.getContas)).contas, []);
  await assert.rejects(t.req(t.A.createConta, { conta: { nome: "X", tipo: "corrente", saldo: 0 } }), codigo("DOCUMENT_MISSING_LOCKED"));
  assert.ok(t.eventos.some((e) => e.type === "zozo:aviso-dados" && e.detail.codigo === "DOCUMENT_MISSING"));
});

/* ---------------- Pagar fatura do cartão ---------------- */
async function cenarioFatura(t, { fatura = 500, saldo = 1000, digitos = "0123" } = {}) {
  const { conta: cartao } = await t.req(t.A.createConta, { conta: { nome: "Ultravioleta", tipo: "cartao", saldo: fatura, ultimos4Digitos: digitos } });
  const { conta } = await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo } });
  const { perfil } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  return { cartao, conta, perfil };
}
const valorDe = async (t, id) => (await t.req(t.A.getContas)).contas.find((c) => c.id === id).valor;

test("pagar fatura: duas transações do tipo Fatura (a do pagante em Transações, a do cartão só no painel do cartão)", async () => {
  const t = carregar();
  const { cartao, conta, perfil } = await cenarioFatura(t);
  const r = await t.req(t.A.pagarFatura, { cartaoId: cartao.id, contaId: conta.id, valor: 500, perfilId: perfil.id });
  const nota = "Pagamento da fatura do cartão de crédito Ultravioleta com 4 últimos dígitos 0123.";
  assert.equal(r.pagamento.tipo, "fatura");
  assert.equal(r.pagamento.contaId, conta.id);
  assert.equal(r.pagamento.perfilId, perfil.id);
  assert.equal(r.pagamento.categoria.nome, "Fatura");
  assert.equal(r.cartao.tipo, "fatura");
  assert.equal(r.cartao.contaId, cartao.id);
  assert.equal(r.cartao.perfilId, null);                                          // a do cartão fica só atrelada ao cartão
  assert.equal(r.pagamento.parFatura, r.cartao.id);
  assert.equal(r.cartao.parFatura, r.pagamento.id);
  for (const l of [r.pagamento, r.cartao]) {
    assert.equal(l.descricao, "Pagamento fatura");
    assert.equal(l.valor, 500);
    assert.equal(l.data, hoje());
    assert.equal(l.notas, nota);
  }
  assert.equal(await valorDe(t, conta.id), 500);                                 // saiu da conta
  assert.equal(await valorDe(t, cartao.id), 0);                                  // fatura quitada
  assert.deepEqual((await t.req(t.A.getLancamentos)).lancamentos.map((l) => l.id), [r.pagamento.id]);   // só a do pagante em Transações
  // pagamento de fatura não é gasto: a categoria Fatura não soma no orçamento (as compras já somaram)
  const cat = (await t.req(t.A.getCategorias)).categorias.find((c) => c.nome === "Fatura");
  assert.equal(cat.gasto || 0, 0);
});

test("pagar fatura: parcial; a categoria Fatura existente é reaproveitada (não duplica)", async () => {
  const t = carregar();
  const { cartao, conta, perfil } = await cenarioFatura(t);
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Fatura", icone: "🧾" } });
  const r1 = await t.req(t.A.pagarFatura, { cartaoId: cartao.id, contaId: conta.id, valor: "120.50", perfilId: perfil.id });
  const r2 = await t.req(t.A.pagarFatura, { cartaoId: cartao.id, contaId: conta.id, valor: 79.5, perfilId: perfil.id });
  assert.equal(r1.pagamento.categoriaId, categoria.id);
  assert.equal(r2.pagamento.categoriaId, categoria.id);
  assert.equal(await valorDe(t, cartao.id), 300);
  assert.equal(await valorDe(t, conta.id), 800);
  assert.equal((await t.req(t.A.getCategorias)).categorias.filter((c) => c.nome === "Fatura").length, 1);
});

test("pagar fatura: valor inválido, acima da fatura ou do saldo, conta errada e sem perfil são recusados sem criar nada", async () => {
  const t = carregar();
  const { cartao, conta, perfil } = await cenarioFatura(t, { fatura: 500, saldo: 200 });
  const conta2 = async (tipo) => (await t.req(t.A.createConta, { conta: { nome: "C-" + tipo, tipo, saldo: 5000 } })).conta.id;
  const investimento = await conta2("investimento"), emprestimo = await conta2("emprestimo"), outroCartao = await conta2("cartao");
  const pedido = (extra) => Object.assign({ cartaoId: cartao.id, contaId: conta.id, valor: 100, perfilId: perfil.id }, extra);
  const casos = [
    [{ valor: 0 }, "PAYMENT_INVALID"], [{ valor: -10 }, "PAYMENT_INVALID"], [{ valor: "10abc" }, "PAYMENT_INVALID"], [{ valor: 0.001 }, "PAYMENT_INVALID"],
    [{ valor: 500.01, contaId: investimento }, "PAYMENT_ACCOUNT"],
    [{ valor: 200.01 }, "INSUFFICIENT_FUNDS"],
    [{ contaId: emprestimo }, "PAYMENT_ACCOUNT"], [{ contaId: outroCartao }, "PAYMENT_ACCOUNT"], [{ contaId: "c-inexistente" }, "PAYMENT_ACCOUNT"],
    [{ cartaoId: conta.id }, "OPERATION_FAILED"], [{ cartaoId: "c-inexistente" }, "OPERATION_FAILED"],
    [{ perfilId: null }, "PROFILE_REQUIRED"], [{ perfilId: "p-de-outra-conta" }, "PROFILE_REQUIRED"],
  ];
  for (const [extra, cod] of casos) await assert.rejects(t.req(t.A.pagarFatura, pedido(extra)), codigo(cod), JSON.stringify(extra));
  const { conta: rica } = await t.req(t.A.createConta, { conta: { nome: "Poupança", tipo: "poupanca", saldo: 9000 } });
  await assert.rejects(t.req(t.A.pagarFatura, pedido({ contaId: rica.id, valor: 500.01 })), codigo("PAYMENT_ABOVE_INVOICE"));
  await t.req(t.A.arquivarPerfil, { id: perfil.id, arquivar: true });
  const { perfil: outro } = await t.req(t.A.createPerfil, { perfil: { nome: "Bia" } });
  await assert.rejects(t.req(t.A.pagarFatura, pedido({})), codigo("PROFILE_ARCHIVED"));
  // nada foi criado nem mudou de saldo
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 0);
  assert.equal(await valorDe(t, cartao.id), 500);
  assert.equal(await valorDe(t, conta.id), 200);
  assert.ok(!(await t.req(t.A.getCategorias)).categorias.some((c) => c.nome === "Fatura"));
  await t.req(t.A.pagarFatura, pedido({ perfilId: outro.id }));                   // com perfil válido, passa
});

test("pagar fatura: cartão sem fatura em aberto é recusado; sem o recurso Perfis, o perfil não é pedido", async () => {
  const t = carregar({ recursos: { perfis: false, boleto: false, pix: false, cambio: false } });
  const { conta: cartao } = await t.req(t.A.createConta, { conta: { nome: "Visa", tipo: "cartao", saldo: 0 } });
  const { conta } = await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 100 } });
  await assert.rejects(t.req(t.A.pagarFatura, { cartaoId: cartao.id, contaId: conta.id, valor: 10 }), codigo("NO_INVOICE"));
  const { conta: cartao2 } = await t.req(t.A.createConta, { conta: { nome: "Master", tipo: "cartao", saldo: 50 } });
  const r = await t.req(t.A.pagarFatura, { cartaoId: cartao2.id, contaId: conta.id, valor: 50 });
  assert.equal(r.pagamento.perfilId, null);
  assert.equal(r.pagamento.notas, "Pagamento da fatura do cartão de crédito Master.");    // sem dígitos cadastrados
});

test("pagamento de fatura: editar atualiza as duas transações; tipo não muda; excluir apaga as duas", async () => {
  const t = carregar();
  const { cartao, conta, perfil } = await cenarioFatura(t, { fatura: 500, saldo: 1000 });
  const { conta: poupanca } = await t.req(t.A.createConta, { conta: { nome: "Poupança", tipo: "poupanca", saldo: 100 } });
  const r = await t.req(t.A.pagarFatura, { cartaoId: cartao.id, contaId: conta.id, valor: 200, perfilId: perfil.id });
  const editar = (extra) => t.req(t.A.updateLancamento, { id: r.pagamento.id, lancamento: Object.assign({ data: hoje(), descricao: "Pagamento fatura",
    valor: 200, tipo: "fatura", contaId: conta.id, perfilId: perfil.id, categoriaId: r.pagamento.categoriaId, notas: "" }, extra) });
  // valor novo: as duas mudam juntas e os saldos acompanham
  await editar({ valor: 350, descricao: "Fatura de outubro" });
  const doc = () => t.documento().lancamentos;
  assert.deepEqual(doc().map((l) => [l.tipo, l.valor, l.descricao]).sort(), [["fatura", 350, "Fatura de outubro"], ["fatura", 350, "Fatura de outubro"]]);
  assert.equal(await valorDe(t, cartao.id), 150);
  assert.equal(await valorDe(t, conta.id), 650);
  // recusas: tipo, acima da dívida, sem saldo na conta, conta que não paga, sem perfil
  await assert.rejects(editar({ tipo: "debito" }), codigo("PAYMENT_TYPE_LOCKED"));
  await assert.rejects(editar({ valor: 500.01 }), codigo("PAYMENT_ABOVE_INVOICE"));    // dívida antes dele = 150 + 350
  await assert.rejects(editar({ valor: 150, contaId: poupanca.id }), codigo("INSUFFICIENT_FUNDS"));
  await assert.rejects(editar({ contaId: cartao.id }), codigo("PAYMENT_ACCOUNT"));
  await assert.rejects(editar({ perfilId: null }), codigo("PROFILE_REQUIRED"));
  await assert.rejects(t.req(t.A.updateLancamento, { id: r.cartao.id, lancamento: { data: hoje(), descricao: "X", valor: 1, tipo: "fatura", contaId: cartao.id } }), codigo("OPERATION_FAILED"));
  await assert.rejects(t.req(t.A.updateLancamentosEmLote, { ids: [r.pagamento.id], tipo: "regular" }), codigo("PAYMENT_TYPE_LOCKED"));
  await assert.rejects(t.req(t.A.dividirLancamento, { id: r.pagamento.id, partes: [{ valor: 350, data: hoje(), perfilId: perfil.id }] }), codigo("SPLIT_INVALID"));
  await assert.rejects(t.req(t.A.tornarRecorrente, { id: r.pagamento.id, recorrencia: "mensal" }), codigo("OPERATION_FAILED"));
  assert.equal(await valorDe(t, cartao.id), 150);                                  // nada mudou com as recusas
  // outra conta pagante com saldo: troca e devolve à primeira
  await editar({ valor: 100, contaId: poupanca.id, descricao: "Pagamento fatura" });
  assert.equal(await valorDe(t, conta.id), 1000);
  assert.equal(await valorDe(t, poupanca.id), 0);
  assert.equal(await valorDe(t, cartao.id), 400);
  // excluir a do pagante apaga as duas e devolve os dois saldos
  await t.req(t.A.deleteLancamento, { id: r.pagamento.id });
  assert.equal(doc().length, 0);
  assert.equal(await valorDe(t, cartao.id), 500);
  assert.equal(await valorDe(t, poupanca.id), 100);
  // excluir em lote pelo lado do cartão (seleção no painel do cartão) também leva o par
  const r2 = await t.req(t.A.pagarFatura, { cartaoId: cartao.id, contaId: conta.id, valor: 50, perfilId: perfil.id });
  assert.deepEqual(await t.req(t.A.deleteLancamentos, { ids: [r2.cartao.id] }), { excluidos: 2 });
  assert.equal(await valorDe(t, conta.id), 1000);
});

test("pagamentos de fatura antigos (Débito + Receita) viram o par do tipo Fatura ao abrir, sem mudar saldo", async () => {
  const notas = "Pagamento da fatura do cartão de crédito Visa.";
  const antigo = (id, tipo, contaId, extra) => Object.assign({ id, data: "2026-09-10", descricao: "Pagamento fatura", valor: 200, tipo, contaId,
    categoriaId: null, perfilId: "p1", notas, moeda: "BRL", efeito: { contaId, delta: -200 } }, extra);
  const documento = {
    versao: 1, perfis: [{ id: "p1", nome: "Ana" }], categorias: [{ id: "k1", nome: "Fatura", status: "regular" }], grupos: {}, config: {}, faturas: {},
    meta: { saldoPorTransacao: 1 },
    contas: [{ id: "c1", nome: "Itaú", tipo: "corrente", historico: [{ data: "2026-01-01", saldo: 800 }] },
      { id: "c2", nome: "Visa", tipo: "cartao", historico: [{ data: "2026-01-01", saldo: 100 }] }],
    lancamentos: [
      antigo("l1", "debito", "c1", { categoriaId: "k1", debito: true, pagamentoCartao: true }),
      antigo("l2", "receita", "c2", { pagamentoCartao: true }),
      // sem par (o débito foi apagado): fica como está
      antigo("l3", "receita", "c2", { data: "2026-08-10", valor: 70, pagamentoCartao: true, efeito: { contaId: "c2", delta: -70 } }),
    ],
  };
  const t = carregar({ documento });
  const { contas } = await t.req(t.A.getContas);
  assert.equal(contas.find((c) => c.id === "c1").valor, 800);                    // saldos iguais
  assert.equal(contas.find((c) => c.id === "c2").valor, 100);
  await new Promise((r) => setTimeout(r, 0));
  const salvo = t.documento().lancamentos;
  const l1 = salvo.find((l) => l.id === "l1"), l2 = salvo.find((l) => l.id === "l2"), l3 = salvo.find((l) => l.id === "l3");
  assert.equal(l1.tipo, "fatura");
  assert.equal(l2.tipo, "fatura");
  assert.equal(l1.pagamento.grupo, l2.pagamento.grupo);
  assert.deepEqual([l1.pagamento.lado, l2.pagamento.lado], ["pagante", "cartao"]);
  assert.equal(l1.perfilId, "p1");
  assert.equal(l2.perfilId, null);
  assert.ok(!l1.debito && !l1.pagamentoCartao && !l2.pagamentoCartao);
  assert.equal(l3.tipo, "receita");                                               // sem par: não muda
  assert.deepEqual((await t.req(t.A.getLancamentos)).lancamentos.map((l) => l.id).sort(), ["l1", "l3"]);
});

test("frequência só da tabela: nomes herdados de Object viram mensal", async () => {
  const t = carregar();
  const { lancamento } = await t.req(t.A.createLancamento, lanc({}));
  for (const recorrencia of ["constructor", "toString", "__proto__"]) {
    await t.req(t.A.tornarRecorrente, { id: lancamento.id, recorrencia });
    assert.equal((await t.req(t.A.getLancamentos)).lancamentos[0].recorrencia, "mensal", recorrencia);
  }
});

test("dividir: o mesmo perfil vale com categorias diferentes", async () => {
  const t = carregar();
  const { perfil: ana } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { perfil: bia } = await t.req(t.A.createPerfil, { perfil: { nome: "Bia" } });
  const { categoria: mercado } = await t.req(t.A.createCategoria, { categoria: { nome: "Mercado" } });
  const { categoria: casa } = await t.req(t.A.createCategoria, { categoria: { nome: "Casa" } });
  const { lancamento } = await t.req(t.A.createLancamento, lanc({ valor: 100 }));
  const parte = (perfilId, categoriaId, valor) => ({ descricao: "Compra", data: "2025-03-10", perfilId, categoriaId, valor });
  // Ana em duas categorias + Bia numa delas
  await t.req(t.A.dividirLancamento, { id: lancamento.id, partes: [parte(ana.id, mercado.id, 50), parte(ana.id, casa.id, 30), parte(bia.id, mercado.id, 20)] });
  const ls = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.deepEqual(ls.map((l) => [l.perfil.nome, l.categoriaId, l.valor]).sort(),
    [["Ana", casa.id, 30], ["Ana", mercado.id, 50], ["Bia", mercado.id, 20]].sort());
  assert.ok(ls.every((l) => l.divisao && l.divisao.total === 100 && l.divisao.partes === 3));
  // o mesmo par perfil + categoria continua recusado, e nada muda
  await assert.rejects(t.req(t.A.dividirLancamento, { id: lancamento.id, partes: [parte(ana.id, mercado.id, 50), parte(ana.id, mercado.id, 50)] }), codigo("SPLIT_INVALID"));
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 3);
});

test("dividir ao criar: transação e divisão gravadas juntas; divisão que não fecha não deixa a transação criada", async () => {
  const t = carregar();
  const { conta } = await t.req(t.A.createConta, { conta: { nome: "Itaú", tipo: "corrente", saldo: 1000 } });
  const { perfil: ana } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { perfil: bia } = await t.req(t.A.createPerfil, { perfil: { nome: "Bia" } });
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Mercado", icone: "🛒" } });
  const nova = { data: hoje(), descricao: "Mercado", valor: 100, tipo: "debito", contaId: conta.id, categoriaId: categoria.id, perfilId: ana.id };
  const partes = (a, b) => [{ descricao: "Mercado", data: hoje(), categoriaId: categoria.id, perfilId: ana.id, valor: a },
    { descricao: "Mercado", data: hoje(), categoriaId: categoria.id, perfilId: bia.id, valor: b }];
  const criarDividida = (p) => t.Z.servico.lote((exec) => {
    const id = exec(t.A.createLancamento, { lancamento: nova }).lancamento.id;
    exec(t.A.dividirLancamento, { id, partes: p });
    return id;
  });
  await assert.rejects(criarDividida(partes(60, 30)), codigo("SPLIT_INVALID"));   // soma 90 ≠ 100
  assert.equal((await t.req(t.A.getLancamentos)).lancamentos.length, 0);           // nada ficou gravado
  await criarDividida(partes(60, 40));
  const ls = (await t.req(t.A.getLancamentos)).lancamentos;
  assert.deepEqual(ls.map((l) => [l.perfil.nome, l.valor]).sort(), [["Ana", 60], ["Bia", 40]]);
  assert.ok(ls.every((l) => l.divisao && l.divisao.total === 100 && l.divisao.partes === 2));
});

test("dividir depois de editar o valor: a divisão vale pelo valor gravado agora (o antigo é recusado)", async () => {
  const t = carregar();
  const { perfil: ana } = await t.req(t.A.createPerfil, { perfil: { nome: "Ana" } });
  const { perfil: bia } = await t.req(t.A.createPerfil, { perfil: { nome: "Bia" } });
  const { categoria } = await t.req(t.A.createCategoria, { categoria: { nome: "Lazer", icone: "🎬" } });
  const base = { data: hoje(), descricao: "Cinema", tipo: "regular", categoriaId: categoria.id, perfilId: ana.id };
  const { lancamento } = await t.req(t.A.createLancamento, { lancamento: Object.assign({ valor: 50 }, base) });
  await t.req(t.A.updateLancamento, { id: lancamento.id, lancamento: Object.assign({ valor: 80 }, base) });
  const partes = (a, b) => ({ id: lancamento.id, partes: [{ descricao: "Cinema", data: hoje(), categoriaId: categoria.id, perfilId: ana.id, valor: a },
    { descricao: "Cinema", data: hoje(), categoriaId: categoria.id, perfilId: bia.id, valor: b }] });
  await assert.rejects(t.req(t.A.dividirLancamento, partes(25, 25)), codigo("SPLIT_INVALID"));   // o valor de antes da edição
  await t.req(t.A.dividirLancamento, partes(40, 40));
  assert.deepEqual((await t.req(t.A.getLancamentos)).lancamentos.map((l) => l.valor), [40, 40]);
});
