"""
entry.py fora do Worker: só as chamadas externas (auditoria 03/12, F05). Os módulos do Cloudflare (workers, pyodide)
são trocados por imitações; o fetch é simulado, nada vai para a rede.
"""
import asyncio
import pathlib
import sys
import types
import unittest

RAIZ = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "src"))


class _Cabecalhos(dict):
    def get(self, k, padrao=None):  # type: ignore[override]
        return super().get(k.lower(), padrao)


class _Resposta:
    def __init__(self, status, texto, tamanho=None, demora=0.0):
        self.status, self._texto, self._demora = status, texto, demora
        self.headers = _Cabecalhos({"content-length": str(tamanho)} if tamanho is not None else {})

    async def text(self):
        await asyncio.sleep(self._demora)
        return self._texto


def _carregar_entry():
    workers = types.ModuleType("workers")
    for nome in ("Request", "Response", "WorkerEntrypoint"):
        setattr(workers, nome, type(nome, (), {}))
    workers.fetch = None
    pyodide, ffi = types.ModuleType("pyodide"), types.ModuleType("pyodide.ffi")
    ffi.to_js = lambda v, **k: v
    ffi.jsnull = object()
    pyodide.ffi = ffi
    sys.modules.update({"workers": workers, "pyodide": pyodide, "pyodide.ffi": ffi})
    import entry  # noqa: PLC0415
    return entry


entry = _carregar_entry()


class TesteChamadasExternas(unittest.TestCase):
    def pedir(self, resposta, **k):
        async def fetch(url, **opcoes):
            return resposta
        entry.fetch = fetch
        return asyncio.run(entry._pedir("https://exemplo.test", **k))

    def test_resposta_normal(self):
        self.assertEqual(self.pedir(_Resposta(200, "ok")), (200, "ok"))
        self.assertEqual(self.pedir(_Resposta(200, "x" * 5000), limite=2000), (200, "x" * 2000))   # Resend: só o começo

    def test_resposta_grande_ou_demorada_vira_indisponivel(self):
        self.assertEqual(self.pedir(_Resposta(200, "x", tamanho=entry._LIMITE_RESPOSTA + 1)), (0, ""))   # declarada grande
        self.assertEqual(self.pedir(_Resposta(200, "x" * (entry._LIMITE_RESPOSTA + 1))), (0, ""))         # sem content-length
        antes = entry._ESPERA_S
        entry._ESPERA_S = -1.9                       # wait_for de 0,1 s
        try:
            self.assertEqual(self.pedir(_Resposta(200, "lento", demora=1)), (0, ""))
        finally:
            entry._ESPERA_S = antes

    def test_falha_de_rede_vira_indisponivel(self):
        async def fetch(url, **opcoes):
            raise OSError("rede")
        entry.fetch = fetch
        self.assertEqual(asyncio.run(entry._pedir("https://exemplo.test")), (0, ""))


if __name__ == "__main__":
    unittest.main()
