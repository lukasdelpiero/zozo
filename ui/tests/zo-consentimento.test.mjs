// Zo (js/components/zo.ts): consentimento retirado no meio da conversa. O modelo não guarda nada entre um pedido
// e outro; o que ele "lembra" é a conversa que a aba reenvia a cada ida. Então, retirado o consentimento (no menu
// do Zo, em outra aba ou aparelho, ou com o aviso novo), nada do que estava na conversa pode voltar ao modelo,
// nem depois de um novo "Concordo".
//   node --test ui/tests
// A janela roda num contexto isolado com um DOM mínimo simulado (sem navegador nem biblioteca de DOM).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { webcrypto } from "node:crypto";
import vm from "node:vm";

const ler = (arq) => stripTypeScriptTypes(readFileSync(new URL(arq, import.meta.url), "utf8")).replace(/^export \{\};?\s*$/m, "");
const MENSAGENS = ler("../js/bridge/messages.ts");
const JANELA = ler("../js/components/zo.ts");

/** Elemento simulado: só o que a janela do Zo usa */
class El {
  constructor(tag) {
    this.tag = tag; this.filhos = []; this.attrs = {}; this.ouvintes = {}; this.dataset = {}; this.style = {}; this.pai = null;
    this.value = ""; this.disabled = false; this.scrollTop = 0; this.scrollHeight = 0;
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  appendChild(c) { if (c && typeof c === "object") c.pai = this; this.filhos.push(c); return c; }
  append(...cs) { cs.forEach((c) => this.appendChild(c)); }
  remove() { if (this.pai) { this.pai.filhos = this.pai.filhos.filter((x) => x !== this); this.pai = null; } }
  addEventListener(tipo, fn) { (this.ouvintes[tipo] = this.ouvintes[tipo] || []).push(fn); }
  removeEventListener() {}
  disparar(tipo, e) { (this.ouvintes[tipo] || []).forEach((fn) => fn(Object.assign({ key: "", shiftKey: false, preventDefault() {}, stopPropagation() {} }, e))); }
  click() { if (!this.disabled) this.disparar("click"); }
  focus() {} blur() {} replaceWith() {} normalize() {}
  contains() { return false; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  get textContent() { return this.filhos.map((c) => (typeof c === "string" ? c : c.textContent)).join(""); }
  set textContent(v) { this.filhos = [String(v)]; }
}

function montar({ respostas } = {}) {
  const criados = [];
  const achatar = (xs) => xs.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false);
  const h = (tag, attrs, ...filhos) => {
    const el = new El(tag);
    criados.push(el);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "value") el.value = v;
      else if (k !== "class" && k !== "style" && v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
    });
    achatar(filhos).forEach((f) => el.appendChild(typeof f === "object" ? f : String(f)));
    return el;
  };
  const mount = (el, ...filhos) => { el.filhos = []; achatar(filhos).forEach((f) => el.appendChild(typeof f === "object" ? f : String(f))); };
  const shell = new El("div");

  // servidor de mentira: o consentimento gravado na conta e tudo o que iria para o modelo
  const servidor = { consentimento: true, enviados: [] };
  let menu = null;
  const fila = respostas ? respostas.slice() : [];
  const ferramentas = { aoExecutar: null };

  const ctx = {
    console, crypto: webcrypto, structuredClone, innerWidth: 1200, Date, JSON, Math, Promise,
    requestAnimationFrame: (fn) => { fn(); return 1; },
    setInterval: () => 1, clearInterval: () => {}, setTimeout: () => 1, clearTimeout: () => {},
    NodeFilter: { SHOW_TEXT: 4 }, Event: class { constructor(t) { this.type = t; } },
    document: { body: new El("body"), getElementById: () => shell, querySelector: () => null, createTextNode: (t) => String(t),
      createTreeWalker: () => ({ nextNode: () => null }) },
  };
  ctx.window = ctx;
  ctx.ZoZo = {
    dom: { h, s: h, mount, id: (p) => p + "-1" },
    icons: { icon: () => new El("svg") },
    store: { get: () => ({ session: { authenticated: true, user: { nomeUsuario: "Ana" } }, data: {}, ui: {} }), subscribe() {}, set() {} },
    recursos: { demo: () => false, perfis: () => true, boleto: () => false, cambio: () => false },
    menu: { abrir: (_ancora, itens) => { menu = typeof itens === "function" ? itens() : itens; } },
    zoFerramentas: { criar: () => ({ executar: async () => { if (ferramentas.aoExecutar) ferramentas.aoExecutar(); return { tipo: "leitura", resultado: '{"contas":[]}' }; } }) },
    emojiPicker: {}, ui: {}, importar: {}, boleto: {}, configuracoes: {}, format: {},
  };
  vm.createContext(ctx);
  vm.runInContext(MENSAGENS, ctx, { filename: "messages.ts" });
  vm.runInContext(JANELA, ctx, { filename: "zo.ts" });
  const A = ctx.ZoZo.messages.ACTIONS;

  const app = {
    toast() {}, navigate() {}, recarregarTudo: async () => {},
    bridge: {
      request: async (acao, dados) => {
        if (acao === A.zoConsentimento) {
          if (dados && "aceito" in dados) servidor.consentimento = !!dados.aceito;
          return { aceito: servidor.consentimento };
        }
        if (acao === A.zoConversar) {
          // o servidor confere o consentimento a cada ida; sem ele, nada chega ao modelo
          if (!servidor.consentimento) throw Object.assign(new Error("sem consentimento"), { code: "CONSENT_REQUIRED", friendly: "Sem consentimento." });
          servidor.enviados.push(JSON.parse(JSON.stringify(dados.mensagens)));
          return fila.length ? fila.shift() : { texto: "Certo.", chamadas: [] };
        }
        return {};
      },
    },
  };
  ctx.ZoZo.zo.montar(app);
  ctx.ZoZo.zo.abrir();

  const esperar = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const ultimo = (filtro) => criados.filter(filtro).pop();
  const log = () => ultimo((e) => e.attrs.role === "log");
  return {
    servidor, ferramentas, esperar,
    /** o que aparece na conversa agora */
    tela: () => log().textContent,
    async escrever(texto) {
      const campo = ultimo((e) => e.tag === "textarea");
      campo.value = texto;
      campo.disparar("keydown", { key: "Enter" });
      await esperar();
    },
    async concordar() {
      const sim = ultimo((e) => e.tag === "button" && e.textContent === "Concordo" && !e.disabled && e.pai);
      assert.ok(sim, "o aviso de consentimento aparece de novo");
      sim.click();
      await esperar();
    },
    async retirarNoMenu() {
      ultimo((e) => e.attrs["aria-label"] === "Opções do Zo").click();
      const item = menu.map((i) => i.render({ fechar() {} })).find((b) => b.textContent.includes("Retirar consentimento"));
      item.click();
      await esperar();
    },
  };
}

