/* Compras SLC Sementes: interface. Páginas por endereço (#/minhas, #/compras, #/s/<id>…),
   ações por formulários com data-acao e botões com data-click. */
'use strict';

// ------------------------------------------------------------------ utilidades
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function dataCurta(x) {
  if (!x) return '—';
  const [a, m, d] = R.dia(x).split('-');
  const s = `${+d} ${MESES[+m - 1]}`;
  return +a === new Date().getFullYear() ? s : `${s} ${a}`;
}
function dataHora(x) {
  if (!x) return '—';
  const d = R.dia(x).split('-').reverse().join('/');
  const h = String(x).slice(11, 16);
  return h ? `${d} ${h}` : d;
}
const moeda = (n) => (n == null ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const numero = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 3 }));
function lerNum(txt) {
  let t = String(txt ?? '').replace(/R\$|\s/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
const digitos = (t) => String(t || '').replace(/\D/g, '');
const numSap = (t) => { const d = digitos(t); return d.length >= 6 && d.length <= 12 ? d : null; };
/** Título da caixinha de conteúdo da embalagem: "Cada saco tem". */
const rotuloEmb = (u) => `Cada ${u?.nome ? String(u.nome).toLowerCase() : 'embalagem'} tem`;
const qtdTexto = (s) => `${numero(s.qtd)} ${s.un}${s.emb ? ` de ${s.emb}` : ''}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

const App = { usuario: null, real: null, rawK: null, cfg: null, flash: [], sujo: false, pendente: false };
const PAPEIS = dic({ solicitante: 'Solicitante', suprimentos: 'Comprador', gestor: 'Gestor (só consulta)', admin: 'Administrador' });
/** Administrador pode ver o app como comprador ou como solicitante (só muda a tela, continua sendo ele). */
function definirUsuario(u) {
  App.real = u;
  let ver = null;
  try { ver = sessionStorage.getItem('compras:vercomo'); } catch { /* ok */ }
  App.usuario = u && u.papel === 'admin' && PAPEIS[ver] && ver !== 'admin' ? { ...u, papel: ver } : u;
}
const cad = () => Dados.cad();
const pessoa = (id) => cad().usuarios.find((u) => u.id === id);
const nomeDe = (id) => pessoa(id)?.nome || '—';
const iniciais = (nome) => (nome || '?').split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const centroDe = (cod) => cad().centros.find((c) => c.codigo === cod);
const rotuloCentro = (cod) => { const c = centroDe(cod); return c?.descricao ? `${cod} · ${c.descricao}` : cod; };
const comprador = () => R.comprador(App.usuario);
/** Vê os números de todos (comprador, administrador ou gestor). */
const consulta = () => R.consulta(App.usuario);
const paginaInicial = () => (comprador() ? 'compras' : consulta() ? 'gerencial' : 'minhas');
const prazosAtuais = () => R.prazos(cad());
const textoBusca = (s) => [s.titulo, s.cod, s.rc, s.oc, s.forn, s.forn_sug, s.desc, s.marca, s.sap, s.para, s.cobrar, s.coord, nomeDe(s.por)].join(' ').toLowerCase();
/** Só links http(s): um link "javascript:" gravado por alguém mal-intencionado não vira clique perigoso. */
const urlSegura = (u) => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || '').trim()) ? String(u).trim() : null);
const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9µ]+/g, ' ').trim();

/** Catálogo do que já foi pedido: um registro por item (o mais recente), com quantas vezes saiu. */
let _catalogo = { versao: -1, mapa: new Map() };
function catalogo() {
  if (_catalogo.versao === Loja.versao()) return _catalogo.mapa;
  const mapa = new Map();
  const lista = Dados.todas().filter((s) => !s.cancelada).sort((a, b) => a.criado.localeCompare(b.criado));
  for (const s of lista) {
    const k = norm(s.titulo);
    if (!k) continue;
    const x = mapa.get(k) || { k, vezes: 0, minhas: 0 };
    x.vezes++;
    if (s.por === App.usuario.id) x.minhas++;
    Object.assign(x, { titulo: s.titulo, un: s.un, emb: s.emb, marca: s.marca || x.marca, sap: s.sap || x.sap, desc: s.desc || x.desc,
      preco: s.preco ?? x.preco, forn: s.forn || x.forn, quando: R.dia(s.criado) });
    mapa.set(k, x);
  }
  _catalogo = { versao: Loja.versao(), mapa };
  return mapa;
}
function buscarCatalogo(txt, max = 5) {
  const palavras = norm(txt).split(' ').filter((w) => w.length > 1);
  if (!palavras.length) return [];
  return [...catalogo().values()].filter((x) => palavras.every((w) => x.k.includes(w)))
    .sort((a, b) => b.minhas - a.minhas || b.vezes - a.vezes || b.quando.localeCompare(a.quando)).slice(0, max);
}
/** Compras anteriores do mesmo item (mesmo nome ou mesmo código SAP), mais recentes primeiro. */
function comprasAnteriores(s, max = 5) {
  const k = norm(s.titulo);
  return Dados.todas().filter((x) => x.id !== s.id && !x.cancelada && R.podeVer(App.usuario, x)
    && (norm(x.titulo) === k || (s.sap && x.sap === s.sap)) && x.criado < s.criado)
    .sort((a, b) => b.criado.localeCompare(a.criado)).slice(0, max);
}

function reg(s, txt, tipo = 'evento') {
  (s.hist ||= []).push({ em: R.agora(), por: App.usuario.id, tipo, txt });
  s.atualizado = R.agora();
}
function flash(txt, tipo = 'ok') { App.flash.push({ txt, tipo }); }

// ------------------------------------------------------------------ rotas
function rota() {
  const h = location.hash.slice(1) || '/';
  const [p, q = ''] = h.split('?');
  return { partes: p.split('/').filter(Boolean), q: Object.fromEntries(new URLSearchParams(q)) };
}
function link(path, q = {}) {
  const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null && v !== false)).toString();
  return `#${path}${qs ? `?${qs}` : ''}`;
}
const ir = (h) => { if (location.hash === h) render(); else location.hash = h; };

// ------------------------------------------------------------------ peças visuais
const SIMBOLO = (t = 30) => `<svg width="${t}" height="${Math.round(t * 36.8 / 40.3)}" viewBox="11.5 -0.5 40.3 36.8" aria-hidden="true" fill="#00C65E"><path d="M33.9 27.31v7.92c0 .36.33.63.68.56 8-1.53 14.41-7.57 16.51-15.38.1-.36-.17-.72-.55-.72h-9.05c-4.19 0-7.59 3.41-7.59 7.62Z"/><path d="M21.68 19.69h-9.06c-.38 0-.65.36-.55.72 2.1 7.81 8.51 13.85 16.51 15.38.36.07.69-.2.69-.56v-7.92c0-4.21-3.4-7.62-7.59-7.62Z"/><path d="M43.69 0h-9.06c-.38 0-.65.36-.55.72 2.1 7.81 8.51 13.85 16.51 15.38.35.07.68-.2.68-.56V7.62C51.27 3.41 47.88 0 43.69 0Z"/><path d="M11.89 7.62v7.92c0 .36.33.63.68.56 8-1.53 14.41-7.57 16.51-15.38.1-.36-.17-.72-.54-.72h-9.06c-4.19 0-7.59 3.41-7.59 7.62Z"/></svg>`;
const SOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const LUA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/></svg>';
const TEMA = `<button type="button" class="tema" data-click="tema" aria-label="Alternar tema claro ou escuro" title="Tema claro / escuro"><span class="p-clr">${SOL}Claro</span><span class="p-esc">${LUA}Escuro</span></button>`;
const ICONE = {
  compras: '<path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.5L21 8H6.2"/><circle cx="10" cy="20.5" r="1"/><circle cx="17" cy="20.5" r="1"/>',
  painel: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  historico: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  minhas: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  nova: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  gerencial: '<path d="M12 3v9l7.8 4.5"/><circle cx="12" cy="12" r="9"/>',
  pendencias: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
  meu: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  pessoas: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  cadastros: '<path d="M4 6h16M4 12h16M4 18h10"/>',
};
const icone = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONE[k]}</svg>`;
const TITULO_PAG = dic({ compras: 'Compras', painel: 'Painel', historico: 'Histórico', minhas: 'Minhas solicitações', nova: 'Nova solicitação',
  gerencial: 'Gerencial', pendencias: 'Pendências por pessoa', meu: 'Meu painel',
  s: 'Solicitação', editar: 'Editar solicitação', montagem: 'Montar RC', senha: 'Trocar senha', admin: 'Administração' });

const chipStatus = (s) => { const st = R.status(s); return `<span class="chip st-${st}">${R.NOME[st]}</span>`; };
/** Selo que responde “já foi comprado?”. */
const selo = (s) => { const [k, t] = R.compra(s); return `<span class="selo se-${k}">${esc(t)}</span>`; };
const chipPrazo = (s) => { const p = R.prazo(s); return `<span class="pz pz-${p.situacao}">${p.texto}</span>`; };
const alta = (s) => (s.prio === 'ALTA' ? '<span class="alta">Alta</span>' : '');
const chipUrg = (u) => `<span class="urg u-${u.nivel}">${u.nome}</span>`;
function track(s, { big = false, mini = false } = {}) {
  const st = R.status(s);
  const cls = `track${big ? ' big' : ''}${mini ? ' mini' : ''}${st === 'aguardando_info' ? ' parada' : ''}${st === 'cancelada' ? ' cancelada' : ''}`;
  return `<div class="${cls}" role="img" aria-label="Etapa: ${R.NOME[st]}">${R.progresso(s).map((p) =>
    `<div class="${p.estado}"><b>${p.nome.replace('/', '/<wbr>')}</b>${big && p.data ? `<small>${dataCurta(p.data)}</small>` : ''}</div>`).join('')}</div>`;
}
const opcoes = (lista, sel, valor = (x) => x, rotulo = (x) => x) => lista.map((x) =>
  `<option value="${esc(valor(x))}" ${String(valor(x)) === String(sel ?? '') ? 'selected' : ''}>${esc(rotulo(x))}</option>`).join('');

// ------------------------------------------------------------------ layout
function layout(corpo) {
  const u = App.usuario;
  const partes = rota().partes;
  const p = partes[0] || '';
  const sub = p === 'admin' ? partes[1] : '';
  const prin = comprador()
    ? [['compras', 'Compras', 'Compras'], ['pendencias', 'Pendências por pessoa', 'Pessoas'], ['painel', 'Painel', 'Painel'], ['gerencial', 'Gerencial', 'Gerencial'], ['historico', 'Histórico', 'Histórico'], ['minhas', 'Minhas solicitações', 'Minhas']]
    : consulta()
      ? [['gerencial', 'Gerencial', 'Gerencial'], ['painel', 'Painel', 'Painel'], ['pendencias', 'Pendências por pessoa', 'Pessoas'], ['historico', 'Histórico', 'Histórico'], ['minhas', 'Minhas solicitações', 'Minhas']]
      : [['minhas', 'Minhas solicitações', 'Minhas'], ['meu', 'Meu painel', 'Painel']];
  const aConfirmar = Dados.todas().filter((s) => s.por === u.id && R.etapaItem(s) === 'faturado');
  const item = ([k, n, curto], cls = '', ic = k, ativo = p === k) => `<a href="#/${k}" class="${[ativo ? 'on' : '', cls].join(' ').trim()}" ${ativo ? 'aria-current="page"' : ''} title="${n}">${icone(ic)}<span class="tl">${n}</span><span class="ts">${curto}</span>${k === 'minhas' && aConfirmar.length ? `<em class="bolha" aria-label="${aConfirmar.length} para confirmar">${aConfirmar.length}</em>` : ''}</a>`;
  const adm = u.papel === 'admin'
    ? `<div class="lat-lbl adm">Administração</div><nav class="adm" aria-label="Administração">
      ${item(['admin/usuarios', 'Pessoas e acessos', 'Pessoas'], 'adm', 'pessoas', sub === 'usuarios')}
      ${item(['admin/cadastros', 'Cadastros', 'Cadastros'], 'adm', 'cadastros', sub === 'cadastros')}</nav>` : '';
  const verComo = App.real.papel === 'admin'
    ? `<div class="lat-box"><span class="lat-lbl" style="padding:0;margin:0">Ver o app como</span>
      <span class="segm" role="group" aria-label="Ver o app como">${['admin', 'suprimentos', 'gestor', 'solicitante'].map((x) => `<button data-click="ver-como" data-papel="${x}" aria-pressed="${u.papel === x}">${{ admin: 'Admin', suprimentos: 'Comprador', gestor: 'Gestor', solicitante: 'Solicitante' }[x]}</button>`).join('')}</span></div>` : '';
  const conta = `<details class="conta"><summary aria-label="Menu do usuário"><span class="av">${esc(iniciais(u.nome))}</span></summary>
    <div class="menu">
      <div class="who"><b>${esc(u.nome)}</b><div class="tiny muted">${PAPEIS[App.real.papel]}${u.dep ? ` · ${esc(u.dep)}` : ''}</div></div>
      ${App.real.papel === 'admin' ? `<div class="vercomo" role="group" aria-label="Ver o app como"><span class="tiny muted">Ver o app como</span>
        ${['admin', 'suprimentos', 'gestor', 'solicitante'].map((x) => `<button data-click="ver-como" data-papel="${x}" class="${u.papel === x ? 'on' : ''}" aria-pressed="${u.papel === x}">${PAPEIS[x]}</button>`).join('')}</div><hr>` : ''}
      ${u.papel === 'admin' ? '<a href="#/admin/usuarios">Pessoas e acessos</a><a href="#/admin/cadastros">Cadastros</a>' : ''}
      <a href="#/senha">Trocar senha</a><hr><button data-click="sair">Sair</button>
    </div></details>`;
  const fl = App.flash.map((f) => `<div class="flash ${f.tipo}" role="status">${esc(f.txt)}</div>`).join('');
  App.flash = [];
  return `<div class="app"><aside class="lateral" aria-label="Menu principal">
    <a class="lat-brand" href="#/${paginaInicial()}">${SIMBOLO(30)}<span class="bt"><small>SLC Sementes</small>Compras</span></a>
    <a class="btn pri lat-nova" href="#/nova" title="Nova solicitação" aria-label="Nova solicitação">+<span class="tl">&nbsp;Nova solicitação</span></a>
    <div><nav class="prin" aria-label="Principal">${prin.map((x) => item(x)).join('')}</nav>${adm}</div>
    <div class="lat-pe">${verComo}
      <div class="lat-user"><span class="who"><span class="av sm">${esc(iniciais(u.nome))}</span><span><b>${esc(u.nome)}</b>${PAPEIS[App.real.papel]}</span></span>
        <span style="display:flex;gap:6px"><a class="btn sm" href="#/senha" title="Trocar senha" aria-label="Trocar senha">Senha</a><button class="btn sm" data-click="sair">Sair</button></span></div>
      ${conta}
    </div>
  </aside>
  <div class="appmain">
    <div class="gbar"><div class="wrap">
      <div class="gesq"><button type="button" class="recolher" data-click="menu" aria-label="Ocultar ou mostrar o menu" title="Ocultar ou mostrar o menu"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg></button>
      <div class="crumb"><b>${esc(TITULO_PAG[p] || 'Compras')}</b><span>SLC Sementes · ${esc(u.nome)} · ${PAPEIS[u.papel]}</span></div></div>
      <div class="gf"><span class="sync" id="sync" aria-live="polite"></span>${TEMA}</div>
    </div></div>
    ${u.papel !== App.real.papel ? `<div class="faixa-vercomo"><div class="wrap"><span>Você está vendo o app como <b>${PAPEIS[u.papel]}</b>. Suas ações continuam sendo registradas no seu nome.</span>
      <button class="link" data-click="ver-como" data-papel="admin">Voltar a administrador</button></div></div>` : ''}
    ${aConfirmar.length && !['minhas', 's'].includes(p) ? `<div class="faixa-aviso"><div class="wrap"><span><b>${plural(aConfirmar.length, 'compra sua foi entregue ou faturada', 'compras suas foram entregues ou faturadas')}.</b> Confirme se recebeu.</span>
      <a href="${aConfirmar.length === 1 ? `#/s/${aConfirmar[0].id}` : '#/minhas'}">Confirmar recebimento</a></div></div>` : ''}
    <main><div class="wrap">${fl}${corpo}</div></main>
  </div></div>`;
}

function atualizarSync() {
  const el = document.getElementById('sync');
  if (!el) return;
  const e = Loja.estado();
  if (App.pendente) { el.innerHTML = '<button class="link" data-click="recarregar">Há novidades · atualizar</button>'; return; }
  if (e.salvando > 0) el.textContent = 'Salvando…';
  else if (e.situacao === 'erro') { el.textContent = 'Sem conexão'; el.title = e.erro || ''; }
  else el.textContent = e.quando ? `Atualizado ${String(e.quando.getHours()).padStart(2, '0')}:${String(e.quando.getMinutes()).padStart(2, '0')}` : '';
}

// ------------------------------------------------------------------ render
const PAGINAS = dic(); // o nome da página vem do endereço
function render() {
  const { partes, q } = rota();
  if (!App.usuario) return;
  if (App.usuario.trocar && partes[0] !== 'senha') { location.hash = '#/senha'; return; }
  let p = partes[0] || paginaInicial();
  if (!PAGINAS[p]) p = paginaInicial();
  let html;
  try {
    html = PAGINAS[p](partes.slice(1), q);
  } catch (e) {
    console.error(e);
    html = `<div class="card empty"><h2>Não foi possível abrir esta página</h2><p>${esc(e.message)}</p></div>`;
  }
  if (html == null) return;
  document.getElementById('app').innerHTML = layout(html);
  document.title = `${document.querySelector('main h1')?.textContent || 'Compras'} · SLC Sementes`;
  App.sujo = false;
  App.pendente = false;
  depois();
  atualizarSync();
}
let _depois = [];
const aoRenderizar = (f) => _depois.push(f);
function depois() { const fs = _depois; _depois = []; fs.forEach((f) => f()); }

// ------------------------------------------------------------------ cartões / listas
function cartao(s, acao) {
  const st = R.status(s);
  return `<a class="card sol ${acao ? 'todo' : ''}" href="#/s/${s.id}">
    <div><div class="t">${esc(s.titulo)}</div><div class="meta">${esc(s.cod)} · aberta em ${dataCurta(s.criado)}</div></div>
    ${acao ? `<span class="acao">${acao}</span>` : ''}
    <div>${selo(s)}<div class="etapa" style="margin:8px 0">${R.compra(s)[1] === R.NOME[st] ? '' : R.NOME[st]}</div>${track(s, { mini: true })}</div>
    ${s.rc || s.oc || s.para ? `<div class="nums">${[s.para && `Para ${esc(s.para)}`, s.rc && `RC <b class="num">${esc(s.rc)}</b>`, s.oc && `Pedido <b class="num">${esc(s.oc)}</b>`,
      s.prev && R.etapaItem(s) === 'oc' && `chega ~${dataCurta(s.prev)}`].filter(Boolean).join(' · ')}</div>` : ''}
    <div class="rod"><span>Precisa até <b class="num">${dataCurta(s.precisa)}</b></span><span>${chipPrazo(s)} ${alta(s)}</span></div>
  </a>`;
}

PAGINAS.minhas = (_, q) => {
  const u = App.usuario;
  let minhas = Dados.todas().filter((s) => s.por === u.id).sort((a, b) => b.criado.localeCompare(a.criado));
  const busca = (q.q || '').trim().toLowerCase();
  if (busca) minhas = minhas.filter((s) => textoBusca(s).includes(busca));
  const acao = minhas.filter((s) => R.precisaDeMim(s));
  const ids = new Set(acao.map((s) => s.id));
  const resto = minhas.filter((s) => !ids.has(s.id));
  const and = resto.filter(R.aberta);
  const conc = resto.filter((s) => !R.aberta(s));
  const aba = q.aba === 'concluidas' ? 'concluidas' : 'andamento';
  const todas = aba === 'andamento' ? and : conc;
  const lista = todas.slice(0, 60);
  let corpo;
  if (lista.length) corpo = `<div class="cards">${lista.map((s) => cartao(s)).join('')}</div>${todas.length > lista.length ? `<p class="muted small" style="margin-top:16px">Mostrando as ${lista.length} mais recentes. Use a busca para achar outras.</p>` : ''}`;
  else if (!acao.length) corpo = `<div class="card empty">${busca ? `<h2>Nada encontrado para “${esc(q.q)}”</h2><p>Tente outro termo.</p>` : aba === 'concluidas' ? '<h2>Nenhuma compra concluída ainda</h2>' : '<h2>Nenhuma compra em andamento</h2><p>Precisa de algo? Abra uma solicitação e acompanhe por aqui.</p><a class="btn pri" href="#/nova">+ Nova solicitação</a>'}</div>`;
  else corpo = `<p class="muted">Nada mais ${aba === 'andamento' ? 'em andamento' : 'concluído'}.</p>`;
  return `<div class="head"><div><h1>Minhas solicitações</h1><p class="muted">Acompanhe cada compra da abertura até a entrega.</p></div>
    <form class="filters" data-busca="minhas" role="search"><input type="hidden" name="aba" value="${aba}"><input type="search" name="q" value="${esc(q.q || '')}" placeholder="Buscar item, RC ou pedido" aria-label="Buscar">${consulta() ? '<a class="btn" href="#/meu">Meu painel</a>' : ''}</form></div>
    <div class="legenda-selo"><span><b class="selo se-nao">Ainda não comprado</b> pode já ter RC, que é só o pedido interno</span><span><b class="selo se-sim">Comprado</b> o pedido foi emitido para o fornecedor</span><span><b class="selo se-chegou">Entregue/faturado</b> falta você confirmar</span></div>
    ${acao.length ? `<section style="margin-bottom:48px"><h2 style="margin-bottom:16px">Precisa de você</h2><div class="cards">${acao.map((s) => cartao(s, R.precisaDeMim(s))).join('')}</div></section>` : ''}
    <div style="margin-bottom:20px"><nav class="tabs" aria-label="Situação">
      <a href="${link('/minhas', { aba: 'andamento', q: q.q })}" class="${aba === 'andamento' ? 'on' : ''}">Em andamento<span class="c">${and.length}</span></a>
      <a href="${link('/minhas', { aba: 'concluidas', q: q.q })}" class="${aba === 'concluidas' ? 'on' : ''}">Concluídas<span class="c">${conc.length}</span></a>
    </nav></div>${corpo}`;
};

// ------------------------------------------------------------------ formulário
function itemForm(n, s = {}, travado = false) {
  const p = `i${n}-`;
  const un = cad().unidades.filter((u) => u.ativo !== false || u.sigla === s.un);
  const grupos = [...new Set(un.map((u) => u.grupo))];
  const unSel = un.find((u) => u.sigla === s.un);
  const emb = unSel?.grupo === 'Embalagem';
  const ro = travado ? 'readonly' : '';
  const det = s.desc || s.marca || s.sap || s.link;
  return `<div class="it" data-item><input type="hidden" name="${p}grupo" value="${esc(s.grupo)}" data-grupo>
    <div class="ihead"><b data-num>Item</b>${s.grupo ? `<span class="tag" style="margin:0;background:var(--soft)">${esc(s.grupo)}</span>` : ''}${travado ? '<span class="tiny muted">Já tem RC: só o comprador altera</span>' : '<button type="button" class="link warn small" data-click="remover-item">Remover</button>'}</div>
    <div class="sugwrap"><label class="f" for="${p}titulo">O que você precisa? <span class="req">*</span></label>
      <input type="text" id="${p}titulo" name="${p}titulo" value="${esc(s.titulo)}" maxlength="160" placeholder="Ex.: Luva nitrílica tamanho M" autocomplete="off" data-titulo ${ro}>
      <div class="sugere" data-sugere hidden role="listbox" aria-label="Itens já pedidos antes"></div></div>
    <div class="irow">
      <div><label class="f" for="${p}qtd">Quantidade <span class="req">*</span></label>
        <input type="text" inputmode="decimal" id="${p}qtd" name="${p}qtd" value="${esc(numero(s.qtd))}" data-qtd autocomplete="off" ${ro}></div>
      <div><label class="f" for="${p}un">Unidade <span class="req">*</span></label>
        <div class="unrow"><select id="${p}un" name="${p}un" data-un ${travado ? 'disabled' : ''}><option value="">Escolha</option>
          ${grupos.map((g) => `<optgroup label="${esc(g)}">${un.filter((u) => u.grupo === g).map((u) => `<option value="${esc(u.sigla)}" data-emb="${u.grupo === 'Embalagem' ? 1 : 0}" data-nome="${esc(u.nome)}" ${u.sigla === s.un ? 'selected' : ''}>${esc(u.nome)} (${esc(u.sigla)})</option>`).join('')}</optgroup>`).join('')}
        </select>${travado ? `<input type="hidden" name="${p}un" value="${esc(s.un)}">` : ''}</div>
        <div class="embrow" data-emb-campo ${emb ? '' : 'hidden'}><label class="f" for="${p}emb" data-emb-rot>${esc(rotuloEmb(unSel))}</label>
          <input type="text" id="${p}emb" name="${p}emb" value="${esc(s.emb)}" maxlength="40" placeholder="ex.: 50 kg" aria-describedby="${p}emb-dica" ${ro}>
          <span class="tiny muted" id="${p}emb-dica">Quanto vem em cada um. Opcional.</span></div></div>
      <div class="preco"><label class="f" for="${p}preco">Preço por unidade</label>
        <input type="text" inputmode="decimal" id="${p}preco" name="${p}preco" value="${s.preco != null ? esc(numero(s.preco)) : ''}" placeholder="R$ aproximado" data-preco autocomplete="off" ${s.id && s.preco == null ? 'disabled' : ''} ${ro}>
        <label class="check small" style="margin-top:4px"><input type="checkbox" name="${p}sem_preco" value="1" data-sem-preco ${s.id && s.preco == null ? 'checked' : ''} ${travado ? 'disabled' : ''}> Não sei</label></div>
    </div>
    <details class="idet" ${det ? 'open' : ''}><summary>+ Especificação, marca, código SAP, link ou foto</summary>
      <div style="margin-top:16px"><label class="f" for="${p}desc">Especificação</label>
        <textarea id="${p}desc" name="${p}desc" rows="2" placeholder="Medidas, material, cor… quanto mais detalhe, mais rápido o comprador acha o item certo." ${ro}>${esc(s.desc)}</textarea></div>
      <div class="grid2">
        <div><label class="f" for="${p}marca">Marca e modelo</label><input type="text" id="${p}marca" name="${p}marca" value="${esc(s.marca)}" maxlength="160" ${ro}></div>
        <div><label class="f" for="${p}sap">Código SAP</label><input type="text" id="${p}sap" name="${p}sap" value="${esc(s.sap)}" maxlength="40" placeholder="Se souber" ${ro}></div>
        <div><label class="f" for="${p}link">Link de referência</label><input type="url" id="${p}link" name="${p}link" value="${esc(s.link)}" placeholder="https://" ${ro}></div>
        <div><label class="f" for="${p}foto">Foto do produto</label><input type="file" id="${p}foto" name="${p}foto" accept="image/*"></div>
      </div></details>
    <div class="itot">Total do item: <b class="num" data-itot>—</b></div>
  </div>`;
}

function paginaForm(s, base) {
  const c = cad();
  const ultima = Dados.todas().filter((x) => x.por === App.usuario.id).sort((a, b) => b.criado.localeCompare(a.criado))[0];
  const v = s || base || { dep: ultima?.dep || App.usuario.dep, centro: ultima?.centro, coord: ultima?.coord };
  const frequentes = s || base ? [] : [...catalogo().values()].filter((x) => x.minhas > 0)
    .sort((a, b) => b.minhas - a.minhas || b.quando.localeCompare(a.quando)).slice(0, 6);
  const pz = R.prazosMin(c);
  const coords = c.coordenadores.filter((x) => x.ativo !== false || x.nome === v.coord);
  const trav = s ? R.travada(App.usuario, s) : false;
  return `${s ? `<a class="back" href="#/s/${s.id}">← Voltar sem salvar</a>` : ''}
  <div class="head"><div><h1>${s ? 'Editar solicitação' : 'Nova solicitação'}</h1>
    <p class="muted">${s ? 'As alterações ficam registradas no histórico.' : 'O comprador junta seu pedido a uma RC no SAP e você acompanha aqui até a entrega.'}</p></div></div>
  <form data-acao="salvar-sol" id="form-sol" novalidate style="max-width:860px">
    ${s ? `<input type="hidden" name="sid" value="${s.id}">` : ''}
    <section class="card step"><h2><i>1</i>O que comprar</h2>
      <p class="hint">${s ? 'Para pedir outro item, abra uma nova solicitação.' : 'Precisa de mais de uma coisa? Adicione outros itens: cada um vira uma solicitação e é acompanhado separadamente.'}</p>
      ${s ? '' : `<div class="importar"><label class="btn sm">Importar itens de uma planilha<input type="file" accept=".xlsx,.csv,.txt" data-planilha-itens hidden></label>
        <button type="button" class="link small" data-click="modelo-itens">Baixar o modelo</button><span class="tiny muted">Uma linha por item. Cada planilha leva só um grupo de material.</span>
        <p class="hint" data-msg-planilha role="status"></p></div>`}
      ${frequentes.length ? `<div class="chips"><span class="tiny muted">Pedir de novo:</span>${frequentes.map((x) => `<button type="button" class="chip" data-click="usar-sugestao" data-k="${esc(x.k)}">${esc(x.titulo)}</button>`).join('')}</div>` : ''}
      <div id="itens">${itemForm(0, s || (base ? { ...base, id: undefined } : {}), trav)}</div>
      ${s ? '' : '<button type="button" class="btn" data-click="add-item" style="margin-top:16px">+ Outro item</button>'}
    </section>
    <section class="card step"><h2><i>2</i>Para quem, onde e quando</h2><p class="hint">Quem solicitou, onde entregar e até quando.</p>
      <div class="grid2">
        <div><label class="f" for="dep">Departamento <span class="req">*</span></label><select id="dep" name="dep"><option value="">Escolha</option>${opcoes(c.departamentos.filter((d) => d.ativo !== false || d.nome === v.dep), v.dep, (d) => d.nome, (d) => d.nome)}</select></div>
        <div><label class="f" for="centro">Entregar no centro <span class="req">*</span></label><select id="centro" name="centro"><option value="">Escolha</option>${opcoes(c.centros.filter((x) => x.ativo !== false || x.codigo === v.centro), v.centro, (x) => x.codigo, (x) => (x.descricao ? `${x.codigo} · ${x.descricao}` : x.codigo))}</select></div>
        <div><label class="f" for="coord">Coordenador que solicitou <span class="req">*</span></label>${coords.length
          ? `<select id="coord" name="coord"><option value="">Escolha</option>${opcoes(coords, v.coord, (x) => x.nome, (x) => x.nome)}</select>`
          : `<input type="text" id="coord" name="coord" value="${esc(v.coord)}" maxlength="80" placeholder="Nome do coordenador">`}</div>
        <div><label class="f" for="para">Para quem é? <span class="muted small">(opcional)</span></label><input type="text" id="para" name="para" value="${esc(v.para)}" maxlength="120" placeholder="Se está pedindo por outra pessoa ou equipe. Ex.: equipe do turno da noite"></div>
        <div><span class="f">Prioridade <span class="req">*</span></span><div class="seg prio" role="radiogroup" aria-label="Prioridade">
          ${Object.entries(R.PRIO).map(([k, n]) => `<label><input type="radio" name="prio" value="${k}" data-prazo="${pz[k]}" ${v.prio === k ? 'checked' : ''}><span>${n}<small>a partir de ${pz[k]} dias</small></span></label>`).join('')}</div></div>
        <div><label class="f" for="precisa">Preciso receber até <span class="req">*</span></label>
          <input type="date" id="precisa" name="precisa" value="${esc(s ? s.precisa : '')}" data-criado="${s ? R.dia(s.criado) : R.hoje()}" data-antes="${s ? `${s.prio}|${s.precisa}` : ''}"><div class="hint" id="hint-prazo" role="status"></div>
          ${comprador() ? `<div data-excecao hidden style="margin-top:8px"><label class="f" for="prazo_exc">Por que liberar um prazo menor? <span class="req">*</span></label><input type="text" id="prazo_exc" name="prazo_exc" value="${esc(s?.prazo_exc)}" maxlength="200" placeholder="Só o comprador pode liberar"></div>` : ''}</div>
        <div><span class="f">Categoria <span class="req">*</span></span><div class="seg" role="radiogroup" aria-label="Categoria">
          <label><input type="radio" name="cat" value="OPEX" ${v.cat === 'OPEX' ? 'checked' : ''}><span>OPEX<small>consumo</small></span></label>
          <label><input type="radio" name="cat" value="CAPEX" ${v.cat === 'CAPEX' ? 'checked' : ''}><span>CAPEX<small>investimento</small></span></label></div>
          <div class="hint" id="hint-capex" ${v.cat === 'CAPEX' ? '' : 'hidden'}>CAPEX precisa de número de imobilizado; o comprador cuida disso.</div></div>
      </div></section>
    <section class="card step"><h2><i>3</i>Por que comprar</h2><p class="hint">Uma boa justificativa evita idas e vindas.</p>
      <div class="col" style="gap:20px">
        <div><label class="f" for="just">Para que será usado <span class="req">*</span></label><textarea id="just" name="just" placeholder="Para que será usado e por que agora.">${esc(v.just)}</textarea></div>
        <div><label class="f" for="impactos">O que acontece se não chegar a tempo? <span class="req" id="req-impactos" ${v.prio === 'ALTA' ? '' : 'hidden'}>*</span></label><textarea id="impactos" name="impactos" placeholder="Ex.: o laboratório para as análises de germinação.">${esc(v.impactos)}</textarea></div>
        <div><label class="f" for="forn_sug">Fornecedor sugerido ou orçamento <span class="muted small">(opcional)</span></label><input type="text" id="forn_sug" name="forn_sug" value="${esc(v.forn_sug)}" maxlength="160" placeholder="Ex.: LabMais Científica, orçamento nº 123 em anexo"></div>
        <details class="idet" ${v.obs ? 'open' : ''}><summary>+ Observações e anexos (orçamentos, propostas)</summary>
          <div class="col" style="gap:20px;margin-top:16px">
            <div><label class="f" for="obs">Observações</label><textarea id="obs" name="obs" placeholder="Armazenamento, horário de recebimento, compra anterior…">${esc(v.obs)}</textarea></div>
            <div><label class="f" for="anexos">Anexos</label><input type="file" id="anexos" name="anexos" multiple><p class="hint">Até 8 MB por arquivo. Ficam criptografados.</p></div>
          </div></details>
      </div></section>
    <div class="formbar"><span class="total">Total estimado<b class="num" id="total">R$ 0,00</b></span>
      <span style="display:flex;gap:10px">${s ? `<a class="btn" href="#/s/${s.id}">Cancelar</a>` : ''}<button class="btn pri">${s ? 'Salvar alterações' : 'Enviar ao comprador'}</button></span></div>
  </form>`;
}

PAGINAS.nova = (_, q) => {
  const base = q.de ? Dados.sol(q.de) : null;
  aoRenderizar(prepararForm);
  return paginaForm(null, base && R.podeVer(App.usuario, base) ? base : null);
};
PAGINAS.editar = ([sid]) => {
  const s = Dados.sol(sid);
  if (!s || !R.podeEditar(App.usuario, s)) {
    const motivo = s?.rc && R.aberta(s) ? '<p>Ela já tem RC no SAP. Para mudar algo, escreva na conversa da solicitação que o comprador ajusta.</p>' : '';
    return `${s ? `<a class="back" href="#/s/${s.id}">← Voltar</a>` : ''}<div class="card empty"><h2>Não dá para editar esta solicitação</h2>${motivo}</div>`;
  }
  aoRenderizar(prepararForm);
  return paginaForm(s);
};

function prepararForm() {
  const form = document.getElementById('form-sol');
  if (!form) return;
  const renumerar = () => form.querySelectorAll('[data-item]').forEach((el, i, todos) => {
    el.querySelector('[data-num]').textContent = todos.length > 1 ? `Item ${i + 1}` : 'Item';
    const rm = el.querySelector('[data-click="remover-item"]');
    if (rm) rm.hidden = todos.length === 1;
  });
  const totais = () => {
    let total = 0;
    form.querySelectorAll('[data-item]').forEach((el) => {
      const q = lerNum(el.querySelector('[data-qtd]').value);
      const sem = el.querySelector('[data-sem-preco]');
      const pr = el.querySelector('[data-preco]');
      pr.disabled = sem.checked || pr.readOnly;
      const p = sem.checked ? null : lerNum(pr.value);
      const t = q > 0 && p > 0 ? q * p : null;
      el.querySelector('[data-itot]').textContent = t ? moeda(t) : '—';
      total += t || 0;
    });
    document.getElementById('total').textContent = moeda(total);
  };
  const dica = () => {
    const pr = form.querySelector('input[name=prio]:checked');
    const d = form.precisa.value;
    const h = document.getElementById('hint-prazo');
    document.getElementById('req-impactos').hidden = pr?.value !== 'ALTA';
    document.getElementById('hint-capex').hidden = form.querySelector('input[name=cat]:checked')?.value !== 'CAPEX';
    const exc = form.querySelector('[data-excecao]');
    if (exc) exc.hidden = true;
    h.style.color = '';
    if (!pr) { h.textContent = 'Escolha primeiro a prioridade: ela define a partir de que data dá para pedir.'; return; }
    const nome = R.PRIO[pr.value];
    const minimo = R.primeiraData(cad(), pr.value, form.precisa.dataset.criado);
    // o calendário já não deixa escolher antes do prazo da prioridade (uma edição que não mexe na data continua valendo)
    const igual = form.precisa.dataset.antes === `${pr.value}|${d}`;
    if (exc || igual) form.precisa.removeAttribute('min'); else form.precisa.min = minimo;
    if (!d) { h.textContent = `Prioridade ${nome}: a partir de ${dataHora(minimo)}.`; return; }
    if (d >= minimo || igual) { h.textContent = `Faltam ${R.dias(R.hoje(), d)} dias. Prioridade ${nome}: a partir de ${dataHora(minimo)}.`; if (exc && igual && form.prazo_exc.value) exc.hidden = false; return; }
    h.style.color = 'var(--red)';
    if (exc) { exc.hidden = false; h.textContent = `Abaixo do mínimo da prioridade ${nome} (${dataHora(minimo)}). Como comprador, você pode liberar com uma justificativa.`; return; }
    const cabe = Object.keys(R.PRIO).filter((k) => d >= R.primeiraData(cad(), k, form.precisa.dataset.criado)).map((k) => R.PRIO[k]);
    h.textContent = `Prioridade ${nome} só aceita datas a partir de ${dataHora(minimo)}. ${cabe.length ? `Para esta data, use prioridade ${cabe.join(' ou ')}.` : 'Se for emergência, fale com o comprador: só ele libera um prazo menor.'}`;
  };
  const sugerir = (campo) => {
    const caixa = campo.parentElement.querySelector('[data-sugere]');
    const lista = campo.value.trim().length >= 3 ? buscarCatalogo(campo.value) : [];
    if (!lista.length || (lista.length === 1 && lista[0].titulo === campo.value.trim())) { caixa.hidden = true; return; }
    caixa.innerHTML = `<div class="tiny muted" style="padding:8px 12px 4px">Já pedido antes. Escolha para preencher unidade, preço e código:</div>${lista.map((x) =>
      `<button type="button" role="option" data-click="usar-sugestao" data-k="${esc(x.k)}"><b>${esc(x.titulo)}</b>
        <span class="tiny muted">${[x.emb ? `${esc(x.un)} de ${esc(x.emb)}` : esc(x.un), x.preco != null && `~${moeda(x.preco)}`, x.sap && `SAP ${esc(x.sap)}`,
          x.forn && esc(x.forn), `${x.vezes}× · última ${dataCurta(x.quando)}`].filter(Boolean).join(' · ')}</span></button>`).join('')}`;
    caixa.hidden = false;
  };
  form.addEventListener('input', (e) => {
    App.sujo = true;
    if (e.target.matches('[data-qtd],[data-preco]')) totais();
    if (e.target.matches('[data-titulo]') && !e.target.readOnly) sugerir(e.target);
  });
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') form.querySelectorAll('[data-sugere]').forEach((c) => { c.hidden = true; }); });
  form.addEventListener('focusout', (e) => {
    const caixa = e.target.closest('.sugwrap')?.querySelector('[data-sugere]');
    if (caixa) setTimeout(() => { if (!caixa.contains(document.activeElement)) caixa.hidden = true; }, 150);
  });
  form.addEventListener('change', (e) => {
    App.sujo = true;
    if (e.target.matches('[data-un]')) {
      const emb = e.target.selectedOptions[0]?.dataset.emb === '1';
      const op = e.target.selectedOptions[0];
      const campo = e.target.closest('[data-item]').querySelector('[data-emb-campo]');
      campo.hidden = !emb;
      if (emb) campo.querySelector('[data-emb-rot]').textContent = rotuloEmb({ nome: op.dataset.nome });
    }
    if (e.target.matches('[data-sem-preco]')) totais();
    dica();
  });
  form._renumerar = renumerar;
  form._totais = totais;
  renumerar();
  totais();
  dica();
}

// ------------------------------------------------------------------ detalhe
PAGINAS.s = ([sid]) => {
  const s = Dados.sol(sid);
  if (!s) return '<div class="card empty"><h2>Solicitação não encontrada</h2><p>Ela pode ter sido apagada ou o link está errado.</p></div>';
  if (!R.podeVer(App.usuario, s)) return '<div class="card empty"><h2>Sem acesso</h2><p>Você só vê as suas solicitações.</p></div>';
  const u = App.usuario;
  const st = R.status(s);
  const pz = R.prazo(s);
  const dono = s.por === u.id;
  const sup = comprador();
  const aberta = R.aberta(s);
  const e = R.etapaItem(s);
  const c = cad();
  const mont = Dados.montagens().find((m) => m.itens.includes(s.id));
  const antes = comprasAnteriores(s);
  const unNome = c.unidades?.find((x) => x.sigla === s.un)?.nome;

  // próximo passo do comprador
  let nx = { k: null, txt: '' };
  const outras = [];
  if (sup) {
    if (!aberta) nx.txt = `Compra ${st === 'entregue' ? 'concluída.' : 'cancelada.'}`;
    else if (R.precisaJustificar(s)) nx = { k: 'atraso', txt: `${pz.texto}. Registre o motivo: ele aparece para o solicitante e alimenta o painel.` };
    else if (s.pend) nx = { k: 'aguardando', txt: 'Devolvida. Esperando o solicitante ajustar:' };
    else if (s.retornou_em) nx = { k: 'revisada', txt: `Voltou do ajuste. Confira as mudanças no histórico${e === 'rc' ? '; como já está na RC, corrija a linha no SAP.' : '.'}` };
    else if (R.problema(s)) nx = { k: 'faturar', txt: `O solicitante informou: ${R.RECEB[s.rec].toLowerCase()}. Resolva com o Suprimentos e marque de novo quando estiver certo.` };
    else if (e === 'pendente') nx = { k: 'montar', txt: mont ? 'Esta linha está numa RC em montagem.' : 'Crie a RC no SAP (ME51N) e informe o número aqui. Se quiser, junte antes com outras linhas do mesmo destino.' };
    else if (e === 'rc') nx = { k: 'oc', txt: 'RC com Suprimentos. Quando o pedido sair, lance o número aqui.' };
    else if (e === 'oc') nx = { k: 'faturar', txt: 'Pedido emitido. Quando o fornecedor entregar ou faturar, marque aqui: o solicitante recebe o aviso para confirmar.' };
    else if (e === 'faturado') nx = { k: 'avisar', txt: `Esperando ${nomeDe(s.por)} confirmar o recebimento. O aviso já aparece no app dessa pessoa.` };
    if (aberta) {
      if (s.resp !== u.id) outras.push(['assumir', 'Assumir']);
      outras.push(['encaminhar', 'Encaminhar para outro comprador']);
      if (e === 'rc' && !s.pend) outras.push(['rc', 'Corrigir o número da RC']);
      if ((e === 'rc' || e === 'oc') && nx.k !== 'oc') outras.push(['oc', e === 'oc' ? 'Corrigir o pedido' : 'Lançar pedido do Suprimentos']);
      if (e === 'oc' && nx.k !== 'faturar') outras.push(['faturar', 'Marcar como entregue/faturado']);
      if (e === 'faturado') outras.push(['desfazer-fat', 'Desfazer “entregue/faturado”']);
      if (e === 'oc' && nx.k !== 'previsao') outras.push(['previsao', 'Atualizar previsão de entrega']);
    }
    if ((['atrasada', 'entregue_atrasada'].includes(pz.situacao) || s.atraso_motivo) && nx.k !== 'atraso') outras.push(['atraso', 'Justificar atraso']);
    if (s.cat === 'CAPEX') outras.push(['imob', `Imobilizado / OI${s.imob ? '' : ' · pendente'}`]);
    if (R.podeReceber(u, s)) outras.push(['receber', dono ? 'Confirmar recebimento' : 'Confirmar no lugar do solicitante']);
    if (aberta) outras.push(['cancelar', 'Cancelar']);
  }
  const H = (k) => `<input type="hidden" name="sid" value="${s.id}">`;
  const compradores = c.usuarios.filter((x) => x.ativo && R.comprador(x));
  const formReceber = () => `<form data-acao="receber" class="stack-sm">${H()}
    <fieldset><legend class="f" style="padding:0">${esc(s.titulo)} <span class="muted small">· ${esc(qtdTexto(s))}</span></legend>
      ${Object.entries(R.RECEB).map(([k, n]) => `<label class="check"><input type="radio" name="rec" value="${k}" ${k === 'total' ? 'checked' : ''}> ${n}</label>`).join('')}
      <textarea name="obs" rows="2" placeholder="Se veio faltando ou com problema, descreva" aria-label="Observação" style="margin-top:6px"></textarea></fieldset>
    <div><label class="f" for="data_rec">Chegou em</label><input type="date" id="data_rec" name="data" value="${s.data_fat && s.data_fat <= R.hoje() ? R.dia(s.data_fat) : R.hoje()}" max="${R.hoje()}"></div>
    <button class="btn pri full">Confirmar</button></form>`;
  const acao = (k, principal = false) => {
    const pri = principal ? 'pri full' : '';
    switch (k) {
      case 'assumir': return `<form data-acao="assumir">${H()}<button class="btn ${pri}">Assumir esta solicitação</button></form>`;
      case 'encaminhar': return `<form data-acao="encaminhar" class="stack-sm">${H()}<select name="resp" aria-label="Comprador">${opcoes(compradores, s.resp, (x) => x.id, (x) => x.nome)}</select><button class="btn sm">Encaminhar</button></form>`;
      case 'devolver': return `<form data-acao="devolver" class="stack-sm">${H()}<textarea name="texto" rows="3" placeholder="O que falta ou precisa mudar. Ex.: informe o tamanho, envie foto do modelo" aria-label="O que ajustar"></textarea>${e !== 'pendente' ? `<p class="hint">A linha já está na RC ${esc(s.rc)}, então o solicitante não edita mais: ele só responde. Você ajusta a solicitação aqui e a linha no SAP.</p>` : '<p class="hint">A linha sai da fila (e da RC em montagem, se estiver numa) até o solicitante corrigir e reenviar.</p>'}<button class="btn ${principal ? 'pri full' : 'warn'}">Devolver ao solicitante</button></form>`;
      case 'aguardando': return `<div class="banner wait" style="padding:14px 16px;margin-bottom:14px"><div style="white-space:pre-wrap">${esc(s.pend)}</div><div class="tiny muted" style="margin-top:6px">Devolvida em ${dataHora(s.pend_em)}. Seu prazo está parado e recomeça do zero quando o solicitante reenviar.</div></div><form data-acao="encerrar-pend">${H()}<button class="btn sm">Resolvido por outro canal</button></form>`;
      case 'revisada': return `<form data-acao="revisada">${H()}<button class="btn pri full">Conferido</button></form>`;
      case 'montar': {
        if (mont) return `<a class="btn pri full" href="#/montagem/${mont.id}">Abrir a RC em montagem e criar a RC</a><p class="hint">Lá você copia as linhas para o SAP e informa o número.</p>`;
        const ms = Dados.montagens();
        const igual = ms.find((m) => m.centro === s.centro && m.cat === s.cat);
        return `<form data-acao="rc-direto" class="stack-sm">${H()}<button type="button" class="btn full" data-click="copiar-de" data-alvo="#sap-uma">Copiar esta linha para o SAP</button>
          <div id="sap-uma" hidden><table><tr data-sap="${s.id}"></tr></table></div>
          <div class="grid2"><div><label class="f" for="rc_num">Nº da RC</label><input type="text" inputmode="numeric" id="rc_num" name="numero" placeholder="10489446" autocomplete="off"></div><div><label class="f" for="rc_data">Criada em</label><input type="date" id="rc_data" name="data" value="${R.hoje()}" max="${R.hoje()}"></div></div>
          <button class="btn pri full">Criar RC</button></form>
        <form data-acao="juntar" class="stack-sm juntar-alt"><input type="hidden" name="itens" value="${s.id}"><span class="tiny muted">Ou junte com outras linhas antes de criar:</span>
          ${ms.length ? `<select name="montagem" aria-label="Qual RC em montagem">${ms.map((m) => `<option value="${m.id}" ${igual === m ? 'selected' : ''}>RC em montagem · ${esc(m.centro || 'vários')} (${m.itens.length} linhas)</option>`).join('')}<option value="" ${igual ? '' : 'selected'}>Nova RC em montagem</option></select>` : ''}
          <button class="btn">Juntar com outras linhas</button></form>`;
      }
      case 'rc': return `<form data-acao="rc-direto" class="stack-sm">${H()}<div class="grid2"><div><label class="f">Nº da RC</label><input type="text" inputmode="numeric" name="numero" value="${esc(s.rc)}" placeholder="10489446" autocomplete="off"></div><div><label class="f">Criada em</label><input type="date" name="data" value="${s.data_rc || R.hoje()}" max="${R.hoje()}"></div></div><button class="btn ${pri}">Salvar RC</button></form>`;
      case 'oc': return `<form data-acao="oc" class="stack-sm">${H()}<div class="grid2"><div><label class="f">Nº do pedido (OC)</label><input type="text" inputmode="numeric" name="numero" value="${esc(s.oc)}" placeholder="4500850346" autocomplete="off"></div><div><label class="f">Emitido em</label><input type="date" name="data" value="${s.data_oc || R.hoje()}" max="${R.hoje()}"></div></div><div><label class="f">Fornecedor</label><input type="text" name="forn" value="${esc(s.forn)}"></div><div class="grid2"><div><label class="f">Previsão de entrega</label><input type="date" name="prev" value="${esc(s.prev)}"></div><div><label class="f">Valor total do pedido</label><input type="text" inputmode="decimal" name="valor_oc" value="${s.oc_valor != null && (s.oc_moeda || 'BRL') === 'BRL' ? esc(numero(s.oc_valor)) : ''}" placeholder="R$ (opcional)" autocomplete="off"></div></div><p class="hint" style="margin:0">O valor também pode vir do relatório de pedidos do SAP, em Compras.</p>${camposClassificacao(s, principal ? 'oc' : 'oc2')}<button class="btn ${pri}">Salvar pedido</button></form>`;
      case 'previsao': return `<form data-acao="previsao" class="stack-sm">${H()}<div><label class="f">Nova previsão de entrega</label><input type="date" name="prev" value="${esc(s.prev)}"></div><button class="btn ${pri}">Salvar previsão</button></form>`;
      case 'faturar': return `<form data-acao="faturar" class="stack-sm">${H()}<div class="grid2"><div><label class="f">Entregue/faturado em</label><input type="date" name="data" value="${R.hoje()}" max="${R.hoje()}"></div><div><label class="f">Nota fiscal <span class="muted small">(opcional)</span></label><input type="text" name="nf" maxlength="40" autocomplete="off"></div></div><button class="btn ${pri}">Marcar como entregue/faturado</button><p class="hint" style="margin:0">Depois disso, ${esc(nomeDe(s.por))} confirma se recebeu.</p></form>`;
      case 'avisar': { const m = emailAviso([s]); return m ? `<a class="btn pri full" href="${esc(m)}">Avisar por e-mail</a><p class="hint">Abre o seu e-mail com a mensagem pronta. É só enviar.</p>` : ''; }
      case 'desfazer-fat': return `<form data-acao="desfazer-fat">${H()}<p class="hint" style="margin:0 0 10px">Use se marcou por engano. A compra volta para “Entrega”.</p><button class="btn">Desfazer</button></form>`;
      case 'atraso': return `<form data-acao="atraso" class="stack-sm">${H()}<select name="motivo" aria-label="Motivo do atraso"><option value="">Escolha o motivo</option>${opcoes(c.motivos.filter((m) => m.ativo !== false), s.atraso_motivo, (m) => m.nome, (m) => m.nome)}</select><textarea name="texto" rows="2" placeholder="Detalhes (opcional)" aria-label="Detalhes">${esc(s.atraso_txt)}</textarea><button class="btn ${pri}">Salvar justificativa</button></form>`;
      case 'imob': return `<form data-acao="imob" class="stack-sm">${H()}<input type="text" name="numero" value="${esc(s.imob)}" placeholder="Nº do imobilizado ou ordem de investimento" aria-label="Número do imobilizado"><button class="btn">Salvar</button></form>`;
      case 'receber': return formReceber();
      case 'cancelar': return `<form data-acao="cancelar" class="stack-sm" data-confirm="Cancelar esta solicitação? Isso fica registrado no histórico.">${H()}<textarea name="motivo" rows="2" placeholder="Motivo do cancelamento" aria-label="Motivo do cancelamento"></textarea><button class="btn warn">Cancelar solicitação</button></form>`;
      default: return '';
    }
  };

  let banner = '';
  if (R.problema(s)) banner = `<div class="banner late"><b>${esc(s.titulo)}: ${R.RECEB[s.rec].toLowerCase()}</b>${esc(s.rec_obs)}</div>`;
  else if (!sup) { const [k, t, x] = R.compra(s); banner = `<div class="situacao se-${k}"><span class="kicker">Já foi comprado?</span><b>${esc(t)}</b><p>${esc(x)}${s.prev && e === 'oc' ? ` Previsão: ${dataCurta(s.prev)}.` : ''}</p></div>`; }
  else if (s.pend && aberta && sup) banner = `<div class="banner wait"><b>Devolvida ao solicitante para ajuste</b><div style="white-space:pre-wrap">${esc(s.pend)}</div></div>`;
  else if (pz.situacao === 'atrasada' && s.atraso_motivo) banner = `<div class="banner late"><b>${pz.texto}</b>Motivo: ${esc(s.atraso_motivo)}${s.atraso_txt ? `. ${esc(s.atraso_txt)}` : ''}</div>`;

  const docs = (s.anexos || []);
  const slaRc = sup ? R.rcNoSla(c, s) : null;
  const nMin = R.param(c, 'nota_minima_sem_comentario');

  let lado;
  if (sup) {
    const podeDevolver = aberta && !s.pend;
    lado = `<section class="card pad next"><h2>Próximo passo</h2><p>${esc(nx.txt || 'Nada pendente agora.')}</p>${nx.k ? acao(nx.k, true) : ''}
      ${podeDevolver ? `<div class="devolve"><button type="button" class="btn full volta" data-open="dlg-devolver">↩ Devolver ao solicitante</button>
        <span class="tiny muted">Informação errada ou faltando? Ele ${e === 'pendente' ? 'corrige' : 'responde'} e reenvia.</span></div>
        <dialog id="dlg-devolver"><div class="stack-sm"><h2>Devolver ao solicitante</h2><p class="muted small">${esc(nomeDe(s.por))} recebe a solicitação de volta com a sua mensagem.</p>${acao('devolver', true)}<button type="button" class="btn" data-close>Voltar</button></div></dialog>` : ''}
      ${outras.length ? `<details class="more" style="margin-top:20px"><summary>Outras ações</summary>${outras.map(([k, n]) => `<details class="act"><summary>${n}</summary><div class="body">${acao(k)}</div></details>`).join('')}</details>` : ''}
      ${R.podeEditar(u, s) ? `<div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--line)"><a class="link" href="#/editar/${s.id}">Editar solicitação</a></div>` : ''}</section>
      ${s.cancelada || nx.k === 'oc' ? '' : `<section class="card pad next"><h2>Conta e centro de custo</h2><p>Vêm do cadastro pelo código SAP. Mude só se precisar.</p>
        <form data-acao="classificar" class="stack-sm">${H()}${camposClassificacao(s, 'cl')}<button class="btn full">Salvar</button></form></section>`}`;
  } else {
    let miolo;
    if (s.pend && aberta && R.podeResponder(u, s)) {
      miolo = `<h2>Devolvida para ajuste</h2><div class="banner wait" style="padding:14px 16px;margin:10px 0 16px;white-space:pre-wrap">${esc(s.pend)}</div>
        ${R.podeEditar(u, s) ? `<p class="small">1. <a href="#/editar/${s.id}"><b>Corrija a solicitação</b></a> (item, quantidade, descrição…).<br>2. Diga o que mudou e reenvie.</p>`
          : `<p class="small">Esta solicitação já tem a RC ${esc(s.rc)} no SAP, então não dá mais para editar. Responda abaixo o que precisa mudar e o comprador ajusta.</p>`}
        <form data-acao="reenviar" class="stack-sm">${H()}<textarea name="texto" rows="3" placeholder="O que você ajustou" aria-label="O que você ajustou"></textarea><input type="file" name="arquivos" multiple aria-label="Anexar arquivos"><button class="btn pri full">Reenviar ao comprador</button></form>`;
    } else if (R.podeReceber(u, s)) {
      miolo = `<h2>Você recebeu?</h2><p>O comprador marcou como entregue/faturado em ${dataCurta(s.data_fat)}${s.nf ? `, nota fiscal ${esc(s.nf)}` : ''}. Confirme o que chegou.</p>${formReceber()}`;
    } else if (dono && R.podeAvaliar(u, s)) {
      miolo = `<h2>Como foi o atendimento?</h2><p>Sua nota ajuda o time de compras a melhorar.</p>
        <form data-acao="avaliar" class="stack-sm">${H()}<div class="stars" role="radiogroup" aria-label="Nota de 1 a 5">${[5, 4, 3, 2, 1].map((n) => `<input type="radio" id="nota${n}" name="nota" value="${n}"><label for="nota${n}" title="${n}">★</label>`).join('')}</div>
        <textarea name="comentario" rows="2" placeholder="Comentário (obrigatório abaixo de ${nMin} estrelas)" aria-label="Comentário"></textarea><button class="btn pri full">Enviar avaliação</button></form>`;
    } else {
      miolo = `<h2>O que acontece agora</h2><p style="margin-bottom:0">${esc(R.proximoPasso(s, s.resp ? nomeDe(s.resp) : null))}</p>${dono && e === 'oc' ? '<p class="hint">Já chegou e o app ainda não pediu a confirmação? Avise o comprador em “Conversa e histórico”.</p>' : ''}`;
    }
    lado = `<section class="card pad next">${miolo}<div style="display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:20px;padding-top:16px;border-top:1px solid var(--line)">
      ${R.podeEditar(u, s) ? `<a class="link" href="#/editar/${s.id}">Editar</a>` : ''}${dono ? `<a class="link" href="${link('/nova', { de: s.id })}">Repetir compra</a>` : '<span class="tiny muted">Você está só consultando.</span>'}
      ${dono && aberta && !R.podeEditar(u, s) && !s.pend ? `<span class="tiny muted" style="flex-basis:100%">Já tem RC, então não dá mais para editar. Precisa mudar algo? Escreva em “Conversa e histórico”, aqui embaixo, que o comprador ajusta.</span>` : ''}
      ${R.podeCancelar(u, s) ? '<button type="button" class="link warn" data-open="dlg-cancelar">Cancelar</button>' : ''}</div></section>
      <dialog id="dlg-cancelar"><form data-acao="cancelar" class="stack-sm">${H()}<h2>Cancelar solicitação</h2><textarea name="motivo" rows="3" placeholder="Por que não precisa mais?" aria-label="Motivo"></textarea>
        <div class="acts"><button type="button" class="btn" data-close>Voltar</button><button class="btn warn">Cancelar solicitação</button></div></form></dialog>`;
  }

  const trk = [R.NOME[st] && `<span class="e">${{ pendente: 'Sem RC', rc: 'RC criada', oc: 'Pedido emitido', faturado: 'Entregue/faturado', recebido: 'Recebido', cancelado: 'Cancelado' }[e]}</span>`,
    s.rc && `<span class="num">RC ${esc(s.rc)}${s.item_rc ? ` · item ${s.item_rc}` : ''}</span>`, s.oc && `<span class="num">Pedido ${esc(s.oc)}</span>`,
    s.forn && `<span>${esc(s.forn)}</span>`, s.prev && e === 'oc' && `<span>Previsão ${dataCurta(s.prev)}</span>`,
    s.data_fat && `<span>Entregue/faturado em ${dataCurta(s.data_fat)}${s.nf ? ` · NF ${esc(s.nf)}` : ''}</span>`,
    s.rec && `<span>${R.RECEB[s.rec]}${s.data_rec ? ` em ${dataCurta(s.data_rec)}` : ''}</span>`,
    s.cancelada && s.motivo_canc && `<span>${esc(s.motivo_canc)}</span>`].filter(Boolean).join('');

  const cc = ccDe(s);
  const conta = contaDe(s);
  const grupo = grupoDe(s);
  return `<a class="back" href="${sup ? '#/compras' : dono ? '#/minhas' : '#/pendencias'}">← ${sup ? 'Compras' : dono ? 'Minhas solicitações' : 'Pendências'}</a>
  <div class="head" style="margin-bottom:24px"><div><h1>${esc(s.titulo)}</h1>
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:12px">${chipStatus(s)} ${chipPrazo(s)} ${alta(s)}${s.origem === 'sharepoint' ? ' <span class="tag t-mont" style="margin:0">SharePoint</span>' : ''}</div></div></div>
  <div class="det"><div class="col">
    <section class="card pad">${track(s, { big: true })}</section>
    ${banner}
    <section class="card pad ficha${s.cancelada ? ' cancel' : ''}"><div class="ficha-top"><div style="min-width:0"><span class="kicker">Item</span>
        <div class="ficha-item">${esc(s.titulo)}</div>
        <div class="ficha-qtd"><b class="num">${esc(numero(s.qtd))}</b> ${esc(s.un)}${s.emb ? ` de ${esc(s.emb)}` : ''}${unNome ? ` <span>· ${esc(unNome)}</span>` : ''}</div></div>
      <div class="val">${s.preco != null ? `<b>${moeda(R.valor(s))}</b><span class="tiny muted num">${s.oc_valor != null ? 'estimado · ' : ''}${moeda(s.preco)} / ${esc(s.un)}</span>` : '<span class="tiny muted">Sem preço estimado</span>'}${valorPedidoHtml(s)}</div></div>
      <dl class="ficha-grid">
        <div><dt>Quem pediu</dt><dd>${esc(nomeDe(s.por))}${s.para ? `<small>Para: ${esc(s.para)}</small>` : ''}</dd></div>
        <div><dt>Setor</dt><dd>${esc(s.dep)}</dd></div>
        <div><dt>Fazenda (centro)</dt><dd>${esc(s.centro)}${centroDe(s.centro)?.descricao ? `<small>${esc(centroDe(s.centro).descricao)}</small>` : ''}</dd></div>
        <div><dt>Precisa até</dt><dd>${dataCurta(s.precisa)}<small>Prioridade ${esc(R.PRIO[s.prio] || '')}</small></dd></div>
        <div><dt>Categoria</dt><dd>${esc(s.cat)}</dd></div>
        <div><dt>Coordenador</dt><dd>${s.coord ? esc(s.coord) : '<span class="muted">Não informado</span>'}</dd></div>
        <div><dt>Código SAP</dt><dd class="num">${s.sap ? esc(s.sap) : '<span class="muted">Não informado</span>'}${grupo ? `<small>${esc(grupo)}</small>` : ''}</dd></div>
        ${consulta() ? `<div><dt>Conta contábil</dt><dd>${conta ? `${esc(conta.codigo)}<small>${esc(conta.nome || 'conta fora do cadastro')}${conta.manual ? ' · alterada' : ''}</small>` : '<span class="muted">Falta definir</span>'}</dd></div>
        <div><dt>Centro de custo</dt><dd>${cc ? `${esc(cc.codigo)}<small>${esc(cc.nome || 'fora do cadastro')}${cc.manual ? ' · alterado' : ''}</small>` : '<span class="muted">Falta definir</span>'}</dd></div>` : ''}
      </dl>
      <div class="ficha-spec"><span class="lbl">Especificação</span>${s.marca || s.desc || urlSegura(s.link)
        ? `${s.marca ? `<p><b>Marca e modelo:</b> ${esc(s.marca)}</p>` : ''}${s.desc ? `<p style="white-space:pre-wrap">${esc(s.desc)}</p>` : ''}${urlSegura(s.link) ? `<p><a href="${esc(urlSegura(s.link))}" target="_blank" rel="noopener noreferrer">Abrir link de referência</a></p>` : ''}`
        : '<p class="muted">Nenhuma: só o nome do item.</p>'}</div>
      <div class="trk">${trk}</div></section>
    <section class="card pad"><h2 style="margin-bottom:20px">Sobre a solicitação</h2><dl class="kv">
      <dt>Por que comprar</dt><dd>${esc(s.just)}</dd>
      ${s.impactos ? `<dt>Se atrasar</dt><dd>${esc(s.impactos)}</dd>` : ''}${s.obs ? `<dt>Observações</dt><dd>${esc(s.obs)}</dd>` : ''}
      ${s.forn_sug ? `<dt>Fornecedor sugerido</dt><dd>${esc(s.forn_sug)}</dd>` : ''}
      <dt>Responsável</dt><dd>${s.resp ? esc(nomeDe(s.resp)) : 'Ninguém assumiu ainda'}</dd>
      ${sup && slaRc != null ? `<dt>Prazo da RC</dt><dd>${slaRc ? `<span class="pz pz-no_prazo">Criada em até ${R.param(c, 'sla_rc_dias')} dias</span>` : `<span class="pz pz-atrasada">Passou de ${R.param(c, 'sla_rc_dias')} dias</span>`}</dd>` : ''}
      ${sup && s.pend && e === 'pendente' ? '<dt>Prazo da RC</dt><dd>Parado enquanto está devolvida</dd>' : ''}${s.prazo_exc ? `<dt>Prazo menor liberado</dt><dd>${esc(s.prazo_exc)}</dd>` : ''}
      ${s.cat === 'CAPEX' ? `<dt>Imobilizado / OI</dt><dd>${esc(s.imob || 'Pendente')}</dd>` : ''}
      ${s.atraso_motivo ? `<dt>Motivo do atraso</dt><dd>${esc(s.atraso_motivo)}${s.atraso_txt ? `<div class="small muted">${esc(s.atraso_txt)}</div>` : ''}</dd>` : ''}
      ${s.nota ? `<dt>Avaliação</dt><dd>${'★'.repeat(s.nota)}<span class="muted">${'★'.repeat(5 - s.nota)}</span>${s.nota_txt ? `<div class="small">“${esc(s.nota_txt)}”</div>` : ''}</dd>` : ''}
      ${docs.length ? `<dt>Anexos</dt><dd><ul class="files">${docs.map((a) => `<li><button class="link" data-click="baixar" data-caminho="${esc(a.caminho)}" data-nome="${esc(a.nome)}">${esc(a.nome)}</button><span class="tiny muted">${a.tipo === 'foto' ? 'foto · ' : ''}${Math.max(1, Math.round(a.tam / 1024))} KB</span></li>`).join('')}</ul></dd>` : ''}
    </dl><p class="tiny muted" style="margin-top:18px">${esc(s.cod)}${s.origem === 'sharepoint' ? ' · importada do SharePoint' : ''}</p></section>
    <section class="card pad" id="historico"><h2 style="margin-bottom:8px">Conversa e histórico</h2>
      ${R.podeComentar(u, s) ? `<form data-acao="comentar" class="stack-sm" style="margin:12px 0 8px">${H()}<textarea name="texto" rows="2" placeholder="Escreva para ${sup && !dono ? 'o solicitante' : 'o comprador'}" aria-label="Comentário"></textarea>
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;align-items:center"><input type="file" name="arquivo" aria-label="Anexar arquivo"><button class="btn">Comentar</button></div></form>` : ''}
      <ul class="timeline">${[...(s.hist || [])].reverse().map((h) => `<li class="${h.tipo}"><span class="av ${h.por ? '' : 'sys'}">${h.por ? esc(iniciais(nomeDe(h.por))) : '·'}</span><div>
        <div class="who"><b>${h.por ? esc(nomeDe(h.por)) : 'Sistema'}</b> · ${dataHora(h.em)}${h.tipo === 'pendencia' ? ' · devolveu para ajuste' : h.tipo === 'resposta' ? ' · ajustou e reenviou' : ''}</div>
        <div class="txt">${esc(h.txt)}</div></div></li>`).join('')}</ul></section>
    ${antes.length ? `<section class="card"><div class="pad" style="padding-bottom:6px"><h2>${sup ? 'Compras anteriores deste item' : 'Você já pediu este item'}</h2>
      <p class="muted small" style="margin-top:6px">${sup ? 'Ajuda a achar fornecedor, preço e código SAP.' : 'Suas solicitações anteriores do mesmo item.'}</p></div>
      <div class="scroll"><table class="ant"><thead><tr><th>Quando</th>${sup ? '<th>Quem</th>' : ''}<th class="n">Qtd</th><th class="n">Preço</th><th>Fornecedor</th><th>RC / pedido</th><th>Resultado</th></tr></thead><tbody>
      ${antes.map((x) => `<tr class="link-row" data-href="#/s/${x.id}"><td><a href="#/s/${x.id}">${dataCurta(x.criado)}</a></td>${sup ? `<td>${esc(nomeDe(x.por))}</td>` : ''}
        <td class="n num">${esc(qtdTexto(x))}</td><td class="n num">${x.preco != null ? moeda(x.preco) : '—'}</td><td>${esc(x.forn || x.forn_sug || '—')}</td>
        <td class="num tiny">${x.rc ? `RC ${esc(x.rc)}` : '—'}${x.oc ? `<br>Pedido ${esc(x.oc)}` : ''}</td><td>${chipPrazo(x)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
  </div><aside class="rail">${lado}</aside></div>`;
};

// ------------------------------------------------------------------ compras (comprador)
const ABAS = dic({
  montar: ['Montar RC', 'Linhas que ainda precisam de RC, da mais urgente para a menos. Junte as do mesmo destino numa RC só.'],
  suprimentos: ['Com Suprimentos', 'Linhas que já têm RC e esperam o pedido do Suprimentos. Importe o relatório de pedidos do SAP ou lance o número do pedido.'],
  entrega: ['Entrega', 'Pedidos emitidos, esperando a entrega. Quando o fornecedor entregar ou faturar, marque aqui e o solicitante é avisado.'],
  confirmar: ['A confirmar', 'Entregues ou faturados, esperando o solicitante confirmar que recebeu.'],
  devolvidas: ['Devolvidas', 'Com o solicitante para ajuste.'],
});
const NOME_URG = dic({ atrasada: 'Atrasada', critica: 'Prazo curto', apertada: 'Apertada', ok: 'Com folga' });
const FOCOS = dic({ sem_conta: 1, sla_rc: 1, sla_pedido: 1, prev_vencida: 1, justificar: 1, problemas: 1 });
const noFoco = (s, f) => (f === 'sla_rc' ? R.rcNoSla(cad(), s) === false
  : f === 'sem_conta' ? !contaDe(s) || !ccDe(s)
  : f === 'sla_pedido' ? !R.pedidoNoSla(cad(), s)
  : f === 'prev_vencida' ? !!(s.oc && s.prev && !s.rec && s.prev < R.hoje())
  : f === 'justificar' ? R.precisaJustificar(s) : f === 'problemas' ? R.problema(s) : true);
function filtrar(lista, q) {
  const b = (q.q || '').trim().toLowerCase();
  return lista.filter((s) => (!q.dep || s.dep === q.dep) && (!q.centro || s.centro === q.centro) && (!b || textoBusca(s).includes(b))
    && (!q.origem || (s.origem || 'app') === q.origem));
}
// Vai para a área de transferência e é colado no SAP ou no Excel: uma tabulação no meio empurraria as colunas
// (quantidade no lugar do centro de custo) e um texto que começa com = + - @ viraria fórmula.
const limpo = (v) => String(v ?? '').replace(/[\t\r\n\v\f\u0085\u2028\u2029]+/g, ' ').replace(/^[\s=+\-@]+/, '').trim();

function itemCel(s) {
  const m = Dados.montagens().find((x) => x.itens.includes(s.id));
  const ant = catalogo().get(norm(s.titulo));
  const dica = ant && ant.vezes > 1 && ant.forn ? `<div class="tiny muted">Última compra: ${esc(ant.forn)}${ant.preco != null ? ` · ${moeda(ant.preco)}` : ''}${!s.sap && ant.sap ? ` · SAP ${esc(ant.sap)}` : ''}</div>` : '';
  return `<a class="nm" href="#/s/${s.id}">${esc(s.titulo)}</a>
    <div class="spec"><b>${esc(qtdTexto(s))}</b>${s.marca ? ` · ${esc(s.marca)}` : ''}${s.sap ? ` · SAP ${esc(s.sap)}` : ''}${s.cat === 'CAPEX' ? ' · <span class="capex">CAPEX</span>' : ''}</div>
    ${dica}
    ${s.rc ? linhaConta(s) : ''}${s.para ? `<span class="tag t-para">Para ${esc(s.para)}</span>` : ''}${s.forn_sug ? `<span class="tag t-forn" title="Fornecedor sugerido">${esc(s.forn_sug)}</span>` : ''}
    ${s.retornou_em ? '<span class="tag t-volta">Voltou do ajuste</span>' : ''}${m ? `<a class="tag t-mont" href="#/montagem/${m.id}">Na RC em montagem</a>` : ''}`;
}
const quem = (s, comDestino = false) => `<b>${esc(nomeDe(s.por))}</b><div class="tiny muted">${esc(s.dep)}${comDestino && s.centro !== s.dep ? ` · ${esc(s.centro)}` : ''}</div>`;

function sugestoes(lista, montagens, pz) {
  const g = new Map();
  const nas = new Set(montagens.flatMap((m) => m.itens));
  for (const s of lista) if (!nas.has(s.id)) { const k = `${s.centro}|${s.cat}`; g.set(k, [...(g.get(k) || []), s]); }
  const ord = R.ordemUrgencia(pz);
  const out = [];
  for (const [k, ls] of g) {
    const [centro, cat] = k.split('|');
    const m = montagens.find((x) => x.centro === centro && x.cat === cat);
    if (ls.length < 2 && !m) continue;
    ls.sort(ord);
    out.push({ centro, cat, linhas: ls, pessoas: new Set(ls.map((s) => s.por)).size, urg: R.urgencia(ls[0], pz), montagem: m });
  }
  return out.sort((a, b) => ord(a.linhas[0], b.linhas[0]));
}

PAGINAS.compras = (_, q) => {
  if (!comprador()) return PAGINAS.minhas([], {});
  const pz = prazosAtuais();
  const ord = R.ordemUrgencia(pz);
  // Filtros da tabela: [chave no endereço, nome, valor da linha, rótulo do valor, ordem fixa]
  const FS = [
    ['centro', 'Fazenda', (s) => s.centro, (v) => rotuloCentro(v)],
    ['dep', 'Setor', (s) => s.dep, (v) => v],
    ['por', 'Quem pediu', (s) => s.por, (v) => nomeDe(v)],
    ['coord', 'Coordenador', (s) => s.coord, (v) => v],
    ['urg', 'Urgência', (s) => R.urgencia(s, pz).nivel, (v) => NOME_URG[v] || v, Object.keys(NOME_URG)],
    ['prio', 'Prioridade', (s) => s.prio, (v) => R.PRIO[v] || v, Object.keys(R.PRIO)],
    ['cat', 'Categoria', (s) => s.cat, (v) => v, ['OPEX', 'CAPEX']],
  ];
  const passa = (s, exceto) => FS.every(([k, , g]) => k === exceto || !q[k] || String(g(s) ?? '') === q[k]);
  const base = filtrar(Dados.todas().filter(R.aberta), { q: q.q });
  let abertas = base.filter((s) => passa(s));
  const foco = FOCOS[q.foco] ? q.foco : null;
  const etapaDe = (s) => (s.pend ? 'devolvidas' : { pendente: 'montar', rc: 'suprimentos', oc: 'entrega', faturado: 'confirmar' }[R.etapaItem(s)]);
  const dividir = (ls) => { const o = { montar: [], suprimentos: [], entrega: [], confirmar: [], devolvidas: [] }; for (const s of ls) o[etapaDe(s)]?.push(s); return o; };
  const atrasada = (s) => R.urgencia(s, pz).nivel === 'atrasada';
  const Lt = dividir(abertas); // sem o destaque escolhido: é a base dos contadores
  abertas = abertas.filter((s) => noFoco(s, foco));
  const L = dividir(abertas);
  const aba = ABAS[q.aba] ? q.aba : 'montar';
  const filtros = { q: q.q, ...Object.fromEntries(FS.map(([k]) => [k, q[k]])) };
  const chip = ([k, nome, g, rot, ordem]) => {
    const ls = base.filter((s) => etapaDe(s) === aba && noFoco(s, foco) && passa(s, k));
    const cont = new Map();
    for (const s of ls) { const v = String(g(s) ?? ''); if (v) cont.set(v, (cont.get(v) || 0) + 1); }
    const atual = q[k] || '';
    if (atual && !cont.has(atual)) cont.set(atual, 0);
    const vals = ordem ? ordem.filter((v) => cont.has(v)) : [...cont.keys()].sort((a, b) => String(rot(a)).localeCompare(String(rot(b)), 'pt'));
    const ir2 = (v) => link('/compras', { aba, foco, ...filtros, [k]: v });
    return `<details class="fchip${atual ? ' on' : ''}"><summary>${nome}${atual ? `: <b>${esc(rot(atual))}</b>` : ''}</summary><div class="fmenu" role="menu" aria-label="${nome}">
      <a role="menuitemradio" aria-checked="${!atual}" href="${ir2('')}"><span>Todos</span><span class="n">${ls.length}</span></a>
      ${vals.map((v) => `<a role="menuitemradio" aria-checked="${v === atual}" href="${ir2(v)}"><span>${esc(rot(v))}</span><span class="n">${cont.get(v)}</span></a>`).join('')}</div></details>`;
  };
  const algumFiltro = FS.some(([k]) => q[k]) || !!q.q;
  const fbar = `<div class="fbar"><form class="fbusca" data-busca="compras" role="search"><input type="hidden" name="aba" value="${aba}">${foco ? `<input type="hidden" name="foco" value="${foco}">` : ''}
      ${FS.filter(([k]) => q[k]).map(([k]) => `<input type="hidden" name="${k}" value="${esc(q[k])}">`).join('')}
      <input type="search" name="q" value="${esc(q.q || '')}" placeholder="Buscar item, pessoa, RC ou pedido" aria-label="Buscar"></form>
    ${FS.map(chip).join('')}${algumFiltro ? `<a class="flimpar" href="${link('/compras', { aba, foco })}">Limpar filtros</a>` : ''}</div>`;
  const c = cad();
  const ms = Dados.montagens();
  const metaRc = R.param(c, 'sla_rc_dias');
  const metaPed = R.param(c, 'sla_pedido_dias');
  const fx = (extra) => link('/compras', { aba, foco, ...filtros, ...extra });
  const tile = (v, rot, href, alerta, on) => `<a class="rs${alerta && v ? ' alerta' : ''}${on ? ' on' : ''}" href="${href}"><b class="num">${v}</b><span>${rot}</span></a>`;
  const T = Lt[aba] || [];
  const tFoco = (k, rot) => { const n = T.filter((s) => noFoco(s, k)).length; return tile(n, rot, fx({ foco: foco === k ? '' : k }), true, foco === k); };
  const tAtr = tile(T.filter(atrasada).length, 'data de entrega vencida', fx({ urg: q.urg === 'atrasada' ? '' : 'atrasada' }), true, q.urg === 'atrasada');
  const tTodas = (rot) => tile(T.length, rot, fx({ foco: '', urg: '' }), false, !foco && !q.urg);
  const qtdDe = (k) => new Set(T.map((s) => s[k])).size;
  const tExcel = (rot) => (L[aba].length ? `<button type="button" class="rs xls" data-click="excel-aba" title="Baixa em Excel as linhas desta tela, com os filtros escolhidos"><b>⇩</b><span>${rot}</span></button>` : '');
  App.linhasAba = L[aba].map((s) => s.id);
  const resumo = {
    montar: () => [tTodas('linhas esperando RC'), tFoco('sla_rc', `passaram de ${metaRc} dias sem RC`), tAtr, tFoco('justificar', 'atrasos sem justificativa'), tExcel('Excel do que falta abrir RC')],
    suprimentos: () => [tTodas(`linhas em ${plural(qtdDe('rc'), 'RC', 'RCs')} sem pedido`), tFoco('sla_pedido', `há mais de ${metaPed} dias com o Suprimentos`), tAtr, tFoco('sem_conta', 'sem conta ou centro de custo'), tExcel('Excel do que falta comprar'),
      `<label class="rs imp" title="Relatório de pedidos do SAP (ME2N) em .xlsx: lança o pedido e o valor comprado em cada solicitação"><b>⇪</b><span>Importar pedidos do SAP</span><input type="file" accept=".xlsx,.csv,.txt" data-relatorio-sap hidden></label>`],
    entrega: () => [tTodas(`linhas em ${plural(qtdDe('oc'), 'pedido', 'pedidos')}`), tFoco('prev_vencida', 'previsão de entrega vencida'), tAtr, tFoco('problemas', 'com problema na entrega'), tFoco('sem_conta', 'sem conta ou centro de custo'), tExcel('Baixar em Excel')],
    confirmar: () => [tTodas(`linhas de ${plural(qtdDe('por'), 'pessoa', 'pessoas')} esperando confirmação`), tExcel('Baixar em Excel')],
  }[aba];
  const faixa = resumo ? `<div class="resumo">${resumo().join('')}</div>` : '';

  let corpo = '';
  if (aba === 'montar') {
    const lista = L.montar.sort(ord);
    const sg = sugestoes(lista, ms, pz);
    const sugLi = (x, destaque) => `<li><form data-acao="juntar">${x.linhas.map((s) => `<input type="hidden" name="itens" value="${s.id}">`).join('')}
      ${x.montagem ? `<input type="hidden" name="montagem" value="${x.montagem.id}">` : ''}
      <div class="sg-d"><b>${esc(x.centro)}</b>${centroDe(x.centro)?.descricao ? ` <span class="muted small">${esc(centroDe(x.centro).descricao)}</span>` : ''} <span class="cat">${esc(x.cat)}</span></div>
      <div class="sg-n"><b>${x.linhas.length}</b> ${x.linhas.length === 1 ? 'linha' : 'linhas'} · ${plural(x.pessoas, 'pessoa', 'pessoas')}</div>
      <div class="sg-u"><span class="urg u-${x.urg.nivel}">${x.urg.texto}</span></div>
      <button class="btn sm ${destaque ? 'pri' : ''}">${x.montagem ? 'Juntar à em montagem' : 'Montar esta RC'}</button></form></li>`;
    corpo += ms.length ? `<div class="mont-mini"><span class="kicker">RC em montagem</span>${ms.map((m) => {
      const ss = m.itens.map(Dados.sol).filter(Boolean);
      return `<a class="mchip" href="#/montagem/${m.id}" title="Abrir e criar a RC · montada por ${esc(nomeDe(m.por))}"><b>${esc(m.centro || 'Vários destinos')}${m.cat ? ` · ${esc(m.cat)}` : ''}</b>
        <span>${plural(ss.length, 'linha', 'linhas')} · ${esc(nomeDe(m.por).split(' ')[0])}</span><i aria-hidden="true">→</i></a>`;
    }).join('')}</div>` : '';
    if (sg.length) {
      corpo += `<details class="sugs-mini"><summary>Sugestões de RC <span class="c">${sg.length}</span> <span class="tiny muted">linhas soltas do mesmo destino e categoria</span></summary>
        <section class="card sugs"><ul>${sg.map((x) => sugLi(x, false)).join('')}</ul></section></details>`;
    }
    corpo += `<div class="sect" style="margin-top:28px"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
        <h2>Todas as linhas sem RC <span class="muted" style="font-weight:500">· ${lista.length}</span></h2>
        <span class="tiny muted">Mais urgente primeiro: atrasadas, depois as com menos folga para o prazo típico de compra.</span></div>${fbar}</div>`;
    if (lista.length) {
      corpo += `<form data-acao="juntar" id="lote">
        <div class="card scroll"><table class="lote total"><thead><tr><th class="ck"><input type="checkbox" data-todos="all" aria-label="Selecionar todas"></th><th>Urgência</th><th>Item</th><th>Quem pediu</th><th>Destino</th><th class="n">Precisa até</th></tr></thead><tbody>
        ${lista.map((s) => { const u = R.urgencia(s, pz); const d = R.dias(s.criado, R.hoje()); return `<tr data-g="all" data-destino="${esc(s.centro)}" data-sap="${s.id}">
          <td class="ck"><input type="checkbox" name="itens" value="${s.id}" aria-label="Selecionar ${esc(s.titulo)}"></td>
          <td>${chipUrg(u)}<div class="tiny muted" style="margin-top:4px">${R.PRIO[s.prio]}</div></td>
          <td>${itemCel(s)}</td>
          <td class="who"><b>${esc(nomeDe(s.por))}</b><div class="tiny muted">${esc(s.dep)}${s.coord ? ` · coord. ${esc(s.coord)}` : ''} · ${d === 0 ? 'pediu hoje' : d === 1 ? 'ontem' : `há ${d} d`}</div></td>
          <td class="dest" title="${esc(rotuloCentro(s.centro))}"><b>${esc(s.centro)}</b><div class="tiny muted">${esc(s.cat)}</div></td>
          <td class="quando n"><b class="num">${dataCurta(s.precisa)}</b><div class="tiny">${u.texto}</div></td></tr>`; }).join('')}
        </tbody></table></div>
        <dialog id="dlg-rc"><div class="stack-sm"><h2>Criar RC · <span data-n-curto>0</span> linhas</h2>
          <p class="muted small">1. Copie as linhas e cole no SAP (ME51N).<br>2. Salve a RC no SAP.<br>3. Informe o número aqui. Cada pessoa vê a RC e o item dela no acompanhamento.</p>
          <span class="aviso-rc" data-aviso hidden>Atenção: as linhas marcadas têm destinos diferentes. Confira se o SAP aceita.</span>
          <button type="button" class="btn full" data-click="copiar-sap" data-com-item="1">Copiar as linhas para o SAP</button>
          <div class="grid2"><div><label class="f" for="lote_rc">Nº da RC</label><input type="text" inputmode="numeric" id="lote_rc" name="numero" placeholder="10489446" autocomplete="off"></div>
          <div><label class="f" for="lote_data">Criada em</label><input type="date" id="lote_data" name="data" value="${R.hoje()}" max="${R.hoje()}"></div></div>
          <div class="acts"><button type="button" class="btn" data-close>Voltar</button><button class="btn pri" data-acao="rc-lote">Criar RC</button></div></div></dialog>
        <div class="lotebar" id="lotebar" hidden><span><b data-n>0 linhas</b> <span class="aviso" data-aviso hidden>· destinos diferentes</span></span>
          <span class="acts"><button type="button" class="btn" data-click="copiar-sap">Copiar para o SAP</button>
          <details class="mais-rc"><summary class="btn">Juntar em montagem</summary><div class="pop">
            <span class="tiny">Para criar a RC depois, somando outras linhas.</span>
            ${ms.length ? `<select name="montagem" aria-label="Juntar a qual RC em montagem" class="sel"><option value="">Nova RC em montagem</option>${ms.map((m) => `<option value="${m.id}">Juntar à de ${esc(m.centro || 'vários')} (${m.itens.length})</option>`).join('')}</select>` : ''}
            <button class="btn" data-acao="juntar">Juntar</button></div></details>
          <button type="button" class="btn pri" data-open="dlg-rc">Criar RC</button></span></div></form>`;
    } else corpo += `<div class="card empty"><h2>Nenhuma linha sem RC</h2><p>${Object.values(filtros).some(Boolean) || foco ? 'Nada com esse filtro.' : 'Tudo já está em alguma RC.'}</p></div>`;
  } else if (aba === 'devolvidas') {
    corpo = fbar;
    const ls = L.devolvidas.sort((a, b) => (a.pend_em || a.criado).localeCompare(b.pend_em || b.criado));
    corpo += ls.length ? `<div class="card"><ul class="plist">${ls.map((s) => { const u = R.urgencia(s, pz); return `<li><div><a class="nm" href="#/s/${s.id}">${esc(s.titulo)}</a>
      <div class="tiny muted"><b>${esc(nomeDe(s.por))}</b> · ${esc(s.centro)} · devolvida em ${dataCurta(s.pend_em)}${s.rc ? ` · RC ${esc(s.rc)} item ${s.item_rc}` : ''}</div><div class="q">${esc(s.pend)}</div></div>
      <div class="quando">${chipUrg(u)}<div class="tiny">${u.texto}</div></div></li>`; }).join('')}</ul></div>`
      : '<div class="card empty"><h2>Nada devolvido</h2><p>Nenhuma solicitação esperando ajuste do solicitante.</p></div>';
  } else if (aba === 'confirmar') {
    const g = new Map();
    for (const s of L.confirmar.sort((a, b) => a.data_fat.localeCompare(b.data_fat))) g.set(s.por, [...(g.get(s.por) || []), s]);
    corpo = fbar + ([...g].map(([por, linhas]) => { const m = emailAviso(linhas); return `<section class="card grp sect"><header><span><b>${esc(nomeDe(por))}</b> <span class="muted">· ${plural(linhas.length, 'item para confirmar', 'itens para confirmar')}</span></span>${m ? `<a class="btn sm" href="${esc(m)}">Avisar por e-mail</a>` : ''}</header>
      <div class="scroll"><table class="lote"><tbody>${linhas.map((s) => `<tr><td>${itemCel(s)}</td><td class="tiny num">Pedido ${esc(s.oc)}${s.forn ? `<br><span class="muted">${esc(s.forn)}</span>` : ''}</td>
        <td class="quando n">Entregue/faturado em <b class="num">${dataCurta(s.data_fat)}</b><div class="tiny muted">${R.urgencia(s, pz).texto}</div></td></tr>`).join('')}</tbody></table></div></section>`; }).join('')
      || '<div class="card empty"><h2>Nada para confirmar</h2><p>Os pedidos marcados como entregues ou faturados aparecem aqui até o solicitante confirmar.</p></div>');
  } else {
    const ls = L[aba];
    const chave = aba === 'suprimentos' ? 'rc' : 'oc';
    const g = new Map();
    for (const s of ls) g.set(s[chave], [...(g.get(s[chave]) || []), s]);
    const grupos = [...g.entries()].map(([k, linhas]) => ({ k, linhas: linhas.sort(ord) })).sort((a, b) => ord(a.linhas[0], b.linhas[0]));
    corpo = fbar;
    if (!grupos.length) corpo += `<div class="card empty"><h2>Nada aqui</h2><p>Nenhuma linha nesta etapa${Object.values(filtros).some(Boolean) || foco ? ' com esse filtro' : ''}.</p></div>`;
    else {
      corpo += `<form id="lote" data-acao="${aba === 'suprimentos' ? 'oc' : 'previsao'}"><div class="col">${grupos.map((gr, gi) => {
        const l0 = gr.linhas[0];
        const centros = [...new Set(gr.linhas.map((s) => s.centro))].join(', ');
        let sub;
        if (aba === 'suprimentos') {
          const d = l0.data_rc ? R.dias(R.inicioPedido(l0), R.hoje()) : null;
          sub = [l0.data_rc && `criada em ${dataCurta(l0.data_rc)}`, d != null && `<b class="${d > metaPed ? 'pz pz-atrasada' : ''}">${d === 0 ? 'chegou hoje ao Suprimentos' : `há ${d} d com o Suprimentos`}</b>`, esc(centros)];
        } else {
          const d = l0.data_oc ? R.dias(l0.data_oc, R.hoje()) : null;
          const rcs = [...new Set(gr.linhas.map((s) => s.rc).filter(Boolean))];
          sub = [rcs.length && `RC <b class="num">${rcs.map(esc).join(', ')}</b>`, l0.forn && esc(l0.forn), l0.data_oc && `emitido em ${dataCurta(l0.data_oc)}`, d != null && `<b>${d === 0 ? 'emitido hoje' : `há ${d} d esperando entrega`}</b>`];
        }
        sub = sub.filter(Boolean).join(' · ');
        return `<section class="card grp"><header><label class="check"><input type="checkbox" data-todos="g${gi}" aria-label="Selecionar todas">
          <span><b>${aba === 'suprimentos' ? 'RC' : 'Pedido'} ${esc(gr.k)}</b>${sub ? ` <span class="muted">· ${sub}</span>` : ''}</span></label><span class="tiny muted">${plural(gr.linhas.length, 'linha', 'linhas')}</span></header>
          <div class="scroll"><table class="lote"><tbody>${gr.linhas.map((s) => { const u = R.urgencia(s, pz); return `<tr data-g="g${gi}" data-destino="${esc(s.centro)}">
            <td class="ck"><input type="checkbox" name="itens" value="${s.id}" aria-label="Selecionar ${esc(s.titulo)}"></td><td>${itemCel(s)}</td><td class="who">${quem(s, true)}</td>
            ${aba === 'suprimentos' ? `<td class="num tiny muted">item ${s.item_rc || '—'}</td>` : `<td class="tiny">${R.problema(s) ? `<span class="pz pz-atrasada">${R.RECEB[s.rec]}</span>` : s.prev ? `Previsão <b class="num ${s.prev < R.hoje() ? 'pz-atrasada' : ''}">${dataCurta(s.prev)}</b>` : '<span class="muted">Sem previsão</span>'}</td>`}
            <td class="quando n">${chipUrg(u)}<div class="tiny">Até <b class="num">${dataCurta(s.precisa)}</b></div></td></tr>`; }).join('')}</tbody></table></div></section>`;
      }).join('')}</div>
      <div class="lotebar" id="lotebar" hidden><span><b data-n>0 linhas</b> <span class="aviso" data-aviso hidden>· destinos diferentes</span></span>
        <span class="acts"><button type="button" class="btn ${aba === 'suprimentos' ? 'pri' : ''}" data-open="dlg-lote">${aba === 'suprimentos' ? 'Lançar pedido do Suprimentos' : 'Atualizar previsão'}</button>${aba === 'entrega' ? '<button type="button" class="btn pri" data-open="dlg-fat">Marcar entregue/faturado</button>' : ''}</span></div>
      ${aba === 'entrega' ? `<dialog id="dlg-fat"><div class="stack-sm"><h2>Entregue/faturado · <span data-n-curto>0</span> linhas</h2><p class="muted small">Quem pediu vê o aviso no app e confirma se recebeu.</p>
        <div class="grid2"><div><label class="f">Entregue/faturado em</label><input type="date" name="data" value="${R.hoje()}" max="${R.hoje()}"></div><div><label class="f">Nota fiscal <span class="muted small">(opcional)</span></label><input type="text" name="nf" maxlength="40" autocomplete="off"></div></div>
        <div class="acts"><button type="button" class="btn" data-close>Voltar</button><button class="btn pri" data-acao="faturar">Marcar</button></div></div></dialog>` : ''}
      <dialog id="dlg-lote"><div class="stack-sm">${aba === 'suprimentos'
        ? `<h2>Pedido do Suprimentos · <span data-n-curto>0</span> linhas</h2><p class="muted small">Lance o número do pedido (OC) que o Suprimentos emitiu para estas linhas. A conta e o centro de custo de cada uma vêm do cadastro; para mudar, abra a linha.</p>
          <div class="grid2"><div><label class="f">Nº do pedido (OC)</label><input type="text" inputmode="numeric" name="numero" placeholder="4500850346" autocomplete="off"></div>
          <div><label class="f">Emitido em</label><input type="date" name="data" value="${R.hoje()}" max="${R.hoje()}"></div>
          <div><label class="f">Fornecedor</label><input type="text" name="forn"></div><div><label class="f">Previsão de entrega</label><input type="date" name="prev"></div></div>
          <div class="acts"><button type="button" class="btn" data-close>Voltar</button><button class="btn pri">Salvar pedido</button></div>`
        : `<h2>Nova previsão · <span data-n-curto>0</span> linhas</h2><div><label class="f">Previsão de entrega</label><input type="date" name="prev"></div>
          <div class="acts"><button type="button" class="btn" data-close>Voltar</button><button class="btn pri">Salvar previsão</button></div>`}</div></dialog></form>`;
    }
  }
  aoRenderizar(prepararLote);
  const noHist = q.q ? filtrar(Dados.todas().filter((s) => !R.aberta(s)), { q: q.q }).length : 0;
  if (noHist) corpo += `<p class="muted small" style="margin-top:20px">Também há <a href="${link('/historico', { q: q.q })}">${plural(noHist, 'solicitação concluída', 'solicitações concluídas')} com “${esc(q.q)}”</a> no histórico.</p>`;
  return `<div class="head"><div><h1>Compras</h1><p class="muted">${ABAS[aba][1]}</p></div></div>
  <nav class="steps" aria-label="Etapas">${Object.entries(ABAS).map(([k, [n]]) => { const na = Lt[k].filter(atrasada).length;
    return `<a href="${link('/compras', { aba: k, ...filtros })}" class="${aba === k ? 'on' : ''} ${k === 'devolvidas' ? 'side' : ''}" ${aba === k ? 'aria-current="page"' : ''}><b>${Lt[k].length}</b><span>${n}</span>${na ? `<em class="st-atr">${plural(na, 'atrasada', 'atrasadas')}</em>` : '<em class="st-atr ok">nada atrasado</em>'}</a>`; }).join('')}</nav>
  ${faixa}
  ${corpo}`;
};

function prepararLote() {
  const lote = document.getElementById('lote');
  if (!lote) return;
  const bar = document.getElementById('lotebar');
  const marcados = () => [...lote.querySelectorAll('input[name=itens]:checked')];
  const doGrupo = (g) => [...lote.querySelectorAll(`tr[data-g="${g}"] input[name=itens]`)];
  const atualizar = () => {
    const m = marcados();
    if (bar) {
      bar.hidden = m.length === 0;
      bar.querySelector('[data-n]').textContent = m.length === 1 ? '1 linha selecionada' : `${m.length} linhas selecionadas`;
      const um = new Set(m.map((c) => c.closest('tr').dataset.destino)).size <= 1;
      lote.querySelectorAll('[data-aviso]').forEach((x) => { x.hidden = um; });
    }
    lote.querySelectorAll('[data-n-curto]').forEach((e) => { e.textContent = m.length; });
    lote.querySelectorAll('[data-todos]').forEach((t) => {
      const cs = doGrupo(t.dataset.todos);
      t.checked = cs.length > 0 && cs.every((c) => c.checked);
      t.indeterminate = !t.checked && cs.some((c) => c.checked);
    });
  };
  lote.addEventListener('change', (e) => {
    if (e.target.matches('[data-todos]')) doGrupo(e.target.dataset.todos).forEach((c) => { c.checked = e.target.checked; });
    App.sujo = marcados().length > 0;
    atualizar();
  });
  lote._marcados = marcados;
  atualizar();
}

// ------------------------------------------------------------------ RC em montagem
PAGINAS.montagem = ([mid]) => {
  if (!comprador()) return PAGINAS.minhas([], {});
  const m = Dados.montagens().find((x) => x.id === mid);
  if (!m) return '<a class="back" href="#/compras">← Compras</a><div class="card empty"><h2>Esta RC em montagem não existe mais</h2><p>Ela pode ter virado RC ou sido desfeita.</p></div>';
  const pz = prazosAtuais();
  const ord = R.ordemUrgencia(pz);
  const linhas = m.itens.map(Dados.sol).filter(Boolean).sort(ord);
  const centros = [...new Set(linhas.map((s) => s.centro))].sort();
  const cats = [...new Set(linhas.map((s) => s.cat))].sort();
  const nas = new Set(Dados.montagens().flatMap((x) => x.itens));
  const candidatas = Dados.todas().filter((s) => R.aberta(s) && R.livre(s) && !nas.has(s.id)
    && (centros.length ? centros.includes(s.centro) : s.centro === m.centro) && (cats.length ? cats.includes(s.cat) : s.cat === m.cat)).sort(ord);
  const titulos = new Set(linhas.map((s) => s.titulo.toLowerCase()));
  const np = new Set(linhas.map((s) => s.por)).size;
  return `<a class="back" href="#/compras">← Compras</a>
  <div class="head"><div><span class="kicker">RC em montagem</span><h1>${esc(m.centro ? rotuloCentro(m.centro) : 'Destinos variados')}${m.cat ? ` · ${esc(m.cat)}` : ''}</h1>
    <p class="sub"><b>${linhas.length}</b> ${linhas.length === 1 ? 'linha' : 'linhas'} de <b>${np}</b> ${np === 1 ? 'pessoa' : 'pessoas'} · montada por ${esc(nomeDe(m.por))} em ${dataCurta(m.criado)}</p>
    ${centros.length > 1 || cats.length > 1 ? `<p class="warnline">Atenção: esta RC mistura ${centros.length > 1 ? `destinos (${esc(centros.join(', '))})` : ''}${centros.length > 1 && cats.length > 1 ? ' e ' : ''}${cats.length > 1 ? 'OPEX e CAPEX' : ''}. Confira se o SAP aceita.</p>` : ''}</div></div>
  <div class="det"><div class="col">
    <section class="card" id="rcmont">
      <div class="pad" style="padding-bottom:6px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2>Linhas da RC</h2><span class="tiny muted">Na ordem em que vão entrar na RC (mais urgente primeiro).</span></div>
      ${linhas.length ? `<div class="scroll"><table class="lote total"><thead><tr><th class="n">Item</th><th>Material</th><th>Quem pediu</th><th>Destino</th><th class="n">Precisa até</th><th></th></tr></thead><tbody>
      ${linhas.map((s, i) => { const u = R.urgencia(s, pz); return `<tr data-sap="${s.id}"><td class="n num muted">${(i + 1) * 10}</td>
        <td><a class="nm" href="#/s/${s.id}">${esc(s.titulo)}</a><div class="spec"><b>${esc(qtdTexto(s))}</b>${s.marca ? ` · ${esc(s.marca)}` : ''}${s.sap ? ` · SAP ${esc(s.sap)}` : ''}</div>${s.desc ? `<div class="spec">${esc(s.desc.slice(0, 90))}</div>` : ''}</td>
        <td class="who">${quem(s)}</td><td class="dest"><b>${esc(s.centro)}</b></td>
        <td class="quando n"><b class="num">${dataCurta(s.precisa)}</b><div><span class="urg u-${u.nivel}">${u.texto}</span></div></td>
        <td class="n"><button class="link warn tiny" data-click="tirar" data-mid="${m.id}" data-sid="${s.id}" title="Tirar desta RC (volta para a lista)">Tirar</button></td></tr>`; }).join('')}</tbody></table></div>`
      : '<div class="empty"><p>Nenhuma linha. Adicione abaixo ou pela lista de Compras.</p></div>'}
    </section>
    ${candidatas.length ? `<section class="card"><form data-acao="juntar"><input type="hidden" name="montagem" value="${m.id}"><input type="hidden" name="ficar" value="1">
      <div class="pad" style="padding-bottom:6px"><h2>Podem entrar nesta RC</h2><p class="muted small" style="margin-top:6px">Linhas soltas do mesmo destino e categoria, da mais urgente para a menos.</p></div>
      <div class="scroll"><table class="lote total"><tbody>${candidatas.map((s) => { const u = R.urgencia(s, pz); return `<tr>
        <td class="ck"><input type="checkbox" name="itens" value="${s.id}" aria-label="Adicionar ${esc(s.titulo)}"></td>
        <td><a class="nm" href="#/s/${s.id}">${esc(s.titulo)}</a><div class="spec"><b>${esc(qtdTexto(s))}</b></div>${titulos.has(s.titulo.toLowerCase()) ? '<span class="tag t-mont">Mesmo item já está na RC: dá para somar</span>' : ''}</td>
        <td class="who">${quem(s)}</td><td class="dest"><b>${esc(s.centro)}</b></td>
        <td class="quando n"><b class="num">${dataCurta(s.precisa)}</b><div><span class="urg u-${u.nivel}">${u.texto}</span></div></td></tr>`; }).join('')}</tbody></table></div>
      <div class="pad" style="padding-top:14px"><button class="btn">Adicionar marcadas</button></div></form></section>` : ''}
  </div>
  <aside class="rail"><section class="card pad next"><h2>Criar a RC</h2><p>1. Copie as linhas e cole no SAP (ME51N).<br>2. Salve a RC no SAP.<br>3. Informe o número aqui.</p>
    ${linhas.length ? `<button type="button" class="btn full" data-click="copiar-de" data-alvo="#rcmont" style="margin-bottom:18px">Copiar ${linhas.length} linhas para o SAP</button>
    <form data-acao="criar-rc" class="stack-sm"><input type="hidden" name="mid" value="${m.id}">
      <div class="grid2"><div><label class="f" for="numero_rc">Nº da RC</label><input type="text" inputmode="numeric" id="numero_rc" name="numero" placeholder="10489446" autocomplete="off"></div>
      <div><label class="f" for="data_rc">Criada em</label><input type="date" id="data_rc" name="data" value="${R.hoje()}" max="${R.hoje()}"></div></div>
      <button class="btn pri full">Salvar RC com ${plural(linhas.length, 'linha', 'linhas')}</button><p class="hint">Cada pessoa vê o número da RC e o item dela no acompanhamento.</p></form>` : ''}
    <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--line)"><button class="link warn small" data-click="desfazer-montagem" data-mid="${m.id}">Desfazer montagem</button></div>
  </section></aside></div>`;
};

// ------------------------------------------------------------------ histórico
PAGINAS.historico = (_, q) => {
  if (!consulta()) return PAGINAS.minhas([], {});
  const lista = filtrar(Dados.todas().filter((s) => !R.aberta(s)), q)
    .sort((a, b) => (b.data_rec || R.dia(b.criado)).localeCompare(a.data_rec || R.dia(a.criado)) || b.criado.localeCompare(a.criado));
  const por = 100;
  const paginas = Math.max(1, Math.ceil(lista.length / por));
  const pagina = Math.min(Math.max(+q.pagina || 1, 1), paginas);
  const filtros = { q: q.q, dep: q.dep, origem: q.origem };
  const ver = lista.slice((pagina - 1) * por, pagina * por);
  return `<div class="head"><div><h1>Histórico</h1><p class="muted">Solicitações recebidas e canceladas. ${lista.length} no total.</p></div>
    <button class="btn" data-click="exportar">Exportar para Excel</button></div>
  <form class="filters" data-busca="historico" role="search" style="margin-bottom:24px">
    <input type="search" name="q" value="${esc(q.q || '')}" placeholder="Buscar item, RC, pedido, fornecedor ou pessoa" aria-label="Buscar">
    <select name="dep" aria-label="Departamento" data-auto><option value="">Todos os departamentos</option>${opcoes(cad().departamentos.map((d) => d.nome), q.dep)}</select>
    <select name="origem" aria-label="Origem" data-auto><option value="">App e SharePoint</option>${opcoes([['app', 'Só do app'], ['sharepoint', 'Só do SharePoint']], q.origem, (x) => x[0], (x) => x[1])}</select>
    <button class="btn">Buscar</button></form>
  ${ver.length ? `<div class="card scroll"><table class="stack"><thead><tr><th>Solicitação</th><th>Solicitante</th><th>Resultado</th><th class="n">Nota</th></tr></thead><tbody>
    ${ver.map((s) => `<tr class="link-row" data-href="#/s/${s.id}"><td class="blk" data-l="Solicitação"><a href="#/s/${s.id}" style="color:var(--ink);font-weight:600;text-decoration:none">${esc(s.titulo)}</a>
      <div class="tiny muted">${esc(s.cod)} · aberta em ${dataCurta(s.criado)}${s.rc ? ` · RC ${esc(s.rc)}` : ''}${s.oc ? ` · pedido ${esc(s.oc)}` : ''}${s.origem === 'sharepoint' ? ' · <span class="tag t-mont" style="margin:0">SharePoint</span>' : ''}</div></td>
      <td data-l="Solicitante">${esc(nomeDe(s.por))}<div class="tiny muted">${esc(s.dep)}</div></td><td data-l="Resultado">${chipPrazo(s)}</td>
      <td data-l="Nota" class="n">${s.nota ? `★ ${s.nota}` : '—'}</td></tr>`).join('')}</tbody></table></div>
    ${paginas > 1 ? `<nav class="pager" aria-label="Páginas">${pagina > 1 ? `<a class="btn sm" href="${link('/historico', { ...filtros, pagina: pagina - 1 })}">← Mais recentes</a>` : '<span></span>'}
      <span class="muted small">Página ${pagina} de ${paginas}</span>${pagina < paginas ? `<a class="btn sm" href="${link('/historico', { ...filtros, pagina: pagina + 1 })}">Mais antigas →</a>` : '<span></span>'}</nav>` : ''}`
    : '<div class="card empty"><h2>Nada encontrado</h2><p>Tente outro termo de busca.</p></div>'}`;
};

// ------------------------------------------------------------------ painel
PAGINAS.painel = (_, q) => {
  if (!consulta()) return PAGINAS.minhas([], {});
  const c = cad();
  const periodo = NOME_PERIODO[q.periodo] ? q.periodo : '12m';
  const inicio = inicioPeriodo(periodo);
  const lista = Dados.todas().filter((s) => (!q.dep || s.dep === q.dep) && (!inicio || R.dia(s.criado) >= inicio));
  const abertas = lista.filter(R.aberta);
  const atrasadas = abertas.filter((s) => R.prazo(s).situacao === 'atrasada');
  const sla = lista.map((s) => R.rcNoSla(c, s)).filter((x) => x != null);
  const ent = lista.map((s) => R.prazo(s).situacao).filter((x) => x === 'entregue_no_prazo' || x === 'entregue_atrasada');
  const notas = lista.map((s) => s.nota).filter(Boolean);
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '—');
  const et = R.medianas(lista);
  const meses = dic();
  lista.forEach((s) => { const m = s.criado.slice(0, 7); meses[m] = (meses[m] || 0) + 1; });
  const porMes = Object.entries(meses).sort().slice(-12);
  const deps = dic();
  for (const s of lista) {
    const d = (deps[s.dep] ||= { qtd: 0, atrasadas: 0, ok: 0, n: 0 });
    d.qtd++;
    const sit = R.prazo(s).situacao;
    if (sit === 'atrasada') d.atrasadas++;
    if (sit === 'entregue_no_prazo' || sit === 'entregue_atrasada') { d.n++; if (sit === 'entregue_no_prazo') d.ok++; }
  }
  const mot = dic();
  lista.forEach((s) => { if (s.atraso_motivo) mot[s.atraso_motivo] = (mot[s.atraso_motivo] || 0) + 1; });
  const motTop = Object.entries(mot).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const [rc, oc, en] = [et.rc[0], et.oc[0], et.entrega[0]];
  const T = totaisPainel(lista);
  for (const s of lista) {
    const d = deps[s.dep];
    if (s.cancelada) continue;
    d.est = (d.est || 0) + (R.valor(s) || 0);
    d.ped = (d.ped || 0) + (pedidoBRL(s) || 0);
  }
  return `<div class="head"><div><h1>${atrasadas.length ? `${plural(atrasadas.length, 'compra atrasada', 'compras atrasadas')} agora` : 'Nenhuma compra atrasada agora'}</h1>
    <p class="muted">${lista.length} solicitações no período, ${abertas.length} ainda em andamento. ${T.ocs ? `${moeda(T.ped(T.comOc))} em pedidos.` : ''}</p></div>
    <form class="filters" data-busca="painel">${seletorPeriodo(periodo)}
      <select name="dep" aria-label="Departamento" data-auto><option value="">Todos os departamentos</option>${opcoes(c.departamentos.map((d) => d.nome), q.dep)}</select></form></div>
  ${botoesPdf('Painel de compras', `${NOME_PERIODO[periodo]}${q.dep ? ` · ${q.dep}` : ''}`)}
  ${secaoTotais(T)}
  <h2 class="sect-t" data-ind>Prazos e qualidade</h2>
  <div class="kpis" data-ind>
    <a class="card kpi ${atrasadas.length ? 'alert' : ''}" href="${comprador() ? link('/compras', { urg: 'atrasada' }) : '#/pendencias'}" style="text-decoration:none;color:inherit"><div class="l">Atrasadas agora</div><div class="v">${atrasadas.length}</div><div class="s">de ${abertas.length} em andamento</div></a>
    <div class="card kpi"><div class="l">RC criada no prazo</div><div class="v">${pct(sla.filter(Boolean).length, sla.length)}</div><div class="s">em até ${R.param(c, 'sla_rc_dias')} dias · ${sla.length} solicitações</div></div>
    <div class="card kpi"><div class="l">Entregue no prazo</div><div class="v">${pct(ent.filter((x) => x === 'entregue_no_prazo').length, ent.length)}</div><div class="s">na data pedida · ${ent.length} entregas com data</div></div>
    <div class="card kpi"><div class="l">Nota das compras</div><div class="v">${notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length).toFixed(1).replace('.', ',') : '—'}</div><div class="s">${notas.length} avaliações, de 1 a 5</div></div>
  </div>
  ${secaoMovimentado(T)}
  ${secaoValores(lista)}
  <section class="card pad sect"><h2>Onde o tempo vai</h2><p class="muted small" style="margin-top:6px">Dias em cada trecho, mediana das solicitações do período.</p>
    ${rc != null || oc != null || en != null ? `<div class="flow" role="img" aria-label="Abertura até RC ${rc} dias, RC até pedido ${oc} dias, pedido até entrega ${en} dias">${[[rc, 'f1'], [oc, 'f2'], [en, 'f3']].filter(([v]) => v != null).map(([v, k]) => `<div class="${k}" style="flex:${Math.max(v, 1)}">${v} d</div>`).join('')}</div>
    <div class="flowleg"><div><i style="background:#718c91"></i><b>Abertura → RC</b><span class="muted">${et.rc[1]} medições</span></div><div><i style="background:#6a8479"></i><b>RC → pedido</b><span class="muted">${et.oc[1]} medições</span></div><div><i style="background:#527345"></i><b>Pedido → entrega</b><span class="muted">${et.entrega[1]} medições</span></div></div>`
    : '<p class="muted" style="margin-top:16px">Ainda não há datas de RC, pedido e entrega suficientes no período. Os dados antigos do SharePoint não têm essas datas; elas passam a ser medidas pelo app.</p>'}</section>
  <div class="grid2 sect">
    <section class="card pad"><h2>Novas solicitações por mês</h2>${porMes.length ? mesesCols(porMes, 'Solicitações por mês') : '<p class="muted" style="margin-top:16px">Sem dados no período.</p>'}</section>
    <section class="card pad"><h2 style="margin-bottom:20px">Principais motivos de atraso</h2>${motTop.length ? `<div class="bars">${motTop.map(([n, v]) => `<div class="bar"><span>${esc(n)}</span><span class="b"><i style="width:${((100 * v) / motTop[0][1]).toFixed(1)}%"></i></span><span class="v">${v}</span></div>`).join('')}</div>` : '<p class="muted">Nenhum atraso justificado no período.</p>'}</section>
  </div>
  <section class="card sect"><div class="pad" style="padding-bottom:8px"><h2>Por departamento</h2></div><div class="scroll"><table class="stack"><thead><tr><th>Departamento</th><th class="n">Solicitações</th><th class="n">Atrasadas agora</th><th class="n">Entregue no prazo</th><th class="n">Solicitado</th><th class="n">Executado</th></tr></thead><tbody>
    ${Object.entries(deps).sort((a, b) => b[1].qtd - a[1].qtd).map(([n, d]) => `<tr><td data-l="Departamento">${esc(n)}</td><td class="n" data-l="Solicitações">${d.qtd}</td><td class="n" data-l="Atrasadas" style="${d.atrasadas ? 'color:var(--red);font-weight:650' : ''}">${d.atrasadas}</td><td class="n" data-l="No prazo">${pct(d.ok, d.n)}</td><td class="n" data-l="Solicitado">${moeda(d.est || 0)}</td><td class="n" data-l="Executado">${d.ped ? moeda(d.ped) : '—'}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Sem dados no período.</td></tr>'}
  </tbody></table></div></section>`;
};

// ------------------------------------------------------------------ senha e administração
PAGINAS.senha = () => `<div style="max-width:460px"><div class="head"><div><h1>${App.usuario.trocar ? 'Crie sua senha' : 'Trocar senha'}</h1>
  <p class="muted">${App.usuario.trocar ? 'Você entrou com uma senha provisória. Escolha a sua para continuar.' : 'A senha antiga deixa de entrar no app na hora.'}</p></div></div>
  <form data-acao="trocar-senha" class="card pad stack-sm">
    ${App.usuario.trocar ? '' : '<div><label class="f" for="atual">Senha atual</label><input type="password" id="atual" name="atual" autocomplete="current-password" required></div>'}
    <div><label class="f" for="nova">Nova senha</label><input type="password" id="nova" name="nova" autocomplete="new-password" minlength="12" required><p class="hint">Pelo menos 12 caracteres, sem o seu e-mail nem palavras óbvias (senha, SLC, 123…). Uma frase curta, como “cafe forte no lab 7”, é fácil de lembrar e difícil de adivinhar.</p></div>
    <div><label class="f" for="conf">Repita a nova senha</label><input type="password" id="conf" name="conf" autocomplete="new-password" required></div>
    <button class="btn pri full">Salvar senha</button></form></div>`;

PAGINAS.admin = ([qual], q) => {
  if (App.usuario.papel !== 'admin') return '<div class="card empty"><h2>Só para administradores</h2></div>';
  const c = cad();
  const chaves = Dados.chaves();
  if (qual === 'cadastros') {
    const ESCOLHA = { grupo: ['Contagem', 'Embalagem', 'Medida', 'Serviço'], centro: ['', ...c.centros.map((x) => x.codigo)], dep: ['', ...c.departamentos.map((x) => x.nome)] };
    const rotE = (x) => x || '—';
    const lista = (titulo, nome, itens, campos, nota) => `<section class="card pad sect"><h2 style="margin-bottom:14px">${titulo}</h2>${nota ? `<p class="muted small" style="margin:-8px 0 14px">${nota}</p>` : ''}${BASES[nome] ? barraBase(nome) : ''}
      <form data-acao="cad-salvar" data-lista="${nome}"><div class="scroll"><table><thead><tr>${campos.map(([, n]) => `<th>${n}</th>`).join('')}<th class="n">Ativo</th></tr></thead><tbody>
      ${itens.map((x, i) => `<tr>${campos.map(([k], j) => `<td>${j === 0 ? `<b>${esc(x[k])}</b>` : ESCOLHA[k] ? `<select name="${i}-${k}" aria-label="${campos[j][1]}">${opcoes(ESCOLHA[k], x[k] || '', (y) => y, rotE)}</select>` : `<input type="text" name="${i}-${k}" value="${esc(x[k])}">`}</td>`).join('')}
        <td class="n"><input type="checkbox" name="${i}-ativo" ${x.ativo !== false ? 'checked' : ''} aria-label="Ativo"></td></tr>`).join('')}
      <tr>${campos.map(([k, n]) => `<td>${ESCOLHA[k] ? `<select name="novo-${k}" aria-label="Novo: ${n.toLowerCase()}">${opcoes(ESCOLHA[k], ESCOLHA[k][0], (y) => y, rotE)}</select>` : `<input type="text" name="novo-${k}" placeholder="Novo: ${n.toLowerCase()}">`}</td>`).join('')}<td></td></tr>
      </tbody></table></div><button class="btn" style="margin-top:14px">Salvar ${titulo.toLowerCase()}</button></form></section>`;
    return `<div class="head"><div><h1>Cadastros</h1><p class="muted">Desative em vez de apagar: o histórico continua mostrando o nome.</p></div></div>
      <section class="card pad"><h2>Prazos e regras</h2><p class="muted small" style="margin:6px 0 18px">Valem para todo mundo assim que você salvar.</p><form data-acao="param-salvar">
        ${Object.keys(R.PARAM_PADRAO).map((k) => `<div class="param"><div><label class="f" for="p-${k}">${R.PARAM_NOME[k]}</label><p class="hint">${R.PARAM_AJUDA[k][1]}</p></div>
          <div class="pin"><input type="number" min="1" ${k === 'nota_minima_sem_comentario' ? 'max="5"' : ''} id="p-${k}" name="${k}" value="${R.param(c, k)}"><span>${R.PARAM_AJUDA[k][0]}</span></div></div>`).join('')}
        <button class="btn" style="margin-top:18px">Salvar</button></form></section>
      ${lista('Coordenadores', 'coordenadores', c.coordenadores, [['nome', 'Nome']], 'Quem pede escolhe um deles em cada solicitação.')}
      ${secaoMateriais(q)}
      ${lista('Contas contábeis', 'contas', c.contas, [['codigo', 'Conta'], ['nome', 'Nome']])}
      ${lista('Centros de custo', 'custos', c.custos, [['codigo', 'Código'], ['descricao', 'Nome'], ['area', 'Área'], ['cultura', 'Cultura'], ['centro', 'Fazenda'], ['dep', 'Departamento']], 'A fazenda e o departamento da solicitação dizem qual centro de custo entra sozinho.')}
      ${secaoSap()}
      ${lista('Centros', 'centros', c.centros, [['codigo', 'Código'], ['descricao', 'Descrição']])}
      ${lista('Departamentos', 'departamentos', c.departamentos, [['nome', 'Nome']])}
      ${lista('Unidades', 'unidades', c.unidades, [['sigla', 'Sigla'], ['nome', 'Nome'], ['grupo', 'Grupo']])}
      ${lista('Motivos de atraso', 'motivos', c.motivos, [['nome', 'Nome']])}`;
  }
  const tem = (u) => u.email && u.ativo;
  const ordem = [...c.usuarios].sort((a, b) => (tem(b) - tem(a)) || a.nome.localeCompare(b.nome));
  const papel = PAPEIS;
  aoRenderizar(() => Promise.all(ordem.filter(tem).map(async (u) => {
    const ok = !!chaves[await Cripto.emailHash(u.email, App.cfg.sal)];
    const el = document.querySelector(`[data-chave="${u.id}"]`);
    if (el && !ok) el.innerHTML = '<span class="pz pz-atrasada">sem senha</span>';
  })));
  return `<div class="head"><div><h1>Pessoas e acessos</h1><p class="muted">Quem tem acesso entra com o próprio e-mail e senha. ${c.usuarios.filter(tem).length} com acesso, ${c.usuarios.filter((u) => !tem(u)).length} sem acesso (vieram do SharePoint ou foram desligadas).</p></div>
    <button class="btn pri" data-open="dlg-pessoa">+ Dar acesso a alguém</button></div>
  <div class="card scroll"><table class="stack"><thead><tr><th>Pessoa</th><th>E-mail</th><th>Perfil</th><th>Acesso</th><th></th></tr></thead><tbody>
  ${ordem.map((u) => `<tr><td data-l="Pessoa"><b>${esc(u.nome)}</b><div class="tiny muted">${esc(u.dep || '')}${u.cargo ? ` · ${esc(u.cargo)}` : ''}</div></td>
    <td data-l="E-mail">${esc(u.email || '—')}</td>
    <td data-l="Perfil"><form data-acao="papel"><input type="hidden" name="uid" value="${u.id}"><select name="papel" data-auto-submit aria-label="Perfil de ${esc(u.nome)}">${opcoes(Object.keys(papel), u.papel, (x) => x, (x) => papel[x])}</select></form></td>
    <td data-l="Acesso" data-chave="${u.id}">${tem(u) ? `<span class="pz pz-no_prazo">ativo</span>${u.trocar ? ' <span class="tiny muted">senha provisória</span>' : ''}` : '<span class="muted">sem acesso</span>'}</td>
    <td class="n">${tem(u) ? `${u.id !== App.usuario.id ? `<button class="link small" data-click="nova-senha" data-uid="${u.id}">Nova senha</button> · <button class="link warn small" data-click="tirar-acesso" data-uid="${u.id}">Tirar acesso</button>` : '<span class="tiny muted">você</span>'}` : `<button class="link small" data-open="dlg-pessoa" data-uid="${u.id}" data-nome="${esc(u.nome)}" data-email="${esc(u.email || '')}" data-dep="${esc(u.dep || '')}" data-papel="${u.papel}">Dar acesso</button>`}</td></tr>`).join('')}
  </tbody></table></div>
  <dialog id="dlg-pessoa"><form data-acao="dar-acesso" class="stack-sm"><h2>Dar acesso</h2><input type="hidden" name="uid">
    <div><label class="f">Nome</label><input type="text" name="nome" required></div>
    <div><label class="f">E-mail da empresa</label><input type="email" name="email" required></div>
    <div class="grid2"><div><label class="f">Perfil</label><select name="papel">${opcoes(Object.keys(papel), 'solicitante', (x) => x, (x) => papel[x])}</select></div>
      <div><label class="f">Departamento</label><select name="dep"><option value="">—</option>${opcoes(c.departamentos.map((d) => d.nome), '')}</select></div></div>
    <p class="hint">O sistema cria uma senha provisória para você passar à pessoa. No primeiro acesso ela escolhe a dela.</p>
    <div class="acts"><button type="button" class="btn" data-close>Voltar</button><button class="btn pri">Dar acesso</button></div></form></dialog>
  <dialog id="dlg-senha"><div class="stack-sm"><h2>Senha provisória</h2><p>Passe para <b data-nome></b> por um canal seguro (Teams, pessoalmente). Ela não aparece de novo.</p>
    <p class="flash senha" style="font-size:20px;text-align:center" data-senha></p><p class="hint">E-mail de acesso: <b data-email></b> · Endereço: <span data-url></span></p>
    <div class="acts"><button type="button" class="btn pri" data-close>Pronto</button></div></div></dialog>`;
};

// ------------------------------------------------------------------ ações
const A = dic();
/** Limites de bom senso: barram erro de digitação e valores forjados (quantidade negativa, preço absurdo). */
const LIMITE = { qtd: 1_000_000, preco: 100_000_000, pedido: 10_000_000_000, texto: 200 };
/** Só estes tipos viram anexo. Lista do que pode (e não do que não pode): html, atalhos, compactados e documentos com
 *  macro ficam de fora sem precisar lembrar de cada um. */
const EXT_OK = /\.(pdf|png|jpe?g|gif|webp|bmp|heic|tiff?|docx|xlsx|pptx|odt|ods|csv|txt|rtf|eml|msg|dwg|dxf)$/i;
/** Nome sem caracteres invisíveis ou que invertem a escrita ("gpj.exe" mostrado como "exe.jpg") e sem ponto ou espaço
 *  no fim, que o Windows apaga ("nota.exe." vira "nota.exe"). */
const nomeArquivo = (n) => String(n || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '')
  .replace(/[\\/:*?"<>|]/g, '_').replace(/[.\s]+$/, '').slice(-150) || 'arquivo';

// ------------------------------------------------------------------ permissões das ações
// As telas já escondem o que cada perfil não pode fazer. Aqui a mesma regra vale para a própria ação,
// mesmo que alguém monte o formulário à mão, mude o endereço ou chame a função pelo console.
const eAdmin = () => App.usuario?.papel === 'admin';
const daSol = (fd, regra) => { const s = Dados.sol(fd.get('sid')); return !!s && regra(App.usuario, s); };
const PODE = dic({
  'salvar-sol': (fd) => !fd.get('sid') || daSol(fd, R.podeEditar),
  assumir: comprador, encaminhar: comprador, devolver: comprador, 'encerrar-pend': comprador, revisada: comprador,
  'rc-direto': comprador, oc: comprador, previsao: comprador, atraso: comprador, imob: comprador, juntar: comprador, 'criar-rc': comprador, 'rc-lote': comprador,
  faturar: comprador, 'desfazer-fat': comprador, classificar: comprador,
  reenviar: (fd) => daSol(fd, R.podeResponder),
  comentar: (fd) => daSol(fd, R.podeComentar),
  receber: (fd) => daSol(fd, R.podeReceber),
  avaliar: (fd) => daSol(fd, R.podeAvaliar),
  cancelar: (fd) => daSol(fd, R.podeCancelar),
  'trocar-senha': () => true,
  'dar-acesso': eAdmin, papel: eAdmin, 'param-salvar': eAdmin, 'cad-salvar': eAdmin, 'importar-base': eAdmin, 'mat-salvar': eAdmin, 'sap-layout': eAdmin,
});
/** Cliques que mudam dados. Os que só mudam a tela ficam liberados. */
const PODE_CLIQUE = dic({ 'nova-senha': eAdmin, 'tirar-acesso': eAdmin, 'aplicar-sap': comprador, tirar: comprador, 'desfazer-montagem': comprador, 'mat-excluir': eAdmin,
  exportar: consulta, 'excel-aba': consulta, 'copiar-sap': comprador, 'copiar-de': comprador });
/** Chamado uma vez, depois que todas as ações existem: cada uma passa a conferir a permissão antes de rodar. */
function protegerAcoes() {
  for (const [nome, fn] of Object.entries(A)) {
    A[nome] = async (fd, form) => {
      if (!PODE[nome]?.(fd)) throw new Error('Você não tem permissão para fazer isso.');
      return fn(fd, form);
    };
  }
  for (const [nome, regra] of Object.entries(PODE_CLIQUE)) {
    const fn = C[nome];
    if (fn) C[nome] = (el) => (regra() ? fn(el) : flash('Você não tem permissão para fazer isso.', 'erro'));
  }
  Object.freeze(A);
  Object.freeze(C);
}
// Regras conferidas de novo dentro da gravação, sobre a versão mais nova da solicitação (ver Dados.alterar).
const com = (regra) => (s) => regra(App.usuario, s);
const emAberto = (s) => comprador() && R.aberta(s);
/** A linha ainda está com a mesma RC que aparecia na tela. */
const mesmaRc = (antes) => (s) => emAberto(s) && ['pendente', 'rc'].includes(R.etapaItem(s)) && (s.rc || null) === (antes.rc || null);
const compradorAtivo = (id) => cad().usuarios.some((u) => u.id === id && u.ativo && R.comprador(u));
/** Data de um campo do formulário: só aaaa-mm-dd. */
const dataDe = (fd, k = 'data') => { const v = fd.get(k) || ''; return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };
async function rodar(fn, el) {
  const botoes = el ? [...el.querySelectorAll('button')] : [];
  botoes.forEach((b) => { b.disabled = true; });
  try {
    await fn();
  } catch (e) {
    console.error(e);
    if (e.mudou) await Loja.sincronizar().catch(() => {}); // mostra como a solicitação está agora
    flash(e.message || String(e), 'erro');
    render();
  } finally {
    botoes.forEach((b) => { b.disabled = false; });
  }
}
const sol = (fd) => { const s = Dados.sol(fd.get('sid')); if (!s) throw new Error('Solicitação não encontrada.'); return s; };
const voltar = (s, msg) => { if (msg) flash(msg); ir(`#/s/${s.id}`); };
const MAX_ANEXO = 8 * 1024 * 1024;
async function enviarArquivos(arquivos, tipo = 'anexo') {
  const out = [];
  for (const f of arquivos) {
    if (!f || !f.size) continue;
    if (f.size > MAX_ANEXO) throw new Error(`“${f.name}” passa de 8 MB.`);
    const nome = nomeArquivo(f.name);
    if (!EXT_OK.test(nome)) throw new Error(`“${nome}” não pode ser anexado. Aceitos: PDF, imagem, .docx, .xlsx, .pptx, .csv, .txt, e-mail (.msg, .eml) e desenho (.dwg, .dxf).`);
    const id = Dados.id('a_');
    const caminho = `anexos/${id}.enc`;
    await Loja.gravarAnexo(caminho, new Uint8Array(await f.arrayBuffer()));
    out.push({ id, nome, tipo, tam: f.size, por: App.usuario.id, em: R.agora(), caminho });
  }
  return out;
}

A['salvar-sol'] = async (fd, form) => {
  const erros = [];
  const sid = fd.get('sid');
  const s0 = sid ? Dados.sol(sid) : null;
  const comum = { dep: fd.get('dep'), centro: fd.get('centro'), prio: fd.get('prio'), precisa: fd.get('precisa'), cat: fd.get('cat'),
    just: (fd.get('just') || '').trim(), impactos: (fd.get('impactos') || '').trim() || null, obs: (fd.get('obs') || '').trim() || null,
    para: (fd.get('para') || '').trim() || null, forn_sug: (fd.get('forn_sug') || '').trim() || null,
    coord: (fd.get('coord') || '').trim().slice(0, 80) || null };
  if (!comum.dep) erros.push('Escolha o departamento.');
  if (!comum.centro) erros.push('Escolha o centro.');
  if (!R.PRIO[comum.prio]) erros.push('Escolha a prioridade.');
  if (!dataDe(fd, 'precisa')) erros.push('Informe até quando precisa receber.');
  else if (R.PRIO[comum.prio] && (!s0 || s0.prio !== comum.prio || s0.precisa !== comum.precisa)) {
    const minimo = R.primeiraData(cad(), comum.prio, s0?.criado);
    const motivo = comprador() ? (fd.get('prazo_exc') || '').trim().slice(0, 200) : '';
    if (comum.precisa < R.hoje()) erros.push('A data de entrega não pode ser no passado.');
    else if (comum.precisa >= minimo) comum.prazo_exc = null;
    else if (motivo) comum.prazo_exc = motivo;
    else erros.push(comprador() ? `A data fica abaixo do mínimo da prioridade ${R.PRIO[comum.prio]}. Escreva por que liberar.`
      : `Prioridade ${R.PRIO[comum.prio]}: a data precisa ser a partir de ${dataHora(minimo)}. Em emergência, fale com o comprador.`);
  }
  if (!comum.coord && (!s0 || s0.coord)) erros.push('Escolha o coordenador que solicitou a compra.');
  if (comum.coord && comum.coord !== s0?.coord && cad().coordenadores.length && !cad().coordenadores.some((x) => x.nome === comum.coord)) erros.push('Escolha um coordenador da lista.');
  if (!['OPEX', 'CAPEX'].includes(comum.cat)) erros.push('Escolha a categoria (OPEX ou CAPEX).');
  if (!comum.just) erros.push('Diga para que será usado.');
  if (comum.prio === 'ALTA' && !comum.impactos) erros.push('Prioridade alta: diga o que acontece se não chegar a tempo.');
  const itens = [];
  form.querySelectorAll('[data-item]').forEach((el, n) => {
    const g = (k) => el.querySelector(`[name$="-${k}"]`);
    const titulo = g('titulo').value.trim();
    const qtd = lerNum(g('qtd').value);
    const un = g('un').value;
    const sem = g('sem_preco').checked;
    const preco = sem ? null : lerNum(g('preco').value);
    const linkRef = g('link').value.trim();
    const rot = form.querySelectorAll('[data-item]').length > 1 ? `Item ${n + 1}: ` : '';
    if (!titulo) erros.push(`${rot}diga o que precisa.`);
    if (titulo.length > LIMITE.texto) erros.push(`${rot}o nome do item passa de ${LIMITE.texto} caracteres.`);
    if (!(qtd > 0)) erros.push(`${rot}quantidade inválida.`);
    else if (qtd > LIMITE.qtd) erros.push(`${rot}quantidade grande demais. Confira.`);
    if (!un) erros.push(`${rot}escolha a unidade.`);
    if (Number.isNaN(preco) || (preco != null && (preco < 0 || preco > LIMITE.preco))) erros.push(`${rot}preço inválido.`);
    if (linkRef && !/^https?:\/\//i.test(linkRef)) erros.push(`${rot}o link deve começar com http:// ou https://.`);
    const emb = cad().unidades.find((u) => u.sigla === un)?.grupo === 'Embalagem' ? g('emb').value.trim() || null : null;
    itens.push({ titulo, qtd, un, emb, preco: preco == null || Number.isNaN(preco) ? null : preco, desc: g('desc').value.trim() || null,
      marca: g('marca').value.trim() || null, sap: g('sap').value.trim() || null, grupo: materialDe(g('sap').value)?.grupo || g('grupo').value.trim().slice(0, 60) || null, link: linkRef || null, foto: g('foto').files[0] });
  });
  if (erros.length) { alert(`Confira:\n• ${erros.join('\n• ')}`); return; }
  const anexos = await enviarArquivos(fd.getAll('anexos'));
  if (s0) {
    const it = itens[0];
    const fotos = await enviarArquivos([it.foto], 'foto');
    delete it.foto;
    await Dados.alterar(s0.id, (s) => {
      const trav = R.travada(App.usuario, s);
      const novo = { ...comum, ...(trav ? {} : it) };
      const nomes = { titulo: 'item', qtd: 'quantidade', un: 'unidade', emb: 'embalagem', preco: 'preço', desc: 'especificação', marca: 'marca', sap: 'código SAP', link: 'link',
        dep: 'departamento', centro: 'centro de entrega', prio: 'prioridade', precisa: 'data', cat: 'categoria', just: 'justificativa', impactos: 'impactos', obs: 'observações',
        para: 'para quem', forn_sug: 'fornecedor sugerido', coord: 'coordenador', grupo: 'grupo de material', prazo_exc: 'exceção de prazo' };
      const mud = Object.keys(novo).filter((k) => String(s[k] ?? '') !== String(novo[k] ?? ''));
      Object.assign(s, novo);
      s.anexos = [...(s.anexos || []), ...anexos, ...fotos];
      if (mud.length && !comprador() && s.resp && !s.pend) s.retornou_em = R.agora();
      if (mud.length || anexos.length || fotos.length) reg(s, `Solicitação editada${mud.length ? `: ${mud.map((k) => nomes[k]).join(', ')}` : ''}${novo.prazo_exc && mud.includes('prazo_exc') ? `. Prazo menor liberado: ${novo.prazo_exc}` : ''}${anexos.length + fotos.length ? ` (+${anexos.length + fotos.length} anexo)` : ''}.`);
    }, com(R.podeEditar));
    voltar(s0, 'Alterações salvas.');
    return;
  }
  const criadas = [];
  for (const it of itens) {
    const fotos = await enviarArquivos([it.foto], 'foto');
    delete it.foto;
    const agora = R.agora();
    const s = { id: Dados.id('s_'), cod: `SOL-${agora.slice(2, 4)}${agora.slice(5, 7)}-${Cripto.aleatorio(5, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789')}`,
      criado: agora, por: App.usuario.id, origem: 'app', ...comum, ...it, anexos: [...anexos, ...fotos], hist: [] };
    reg(s, `Solicitação criada.${comum.prazo_exc ? ` Prazo menor liberado: ${comum.prazo_exc}` : ''}`);
    await Dados.criar(s);
    criadas.push(s);
  }
  App.sujo = false;
  if (criadas.length === 1) voltar(criadas[0], 'Solicitação enviada ao comprador.');
  else { flash(`${criadas.length} solicitações enviadas, uma por item.`); ir('#/minhas'); }
};

A.assumir = async (fd) => { const s = sol(fd); await Dados.alterar(s.id, (x) => { x.resp = App.usuario.id; reg(x, `Assumida por ${App.usuario.nome}.`); }, emAberto); voltar(s, 'Agora você é o responsável.'); };
A.encaminhar = async (fd) => { const s = sol(fd); const r = fd.get('resp'); if (!compradorAtivo(r)) throw new Error('Escolha um comprador com acesso ativo.'); await Dados.alterar(s.id, (x) => { x.resp = r; reg(x, `Encaminhada para ${nomeDe(r)}.`); }, emAberto); voltar(s, 'Encaminhada.'); };
A.devolver = async (fd) => {
  const s = sol(fd);
  const txt = (fd.get('texto') || '').trim();
  if (!txt) throw new Error('Escreva o que o solicitante precisa ajustar.');
  const mont = Dados.montagens().find((m) => m.itens.includes(s.id));
  await Dados.alterar(s.id, (x) => {
    x.pend = txt; x.pend_em = R.agora(); x.retornou_em = null; x.resp ||= App.usuario.id;
    if (mont) reg(x, 'Retirada da RC em montagem para ajuste.');
    reg(x, txt, 'pendencia');
  }, emAberto);
  if (mont) await Dados.alterarMontagens((ms) => ms.map((m) => ({ ...m, itens: m.itens.filter((x) => x !== s.id) })));
  voltar(s, 'Devolvida ao solicitante para ajuste.');
};
A['encerrar-pend'] = async (fd) => { const s = sol(fd); await Dados.alterar(s.id, (x) => { R.retomarPrazo(x, false); x.pend = null; x.pend_em = null; reg(x, 'Ajuste resolvido por outro canal.'); }, emAberto); voltar(s, 'Pendência encerrada.'); };
A.revisada = async (fd) => { const s = sol(fd); await Dados.alterar(s.id, (x) => { x.retornou_em = null; reg(x, 'Ajuste revisado pelo comprador.'); }, emAberto); voltar(s); };
A.reenviar = async (fd) => {
  const s = sol(fd);
  const txt = (fd.get('texto') || '').trim();
  const arq = await enviarArquivos(fd.getAll('arquivos'));
  if (!txt && !arq.length) throw new Error('Escreva o que foi ajustado ou anexe o que foi pedido.');
  await Dados.alterar(s.id, (x) => {
    x.anexos = [...(x.anexos || []), ...arq];
    reg(x, (txt || 'Ajustado.') + (arq.length ? `\nAnexos: ${arq.map((a) => a.nome).join(', ')}` : ''), 'resposta');
    R.retomarPrazo(x, x.por === App.usuario.id); // recomeça do zero quando quem pediu devolve corrigido
    x.pend = null; x.pend_em = null; x.retornou_em = R.agora();
  }, com(R.podeResponder));
  voltar(s, 'Reenviada. A solicitação voltou para o comprador.');
};
A.comentar = async (fd) => {
  const s = sol(fd);
  const txt = (fd.get('texto') || '').trim();
  const arq = await enviarArquivos([fd.get('arquivo')]);
  if (!txt && !arq.length) throw new Error('Escreva um comentário.');
  await Dados.alterar(s.id, (x) => { x.anexos = [...(x.anexos || []), ...arq]; reg(x, (txt || '') + (arq.length ? `\nAnexo: ${arq[0].nome}` : ''), 'comentario'); }, com(R.podeComentar));
  App.sujo = false;
  ir(`#/s/${s.id}`);
  setTimeout(() => document.getElementById('historico')?.scrollIntoView(), 50);
};

async function aplicarRC(sids, numeroRc, data, regra = (s) => comprador() && R.livre(s)) {
  const num = numSap(numeroRc);
  if (!num) throw new Error('Número da RC inválido: use de 6 a 12 dígitos, como aparece no SAP.');
  let n = Math.max(0, ...Dados.todas().filter((s) => s.rc === num).map((s) => s.item_rc || 0));
  const plano = new Map(sids.map((sid) => [sid, (n += 10)]));
  await Dados.alterarVarias(sids, (s) => {
    if (s.pend) R.retomarPrazo(s, false);
    s.rc = num; s.item_rc = plano.get(s.id); s.data_rc = data || R.hoje(); s.resp ||= App.usuario.id; s.pend = null; s.pend_em = null; s.retornou_em = null;
    reg(s, `Incluída na RC ${num}, item ${plano.get(s.id)}.`);
  }, regra);
  if (Dados.montagens().some((m) => m.itens.some((x) => plano.has(x)))) {
    await Dados.alterarMontagens((ms) => ms.map((m) => ({ ...m, itens: m.itens.filter((x) => !plano.has(x)) })));
  }
  return num;
}
A['rc-direto'] = async (fd) => { const s = sol(fd); const num = await aplicarRC([s.id], fd.get('numero'), dataDe(fd), mesmaRc({ rc: s.rc })); voltar(s, `RC ${num} registrada.`); };

function idsDoForm(fd, form) {
  const ids = fd.getAll('itens').filter(Boolean);
  if (ids.length) return ids;
  if (fd.get('sid')) return [fd.get('sid')];
  return [];
}
A.oc = async (fd, form) => {
  const ids = idsDoForm(fd, form).filter((id) => ['rc', 'oc'].includes(R.etapaItem(Dados.sol(id) || {})));
  if (!ids.length) throw new Error('Marque pelo menos uma linha com RC.');
  const num = numSap(fd.get('numero'));
  if (!num) throw new Error('Número do pedido inválido: use de 6 a 12 dígitos.');
  const forn = (fd.get('forn') || '').trim() || null;
  const prev = dataDe(fd, 'prev');
  const valor = (fd.get('valor_oc') || '').trim() ? lerNum(fd.get('valor_oc')) : null;
  if (valor != null && !(valor > 0 && valor <= LIMITE.pedido)) throw new Error('Valor do pedido inválido.');
  if (valor != null && ids.length > 1) throw new Error('O valor do pedido vale para uma linha só. Lance o valor em cada solicitação ou importe o relatório do SAP.');
  const classe = ids.length === 1 ? lerClassificacao(fd) : null;
  await Dados.alterarVarias(ids, (s) => {
    if (valor != null) { s.oc_valor = valor; s.oc_moeda = 'BRL'; s.oc_qtd = s.qtd; }
    s.oc = num; s.data_oc = dataDe(fd) || R.hoje(); if (forn) s.forn = forn; if (prev) s.prev = prev;
    reg(s, `Pedido (OC) ${num} emitido pelo Suprimentos${forn ? `. Fornecedor: ${forn}` : ''}${prev ? `. Previsão: ${dataCurta(prev)}` : ''}.`);
    if (classe) aplicarClassificacao(s, classe);
  }, (s) => emAberto(s) && ['rc', 'oc'].includes(R.etapaItem(s)));
  if (ids.length === 1 && fd.get('sid')) voltar(Dados.sol(ids[0]), `Pedido ${num} registrado.`);
  else { flash(`Pedido ${num} lançado em ${plural(ids.length, 'linha', 'linhas')}. Agora elas estão em “Entrega”.`); ir(link('/compras', { aba: 'entrega' })); }
};
A.previsao = async (fd, form) => {
  const ids = idsDoForm(fd, form);
  const prev = dataDe(fd, 'prev');
  if (!ids.length) throw new Error('Marque pelo menos uma linha.');
  if (!prev) throw new Error('Informe a nova previsão.');
  await Dados.alterarVarias(ids, (s) => { s.prev = prev; reg(s, `Previsão de entrega: ${dataCurta(prev)}.`); }, emAberto);
  if (fd.get('sid')) voltar(Dados.sol(ids[0]), 'Previsão atualizada.');
  else { flash(`Previsão atualizada em ${plural(ids.length, 'linha', 'linhas')}.`); render(); }
};
A.atraso = async (fd) => { const s = sol(fd); const m = fd.get('motivo'); if (!m) throw new Error('Escolha o motivo.'); await Dados.alterar(s.id, (x) => { x.atraso_motivo = m; x.atraso_txt = (fd.get('texto') || '').trim() || null; reg(x, `Atraso justificado: ${m}.`); }, (x) => comprador() && !x.cancelada); voltar(s, 'Justificativa salva.'); };
A.imob = async (fd) => { const s = sol(fd); await Dados.alterar(s.id, (x) => { x.imob = (fd.get('numero') || '').trim() || null; reg(x, `Imobilizado / OI: ${x.imob || 'removido'}.`); }, comprador); voltar(s, 'Salvo.'); };
A.receber = async (fd) => {
  const s = sol(fd);
  const rec = fd.get('rec');
  if (!R.RECEB[rec]) throw new Error('Escolha como a entrega chegou.');
  const obs = (fd.get('obs') || '').trim() || null;
  if (['parcial', 'defeito'].includes(rec) && !obs) throw new Error('Descreva o que veio faltando ou com problema.');
  await Dados.alterar(s.id, (x) => {
    x.rec = rec; x.rec_obs = obs; x.data_rec = rec === 'total' ? dataDe(fd) || R.hoje() : null;
    if (rec !== 'total') x.data_fat = null; // volta para o comprador resolver com o fornecedor
    reg(x, `${R.RECEB[rec]}${obs ? `: ${obs}` : ''}.`);
  }, com(R.podeReceber));
  voltar(s, rec === 'total' ? 'Recebimento confirmado. Compra concluída.' : 'Registrado. A compra voltou para o comprador resolver.');
};
A.avaliar = async (fd) => {
  const s = sol(fd);
  const nota = +fd.get('nota');
  const com = (fd.get('comentario') || '').trim();
  if (!(Number.isInteger(nota) && nota >= 1 && nota <= 5)) throw new Error('Escolha de 1 a 5 estrelas.');
  if (nota < R.param(cad(), 'nota_minima_sem_comentario') && !com) throw new Error('Para notas baixas, conte o que aconteceu.');
  await Dados.alterar(s.id, (x) => { x.nota = nota; x.nota_txt = com || null; x.avaliada_em = R.agora(); reg(x, `Avaliou com ${nota} ${nota === 1 ? 'estrela' : 'estrelas'}.`); }, com(R.podeAvaliar));
  voltar(s, 'Obrigado pela avaliação!');
};
A.cancelar = async (fd) => {
  const s = sol(fd);
  const m = (fd.get('motivo') || '').trim();
  if (!m) throw new Error('Diga o motivo do cancelamento.');
  await Dados.alterar(s.id, (x) => { x.cancelada = true; x.motivo_canc = m; reg(x, `Cancelada: ${m}`); }, com(R.podeCancelar));
  if (Dados.montagens().some((x) => x.itens.includes(s.id))) await Dados.alterarMontagens((ms) => ms.map((x) => ({ ...x, itens: x.itens.filter((i) => i !== s.id) })));
  voltar(s, 'Solicitação cancelada.');
};

A.juntar = async (fd) => {
  const ids = fd.getAll('itens').filter((id) => { const s = Dados.sol(id); return s && R.livre(s); });
  if (!ids.length) throw new Error('Marque pelo menos uma linha sem RC.');
  const destino = fd.get('montagem');
  let mid = destino;
  await Dados.alterarMontagens((ms) => {
    const semEstas = ms.map((m) => ({ ...m, itens: m.itens.filter((x) => !ids.includes(x) || m.id === destino) }));
    let m = semEstas.find((x) => x.id === destino);
    if (!m) {
      const ss = ids.map(Dados.sol);
      const centros = [...new Set(ss.map((s) => s.centro))];
      const cats = [...new Set(ss.map((s) => s.cat))];
      m = { id: Dados.id('m_'), centro: centros.length === 1 ? centros[0] : null, cat: cats.length === 1 ? cats[0] : null, por: App.usuario.id, criado: R.agora(), itens: [] };
      semEstas.push(m);
    }
    mid = m.id;
    m.itens = [...new Set([...m.itens, ...ids])];
    return semEstas.filter((x) => x.itens.length || x.id === m.id);
  });
  flash(`${plural(ids.length, 'linha adicionada', 'linhas adicionadas')} à RC em montagem.`);
  App.sujo = false;
  ir(`#/montagem/${mid}`);
};
/** Cria a RC direto com as linhas marcadas na lista, sem passar por RC em montagem. */
A['rc-lote'] = async (fd) => {
  const ids = fd.getAll('itens').map(Dados.sol).filter((s) => s && R.livre(s)).sort(R.ordemUrgencia(prazosAtuais())).map((s) => s.id);
  if (!ids.length) throw new Error('Marque pelo menos uma linha sem RC.');
  const num = await aplicarRC(ids, fd.get('numero'), dataDe(fd));
  App.sujo = false;
  flash(`RC ${num} criada com ${plural(ids.length, 'linha', 'linhas')}. Agora ela está em “Com Suprimentos”.`);
  ir(link('/compras', { aba: 'suprimentos' }));
};
A['criar-rc'] = async (fd) => {
  const m = Dados.montagens().find((x) => x.id === fd.get('mid'));
  if (!m) throw new Error('Esta RC em montagem não existe mais.');
  const ids = m.itens.map(Dados.sol).filter((s) => s && R.livre(s)).sort(R.ordemUrgencia(prazosAtuais())).map((s) => s.id);
  if (!ids.length) throw new Error('Nenhuma linha desta montagem está sem RC.');
  const num = await aplicarRC(ids, fd.get('numero'), dataDe(fd));
  await Dados.alterarMontagens((ms) => ms.filter((x) => x.id !== m.id));
  flash(`RC ${num} criada com ${plural(ids.length, 'linha', 'linhas')}. Agora ela está em “Com Suprimentos”.`);
  ir(link('/compras', { aba: 'suprimentos' }));
};

A['trocar-senha'] = async (fd) => {
  const nova = (fd.get('nova') || '').trim();
  const ruim = Cripto.problemaSenha(nova, App.usuario.email);
  if (ruim) throw new Error(ruim);
  if (nova !== (fd.get('conf') || '').trim()) throw new Error('As duas senhas não conferem.');
  const h = await Cripto.emailHash(App.usuario.email, App.cfg.sal);
  // sem a senha atual, quem achasse a tela aberta trocaria a senha e ficaria com o acesso
  if (!App.usuario.trocar) {
    const atual = (fd.get('atual') || '').trim();
    try { await Cripto.abrir(Dados.chaves()[h], atual, h); } catch { throw new Error('A senha atual não confere.'); }
    if (nova === atual) throw new Error('A nova senha é igual à atual.');
  }
  const ent = await Cripto.embrulhar(App.rawK, nova, h);
  await Dados.alterarChaves((k) => { k[h] = ent; });
  await Dados.alterarCad((c) => { const u = c.usuarios.find((x) => x.id === App.usuario.id); if (u) u.trocar = false; });
  definirUsuario(Dados.cad().usuarios.find((x) => x.id === App.usuario.id) || App.real);
  flash('Senha salva.');
  ir(comprador() ? '#/compras' : '#/minhas');
};

A['dar-acesso'] = async (fd) => {
  const email = (fd.get('email') || '').trim().toLowerCase();
  const nome = (fd.get('nome') || '').trim();
  if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Informe nome e e-mail válidos.');
  const uid = fd.get('uid');
  if (cad().usuarios.some((u) => u.email === email && u.id !== uid && u.ativo)) throw new Error('Já existe alguém com este e-mail.');
  const papel = fd.get('papel') || 'solicitante';
  if (!PAPEIS[papel]) throw new Error('Escolha o perfil.');
  const emailAntigo = cad().usuarios.find((u) => u.id === uid)?.email;
  const hAntigo = emailAntigo && emailAntigo !== email ? await Cripto.emailHash(emailAntigo, App.cfg.sal) : null;
  const senha = Cripto.senhaAleatoria();
  const h = await Cripto.emailHash(email, App.cfg.sal);
  const ent = await Cripto.embrulhar(App.rawK, senha, h);
  await Dados.alterarCad((c) => {
    let u = c.usuarios.find((x) => x.id === uid);
    if (!u) { u = { id: Dados.id('u_') }; c.usuarios.push(u); }
    Object.assign(u, { nome, email, papel, dep: fd.get('dep') || u.dep || null, ativo: true, trocar: true });
  });
  await Dados.alterarChaves((k) => { k[h] = ent; if (hAntigo) delete k[hAntigo]; });
  mostrarSenha(nome, email, senha);
};
function mostrarSenha(nome, email, senha) {
  render();
  const d = document.getElementById('dlg-senha');
  d.querySelector('[data-nome]').textContent = nome;
  d.querySelector('[data-email]').textContent = email;
  d.querySelector('[data-senha]').textContent = senha;
  d.querySelector('[data-url]').textContent = location.href.split('#')[0];
  d.showModal();
}
A.papel = async (fd) => {
  const uid = fd.get('uid');
  if (!PAPEIS[fd.get('papel')]) throw new Error('Escolha o perfil.');
  if (uid === App.usuario.id && fd.get('papel') !== 'admin') throw new Error('Você não pode tirar o próprio perfil de administrador.');
  await Dados.alterarCad((c) => { const u = c.usuarios.find((x) => x.id === uid); if (u) u.papel = fd.get('papel'); });
  flash('Perfil alterado.');
  render();
};
A['param-salvar'] = async (fd) => {
  await Dados.alterarCad((c) => { c.parametros ||= {}; for (const k of Object.keys(R.PARAM_PADRAO)) { const v = +fd.get(k); if (v > 0 && v < 1000) c.parametros[k] = v; } });
  flash('Parâmetros salvos.');
  render();
};
A['cad-salvar'] = async (fd, form) => {
  const nome = form.dataset.lista;
  const chave = { centros: 'codigo', departamentos: 'nome', unidades: 'sigla', motivos: 'nome', contas: 'codigo', custos: 'codigo', coordenadores: 'nome' }[nome];
  const campos = ['descricao', 'nome', 'grupo', 'area', 'cultura', 'centro', 'dep'];
  if (!chave) throw new Error('Cadastro inválido.');
  await Dados.alterarCad((c) => {
    const lista = c[nome] || (c[nome] = []);
    lista.forEach((x, i) => {
      x.ativo = fd.get(`${i}-ativo`) === 'on';
      for (const k of campos) if (fd.has(`${i}-${k}`) && k !== chave) x[k] = (fd.get(`${i}-${k}`) || '').trim() || null;
    });
    const novo = (fd.get(`novo-${chave}`) || '').trim();
    if (novo) {
      if (lista.some((x) => String(x[chave]).toLowerCase() === novo.toLowerCase())) throw new Error(`“${novo}” já existe.`);
      const x = { [chave]: novo, ativo: true };
      for (const k of campos) if (fd.has(`novo-${k}`) && k !== chave) x[k] = (fd.get(`novo-${k}`) || '').trim() || null;
      lista.push(x);
    }
  });
  flash('Cadastro salvo.');
  render();
};

// cliques
const C = dic();
C.menu = () => {
  const r = document.documentElement;
  if (r.dataset.menu === 'fechado') delete r.dataset.menu; else r.dataset.menu = 'fechado';
  try { localStorage.setItem('menu', r.dataset.menu || 'aberto'); } catch { /* ok */ }
};
C.tema = () => {
  const r = document.documentElement;
  const atual = r.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  r.dataset.theme = atual === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('tema', r.dataset.theme); } catch { /* ok */ }
};
function sair(aviso) {
  ['compras:k', 'compras:email', 'compras:ativo', 'compras:vercomo'].forEach((x) => sessionStorage.removeItem(x));
  if (aviso) sessionStorage.setItem('compras:aviso', aviso);
  location.replace(location.pathname);
}
C.sair = () => sair();
C['ver-como'] = (el) => {
  if (App.real?.papel !== 'admin') return;
  try { if (el.dataset.papel === 'admin') sessionStorage.removeItem('compras:vercomo'); else sessionStorage.setItem('compras:vercomo', el.dataset.papel); } catch { /* ok */ }
  definirUsuario(App.real);
  document.querySelector('.me details[open]')?.removeAttribute('open');
  ir(comprador() ? '#/compras' : '#/minhas');
  render();
};
C.tentar = () => location.reload();
C.recarregar = () => render();
C['add-item'] = () => {
  const itens = document.getElementById('itens');
  const n = itens.querySelectorAll('[data-item]').length;
  itens.insertAdjacentHTML('beforeend', itemForm(Date.now() % 100000 + n));
  const f = document.getElementById('form-sol');
  f._renumerar(); f._totais();
  itens.lastElementChild.querySelector('input').focus();
};
C['usar-sugestao'] = (el) => {
  const x = catalogo().get(el.dataset.k);
  if (!x) return;
  const item = el.closest('[data-item]') || document.querySelector('#itens [data-item]:last-child');
  const g = (k) => item.querySelector(`[name$="-${k}"]`);
  const vazio = (k) => !g(k).value.trim();
  g('titulo').value = x.titulo;
  if (x.un) { g('un').value = x.un; g('un').dispatchEvent(new Event('change', { bubbles: true })); }
  if (x.emb) g('emb').value = x.emb;
  if (x.preco != null && vazio('preco')) { g('preco').value = numero(x.preco); g('sem_preco').checked = false; }
  if (x.marca && vazio('marca')) g('marca').value = x.marca;
  if (x.sap && vazio('sap')) g('sap').value = x.sap;
  if (x.desc && vazio('desc')) g('desc').value = x.desc;
  if (x.marca || x.sap || x.desc) item.querySelector('details.idet').open = true;
  item.querySelector('[data-sugere]').hidden = true;
  document.getElementById('form-sol')._totais();
  App.sujo = true;
  g('qtd').focus();
};
C['remover-item'] = (el) => { el.closest('[data-item]').remove(); const f = document.getElementById('form-sol'); f._renumerar(); f._totais(); };
async function copiar(botao, txt, aviso) {
  try { await navigator.clipboard.writeText(txt); } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: txt });
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  const antes = botao.dataset.rotulo || (botao.dataset.rotulo = botao.textContent);
  botao.textContent = aviso || 'Copiado! Cole no SAP';
  setTimeout(() => { botao.textContent = antes; }, aviso ? 5000 : 2500);
}
C.tirar = (el) => rodar(async () => {
  const { mid, sid } = el.dataset;
  await Dados.alterarMontagens((ms) => ms.map((m) => (m.id === mid ? { ...m, itens: m.itens.filter((x) => x !== sid) } : m)));
  render();
});
C['desfazer-montagem'] = (el) => {
  if (!confirm('Desfazer esta montagem? As linhas voltam para a lista, sem RC.')) return;
  rodar(async () => { await Dados.alterarMontagens((ms) => ms.filter((m) => m.id !== el.dataset.mid)); flash('Montagem desfeita. As linhas voltaram para a lista.'); ir('#/compras'); });
};
C.baixar = (el) => rodar(async () => {
  const nome = nomeArquivo(el.dataset.nome);
  if (!EXT_OK.test(nome) && !confirm(`“${nome}” é um tipo de arquivo que pode rodar programas. Só abra se souber quem mandou e o que é. Baixar mesmo assim?`)) return;
  const u8 = await Loja.lerAnexo(el.dataset.caminho);
  const url = URL.createObjectURL(new Blob([u8]));
  Object.assign(document.createElement('a'), { href: url, download: nome }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});
C['nova-senha'] = (el) => {
  const u = pessoa(el.dataset.uid);
  if (!confirm(`Criar uma nova senha provisória para ${u.nome}? A senha atual dela para de funcionar.`)) return;
  rodar(async () => {
    const senha = Cripto.senhaAleatoria();
    const h = await Cripto.emailHash(u.email, App.cfg.sal);
    const ent = await Cripto.embrulhar(App.rawK, senha, h);
    await Dados.alterarChaves((k) => { k[h] = ent; });
    await Dados.alterarCad((c) => { const x = c.usuarios.find((y) => y.id === u.id); if (x) x.trocar = true; });
    mostrarSenha(u.nome, u.email, senha);
  });
};
C['tirar-acesso'] = (el) => {
  const u = pessoa(el.dataset.uid);
  if (!u || u.id === App.usuario.id) { flash('Você não pode tirar o próprio acesso.', 'erro'); render(); return; }
  if (!confirm(`Tirar o acesso de ${u.nome}? As solicitações dela continuam no histórico.\n\nSe a saída for por quebra de confiança, rode depois a troca da chave mestra (está no README): é o que impede a leitura dos dados novos por quem guardou a chave.`)) return;
  rodar(async () => {
    const h = await Cripto.emailHash(u.email, App.cfg.sal);
    await Dados.alterarChaves((k) => { delete k[h]; });
    await Dados.alterarCad((c) => { const x = c.usuarios.find((y) => y.id === u.id); if (x) x.ativo = false; });
    flash(`${u.nome} não tem mais acesso.`);
    render();
  });
};
// ------------------------------------------------------------------ eventos
document.addEventListener('submit', (e) => {
  const form = e.target;
  if (form.matches('[data-busca]')) {
    e.preventDefault();
    const pagina = form.dataset.busca;
    ir(link(`/${pagina}`, Object.fromEntries(new FormData(form))));
    return;
  }
  const acao = e.submitter?.dataset.acao || form.dataset.acao;
  if (!acao || !A[acao]) return;
  e.preventDefault();
  if (form.dataset.confirm && !confirm(form.dataset.confirm)) return;
  rodar(() => A[acao](new FormData(form), form), form);
});
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-auto]')) e.target.form.requestSubmit();
  if (e.target.matches('[data-auto-submit]')) e.target.form.requestSubmit();
});
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-click]');
  if (c && C[c.dataset.click]) { e.preventDefault(); C[c.dataset.click](c); return; }
  const abrir = e.target.closest('[data-open]');
  if (abrir) {
    const d = document.getElementById(abrir.dataset.open);
    if (d?.showModal) {
      if (abrir.dataset.uid !== undefined || abrir.dataset.nome !== undefined) {
        const f = d.querySelector('form');
        f.reset();
        for (const k of ['uid', 'nome', 'email', 'dep', 'papel']) if (f.elements[k] && abrir.dataset[k] !== undefined) f.elements[k].value = abrir.dataset[k];
      }
      d.showModal();
    }
  }
  const fechar = e.target.closest('[data-close]');
  if (fechar) fechar.closest('dialog')?.close();
  const linha = e.target.closest('tr[data-href]');
  if (linha && !e.target.closest('a,button,input,select,form')) location.hash = linha.dataset.href;
  document.querySelectorAll('details.fchip[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
  const menu = document.querySelector('.me details[open]');
  if (menu && !menu.contains(e.target)) menu.open = false;
});
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

