"""Base fictícia para demonstração e testes: 10 pessoas, uma compradora, um administrador,
um ano de histórico e uns 50 pedidos abertos em todas as etapas. Nenhum dado real."""
from __future__ import annotations

import random
from collections import defaultdict
from datetime import date, datetime, timedelta

DEPARTAMENTOS = ["LAS", "Produção Algodão", "Beneficiamento", "Brachiaria", "Produção Soja", "ADM", "Sorgo", "Crotalária", "Outro"]
CENTROS = [("LAS", "Laboratório de Análise de Sementes"), ("PN01", "Fazenda Pantanal"), ("PN02", "Fazenda Planalto"),
           ("PS08", "Unidade de Sementes Soja"), ("PG04", "Fazenda Paiaguás"), ("PG05", "Fazenda Pamplona"),
           ("PG06", "Fazenda Parnaíba"), ("PY02", "Beneficiamento de Brachiaria"), ("PP03", "Fazenda Palmares"),
           ("M001", "Manutenção central"), ("MATRIZ", "Matriz")]
UNIDADES = [
    ("un", "Unidade", "Contagem"), ("par", "Par", "Contagem"), ("kit", "Kit / jogo", "Contagem"),
    ("cx", "Caixa", "Embalagem"), ("pct", "Pacote", "Embalagem"), ("fr", "Frasco", "Embalagem"),
    ("gl", "Galão", "Embalagem"), ("sc", "Saco", "Embalagem"), ("rl", "Rolo / bobina", "Embalagem"),
    ("rs", "Resma", "Embalagem"),
    ("L", "Litro", "Medida"), ("mL", "Mililitro", "Medida"), ("kg", "Quilo", "Medida"), ("g", "Grama", "Medida"),
    ("m", "Metro", "Medida"), ("m²", "Metro quadrado", "Medida"),
    ("sv", "Serviço", "Serviço"),
]
MOTIVOS = ["Realocação de orçamento", "Cadastro / criação de material pendente", "Janela de compra de Suprimentos",
           "Criação de ativo imobilizado pendente", "Informações insuficientes na solicitação",
           "Atraso operacional de Suprimentos", "Atraso do fornecedor", "Aprovação pendente", "Outro"]

# (nome, e-mail, cargo, departamento, centros)
PESSOAS = [
    ("Ana Martins", "solicitante@exemplo.com", "Assistente Laboratório Sementes", "LAS", ["LAS"]),
    ("Carlos Ribeiro", "carlos@exemplo.com", "Coordenador de Campo de Sementes", "Produção Algodão", ["PN01", "PN02"]),
    ("Juliana Prates", "juliana@exemplo.com", "Analista de Laboratório", "LAS", ["LAS"]),
    ("Rafael Moura", "rafael@exemplo.com", "Supervisor de Beneficiamento", "Beneficiamento", ["PY02"]),
    ("Fernanda Lopes", "fernanda@exemplo.com", "Técnica Agrícola", "Brachiaria", ["PY02", "PG04"]),
    ("Diego Andrade", "diego@exemplo.com", "Encarregado de Produção", "Produção Soja", ["PS08"]),
    ("Patrícia Nunes", "patricia@exemplo.com", "Assistente Administrativa", "ADM", ["MATRIZ"]),
    ("Marcos Tavares", "marcos@exemplo.com", "Técnico de Campo", "Sorgo", ["PG05"]),
    ("Lúcia Ferraz", "lucia@exemplo.com", "Mecânica de Máquinas Agrícolas", "Produção Algodão", ["PN01", "M001"]),
    ("Bruno Saldanha", "bruno@exemplo.com", "Encarregado de Campo", "Crotalária", ["PG06"]),
]
GESTOR = ("Gustavo Reis", "gestor@exemplo.com", "Gerente da área")
COMPRADORA = ("Beatriz Lima", "compras@exemplo.com", "Compradora da área")
ADMIN = ("Admin Exemplo", "admin@exemplo.com", "Administração do app")

