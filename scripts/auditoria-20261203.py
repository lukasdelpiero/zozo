"""Reproduções locais da auditoria; SQLite temporário, sem dados ou rede reais.

As asserções registram o comportamento observado, não requisitos desejados.
Executar na raiz: api/.venv/Scripts/python.exe scripts/auditoria-20261203.py
"""
import json
from pathlib import Path
import sys

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "api/tests"))
import test_api as t

resultados = {}
caso = t.Base()
caso.setUp()
try:
    real = caso.api("GET", "/api/conta/parametros?email=" + t.EMAIL)[1]
    ausente = caso.api("GET", "/api/conta/parametros?email=ausente@example.invalid")[1]
    assert real["kdf"] == "pbkdf2" and ausente["kdf"] == "argon2id-1"
    resultados["enumeracao_legada"] = {"existente": real["kdf"], "ausente": ausente["kdf"]}
    assert caso.gravar(0)[0] == 200
    assert caso.gravar(1)[0] == 200
    antes = caso.con.execute("SELECT count(*) FROM historico").fetchone()[0]
    status, _ = caso.api("PUT", "/api/conta/senha", {
        "sal": caso.sal, "iteracoes": 600000, "kdf": "argon2id-1", "prova": t.prova(),
        "conteudo": t.conteudo(), "versaoAnterior": 2,
    }, prova=caso.prova)
    depois = caso.con.execute("SELECT count(*) FROM historico").fetchone()[0]
    assert status == 200 and antes > 0 and depois == 0
    resultados["troca_senha_cliente_sem_historico"] = {"status": status, "antes": antes, "depois": depois}
finally:
    caso.tearDown()

caso = t.TesteWebAuthn()
caso.setUp()
try:
    assert caso.registrar(t.Autenticador())[0] == 200
    status, _ = caso.api("DELETE", "/api/conta", {"confirmacao": "EXCLUIR CONTA"}, prova=caso.prova)
    assert status == 204
    resultados["decisao_produto_sem_totp_exclui_com_sessao_e_prova_sem_webauthn"] = status
finally:
    caso.tearDown()

caso = t.Base()
caso.setUp()
try:
    assert caso.gravar(0)[0] == 200
    original = caso.banco.executar

    async def revogar(sql, *params):
        if sql.startswith("UPDATE documentos SET"):
            caso.con.execute("DELETE FROM sessoes")
            caso.con.execute("UPDATE contas SET verificador = ?", ("0" * 64,))
            caso.con.commit()
        return await original(sql, *params)

    caso.banco.executar = revogar
    status, _ = caso.gravar(1)
    versao = caso.con.execute("SELECT versao FROM documentos").fetchone()[0]
    assert status != 200 and versao == 1
    resultados["revogacao_durante_gravacao_corrigida"] = {"status": status, "versao_preservada": versao}
finally:
    caso.tearDown()

saida = json.dumps(resultados, ensure_ascii=False, indent=2)
(RAIZ / "audit-20261203-reproducoes.json").write_text(saida, encoding="utf-8")
print(saida)
