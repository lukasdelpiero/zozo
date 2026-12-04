"""Smoke Vite -> Python, com banco descartável e processos próprios."""
import base64
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
processos = []

def requisitar(opener, caminho, corpo=None, prova=None, origem=None):
    cab = {}
    if corpo is not None:
        cab["Content-Type"] = "application/json"
    if prova:
        cab["X-ZoZo-Prova"] = prova
    if origem:
        cab["Origin"] = origem
    req = urllib.request.Request("http://127.0.0.1:5173" + caminho,
        data=json.dumps(corpo).encode() if corpo is not None else None, headers=cab)
    if caminho == "/api/documento" and corpo is not None:
        req.method = "PUT"
    try:
        resposta = opener.open(req, timeout=10)
    except urllib.error.HTTPError as ex:
        resposta = ex
    with resposta:
        return resposta.status, resposta.read(), resposta.headers


with tempfile.TemporaryDirectory(prefix="zozo-auditoria-") as pasta:
    for porta in (5173, 8787):
        with socket.socket() as s:
            s.bind(("127.0.0.1", porta))  # recusa interferir com um servidor existente
    env = {k: v for k, v in os.environ.items() if not k.startswith("ZOZO_DEV_")}
    env.update(ZOZO_DEV_BANCO=str(Path(pasta) / "teste.db"), ZOZO_DEV_TURNSTILE="0")
    log = open(Path(pasta) / "servidores.log", "w")
    try:
        processos.append(subprocess.Popen([str(ROOT / "api/.venv/Scripts/python.exe"), "api/dev/servidor_local.py"],
            cwd=ROOT, env=env, stdout=log, stderr=log))
        processos.append(subprocess.Popen([shutil.which("node"), "node_modules/vite/bin/vite.js"],
            cwd=ROOT, env=env, stdout=log, stderr=log))
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        for tentativa in range(40):
            try:
                status, _, _ = requisitar(opener, "/api/publico")
                if status == 200:
                    break
            except (OSError, urllib.error.URLError):
                pass
            time.sleep(.25)
        else:
            raise RuntimeError("Vite/API não iniciaram; verifique portas e permissões")
        assert requisitar(opener, "/")[0] == 200
        assert requisitar(opener, "/src/main.ts")[0] == 200
        prova = base64.b64encode(secrets.token_bytes(32)).decode()
        corpo = {"email": "auditoria@example.invalid", "nome": "Teste descartavel",
            "sal": base64.b64encode(secrets.token_bytes(16)).decode(), "iteracoes": 600000,
            "kdf": "argon2id-1", "prova": prova}
        assert requisitar(opener, "/api/conta", corpo, origem="http://127.0.0.1:5173")[0] == 201
        assert requisitar(opener, "/api/sessao")[0] == 200
        documento = {"versaoAnterior": 0, "conteudo": base64.b64encode(b"\x02" + secrets.token_bytes(64)).decode()}
        assert requisitar(opener, "/api/documento", documento, prova, "https://outro.invalid")[0] == 403
        assert requisitar(opener, "/api/documento", documento, prova, "http://127.0.0.1:5173")[0] == 200
        assert requisitar(opener, "/api/documento", documento, prova, "http://127.0.0.1:5173")[0] == 409
        status, bruto, cab = requisitar(opener, "/api/documento", prova=prova)
        assert status == 200 and json.loads(bruto)["conteudo"] == documento["conteudo"]
        assert cab["Cache-Control"] == "no-store"
        assert requisitar(urllib.request.build_opener(), "/api/documento")[0] == 401
        print("PASS: Vite HTML/TS, proxy Python, cadastro, sessao, escrita/leitura SQLite, conflito 409, CSRF 403, anonimo 401, no-store")
    finally:
        for processo in reversed(processos):
            processo.terminate()
            processo.wait(timeout=10)
        log.close()