# (título, (qtd mín, qtd máx), unidade, preço, marca, embalagem, fornecedor habitual)
CATALOGO = {
    "LAS": [("Álcool 70%", (12, 48), "fr", 11.5, None, "1 L", "LabMais Científica"),
            ("Ponteira 1000 µL", (5, 20), "pct", 39, "Kasvi", "1000 un", "LabMais Científica"),
            ("Luvas nitrílicas tam. M", (10, 30), "cx", 32, None, "100 un", "EPI Center"),
            ("Placa de Petri descartável", (5, 20), "pct", 28, None, "10 un", "LabMais Científica"),
            ("Béquer 250 mL", (4, 12), "un", 18, "Vidrolabor", None, "LabMais Científica"),
            ("Papel germitest", (20, 100), "cx", 210, None, "1000 folhas", "Germi Papéis"),
            ("Etiqueta adesiva térmica", (4, 10), "rl", 22, None, "1000 un", "Papelaria Central"),
            ("Termo-higrômetro digital", (1, 3), "un", 89, "Incoterm", None, "LabMais Científica")],
    "Produção Algodão": [("Correia em V B-62", (2, 8), "un", 74, "Gates", None, "Casa do Rolamento"),
                         ("Rolamento 6205", (4, 12), "un", 31, "SKF", None, "Casa do Rolamento"),
                         ("Óleo hidráulico ISO 68", (2, 6), "gl", 390, None, "20 L", "Distribuidora Agro Sul"),
                         ("Filtro de ar da colhedora", (2, 4), "un", 460, None, None, "Distribuidora Agro Sul"),
                         ("Mangueira hidráulica 1/2\"", (10, 30), "m", 42, None, None, "Hidráulica Cerrado"),
                         ("Graxa EP2", (10, 40), "kg", 28, None, None, "Distribuidora Agro Sul")],
    "Beneficiamento": [("Big bag 1000 kg", (20, 80), "un", 58, None, None, "Embalagens Planalto"),
                       ("Saco de ráfia 25 kg", (5, 20), "pct", 190, None, "100 un", "Embalagens Planalto"),
                       ("Fita de arquear 13 mm", (4, 10), "rl", 95, None, None, "Embalagens Planalto"),
                       ("Peneira de tela 5 mm", (1, 4), "un", 320, None, None, "Metalúrgica Boa Vista")],
    "Brachiaria": [("Saco valvulado 20 kg", (2, 6), "pct", 640, None, "500 un", "Embalagens Planalto"),
                   ("Lâmina de roçadeira", (4, 10), "un", 65, "Stihl", None, "Agro Peças Norte"),
                   ("Óleo 2 tempos", (6, 24), "fr", 29, "Stihl", "500 mL", "Agro Peças Norte")],
    "Produção Soja": [("Luva de vaqueta", (20, 60), "par", 18, None, None, "EPI Center"),
                      ("Bota de PVC cano longo", (10, 30), "par", 54, None, None, "EPI Center"),
                      ("Protetor auricular tipo plug", (2, 6), "cx", 85, "3M", "100 un", "EPI Center"),
                      ("Bandeirola de marcação", (4, 10), "pct", 33, None, "50 un", "Papelaria Central")],
    "ADM": [("Papel A4 75 g", (5, 20), "cx", 245, "Chamex", "10 resmas", "Papelaria Central"),
            ("Toner HP 85A", (2, 6), "un", 389, "HP", None, "Papelaria Central"),
            ("Café em grão", (5, 20), "kg", 62, None, None, "Empório Cerrado"),
            ("Headset USB", (2, 5), "un", 210, "Logitech", None, "Info Prime")],
    "Sorgo": [("Tesoura de poda", (4, 10), "un", 68, "Tramontina", None, "Agro Peças Norte"),
              ("Trena 50 m", (2, 4), "un", 120, None, None, "Agro Peças Norte"),
              ("Saco de algodão para amostra", (2, 6), "pct", 75, None, "100 un", "Embalagens Planalto")],
    "Crotalária": [("Pá de bico", (4, 10), "un", 52, "Tramontina", None, "Agro Peças Norte"),
                   ("Lona de secagem 10 x 20 m", (1, 3), "rl", 540, None, None, "Embalagens Planalto"),
                   ("Big bag 1000 kg", (10, 40), "un", 58, None, None, "Embalagens Planalto")],
}
JUSTIFICATIVAS = {
    "LAS": "Reposição de consumo das análises de sementes.", "Produção Algodão": "Manutenção das máquinas de colheita.",
    "Beneficiamento": "Embalagem e expedição dos lotes beneficiados.", "Brachiaria": "Ensaque e manutenção de equipamentos.",
    "Produção Soja": "EPI e marcação de áreas de produção.", "ADM": "Consumo do escritório.",
    "Sorgo": "Avaliações de campo.", "Crotalária": "Colheita e secagem.",
}
IMPACTOS = {
    "LAS": "O laboratório para as análises de germinação.", "Produção Algodão": "Colhedora parada no meio da colheita.",
    "Beneficiamento": "Lotes sem embalagem para expedir.", "Brachiaria": "Ensaque parado.",
    "Produção Soja": "Equipe sem EPI não entra no campo.", "ADM": "Escritório sem material.",
    "Sorgo": "Avaliação atrasada.", "Crotalária": "Perda de qualidade das sementes na secagem.",
}


