"""
ZoZo (web) — ponto de entrada no Cloudflare Python Workers

Só traduz entre o Cloudflare e o núcleo (nucleo.py):
  • banco D1  → primeiro / todos / executar / lote
  • fetch     → http_get / http_post
  • Request   → Pedido;  Resposta → Response
A interface (pasta public) é servida pelo próprio Cloudflare (assets);
este código só recebe os caminhos /api/*.
Variáveis (wrangler.toml): TURNSTILE_SITE_KEY, GOOGLE_CLIENT_ID
  API_FASTAPI = "1"  → os pedidos passam pelo app FastAPI + Pydantic (app_fastapi.py) antes do
                       núcleo. Ligado na prévia; produção só depois de aprovado lá.
Segredos (wrangler secret put): SEGREDO, TURNSTILE_SECRET, GOOGLE_CLIENT_SECRET, RECURSOS_AVANCADOS, RECURSOS_CAMBIO,
  RECURSOS_FATURA_DIA11 (fatura "até o dia 11 do mês seguinte"), RESEND_API_KEY,
  Zo, o assistente: binding AI (Workers AI, [ai] no wrangler.toml) e a variável ZO_MODELO ("@cf/…", principal,reserva).
Variáveis de e-mail (wrangler.toml): EMAIL_REMETENTE, URL_PUBLICA
"""
import asyncio
import json
from collections.abc import Mapping, Sequence
from http import HTTPMethod
from typing import TYPE_CHECKING, Any
from urllib.parse import urlencode

from pyodide.ffi import to_js
from workers import Request, Response, WorkerEntrypoint, fetch

import nucleo
import zo

if TYPE_CHECKING:
    from fastapi import FastAPI

_JSNULL: object
try:                                  # Pyodide recente representa o null do JS assim
    from pyodide.ffi import jsnull as _JSNULL
except ImportError:                   # pragma: no cover
    _JSNULL = None

_CONFIG = ("SEGREDO", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "RECURSOS_AVANCADOS", "RECURSOS_CAMBIO",
           "RECURSOS_FATURA_DIA11", "RESEND_API_KEY", "EMAIL_REMETENTE", "URL_PUBLICA", "EMAIL_OBRIGATORIO", "ZO_MODELO")
# Toda variável do wrangler.toml que o núcleo lê precisa estar aqui (teste em test_api.py confere): fora da lista,
# o núcleo recebe vazio e a regra cai no padrão sem avisar (EMAIL_OBRIGATORIO já ficou de fora assim)
_CABECALHOS = ("cf-connecting-ip", "content-type", "content-length", "cookie", "origin", "sec-fetch-site", "x-zozo-prova")


def _py(valor: Any) -> Any:                  # objeto do JS → Python (null → None)
    if valor is None or (_JSNULL is not None and valor is _JSNULL):
        return None
    return valor.to_py() if hasattr(valor, "to_py") else valor


class BancoD1:
    """Banco D1. Parâmetros são sempre str/int (None viraria `undefined`, que o D1 recusa)."""

    def __init__(self, db: Any) -> None:
        self.db = db

    def _comando(self, sql: str, params: Sequence[Any]) -> Any:
        for p in params:
            if not isinstance(p, (str, int)) or isinstance(p, bool):
                raise TypeError("parâmetro SQL inválido")
        st = self.db.prepare(sql)
        return st.bind(*params) if params else st

    async def primeiro(self, sql: str, *params: Any) -> nucleo.Linha | None:
        linha = _py(await self._comando(sql, params).first())
        return dict(linha) if linha is not None else None

    async def todos(self, sql: str, *params: Any) -> list[nucleo.Linha]:
        r = _py(await self._comando(sql, params).all())
        return list(r.get("results") or [])

    async def executar(self, sql: str, *params: Any) -> int:
        r = _py(await self._comando(sql, params).run())
        return int(r["meta"]["changes"])

    async def lote(self, comandos: Sequence[nucleo.Comando]) -> list[int]:
        # O SDK do Python Workers (pywrangler recente) devolve os comandos EMBRULHADOS (_BindingWrapper, objeto
        # Python). Passados ao to_js, viravam proxies "emprestados", destruídos antes de o D1 ler o lote
        # ("borrowed proxy was automatically destroyed") e TODO lote falhava (cadastro com e-mail, troca de senha,
        # apagar dados, Argon2id). O batch recebe os objetos JS de verdade; com o SDK antigo já são JS (fica igual).
        comandos_js = [getattr(st, "_binding", st) for st in (self._comando(sql, tuple(p)) for sql, p in comandos)]
        resultados = await self.db.batch(to_js(comandos_js))
        return [int(_py(r)["meta"]["changes"]) for r in resultados]


