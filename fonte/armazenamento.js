/* O próprio repositório no GitHub é o banco de dados.
   Os dados ficam no ramo "dados" (o site é publicado do ramo "main"), em arquivos cifrados:
     chaves.json            senhas embrulhadas (só texto cifrado; usado na tela de login)
     cadastros.json.enc     pessoas, departamentos, centros, unidades, motivos, parâmetros
     montagens.json.enc     RCs em montagem
     materiais.json.enc     base de materiais: código SAP, descrição, grupo e conta contábil
     s/AAAA-MM.json.enc     solicitações abertas naquele mês
     anexos/<id>.enc        arquivos anexados
   Leitura: a página consulta o ramo a cada 20 s (resposta 304 quando nada mudou, sem custo) e baixa
   só os arquivos que mudaram. Gravação: lê a versão mais nova do arquivo, aplica a mudança e grava
   com o "sha" dela; se outra pessoa gravou no meio, o GitHub recusa e a mudança é reaplicada. */
/** Dicionário sem herança: uma chave vinda de dado ou do endereço ("__proto__", "constructor") é só um nome qualquer. */
const dic = (o) => Object.assign(Object.create(null), o);

/** Tudo que vem do repositório passa por aqui antes de ir para a tela.
 *  Quem tem o token consegue gravar dados forjados direto no GitHub (um id com HTML, um número que é texto,
 *  um perfil inventado). O que não tem o formato esperado é descartado ou neutralizado, e o resto do app
 *  só vê dados no formato certo. O arquivo no GitHub não é alterado (a gravação usa o dado original). */