PRECO_CATALOGO = {t[0]: t[3] for itens in CATALOGO.values() for t in itens}


def valor_pedido(s: dict) -> dict:
    """Valor fictício do pedido (OC): o preço de catálogo com uma variação de negociação.
    Sorteio próprio de cada solicitação, para dar sempre o mesmo resultado e não mexer no resto da base."""
    preco = s.get("preco") or PRECO_CATALOGO.get(s.get("titulo"))
    if not preco or not s.get("qtd"):
        return {}
    r = random.Random(f"oc:{s['id']}")
    fator = 1.0 if r.random() < 0.3 else r.choice([r.uniform(0.82, 0.98), r.uniform(1.02, 1.28)])
    unit = round(preco * fator, 2)
    return {"oc_valor": round(unit * s["qtd"], 2), "oc_moeda": "BRL", "oc_qtd": s["qtd"]}


# ------------------------------------------------------------------ contas, centros de custo, materiais e coordenadores (tudo inventado)
CONTAS = [("4110201", "Material de laboratório"), ("4110305", "Peças e manutenção de máquinas"), ("4110410", "Combustíveis e lubrificantes"),
          ("4110512", "Embalagens"), ("4110607", "EPI e uniformes"), ("4110703", "Material de escritório"),
          ("4110809", "Copa e cozinha"), ("4110915", "Equipamentos de informática"), ("4111022", "Ferramentas e material de campo")]
# (código, nome, área, cultura, fazenda, departamento)
CUSTOS = [("10101001", "Laboratório de sementes", "Laboratório", "Todas as culturas", "LAS", "LAS"),
          ("10102001", "Algodão Pantanal", "Produção de campo", "Algodão", "PN01", "Produção Algodão"),
          ("10102002", "Algodão Planalto", "Produção de campo", "Algodão", "PN02", "Produção Algodão"),
          ("10103001", "Oficina central", "Manutenção", "Todas as culturas", "M001", None),
          ("10104001", "Beneficiamento de brachiaria", "Beneficiamento", "Brachiaria", "PY02", "Beneficiamento"),
          ("10104002", "Ensaque de brachiaria", "Beneficiamento", "Brachiaria", "PY02", "Brachiaria"),
          ("10102003", "Brachiaria Paiaguás", "Produção de campo", "Brachiaria", "PG04", "Brachiaria"),
          ("10102004", "Soja sementes", "Produção de campo", "Soja", "PS08", "Produção Soja"),
          ("10102005", "Sorgo Pamplona", "Produção de campo", "Sorgo", "PG05", "Sorgo"),
          ("10102006", "Crotalária Parnaíba", "Produção de campo", "Crotalária", "PG06", "Crotalária"),
          ("10109001", "Administrativo", "Administrativo", "Todas as culturas", "MATRIZ", None)]
COORDENADORES = {"LAS": "Helena Duarte", "Produção Algodão": "Otávio Freitas", "Beneficiamento": "Renata Queiroz", "Brachiaria": "Renata Queiroz",
                 "Produção Soja": "Sérgio Valença", "ADM": "Tânia Moreira", "Sorgo": "Sérgio Valença", "Crotalária": "Otávio Freitas"}
