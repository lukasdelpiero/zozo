"""Reproduções da auditoria. Somente SQLite em memória; não acessa produção.

Executar em api/: uv run python tests/auditoria_20261103.py
As asserções documentam o comportamento encontrado, não o comportamento desejado.
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import test_api as t


def executar():
    resultado = {}
    caso = t.TesteWebAuthn()
    caso.setUp()
    try:
        assert caso.registrar(t.Autenticador())[0] == 200
        # Nenhum desafio de confirmação biométrica é pedido ou respondido.
        status, _ = caso.api("DELETE", "/api/conta", {"confirmacao": "EXCLUIR CONTA"}, prova=caso.prova)
        assert status == 204
        resultado["exclusao_sem_confirmacao_webauthn"] = status
    finally:
        caso.tearDown()

    caso = t.Base()
    caso.setUp()
    try:
        real = caso.api("GET", "/api/conta/parametros?email=" + t.EMAIL)[1]
        ausente = caso.api("GET", "/api/conta/parametros?email=ausente@example.invalid")[1]
        assert real["kdf"] == "pbkdf2" and ausente["kdf"] == "argon2id-1"
        resultado["enumeracao_conta_legada"] = {"existente": real["kdf"], "ausente": ausente["kdf"]}
        assert caso.gravar(0)[0] == 200
        assert caso.gravar(1)[0] == 200
        antes = caso.con.execute("SELECT count(*) FROM historico").fetchone()[0]
        status, _ = caso.api("PUT", "/api/conta/senha", {
            "sal": caso.sal, "iteracoes": 600000, "kdf": "argon2id-1",
            "prova": t.prova(), "conteudo": t.conteudo(), "versaoAnterior": 2,
        }, prova=caso.prova)
        depois = caso.con.execute("SELECT count(*) FROM historico").fetchone()[0]
        assert status == 200 and antes > 0 and depois == 0
        resultado["historico_apos_troca_senha"] = {"antes": antes, "depois": depois}
    finally:
        caso.tearDown()

    # Simula uma revogação ocorrendo entre autorização e escrita.
    caso = t.Base()
    caso.setUp()
    try:
        assert caso.gravar(0)[0] == 200
        original = caso.banco.executar

        async def revogar_antes_de_gravar(sql, *params):
            if sql.startswith("UPDATE documentos SET"):
                caso.con.execute("DELETE FROM sessoes")
                caso.con.execute("UPDATE contas SET verificador = ?", ("0" * 64,))
                caso.con.commit()
            return await original(sql, *params)

        caso.banco.executar = revogar_antes_de_gravar
        status, _ = caso.gravar(1)
        assert status == 200
        resultado["escrita_em_voo_apos_revogacao"] = status
    finally:
        caso.tearDown()

    entrada = "CPF 123 456 789 01; telefone (11) 2345-6789"
    saida = t.zo.mascarar(entrada)
    assert saida == entrada
    resultado["mascara_ia_formatos_nao_cobertos"] = saida
    print(json.dumps(resultado, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    executar()