// ------------------------------------------------------------------ início
async function iniciarApp() {
  const s = window.__compras;
  delete window.__compras;
  if (!s) { location.reload(); return; }
  App.cfg = s.config;
  App.rawK = s.rawK;
  const email = s.email;
  const raiz = document.getElementById('app');
  raiz.innerHTML = `<div class="carregando">${SIMBOLO(48)}<p>Carregando os dados…</p></div>`;
  try {
    await Loja.iniciar(App.cfg, s.k);
  } catch (e) {
    raiz.innerHTML = `<div class="carregando"><h2>Não foi possível carregar os dados</h2><p>${esc(e.message)}</p><button class="btn" data-click="tentar">Tentar de novo</button> <button class="btn" data-click="sair">Sair</button></div>`;
    return;
  }
  definirUsuario(Dados.cad().usuarios.find((u) => u.email === email && u.ativo));
  if (!App.usuario) {
    raiz.innerHTML = `<div class="carregando"><h2>Seu acesso não está ativo</h2><p>Fale com o administrador do app.</p><button class="btn" data-click="sair">Sair</button></div>`;
    return;
  }
  Loja.ouvir(atualizarSync);
  render();
  const checar = async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const mudou = await Loja.sincronizar();
      // conferido sempre, e não só quando algo mudou: uma consulta que falha no meio já pode ter trazido a mudança
      const eu = Dados.cad().usuarios.find((u) => u.id === App.usuario.id);
      if (!eu || !eu.ativo) { sair('Seu acesso foi encerrado pelo administrador.'); return; }
      if (mudou || eu.papel !== App.real.papel) {
        definirUsuario(eu);
        if (App.sujo || document.querySelector('dialog[open]')) { App.pendente = true; atualizarSync(); } else render();
      }
    } catch { /* indicador mostra "Sem conexão" */ }
  };
  setInterval(checar, 20000);
  document.addEventListener('visibilitychange', checar);
  // sessão fecha sozinha depois de um tempo sem uso
  let ultimo = 0;
  const marcar = () => { const n = Date.now(); if (n - ultimo > 15000) { ultimo = n; sessionStorage.setItem('compras:ativo', String(n)); } };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => document.addEventListener(ev, marcar, { passive: true }));
  setInterval(() => {
    const ativo = +sessionStorage.getItem('compras:ativo') || Date.now();
    if (Date.now() - ativo > (App.cfg.inatividade || 30) * 60000) sair('Você saiu por inatividade. Entre de novo.');
  }, 30000);
}
