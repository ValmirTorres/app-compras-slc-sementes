"""Ferramentas do app Compras (GitHub Pages + dados cifrados num repositório de dados).

Comandos:
  demo       Cria uma base fictícia (para demonstrar e testar).
  migrar     Converte a base antiga (SQLite do protótipo, com o histórico do SharePoint) em arquivos cifrados.
  construir  Gera o index.html cifrado (a página publicada no GitHub Pages).
  enviar     Envia os arquivos de dados para o ramo "dados" do repositório de dados, pela API do GitHub.
  servidor   Simula o GitHub localmente para testar tudo sem internet.
  acesso     Cria ou renova o login de alguém.
  trocar-chave  Troca a chave mestra: recifra todos os dados e dá senha provisória nova a todos.
  auditoria  Lista o que mudou nos dados e merece um olhar humano.
  conferir   Confere que tudo o que vai para o GitHub está cifrado e abre com a chave.

Tudo o que é sigiloso fica em .local/ (fora do git): a chave mestra, o sal dos e-mails e os dados antes do envio.
O token do GitHub nunca é gravado em arquivo aberto: vem da variável de ambiente COMPRAS_TOKEN e só existe
dentro da página cifrada.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import os
import re
import secrets
import shutil
import sqlite3
import sys
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

RAIZ = Path(__file__).resolve().parent.parent
FONTE = RAIZ / "fonte"
ITER = 600_000
ITER_MAX = 10_000_000
V = 2  # versão do formato cifrado
INATIVIDADE_MIN = 30  # sem uso por este tempo, a sessão fecha
GITHUB_API = "https://api.github.com"
GITHUB_RAW = "https://raw.githubusercontent.com"
# O texto e o autor de cada commit são públicos: nada de e-mail, pessoa, RC ou pedido (o GitHub usaria o dono do token).
MSG = "Atualiza dados"
AUTOR = {"name": "App Compras", "email": "app@example.com"}
CAMINHO_DADO = re.compile(r"^(chaves\.json|cadastros\.json\.enc|montagens\.json\.enc|materiais\.json\.enc|s/\d{4}-\d{2}\.json\.enc|anexos/a_[a-z0-9]+\.enc)$")


# ------------------------------------------------------------------ criptografia (igual a fonte/cripto.js)
def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def aad_arquivo(caminho: str) -> str:
    """Dado associado: amarra o texto cifrado ao caminho do arquivo."""
    return f"compras/v{V}/arquivo/{caminho}"


AAD_PACOTE = f"compras/v{V}/pacote"


def aad_chave(h: str) -> str:
    return f"compras/v{V}/chave/{h}"


def cifrar(k: bytes, dados: bytes, aad: str) -> dict:
    iv = secrets.token_bytes(12)
    return {"v": V, "iv": b64(iv), "ct": b64(AESGCM(k).encrypt(iv, dados, aad.encode()))}


def decifrar(k: bytes, obj: dict, aad: str) -> bytes:
    if obj.get("v") != V:
        raise ValueError("formato desconhecido")
    return AESGCM(k).decrypt(base64.b64decode(obj["iv"]), base64.b64decode(obj["ct"]), aad.encode())


def cifrar_json(k: bytes, dado, aad: str) -> dict:
    return cifrar(k, gzip.compress(json.dumps(dado, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0), aad)


def decifrar_json(k: bytes, obj: dict, aad: str):
    return json.loads(gzip.decompress(decifrar(k, obj, aad)))


def email_hash(email: str, sal: str) -> str:
    return hashlib.sha256(f"{sal}:{email.strip().lower()}".encode()).hexdigest()


def embrulhar(k: bytes, senha: str, h: str) -> dict:
    salt = secrets.token_bytes(16)
    kek = hashlib.pbkdf2_hmac("sha256", senha.encode(), salt, ITER, 32)
    c = cifrar(kek, k, aad_chave(h))
    return {"salt": b64(salt), "iter": ITER, "iv": c["iv"], "w": c["ct"]}


def abrir(entrada: dict, senha: str, h: str) -> bytes:
    if not isinstance(entrada.get("iter"), int) or not ITER <= entrada["iter"] <= ITER_MAX:
        raise ValueError("acesso fora do padrão")
    kek = hashlib.pbkdf2_hmac("sha256", senha.encode(), base64.b64decode(entrada["salt"]), entrada["iter"], 32)
    return decifrar(kek, {"v": V, "iv": entrada["iv"], "ct": entrada["w"]}, aad_chave(h))


def senha_aleatoria() -> str:
    letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    s = "".join(secrets.choice(letras) for _ in range(16))
    return f"{s[:4]}-{s[4:8]}-{s[8:12]}-{s[12:]}"


def chave_mestra(pasta: Path, criar: bool = False) -> tuple[bytes, str]:
    """Chave mestra (32 bytes) e sal dos e-mails desta instalação. Ficam só em .local/."""
    arq, arq_sal = pasta / "chave-mestra.txt", pasta / "sal.txt"
    if arq.exists():
        k = base64.b64decode(arq.read_text().strip())
        if len(k) != 32 or not arq_sal.exists():
            sys.exit(f"{arq} ou {arq_sal} está faltando ou corrompido.")
        return k, arq_sal.read_text().strip()
    if not criar:
        sys.exit(f"Chave mestra não encontrada em {arq}. Rode primeiro 'demo' ou 'migrar'.")
    pasta.mkdir(parents=True, exist_ok=True)
    k, sal = secrets.token_bytes(32), secrets.token_hex(16)
    arq.write_text(b64(k))
    arq_sal.write_text(sal)
    return k, sal


def gravar_base(pasta: Path, k: bytes, sal: str, cad: dict, montagens: list, fatias: dict, acessos: list, materiais: list | None = None) -> Path:
    """Escreve os arquivos cifrados em <pasta>/dados, prontos para 'enviar' ou para o servidor de teste."""
    dados = pasta / "dados"
    if dados.exists():
        shutil.rmtree(dados)
    (dados / "s").mkdir(parents=True)

    def escrever(caminho, obj):
        (dados / caminho).write_text(json.dumps(cifrar_json(k, obj, aad_arquivo(caminho)), separators=(",", ":")), encoding="utf-8")

    escrever("cadastros.json.enc", cad)
    escrever("montagens.json.enc", montagens)
    if materiais:
        escrever("materiais.json.enc", materiais)
    for mes, lista in fatias.items():
        escrever(f"s/{mes}.json.enc", lista)
    chaves = {}
    for u, senha in acessos:
        h = email_hash(u["email"], sal)
        chaves[h] = embrulhar(k, senha, h)
    (dados / "chaves.json").write_text(json.dumps(chaves, indent=1), encoding="utf-8")
    return dados


def _preparar_pasta(a) -> tuple[Path, bytes, str]:
    pasta = Path(a.pasta).resolve()
    if (pasta / "dados").exists() and not a.substituir:
        sys.exit(f"{pasta / 'dados'} já existe. Use --substituir para gerar de novo (a chave mestra é mantida).")
    if a.substituir and (pasta / "servidor").exists():
        shutil.rmtree(pasta / "servidor")  # o servidor de teste recomeça dos dados novos
    k, sal = chave_mestra(pasta, criar=True)
    return pasta, k, sal


def _senha_teste() -> str:
    senha = os.environ.get("COMPRAS_SENHA_TESTE", "")
    if len(senha) < 12:
        sys.exit("Defina COMPRAS_SENHA_TESTE (12 caracteres ou mais) com a senha das contas de teste.")
    return senha


# ------------------------------------------------------------------ demo
def demo(a):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import demo as base_demo  # noqa: PLC0415

    if not a.admin_email and not os.environ.get("COMPRAS_SENHA_TESTE"):
        sys.exit("Informe --admin-email (para publicar) ou defina COMPRAS_SENHA_TESTE (para testar localmente).")
    pasta, k, sal = _preparar_pasta(a)
    cad, montagens, fatias, pessoas, mats = base_demo.gerar()
    # contas fictícias só ganham senha quando há senha de teste; publicado, só o administrador entra
    acessos = [(u, _senha_teste()) for u in pessoas] if os.environ.get("COMPRAS_SENHA_TESTE") else []
    admin = None
    if a.admin_email:
        email = a.admin_email.strip().lower()
        if "@" not in email:
            sys.exit("--admin-email inválido.")
        admin = {"id": "u_admin", "nome": a.admin_nome or email.split("@")[0], "email": email, "cargo": "Administrador",
                 "dep": None, "papel": "admin", "ativo": True, "trocar": True}
        cad["usuarios"].append(admin)
        acessos.append((admin, senha_aleatoria()))
    dados = gravar_base(pasta, k, sal, cad, montagens, fatias, acessos, mats)
    print(f"Base fictícia: {sum(map(len, fatias.values()))} solicitações, {len(acessos)} com acesso. Dados cifrados em {dados}")
    for u, _ in acessos:
        if u is not admin:
            print(f"  {u['email']:28} {u['nome']} ({u['papel']}), senha de COMPRAS_SENHA_TESTE")
    if admin:
        print(f"\nSenha provisória de {admin['email']} (anote; troque no primeiro acesso; ela não é mostrada de novo):\n  {acessos[-1][1]}")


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


RE_COBRAR = re.compile(r"(?:cobrar|cobrado|cobran[çc]a)\s+(?:no|do|ao)?\s*centro\s+([A-Za-z0-9]+)", re.I)
RE_PARA = re.compile(r"^\s*solicitante\s*:\s*([^-\n]+?)\s*(?:-|$)", re.I)


def migrar(a):
    pasta, k, sal = _preparar_pasta(a)
    db = sqlite3.connect(a.db)
    db.row_factory = sqlite3.Row
    q = lambda sql: db.execute(sql).fetchall()  # noqa: E731

    deps = {r["id"]: r["nome"] for r in q("select * from departamentos")}
    centros = {r["id"]: r["codigo"] for r in q("select * from centros")}
    codigos = {c.upper() for c in centros.values()}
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

    def dar_acesso(nome, email, papel, senha=None):
        email = email.strip().lower()
        u = next((x for x in usuarios if x["email"] == email), None) \
            or next((x for x in usuarios if x["nome"].lower() == nome.lower()), None)
        if not u:
            u = {"id": f"u_n{len(usuarios) + 1}", "nome": nome, "cargo": None, "dep": None}
            usuarios.append(u)
        u.update(email=email, papel=papel, ativo=True, trocar=senha is None)
        acessos.append((u, senha or senha_aleatoria()))

    if a.admin_email:
        dar_acesso(a.admin_nome or a.admin_email.split("@")[0], a.admin_email, "admin")
    if a.teste:
        senha = _senha_teste()
        dar_acesso("Administrador (teste)", "admin@exemplo.com", "admin", senha)
        dar_acesso("Comprador (teste)", "compras@exemplo.com", "suprimentos", senha)

    itens = {r["solicitacao_id"]: r for r in q("select * from itens")}
    hist = defaultdict(list)
    for r in q("select * from historico order by criado_em, id"):
        hist[r["solicitacao_id"]].append({"em": _hora(r["criado_em"]), "por": f"u_{r['autor_id']}" if r["autor_id"] else None,
                                          "tipo": r["tipo"], "txt": r["texto"]})
    fatias = defaultdict(list)
    consolidados = defaultdict(int)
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
        # o que a lista do SharePoint deixava em "Qualquer outra informação" vira campo próprio
        obs = reg["obs"] or ""
        if (m := RE_COBRAR.search(obs)) and m.group(1).upper() in codigos and m.group(1).upper() != (reg["centro"] or "").upper():
            reg["cobrar"] = m.group(1).upper()
            consolidados["centro de custo"] += 1
        if m := RE_PARA.search(obs):
            reg["para"] = m.group(1).strip().title()
            consolidados["pedido para outra pessoa"] += 1
        if not reg["link"] and (m := re.search(r"https?://\S+", obs)):
            reg["link"] = m.group(0)
            consolidados["link de referência"] += 1
        fatias[criado[:7]].append({k2: v for k2, v in reg.items() if (v is not None and v != "") or k2 in ("anexos", "hist")})

    cad = {
        "usuarios": usuarios,
        "departamentos": [{"nome": r["nome"], "ativo": bool(r["ativo"])} for r in q("select * from departamentos order by nome")],
        "centros": [{"codigo": r["codigo"], "descricao": r["descricao"], "ativo": bool(r["ativo"])} for r in q("select * from centros order by codigo")],
        "unidades": [{"sigla": r["sigla"], "nome": r["nome"], "grupo": r["grupo"], "ativo": bool(r["ativo"])} for r in q("select * from unidades order by id")],
        "motivos": [{"nome": r["nome"], "ativo": bool(r["ativo"])} for r in q("select * from motivos_atraso order by id")],
        "parametros": {r["chave"]: int(r["valor"]) for r in q("select * from config") if str(r["valor"]).isdigit()},
    }
    dados = gravar_base(pasta, k, sal, cad, [], fatias, acessos)
    print(f"Pronto: {sum(map(len, fatias.values()))} solicitações em {len(fatias)} arquivos, "
          f"{len(usuarios)} pessoas, {len(acessos)} com acesso. Dados cifrados em {dados}")
    if consolidados:
        print("Tirado das observações para campos próprios: " + ", ".join(f"{n} ({q2})" for n, q2 in consolidados.items()))
    if acessos and not a.teste:
        print("\nSenha provisória (anote e troque no primeiro acesso; ela não é mostrada de novo):")
        for u, senha in acessos:
            print(f"  {u['email']}: {senha}")


# ------------------------------------------------------------------ construir
def _sha(txt: str) -> str:
    return "'sha256-" + b64(hashlib.sha256(txt.encode()).digest()) + "'"


def _token_da_pagina(k: bytes, saida: Path) -> str:
    try:
        atual = saida.read_text(encoding="utf-8")
        marca = '<script id="pacote" type="application/json">'
        ini = atual.index(marca) + len(marca)
        return decifrar_json(k, json.loads(atual[ini:atual.index("</script>", ini)]), AAD_PACOTE)["config"]["token"]
    except Exception:  # noqa: BLE001 (página de outra chave mestra, ou que não existe)
        return ""


def construir(a):
    pasta = Path(a.pasta).resolve()
    k, sal = chave_mestra(pasta)
    saida = Path(a.saida).resolve()
    token = os.environ.get("COMPRAS_TOKEN", "").strip()
    if not token and saida.exists() and (token := _token_da_pagina(k, saida)):
        print("Usando o token que já estava na página atual.")
    if not token:
        sys.exit("Defina a variável de ambiente COMPRAS_TOKEN com o token do GitHub (só para esta janela do terminal).")
    js = "\n".join((FONTE / f).read_text(encoding="utf-8") for f in ("armazenamento.js", "regras.js", "planilhas.js", "app.js", "importacoes.js", "gestao.js", "inicio.js"))
    pacote = cifrar_json(k, {"js": js, "config": {"token": token}}, AAD_PACOTE)
    publico = {"repo": a.repo, "ramo": a.ramo, "api": a.api, "raw": a.raw, "sal": sal, "inatividade": INATIVIDADE_MIN}

    def seguro(txt: str) -> str:
        return txt.replace("</", "<\\/")

    html = (FONTE / "casca.html").read_text(encoding="utf-8")
    for marca, valor in (("/*CSS*/", (FONTE / "app.css").read_text(encoding="utf-8")),
                         ("/*CRIPTO*/", (FONTE / "cripto.js").read_text(encoding="utf-8")),
                         ("/*CONFIG*/", seguro(json.dumps(publico))),
                         ("/*PACOTE*/", json.dumps(pacote))):
        assert html.count(marca) == 1, marca
        assert "</script" not in valor.lower() and "</style" not in valor.lower(), marca
        html = html.replace(marca, valor)

    # Política de segurança: só rodam os scripts desta página (conferidos por hash), só conversa com o repositório de
    # dados (e não com o GitHub inteiro: com outro token, um código injetado poderia mandar dados para outro repositório),
    # nada de formulários enviados para fora, nada de plugins ou molduras.
    scripts = re.findall(r"<script>(.*?)</script>", html, re.S)
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", a.repo):
        sys.exit("--repo deve ser dono/nome.")
    conexoes = f"{a.api}/repos/{a.repo}/ {a.raw}/{a.repo}/"
    csp = ("default-src 'none'; "
           f"script-src {' '.join(_sha(s) for s in [*scripts, js])}; "
           "style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; "
           f"img-src data: blob:; connect-src {conexoes}; base-uri 'none'; form-action 'none'; object-src 'none'")
    html = html.replace("<!--CSP-->", f'<meta http-equiv="Content-Security-Policy" content="{csp}">', 1)
    saida.write_text(html, encoding="utf-8", newline="\n")
    print(f"Página gerada: {saida} ({len(html) // 1024} KB). Dados em {a.repo}, ramo {a.ramo}.")


# ------------------------------------------------------------------ conferir
def _conferir_pagina(html: str, k: bytes, pasta: Path) -> list[str]:
    """A página publicada: política de segurança certa e nenhum segredo, e-mail ou trecho do app aberto."""
    ruins = []
    m = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)">', html)
    if not m:
        return ["página sem política de segurança (CSP)"]
    csp = {x.split()[0]: x.split()[1:] for x in m.group(1).split(";") if x.strip()}
    if csp.get("default-src") != ["'none'"]:
        ruins.append("CSP: default-src deveria ser 'none'")
    if any(not x.startswith("'sha256-") for x in csp.get("script-src", ["?"])):
        ruins.append("CSP: script-src aceita algo além dos hashes desta página")
    if html.index(m.group(0)) > html.index("<script"):
        ruins.append("CSP: vem depois de um script")
    for s in re.findall(r"<script>(.*?)</script>", html, re.S):
        if _sha(s) not in csp.get("script-src", []):
            ruins.append("CSP: há um script na página sem hash")
    if any(len(urllib.parse.urlparse(x).path.strip("/").split("/")) < 2 or not x.endswith("/") for x in csp.get("connect-src", ["?"])):
        ruins.append("CSP: connect-src não está preso ao repositório de dados")
    if re.search(r"github_pat_|gh[pousr]_[A-Za-z0-9]{20}", html):
        ruins.append("há um token do GitHub aberto na página!")
    try:
        marca = '<script id="pacote" type="application/json">'
        ini = html.index(marca) + len(marca)
        conf = decifrar_json(k, json.loads(html[ini:html.index("</script>", ini)]), AAD_PACOTE)["config"]
        if conf["token"] in html:
            ruins.append("o token aparece aberto na página!")
    except Exception:  # noqa: BLE001
        ruins.append("o pacote da página não abre com a chave mestra atual (reconstrua a página)")
    if re.search(r'"w":\s*"', html):
        ruins.append("a página leva uma cópia das senhas embrulhadas")
    for palavra in ("Dados.todas", "PAGINAS", 'token":'):
        if palavra in html:
            ruins.append(f"trecho do app aparece aberto na página: {palavra}")
    arq = pasta / "dados" / "cadastros.json.enc"
    if arq.exists():
        try:
            cad = decifrar_json(k, json.loads(arq.read_text(encoding="utf-8")), aad_arquivo("cadastros.json.enc"))
            if any(u.get("email") and u["email"] in html for u in cad["usuarios"]):
                ruins.append("há e-mail de usuário aberto na página")
        except Exception:  # noqa: BLE001
            ruins.append("não consegui abrir os cadastros locais para procurar e-mails na página")
    return ruins


def conferir(a):
    """Lê tudo o que iria para o GitHub e confirma: só texto cifrado, que abre com a chave certa no lugar certo."""
    pasta = Path(a.pasta).resolve()
    k, sal = chave_mestra(pasta)
    problemas = []
    alvos = [pasta / "servidor"] if (pasta / "servidor").exists() else []
    alvos.append(pasta / "dados")
    for raiz in alvos:
        for p in sorted(raiz.rglob("*")):
            if not p.is_file():
                continue
            caminho = p.relative_to(raiz).as_posix()
            if not CAMINHO_DADO.match(caminho):
                problemas.append(f"arquivo inesperado: {raiz.name}/{caminho}")
                continue
            obj = json.loads(p.read_text(encoding="utf-8"))
            if caminho == "chaves.json":
                for h, e in obj.items():
                    if set(e) != {"salt", "iter", "iv", "w"} or not isinstance(e["iter"], int) or not ITER <= e["iter"] <= ITER_MAX or not re.fullmatch(r"[0-9a-f]{64}", h):
                        problemas.append(f"{raiz.name}/chaves.json: entrada fora do padrão")
                continue
            try:
                decifrar(k, obj, aad_arquivo(caminho))
            except Exception:  # noqa: BLE001
                problemas.append(f"não abre (ou foi trocado de lugar): {raiz.name}/{caminho}")
            texto = p.read_text(encoding="utf-8")
            if set(json.loads(texto)) != {"v", "iv", "ct"}:
                problemas.append(f"tem campos abertos além do texto cifrado: {raiz.name}/{caminho}")
    pagina = Path(a.pagina).resolve() if a.pagina else None
    if pagina and pagina.exists():
        problemas += _conferir_pagina(pagina.read_text(encoding="utf-8"), k, pasta)
    if problemas:
        print("PROBLEMAS:\n  " + "\n  ".join(problemas))
        sys.exit(1)
    print(f"Tudo certo: {sum(1 for r in alvos for p in r.rglob('*') if p.is_file())} arquivos de dados cifrados e "
          f"amarrados ao seu caminho{'; página com CSP e sem nada aberto' if pagina else ''}.")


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
        sys.exit(f"Nada para enviar em {dados}. Rode 'demo' ou 'migrar' antes.")
    base = f"{a.api}/repos/{a.repo}"
    st, ref = _gh("GET", f"{base}/git/ref/heads/{a.ramo}", token)
    if st == 200 and not a.substituir:
        sys.exit(f"O ramo '{a.ramo}' já existe no GitHub. Para trocar os dados de lá pelos locais, use --substituir.")
    if st == 409:
        sys.exit("O repositório de dados está vazio. Crie-o com 'Add a README' marcado e tente de novo.")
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
    pais = [ref["object"]["sha"]] if isinstance(ref, dict) and ref.get("object") else []
    st, c = _gh("POST", f"{base}/git/commits", token, {"message": MSG, "tree": t["sha"], "parents": pais, "author": AUTOR, "committer": AUTOR})
    if st != 201:
        sys.exit(f"Falha ao criar o commit: {st} {c}")
    if pais:  # avança o ramo sem reescrever o histórico (funciona com a regra que bloqueia force push)
        st, r = _gh("PATCH", f"{base}/git/refs/heads/{a.ramo}", token, {"sha": c["sha"], "force": False})
    else:
        st, r = _gh("POST", f"{base}/git/refs", token, {"ref": f"refs/heads/{a.ramo}", "sha": c["sha"]})
    if st not in (200, 201):
        sys.exit(f"Falha ao atualizar o ramo: {st} {r}")
    print(f"\n{len(arquivos)} arquivos enviados para o ramo '{a.ramo}' de {a.repo}.")


# ------------------------------------------------------------------ acesso (cria ou renova o login de alguém, direto no GitHub)
def _ler_arquivo_gh(base, caminho, ramo, token):
    st, r = _gh("GET", f"{base}/contents/{caminho}?ref={ramo}", token)
    if st != 200:
        sys.exit(f"Não consegui ler {caminho} do GitHub: {st} {r}")
    return json.loads(base64.b64decode(r["content"])), r["sha"]


def _gravar_arquivo_gh(base, caminho, ramo, token, obj, sha):
    corpo = {"message": MSG, "author": AUTOR, "committer": AUTOR, "branch": ramo,
             "content": base64.b64encode(json.dumps(obj, separators=(",", ":")).encode()).decode()}
    if sha:  # sem sha: arquivo novo
        corpo["sha"] = sha
    st, r = _gh("PUT", f"{base}/contents/{caminho}", token, corpo)
    if st not in (200, 201):
        sys.exit(f"Não consegui gravar {caminho}: {st} {r}. Rode de novo.")


def acesso(a):
    token = os.environ.get("COMPRAS_TOKEN", "").strip()
    if not token:
        sys.exit("Defina a variável de ambiente COMPRAS_TOKEN.")
    email = a.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        sys.exit("E-mail inválido.")
    pasta = Path(a.pasta).resolve()
    k, sal = chave_mestra(pasta)
    base = f"{a.api}/repos/{a.repo}"

    cad_cifrado, sha_cad = _ler_arquivo_gh(base, "cadastros.json.enc", a.ramo, token)
    cad = decifrar_json(k, cad_cifrado, aad_arquivo("cadastros.json.enc"))
    u = next((x for x in cad["usuarios"] if (x.get("email") or "").lower() == email), None)
    if u is None and a.novo_email:
        sys.exit(f"Não há ninguém com o e-mail {email} para trocar.")
    if u is None:
        if not a.nome:
            sys.exit("Pessoa nova: informe --nome.")
        u = {"id": f"u_{secrets.token_hex(4)}", "nome": a.nome, "email": email, "cargo": None, "dep": a.dep}
        cad["usuarios"].append(u)
    if a.nome:
        u["nome"] = a.nome
    if a.dep:
        u["dep"] = a.dep
    if a.papel:
        u["papel"] = a.papel
    u.setdefault("papel", "solicitante")
    u.update(ativo=True, trocar=True)

    chaves, sha_ch = _ler_arquivo_gh(base, "chaves.json", a.ramo, token)
    if a.novo_email:
        # troca o e-mail da mesma pessoa: mantém id, histórico e solicitações; o login antigo deixa de valer
        novo = a.novo_email.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", novo):
            sys.exit("Novo e-mail inválido.")
        if any((x.get("email") or "").lower() == novo and x is not u for x in cad["usuarios"]):
            sys.exit(f"Já existe outra pessoa com {novo}.")
        chaves.pop(email_hash(email, sal), None)
        u["email"] = email = novo

    senha = senha_aleatoria()
    h = email_hash(email, sal)
    chaves[h] = embrulhar(k, senha, h)
    # primeiro as chaves: se o segundo passo falhar, rodar de novo só refaz
    _gravar_arquivo_gh(base, "chaves.json", a.ramo, token, chaves, sha_ch)
    _gravar_arquivo_gh(base, "cadastros.json.enc", a.ramo, token,
                       cifrar_json(k, cad, aad_arquivo("cadastros.json.enc")), sha_cad)

    # cópia local em dia, para 'conferir'
    dados = pasta / "dados"
    if dados.exists():
        (dados / "chaves.json").write_text(json.dumps(chaves, indent=1), encoding="utf-8")

    papel = {"admin": "Administrador", "suprimentos": "Comprador", "gestor": "Gestor", "solicitante": "Solicitante"}[u["papel"]]
    print(f"\nLogin pronto: {u['nome']} ({papel})")
    print(f"E-mail:          {email}")
    print(f"Senha provisória (copie só os caracteres, sem espaços; é trocada no primeiro acesso):")
    print(senha)


# ------------------------------------------------------------------ trocar-chave (revogação de verdade)
def _chaves_antigas(pasta: Path) -> list[bytes]:
    return [base64.b64decode(p.read_text().strip()) for p in sorted((pasta / "chaves-antigas").glob("*.txt"), reverse=True)]


def trocar_chave(a):
    """Tirar o acesso impede o login, mas quem já entrou pode ter guardado a chave mestra, e as versões antigas de
    chaves.json continuam no histórico público. Este comando cria outra chave mestra, recifra todos os arquivos com ela
    numa gravação só e dá senha provisória nova a quem tem acesso. O que já foi publicado com a chave antiga continua
    legível para quem a guardou; o que vier depois, não."""
    token = os.environ.get("COMPRAS_TOKEN", "").strip()
    if not token:
        sys.exit("Defina a variável de ambiente COMPRAS_TOKEN.")
    pasta = Path(a.pasta).resolve()
    velha, sal = chave_mestra(pasta)
    base = f"{a.api}/repos/{a.repo}"
    st, ref = _gh("GET", f"{base}/git/ref/heads/{a.ramo}", token)
    if st != 200:
        sys.exit(f"Não achei o ramo '{a.ramo}' em {a.repo}: {st} {ref}")
    pai = ref["object"]["sha"]
    st, arv = _gh("GET", f"{base}/git/trees/{pai}?recursive=1", token)
    if st != 200 or arv.get("truncated"):
        sys.exit(f"Não consegui listar os arquivos: {st}")
    nova = secrets.token_bytes(32)
    novos: dict[str, bytes] = {}
    cad = None
    caminhos = [x for x in arv["tree"] if x["type"] == "blob" and CAMINHO_DADO.match(x["path"]) and x["path"] != "chaves.json"]
    for x in caminhos:
        st, b = _gh("GET", f"{base}/git/blobs/{x['sha']}", token)
        if st != 200:
            sys.exit(f"Não consegui ler {x['path']}: {st}. Nada foi mudado.")
        aad = aad_arquivo(x["path"])
        try:
            claro = decifrar(velha, json.loads(base64.b64decode(b["content"])), aad)
        except Exception:  # noqa: BLE001
            sys.exit(f"{x['path']} não abre com a chave mestra atual. Nada foi mudado; rode 'auditoria' para ver desde quando.")
        if x["path"] == "cadastros.json.enc":
            cad = json.loads(gzip.decompress(claro))
            continue
        novos[x["path"]] = json.dumps(cifrar(nova, claro, aad), separators=(",", ":")).encode()
    if cad is None:
        sys.exit("O repositório de dados não tem cadastros.json.enc. Nada foi mudado.")
    acessos, chaves = [], {}
    for u in cad["usuarios"]:
        if u.get("ativo") and u.get("email"):
            senha, h = senha_aleatoria(), email_hash(u["email"], sal)
            chaves[h] = embrulhar(nova, senha, h)
            u["trocar"] = True
            acessos.append((u, senha))
    if not any(u.get("papel") == "admin" for u, _ in acessos):
        sys.exit("Nenhum administrador com acesso ativo: ninguém conseguiria administrar depois. Nada foi mudado.")
    novos["cadastros.json.enc"] = json.dumps(cifrar_json(nova, cad, aad_arquivo("cadastros.json.enc")), separators=(",", ":")).encode()
    novos["chaves.json"] = json.dumps(chaves, indent=1).encode()

    # a chave nova é guardada antes de ir para o GitHub: se algo falhar no meio, ela não se perde
    arq = pasta / "chave-mestra.txt"
    pendente = pasta / "chave-mestra.nova.txt"
    pendente.write_text(b64(nova))
    arvore = []
    for caminho, dado in sorted(novos.items()):
        st, b = _gh("POST", f"{base}/git/blobs", token, {"content": b64(dado), "encoding": "base64"})
        if st != 201:
            sys.exit(f"Falha ao enviar {caminho}: {st}. O ramo não mudou.")
        arvore.append({"path": caminho, "mode": "100644", "type": "blob", "sha": b["sha"]})
    st, t = _gh("POST", f"{base}/git/trees", token, {"tree": arvore})
    if st != 201:
        sys.exit(f"Falha ao montar a árvore: {st}. O ramo não mudou.")
    st, c = _gh("POST", f"{base}/git/commits", token, {"message": MSG, "tree": t["sha"], "parents": [pai], "author": AUTOR, "committer": AUTOR})
    if st != 201:
        sys.exit(f"Falha ao criar o commit: {st}. O ramo não mudou.")
    st, r = _gh("PATCH", f"{base}/git/refs/heads/{a.ramo}", token, {"sha": c["sha"], "force": False})
    if st != 200:
        sys.exit(f"Alguém gravou enquanto a troca rodava, ou o GitHub recusou ({st}). O ramo não mudou; rode de novo.")

    antigas = pasta / "chaves-antigas"  # a auditoria precisa delas para ler o histórico
    antigas.mkdir(exist_ok=True)
    arq.replace(antigas / f"{len(list(antigas.glob('*.txt'))) + 1:03d}.txt")
    pendente.replace(arq)
    dados = pasta / "dados"
    if dados.exists():
        shutil.rmtree(dados)
    for caminho, dado in novos.items():
        destino = dados / caminho
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_bytes(dado)
    print(f"\nChave mestra trocada: {len(novos)} arquivos recifrados. Senhas provisórias (não são mostradas de novo):")
    for u, senha in acessos:
        print(f"  {u['email']}: {senha}")
    print("\nFalta reconstruir e publicar a página: até lá ninguém consegue entrar.")


# ------------------------------------------------------------------ valores-demo (valor do pedido nas solicitações fictícias)
def valores_demo(a):
    """Lança um valor de pedido fictício nas solicitações da base de demonstração que já têm pedido e ainda não têm valor.
    Só mexe nas solicitações criadas pelo 'demo' (id s_d...); as criadas por pessoas no app ficam como estão."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import demo as base_demo  # noqa: PLC0415
    token = os.environ.get("COMPRAS_TOKEN", "").strip()
    if not token:
        sys.exit("Defina a variável de ambiente COMPRAS_TOKEN.")
    k, _ = chave_mestra(Path(a.pasta).resolve())
    base = f"{a.api}/repos/{a.repo}"
    st, ref = _gh("GET", f"{base}/git/ref/heads/{a.ramo}", token)
    if st != 200:
        sys.exit(f"Não achei o ramo '{a.ramo}' em {a.repo}: {st} {ref}")
    st, arv = _gh("GET", f"{base}/git/trees/{ref['object']['sha']}?recursive=1", token)
    if st != 200:
        sys.exit(f"Não consegui listar os arquivos: {st} {arv}")
    meses = sorted(x["path"] for x in arv["tree"] if re.fullmatch(r"s/\d{4}-\d{2}\.json\.enc", x["path"]))
    total = 0
    for caminho in meses:
        obj, sha = _ler_arquivo_gh(base, caminho, a.ramo, token)
        lista = decifrar_json(k, obj, aad_arquivo(caminho))
        mudou = 0
        for s in lista:
            if not str(s.get("id", "")).startswith("s_d") or not s.get("oc") or s.get("oc_valor") is not None:
                continue
            v = base_demo.valor_pedido(s)
            if v:
                s.update(v)
                mudou += 1
        if mudou:
            _gravar_arquivo_gh(base, caminho, a.ramo, token, cifrar_json(k, lista, aad_arquivo(caminho)), sha)
            total += mudou
        print(f"{caminho}: {mudou} atualizadas")
    print(f"\nPronto: {total} solicitações fictícias ganharam valor de pedido.")