/** tudo o que o modelo recebeu numa ida, como texto */
const textoDa = (ida) => JSON.stringify(ida);

test("consentimento retirado no menu do Zo: a conversa some, e depois de concordar de novo nada dela volta ao modelo", async () => {
  const z = montar();
  await z.esperar();
  await z.escrever("Gastei 480 no mercado com o cartão final 4321");
  assert.equal(z.servidor.enviados.length, 1);
  assert.match(textoDa(z.servidor.enviados[0]), /cartão final 4321/);

  await z.retirarNoMenu();
  assert.equal(z.servidor.consentimento, false);
  assert.doesNotMatch(z.tela(), /4321/, "a conversa sai da tela");
  assert.match(z.tela(), /Consentimento retirado/);

  await z.concordar();
  await z.escrever("Oi de novo");
  assert.equal(z.servidor.enviados.length, 2);
  assert.deepEqual(z.servidor.enviados[1].map((m) => m.papel), ["usuario"]);
  assert.doesNotMatch(textoDa(z.servidor.enviados[1]), /4321|mercado/, "nada da conversa antiga vai junto");
});

test("consentimento retirado em outra aba ou aparelho: a próxima mensagem não sai, a conversa é apagada e não volta depois de concordar", async () => {
  const z = montar();
  await z.esperar();
  await z.escrever("Meu salário de 7.200 caiu na conta do Itaú");
  assert.equal(z.servidor.enviados.length, 1);

  z.servidor.consentimento = false;                        // retirado no celular, com esta aba aberta
  await z.escrever("E quanto sobrou este mês?");
  assert.equal(z.servidor.enviados.length, 1, "o servidor recusou: nada foi enviado");
  assert.doesNotMatch(z.tela(), /7\.200|sobrou/, "a conversa antiga sai da tela");
  assert.match(z.tela(), /apaguei a conversa desta tela/);

  await z.concordar();
  await z.escrever("Quanto gastei hoje?");
  assert.equal(z.servidor.enviados.length, 2);
  assert.deepEqual(z.servidor.enviados[1].map((m) => m.papel), ["usuario"]);
  assert.doesNotMatch(textoDa(z.servidor.enviados[1]), /7\.200|Itaú|sobrou/, "nada da conversa antiga vai junto");
});

test("consentimento retirado enquanto o Zo consultava os dados: o resultado da consulta não vai ao modelo, nem depois", async () => {
  const z = montar({ respostas: [{ texto: "", chamadas: [{ id: "c1", nome: "listar_contas", argumentos: "{}" }] }] });
  await z.esperar();
  // a ferramenta roda aqui na aba; enquanto isso, o consentimento é retirado em outro aparelho
  z.ferramentas.aoExecutar = () => { z.servidor.consentimento = false; };
  await z.escrever("Quais são as minhas contas?");
  assert.equal(z.servidor.enviados.length, 1, "a segunda ida, com o resultado da consulta, foi recusada");
  assert.doesNotMatch(z.tela(), /minhas contas/);

  z.ferramentas.aoExecutar = null;
  await z.concordar();
  await z.escrever("Oi");
  assert.equal(z.servidor.enviados.length, 2);
  assert.deepEqual(z.servidor.enviados[1].map((m) => m.papel), ["usuario"]);
  assert.doesNotMatch(textoDa(z.servidor.enviados[1]), /contas|listar_contas/);
});
