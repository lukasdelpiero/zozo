// Testes do host da versão web (js/bridge/host-web.js): criptografia de ponta a ponta, sessão e respostas da API.
// A API é um servidor falso em memória; a derivação das chaves e o formato do documento são conferidos com uma
// implementação independente (aqui no teste): documentos já gravados precisam continuar abrindo.
// Escritos ANTES da conversão do host para TypeScript.
//   node --test ui/tests
import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto, createHash, createHmac, randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { argon2id } from "hash-wasm";
import { carregarHost } from "./carregar.mjs";

const subtle = webcrypto.subtle;
const enc = new TextEncoder();
const b64 = (u8) => Buffer.from(u8).toString("base64");
const sha256 = (t) => createHash("sha256").update(t).digest("hex");
const novaSenha = () => "Teste-" + randomUUID();                 // senha descartável de cada teste
const codigo = (c) => (e) => { assert.equal(e.code, c); return true; };

test("documento acima do limite expandido não substitui a cópia legível", async () => {
  const srv = servidorFalso();
  const h = await cadastrar(srv, "limite@exemplo.test", novaSenha());
  await h.chamar("saveUserData", { documento: { intacto: true } });
  const anterior = structuredClone(srv.contas.get("limite@exemplo.test").doc);
  const documento = { texto: "a".repeat(40 * 1024 * 1024) };
  await assert.rejects(h.chamar("saveUserData", { documento }), codigo("DOCUMENT_TOO_LARGE"));
  assert.deepEqual(srv.contas.get("limite@exemplo.test").doc, anterior);
  assert.deepEqual((await h.chamar("loadUserData")).documento, { intacto: true });
});

test("documento autenticado que excede o limite expandido é recusado", async () => {
  const srv = servidorFalso(), email = "expandido@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  const c = srv.contas.get(email);
  const ref = await derivarRef(senha, Buffer.from(c.sal, "base64"), c.kdf, c.iteracoes);
  const chave = await subtle.importKey("raw", ref.dados, "AES-GCM", false, ["encrypt"]);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const zip = gzipSync(JSON.stringify({ texto: "a".repeat(40 * 1024 * 1024) }));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode("zozo|v2|" + email + "|1") }, chave, zip);
  c.doc = { versao: 1, conteudo: Buffer.concat([Buffer.from([2]), iv, Buffer.from(ct)]).toString("base64") };
  await assert.rejects(h.chamar("loadUserData"), codigo("LOAD_FAILED"));
});

/* ---------------- implementação de referência (independente do host) ---------------- */
async function derivarRef(senha, sal, kdf, iteracoes) {
  let mestre;
  if (kdf === "argon2id-1") {
    mestre = await argon2id({ password: senha.normalize("NFC"), salt: sal, memorySize: 65536, iterations: 3, parallelism: 1, hashLength: 32, outputType: "binary" });
  } else {
    const base = await subtle.importKey("raw", enc.encode(senha.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
    mestre = new Uint8Array(await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteracoes }, base, 256));
  }
  const hk = await subtle.importKey("raw", mestre, "HKDF", false, ["deriveBits"]);
  const bits = async (uso) => new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("zozo/" + uso + "/v2") }, hk, 256));
  return { dados: await bits("dados"), prova: b64(await bits("prova")) };
}
/** Abre um documento gravado: [2][iv 12][AES-256-GCM(gzip(JSON))], AAD "zozo|v2|email|versão" */
/** Cifra como o host: [2][iv 12][AES-256-GCM(gzip(JSON))], AAD "zozo|v2|email|versão" */
async function cifrarRef(dados, email, versao, objeto) {
  const chave = await subtle.importKey("raw", dados, "AES-GCM", false, ["encrypt"]);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode("zozo|v2|" + email + "|" + versao) }, chave, gzipSync(JSON.stringify(objeto)));
  return Buffer.concat([Buffer.from([2]), iv, Buffer.from(ct)]).toString("base64");
}
async function abrirRef(dados, email, versao, conteudo) {
  const tudo = Buffer.from(conteudo, "base64");
  assert.equal(tudo[0], 2, "formato do documento");
  const chave = await subtle.importKey("raw", dados, "AES-GCM", false, ["decrypt"]);
  const claro = await subtle.decrypt({ name: "AES-GCM", iv: tudo.subarray(1, 13), additionalData: enc.encode("zozo|v2|" + email + "|" + versao) }, chave, tudo.subarray(13));
  return JSON.parse(gunzipSync(Buffer.from(claro)).toString("utf8"));
}