# Chamadas externas (Turnstile, Pwned Passwords, Resend): no máximo 10 s e 256 KB. Passou do tempo, resposta
# declarada maior que o limite ou falha de rede: (0, "") — quem chama trata como serviço indisponível (auditoria
# 03/12, F05). O AbortSignal do JS corta o fetch de verdade; o wait_for do Python é a segunda trava.
_ESPERA_S = 10
_LIMITE_RESPOSTA = 256 * 1024


def _sinal_de_tempo(segundos: int) -> Any:
    try:
        from js import AbortSignal
        return AbortSignal.timeout(segundos * 1000)
    except Exception:  # noqa: BLE001 — fora do Worker (testes): só o wait_for vale
        return None


def _tamanho_declarado(r: Any) -> int | None:
    try:
        v = r.headers.get("content-length")
    except Exception:  # noqa: BLE001
        return None
    v = None if v is None or v is _JSNULL else str(v)
    return int(v) if v and v.isdigit() else None


async def _pedir(url: str, limite: int = _LIMITE_RESPOSTA, **opcoes: Any) -> tuple[int, str]:
    sinal = _sinal_de_tempo(_ESPERA_S)
    if sinal is not None:
        opcoes["signal"] = sinal

    async def ir() -> tuple[int, str | None]:
        r = await fetch(url, **opcoes)
        tamanho = _tamanho_declarado(r)
        if tamanho is not None and tamanho > _LIMITE_RESPOSTA:
            return int(r.status), None
        return int(r.status), await r.text()

    try:
        status, texto = await asyncio.wait_for(ir(), _ESPERA_S + 2)
    except Exception:  # noqa: BLE001 — tempo esgotado, rede ou corte pelo sinal: indisponível
        return 0, ""
    if texto is None or len(texto) > _LIMITE_RESPOSTA:      # sem content-length: confere depois de ler
        return 0, ""
    return status, texto[:limite]


class Servicos:
    def __init__(self, env: Any) -> None:
        self.env = env

    async def http_get(self, url: str, cabecalhos: Mapping[str, str]) -> tuple[int, str]:
        return await _pedir(url, method=HTTPMethod.GET, headers=dict(cabecalhos))

    async def http_post(self, url: str, campos: Mapping[str, str]) -> tuple[int, str]:
        return await _pedir(url, method=HTTPMethod.POST, body=urlencode(campos),
                            headers={"Content-Type": "application/x-www-form-urlencoded"})

    async def http_post_json(self, url: str, cabecalhos: Mapping[str, str], corpo: str, limite: int = 2000) -> tuple[int, str]:
        return await _pedir(url, limite, method=HTTPMethod.POST, body=corpo, headers=dict(cabecalhos))   # Resend: só o começo

    async def ia(self, modelo: str, corpo: str, limite: int) -> tuple[int, str]:
        """Zo: o modelo do Workers AI pelo binding AI (sem chave: é a própria conta do Worker)."""
        ai = getattr(self.env, "AI", None)
        if ai is None:
            return 0, ""
        try:
            # o SDK converte o dict para JS na ida e a resposta para Python (dict) na volta
            r = await ai.run(modelo, json.loads(corpo))
        except Exception as ex:  # noqa: BLE001 — o erro do Workers AI vira um código curto (nada do conteúdo)
            return _erro_ia(str(ex))
        return 200, zo.resposta_em_json(r)[:limite]

    async def verificar_assinatura(self, alg: int, jwk: Mapping[str, str], dados: bytes, assinatura: bytes) -> bool:
        """WebAuthn: assinatura conferida pelo WebCrypto do Worker (ES256 = ECDSA P-256 r ‖ s; RS256 = PKCS#1 v1.5)."""
        from js import Object, crypto
        if alg == -7:
            importar, conferir = {"name": "ECDSA", "namedCurve": "P-256"}, {"name": "ECDSA", "hash": "SHA-256"}
        elif alg == -257:
            importar, conferir = {"name": "RSASSA-PKCS1-v1_5", "hash": "SHA-256"}, {"name": "RSASSA-PKCS1-v1_5"}
        else:
            return False
        def js(v: Any) -> Any:
            return to_js(v, dict_converter=Object.fromEntries)
        try:
            chave = await crypto.subtle.importKey("jwk", js(dict(jwk)), js(importar), False, js(["verify"]))
            return bool(await crypto.subtle.verify(js(conferir), chave, js(assinatura), js(dados)))
        except Exception:  # noqa: BLE001 — chave ou assinatura ruim: recusa, nunca erro 500
            return False


