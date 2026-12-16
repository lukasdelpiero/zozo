"""Consulta avisos publicados pelo PyPI para versões exatas do uv.lock."""
import concurrent.futures
import json
from pathlib import Path
import tomllib
import urllib.request

raiz = Path(__file__).resolve().parents[1]
lock = tomllib.loads((raiz / "api/uv.lock").read_text(encoding="utf-8"))
pacotes = [(p["name"], p["version"]) for p in lock["package"] if p.get("source", {}).get("registry")]

def consultar(pacote):
    nome, versao = pacote
    try:
        with urllib.request.urlopen(f"https://pypi.org/pypi/{nome}/{versao}/json", timeout=15) as r:
            dados = json.load(r)
        return {"nome": nome, "versao": versao, "avisos": dados.get("vulnerabilities", [])}
    except Exception as ex:
        return {"nome": nome, "versao": versao, "erro": type(ex).__name__}

with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
    resultados = list(executor.map(consultar, pacotes))
saida = {"fonte": "PyPI version JSON (não cobre advisories ausentes dessa fonte)", "consultados": len(resultados),
    "com_avisos": [r for r in resultados if r.get("avisos")], "erros": [r for r in resultados if "erro" in r]}
(raiz / "audit-revisao-python-deps.json").write_text(json.dumps(saida, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(saida, ensure_ascii=False, indent=2))