/* ---------------- API falsa (o que o servidor real faz, em memória) ---------------- */
function servidorFalso() {
  const contas = new Map();          // email → { nome, sal, iteracoes, kdf, provaHash, doc, historico[], demo, recursos }
  const pedidos = [];                // tudo o que o navegador mandou (para conferir que nada legível saiu)
  const vazadas = new Map();         // prefixo SHA-1 (5) → lista "SUFIXO:N"
  const s = { contas, pedidos, vazadas, logado: null, envelope: null, parametros: null, resposta: null };
  const json = (status, corpo) => new Response(corpo === undefined ? null : JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
  const novoEnvelope = () => { s.envelope = b64(webcrypto.getRandomValues(new Uint8Array(32))); return s.envelope; };
  const sessao = (c, email) => ({ email, nome: c.nome, envelope: s.envelope, demo: c.demo === true, recursos: c.recursos || {}, doisFatores: false });
  // s.perder(metodo, caminho) → true: o servidor processa o pedido e a conexão cai antes da resposta
  s.fetch = async (url, init = {}) => {
    const r = await atender(url, init);
    if (s.perder && s.perder(init.method || "GET", new URL(url, "http://zozo.test").pathname)) throw new TypeError("a conexão caiu");
    return r;
  };
  const atender = async (url, init = {}) => {
    const u = new URL(url, "http://zozo.test");
    const metodo = init.method || "GET";
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    const prova = (init.headers || {})["X-ZoZo-Prova"];
    pedidos.push({ metodo, caminho: u.pathname + u.search, corpo: init.body || "", prova: prova || "" });
    if (s.resposta) { const r = s.resposta(metodo, u.pathname); if (r) return r; }
    const caminho = u.pathname.replace(/^\/api/, "");
    const c = s.logado ? contas.get(s.logado) : null;
    const comProva = () => {
      if (!c) return json(401, { erro: "SESSION_EXPIRED" });
      if (!prova || sha256(prova) !== c.provaHash) return json(403, { erro: "WRONG_PASSWORD" });
      return null;
    };
    if (metodo === "GET" && caminho === "/publico") return json(200, { turnstile: null, google: false });
    if (metodo === "GET" && caminho.startsWith("/senha-vazada/")) return json(200, { lista: vazadas.get(caminho.slice(14)) || "" });
    if (metodo === "GET" && caminho === "/conta/parametros") {
      if (s.parametros) return json(200, s.parametros);
      const a = contas.get(u.searchParams.get("email"));
      return json(200, a ? { sal: a.sal, iteracoes: a.iteracoes, kdf: a.kdf } : { sal: b64(new Uint8Array(16).fill(7)), iteracoes: 600000, kdf: "argon2id-1" });
    }
    if (metodo === "POST" && caminho === "/conta") {
      if (contas.has(corpo.email)) return json(409, { erro: "EMAIL_IN_USE" });
      contas.set(corpo.email, { nome: corpo.nome, sal: corpo.sal, iteracoes: corpo.iteracoes, kdf: corpo.kdf, provaHash: sha256(corpo.prova), doc: null, historico: [] });
      s.logado = corpo.email; novoEnvelope();
      return json(200, sessao(contas.get(corpo.email), corpo.email));
    }
    if (metodo === "POST" && caminho === "/sessao") {
      const a = contas.get(corpo.email);
      if (!a || sha256(corpo.prova) !== a.provaHash) return json(401, { erro: "INVALID_CREDENTIALS" });
      s.logado = corpo.email; novoEnvelope();
      return json(200, sessao(a, corpo.email));
    }
    if (metodo === "GET" && caminho === "/sessao") return c ? json(200, sessao(c, s.logado)) : new Response(null, { status: 204 });
    if (metodo === "DELETE" && caminho === "/sessao") { s.logado = null; s.envelope = null; return new Response(null, { status: 204 }); }
    // "Esqueci minha senha" (sem sessão): o link vale enquanto a senha for a mesma
    const chaveCustodia = (email, nonce) => createHmac("sha256", "segredo-falso").update("zozo/custodia/v1|" + email + "|" + nonce).digest("base64");
    if (metodo === "POST" && caminho === "/recuperacao/pedir") {
      if (contas.has(corpo.email)) { s.ultimoToken = "T" + randomUUID().replace(/-/g, ""); s.tokens = Object.assign(s.tokens || {}, { [s.ultimoToken]: { email: corpo.email, prova: contas.get(corpo.email).provaHash } }); }
      return json(202, { ok: true });
    }
    const tok = corpo && s.tokens && s.tokens[corpo.token];
    const contaTok = tok && contas.get(tok.email);
    if (caminho.startsWith("/recuperacao/") && (!contaTok || contaTok.provaHash !== tok.prova || tok.usado)) return json(400, { erro: "TOKEN_INVALID" });
    if (metodo === "POST" && caminho === "/recuperacao/abrir") {
      if (contaTok.codigo2fa && corpo.codigo === undefined) return json(401, { erro: "CODE_REQUIRED" });
      if (contaTok.codigo2fa && corpo.codigo !== contaTok.codigo2fa) return json(401, { erro: "CODE_INVALID" });
      tok.aberto = true;
      tok.passe = "P" + randomUUID().replace(/-/g, "");          // cada "abrir" troca o passe
      const cu = !contaTok.avancada && contaTok.custodia && contaTok.custodia.prova === contaTok.provaHash ? contaTok.custodia : null;
      return json(200, { email: tok.email, passe: tok.passe, avancada: !!contaTok.avancada, versao: contaTok.doc ? contaTok.doc.versao : 0,
        custodia: cu ? { nonce: cu.nonce, chave: cu.chave, r: chaveCustodia(tok.email, cu.nonce) } : null,
        documento: cu ? contaTok.doc : null, historico: cu ? contaTok.historico.slice().reverse() : [] });
    }
    if (caminho.startsWith("/recuperacao/") && (!tok.aberto || corpo.passe !== tok.passe)) return json(400, { erro: "TOKEN_INVALID" });
    if (metodo === "PUT" && caminho === "/recuperacao/historico") {
      contaTok.etapas = (contaTok.etapas || []).filter((x) => x.sal === corpo.sal && x.versao !== corpo.versao).concat([corpo]);
      return json(200, { ok: true });
    }
    if (metodo === "PUT" && caminho === "/recuperacao/concluir") {
      if (corpo.versaoAnterior !== (contaTok.doc ? contaTok.doc.versao : 0)) return json(409, { erro: "DATA_CHANGED" });
      const todas = corpo.modo === "manter"
        ? corpo.historico.concat((contaTok.etapas || []).filter((x) => x.sal === corpo.sal).map((x) => ({ versao: x.versao, conteudo: x.conteudo }))) : [];
      tok.usado = true;
      Object.assign(contaTok, { sal: corpo.sal, kdf: "argon2id-1", iteracoes: 600000, provaHash: sha256(corpo.prova), custodia: null, etapas: [],
        doc: { versao: corpo.versaoAnterior + 1, conteudo: corpo.conteudo }, historico: todas.sort((a, b) => a.versao - b.versao) });
      s.logado = null;
      return json(200, { ok: true });
    }
    const recusa = comProva();
    if (recusa) return recusa;
    if (metodo === "GET" && caminho === "/documento") return c.doc ? json(200, c.doc) : json(404, { erro: "NOT_FOUND" });
    if (metodo === "GET" && caminho === "/documento/versao") return json(200, { versao: c.doc ? c.doc.versao : 0 });
    if (metodo === "GET" && caminho === "/historico") return json(200, { versoes: c.historico.slice().reverse() });
    if (metodo === "PUT" && caminho === "/documento") {
      if (corpo.versaoAnterior !== (c.doc ? c.doc.versao : 0)) return json(409, { erro: "DATA_CHANGED" });
      if (c.doc) c.historico.push(c.doc);
      c.doc = { versao: corpo.versaoAnterior + 1, conteudo: corpo.conteudo };
      return json(200, { versao: c.doc.versao });
    }
    if (metodo === "PUT" && caminho === "/conta/kdf/historico") {          // migração em etapas: uma cópia por pedido
      if ((c.kdf || "pbkdf2") !== "pbkdf2") return json(409, { erro: "KDF_CURRENT" });
      if (!c.historico.some((x) => x.versao === corpo.versao)) return json(400, { erro: "INVALID_REQUEST" });
      c.etapas = (c.etapas || []).filter((x) => x.sal === corpo.sal && x.versao !== corpo.versao).concat([corpo]);
      return json(200, { ok: true });
    }
    if (metodo === "PUT" && caminho === "/conta/kdf") {
      if ((c.kdf || "pbkdf2") !== "pbkdf2") return json(409, { erro: "KDF_CURRENT" });
      if (corpo.kdf !== "argon2id-1" || !Array.isArray(corpo.historico)) return json(400, { erro: "INVALID_REQUEST" });
      if (corpo.versaoAnterior !== (c.doc ? c.doc.versao : 0)) return json(409, { erro: "DATA_CHANGED" });
      const existentes = new Set(c.historico.map((x) => x.versao));
      if (corpo.historico.some((x) => !existentes.has(x.versao))) return json(400, { erro: "INVALID_REQUEST" });
      // como o servidor: as cópias junto + as das etapas (do mesmo sal) precisam cobrir o histórico inteiro
      const todas = corpo.historico.concat((c.etapas || []).filter((x) => x.sal === corpo.sal).map((x) => ({ versao: x.versao, conteudo: x.conteudo })));
      if (todas.length !== existentes.size || new Set(todas.map((x) => x.versao)).size !== existentes.size) return json(409, { erro: "DATA_CHANGED" });
      Object.assign(c, { sal: corpo.sal, kdf: "argon2id-1", iteracoes: 600000, provaHash: sha256(corpo.prova),
        doc: { versao: corpo.versaoAnterior + 1, conteudo: corpo.conteudo }, historico: todas.sort((a, b) => a.versao - b.versao), etapas: [] });
      return json(200, { versao: c.doc.versao });
    }
    if (metodo === "POST" && caminho === "/custodia/chave") {
      if (c.avancada) return json(200, { avancada: true });
      if (c.custodia && c.custodia.prova === c.provaHash) return json(200, { atual: true });
      const nonce = b64(webcrypto.getRandomValues(new Uint8Array(16)));
      return json(200, { nonce, r: chaveCustodia(s.logado, nonce) });
    }
    if (metodo === "PUT" && caminho === "/custodia") {
      if (s.custodiaFalha) return json(503, { erro: "UNAVAILABLE" });
      if (c.avancada) return json(409, { erro: "DATA_CHANGED" });
      c.custodia = { nonce: corpo.nonce, chave: corpo.chave, prova: c.provaHash };
      return json(200, { ok: true });
    }
    if (metodo === "GET" && caminho === "/custodia") return json(200, { avancada: !!c.avancada, ativa: !!(c.custodia && c.custodia.prova === c.provaHash) });
    if (metodo === "DELETE" && caminho === "/conta") {
      const falta = comProva(); if (falta) return falta;
      if (!corpo || corpo.confirmacao !== "EXCLUIR CONTA") return json(400, { erro: "CONFIRMATION_REQUIRED" });
      contas.delete(s.logado); s.logado = null; s.envelope = null;
      return new Response(null, { status: 204 });
    }
    // troca de chave (senha nova ou proteção avançada), como o servidor: o histórico passa a ser o recifrado (junto + etapas
    // do mesmo sal); o que não veio some
    const trocarChave = (extra) => {
      if (corpo.versaoAnterior !== (c.doc ? c.doc.versao : 0)) return json(409, { erro: "DATA_CHANGED" });
      const existentes = new Set(c.historico.map((x) => x.versao));
      const todas = (corpo.historico || []).concat((c.etapas || []).filter((x) => x.sal === corpo.sal).map((x) => ({ versao: x.versao, conteudo: x.conteudo })));
      if (todas.some((x) => !existentes.has(x.versao))) return json(400, { erro: "INVALID_REQUEST" });
      Object.assign(c, { sal: corpo.sal, kdf: "argon2id-1", iteracoes: corpo.iteracoes || 600000, provaHash: sha256(corpo.prova), custodia: null, etapas: [],
        doc: { versao: corpo.versaoAnterior + 1, conteudo: corpo.conteudo }, historico: todas.sort((a, b) => a.versao - b.versao) }, extra);
      return null;
    };
    if (metodo === "PUT" && caminho === "/conta/chave/historico") {
      if (!c.historico.some((x) => x.versao === corpo.versao)) return json(400, { erro: "INVALID_REQUEST" });
      c.etapas = (c.etapas || []).filter((x) => x.sal === corpo.sal && x.versao !== corpo.versao).concat([corpo]);
      return json(200, { ok: true });
    }
    if (metodo === "PUT" && caminho === "/conta/protecao") {
      if (corpo.avancada !== true) { c.avancada = false; return json(200, { avancada: false }); }
      // ligar sem trocar a chave é recusado (auditoria de segurança 03/11, A1)
      if (!corpo.sal || !corpo.prova || sha256(corpo.prova) === c.provaHash) return json(400, { erro: "INVALID_REQUEST" });
      const r = trocarChave({ avancada: true });
      return r || json(200, { avancada: true, versao: c.doc.versao });
    }
    if (metodo === "PUT" && caminho === "/conta/senha") {
      const r = trocarChave({});
      return r || json(200, { versao: c.doc.versao });
    }
    return json(404, { erro: "NOT_FOUND" });
  };
  return s;
}

/** Conta sem a cópia da chave (recuperação) nem etapas de migração: o que a migração adiada não pode mudar */
const semCopia = (c) => { const x = structuredClone(c); delete x.custodia; delete x.etapas; return x; };

/** Cadastra uma conta nova (Argon2id) e devolve o host já com a sessão aberta */
async function cadastrar(srv, email, senha, armazenamento) {
  const h = carregarHost({ fetch: srv.fetch, armazenamento });
  const r = await h.chamar("registerUser", { email, senha, nomeUsuario: "Teste" });
  assert.equal(r.authenticated, true);
  return h;
}

test("cadastro e documento: o servidor só recebe dados cifrados; nunca a senha nem o conteúdo", async () => {
  const srv = servidorFalso();
  const senha = novaSenha();
  const h = await cadastrar(srv, "  Ana@Exemplo.TEST ", senha);
  const conta = srv.contas.get("ana@exemplo.test");
  assert.ok(conta, "e-mail normalizado (minúsculas, sem espaços)");
  assert.equal(conta.kdf, "argon2id-1");
  const documento = { lancamentos: [{ descricao: "Supermercado-Segredo-123", valor: 42.5 }] };
  await h.chamar("saveUserData", { documento });
  assert.equal(conta.doc.versao, 1);
  const lido = await h.chamar("loadUserData");
  assert.deepEqual(lido.documento, documento);
  assert.equal(lido.aviso, null);
  for (const p of srv.pedidos) {
    const tudo = p.caminho + p.corpo + p.prova;
    assert.ok(!tudo.includes(senha), "a senha não sai do navegador (" + p.caminho + ")");
    assert.ok(!tudo.includes("Supermercado-Segredo"), "o conteúdo não sai legível (" + p.caminho + ")");
  }
  // neste navegador, só a chave cifrada com o envelope da sessão (nada legível)
  const guardado = h.armazenamento.get("zozo.sessao");
  assert.deepEqual(Object.keys(JSON.parse(guardado)).sort(), ["c", "e", "iv"]);
  assert.ok(![...h.armazenamento.values()].some((v) => v.includes(senha) || v.includes("Supermercado")));
});

test("derivações fixas: Argon2id e PBKDF2 → HKDF (zozo/prova/v2, zozo/dados/v2) e formato do documento", async () => {
  const srv = servidorFalso();
  // conta nova (Argon2id): a prova enviada e o documento conferem com a referência
  const senha = novaSenha();
  const h = await cadastrar(srv, "nova@exemplo.test", senha);
  const nova = srv.contas.get("nova@exemplo.test");
  const ref = await derivarRef(senha, Buffer.from(nova.sal, "base64"), "argon2id-1");
  assert.equal(sha256(ref.prova), nova.provaHash);
  assert.equal(Buffer.from(nova.sal, "base64").length, 16);
  await h.chamar("saveUserData", { documento: { ok: "argon" } });
  assert.deepEqual(await abrirRef(ref.dados, "nova@exemplo.test", 1, nova.doc.conteudo), { ok: "argon" });

  // conta antiga (PBKDF2-SHA256, 600.000 iterações): a senha entra (prova PBKDF2 → HKDF), o documento gravado com a chave
  // antiga abre, e a conta passa para Argon2id (o documento novo abre com a derivação Argon2id do sal novo)
  const senhaAntiga = novaSenha();
  const sal = new Uint8Array(16).map((_, i) => i * 7);
  const refAntiga = await derivarRef(senhaAntiga, sal, "pbkdf2", 600000);
  srv.contas.set("antiga@exemplo.test", { nome: "Antiga", sal: b64(sal), iteracoes: 600000, kdf: "pbkdf2", provaHash: sha256(refAntiga.prova),
    doc: { versao: 1, conteudo: await cifrarRef(refAntiga.dados, "antiga@exemplo.test", 1, { ok: "pbkdf2" }) }, historico: [] });
  const h2 = carregarHost({ fetch: srv.fetch });
  await h2.chamar("login", { email: "antiga@exemplo.test", senha: senhaAntiga });
  const antiga = srv.contas.get("antiga@exemplo.test");
  assert.equal(antiga.kdf, "argon2id-1");
  const refMigrada = await derivarRef(senhaAntiga, Buffer.from(antiga.sal, "base64"), "argon2id-1");
  assert.equal(sha256(refMigrada.prova), antiga.provaHash);
  assert.deepEqual(await abrirRef(refMigrada.dados, "antiga@exemplo.test", 2, antiga.doc.conteudo), { ok: "pbkdf2" });
});

/* ---------------- conta antiga (PBKDF2) → Argon2id no login ---------------- */
async function contaAntiga(srv, email, senha, { versoes = 3, estragada = null } = {}) {
  const sal = webcrypto.getRandomValues(new Uint8Array(16));
  const ref = await derivarRef(senha, sal, "pbkdf2", 600000);
  const historico = [];
  for (let v = 1; v < versoes; v++) {
    let conteudo = await cifrarRef(ref.dados, email, v, { versao: v, texto: "Supermercado-Segredo-" + v });
    if (v === estragada) { const b = Buffer.from(conteudo, "base64"); b[b.length - 3] ^= 1; conteudo = b.toString("base64"); }
    historico.push({ versao: v, conteudo });
  }
  const doc = { versao: versoes, conteudo: await cifrarRef(ref.dados, email, versoes, { versao: versoes, texto: "Supermercado-Segredo-atual" }) };
  srv.contas.set(email, { nome: "Antiga", sal: b64(sal), iteracoes: 600000, kdf: "pbkdf2", provaHash: sha256(ref.prova), doc, historico });
  return ref;
}

test("conta antiga: o login migra para Argon2id; documento e histórico continuam abrindo; nada sai legível", async () => {
  const srv = servidorFalso(), email = "legado@exemplo.test", senha = novaSenha();
  const antiga = await contaAntiga(srv, email, senha, { versoes: 4 });
  const h = carregarHost({ fetch: srv.fetch });
  await h.chamar("login", { email, senha });
  const c = srv.contas.get(email);
  assert.equal(c.kdf, "argon2id-1");
  assert.equal(Buffer.from(c.sal, "base64").length, 16);
  const nova = await derivarRef(senha, Buffer.from(c.sal, "base64"), "argon2id-1");
  assert.equal(sha256(nova.prova), c.provaHash);
  assert.notEqual(sha256(antiga.prova), c.provaHash);                                // a prova antiga não vale mais
  // documento atual (versão nova) e histórico inteiro recifrados com a chave Argon2id (nenhuma cópia fica de fora)
  assert.deepEqual(await abrirRef(nova.dados, email, 5, c.doc.conteudo), { versao: 4, texto: "Supermercado-Segredo-atual" });
  assert.deepEqual(c.historico.map((x) => x.versao), [1, 2, 3]);
  for (const v of c.historico) assert.deepEqual(await abrirRef(nova.dados, email, v.versao, v.conteudo), { versao: v.versao, texto: "Supermercado-Segredo-" + v.versao });
  // a sessão segue com a chave nova: lê e grava sem pedir a senha de novo
  assert.deepEqual((await h.chamar("loadUserData")).documento, { versao: 4, texto: "Supermercado-Segredo-atual" });
  await h.chamar("saveUserData", { documento: { depois: true } });
  assert.deepEqual(await abrirRef(nova.dados, email, 6, c.doc.conteudo), { depois: true });
  // recarga: a chave guardada neste navegador é a nova
  const recarga = carregarHost({ fetch: srv.fetch, armazenamento: h.armazenamento });
  assert.equal((await recarga.chamar("getSession")).authenticated, true);
  assert.deepEqual((await recarga.chamar("loadUserData")).documento, { depois: true });
  for (const p of srv.pedidos) {
    const tudo = p.caminho + p.corpo + p.prova;
    assert.ok(!tudo.includes(senha) && !tudo.includes("Supermercado-Segredo"), "nada legível sai do navegador (" + p.caminho + ")");
  }
  // o próximo login já é Argon2id: não migra de novo
  const outra = carregarHost({ fetch: srv.fetch });
  const antes = srv.pedidos.length;
  await outra.chamar("login", { email, senha });
  assert.ok(!srv.pedidos.slice(antes).some((p) => p.caminho === "/api/conta/kdf"));
});

test("conta antiga: se a migração falhar, o login entra assim mesmo e tenta de novo no próximo", async () => {
  const srv = servidorFalso(), email = "legado2@exemplo.test", senha = novaSenha();
  await contaAntiga(srv, email, senha);
  srv.resposta = (metodo, caminho) => (caminho === "/api/conta/kdf" ? new Response(JSON.stringify({ erro: "X" }), { status: 500, headers: { "content-type": "application/json" } }) : null);
  const h = carregarHost({ fetch: srv.fetch });
  assert.equal((await h.chamar("login", { email, senha })).authenticated, true);
  assert.equal(srv.contas.get(email).kdf, "pbkdf2");                                  // nada mudou no servidor
  assert.deepEqual((await h.chamar("loadUserData")).documento, { versao: 3, texto: "Supermercado-Segredo-atual" });
  srv.resposta = null;
  await h.chamar("logout");
  await carregarHost({ fetch: srv.fetch }).chamar("login", { email, senha });
  assert.equal(srv.contas.get(email).kdf, "argon2id-1");                              // migrou no login seguinte
});

test("conta antiga com conflito (outro dispositivo gravou): não migra nem sobrescreve", async () => {
  const srv = servidorFalso(), email = "legado3@exemplo.test", senha = novaSenha();
  await contaAntiga(srv, email, senha);
  const c = srv.contas.get(email);
  // entre a leitura e a migração, outro dispositivo grava (o servidor responde 409)
  srv.resposta = (metodo, caminho) => {
    if (caminho === "/api/conta/kdf") c.doc = { versao: c.doc.versao + 1, conteudo: c.doc.conteudo };
    return null;
  };
  const h = carregarHost({ fetch: srv.fetch });
  assert.equal((await h.chamar("login", { email, senha })).authenticated, true);
  assert.equal(c.kdf, "pbkdf2");
  assert.equal(c.doc.versao, 4);
});

test("login: senha errada é recusada sem abrir sessão; a certa abre e lê o documento", async () => {
  const srv = servidorFalso();
  const senha = novaSenha();
  const h = await cadastrar(srv, "bia@exemplo.test", senha);
  await h.chamar("saveUserData", { documento: { n: 1 } });
  await h.chamar("logout");
  assert.equal(h.armazenamento.has("zozo.sessao"), false);
  const outro = carregarHost({ fetch: srv.fetch });
  await assert.rejects(outro.chamar("login", { email: "bia@exemplo.test", senha: senha + "x" }), codigo("INVALID_CREDENTIALS"));
  await assert.rejects(outro.chamar("loadUserData"), codigo("SESSION_EXPIRED"));
  await outro.chamar("login", { email: "BIA@exemplo.test", senha: senha.normalize("NFD") });       // mesma senha em outra forma Unicode
  assert.deepEqual((await outro.chamar("loadUserData")).documento, { n: 1 });
});

test("parâmetros fracos ou desconhecidos vindos do servidor são recusados antes de qualquer envio (rebaixamento)", async () => {
  const srv = servidorFalso();
  const h = carregarHost({ fetch: srv.fetch });
  const sal = b64(new Uint8Array(16).fill(1));
  for (const p of [{ sal, iteracoes: 1000, kdf: "pbkdf2" }, { sal, iteracoes: 600000.5, kdf: "pbkdf2" }, { sal, iteracoes: 20000000, kdf: "pbkdf2" },
    { sal, iteracoes: 600000, kdf: "md5" }, { sal: b64(new Uint8Array(8)), iteracoes: 600000, kdf: "argon2id-1" }, { sal: "!!!", iteracoes: 600000, kdf: "pbkdf2" },
    { sal: b64(new Uint8Array(65)), iteracoes: 600000, kdf: "pbkdf2" }, { sal, iteracoes: 1000 }]) {
    srv.parametros = p;
    await assert.rejects(h.chamar("login", { email: "x@exemplo.test", senha: novaSenha() }), codigo("STORAGE_UNAVAILABLE"), JSON.stringify(p));
  }
  assert.ok(!srv.pedidos.some((p) => p.metodo === "POST"), "nenhuma prova foi enviada");
});

test("documento adulterado: abre a cópia válida mais recente do histórico; sem nenhuma, LOAD_FAILED", async () => {
  const srv = servidorFalso();
  const h = await cadastrar(srv, "ana@exemplo.test", novaSenha());
  await h.chamar("saveUserData", { documento: { v: 1 } });
  await h.chamar("saveUserData", { documento: { v: 2 } });
  const c = srv.contas.get("ana@exemplo.test");
  const bytes = Buffer.from(c.doc.conteudo, "base64");
  bytes[bytes.length - 5] ^= 1;                                                 // um bit trocado no texto cifrado
  c.doc.conteudo = bytes.toString("base64");
  const r = await h.chamar("loadUserData");
  assert.deepEqual(r.documento, { v: 1 });
  assert.equal(r.aviso, "RESTORED_FROM_BACKUP");
  c.historico = [];
  await assert.rejects(h.chamar("loadUserData"), codigo("LOAD_FAILED"));
});

test("AAD: documento de outra versão ou de outra conta não abre", async () => {
  const srv = servidorFalso();
  const ha = await cadastrar(srv, "ana@exemplo.test", novaSenha());
  await ha.chamar("saveUserData", { documento: { dono: "ana" } });
  const a = srv.contas.get("ana@exemplo.test");
  const v1 = a.doc.conteudo;
  // o servidor tenta passar o conteúdo da versão 1 como versão 2
  a.doc = { versao: 2, conteudo: v1 };
  a.historico = [];
  await assert.rejects(ha.chamar("loadUserData"), codigo("LOAD_FAILED"));
  // outra conta recebe o documento da Ana (mesma versão): não abre
  const hb = await cadastrar(srv, "bia@exemplo.test", novaSenha());
  srv.contas.get("bia@exemplo.test").doc = { versao: 1, conteudo: v1 };
  await assert.rejects(hb.chamar("loadUserData"), codigo("LOAD_FAILED"));
});

test("servidor devolve uma versão mais antiga do que a já vista neste navegador: aviso OLDER_VERSION", async () => {
  const srv = servidorFalso();
  const h = await cadastrar(srv, "ana@exemplo.test", novaSenha());
  await h.chamar("saveUserData", { documento: { v: 1 } });
  const c = srv.contas.get("ana@exemplo.test");
  const primeira = c.doc;
  await h.chamar("saveUserData", { documento: { v: 2 } });
  c.doc = primeira;                                                              // "voltou no tempo"
  const r = await h.chamar("loadUserData");
  assert.deepEqual(r.documento, { v: 1 });
  assert.equal(r.aviso, "OLDER_VERSION");
});

test("documento sumido depois de já ter sido visto: sem backup, abre vazio e só para leitura", async () => {
  const srv = servidorFalso();
  const h = await cadastrar(srv, "ana@exemplo.test", novaSenha());
  await h.chamar("saveUserData", { documento: { v: 1 } });
  await h.chamar("loadUserData");
  const c = srv.contas.get("ana@exemplo.test");
  c.doc = null; c.historico = [];
  assert.deepEqual(await h.chamar("loadUserData"), { documento: null, aviso: "DOCUMENT_MISSING", somenteLeitura: true });
});

test("outro dispositivo gravou depois da leitura: DATA_CHANGED (nada é sobrescrito)", async () => {
  const srv = servidorFalso();
  const h = await cadastrar(srv, "ana@exemplo.test", novaSenha());
  await h.chamar("saveUserData", { documento: { v: 1 } });
  const c = srv.contas.get("ana@exemplo.test");
  c.doc = { versao: 2, conteudo: c.doc.conteudo };                              // gravação de outro dispositivo
  assert.deepEqual(await h.chamar("verificarAtualizacao"), { mudou: true, versao: 2 });
  await assert.rejects(h.chamar("saveUserData", { documento: { v: "meu" } }), codigo("DATA_CHANGED"));
  assert.equal(c.doc.versao, 2);
});

test("recarregar a página: a chave guardada só abre com o envelope desta sessão", async () => {
  const srv = servidorFalso();
  const armazenamento = new Map();
  const h = await cadastrar(srv, "ana@exemplo.test", novaSenha(), armazenamento);
  await h.chamar("saveUserData", { documento: { v: 1 } });
  // recarga: novo host, mesmo navegador e mesma sessão → entra sem a senha
  const recarga = carregarHost({ fetch: srv.fetch, armazenamento });
  assert.equal((await recarga.chamar("getSession")).authenticated, true);
  assert.deepEqual((await recarga.chamar("loadUserData")).documento, { v: 1 });
  // envelope de outra sessão (ex.: entrou de novo em outro lugar): a chave guardada vira lixo e é apagada
  srv.envelope = b64(webcrypto.getRandomValues(new Uint8Array(32)));
  const outra = carregarHost({ fetch: srv.fetch, armazenamento });
  const r = await outra.chamar("getSession");
  assert.equal(r.authenticated, false);
  assert.equal(armazenamento.has("zozo.sessao"), false);
  assert.ok(srv.pedidos.some((p) => p.metodo === "DELETE" && p.caminho === "/api/sessao"), "a sessão é encerrada no servidor");
});

test("prova recusada no meio da sessão (senha trocada em outro dispositivo): sessão encerrada com aviso", async () => {
  const srv = servidorFalso();
  const h = await cadastrar(srv, "ana@exemplo.test", novaSenha());
  srv.contas.get("ana@exemplo.test").provaHash = sha256("outra");
  await assert.rejects(h.chamar("loadUserData"), codigo("SESSION_EXPIRED"));
  const ev = h.eventos.find((e) => e.type === "zozo:sessao-expirada");
  assert.equal(ev && ev.detail.codigo, "SESSION_EXPIRED");
  await assert.rejects(h.chamar("saveUserData", { documento: {} }), codigo("SESSION_EXPIRED"));
});

test("trocar a senha: documento recifrado; a senha antiga deixa de entrar", async () => {
  const srv = servidorFalso();
  const antiga = novaSenha(), nova = novaSenha();
  const h = await cadastrar(srv, "ana@exemplo.test", antiga);
  await h.chamar("saveUserData", { documento: { v: "antes da troca" } });
  await assert.rejects(h.chamar("changePassword", { senhaAtual: antiga, novaSenha: "curta" }), codigo("WEAK_PASSWORD"));
  await h.chamar("changePassword", { senhaAtual: antiga, novaSenha: nova });
  assert.deepEqual((await h.chamar("loadUserData")).documento, { v: "antes da troca" });
  const outro = carregarHost({ fetch: srv.fetch });
  await assert.rejects(outro.chamar("login", { email: "ana@exemplo.test", senha: antiga }), codigo("INVALID_CREDENTIALS"));
  await outro.chamar("login", { email: "ana@exemplo.test", senha: nova });
  assert.deepEqual((await outro.chamar("loadUserData")).documento, { v: "antes da troca" });
});

test("cadastro: senha curta, longa ou vazada é recusada sem criar a conta; só 5 caracteres do hash saem", async () => {
  const srv = servidorFalso();
  const h = carregarHost({ fetch: srv.fetch });
  for (const senha of ["1234567", "x".repeat(257), 12345678, null]) {
    await assert.rejects(h.chamar("registerUser", { email: "ana@exemplo.test", senha, nomeUsuario: "Ana" }), codigo("WEAK_PASSWORD"));
  }
  assert.equal(srv.pedidos.length, 0);
  const vazada = novaSenha();
  const sha1 = createHash("sha1").update(vazada).digest("hex").toUpperCase();
  srv.vazadas.set(sha1.slice(0, 5), "0000000000000000000000000000000000A:1\n" + sha1.slice(5) + ":42");
  await assert.rejects(h.chamar("registerUser", { email: "ana@exemplo.test", senha: vazada, nomeUsuario: "Ana" }), codigo("PASSWORD_BREACHED"));
  const consulta = srv.pedidos.find((p) => p.caminho.startsWith("/api/senha-vazada/"));
  assert.match(consulta.caminho, /^\/api\/senha-vazada\/[0-9A-F]{5}$/);
  assert.ok(!srv.pedidos.some((p) => p.caminho === "/api/conta"));
  await assert.rejects(h.chamar("registerUser", { email: "ana@exemplo.test", senha: novaSenha(), nomeUsuario: "\u0000‮  " }), codigo("REGISTER_FAILED"));
});

test("cadastro: nome sem caracteres de controle nem de direção do texto", async () => {
  const srv = servidorFalso();
  const h = carregarHost({ fetch: srv.fetch });
  await h.chamar("registerUser", { email: "ana@exemplo.test", senha: novaSenha(), nomeUsuario: " ‮Ana\u0007 Maria​ " });
  assert.equal(srv.contas.get("ana@exemplo.test").nome, "Ana Maria");
});

test("recursos da conta: só o valor booleano true libera", async () => {
  const srv = servidorFalso();
  const senha = novaSenha();
  await cadastrar(srv, "ana@exemplo.test", senha);
  srv.contas.get("ana@exemplo.test").recursos = { perfis: "true", boleto: 1, pix: true, cambio: { sim: true }, faturaDia11: "true" };
  const h = carregarHost({ fetch: srv.fetch });
  const r = await h.chamar("login", { email: "ana@exemplo.test", senha });
  assert.deepEqual(r.user.recursos, { perfis: false, boleto: false, pix: true, cambio: false, faturaDia11: false });
});

test("conta de demonstração: nada é gravado no servidor e ações de conta são recusadas", async () => {
  const srv = servidorFalso();
  const senha = novaSenha();
  await cadastrar(srv, "demo@exemplo.test", senha);
  srv.contas.get("demo@exemplo.test").demo = true;
  const h = carregarHost({ fetch: srv.fetch });
  await h.chamar("login", { email: "demo@exemplo.test", senha });
  const antes = srv.pedidos.length;
  assert.deepEqual(await h.chamar("saveUserData", { documento: { x: 1 } }), { salvo: true });
  assert.deepEqual(await h.chamar("verificarAtualizacao"), { mudou: false });
  assert.equal(srv.pedidos.length, antes);
  for (const acao of ["changePassword", "updateUser", "wipeUserData", "deleteUser", "iniciar2FA"]) {
    await assert.rejects(h.chamar(acao, { senha, senhaAtual: senha, novaSenha: novaSenha(), nomeUsuario: "X" }), codigo("DEMO_READ_ONLY"), acao);
  }
});

test("excluir a conta: a frase EXCLUIR CONTA (não a senha), a prova da sessão e o código do 2FA", async () => {
  const srv = servidorFalso();
  const h = await cadastrar(srv, "ana@exemplo.test", novaSenha());
  const antes = srv.pedidos.length;
  for (const confirmacao of [undefined, "", "excluir", "EXCLUIR"]) {
    await assert.rejects(h.chamar("deleteUser", { confirmacao }), codigo("CONFIRMATION_REQUIRED"), String(confirmacao));
  }
  assert.equal(srv.pedidos.length, antes, "sem a frase, nada sai do navegador");
  assert.deepEqual(await h.chamar("deleteUser", { confirmacao: "EXCLUIR CONTA", codigo: "123456" }), { excluido: true });
  const novos = srv.pedidos.slice(antes);
  const p = novos.find((x) => x.metodo === "DELETE" && x.caminho === "/api/conta");
  assert.deepEqual(JSON.parse(p.corpo), { confirmacao: "EXCLUIR CONTA", codigo: "123456" });
  assert.ok(p.prova, "prova da sessão");
  assert.ok(!novos.some((x) => x.caminho.startsWith("/api/conta/parametros")), "a senha não é pedida nem derivada");
  assert.equal(srv.contas.has("ana@exemplo.test"), false);
});

test("trocar a senha e desligar a proteção avançada levam o código do 2FA; ligar não leva", async () => {
  const srv = servidorFalso();
  const senha = novaSenha(), nova = novaSenha();
  const h = await cadastrar(srv, "ana@exemplo.test", senha);
  const corpoDe = (metodo, caminho) => JSON.parse(srv.pedidos.filter((x) => x.metodo === metodo && x.caminho === caminho).at(-1).corpo);
  await h.chamar("changePassword", { senhaAtual: senha, novaSenha: nova, codigo: "654321" });
  assert.equal(corpoDe("PUT", "/api/conta/senha").codigo, "654321");
  await h.chamar("setProtecao", { avancada: true, senha: nova, codigo: "111111" });
  assert.equal("codigo" in corpoDe("PUT", "/api/conta/protecao"), false);
  await h.chamar("setProtecao", { avancada: false, senha: nova, codigo: "222222" });
  assert.equal(corpoDe("PUT", "/api/conta/protecao").codigo, "222222");
});

test("códigos de backup: só o formato certo chega à tela; gerar novos leva o código atual e a prova", async () => {
  const srv = servidorFalso();
  const h = await cadastrar(srv, "ana@exemplo.test", novaSenha());
  const resposta = (corpo) => new Response(JSON.stringify(corpo), { status: 200, headers: { "content-type": "application/json" } });
  const bons = ["ABCDE-12345", "0Z9Y8-XW7V6"];
  srv.resposta = (metodo, caminho) => {
    if (caminho === "/api/2fa/confirmar") return resposta({ doisFatores: true, codigosBackup: [...bons, "<img src=x>", 12345, "abcde-12345", "ILOUU-00000"] });
    if (metodo === "GET" && caminho === "/api/2fa/codigos") return resposta({ restantes: 7 });
    if (metodo === "POST" && caminho === "/api/2fa/codigos") return resposta({ codigosBackup: bons });
    return null;
  };
  const ativado = await h.chamar("confirmar2FA", { codigo: "123456" });
  assert.deepEqual(ativado.codigosBackup, bons);                     // nada fora do formato vira texto na tela
  assert.equal(ativado.user.doisFatores, true);
  assert.deepEqual(await h.chamar("statusCodigosBackup"), { restantes: 7 });
  assert.deepEqual(await h.chamar("gerarCodigosBackup", { codigo: "ABCDE-12345" }), { codigosBackup: bons });
  const pedido = srv.pedidos.findLast((p) => p.metodo === "POST" && p.caminho === "/api/2fa/codigos");
  assert.deepEqual(JSON.parse(pedido.corpo), { codigo: "ABCDE-12345" });
  assert.ok(pedido.prova, "vai com a prova da senha");
  // resposta sem nenhum código válido: erro, nunca uma lista vazia como se tivesse dado certo
  srv.resposta = (metodo, caminho) => (caminho === "/api/2fa/codigos" ? resposta({ codigosBackup: ["x"], restantes: 99 }) : null);
  await assert.rejects(h.chamar("gerarCodigosBackup", { codigo: "123456" }), codigo("OPERATION_FAILED"));
  assert.deepEqual(await h.chamar("statusCodigosBackup"), { restantes: 0 });
});

test("ação desconhecida ou herdada de Object: NOT_IMPLEMENTED", async () => {
  const h = carregarHost({ fetch: servidorFalso().fetch });
  for (const action of ["naoExiste", "constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
    const r = await h.host.handle({ action, requestId: "x" });
    assert.equal(r.success, false, action);
    assert.equal(r.error.code, "NOT_IMPLEMENTED", action);
    assert.equal(r.requestId, "x");
  }
});

test("link do e-mail: token malformado nem sai do navegador; o válido só é conferido (sem prova nem senha)", async () => {
  const srv = servidorFalso();
  const h = carregarHost({ fetch: srv.fetch });
  for (const token of ["", "curto", "a".repeat(101), "<img src=x>aaaaaaaaaaaaaaaaaaaa", 123, null]) {
    await assert.rejects(h.chamar("conferirLink", { token }), codigo("TOKEN_INVALID"), String(token));
  }
  assert.equal(srv.pedidos.length, 0);
  const token = "A".repeat(43);
  srv.resposta = (metodo, caminho) => metodo === "POST" && caminho === "/api/email/link"
    ? new Response(JSON.stringify({ email: " Ana@Exemplo.test ", ativa: false }), { status: 200, headers: { "content-type": "application/json" } }) : null;
  assert.deepEqual(await h.chamar("conferirLink", { token }), { email: "ana@exemplo.test", ativa: false });
  assert.deepEqual(JSON.parse(srv.pedidos[0].corpo), { token });
  assert.equal(srv.pedidos[0].prova, "");
  srv.resposta = () => new Response(JSON.stringify({ erro: "TOKEN_INVALID" }), { status: 400, headers: { "content-type": "application/json" } });
  await assert.rejects(h.chamar("conferirLink", { token }), codigo("TOKEN_INVALID"));
});

/* ---------------- recuperação de senha ---------------- */
async function abrirCopia(srv, email) {
  const cu = srv.contas.get(email).custodia;
  const r = createHmac("sha256", "segredo-falso").update("zozo/custodia/v1|" + email + "|" + cu.nonce).digest();
  const tudo = Buffer.from(cu.chave, "base64");
  const k = await subtle.importKey("raw", r, "AES-GCM", false, ["decrypt"]);
  return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: tudo.subarray(0, 12), additionalData: enc.encode("zozo|custodia|v1|" + email + "|" + cu.nonce) }, k, tudo.subarray(12)));
}