GRUPOS = {
    ("Material de laboratório", "4110201"): ["Álcool 70%", "Ponteira 1000 µL", "Placa de Petri descartável", "Béquer 250 mL", "Papel germitest", "Termo-higrômetro digital"],
    ("Peças de máquinas", "4110305"): ["Correia em V B-62", "Rolamento 6205", "Filtro de ar da colhedora", "Mangueira hidráulica 1/2\"", "Peneira de tela 5 mm", "Lâmina de roçadeira"],
    ("Lubrificantes", "4110410"): ["Óleo hidráulico ISO 68", "Graxa EP2", "Óleo 2 tempos"],
    ("Embalagens", "4110512"): ["Big bag 1000 kg", "Saco de ráfia 25 kg", "Fita de arquear 13 mm", "Saco valvulado 20 kg", "Saco de algodão para amostra"],
    ("EPI", "4110607"): ["Luvas nitrílicas tam. M", "Luva de vaqueta", "Bota de PVC cano longo", "Protetor auricular tipo plug"],
    ("Escritório", "4110703"): ["Papel A4 75 g", "Toner HP 85A", "Etiqueta adesiva térmica"],
    ("Copa e cozinha", "4110809"): ["Café em grão"],
    ("Informática", "4110915"): ["Headset USB"],
    ("Ferramentas e campo", "4111022"): ["Bandeirola de marcação", "Tesoura de poda", "Trena 50 m", "Pá de bico", "Lona de secagem 10 x 20 m"],
}


def completar_cadastros(cad: dict) -> bool:
    """Põe contas, centros de custo e coordenadores fictícios nos cadastros que ainda estão vazios."""
    novos = {"contas": [{"codigo": c, "nome": n, "ativo": True} for c, n in CONTAS],
             "custos": [{"codigo": c, "descricao": n, "area": a, "cultura": k, "centro": f, "dep": d, "ativo": True} for c, n, a, k, f, d in CUSTOS],
             "coordenadores": [{"nome": n, "ativo": True} for n in sorted(set(COORDENADORES.values()))]}
    mudou = False
    for k, v in novos.items():
        if not cad.get(k):
            cad[k] = v
            mudou = True
    return mudou


def materiais(solicitacoes: list) -> list:
    """Um material por item do catálogo fictício. O código é o que as solicitações já usam; os outros são sorteados."""
    usados = {s["titulo"]: s["sap"] for s in solicitacoes if s.get("sap") and str(s.get("id", "")).startswith("s_d")}
    return [{"codigo": usados.get(t) or str(random.Random(f"sap:{t}").randint(20_000_000, 29_999_999)), "descricao": t, "grupo": g, "conta": c}
            for (g, c), itens in GRUPOS.items() for t in itens]


def completar_solicitacao(s: dict, por_titulo: dict, hoje: date) -> bool:
    """Coordenador, código SAP (só em quem já tem RC) e data de entrega/faturamento nas solicitações fictícias."""
    if not str(s.get("id", "")).startswith("s_d") or s.get("coord"):
        return False
    r = random.Random(f"gestao:{s['id']}")
    s["coord"] = COORDENADORES.get(s["dep"], "Tânia Moreira")
    m = por_titulo.get(s["titulo"])
    if m and s.get("rc") and not s.get("sap") and r.random() < 0.9:  # algumas ficam sem código, como na vida real
        s["sap"] = m["codigo"]
    if s.get("oc") and s.get("data_rec") and s.get("rec") == "total":
        s["data_fat"] = max(s.get("data_oc") or "", (date.fromisoformat(s["data_rec"][:10]) - timedelta(days=r.randint(0, 3))).isoformat())
    elif s.get("oc") and not s.get("rec") and not s.get("cancelada") and s.get("prev") and s["prev"] <= hoje.isoformat():
        s["data_fat"] = min(hoje, max(date.fromisoformat(s["prev"]), date.fromisoformat(s["data_oc"]))).isoformat()
    return True