const Higiene = (() => {
  const ID = /^[a-z]_[A-Za-z0-9]{1,40}$/;
  const DATA = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
  const MOEDA = /^[A-Z]{3}$/;
  const ANEXO = /^anexos\/a_[a-z0-9]+\.enc$/;
  const TIPOS = new Set(['evento', 'comentario', 'pendencia', 'resposta']);
  const PAPEIS = new Set(['solicitante', 'suprimentos', 'gestor', 'admin']);
  const PRIOS = new Set(['ALTA', 'MEDIA', 'BAIXA']);
  const RECEB = new Set(['total', 'parcial', 'defeito', 'nao_chegou']);
  const NUMS = ['qtd', 'preco', 'oc_valor', 'oc_qtd', 'item_rc', 'nota'];
  const DATAS = ['criado', 'atualizado', 'precisa', 'data_rc', 'data_oc', 'prev', 'data_rec', 'pend_em', 'retornou_em', 'avaliada_em', 'data_fat', 'sla_ini', 'sla_ped_ini'];
  const LOGICOS = ['cancelada', 'ativo', 'trocar'];
  let descartados = 0;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e12 ? v : null);
  const ehData = (v) => typeof v === 'string' && DATA.test(v);
  const ehId = (v) => typeof v === 'string' && ID.test(v);
  const ok = (cond) => { if (!cond) descartados++; return cond; };

  /** Campos de texto não podem ser objetos; números e datas precisam ter o formato certo. */
  function campos(o, fixos = []) {
    for (const [k, v] of Object.entries(o)) {
      if (k === '__proto__') { delete o[k]; continue; }
      if (fixos.includes(k)) continue;
      if (NUMS.includes(k)) o[k] = v == null ? null : num(v);
      else if (DATAS.includes(k)) o[k] = v == null || ehData(v) ? v : null;
      else if (LOGICOS.includes(k)) o[k] = v === true;
      else if (v != null && typeof v === 'object') o[k] = null;
      else if (typeof v === 'number' || typeof v === 'boolean') o[k] = String(v);
    }
    return o;
  }
  function sol(s) {
    if (!ok(s && typeof s === 'object' && !Array.isArray(s) && ehId(s.id) && ehData(s.criado))) return null;
    campos(s, ['hist', 'anexos']);
    for (const k of ['por', 'resp']) if (s[k] != null && !ehId(s[k])) s[k] = null;
    for (const k of ['titulo', 'cod', 'un', 'dep', 'centro', 'cat', 'just']) s[k] ??= ''; // a tela conta com estes
    s.precisa ??= s.criado.slice(0, 10);
    if (s.oc_moeda != null && !MOEDA.test(s.oc_moeda)) s.oc_moeda = 'BRL';
    if (!PRIOS.has(s.prio)) s.prio = 'MEDIA';
    if (s.rec != null && !RECEB.has(s.rec)) s.rec = null;
    if (s.nota != null && !(Number.isInteger(s.nota) && s.nota >= 1 && s.nota <= 5)) s.nota = null;
    s.hist = (Array.isArray(s.hist) ? s.hist : []).filter((h) => h && typeof h === 'object').map((h) => ({
      em: ehData(h.em) ? h.em : s.criado, por: ehId(h.por) ? h.por : null,
      tipo: TIPOS.has(h.tipo) ? h.tipo : 'evento', txt: typeof h.txt === 'string' ? h.txt : '' }));
    s.anexos = (Array.isArray(s.anexos) ? s.anexos : []).filter((a) => a && ehId(a.id) && typeof a.caminho === 'string' && ANEXO.test(a.caminho))
      .map((a) => ({ ...campos({ ...a }, ['caminho']), tam: num(a.tam) || 0, tipo: a.tipo === 'foto' ? 'foto' : 'anexo' }));
    return s;
  }
  function cadastros(c) {
    if (!c || typeof c !== 'object') return c;
    c.usuarios = (Array.isArray(c.usuarios) ? c.usuarios : []).filter((u) => ok(u && ehId(u.id))).map((u) => {
      campos(u);
      u.nome ??= '';
      if (!PAPEIS.has(u.papel)) u.papel = 'solicitante';
      return u;
    });
    for (const [k, nome] of [['departamentos', 'nome'], ['centros', 'codigo'], ['unidades', 'sigla'], ['motivos', 'nome'],
      ['contas', 'codigo'], ['custos', 'codigo'], ['coordenadores', 'nome']]) {
      c[k] = (Array.isArray(c[k]) ? c[k] : []).filter((x) => x && typeof x === 'object').map((x) => campos(x)).filter((x) => ok(!!x[nome]));
    }
    c.sap_colunas = Array.isArray(c.sap_colunas) ? c.sap_colunas.filter((x) => typeof x === 'string' && /^[a-z]{1,20}$/.test(x)) : null;
    c.sap_cabecalho = c.sap_cabecalho === true;
    const p = c.parametros && typeof c.parametros === 'object' ? c.parametros : {};
    c.parametros = Object.fromEntries(Object.entries(p).filter(([, v]) => num(v) != null && v > 0 && v < 1000));
    return c;
  }
  function montagens(ms) {
    return (Array.isArray(ms) ? ms : []).filter((m) => ok(m && ehId(m.id))).map((m) => {
      campos(m, ['itens']);
      if (m.por != null && !ehId(m.por)) m.por = null;
      m.itens = (Array.isArray(m.itens) ? m.itens : []).filter(ehId);
      return m;
    });
  }
  const materiais = (ms) => (Array.isArray(ms) ? ms : []).filter((m) => m && typeof m === 'object' && !Array.isArray(m)).map((m) => campos(m)).filter((m) => ok(!!m.codigo));
  function limpar(caminho, dado) {
    const antes = descartados;
    let out = dado;
    if (/^s\//.test(caminho)) out = (Array.isArray(dado) ? dado : []).map(sol).filter(Boolean);
    else if (caminho === 'cadastros.json.enc') out = cadastros(dado);
    else if (caminho === 'montagens.json.enc') out = montagens(dado);
    else if (caminho === 'materiais.json.enc') out = materiais(dado);
    if (descartados > antes) console.warn(`${caminho}: ${descartados - antes} registro(s) fora do formato foram ignorados.`);
    return out;
  }
  return { limpar, descartados: () => descartados, ID, MOEDA };
})();