test("cadastro guarda a cópia da chave trancada; o servidor nunca recebe a chave aberta", async () => {
  const srv = servidorFalso(), email = "copia@exemplo.test", senha = novaSenha();
  await cadastrar(srv, email, senha);
  const c = srv.contas.get(email);
  assert.ok(c.custodia, "cópia guardada");
  const ref = await derivarRef(senha, Buffer.from(c.sal, "base64"), "argon2id-1");
  const aberta = await abrirCopia(srv, email);
  assert.equal(b64(aberta), b64(ref.dados));                                         // é a chave dos dados
  for (const p of srv.pedidos) assert.ok(!p.corpo.includes(b64(ref.dados)), "a chave aberta não sai do navegador");
});

test("esqueci a senha: link + senha nova; o login com a senha nova abre os mesmos dados e o histórico", async () => {
  const srv = servidorFalso(), email = "esqueci@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  for (let i = 1; i <= 3; i++) {
    await h.chamar("loadUserData");
    await h.chamar("saveUserData", { documento: { texto: "Mercado-" + i } });
  }
  await h.chamar("logout");
  const outro = carregarHost({ fetch: srv.fetch });
  await outro.chamar("pedirRecuperacao", { email });
  await assert.rejects(outro.chamar("abrirRecuperacao", { token: "inventado-123456789012345" }), codigo("TOKEN_INVALID"));
  assert.deepEqual(await outro.chamar("abrirRecuperacao", { token: srv.ultimoToken }), { email, manter: true, motivo: null, restaurada: null, descartadas: 0 });
  const nova = novaSenha();
  assert.deepEqual(await outro.chamar("concluirRecuperacao", { senha: nova }), { email, recomecou: false });
  await assert.rejects(outro.chamar("concluirRecuperacao", { senha: nova }), codigo("TOKEN_INVALID"));   // não repete
  await assert.rejects(carregarHost({ fetch: srv.fetch }).chamar("login", { email, senha }), codigo("INVALID_CREDENTIALS"));
  const depois = carregarHost({ fetch: srv.fetch });
  await depois.chamar("login", { email, senha: nova });
  assert.deepEqual((await depois.chamar("loadUserData")).documento, { texto: "Mercado-3" });
  const c = srv.contas.get(email);
  const ref = await derivarRef(nova, Buffer.from(c.sal, "base64"), "argon2id-1");
  assert.deepEqual(c.historico.map((x) => x.versao), [1, 2]);
  for (const v of c.historico) assert.deepEqual(await abrirRef(ref.dados, email, v.versao, v.conteudo), { texto: "Mercado-" + v.versao });
  assert.equal(b64(await abrirCopia(srv, email)), b64(ref.dados));                   // a cópia nova foi guardada no login
});