def _erro_ia(mensagem: str) -> tuple[int, str]:
    """
    Erro do Workers AI → (status, {"error": {"code": …}}). Só o código vai para os logs (zo.motivo_erro); a mensagem
    original pode citar partes do pedido e nunca sai daqui.
    """
    m = mensagem.lower()
    if "neuron" in m or "daily" in m or "3036" in m:
        status, codigo = 429, "cota_diaria"              # cota grátis do dia (10 mil neurons) no fim
    elif "capacity" in m or "too many" in m or "3040" in m or "429" in m:
        status, codigo = 429, "sem_capacidade"
    elif "not available on the workers free plan" in m or "403" in m:
        status, codigo = 403, "modelo_fora_do_plano"
    elif "bad input" in m or "5006" in m:
        status, codigo = 400, "pedido_invalido"
    elif "timeout" in m or "timed out" in m:
        status, codigo = 504, "demorou"
    else:
        status, codigo = 502, "erro_do_modelo"
    return status, json.dumps({"error": {"code": codigo}})


def _cabecalhos(request: Request) -> dict[str, str]:
    h = request.headers
    return {n: h.get(n) for n in _CABECALHOS if h.get(n) is not None}


def _metodo(request: Request) -> str:
    m = request.method
    return str(getattr(m, "value", m)).upper()


def _config(env: Any) -> dict[str, str]:
    return {k: str(getattr(env, k, "") or "") for k in _CONFIG}


# Importado E montado no carregamento (não no 1º pedido): o Cloudflare guarda o estado depois do código do
# topo num "snapshot" de memória, então importar FastAPI + Pydantic e montar as rotas e os validadores não
# custa CPU a cada isolado novo. O app só é usado com API_FASTAPI = "1"; sem isso os pedidos seguem direto
# para o núcleo.
_APP_FASTAPI: "FastAPI | None"
try:
    import asgi                                      # adaptador ASGI do Python Workers
    from app_fastapi import criar_app
except ImportError:                                  # pragma: no cover — pacote fora do Worker
    _APP_FASTAPI = None
else:
    _APP_FASTAPI = criar_app(lambda req: {"banco": BancoD1(req.scope["env"].DB), "servicos": Servicos(req.scope["env"]),
                                          "config": _config(req.scope["env"])})


def _app_fastapi() -> "FastAPI | None":
    """App FastAPI. None se o pacote não estiver no Worker (aí o pedido é RECUSADO: ver fetch)."""
    if _APP_FASTAPI is None:
        print(json.dumps({"evento": "fastapi_indisponivel"}))
    return _APP_FASTAPI


class Default(WorkerEntrypoint):
    async def fetch(self, request: Request) -> Response:
        env = self.env
        if str(getattr(env, "API_FASTAPI", "") or "") == "1":
            app = _app_fastapi()
            if app is None:
                # Ligado mas sem o pacote: falha VISÍVEL (503) em vez de voltar em silêncio ao caminho antigo —
                # assim "API_FASTAPI = 1" sempre significa que a validação Pydantic está mesmo valendo
                return _responder(nucleo.Resposta(503, {"erro": "UNAVAILABLE"}))
            via_fastapi: Response = await asgi.fetch(app, request.js_object, env)
            return via_fastapi
        config = _config(env)
        cab = _cabecalhos(request)
        metodo = _metodo(request)

        corpo = ""
        if metodo in ("POST", "PUT", "DELETE"):              # DELETE /api/conta leva a confirmação no corpo
            declarado = cab.get("content-length")
            if declarado is not None:
                # Só lê o corpo com tamanho declarado e dentro do limite (o HTTP garante que o corpo não passa disso).
                # Sem Content-Length (o site sempre envia), o corpo NÃO é lido: a rota recebe vazio e recusa.
                if not declarado.isdigit() or len(declarado) > 9:
                    return _responder(nucleo.Resposta(400, {"erro": "INVALID_REQUEST"}))
                if int(declarado) > nucleo.LIMITE_CORPO:      # recusa antes de ler o corpo
                    return _responder(nucleo.Resposta(413, {"erro": "DOCUMENT_TOO_LARGE"}))
                if int(declarado) > 0:
                    corpo = await request.text()

        pedido = nucleo.Pedido(metodo, request.url, cab, corpo)
        if not pedido.caminho.startswith("/api/"):
            return _responder(nucleo.Resposta(404, {"erro": "NOT_FOUND"}))

        resposta = await nucleo.atender(pedido, BancoD1(env.DB), Servicos(env), config)
        return _responder(resposta)


def _responder(r: nucleo.Resposta) -> Response:
    return Response(r.corpo, status=r.status, headers=dict(nucleo.CABECALHOS, **r.cabecalhos))