def gerar(hoje: date | None = None, semente: int = 2026):
    """Devolve (cadastros, montagens, fatias por mês, pessoas que recebem acesso, materiais)."""
    rnd = random.Random(semente)
    hoje = hoje or date.today()
    tipico = {"ALTA": 10, "MEDIA": 25, "BAIXA": 35}

    usuarios = []
    for i, (nome, email, cargo, dep, centros) in enumerate(PESSOAS, start=1):
        usuarios.append({"id": f"u_{i}", "nome": nome, "email": email, "cargo": cargo, "dep": dep, "papel": "solicitante",
                         "ativo": True, "trocar": False, "_centros": centros})
    comp = {"id": "u_c1", "nome": COMPRADORA[0], "email": COMPRADORA[1], "cargo": COMPRADORA[2], "dep": "ADM",
            "papel": "suprimentos", "ativo": True, "trocar": False}
    adm = {"id": "u_a1", "nome": ADMIN[0], "email": ADMIN[1], "cargo": ADMIN[2], "dep": "ADM", "papel": "admin",
           "ativo": True, "trocar": False}
    gest = {"id": "u_g1", "nome": GESTOR[0], "email": GESTOR[1], "cargo": GESTOR[2], "dep": "ADM", "papel": "gestor", "ativo": True, "trocar": False}
    usuarios += [comp, adm, gest]
    # códigos SAP fictícios: alguns materiais já têm cadastro
    sap = {t[0]: (str(rnd.randint(10_000_000, 19_999_999)) if rnd.random() < 0.6 else None)
           for itens in CATALOGO.values() for t in itens}

    seq = iter(range(1, 10_000))
    rcs = iter(range(10_512_340, 10_600_000, rnd.randint(3, 9)))
    ocs = iter(range(4_500_912_100, 4_501_000_000, rnd.randint(7, 19)))
    todas = []

    def hora(d: date, h=None):
        return datetime.combine(d, datetime.min.time()).replace(hour=h or rnd.randint(7, 17), minute=rnd.randint(0, 59)).isoformat(timespec="seconds")

    def nova(u, dias_atras, prio=None, folga=None, titulo=None, centro=None):
        dep = u["dep"]
        item = next((t for t in CATALOGO[dep] if t[0] == titulo), None) or rnd.choice(CATALOGO[dep])
        tit, (qmin, qmax), un, preco, marca, emb, forn = item
        prio = prio or rnd.choices(["ALTA", "MEDIA", "BAIXA"], [2, 5, 3])[0]
        criado = hoje - timedelta(days=dias_atras)
        folga = rnd.randint(-5, 25) if folga is None else folga
        n = next(seq)
        s = {"id": f"s_d{n}", "cod": f"SOL-{criado:%y%m}-{n:04d}", "criado": hora(criado), "por": u["id"], "origem": "app",
             "dep": dep, "centro": centro or rnd.choice(u["_centros"]), "cat": "CAPEX" if preco > 450 and rnd.random() < 0.5 else "OPEX",
             "prio": prio, "precisa": (criado + timedelta(days=tipico[prio] + folga)).isoformat(),
             "just": JUSTIFICATIVAS[dep], "titulo": tit, "qtd": rnd.randint(qmin, qmax), "un": un,
             "preco": None if rnd.random() < 0.15 else preco, "anexos": [], "hist": []}
        if prio == "ALTA":
            s["impactos"] = IMPACTOS[dep]
        if emb:
            s["emb"] = emb
        if marca:
            s["marca"] = marca
        if sap[tit]:
            s["sap"] = sap[tit]
        if rnd.random() < 0.25:
            s["forn_sug"] = forn + (" (orçamento anexado)" if rnd.random() < 0.4 else "")
        s["_forn"] = forn
        s["hist"].append({"em": s["criado"], "por": u["id"], "tipo": "evento", "txt": "Solicitação criada."})
        todas.append(s)
        return s

    def ev(s, d: date, por, txt, tipo="evento"):
        s["hist"].append({"em": hora(d), "por": por, "tipo": tipo, "txt": txt})

    def com_rc(lista, d: date):
        num = str(next(rcs))
        for i, s in enumerate(lista, start=1):
            s.update(rc=num, item_rc=i * 10, data_rc=d.isoformat(), resp=comp["id"])
            ev(s, d, comp["id"], f"Incluída na RC {num}, item {i * 10}.")
        return num

    def com_oc(lista, d: date, prev: date | None):
        num = str(next(ocs))
        forn = lista[0]["_forn"]
        for s in lista:
            s.update(oc=num, data_oc=d.isoformat(), forn=forn, **valor_pedido(s))
            if prev:
                s["prev"] = prev.isoformat()
            ev(s, d, comp["id"], f"Pedido (OC) {num} emitido pelo Suprimentos. Fornecedor: {forn}"
               + (f". Previsão: {prev:%d/%m}." if prev else "."))
        return num

    def receber(s, d: date, como="total", obs=None):
        s.update(rec=como, data_rec=d.isoformat())
        if obs:
            s["rec_obs"] = obs
        nomes = {"total": "Recebido completo", "parcial": "Recebido parcialmente", "defeito": "Recebido com defeito"}
        ev(s, d, s["por"], nomes[como] + (f": {obs}" if obs else "") + ".")

    # ---------------- histórico: um ano de compras concluídas
    for _ in range(95):
        u = rnd.choice(usuarios[:10])
        dias = rnd.randint(40, 365)
        s = nova(u, dias, folga=rnd.randint(0, 20))
        criado = date.fromisoformat(s["criado"][:10])
        if rnd.random() < 0.05:
            s.update(cancelada=True, motivo_canc="Não é mais necessário.")
            ev(s, criado + timedelta(days=2), u["id"], "Cancelada: Não é mais necessário.")
            continue
        d_rc = criado + timedelta(days=rnd.randint(1, 7))
        com_rc([s], d_rc)
        d_oc = d_rc + timedelta(days=rnd.randint(4, 28))
        d_rec = d_oc + timedelta(days=rnd.randint(4, 22))
        com_oc([s], d_oc, d_oc + timedelta(days=rnd.randint(7, 15)))
        receber(s, min(d_rec, hoje - timedelta(days=1)))
        if s["data_rec"] > s["precisa"]:
            s["atraso_motivo"] = rnd.choice(MOTIVOS[:8])
            ev(s, date.fromisoformat(s["data_rec"]), comp["id"], f"Atraso justificado: {s['atraso_motivo']}.")
        if rnd.random() < 0.7:
            nota = rnd.choices([5, 4, 3, 2], [5, 4, 2, 1])[0]
            s.update(nota=nota, avaliada_em=hora(date.fromisoformat(s["data_rec"]) + timedelta(days=1)))
            if nota < 4:
                s["nota_txt"] = rnd.choice(["Demorou mais que o combinado.", "Chegou modelo diferente do pedido."])
            ev(s, date.fromisoformat(s["data_rec"]) + timedelta(days=1), u["id"], f"Avaliou com {nota} estrelas.")

    ana, carlos, juliana, rafael, fernanda, diego, patricia, marcos, lucia, bruno = usuarios[:10]

    # ---------------- abertas: sem RC (o comprador ainda vai juntar)
    livres = []
    for u, dias, prio, folga in [(ana, 1, "MEDIA", 10), (juliana, 2, "ALTA", -3), (carlos, 6, "ALTA", -9), (lucia, 3, "MEDIA", 2),
                                 (carlos, 0, "BAIXA", 15), (rafael, 9, "MEDIA", -12), (fernanda, 4, "MEDIA", 6), (diego, 5, "ALTA", 0),
                                 (patricia, 1, "BAIXA", 20), (marcos, 12, "MEDIA", -4), (bruno, 2, "MEDIA", 12), (juliana, 7, "BAIXA", 8),
                                 (lucia, 8, "ALTA", -10), (diego, 0, "MEDIA", 18), (ana, 3, "ALTA", -2), (rafael, 1, "BAIXA", 25)]:
        livres.append(nova(u, dias, prio, folga, centro="PN01" if u in (carlos, lucia) else None))
    # informações que antes iam parar em "observações" na lista do SharePoint
    livres[3]["cobrar"] = "M001"
    livres[1]["para"] = "Equipe do turno da noite"
    livres[7]["cobrar"] = "PS08"
    livres[8]["para"] = "Coordenação do refeitório (em férias)"
    livres[8]["obs"] = "Pedido feito em nome da coordenação, que está de férias."
    livres[14]["link"] = "https://www.exemplo.com/produto/luva-nitrilica"
    livres[14]["desc"] = "Sem pó, tamanho M, caixa com 100 unidades."
    for s in livres[:6]:
        if rnd.random() < 0.5:
            s["resp"] = comp["id"]
            ev(s, date.fromisoformat(s["criado"][:10]), comp["id"], f"Assumida por {comp['nome']}.")

    # uma RC em montagem com duas pessoas do mesmo destino
    pn01 = [s for s in livres if s["centro"] == "PN01" and s["cat"] == "OPEX"][:2]
    montagens = [{"id": "m_d1", "centro": "PN01", "cat": "OPEX", "por": comp["id"], "criado": hora(hoje - timedelta(days=1)),
                  "itens": [s["id"] for s in pn01]}] if len(pn01) == 2 else []

    # devolvidas para ajuste (uma delas já estava numa RC)
    dev1 = nova(ana, 5, "MEDIA", 8, titulo="Termo-higrômetro digital")
    dev1.update(pend="Qual a faixa de medição? Precisa de certificado de calibração?", pend_em=hora(hoje - timedelta(days=2)), resp=comp["id"])
    ev(dev1, hoje - timedelta(days=2), comp["id"], dev1["pend"], "pendencia")
    dev2 = nova(bruno, 10, "ALTA", -2)
    com_rc([dev2], hoje - timedelta(days=6))
    dev2.update(pend="Suprimentos pediu a medida exata. Pode confirmar e mandar foto do modelo atual?", pend_em=hora(hoje - timedelta(days=1)))
    ev(dev2, hoje - timedelta(days=1), comp["id"], dev2["pend"], "pendencia")
    volta = nova(diego, 8, "MEDIA", 5)
    ev(volta, hoje - timedelta(days=4), comp["id"], "Informe o tamanho das botas, por favor.", "pendencia")
    ev(volta, hoje - timedelta(days=1), diego["id"], "Tamanhos: 10 pares nº 40, 8 pares nº 42.", "resposta")
    volta.update(retornou_em=hora(hoje - timedelta(days=1)), resp=comp["id"], desc="10 pares nº 40, 8 pares nº 42.")

    # com Suprimentos: RCs criadas esperando o pedido
    for pessoas, dias_rc in [([juliana, juliana, ana], 4), ([carlos, lucia, carlos], 9), ([patricia], 2), ([rafael, fernanda], 15)]:
        grupo = [nova(u, dias_rc + rnd.randint(2, 6), folga=rnd.randint(-6, 20),
                      centro="PN01" if u in (carlos, lucia) else ("PY02" if u in (rafael, fernanda) else None)) for u in pessoas]
        com_rc(grupo, hoje - timedelta(days=dias_rc))

    # entrega: pedidos emitidos
    for pessoas, dias_oc, prev in [([diego, diego], 6, 5), ([ana], 12, -1), ([marcos, marcos], 9, 3), ([carlos], 20, -4), ([juliana], 3, 12)]:
        grupo = [nova(u, dias_oc + rnd.randint(6, 14), folga=rnd.randint(-8, 10)) for u in pessoas]
        com_rc(grupo, hoje - timedelta(days=dias_oc + rnd.randint(3, 6)))
        com_oc(grupo, hoje - timedelta(days=dias_oc), hoje + timedelta(days=prev))
    parcial = [s for s in todas if s.get("oc") and not s.get("rec") and s["por"] == carlos["id"]][-1]
    receber(parcial, hoje - timedelta(days=1), "parcial", "Vieram 3 de 6 unidades.")

    # entregue há pouco, esperando a avaliação da Ana
    av = nova(ana, 30, "MEDIA", 0, titulo="Ponteira 1000 µL")
    com_rc([av], hoje - timedelta(days=27))
    com_oc([av], hoje - timedelta(days=15), hoje - timedelta(days=4))
    receber(av, hoje - timedelta(days=3))

    fatias = defaultdict(list)
    for s in sorted(todas, key=lambda x: x["criado"]):
        s.pop("_forn", None)
        s["atualizado"] = max(h["em"] for h in s["hist"])
        fatias[s["criado"][:7]].append(s)
    for u in usuarios:
        u.pop("_centros", None)

    cad = {
        "usuarios": usuarios,
        "departamentos": [{"nome": n, "ativo": True} for n in DEPARTAMENTOS],
        "centros": [{"codigo": c, "descricao": d, "ativo": True} for c, d in CENTROS],
        "unidades": [{"sigla": s, "nome": n, "grupo": g, "ativo": True} for s, n, g in UNIDADES],
        "motivos": [{"nome": n, "ativo": True} for n in MOTIVOS],
        "parametros": {},
    }
    completar_cadastros(cad)
    mats = materiais(todas)
    for s in todas:
        completar_solicitacao(s, {m["descricao"]: m for m in mats}, hoje)
    return cad, montagens, dict(fatias), [u for u in usuarios if u["ativo"]], mats