test("proteção avançada: sem cópia da chave; recomeçar vazia só com confirmação", async () => {
  const srv = servidorFalso(), email = "avancada@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  await h.chamar("loadUserData");
  await h.chamar("saveUserData", { documento: { texto: "Segredo" } });
  await assert.rejects(h.chamar("setProtecao", { avancada: true, senha: novaSenha() }), codigo("WRONG_PASSWORD"));
  assert.deepEqual(await h.chamar("setProtecao", { avancada: true, senha }), { avancada: true, recuperacao: false });
  assert.equal(srv.contas.get(email).custodia, null);
  const outro = carregarHost({ fetch: srv.fetch });
  await outro.chamar("pedirRecuperacao", { email });
  assert.deepEqual(await outro.chamar("abrirRecuperacao", { token: srv.ultimoToken }), { email, manter: false, motivo: "avancada", restaurada: null, descartadas: 0 });
  await assert.rejects(outro.chamar("concluirRecuperacao", { senha: novaSenha() }), codigo("OPERATION_FAILED"));    // sem confirmar
  const nova = novaSenha();
  assert.deepEqual(await outro.chamar("concluirRecuperacao", { senha: nova, recomecar: true }), { email, recomecou: true });
  const depois = carregarHost({ fetch: srv.fetch });
  await depois.chamar("login", { email, senha: nova });
  assert.equal((await depois.chamar("loadUserData")).documento, null);
  assert.deepEqual(await depois.chamar("setProtecao", { avancada: false, senha: nova }), { avancada: false, recuperacao: true });
});