# ------------------------------------------------------------------ cadastros-demo (contas, centros de custo, materiais e coordenadores fictícios)
def cadastros_demo(a):
    """Enche os cadastros novos com dados fictícios enquanto os reais não chegam. Não troca nada que já esteja preenchido
    e só mexe nas solicitações da base de demonstração (id s_d...). O token vem de COMPRAS_TOKEN ou da página já publicada."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import demo as base_demo  # noqa: PLC0415
    k, _ = chave_mestra(Path(a.pasta).resolve())
    token = os.environ.get("COMPRAS_TOKEN", "").strip() or _token_da_pagina(k, Path(a.pagina).resolve())
    if not token:
        sys.exit("Defina a variável de ambiente COMPRAS_TOKEN.")
    base = f"{a.api}/repos/{a.repo}"
    st, ref = _gh("GET", f"{base}/git/ref/heads/{a.ramo}", token)
    if st != 200:
        sys.exit(f"Não achei o ramo '{a.ramo}' em {a.repo}: {st} {ref}")
    st, arv = _gh("GET", f"{base}/git/trees/{ref['object']['sha']}?recursive=1", token)
    if st != 200:
        sys.exit(f"Não consegui listar os arquivos: {st} {arv}")
    arquivos = {x["path"] for x in arv["tree"]}
    lidos = {}
    for caminho in sorted(p for p in arquivos if re.fullmatch(r"s/\d{4}-\d{2}\.json\.enc", p)):
        obj, sha = _ler_arquivo_gh(base, caminho, a.ramo, token)
        lidos[caminho] = (decifrar_json(k, obj, aad_arquivo(caminho)), sha)

    caminho = "cadastros.json.enc"
    obj, sha = _ler_arquivo_gh(base, caminho, a.ramo, token)
    cad = decifrar_json(k, obj, aad_arquivo(caminho))
    if base_demo.completar_cadastros(cad):
        _gravar_arquivo_gh(base, caminho, a.ramo, token, cifrar_json(k, cad, aad_arquivo(caminho)), sha)
        print("Contas, centros de custo e coordenadores fictícios incluídos.")
    caminho = "materiais.json.enc"
    if caminho in arquivos:
        obj, _ = _ler_arquivo_gh(base, caminho, a.ramo, token)
        mats = decifrar_json(k, obj, aad_arquivo(caminho))
    else:
        mats = base_demo.materiais([s for lista, _ in lidos.values() for s in lista])
        _gravar_arquivo_gh(base, caminho, a.ramo, token, cifrar_json(k, mats, aad_arquivo(caminho)), None)
        print(f"{len(mats)} materiais fictícios incluídos.")
    por_titulo = {m.get("descricao"): m for m in mats}
    total = 0
    for caminho, (lista, sha) in lidos.items():
        n = sum(base_demo.completar_solicitacao(s, por_titulo, date.today()) for s in lista)
        if n:
            _gravar_arquivo_gh(base, caminho, a.ramo, token, cifrar_json(k, lista, aad_arquivo(caminho)), sha)
            total += n
    print(f"Pronto: {total} solicitações fictícias completadas.")


# ------------------------------------------------------------------ auditoria (o que mudou nos dados, e se foi pelo app)
CAMPOS_VIGIADOS = ("por", "qtd", "preco", "titulo", "un", "rc", "item_rc", "oc", "oc_valor", "oc_moeda", "forn",
                   "rec", "data_rec", "nota", "cancelada", "centro", "cobrar", "dep", "coord", "data_fat", "conta", "cc", "precisa", "prio", "sla_ini", "sla_ped_ini")


def _git(pasta: Path, *args: str) -> str:
    import subprocess  # noqa: PLC0415
    r = subprocess.run(["git", "-c", "http.sslBackend=schannel", "-c", "core.quotepath=off", "-c", "core.longpaths=true", *args], cwd=pasta,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        sys.exit(f"git {' '.join(args[:2])} falhou: {r.stderr.strip()}")
    return r.stdout


def auditoria(a):
    """Percorre o histórico do ramo de dados (que não pode ser reescrito) e lista o que merece um olhar humano:
    perfis e acessos que mudaram, senhas trocadas, solicitações apagadas, campos importantes alterados sem
    registro no histórico da solicitação (sinal de edição feita fora do app, com o token) e histórico apagado.
    O repositório de dados é público e cifrado: a cópia é feita sem token, e a chave mestra local decifra."""
    pasta = Path(a.pasta).resolve()
    k, sal = chave_mestra(pasta)
    todas_k = [k, *_chaves_antigas(pasta)]  # o histórico de antes de uma troca só abre com a chave da época
    origem = a.origem or f"https://github.com/{a.repo}.git"
    # numa pasta curta: dentro de .local o caminho pode passar do limite do git no Windows (o conteúdo é público e cifrado)
    copia = Path(tempfile.gettempdir()) / "compras-auditoria" / re.sub(r"[^A-Za-z0-9_.-]+", "_", a.repo or Path(origem).name)
    if (copia / ".git").exists():
        _git(copia, "fetch", "--quiet", "origin", f"+refs/heads/{a.ramo}:refs/remotes/origin/{a.ramo}")
    else:
        copia.parent.mkdir(parents=True, exist_ok=True)
        _git(copia.parent, "clone", "--quiet", "--no-checkout", "--single-branch", "--branch", a.ramo, origem, copia.name)
    ref = f"origin/{a.ramo}"
    linhas = _git(copia, "log", "--reverse", "--format=%H|%cI|%s", ref).splitlines()

    def ler(sha, caminho):
        import subprocess  # noqa: PLC0415
        r = subprocess.run(["git", "-c", "core.longpaths=true", "show", f"{sha}:{caminho}"], cwd=copia, capture_output=True)
        if r.returncode != 0:
            erro = r.stderr.decode("utf-8", "replace")
            if "does not exist" in erro or "exists on disk" in erro:
                return None  # o arquivo ainda não existia nesta gravação
            sys.exit(f"git show falhou em {caminho}: {erro.strip()}")
        obj = json.loads(r.stdout)
        if not caminho.endswith(".enc"):
            return obj
        for i, kk in enumerate(todas_k):
            try:
                return decifrar_json(kk, obj, aad_arquivo(caminho))
            except Exception:  # noqa: BLE001
                if i == len(todas_k) - 1:
                    raise
        return None

    vistos = defaultdict(list)  # caminho -> identificadores das versões anteriores
    anterior = {}  # caminho -> dado na versão anterior
    nomes = {}     # email_hash -> "nome <email>"
    achados = []

    def achar(quando, msg, txt):
        if not a.desde or quando[:10] >= a.desde:
            achados.append(f"{quando[:16].replace('T', ' ')}  [{msg}]  {txt}")

    for n, linha in enumerate(linhas):
        sha, quando, msg = linha.split("|", 2)
        primeiro = n == 0  # a primeira gravação só serve de ponto de partida
        if primeiro:
            mudados = _git(copia, "ls-tree", "-r", "--name-only", sha).splitlines()
        else:
            mudados = [x for x in _git(copia, "show", "--format=", "--name-only", sha).splitlines() if x]
        for caminho in mudados:
            if not CAMINHO_DADO.match(caminho) or caminho.startswith("anexos/"):
                continue
            try:
                novo = ler(sha, caminho)
            except Exception:  # noqa: BLE001
                achar(quando, msg, f"{caminho}: conteúdo que a chave mestra não abre (forjado ou corrompido)")
                continue
            # cada gravação usa um IV novo, então o app nunca repete um arquivo byte a byte: se repetiu, alguém pegou
            # uma versão antiga (que é autêntica e abre normalmente) e a colocou de volta
            blob = _git(copia, "rev-parse", f"{sha}:{caminho}").strip() if novo is not None else None
            if blob and blob in vistos[caminho][:-1]:
                achar(quando, msg, f"{caminho}: voltou a uma versão antiga, idêntica (dados desfeitos por fora do app)")
            if blob:
                vistos[caminho].append(blob)
            velho = anterior.get(caminho)
            anterior[caminho] = novo
            if caminho == "cadastros.json.enc":
                for u in (novo or {}).get("usuarios", []):
                    if isinstance(u, dict) and u.get("email"):
                        nomes[email_hash(u["email"], sal)] = f"{u.get('nome')} <{u['email']}>"
            if primeiro:
                continue
            if caminho == "cadastros.json.enc":
                antes = {u["id"]: u for u in (velho or {}).get("usuarios", []) if isinstance(u, dict) and "id" in u}
                for u in (novo or {}).get("usuarios", []):
                    if not isinstance(u, dict):
                        continue
                    v = antes.get(u.get("id"))
                    if v is None:
                        achar(quando, msg, f"pessoa nova: {u.get('nome')} <{u.get('email')}>, perfil {u.get('papel')}")
                        continue
                    for campo in ("papel", "ativo", "email"):
                        if v.get(campo) != u.get(campo):
                            achar(quando, msg, f"{u.get('nome')}: {campo} {v.get(campo)!r} -> {u.get(campo)!r}")
                for uid in set(antes) - {u.get("id") for u in (novo or {}).get("usuarios", []) if isinstance(u, dict)}:
                    achar(quando, msg, f"pessoa apagada do cadastro: {antes[uid].get('nome')}")
            elif caminho == "chaves.json":
                velho, novo = velho or {}, novo or {}
                for h in novo.keys() - velho.keys():
                    achar(quando, msg, f"acesso criado: @@{h}@@")
                for h in velho.keys() - novo.keys():
                    achar(quando, msg, f"acesso removido: @@{h}@@")
                for h in novo.keys() & velho.keys():
                    if novo[h] != velho[h]:
                        achar(quando, msg, f"senha trocada: @@{h}@@")
            elif caminho.startswith("s/"):
                antes = {s["id"]: s for s in (velho or []) if isinstance(s, dict) and "id" in s}
                depois = {s["id"]: s for s in (novo or []) if isinstance(s, dict) and "id" in s}
                for sid in antes.keys() - depois.keys():
                    achar(quando, msg, f"solicitação apagada: {antes[sid].get('cod')} {antes[sid].get('titulo')}")
                for sid in antes.keys() & depois.keys():
                    s0, s1 = antes[sid], depois[sid]
                    h0, h1 = s0.get("hist") or [], s1.get("hist") or []
                    rot = f"{s1.get('cod')} {s1.get('titulo')}"
                    if len(h1) < len(h0) or h1[:len(h0)] != h0:
                        achar(quando, msg, f"{rot}: histórico apagado ou reescrito")
                    mud = [c for c in CAMPOS_VIGIADOS if s0.get(c) != s1.get(c)]
                    if mud and len(h1) <= len(h0):
                        achar(quando, msg, f"{rot}: {', '.join(f'{c} {s0.get(c)!r} -> {s1.get(c)!r}' for c in mud)} sem registro no histórico")

    # acesso que abre a chave mas não é de ninguém ativo: sobra de e-mail trocado ou porta deixada aberta de propósito
    ativos = {email_hash(u["email"], sal) for u in (anterior.get("cadastros.json.enc") or {}).get("usuarios", [])
              if isinstance(u, dict) and u.get("email") and u.get("ativo")}
    for h in (anterior.get("chaves.json") or {}).keys() - ativos:
        achados.append(f"AGORA  acesso sem pessoa ativa: @@{h}@@ (retire de chaves.json)")

    import datetime  # noqa: PLC0415
    # os nomes só são conhecidos depois de ler todos os cadastros (o acesso é gravado antes da pessoa)
    achados = [re.sub(r"@@([0-9a-f]{64})@@", lambda m: nomes.get(m.group(1), f"e-mail desconhecido ({m.group(1)[:10]}…)"), x) for x in achados]
    (pasta / "auditoria").mkdir(parents=True, exist_ok=True)
    rel = pasta / "auditoria" / f"relatorio-{datetime.date.today().isoformat()}.txt"
    cab = (f"Auditoria de {a.repo or origem}, ramo {a.ramo}: {len(linhas)} gravações"
           f"{f' (achados desde {a.desde})' if a.desde else ''}.\n"
           "Itens com 'sem registro no histórico', 'histórico apagado', 'conteúdo que a chave não abre' ou mudanças de perfil\n"
           "e senha que você não reconhece indicam mudança feita fora do app. Tudo pode ser desfeito: o histórico do ramo não\n"
           "pode ser reescrito, então a versão anterior de cada arquivo continua lá.\n\n")
    rel.write_text(cab + ("\n".join(achados) or "Nada fora do comum.") + "\n", encoding="utf-8")
    print(cab + ("\n".join(achados[-200:]) or "Nada fora do comum."))
    print(f"\nRelatório completo em {rel}")


# ------------------------------------------------------------------ servidor de teste (simula a API do GitHub)
class GitFalso:
    """Um ramo só, com histórico de commits em memória e o estado atual gravado em disco."""

    def __init__(self, pasta: Path, inicial: Path):
        self.pasta = pasta
        self.trava = threading.Lock()
        self.blobs: dict[str, bytes] = {}
        self.commits: dict[str, dict[str, str]] = {}
        self.arvores: dict[str, dict[str, str]] = {}
        self.pais: dict[str, list[str]] = {}
        if not pasta.exists():
            shutil.copytree(inicial, pasta)
        arvore = {}
        for p in pasta.rglob("*"):
            if p.is_file():
                arvore[p.relative_to(pasta).as_posix()] = self._blob(p.read_bytes())
        self.head = self._commit(arvore)

    def _blob(self, dado: bytes) -> str:
        sha = hashlib.sha1(b"blob %d\0" % len(dado) + dado).hexdigest()  # noqa: S324 (é o formato do git)
        self.blobs[sha] = dado
        return sha

    def _commit(self, arvore) -> str:
        sha = secrets.token_hex(20)
        self.commits[sha] = dict(arvore)
        return sha

    def atual(self, caminho):
        sha = self.commits[self.head].get(caminho)
        return (sha, self.blobs[sha]) if sha else (None, None)

    def avancar(self, sha):
        """Aponta o ramo para um commit montado pela API de git (usado por 'trocar-chave')."""
        with self.trava:
            self.head = sha
            for caminho, b in self.commits[sha].items():
                if CAMINHO_DADO.match(caminho):
                    destino = self.pasta / caminho
                    destino.parent.mkdir(parents=True, exist_ok=True)
                    destino.write_bytes(self.blobs[b])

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
            if metodo != "GET" and self.headers.get("Authorization") != f"Bearer {token}":
                return self._json(401, {"message": "Bad credentials"})
            if metodo in ("POST", "PATCH"):
                corpo = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if partes == ["git", "blobs"]:
                    return self._json(201, {"sha": git._blob(base64.b64decode(corpo["content"]))})
                if partes == ["git", "trees"]:
                    sha = secrets.token_hex(20)
                    git.arvores[sha] = {x["path"]: x["sha"] for x in corpo["tree"]}
                    return self._json(201, {"sha": sha})
                if partes == ["git", "commits"]:
                    sha = git._commit(git.arvores[corpo["tree"]])
                    git.pais[sha] = corpo["parents"]
                    return self._json(201, {"sha": sha})
                if partes[:3] == ["git", "refs", "heads"]:
                    if git.pais.get(corpo["sha"]) != [git.head]:
                        return self._json(422, {"message": "Update is not a fast forward"})
                    git.avancar(corpo["sha"])
                    return self._json(200, {"object": {"sha": git.head}})
                return self._json(404, {"message": "Not Found"})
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
                if not CAMINHO_DADO.match(caminho):  # sem isto, "../" escreveria fora da pasta
                    return self._json(422, {"message": "caminho fora do padrão"})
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
            if urllib.parse.urlparse(self.path).path not in ("/", "/index.html"):
                return self._json(404, {"message": "Not Found"})  # só a página; nada de listar a pasta .local
            return super().do_GET()

        def do_PUT(self):  # noqa: N802
            return self._api("PUT")

        def do_POST(self):  # noqa: N802
            return self._api("POST")

        def do_PATCH(self):  # noqa: N802
            return self._api("PATCH")

    print(f"Servidor de teste em http://localhost:{a.porta}/ (dados em {pasta / 'servidor'})")
    ThreadingHTTPServer(("127.0.0.1", a.porta), H).serve_forever()


# ------------------------------------------------------------------ linha de comando
def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--pasta", default=str(RAIZ / ".local"), help="pasta local com a chave mestra e os dados (padrão: .local)")
    sub = p.add_subparsers(dest="cmd", required=True)

    d = sub.add_parser("demo", help="cria uma base fictícia (senha das contas em COMPRAS_SENHA_TESTE)")
    d.add_argument("--substituir", action="store_true")
    d.add_argument("--admin-email", help="e-mail de quem administra o app publicado (recebe senha provisória)")
    d.add_argument("--admin-nome", help="nome de quem administra")
    d.set_defaults(f=demo)

    m = sub.add_parser("migrar", help="converte a base antiga em dados cifrados")
    m.add_argument("--db", required=True, help="arquivo SQLite do protótipo (controle_rc.db)")
    m.add_argument("--admin-email", help="e-mail de quem administra o app (recebe senha provisória)")
    m.add_argument("--admin-nome", help="nome de quem administra")
    m.add_argument("--teste", action="store_true", help="cria contas de teste (senha em COMPRAS_SENHA_TESTE)")
    m.add_argument("--substituir", action="store_true")
    m.set_defaults(f=migrar)

    for nome, f, ajuda in (("construir", construir, "gera o index.html cifrado"), ("enviar", enviar, "envia os dados ao repositório de dados")):
        c = sub.add_parser(nome, help=ajuda)
        c.add_argument("--repo", required=True, help="dono/nome do repositório de DADOS, ex.: DONO/app-compras-dados")
        c.add_argument("--ramo", default="dados")
        c.add_argument("--api", default=GITHUB_API)
        c.add_argument("--raw", default=GITHUB_RAW)
        if nome == "construir":
            c.add_argument("--saida", default=str(RAIZ / "index.html"))
        else:
            c.add_argument("--substituir", action="store_true")
        c.set_defaults(f=f)

    ac = sub.add_parser("acesso", help="cria ou renova o login de alguém direto no GitHub (senha provisória nova)")
    ac.add_argument("--repo", required=True, help="dono/nome do repositório de DADOS")
    ac.add_argument("--email", required=True)
    ac.add_argument("--nome")
    ac.add_argument("--papel", choices=["admin", "suprimentos", "gestor", "solicitante"])
    ac.add_argument("--dep")
    ac.add_argument("--novo-email", help="troca o e-mail da pessoa (mantém o histórico; gera senha provisória para o novo)")
    ac.add_argument("--ramo", default="dados")
    ac.add_argument("--api", default=GITHUB_API)
    ac.set_defaults(f=acesso)

    tc = sub.add_parser("trocar-chave", help="troca a chave mestra: recifra os dados e dá senha provisória nova a todos")
    tc.add_argument("--repo", required=True, help="dono/nome do repositório de DADOS")
    tc.add_argument("--ramo", default="dados")
    tc.add_argument("--api", default=GITHUB_API)
    tc.set_defaults(f=trocar_chave)

    vd = sub.add_parser("valores-demo", help="dá valor de pedido às solicitações fictícias que já têm pedido")
    vd.add_argument("--repo", required=True, help="dono/nome do repositório de DADOS")
    vd.add_argument("--ramo", default="dados")
    vd.add_argument("--api", default=GITHUB_API)
    vd.set_defaults(f=valores_demo)

    cd = sub.add_parser("cadastros-demo", help="enche contas, centros de custo, materiais e coordenadores com dados fictícios")
    cd.add_argument("--repo", required=True, help="dono/nome do repositório de DADOS")
    cd.add_argument("--ramo", default="dados")
    cd.add_argument("--api", default=GITHUB_API)
    cd.add_argument("--pagina", default=str(RAIZ / "index.html"), help="página publicada de onde sai o token, se COMPRAS_TOKEN não estiver definido")
    cd.set_defaults(f=cadastros_demo)

    au = sub.add_parser("auditoria", help="lista mudanças de perfil, acesso e dados feitas fora do app (lê o histórico do ramo de dados)")
    au.add_argument("--repo", help="dono/nome do repositório de DADOS (público; não precisa de token)")
    au.add_argument("--origem", help="endereço ou pasta git no lugar do GitHub (para teste)")
    au.add_argument("--ramo", default="dados")
    au.add_argument("--desde", help="só mostra achados a partir desta data (AAAA-MM-DD)")
    au.set_defaults(f=auditoria)

    v = sub.add_parser("conferir", help="confere que os dados e a página estão cifrados")
    v.add_argument("--pagina", default=str(RAIZ / "index.html"))
    v.set_defaults(f=conferir)

    s = sub.add_parser("servidor", help="simula o GitHub localmente")
    s.add_argument("--porta", type=int, default=5080)
    s.add_argument("--verbose", action="store_true")
    s.set_defaults(f=servidor)

    a = p.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")  # acento que o terminal não mostra vira "?" em vez de erro
    a.f(a)


if __name__ == "__main__":
    main()
