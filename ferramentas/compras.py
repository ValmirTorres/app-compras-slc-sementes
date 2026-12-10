"""Ferramentas do app Compras (GitHub Pages + dados cifrados no ramo "dados").

Comandos:
  migrar     Converte a base antiga (SQLite do protótipo, com o histórico do SharePoint) em arquivos cifrados.
  construir  Gera o index.html cifrado (a página publicada no GitHub Pages).
  enviar     Envia os arquivos de dados para o ramo "dados" do repositório, pela API do GitHub.
  servidor   Simula o GitHub localmente para testar tudo sem internet.

Tudo o que é sigiloso fica em .local/ (fora do git): a chave mestra e os dados antes do envio.
O token do GitHub nunca é gravado em arquivo: vem da variável de ambiente COMPRAS_TOKEN na hora de construir.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import os
import secrets
import shutil
import sqlite3
import string
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

RAIZ = Path(__file__).resolve().parent.parent
FONTE = RAIZ / "fonte"
ITER = 600_000
GITHUB_API = "https://api.github.com"
GITHUB_RAW = "https://raw.githubusercontent.com"


# ------------------------------------------------------------------ criptografia (igual a fonte/cripto.js)
def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def cifrar(k: bytes, dados: bytes) -> dict:
    iv = secrets.token_bytes(12)
    return {"v": 1, "iv": b64(iv), "ct": b64(AESGCM(k).encrypt(iv, dados, None))}


def decifrar(k: bytes, obj: dict) -> bytes:
    return AESGCM(k).decrypt(base64.b64decode(obj["iv"]), base64.b64decode(obj["ct"]), None)


def cifrar_json(k: bytes, dado) -> dict:
    return cifrar(k, gzip.compress(json.dumps(dado, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0))


def decifrar_json(k: bytes, obj: dict):
    return json.loads(gzip.decompress(decifrar(k, obj)))


def embrulhar(k: bytes, senha: str) -> dict:
    salt = secrets.token_bytes(16)
    kek = hashlib.pbkdf2_hmac("sha256", senha.encode(), salt, ITER, 32)
    c = cifrar(kek, k)
    return {"salt": b64(salt), "iter": ITER, "iv": c["iv"], "w": c["ct"]}


def email_hash(email: str) -> str:
    return hashlib.sha256(email.strip().lower().encode()).hexdigest()


def senha_aleatoria() -> str:
    letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    s = "".join(secrets.choice(letras) for _ in range(14))
    return f"{s[:4]}-{s[4:8]}-{s[8:]}"


def chave_mestra(pasta: Path, criar: bool = False) -> bytes:
    arq = pasta / "chave-mestra.txt"
    if arq.exists():
        return base64.b64decode(arq.read_text().strip())
    if not criar:
        sys.exit(f"Chave mestra não encontrada em {arq}. Rode primeiro o comando 'migrar'.")
    pasta.mkdir(parents=True, exist_ok=True)
    k = secrets.token_bytes(32)
    arq.write_text(b64(k))
    return k


# ------------------------------------------------------------------ migrar
def _dia(v):
    return str(v)[:10] if v else None


def _hora(v):
    return str(v)[:19].replace(" ", "T") if v else None


def _num(v):
    if v is None:
        return None
    f = float(v)
    return int(f) if f.is_integer() else f


def migrar(a):
    pasta = Path(a.pasta).resolve()
    dados = pasta / "dados"
    if dados.exists() and not a.substituir:
        sys.exit(f"{dados} já existe. Use --substituir para gerar de novo (a chave mestra é mantida).")
    k = chave_mestra(pasta, criar=True)
    db = sqlite3.connect(a.db)
    db.row_factory = sqlite3.Row
    q = lambda sql: db.execute(sql).fetchall()  # noqa: E731

    deps = {r["id"]: r["nome"] for r in q("select * from departamentos")}
    centros = {r["id"]: r["codigo"] for r in q("select * from centros")}
    unidades = {r["id"]: r["sigla"] for r in q("select * from unidades")}
    motivos = {r["id"]: r["nome"] for r in q("select * from motivos_atraso")}

    teste = {"admin@exemplo.com", "compras@exemplo.com"}
    usuarios = []
    for r in q("select * from usuarios order by nome"):
        email = r["email"] or ""
        if email in teste:
            continue  # contas de teste do protótipo não vão para a base real
        usuarios.append({"id": f"u_{r['id']}", "nome": r["nome"],
                         "email": None if email.endswith(".invalid") else email.lower(),
                         "papel": r["papel"], "dep": deps.get(r["departamento_id"]), "cargo": r["cargo"],
                         "ativo": False, "trocar": True})

    acessos = []  # (usuario, senha)
    def dar_acesso(nome, email, papel, senha=None, dep=None):
        email = email.strip().lower()
        u = next((x for x in usuarios if x["email"] == email), None) \
            or next((x for x in usuarios if x["nome"].lower() == nome.lower()), None)
        if not u:
            u = {"id": f"u_n{len(usuarios) + 1}", "nome": nome, "cargo": None, "dep": dep}
            usuarios.append(u)
        u.update(email=email, papel=papel, ativo=True, trocar=True)
        if dep:
            u["dep"] = dep
        acessos.append((u, senha or senha_aleatoria()))

    if a.admin_email:
        dar_acesso(a.admin_nome or a.admin_email.split("@")[0], a.admin_email, "admin")
    if a.teste:
        senha = os.environ.get("COMPRAS_SENHA_TESTE")
        if not senha:
            sys.exit("Para --teste, defina COMPRAS_SENHA_TESTE com a senha das contas de teste.")
        dar_acesso("Administrador (teste)", "admin@exemplo.com", "admin", senha)
        dar_acesso("Comprador (teste)", "compras@exemplo.com", "suprimentos", senha)
        # um solicitante real do histórico, para ver a visão de quem pede
        top = q("select solicitante_id, count(*) n from solicitacoes group by 1 order by n desc limit 1")[0]
        nome = next(x["nome"] for x in usuarios if x["id"] == f"u_{top['solicitante_id']}")
        dar_acesso(nome, "solicitante@exemplo.com", "solicitante", senha)
        for u, _ in acessos:
            u["trocar"] = False

    itens = {r["solicitacao_id"]: r for r in q("select * from itens")}
    hist = defaultdict(list)
    for r in q("select * from historico order by criado_em, id"):
        hist[r["solicitacao_id"]].append({"em": _hora(r["criado_em"]), "por": f"u_{r['autor_id']}" if r["autor_id"] else None,
                                          "tipo": r["tipo"], "txt": r["texto"]})
    fatias = defaultdict(list)
    for s in q("select * from solicitacoes order by criado_em, id"):
        i = itens[s["id"]]
        criado = _hora(s["criado_em"])
        reg = {
            "id": f"s_{s['id']}", "cod": f"SOL-{criado[2:4]}{s['id']:05d}", "criado": criado, "atualizado": _hora(s["atualizado_em"]),
            "por": f"u_{s['solicitante_id']}", "origem": s["origem"], "dep": deps.get(s["departamento_id"]),
            "centro": centros.get(s["centro_id"]), "cat": s["categoria"], "prio": s["prioridade"], "precisa": _dia(s["data_necessaria"]),
            "just": s["justificativa"], "impactos": s["impactos"], "obs": s["observacoes"],
            "resp": f"u_{s['responsavel_id']}" if s["responsavel_id"] else None, "imob": s["numero_imobilizado"],
            "atraso_motivo": motivos.get(s["motivo_atraso_id"]), "atraso_txt": s["motivo_atraso_texto"],
            "pend": s["pendencia"], "pend_em": _hora(s["pendencia_em"]), "retornou_em": _hora(s["retornou_em"]),
            "nota": s["avaliacao_nota"], "nota_txt": s["avaliacao_comentario"], "avaliada_em": _hora(s["avaliada_em"]),
            "titulo": i["titulo"], "desc": i["descricao"], "marca": i["marca_modelo"], "sap": i["codigo_material"], "link": i["link_referencia"],
            "qtd": _num(i["quantidade"]), "un": unidades.get(i["unidade_id"]), "emb": i["embalagem"], "preco": _num(i["preco_unitario"]),
            "rc": i["numero_rc"], "item_rc": i["item_rc"], "data_rc": _dia(i["data_rc"]), "oc": i["numero_oc"], "data_oc": _dia(i["data_oc"]),
            "forn": i["fornecedor"], "prev": _dia(i["previsao_entrega"]), "rec": i["recebimento"], "rec_obs": i["recebimento_obs"],
            "data_rec": _dia(i["data_recebimento"]), "cancelada": bool(i["cancelado"]), "motivo_canc": i["motivo_cancelamento"],
            "anexos": [], "hist": hist.get(s["id"], []),
        }
        fatias[criado[:7]].append({k: v for k, v in reg.items() if v is not None and v != "" or k in ("anexos", "hist")})

    cad = {
        "usuarios": usuarios,
        "departamentos": [{"nome": r["nome"], "ativo": bool(r["ativo"])} for r in q("select * from departamentos order by nome")],
        "centros": [{"codigo": r["codigo"], "descricao": r["descricao"], "ativo": bool(r["ativo"])} for r in q("select * from centros order by codigo")],
        "unidades": [{"sigla": r["sigla"], "nome": r["nome"], "grupo": r["grupo"], "ativo": bool(r["ativo"])} for r in q("select * from unidades order by id")],
        "motivos": [{"nome": r["nome"], "ativo": bool(r["ativo"])} for r in q("select * from motivos_atraso order by id")],
        "parametros": {r["chave"]: int(r["valor"]) for r in q("select * from config") if str(r["valor"]).isdigit()},
    }

    if dados.exists():
        shutil.rmtree(dados)
    (dados / "s").mkdir(parents=True)
    escrever = lambda p, obj: (dados / p).write_text(json.dumps(obj, separators=(",", ":")), encoding="utf-8")  # noqa: E731
    escrever("cadastros.json.enc", cifrar_json(k, cad))
    escrever("montagens.json.enc", cifrar_json(k, []))
    for mes, lista in fatias.items():
        escrever(f"s/{mes}.json.enc", cifrar_json(k, lista))
    chaves = {email_hash(u["email"]): embrulhar(k, senha) for u, senha in acessos}
    (dados / "chaves.json").write_text(json.dumps(chaves, indent=1), encoding="utf-8")

    print(f"Pronto: {sum(map(len, fatias.values()))} solicitações em {len(fatias)} arquivos, "
          f"{len(usuarios)} pessoas, {len(acessos)} com acesso. Dados cifrados em {dados}")
    if acessos and not a.teste:
        print("\nSenha provisória (anote e troque no primeiro acesso; ela não é mostrada de novo):")
        for u, senha in acessos:
            print(f"  {u['email']}: {senha}")


# ------------------------------------------------------------------ construir
def construir(a):
    pasta = Path(a.pasta).resolve()
    k = chave_mestra(pasta)
    token = os.environ.get("COMPRAS_TOKEN", "").strip()
    saida = Path(a.saida).resolve()
    if not token and saida.exists():  # atualização: reaproveita o token que já está (cifrado) na página atual
        try:
            atual = saida.read_text(encoding="utf-8")
            marca = '<script id="pacote" type="application/json">'
            ini = atual.index(marca) + len(marca)
            token = decifrar_json(k, json.loads(atual[ini:atual.index("</script>", ini)]))["config"]["token"]
            print("Usando o token que já estava na página atual.")
        except (ValueError, KeyError):
            token = ""
    if not token:
        sys.exit("Defina a variável de ambiente COMPRAS_TOKEN com o token do GitHub (só para esta janela do terminal).")
    js = "\n".join((FONTE / f).read_text(encoding="utf-8") for f in ("armazenamento.js", "regras.js", "app.js"))
    pacote = cifrar_json(k, {"js": js, "config": {"token": token}})
    publico = {"repo": a.repo, "ramo": a.ramo, "api": a.api, "raw": a.raw}
    arq_chaves = pasta / "dados" / "chaves.json"
    chaves = json.loads(arq_chaves.read_text(encoding="utf-8")) if arq_chaves.exists() else {}

    def seguro(txt: str) -> str:
        return txt.replace("</", "<\\/")

    html = (FONTE / "casca.html").read_text(encoding="utf-8")
    for marca, valor in (("/*CSS*/", (FONTE / "app.css").read_text(encoding="utf-8")),
                         ("/*CRIPTO*/", (FONTE / "cripto.js").read_text(encoding="utf-8")),
                         ("/*CONFIG*/", seguro(json.dumps(publico))),
                         ("/*PACOTE*/", json.dumps(pacote)),
                         ("/*CHAVES*/", seguro(json.dumps(chaves)))):
        assert html.count(marca) == 1, marca
        assert "</script" not in valor.lower() and "</style" not in valor.lower(), marca
        html = html.replace(marca, valor)
    saida.write_text(html, encoding="utf-8")
    print(f"Página gerada: {saida} ({len(html) // 1024} KB). Repositório de dados: {a.repo}, ramo {a.ramo}.")


# ------------------------------------------------------------------ enviar
def _gh(metodo, url, token, corpo=None):
    req = urllib.request.Request(url, method=metodo, data=json.dumps(corpo).encode() if corpo is not None else None, headers={
        "Accept": "application/vnd.github+json", "Authorization": f"Bearer {token}", "User-Agent": "compras-ferramenta",
        "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


def enviar(a):
    token = os.environ.get("COMPRAS_TOKEN", "").strip()
    if not token:
        sys.exit("Defina a variável de ambiente COMPRAS_TOKEN.")
    dados = Path(a.pasta).resolve() / "dados"
    if not dados.exists():
        sys.exit(f"Nada para enviar em {dados}. Rode 'migrar' antes.")
    base = f"{a.api}/repos/{a.repo}"
    st, ref = _gh("GET", f"{base}/git/ref/heads/{a.ramo}", token)
    if st == 200 and not a.substituir:
        sys.exit(f"O ramo '{a.ramo}' já existe no GitHub. Para apagar os dados de lá e enviar os locais, use --substituir.")
    arquivos = sorted(p for p in dados.rglob("*") if p.is_file())
    arvore = []
    for p in arquivos:
        st, b = _gh("POST", f"{base}/git/blobs", token, {"content": b64(p.read_bytes()), "encoding": "base64"})
        if st != 201:
            sys.exit(f"Falha ao enviar {p.name}: {st} {b}")
        arvore.append({"path": p.relative_to(dados).as_posix(), "mode": "100644", "type": "blob", "sha": b["sha"]})
        print(".", end="", flush=True)
    st, t = _gh("POST", f"{base}/git/trees", token, {"tree": arvore})
    if st != 201:
        sys.exit(f"Falha ao montar a árvore: {st} {t}")
    st, c = _gh("POST", f"{base}/git/commits", token, {"message": "Dados iniciais (cifrados)", "tree": t["sha"], "parents": []})
    if st != 201:
        sys.exit(f"Falha ao criar o commit: {st} {c}")
    if ref and isinstance(ref, dict) and ref.get("object"):
        st, r = _gh("PATCH", f"{base}/git/refs/heads/{a.ramo}", token, {"sha": c["sha"], "force": True})
    else:
        st, r = _gh("POST", f"{base}/git/refs", token, {"ref": f"refs/heads/{a.ramo}", "sha": c["sha"]})
    if st not in (200, 201):
        sys.exit(f"Falha ao criar o ramo: {st} {r}")
    print(f"\n{len(arquivos)} arquivos enviados para o ramo '{a.ramo}' de {a.repo}.")


# ------------------------------------------------------------------ servidor de teste (simula a API do GitHub)
class GitFalso:
    """Um ramo só, com histórico de commits em memória e o estado atual gravado em disco."""

    def __init__(self, pasta: Path, inicial: Path):
        self.pasta = pasta
        self.trava = threading.Lock()
        self.blobs: dict[str, bytes] = {}
        self.commits: dict[str, dict[str, str]] = {}
        if not pasta.exists():
            shutil.copytree(inicial, pasta)
        arvore = {}
        for p in pasta.rglob("*"):
            if p.is_file():
                arvore[p.relative_to(pasta).as_posix()] = self._blob(p.read_bytes())
        self.head = self._commit(arvore)

    def _blob(self, dado: bytes) -> str:
        sha = hashlib.sha1(b"blob %d\0" % len(dado) + dado).hexdigest()
        self.blobs[sha] = dado
        return sha

    def _commit(self, arvore) -> str:
        sha = secrets.token_hex(20)
        self.commits[sha] = dict(arvore)
        return sha

    def atual(self, caminho):
        sha = self.commits[self.head].get(caminho)
        return (sha, self.blobs[sha]) if sha else (None, None)

    def gravar(self, caminho, dado: bytes, sha_esperado):
        with self.trava:
            sha, _ = self.atual(caminho)
            if sha and sha_esperado != sha:
                return 409 if sha_esperado else 422, None
            arvore = dict(self.commits[self.head])
            arvore[caminho] = novo = self._blob(dado)
            self.head = self._commit(arvore)
            destino = self.pasta / caminho
            destino.parent.mkdir(parents=True, exist_ok=True)
            destino.write_bytes(dado)
            return 200 if sha else 201, {"content": {"sha": novo, "path": caminho}, "commit": {"sha": self.head}}


def servidor(a):
    pasta = Path(a.pasta).resolve()
    git = GitFalso(pasta / "servidor", pasta / "dados")
    token = os.environ.get("COMPRAS_TOKEN", "teste-local")
    raiz = pasta  # serve o index.html de teste gerado nesta pasta

    class H(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kw):
            super().__init__(*args, directory=str(raiz), **kw)

        def log_message(self, fmt, *args):
            if a.verbose:
                super().log_message(fmt, *args)

        def _json(self, st, obj, extra=None):
            corpo = json.dumps(obj).encode()
            self.send_response(st)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)

        def _api(self, metodo):
            u = urllib.parse.urlparse(self.path)
            partes = u.path.split("/")[5:]  # /api/repos/o/r/...
            if metodo == "PUT" and self.headers.get("Authorization") != f"Bearer {token}":
                return self._json(401, {"message": "Bad credentials"})
            if partes[:3] == ["git", "ref", "heads"]:
                etag = f'"{git.head}"'
                if self.headers.get("If-None-Match") == etag:
                    self.send_response(304)
                    self.end_headers()
                    return None
                return self._json(200, {"object": {"sha": git.head}}, {"ETag": etag})
            if partes[:2] == ["git", "trees"]:
                arvore = git.commits.get(partes[2])
                if arvore is None:
                    return self._json(404, {"message": "Not Found"})
                return self._json(200, {"tree": [{"path": p, "type": "blob", "sha": s} for p, s in sorted(arvore.items())]})
            if partes[:2] == ["git", "blobs"]:
                dado = git.blobs.get(partes[2])
                if dado is None:
                    return self._json(404, {"message": "Not Found"})
                return self._json(200, {"sha": partes[2], "size": len(dado), "encoding": "base64", "content": b64(dado)})
            if partes[:1] == ["contents"]:
                caminho = urllib.parse.unquote("/".join(partes[1:]))
                if metodo == "GET":
                    sha, dado = git.atual(caminho)
                    if sha is None:
                        return self._json(404, {"message": "Not Found"})
                    if "raw" in (self.headers.get("Accept") or ""):
                        self.send_response(200)
                        self.send_header("Content-Type", "application/octet-stream")
                        self.end_headers()
                        self.wfile.write(dado)
                        return None
                    return self._json(200, {"sha": sha, "size": len(dado), "content": b64(dado) if len(dado) < 1_000_000 else ""})
                corpo = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                st, r = git.gravar(caminho, base64.b64decode(corpo["content"]), corpo.get("sha"))
                return self._json(st, r or {"message": "sha mismatch"})
            return self._json(404, {"message": "Not Found"})

        def do_GET(self):  # noqa: N802
            if self.path.startswith("/api/"):
                return self._api("GET")
            if self.path.startswith("/raw/"):
                caminho = urllib.parse.urlparse(self.path).path.split("/", 5)[5]
                _, dado = git.atual(caminho)
                if dado is None:
                    return self._json(404, {"message": "Not Found"})
                self.send_response(200)
                self.send_header("Content-Type", "text/plain")
                self.end_headers()
                self.wfile.write(dado)
                return None
            return super().do_GET()

        def do_PUT(self):  # noqa: N802
            return self._api("PUT")

    print(f"Servidor de teste em http://localhost:{a.porta}/ (dados em {pasta / 'servidor'})")
    ThreadingHTTPServer(("127.0.0.1", a.porta), H).serve_forever()


# ------------------------------------------------------------------ linha de comando
def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--pasta", default=str(RAIZ / ".local"), help="pasta local com a chave mestra e os dados (padrão: .local)")
    sub = p.add_subparsers(dest="cmd", required=True)

    m = sub.add_parser("migrar", help="converte a base antiga em dados cifrados")
    m.add_argument("--db", required=True, help="arquivo SQLite do protótipo (controle_rc.db)")
    m.add_argument("--admin-email", help="e-mail de quem administra o app (recebe senha provisória)")
    m.add_argument("--admin-nome", help="nome de quem administra")
    m.add_argument("--teste", action="store_true", help="cria contas de teste (senha em COMPRAS_SENHA_TESTE)")
    m.add_argument("--substituir", action="store_true")
    m.set_defaults(f=migrar)

    for nome, f, ajuda in (("construir", construir, "gera o index.html cifrado"), ("enviar", enviar, "envia os dados ao ramo de dados")):
        c = sub.add_parser(nome, help=ajuda)
        c.add_argument("--repo", required=True, help="dono/nome do repositório, ex.: ValmirTorres/app-compras-slc-sementes")
        c.add_argument("--ramo", default="dados")
        c.add_argument("--api", default=GITHUB_API)
        c.add_argument("--raw", default=GITHUB_RAW)
        if nome == "construir":
            c.add_argument("--saida", default=str(RAIZ / "index.html"))
        else:
            c.add_argument("--substituir", action="store_true")
        c.set_defaults(f=f)

    s = sub.add_parser("servidor", help="simula o GitHub localmente")
    s.add_argument("--porta", type=int, default=5080)
    s.add_argument("--verbose", action="store_true")
    s.set_defaults(f=servidor)

    a = p.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