test("proteção avançada troca a chave: a cópia antiga da custódia (num backup) não abre nada gravado depois", async () => {
  // auditoria de segurança 03/11 (A1): antes, ligar só apagava a cópia; a chave continuava a mesma
  const srv = servidorFalso(), email = "troca@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  await h.chamar("loadUserData");
  for (let i = 1; i <= 3; i++) await h.chamar("saveUserData", { documento: { texto: "antes-" + i } });
  const chaveDoBackup = await abrirCopia(srv, email);                 // o que um backup antigo + o SEGREDO revelariam
  const salAntes = srv.contas.get(email).sal;
  assert.deepEqual(await h.chamar("setProtecao", { avancada: true, senha }), { avancada: true, recuperacao: false });
  const c = srv.contas.get(email);
  assert.notEqual(c.sal, salAntes);
  assert.equal(c.custodia, null);
  // documento e histórico foram recifrados: a chave antiga não abre nenhum, a nova abre todos
  const ref = await derivarRef(senha, Buffer.from(c.sal, "base64"), "argon2id-1");
  for (const v of [c.doc, ...c.historico]) {
    await assert.rejects(abrirRef(chaveDoBackup, email, v.versao, v.conteudo));
    await abrirRef(ref.dados, email, v.versao, v.conteudo);
  }
  assert.deepEqual(c.historico.map((x) => x.versao), [1, 2]);
  // a sessão segue com a chave nova: gravar depois funciona, e a chave antiga continua sem abrir
  await h.chamar("saveUserData", { documento: { texto: "criado depois da protecao avancada" } });
  await assert.rejects(abrirRef(chaveDoBackup, email, c.doc.versao, c.doc.conteudo));
  assert.deepEqual((await h.chamar("loadUserData")).documento, { texto: "criado depois da protecao avancada" });
  // a mesma senha continua entrando (sal novo) em outro aparelho
  const outro = carregarHost({ fetch: srv.fetch });
  await outro.chamar("login", { email, senha });
  assert.deepEqual((await outro.chamar("loadUserData")).documento, { texto: "criado depois da protecao avancada" });
  // ligar sem trocar a chave (cliente antigo) é recusado
  const so = srv.pedidos.filter((p) => p.caminho === "/api/conta/protecao").pop();
  assert.ok(JSON.parse(so.corpo).sal && JSON.parse(so.corpo).prova);
});

