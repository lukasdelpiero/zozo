// Reusa o servidor em memória e a implementação criptográfica independente da suíte.
// Não registra os testes originais e não acessa dados reais.
import { readFileSync } from 'node:fs';
let fonte = readFileSync(new URL('./host-web.test.mjs', import.meta.url), 'utf8')
  .replace('import test from "node:test";', 'const test = () => {};')
  .replace('from "hash-wasm"', `from ${JSON.stringify(import.meta.resolve('hash-wasm'))}`)
  .replace('from "./carregar.mjs"', `from ${JSON.stringify(new URL('./carregar.mjs', import.meta.url).href)}`);
fonte += `
const srvAudit = servidorFalso(), emailAudit = "auditoria@example.test", senhaAudit = novaSenha();
const hostAudit = await cadastrar(srvAudit, emailAudit, senhaAudit);
await hostAudit.chamar("loadUserData");
await hostAudit.chamar("saveUserData", { documento: { texto: "antes" } });
// Backup da custódia + segredo do servidor: abrirCopia reproduz a derivação e AES-GCM.
const chaveDoBackupAudit = await abrirCopia(srvAudit, emailAudit);
await hostAudit.chamar("setProtecao", { avancada: true, senha: senhaAudit });
assert.equal(srvAudit.contas.get(emailAudit).custodia, null);
await hostAudit.chamar("saveUserData", { documento: { texto: "criado depois da protecao avancada" } });
const docAudit = srvAudit.contas.get(emailAudit).doc;
const abertoAudit = await abrirRef(chaveDoBackupAudit, emailAudit, docAudit.versao, docAudit.conteudo);
assert.equal(abertoAudit.texto, "criado depois da protecao avancada");
console.log("REPRODUZIDO: chave recuperável de backup anterior abre documento criado após ativar proteção avançada");
`;
await import('data:text/javascript;base64,' + Buffer.from(fonte).toString('base64'));
