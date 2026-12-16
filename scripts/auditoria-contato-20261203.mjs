// Reproduz esgotamento da cota compartilhada com limitadores simulados.
// Nenhuma rede: até uma tentativa de fetch faz o teste falhar.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { contato } from '../api/portfolio/src/contato.ts';

function limitador(max) {
  const contagens = new Map();
  return { limit: async ({ key }) => {
    const n = contagens.get(key) || 0;
    if (n >= max) return { success: false };
    contagens.set(key, n + 1);
    return { success: true };
  } };
}
const env = {
  ORIGENS: 'https://usezozo.com.br', CONTATO_PARA: 'destino@example.invalid',
  EMAIL_REMETENTE: 'teste@example.invalid', TURNSTILE_SECRET: 'ficticio', RESEND_API_KEY: 'ficticio',
  LIMITE_IP: limitador(2), LIMITE_GERAL: limitador(10),
};
function pedido(ip) {
  return new Request('https://usezozo.com.br/portfolio/contato', {
    method: 'POST', headers: { Origin: env.ORIGENS, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: '{}',
  });
}
const original = globalThis.fetch;
globalThis.fetch = async () => { throw new Error('Rede não autorizada neste teste'); };
try {
  const ataques = [];
  for (let i = 0; i < 10; i++) ataques.push((await contato(pedido('203.0.113.1'), env)).status);
  const outroIp = (await contato(pedido('203.0.113.2'), env)).status;
  assert.deepEqual(ataques, [400, 400, 429, 429, 429, 429, 429, 429, 429, 429]);
  assert.equal(outroIp, 429);
  const resultado = { descricao: 'Um IP sem CAPTCHA válido esgota também a cota de outro IP no mesmo limitador', ataques, outroIp };
  const texto = JSON.stringify(resultado, null, 2);
  writeFileSync(new URL('../audit-20261203-contato.json', import.meta.url), texto);
  console.log(texto);
} finally { globalThis.fetch = original; }