test("proteção avançada: conexão caída depois da troca não perde a sessão (o sal novo confirma)", async () => {
  const srv = servidorFalso(), email = "trocacaiu@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  await h.chamar("loadUserData");
  await h.chamar("saveUserData", { documento: { texto: "x" } });
  srv.perder = (m, cam) => cam === "/api/conta/protecao";
  assert.deepEqual(await h.chamar("setProtecao", { avancada: true, senha }), { avancada: true, recuperacao: false });
  srv.perder = null;
  await h.chamar("saveUserData", { documento: { texto: "depois" } });                 // a sessão já usa a chave nova
  assert.deepEqual((await h.chamar("loadUserData")).documento, { texto: "depois" });
});

test("A1 (auditoria 15/12): documento sumido com histórico guardado: trocar a senha ou ligar a proteção avançada é recusado e nada muda", async () => {
  for (const comHistorico of [true, false]) {
    const srv = servidorFalso(), email = `sumiu${comHistorico ? "h" : "m"}@exemplo.test`, senha = novaSenha();
    const h = await cadastrar(srv, email, senha);
    await h.chamar("loadUserData");
    for (let i = 1; i <= 3; i++) await h.chamar("saveUserData", { documento: { v: i } });
    const c = srv.contas.get(email);
    c.doc = null;                                  // o documento some; o histórico (ou só a marca deste navegador) fica
    if (!comHistorico) c.historico = [];
    const antes = structuredClone(c);
    await assert.rejects(h.chamar("changePassword", { senhaAtual: senha, novaSenha: novaSenha() }), codigo("DOCUMENT_MISSING_LOCKED"));
    await assert.rejects(h.chamar("setProtecao", { avancada: true, senha }), codigo("DOCUMENT_MISSING_LOCKED"));
    assert.deepEqual(semCopia(c), semCopia(antes));
    assert.equal(srv.pedidos.some((p) => p.metodo === "PUT" && (p.caminho === "/api/conta/senha" || p.caminho === "/api/conta/protecao")), false);
  }
});

test("troca de senha mantém o histórico, recifrado com a chave nova (junto ou em etapas)", async () => {
  // auditoria de segurança 03/11 (A3): antes, a troca normal apagava o histórico inteiro
  for (const grande of [false, true]) {
    const srv = servidorFalso(), email = `historico${grande ? "g" : "p"}@exemplo.test`, senha = novaSenha();
    const h = await cadastrar(srv, email, senha);
    await h.chamar("loadUserData");
    // grande: dado aleatório (não comprime) em cada versão; juntas passam do limite de um pedido
    const aleatorio = new Uint8Array(grande ? 600000 : 0);
    for (let i = 0; i < aleatorio.length; i += 65536) webcrypto.getRandomValues(aleatorio.subarray(i, i + 65536));
    const texto = (i) => b64(aleatorio) + "v" + i;
    for (let i = 1; i <= 4; i++) await h.chamar("saveUserData", { documento: { texto: texto(i) } });
    const nova = novaSenha();
    await h.chamar("changePassword", { senhaAtual: senha, novaSenha: nova });
    const c = srv.contas.get(email);
    assert.deepEqual(c.historico.map((x) => x.versao), [1, 2, 3]);
    const ref = await derivarRef(nova, Buffer.from(c.sal, "base64"), "argon2id-1");
    for (const v of c.historico) assert.equal((await abrirRef(ref.dados, email, v.versao, v.conteudo)).texto.slice(-2), "v" + v.versao);
    assert.equal(srv.pedidos.some((p) => p.caminho === "/api/conta/chave/historico"), grande);
  }
});