const Loja = (() => {
  let cfg = null;
  let chave = null;
  // O repositório é público e o texto do commit não é cifrado: nada de número de RC, pedido, pessoa ou ação ali.
  // Sem autor explícito, o GitHub publica o nome e o e-mail do dono do token em cada gravação.
  const MSG = 'Atualiza dados';
  const AUTOR = { name: 'App Compras', email: 'app@example.com' };
  const arquivos = dic(); // caminho -> {sha, dado}
  let refSha = null;
  let etag = null;
  let versao = 0;
  const ouvintes = new Set();
  let estado = { situacao: 'ok', quando: null, salvando: 0 };

  const avisar = () => ouvintes.forEach((f) => { try { f(estado); } catch (e) { console.error(e); } });
  const mudar = (x) => { estado = { ...estado, ...x }; avisar(); };
  const api = (p) => `${cfg.api}/repos/${cfg.repo}${p}`;
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const cifrado = (p) => p.endsWith('.enc');
  // só estes arquivos são lidos; qualquer outro que apareça no ramo é ignorado
  const CAMINHO_OK = /^(chaves\.json|cadastros\.json\.enc|montagens\.json\.enc|materiais\.json\.enc|s\/\d{4}-\d{2}\.json\.enc)$/;

  async function req(url, opt = {}) {
    const headers = { Accept: 'application/vnd.github+json', ...(opt.headers || {}) };
    if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
    const r = await fetch(url, { ...opt, headers, cache: 'no-store' });
    if (r.status === 401 || r.status === 403) {
      const t = await r.clone().text();
      if (/rate limit/i.test(t)) throw new Error('Limite de uso do GitHub atingido. Tente de novo em alguns minutos.');
      throw new Error('O GitHub recusou o acesso (token vencido ou sem permissão). Avise o administrador.');
    }
    return r;
  }

  async function lerConteudo(txt, caminho) {
    const obj = JSON.parse(txt);
    return cifrado(caminho) ? Cripto.decifrarJSON(chave, obj, Cripto.aad.arquivo(caminho)) : obj;
  }

  async function blob(sha, caminho) {
    const k = `compras:blob:${sha}`;
    let txt = null;
    try { txt = localStorage.getItem(k); } catch { /* sem cache */ }
    if (!txt) {
      const r = await req(api(`/git/blobs/${sha}`));
      if (!r.ok) throw new Error(`Falha ao ler ${caminho} (${r.status})`);
      txt = Cripto.td.decode(Cripto.b64.de((await r.json()).content));
      if (!caminho.startsWith('anexos/')) try { localStorage.setItem(k, txt); } catch { /* cache cheio */ }
    }
    return txt;
  }

  /** Tira do navegador os textos cifrados de versões antigas. */
  function podarCache() {
    try {
      const usados = new Set(Object.values(arquivos).map((a) => `compras:blob:${a.sha}`));
      for (const k of Object.keys(localStorage)) if (k.startsWith('compras:blob:') && !usados.has(k)) localStorage.removeItem(k);
    } catch { /* sem cache */ }
  }

  /** Confere se algo mudou no ramo de dados e baixa só o que mudou. Devolve true se mudou. */
  async function sincronizar() {
    try {
      const r = await req(api(`/git/ref/heads/${cfg.ramo}`), { headers: etag ? { 'If-None-Match': etag } : {} });
      if (r.status === 304) { mudar({ situacao: 'ok', quando: new Date() }); return false; }
      if (r.status === 404) throw new Error(`O ramo "${cfg.ramo}" não existe no repositório.`);
      if (!r.ok) throw new Error(`GitHub respondeu ${r.status}`);
      etag = r.headers.get('ETag');
      const sha = (await r.json()).object.sha;
      if (sha === refSha) { mudar({ situacao: 'ok', quando: new Date() }); return false; }
      const t = await req(api(`/git/trees/${sha}?recursive=1`));
      if (!t.ok) throw new Error(`GitHub respondeu ${t.status}`);
      const arvore = (await t.json()).tree.filter((x) => x.type === 'blob' && CAMINHO_OK.test(x.path));
      const vistos = new Set();
      let mudou = false;
      await Promise.all(arvore.map(async (x) => {
        vistos.add(x.path);
        if (arquivos[x.path]?.sha === x.sha) return;
        arquivos[x.path] = { sha: x.sha, dado: Higiene.limpar(x.path, await lerConteudo(await blob(x.sha, x.path), x.path)) };
        mudou = true;
      }));
      Object.keys(arquivos).forEach((p) => { if (!vistos.has(p)) { delete arquivos[p]; mudou = true; } });
      refSha = sha;
      if (mudou) { versao++; podarCache(); }
      mudar({ situacao: 'ok', quando: new Date() });
      return mudou;
    } catch (e) {
      mudar({ situacao: 'erro', erro: e.message });
      throw e;
    }
  }

  /** Aplica `mutar(dadoAtual)` sobre a versão mais nova do arquivo e grava. `mutar` devolve o novo dado
   *  (ou undefined para não gravar). É reaplicada se houver conflito com outra pessoa. */
  async function gravar(caminho, mutar) {
    if (!CAMINHO_OK.test(caminho)) throw new Error('Caminho inválido.');
    mudar({ salvando: estado.salvando + 1 });
    try {
      for (let tentativa = 0; tentativa < 6; tentativa++) {
        const r = await req(api(`/contents/${encodeURI(caminho)}?ref=${cfg.ramo}`));
        let sha = null;
        let atual;
        if (r.ok) {
          const j = await r.json();
          sha = j.sha;
          const b64 = j.content || (j.size ? (await (await req(api(`/git/blobs/${j.sha}`))).json()).content : '');
          atual = await lerConteudo(Cripto.td.decode(Cripto.b64.de(b64)) || 'null', caminho);
        } else if (r.status !== 404) {
          throw new Error(`Falha ao ler ${caminho} (${r.status})`);
        }
        const novo = mutar(atual === undefined ? undefined : structuredClone(atual));
        if (novo === undefined) return atual;
        const txt = cifrado(caminho) ? JSON.stringify(await Cripto.cifrarJSON(chave, novo, Cripto.aad.arquivo(caminho))) : JSON.stringify(novo, null, 1);
        const corpo = { message: MSG, author: AUTOR, committer: AUTOR, content: Cripto.b64.para(Cripto.te.encode(txt)), branch: cfg.ramo };
        if (sha) corpo.sha = sha;
        const w = await req(api(`/contents/${encodeURI(caminho)}`),
          { method: 'PUT', body: JSON.stringify(corpo), headers: { 'Content-Type': 'application/json' } });
        if (w.ok) {
          const j = await w.json();
          arquivos[caminho] = { sha: j.content.sha, dado: Higiene.limpar(caminho, structuredClone(novo)) };
          versao++;
          etag = null; // na próxima consulta, compara a árvore (pode haver gravações de outras pessoas no meio)
          try { localStorage.setItem(`compras:blob:${j.content.sha}`, txt); } catch { /* cache cheio */ }
          avisar();
          return novo;
        }
        if (w.status === 409 || w.status === 422) { await espera(250 * (tentativa + 1) + Math.random() * 300); continue; }
        throw new Error(`O GitHub recusou a gravação (${w.status}).`);
      }
      throw new Error('Muitas pessoas gravando ao mesmo tempo. Tente de novo.');
    } finally {
      mudar({ salvando: estado.salvando - 1, quando: new Date() });
    }
  }

  async function gravarAnexo(caminho, u8) {
    const txt = JSON.stringify(await Cripto.cifrar(chave, u8, Cripto.aad.arquivo(caminho)));
    mudar({ salvando: estado.salvando + 1 });
    try {
      const w = await req(api(`/contents/${encodeURI(caminho)}`), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: MSG, author: AUTOR, committer: AUTOR, content: Cripto.b64.para(Cripto.te.encode(txt)), branch: cfg.ramo }),
      });
      if (!w.ok) throw new Error(`Falha ao enviar o anexo (${w.status}).`);
    } finally {
      mudar({ salvando: estado.salvando - 1 });
    }
  }

  async function lerAnexo(caminho) {
    if (!/^anexos\/a_[a-z0-9]+\.enc$/.test(caminho)) throw new Error('Anexo inválido.');
    const r = await req(api(`/contents/${encodeURI(caminho)}?ref=${cfg.ramo}`));
    if (!r.ok) throw new Error('Anexo não encontrado.');
    const j = await r.json();
    const txt = Cripto.td.decode(Cripto.b64.de(j.content ? j.content : (await (await req(api(`/git/blobs/${j.sha}`))).json()).content));
    return Cripto.decifrar(chave, JSON.parse(txt), Cripto.aad.arquivo(caminho));
  }

  async function iniciar(config, k) {
    cfg = Object.freeze({ api: 'https://api.github.com', ramo: 'dados', ...config });
    chave = k; // CryptoKey não exportável
    await sincronizar();
  }

  return {
    iniciar, sincronizar, gravar, gravarAnexo, lerAnexo,
    dado: (p) => arquivos[p]?.dado,
    caminhos: () => Object.keys(arquivos),
    ouvir: (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
    estado: () => estado,
    versao: () => versao,
  };
})();