test("recuperação com 2FA pede o código; cópia adulterada não recupera (só recomeçar)", async () => {
  const srv = servidorFalso(), email = "doisfatores@exemplo.test", senha = novaSenha();
  await cadastrar(srv, email, senha);
  const c = srv.contas.get(email);
  c.codigo2fa = "123456";
  const outro = carregarHost({ fetch: srv.fetch });
  await outro.chamar("pedirRecuperacao", { email });
  await assert.rejects(outro.chamar("abrirRecuperacao", { token: srv.ultimoToken }), codigo("CODE_REQUIRED"));
  await assert.rejects(outro.chamar("abrirRecuperacao", { token: srv.ultimoToken, codigo: "000000" }), codigo("CODE_INVALID"));
  const b = Buffer.from(c.custodia.chave, "base64"); b[20] ^= 1; c.custodia.chave = b.toString("base64");
  assert.deepEqual(await outro.chamar("abrirRecuperacao", { token: srv.ultimoToken, codigo: "123456" }),
    { email, manter: false, motivo: "copia_invalida", restaurada: null, descartadas: 0 });
});

test("recuperação: documento atual estragado volta da cópia legível mais recente do histórico", async () => {
  const srv = servidorFalso(), email = "estragado@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  for (let i = 1; i <= 3; i++) {
    await h.chamar("loadUserData");
    await h.chamar("saveUserData", { documento: { texto: "Mercado-" + i } });
  }
  await h.chamar("logout");
  const c = srv.contas.get(email);
  c.historico[1].criado_em = "2026-10-20T12:00:00.000Z";
  const estraga = (x) => { const b = Buffer.from(x.conteudo, "base64"); b[b.length - 1] ^= 1; x.conteudo = b.toString("base64"); };
  estraga(c.doc);                                             // versão 3 não abre
  estraga(c.historico[0]);                                     // versão 1 também não: fica de fora (contada)
  const outro = carregarHost({ fetch: srv.fetch });
  await outro.chamar("pedirRecuperacao", { email });
  assert.deepEqual(await outro.chamar("abrirRecuperacao", { token: srv.ultimoToken }),
    { email, manter: true, motivo: null, restaurada: { versao: 2, quando: "2026-10-20T12:00:00.000Z" }, descartadas: 1 });
  const nova = novaSenha();
  assert.deepEqual(await outro.chamar("concluirRecuperacao", { senha: nova }), { email, recomecou: false });
  const depois = carregarHost({ fetch: srv.fetch });
  await depois.chamar("login", { email, senha: nova });
  assert.deepEqual((await depois.chamar("loadUserData")).documento, { texto: "Mercado-2" });   // os dados voltaram, não a conta vazia
  assert.deepEqual(srv.contas.get(email).historico.map((x) => x.versao), [2]);
});

test("recuperação: sem cópia guardada ou com tudo ilegível, o motivo é dito e nada é apagado sem confirmar", async () => {
  const srv = servidorFalso(), email = "semcopia@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  await h.chamar("loadUserData");
  await h.chamar("saveUserData", { documento: { texto: "Guardado" } });
  await h.chamar("logout");
  const c = srv.contas.get(email);
  const custodia = c.custodia;
  c.custodia = null;                                            // a cópia não chegou a ser guardada
  const outro = carregarHost({ fetch: srv.fetch });
  await outro.chamar("pedirRecuperacao", { email });
  assert.deepEqual(await outro.chamar("abrirRecuperacao", { token: srv.ultimoToken }), { email, manter: false, motivo: "sem_copia", restaurada: null, descartadas: 0 });
  await assert.rejects(outro.chamar("concluirRecuperacao", { senha: novaSenha() }), codigo("OPERATION_FAILED"));
  c.custodia = custodia;
  const b = Buffer.from(c.doc.conteudo, "base64"); b[b.length - 1] ^= 1; c.doc.conteudo = b.toString("base64");
  await outro.chamar("pedirRecuperacao", { email });
  assert.deepEqual(await outro.chamar("abrirRecuperacao", { token: srv.ultimoToken }), { email, manter: false, motivo: "dados_ilegiveis", restaurada: null, descartadas: 0 });
  assert.equal(srv.contas.get(email).doc.conteudo, b.toString("base64"));                  // nada foi gravado
});

test("recuperação: só o link não basta; o passe é o desta aba", async () => {
  const srv = servidorFalso(), email = "passe@exemplo.test", senha = novaSenha();
  await cadastrar(srv, email, senha);
  const a = carregarHost({ fetch: srv.fetch }), b = carregarHost({ fetch: srv.fetch });
  await a.chamar("pedirRecuperacao", { email });
  await a.chamar("abrirRecuperacao", { token: srv.ultimoToken });
  const pedido = srv.pedidos.findLast((p) => p.caminho === "/api/recuperacao/abrir");
  assert.ok(!pedido.corpo.includes("passe"), "o passe vem do servidor, não do link");
  await b.chamar("abrirRecuperacao", { token: srv.ultimoToken });                           // B abre: o passe de A deixa de valer
  await assert.rejects(a.chamar("concluirRecuperacao", { senha: novaSenha() }), codigo("TOKEN_INVALID"));
  const nova = novaSenha();
  assert.deepEqual(await b.chamar("concluirRecuperacao", { senha: nova }), { email, recomecou: false });
  const fim = srv.pedidos.findLast((p) => p.caminho === "/api/recuperacao/concluir");
  assert.match(JSON.parse(fim.corpo).passe, /^P[0-9a-f]{32}$/);
});

test("conexão que cai depois de gravar: gravação incerta (relê), não 'desfeita'", async () => {
  const srv = servidorFalso(), email = "incerto@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  await h.chamar("loadUserData");
  srv.perder = (m, cam) => m === "PUT" && cam === "/api/documento";
  await assert.rejects(h.chamar("saveUserData", { documento: { texto: "Chegou" } }), codigo("SAVE_UNCONFIRMED"));
  srv.perder = null;
  assert.equal(srv.contas.get(email).doc.versao, 1);                                          // o servidor gravou
  assert.deepEqual((await h.chamar("loadUserData")).documento, { texto: "Chegou" });         // relida, a tela converge
  await h.chamar("saveUserData", { documento: { texto: "Depois" } });                          // e a próxima gravação segue
  // GET que falha continua sendo "sem conexão" (nada mudou)
  srv.perder = (m) => m === "GET";
  await assert.rejects(h.chamar("loadUserData"), (e) => e.code !== "SAVE_UNCONFIRMED");
  srv.perder = null;
  // troca de senha sem resposta: a tela orienta a entrar com a nova (sem repetir às cegas)
  srv.perder = (m, cam) => cam === "/api/conta/senha";
  await assert.rejects(h.chamar("changePassword", { senhaAtual: senha, novaSenha: novaSenha() }), codigo("PASSWORD_UNCONFIRMED"));
});

test("cópia da chave que falha ao guardar aparece como pendente e pode ser reparada", async () => {
  const srv = servidorFalso(), email = "pendente@exemplo.test", senha = novaSenha();
  srv.custodiaFalha = true;
  const h = await cadastrar(srv, email, senha);                                               // o cadastro segue
  assert.deepEqual(await h.chamar("getProtecao"), { avancada: false, recuperacao: false });
  const nova = novaSenha();
  assert.deepEqual(await h.chamar("changePassword", { senhaAtual: senha, novaSenha: nova }), { alterada: true, recuperacaoPendente: true });
  await assert.rejects(h.chamar("repararRecuperacao", { senha: novaSenha() }), codigo("WRONG_PASSWORD"));
  await assert.rejects(h.chamar("repararRecuperacao", { senha: nova }), codigo("STORAGE_UNAVAILABLE"));
  srv.custodiaFalha = false;
  assert.deepEqual(await h.chamar("repararRecuperacao", { senha: nova }), { avancada: false, recuperacao: true });
  const c = srv.contas.get(email);
  const ref = await derivarRef(nova, Buffer.from(c.sal, "base64"), "argon2id-1");
  assert.equal(b64(await abrirCopia(srv, email)), b64(ref.dados));                            // é a chave da senha atual
});

test("proteção na frente da API (redirecionamento ou 403 sem JSON): CF_CHALLENGE, com aviso para a tela", async () => {
  const srv = servidorFalso();
  const h = carregarHost({ fetch: srv.fetch });
  srv.resposta = () => ({ type: "opaqueredirect", status: 0, ok: false, headers: new Headers() });
  assert.deepEqual(await h.chamar("getArmazenamento"), { available: false, desafio: true });
  srv.resposta = () => new Response("<html>desafio</html>", { status: 403, headers: { "content-type": "text/html" } });
  await assert.rejects(h.chamar("login", { email: "a@exemplo.test", senha: novaSenha() }), codigo("CF_CHALLENGE"));
  assert.ok(h.eventos.some((e) => e.type === "zozo:protecao-cloudflare"));
  srv.resposta = () => new Response(JSON.stringify({ erro: "X", espera: 30 }), { status: 429, headers: { "content-type": "application/json" } });
  const r = await h.host.handle({ action: "login", requestId: "t", data: { email: "a@exemplo.test", senha: novaSenha() } });
  assert.equal(r.error.code, "TOO_MANY_ATTEMPTS");
  assert.equal(r.error.espera, 30);
  srv.resposta = () => { throw new TypeError("sem rede"); };
  await assert.rejects(h.chamar("login", { email: "a@exemplo.test", senha: novaSenha() }), codigo("STORAGE_UNAVAILABLE"));
});

test("pedidos à API: mesma origem, sem cache e sem seguir redirecionamentos", async () => {
  const opcoes = [];
  const srv = servidorFalso();
  const h = carregarHost({ fetch: (url, init) => { opcoes.push(init); return srv.fetch(url, init); } });
  await h.chamar("getArmazenamento");
  assert.ok(opcoes.length > 0);
  for (const o of opcoes) {
    assert.equal(o.credentials, "same-origin");
    assert.equal(o.cache, "no-store");
    assert.equal(o.redirect, "manual");
  }
});
test("histórico maior que um pedido: migra em etapas, uma cópia por pedido, sem perder nenhuma", async () => {
  const srv = servidorFalso(), email = "grande@exemplo.test", senha = novaSenha();
  const ref = await contaAntiga(srv, email, senha);
  const c = srv.contas.get(email);
  const aleatorio = new Uint8Array(850000);
  for (let i = 0; i < aleatorio.length; i += 65536) webcrypto.getRandomValues(aleatorio.subarray(i, i + 65536));
  const textos = {};
  for (const v of c.historico) { textos[v.versao] = b64(aleatorio) + v.versao; v.conteudo = await cifrarRef(ref.dados, email, v.versao, { texto: textos[v.versao] }); }
  const h = carregarHost({ fetch: srv.fetch });
  await h.chamar("login", { email, senha });
  const etapas = srv.pedidos.filter((p) => p.caminho === "/api/conta/kdf/historico");
  assert.deepEqual(etapas.map((p) => JSON.parse(p.corpo).versao).sort(), [1, 2]);
  for (const p of srv.pedidos.filter((x) => x.metodo === "PUT")) assert.ok(p.corpo.length < 2000000, "cada pedido cabe no limite");
  const fechamento = JSON.parse(srv.pedidos.find((p) => p.caminho === "/api/conta/kdf").corpo);
  assert.deepEqual(fechamento.historico, []);
  assert.equal(c.kdf, "argon2id-1");
  const nova = await derivarRef(senha, Buffer.from(c.sal, "base64"), "argon2id-1");
  assert.deepEqual(c.historico.map((x) => x.versao), [1, 2]);
  for (const v of c.historico) assert.deepEqual(await abrirRef(nova.dados, email, v.versao, v.conteudo), { texto: textos[v.versao] });
  assert.equal((await h.chamar("loadUserData")).documento.versao, 3);
});

test("migração em etapas interrompida no meio: nada muda e o login segue com a chave antiga", async () => {
  const srv = servidorFalso(), email = "metade@exemplo.test", senha = novaSenha();
  const ref = await contaAntiga(srv, email, senha);
  const c = srv.contas.get(email);
  const aleatorio = new Uint8Array(850000);
  for (let i = 0; i < aleatorio.length; i += 65536) webcrypto.getRandomValues(aleatorio.subarray(i, i + 65536));
  for (const v of c.historico) v.conteudo = await cifrarRef(ref.dados, email, v.versao, { texto: b64(aleatorio) });
  let etapas = 0;
  const fetch = async (url, init) => {
    if (url === "/api/conta/kdf/historico" && ++etapas === 2) throw new TypeError("conexão interrompida");
    return srv.fetch(url, init);
  };
  const antes = structuredClone(c);
  const h = carregarHost({ fetch });
  await h.chamar("login", { email, senha });
  assert.ok(!srv.pedidos.some((p) => p.caminho === "/api/conta/kdf"));
  assert.deepEqual(semCopia(c), semCopia(antes));
  assert.equal((await h.chamar("loadUserData")).documento.versao, 3);
});

test("migração não elimina histórico que não pôde autenticar", async () => {
  const srv = servidorFalso(), email = "corrompido@exemplo.test", senha = novaSenha();
  await contaAntiga(srv, email, senha, { estragada: 1 });
  const c = srv.contas.get(email), antes = structuredClone(c);
  await carregarHost({ fetch: srv.fetch }).chamar("login", { email, senha });
  assert.deepEqual(semCopia(c), semCopia(antes));
});

test("migração reconciliada quando a resposta se perde após o commit", async () => {
  const srv = servidorFalso(), email = "resposta@exemplo.test", senha = novaSenha();
  await contaAntiga(srv, email, senha);
  const fetch = async (url, init) => {
    const r = await srv.fetch(url, init);
    if (url === "/api/conta/kdf" && r.ok) throw new TypeError("conexão interrompida");
    return r;
  };
  const h = carregarHost({ fetch });
  await h.chamar("login", { email, senha });
  assert.equal(srv.contas.get(email).kdf, "argon2id-1");
  assert.equal((await h.chamar("loadUserData")).documento.versao, 3);
  const recarga = carregarHost({ fetch: srv.fetch, armazenamento: h.armazenamento });
  assert.equal((await recarga.chamar("getSession")).authenticated, true);
  assert.equal((await recarga.chamar("loadUserData")).documento.versao, 3);
});

test("migração não recria documento ausente nem mascara rollback", async () => {
  for (const ausente of [true, false]) {
    const srv = servidorFalso(), email = "rollback@exemplo.test", senha = novaSenha();
    await contaAntiga(srv, email, senha);
    const c = srv.contas.get(email);
    if (ausente) { c.doc = null; c.historico = []; }
    const antes = structuredClone(c);
    const armazenamento = new Map([["zozo.versao." + sha256(email).slice(0, 24), "4"]]);
    const h = carregarHost({ fetch: srv.fetch, armazenamento });
    await h.chamar("login", { email, senha });
    assert.deepEqual(semCopia(c), semCopia(antes));
    const lido = await h.chamar("loadUserData");
    assert.equal(lido.aviso, ausente ? "DOCUMENT_MISSING" : "OLDER_VERSION");
  }
});

/* ---------------- modo teste (só local e prévia) ---------------- */
test("modo teste não existe em produção: sem painel, demo continua restrita", async () => {
  for (const hostname of ["usezozo.com.br", "zozo.zozo-finance-app.workers.dev", "zozo-previa.zozo-finance-app.workers.dev.exemplo.com", ""]) {
    const h = carregarHost({ fetch: servidorFalso().fetch, hostname });
    assert.equal(h.testeHost(), undefined, hostname);
  }
});

test("prévia/local: conta simulada sem servidor — cadastro, dados e ações de conta só na memória", async () => {
  for (const hostname of ["zozo-previa.zozo-finance-app.workers.dev", "127.0.0.1", "localhost"]) {
    const pedidos = [];
    const h = carregarHost({ fetch: async (url) => { pedidos.push(url); throw new TypeError("sem servidor"); }, hostname });
    const T = h.testeHost();
    assert.ok(T, hostname);
    T.simular(true);
    const r = await h.chamar("registerUser", { email: "Sim@Exemplo.test", senha: novaSenha(), nomeUsuario: "Simulada" });
    assert.equal(r.authenticated, true);
    assert.deepEqual(r.user.recursos, { perfis: true, boleto: true, pix: true, cambio: true, faturaDia11: false });
    assert.equal(r.user.simulada, true);
    assert.equal((await h.chamar("loadUserData")).documento, null);
    await h.chamar("saveUserData", { documento: { texto: "simulado" } });
    assert.deepEqual((await h.chamar("loadUserData")).documento, { texto: "simulado" });
    assert.deepEqual(await h.chamar("changePassword", { senhaAtual: "x", novaSenha: novaSenha() }), { alterada: true });
    assert.equal((await h.chamar("confirmar2FA", { codigo: "123456" })).user.doisFatores, true);
    await assert.rejects(h.chamar("desativar2FA", { codigo: "12" }), codigo("CODE_INVALID"));
    assert.deepEqual(await h.chamar("setProtecao", { avancada: true, senha: "x" }), { avancada: true, recuperacao: false });
    T.conflitoNaProxima();
    await assert.rejects(h.chamar("saveUserData", { documento: {} }), codigo("DATA_CHANGED"));
    await h.chamar("logout").catch(() => null);
    await h.chamar("login", { email: "sim@exemplo.test", senha: "qualquer" });
    assert.deepEqual((await h.chamar("loadUserData")).documento, { texto: "simulado" });             // a mesma conta desta aba
    assert.deepEqual(pedidos.filter((u) => !u.endsWith("/sessao")), [], "nada foi ao servidor");
  }
});

test("prévia: falha simulada no servidor vira o erro de sempre", async () => {
  const srv = servidorFalso();
  const h = carregarHost({ fetch: srv.fetch, hostname: "127.0.0.1" });
  h.testeHost().falhar("STORAGE_UNAVAILABLE");
  await assert.rejects(h.chamar("login", { email: "a@exemplo.test", senha: novaSenha() }), codigo("STORAGE_UNAVAILABLE"));
  assert.equal(srv.pedidos.length, 0);
});

test("troca de senha nomeia a cópia do histórico que não abria (o servidor só a apaga assim) e avisa quantas", async () => {
  // auditoria de segurança 03/12 (F02): antes, a cópia ilegível sumia calada
  const srv = servidorFalso(), email = "descartada@exemplo.test", senha = novaSenha();
  const h = await cadastrar(srv, email, senha);
  await h.chamar("loadUserData");
  for (let i = 1; i <= 4; i++) await h.chamar("saveUserData", { documento: { texto: "v" + i } });
  const c = srv.contas.get(email);
  const estragada = c.historico.find((x) => x.versao === 2);
  const b = Buffer.from(estragada.conteudo, "base64"); b[b.length - 1] ^= 1; estragada.conteudo = b.toString("base64");
  const r = await h.chamar("changePassword", { senhaAtual: senha, novaSenha: novaSenha() });
  assert.equal(r.descartadas, 1);
  const corpo = JSON.parse(srv.pedidos.filter((x) => x.metodo === "PUT" && x.caminho === "/api/conta/senha").at(-1).corpo);
  assert.deepEqual(corpo.descartadas, [2]);
  assert.deepEqual(corpo.historico.map((x) => x.versao).sort(), [1, 3]);
});