/* Camada de dados da aplicação, por cima da Loja. */
const Dados = (() => {
  const CAD = 'cadastros.json.enc';
  const MONT = 'montagens.json.enc';
  const CHAVES = 'chaves.json';
  const MAT = 'materiais.json.enc';
  const fatia = (iso) => `s/${iso.slice(0, 7)}.json.enc`;

  function todas() {
    const out = [];
    for (const p of Loja.caminhos()) if (p.startsWith('s/')) for (const s of Loja.dado(p) || []) out.push(s);
    return out;
  }
  let _cache = { versao: -1, lista: [], mapa: new Map() };
  function indice() {
    if (_cache.versao === Loja.versao()) return _cache;
    const lista = todas();
    _cache = { versao: Loja.versao(), lista, mapa: new Map(lista.map((s) => [s.id, s])) };
    return _cache;
  }

  const id = (pref) => `${pref}${Cripto.aleatorio(16)}`;
  /** A regra de permissão e de etapa é conferida de novo na versão mais nova do dado, dentro da gravação:
   *  entre abrir a tela e salvar, outra pessoa pode ter criado a RC, cancelado ou recebido. */
  function exigir(regra, s) {
    if (!regra || regra(s)) return;
    throw Object.assign(new Error(`“${s.titulo || 'A solicitação'}” mudou enquanto você estava nesta tela. Confira como ela está agora e tente de novo.`), { mudou: true });
  }

  function caminhoDe(sid) {
    for (const p of Loja.caminhos()) if (p.startsWith('s/') && (Loja.dado(p) || []).some((s) => s.id === sid)) return p;
    return null;
  }

  return {
    id,
    cad: () => Loja.dado(CAD) || { usuarios: [], departamentos: [], centros: [], unidades: [], motivos: [], contas: [], custos: [], coordenadores: [], parametros: {} },
    materiais: () => Loja.dado(MAT) || [],
    montagens: () => Loja.dado(MONT) || [],
    chaves: () => Loja.dado(CHAVES) || {},
    todas: () => indice().lista,
    sol: (sid) => indice().mapa.get(sid),
    criar: (s) => Loja.gravar(fatia(s.criado), (arr) => [...(arr || []), s]),
    alterar(sid, fn, regra) {
      const p = caminhoDe(sid);
      if (!p) return Promise.reject(new Error('Solicitação não encontrada.'));
      return Loja.gravar(p, (arr) => {
        const s = (arr || []).find((x) => x.id === sid);
        if (!s) throw new Error('Solicitação não encontrada.');
        exigir(regra, s);
        fn(s);
        return arr;
      });
    },
    /** Altera várias solicitações agrupando por arquivo (uma gravação por mês). */
    async alterarVarias(sids, fn, regra) {
      const porArq = new Map();
      for (const sid of sids) {
        const p = caminhoDe(sid);
        if (p) porArq.set(p, [...(porArq.get(p) || []), sid]);
      }
      for (const [p, ids] of porArq) {
        await Loja.gravar(p, (arr) => {
          const alvo = (arr || []).filter((s) => ids.includes(s.id));
          alvo.forEach((s) => exigir(regra, s)); // todas ou nenhuma
          alvo.forEach((s) => fn(s));
          return arr;
        });
      }
    },
    alterarCad: (fn) => Loja.gravar(CAD, (c) => { fn(c); return c; }),
    alterarMateriais: (fn) => Loja.gravar(MAT, (m) => fn(m || [])),
    alterarMontagens: (fn) => Loja.gravar(MONT, (m) => fn(m || [])),
    alterarChaves: (fn) => Loja.gravar(CHAVES, (c) => { const x = c || {}; fn(x); return x; }),
  };
})();
