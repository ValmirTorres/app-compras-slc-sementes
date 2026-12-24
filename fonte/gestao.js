// ================================================================== cadastros contábeis, cópia para o SAP, Excel, painéis e PDF

// ------------------------------------------------------------------ material → conta contábil; fazenda + setor → centro de custo
const chaveMat = (v) => String(v ?? '').trim().replace(/^0+(?=\d)/, '').toUpperCase();
let _ixCad = { versao: -1 };
function indiceCad() {
  if (_ixCad.versao === Loja.versao()) return _ixCad;
  const c = cad();
  const local = new Map();
  for (const x of c.custos) {
    const k = `${x.centro || ''}|${x.dep || ''}`;
    if (x.ativo !== false && k !== '|' && !local.has(k)) local.set(k, x);
  }
  _ixCad = { versao: Loja.versao(), local, mat: new Map(Dados.materiais().map((m) => [chaveMat(m.codigo), m])),
    conta: new Map(c.contas.map((x) => [x.codigo, x])), custo: new Map(c.custos.map((x) => [x.codigo, x])) };
  return _ixCad;
}
const materialDe = (codigo) => (codigo ? indiceCad().mat.get(chaveMat(codigo)) || null : null);
const grupoDe = (s) => materialDe(s.sap)?.grupo || s.grupo || null;
/** Conta que o cadastro indica para o código SAP. */
const contaAuto = (sap) => materialDe(sap)?.conta || null;
/** Conta da linha: a escolhida pelo comprador ou, se ninguém mudou, a do cadastro de materiais. */
function contaDe(s) {
  const codigo = s.conta || contaAuto(s.sap);
  return codigo ? { codigo, nome: indiceCad().conta.get(codigo)?.nome || '', manual: !!s.conta } : null;
}
/** Centro de custo que o cadastro indica: fazenda e setor; se não houver, só a fazenda; depois só o setor. */
function ccAuto(s) {
  const { local, custo } = indiceCad();
  if (s.cobrar && custo.has(s.cobrar)) return custo.get(s.cobrar);
  const onde = s.cobrar || s.centro;
  return local.get(`${onde}|${s.dep}`) || local.get(`${onde}|`) || local.get(`|${s.dep}`) || null;
}
function ccDe(s) {
  const x = s.cc ? indiceCad().custo.get(s.cc) || { codigo: s.cc } : ccAuto(s);
  return x ? { codigo: x.codigo, nome: x.descricao || '', area: x.area || null, cultura: x.cultura || null, manual: !!s.cc } : null;
}
const comNome = (codigo, nome) => (nome ? `${codigo} · ${nome}` : codigo);
/** Conta e centro de custo na lista do comprador. */
function linhaConta(s) {
  const a = contaDe(s);
  const b = ccDe(s);
  return `<div class="tiny conta-l">${a ? `Conta <b>${esc(a.codigo)}</b>${a.nome ? ` ${esc(a.nome)}` : ''}` : '<span class="falta">Sem conta contábil</span>'} · ${b ? `CC <b>${esc(b.codigo)}</b>${b.nome ? ` ${esc(b.nome)}` : ''}` : '<span class="falta">Sem centro de custo</span>'}</div>`;
}
const rotuloAuto = (codigo, nome) => (codigo ? `Automática: ${comNome(codigo, nome)}` : 'Sem indicação no cadastro: escolha');
/** Campos código SAP, conta e centro de custo. Escolher o código já mostra a conta; dá para trocar as duas. */
function camposClassificacao(s, pre) {
  const c = cad();
  const auto = contaAuto(s.sap);
  const cc = ccAuto(s);
  const ativos = (l, atual) => l.filter((x) => x.ativo !== false || x.codigo === atual);
  return `<div class="stack-sm classif" data-classif>
    <div><label class="f" for="${pre}-sap">Código SAP do material</label><input type="text" id="${pre}-sap" name="sap" value="${esc(s.sap)}" maxlength="40" autocomplete="off" list="${pre}-lista" placeholder="Digite o código ou o nome"><datalist id="${pre}-lista"></datalist><p class="hint" data-mat>${esc(textoMaterial(s.sap))}</p></div>
    <div><label class="f" for="${pre}-conta">Conta contábil</label><select id="${pre}-conta" name="conta"><option value="" data-auto-conta>${esc(rotuloAuto(auto, indiceCad().conta.get(auto)?.nome))}</option>${opcoes(ativos(c.contas, s.conta), s.conta, (x) => x.codigo, (x) => comNome(x.codigo, x.nome))}</select></div>
    <div><label class="f" for="${pre}-cc">Centro de custo</label><select id="${pre}-cc" name="cc"><option value="">${esc(rotuloAuto(cc?.codigo, cc?.descricao).replace('Automática', 'Automático'))}</option>${opcoes(ativos(c.custos, s.cc), s.cc, (x) => x.codigo, (x) => comNome(x.codigo, x.descricao))}</select></div></div>`;
}
function textoMaterial(sap) {
  if (!sap) return 'Sem código, a conta não é preenchida sozinha.';
  const m = materialDe(sap);
  return m ? [m.descricao, m.grupo].filter(Boolean).join(' · ') : 'Este código não está no cadastro de materiais.';
}
document.addEventListener('input', (e) => {
  const cx = e.target.name === 'sap' && e.target.closest('[data-classif]');
  if (!cx) return;
  const v = e.target.value;
  const auto = contaAuto(v);
  cx.querySelector('[data-mat]').textContent = textoMaterial(v.trim());
  cx.querySelector('[data-auto-conta]').textContent = rotuloAuto(auto, indiceCad().conta.get(auto)?.nome);
  const p = norm(v).split(' ').filter(Boolean);
  const achados = [];
  if (p.length && !materialDe(v)) for (const m of Dados.materiais()) { if (p.every((w) => norm(`${m.codigo} ${m.descricao}`).includes(w)) && achados.push(m) >= 20) break; }
  cx.querySelector('datalist').innerHTML = achados.map((m) => `<option value="${esc(m.codigo)}">${esc(m.descricao)}</option>`).join('');
});
/** Lê os campos acima. Guarda conta e centro só quando o comprador escolheu algo diferente do cadastro. */
function lerClassificacao(fd) {
  if (!fd.has('conta')) return null;
  const c = cad();
  const [sap, conta, cc] = ['sap', 'conta', 'cc'].map((k) => (fd.get(k) || '').trim() || null);
  if (sap && sap.length > 40) throw new Error('Código SAP grande demais.');
  if (conta && !c.contas.some((x) => x.codigo === conta)) throw new Error('Escolha uma conta contábil do cadastro.');
  if (cc && !c.custos.some((x) => x.codigo === cc)) throw new Error('Escolha um centro de custo do cadastro.');
  return { sap, conta, cc };
}
function aplicarClassificacao(s, x) {
  const antes = [s.sap, contaDe(s)?.codigo, ccDe(s)?.codigo];
  s.sap = x.sap;
  s.conta = x.conta === contaAuto(x.sap) ? null : x.conta;
  s.cc = x.cc === ccAuto(s)?.codigo ? null : x.cc;
  const m = materialDe(s.sap);
  if (m?.grupo) s.grupo = m.grupo;
  const depois = [s.sap, contaDe(s)?.codigo, ccDe(s)?.codigo];
  const mud = ['Código SAP', 'conta contábil', 'centro de custo'].map((n, i) => ((antes[i] || '') !== (depois[i] || '') ? `${n}: ${depois[i] || 'sem definição'}` : '')).filter(Boolean);
  if (mud.length) { const t = mud.join('; '); reg(s, `${t[0].toUpperCase()}${t.slice(1)}.`); }
}
A.classificar = async (fd) => {
  const s = sol(fd);
  const x = lerClassificacao(fd);
  await Dados.alterar(s.id, (y) => aplicarClassificacao(y, x), emAberto);
  voltar(s, 'Conta e centro de custo salvos.');
};

// ------------------------------------------------------------------ entregue/faturado
A.faturar = async (fd, form) => {
  const ids = idsDoForm(fd, form).filter((id) => R.etapaItem(Dados.sol(id) || {}) === 'oc');
  if (!ids.length) throw new Error('Marque pelo menos uma linha com pedido emitido.');
  const data = dataDe(fd) || R.hoje();
  if (data > R.hoje()) throw new Error('A data de entrega/faturamento não pode ser no futuro.');
  const nf = (fd.get('nf') || '').trim().slice(0, 40) || null;
  await Dados.alterarVarias(ids, (s) => {
    s.data_fat = data; s.nf = nf; s.rec = null; s.rec_obs = null; s.data_rec = null;
    reg(s, `Entregue/faturado em ${dataCurta(data)}${nf ? `, nota fiscal ${nf}` : ''}. Falta o solicitante confirmar o recebimento.`);
  }, (s) => emAberto(s) && R.etapaItem(s) === 'oc');
  App.sujo = false;
  if (fd.get('sid')) voltar(Dados.sol(ids[0]), 'Marcada como entregue/faturada. Quem pediu já vê o aviso para confirmar.');
  else { flash(`${plural(ids.length, 'linha marcada', 'linhas marcadas')} como entregue/faturado. Quem pediu já vê o aviso para confirmar.`); ir(link('/compras', { aba: 'confirmar' })); }
};
A['desfazer-fat'] = async (fd) => {
  const s = sol(fd);
  await Dados.alterar(s.id, (x) => { x.data_fat = null; x.nf = null; reg(x, 'Marcação de entregue/faturado desfeita.'); }, (x) => emAberto(x) && R.etapaItem(x) === 'faturado');
  voltar(s, 'Voltou para “Entrega”.');
};
/** Endereço que abre o e-mail do comprador com o aviso pronto. Quem envia é a pessoa, no e-mail dela. */
function emailAviso(lista) {
  const p = pessoa(lista[0]?.por);
  if (!p?.email || !p.ativo || p.id === App.usuario.id) return null;
  const um = lista.length === 1;
  const url = location.origin + location.pathname;
  const linhas = lista.slice(0, 12).map((s) => `- ${s.titulo.slice(0, 80)} (${qtdTexto(s)}), pedido ${s.oc}${s.nf ? `, NF ${s.nf}` : ''}`);
  if (lista.length > 12) linhas.push(`- e mais ${lista.length - 12}`);
  const corpo = [`Olá, ${p.nome.split(' ')[0]}!`, '', um ? 'Esta compra foi marcada como entregue/faturada:' : 'Estas compras foram marcadas como entregues/faturadas:', '', ...linhas, '',
    `Confirme no app se você recebeu: ${url}${um ? `#/s/${lista[0].id}` : '#/minhas'}`, '', 'Obrigado!', App.usuario.nome].join('\r\n');
  return `mailto:${encodeURIComponent(p.email).replace('%40', '@')}?subject=${encodeURIComponent(um ? `Você recebeu? ${lista[0].titulo.slice(0, 80)}` : `Você recebeu? ${lista.length} compras para confirmar`)}&body=${encodeURIComponent(corpo)}`;
}

// ------------------------------------------------------------------ cópia para o SAP: as colunas e a ordem vêm de Cadastros
const semMilhar = (n) => (n == null ? '' : Number(n).toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 3 }));
const SAP_CAMPOS = dic({
  item: ['Item da RC', (s, i) => (i + 1) * 10],
  classe: ['Classificação contábil (K ou A)', (s) => (s.cat === 'CAPEX' ? 'A' : 'K')],
  material: ['Material', (s) => s.sap],
  texto: ['Texto breve', (s) => limpo(s.titulo).slice(0, 40)],
  quantidade: ['Quantidade', (s) => semMilhar(s.qtd)],
  unidade: ['Unidade de medida', (s) => s.un],
  data: ['Data de remessa', (s) => R.dia(s.precisa).split('-').reverse().join('.')],
  grupo: ['Grupo de mercadorias', (s) => grupoDe(s)],
  centro: ['Centro', (s) => s.centro],
  requisitante: ['Requisitante', (s) => limpo(nomeDe(s.por)).slice(0, 12)],
  custo: ['Centro de custo', (s) => ccDe(s)?.codigo],
  conta: ['Conta contábil', (s) => contaDe(s)?.codigo],
  preco: ['Preço de avaliação', (s) => (s.preco == null ? '' : semMilhar(s.preco))],
  imobilizado: ['Imobilizado / OI', (s) => s.imob],
  observacao: ['Observação', (s) => [s.emb && `Embalagem com ${s.emb}`, s.marca, s.forn_sug && `Fornecedor sugerido: ${s.forn_sug}`, s.para && `Para: ${s.para}`].filter(Boolean).join('; ')],
  coordenador: ['Coordenador', (s) => s.coord],
  solicitacao: ['Número da solicitação', (s) => s.cod],
  vazia: ['Coluna em branco', () => ''],
});
const SAP_PADRAO = ['classe', 'material', 'texto', 'quantidade', 'unidade', 'data', 'grupo', 'centro', 'requisitante', 'custo', 'conta', 'observacao'];
const sapColunas = () => { const l = (cad().sap_colunas || []).filter((k) => SAP_CAMPOS[k]); return l.length ? l : SAP_PADRAO; };
function copiarSap(botao, ids) {
  const linhas = ids.map(Dados.sol).filter(Boolean);
  if (!linhas.length) return;
  const cols = sapColunas();
  const txt = linhas.map((s, i) => cols.map((k) => limpo(SAP_CAMPOS[k][1](s, i))).join('\t'));
  if (cad().sap_cabecalho) txt.unshift(cols.map((k) => SAP_CAMPOS[k][0]).join('\t'));
  const falta = linhas.filter((s) => (cols.includes('conta') && !contaDe(s)) || (cols.includes('custo') && !ccDe(s)) || (cols.includes('material') && !s.sap)).length;
  copiar(botao, txt.join('\r\n'), falta ? `Copiado. ${plural(falta, 'linha está', 'linhas estão')} sem código, conta ou centro` : null);
}
C['copiar-sap'] = (el) => copiarSap(el, document.getElementById('lote')._marcados().map((c) => c.value));
C['copiar-de'] = (el) => copiarSap(el, [...document.querySelectorAll(`${el.dataset.alvo} tr[data-sap]`)].map((tr) => tr.dataset.sap));
A['sap-layout'] = async (fd) => {
  const cols = fd.getAll('col').filter((k) => SAP_CAMPOS[k]);
  if (!cols.length) throw new Error('Escolha pelo menos uma coluna.');
  await Dados.alterarCad((c) => { c.sap_colunas = cols; c.sap_cabecalho = fd.get('cabecalho') === 'on'; });
  flash('Colunas da cópia para o SAP salvas.');
  render();
};

// ------------------------------------------------------------------ Excel
function baixarArquivo(blob, nome) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: nome }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const cData = (v) => (v ? { data: R.dia(v) } : '');
const cMoeda = (v) => (v == null ? '' : { moeda: v });
const COLS_EXCEL = [
  ['Solicitação', (s) => s.cod], ['Aberta em', (s) => cData(s.criado)], ['Solicitante', (s) => nomeDe(s.por)], ['Coordenador', (s) => s.coord], ['Departamento', (s) => s.dep],
  ['Fazenda / centro', (s) => s.centro], ['Prioridade', (s) => R.PRIO[s.prio]], ['Categoria', (s) => s.cat], ['Código SAP', (s) => s.sap], ['Item', (s) => s.titulo],
  ['Especificação', (s) => s.desc], ['Marca e modelo', (s) => s.marca], ['Grupo de material', (s) => grupoDe(s)], ['Quantidade', (s) => s.qtd], ['Unidade', (s) => s.un], ['Embalagem', (s) => s.emb],
  ['Preço unitário (R$)', (s) => cMoeda(s.preco)], ['Valor estimado (R$)', (s) => cMoeda(R.valor(s))], ['Precisa até', (s) => cData(s.precisa)], ['Prazo', (s) => R.prazo(s).texto],
  ['Etapa', (s) => R.NOME[R.status(s)]], ['Já foi comprado?', (s) => R.compra(s)[1]], ['RC', (s) => s.rc], ['Item RC', (s) => (s.item_rc == null ? '' : +s.item_rc)], ['RC criada em', (s) => cData(s.data_rc)],
  ['Pedido', (s) => s.oc], ['Pedido emitido em', (s) => cData(s.data_oc)], ['Fornecedor', (s) => s.forn], ['Valor do pedido', (s) => cMoeda(s.oc_valor)], ['Moeda', (s) => (s.oc_valor != null ? s.oc_moeda || 'BRL' : '')],
  ['Diferença pedido x estimado', (s) => cMoeda(difPedido(s)?.dif)], ['Previsão de entrega', (s) => cData(s.prev)], ['Entregue/faturado em', (s) => cData(s.data_fat)], ['Nota fiscal', (s) => s.nf],
  ['Recebido em', (s) => cData(s.data_rec)], ['Conta contábil', (s) => contaDe(s)?.codigo], ['Nome da conta', (s) => contaDe(s)?.nome], ['Centro de custo', (s) => ccDe(s)?.codigo],
  ['Nome do centro de custo', (s) => ccDe(s)?.nome], ['Área', (s) => ccDe(s)?.area], ['Cultura', (s) => ccDe(s)?.cultura], ['Para quem', (s) => s.para], ['Fornecedor sugerido', (s) => s.forn_sug],
  ['Link', (s) => s.link], ['Motivo do atraso', (s) => s.atraso_motivo], ['Nota', (s) => (s.nota ? +s.nota : '')], ['Justificativa', (s) => s.just], ['Origem', (s) => (s.origem === 'sharepoint' ? 'SharePoint' : 'App')],
];
/** Só saem as colunas que têm alguma coisa preenchida. */
function excel(lista, aba, nome) {
  if (!lista.length) { flash('Não há linhas para baixar.', 'erro'); render(); return; }
  const linhas = lista.map((s) => COLS_EXCEL.map(([, f]) => f(s) ?? ''));
  const cols = COLS_EXCEL.map((_, i) => i).filter((i) => linhas.some((l) => l[i] !== ''));
  baixarArquivo(Planilha.paraXlsx([[aba, [cols.map((i) => COLS_EXCEL[i][0]), ...linhas.map((l) => cols.map((i) => l[i]))]]]), `${nome}-${R.hoje()}.xlsx`);
}
C['excel-aba'] = () => {
  const { partes: [p], q } = rota();
  const [aba, nome] = p === 'compras'
    ? { montar: ['Abrir RC', 'compras-abrir-rc'], suprimentos: ['Falta o pedido', 'compras-falta-pedido'], entrega: ['Entrega', 'compras-entrega'], confirmar: ['A confirmar', 'compras-a-confirmar'] }[ABAS[q.aba] ? q.aba : 'montar'] || ['Devolvidas', 'compras-devolvidas']
    : p === 'gerencial' ? ['Gastos', 'compras-gastos'] : ['Pendências', 'compras-pendencias'];
  excel((App.linhasAba || []).map(Dados.sol).filter(Boolean), aba, nome);
};
C.exportar = () => excel(filtrar(Dados.todas().filter((s) => !R.aberta(s)), rota().q), 'Histórico', 'compras-historico');

// ------------------------------------------------------------------ PDF: a impressão do navegador, com “Salvar como PDF”
const PERIODOS = [['90d', 'Últimos 90 dias'], ['12m', 'Últimos 12 meses'], ['ano', 'Este ano'], ['tudo', 'Todo o histórico']];
const NOME_PERIODO = dic(Object.fromEntries(PERIODOS));
const inicioPeriodo = (p) => { const h = R.hoje(); return { '90d': R.somar(h, -90), '12m': R.somar(h, -365), ano: `${h.slice(0, 4)}-01-01`, tudo: null }[NOME_PERIODO[p] ? p : '12m']; };
const seletorPeriodo = (p) => `<select name="periodo" aria-label="Período" data-auto>${opcoes(PERIODOS, p, (x) => x[0], (x) => x[1])}</select>`;
const botoesPdf = (titulo, sub) => `<div class="so-pdf"><b>${esc(titulo)}</b><span>${esc(sub)} · gerado em ${dataHora(R.hoje())} por ${esc(App.usuario.nome)}</span></div>
  <div class="pdfs"><button type="button" class="rs" data-click="pdf" data-modo="ind" data-nome="${esc(titulo)} - indicadores"><b>⇩</b>PDF dos indicadores</button><button type="button" class="rs" data-click="pdf" data-modo="tudo" data-nome="${esc(titulo)}"><b>⇩</b>PDF do painel todo</button><span class="tiny muted">Na janela que abrir, escolha “Salvar como PDF”.</span></div>`;
C.pdf = (el) => {
  const r = document.documentElement;
  const antes = { titulo: document.title, tema: r.dataset.theme };
  r.dataset.pdf = el.dataset.modo;
  r.dataset.theme = 'light'; // papel é branco
  document.title = `${el.dataset.nome} - ${R.hoje()}`; // vira o nome sugerido do arquivo
  window.addEventListener('afterprint', () => {
    delete r.dataset.pdf;
    if (antes.tema) r.dataset.theme = antes.tema; else delete r.dataset.theme;
    document.title = antes.titulo;
  }, { once: true });
  window.print();
};

// ------------------------------------------------------------------ meu painel (solicitante)
const kpi = (l, v, s, cls = '', href = '') => `<${href ? `a href="${href}"` : 'div'} class="card kpi ${cls}"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></${href ? 'a' : 'div'}>`;
const mesesCols = (porMes, rot, val = false) => { const max = Math.max(1, ...porMes.map(([, v]) => v)); return `<div class="cols${val ? ' val' : ''}" role="img" aria-label="${rot}">${porMes.map(([m, v]) => `<div title="${val ? moeda(v) : v}"><b>${val ? moedaCurta(v).replace('R$ ', '') : v}</b><i style="height:calc((100% - 46px) * ${(v / max).toFixed(3)})"></i><span>${m.slice(5)}/${m.slice(2, 4)}</span></div>`).join('')}</div>`; };
PAGINAS.meu = (_, q) => {
  const uid = consulta() && q.por && pessoa(q.por) ? q.por : App.usuario.id;
  const eu = uid === App.usuario.id;
  const periodo = NOME_PERIODO[q.periodo] ? q.periodo : '12m';
  const inicio = inicioPeriodo(periodo);
  const minhas = Dados.todas().filter((s) => s.por === uid);
  const abertas = minhas.filter(R.aberta); // o que está aberto conta sempre, mesmo se começou antes do período
  const lista = minhas.filter((s) => !inicio || R.dia(s.criado) >= inicio);
  const n = (f) => abertas.filter(f).length;
  const et = (s) => R.status(s);
  const semRc = n((s) => ['nova', 'em_analise'].includes(et(s)));
  const comRc = n((s) => et(s) === 'rc_criada');
  const chegar = n((s) => et(s) === 'oc_emitida');
  const conf = n((s) => et(s) === 'faturada');
  const ajuste = n((s) => et(s) === 'aguardando_info');
  const receb = lista.filter((s) => et(s) === 'entregue');
  const canc = lista.filter((s) => s.cancelada).length;
  const atr = n((s) => R.prazo(s).situacao === 'atrasada');
  const pz = receb.map((s) => R.prazo(s).situacao).filter((x) => /^entregue_/.test(x));
  const noPrazo = pz.filter((x) => x === 'entregue_no_prazo').length;
  const meses = dic();
  lista.forEach((s) => { const m = s.criado.slice(0, 7); meses[m] = (meses[m] || 0) + 1; });
  const porMes = Object.entries(meses).sort().slice(-12);
  const etapas = [['Voltou para ajuste', ajuste, 'parado'], ['Sem RC', semRc, 'nao'], ['Com RC, sem pedido', comRc, 'nao'], ['Comprado, falta chegar', chegar, 'sim'], ['Entregue/faturado, falta confirmar', conf, 'chegou']];
  const max = Math.max(1, ...etapas.map(([, v]) => v));
  const falta = abertas.sort((a, b) => a.precisa.localeCompare(b.precisa));
  return `${eu ? '' : '<a class="back" href="#/pendencias">← Pendências por pessoa</a>'}<div class="head"><div><h1>${eu ? 'Meu painel' : `Painel de ${esc(nomeDe(uid))}`}</h1>
    <p class="muted">${abertas.length ? `${plural(abertas.length, 'solicitação em andamento', 'solicitações em andamento')}: ${semRc + comRc} ainda sem compra, ${chegar + conf} já ${chegar + conf === 1 ? 'comprada' : 'compradas'}${ajuste ? `, ${ajuste} parada${ajuste === 1 ? '' : 's'} para ajuste` : ''}.` : 'Nada em andamento agora.'}</p></div>
    <form class="filters" data-busca="meu">${eu ? '' : `<input type="hidden" name="por" value="${esc(uid)}">`}${seletorPeriodo(periodo)}</form></div>
  ${botoesPdf(eu ? `Minhas compras - ${App.usuario.nome}` : `Compras de ${nomeDe(uid)}`, NOME_PERIODO[periodo])}
  <div class="kpis kpis5" data-ind>
    ${kpi('Já abri', lista.length, `${NOME_PERIODO[periodo].toLowerCase()}${canc ? ` · ${plural(canc, 'cancelada', 'canceladas')}` : ''}`)}
    ${kpi('Em andamento', abertas.length, atr ? `${plural(atr, 'passou da data', 'passaram da data')}` : 'nenhuma passou da data', atr ? 'alert' : '')}
    ${kpi('Ainda não comprado', semRc + comRc, `${semRc} sem RC · ${comRc} com RC, sem pedido`)}
    ${kpi('Falta entregar', chegar, `pedido emitido${conf ? ` · mais ${conf} para confirmar` : ''}`)}
    ${kpi('Recebido', receb.length, pz.length ? `${pctTxt(noPrazo, pz.length)} na data pedida` : 'no período')}
  </div>
  <div class="grid2 sect" data-ind>
    <section class="card pad"><h2 style="margin-bottom:20px">Onde estão as que estão em andamento</h2>${abertas.length ? `<div class="bars">${etapas.map(([r, v, k]) => `<div class="bar etp"><span>${r}</span><span class="b"><i class="se-${k}" style="width:${((100 * v) / max).toFixed(1)}%"></i></span><span class="v">${v}</span></div>`).join('')}</div>` : '<p class="muted">Nada em andamento.</p>'}
      <p class="hint" style="margin-top:16px">Ter RC não é ter comprado: a compra só acontece quando o pedido é emitido para o fornecedor.</p></section>
    <section class="card pad"><h2>${eu ? 'O que pedi por mês' : 'Solicitações por mês'}</h2>${porMes.length ? mesesCols(porMes, 'Solicitações por mês') : '<p class="muted" style="margin-top:16px">Sem dados no período.</p>'}</section>
  </div>
  <section class="card sect"><div class="pad" style="padding-bottom:8px"><h2>O que ainda falta</h2></div>${tabelaLinhas(falta)}</section>`;
};
/** Linhas em andamento com a resposta “onde está?”. */
const tabelaLinhas = (linhas, comQuem = false) => (linhas.length ? `<div class="scroll"><table class="stack linhas"><thead><tr><th>Item</th>${comQuem ? '<th>Quem pediu</th>' : ''}<th>Já foi comprado?</th><th>RC / pedido</th><th class="n">Precisa até</th><th class="n">Previsão</th></tr></thead><tbody>
  ${linhas.map((s) => `<tr><td class="blk" data-l="Item"><a href="#/s/${s.id}" class="nm">${esc(s.titulo)}</a><div class="tiny muted">${esc(qtdTexto(s))} · ${esc(s.centro)}</div></td>${comQuem ? `<td data-l="Quem pediu">${esc(nomeDe(s.por))}</td>` : ''}
    <td data-l="Já foi comprado?">${selo(s)}<div class="tiny muted">${R.NOME[R.status(s)]}</div></td>
    <td data-l="RC / pedido" class="tiny num">${s.rc ? `RC ${esc(s.rc)}` : 'sem RC'}<br>${s.oc ? `Pedido ${esc(s.oc)}` : '<span class="muted">sem pedido</span>'}</td>
    <td data-l="Precisa até" class="n"><b class="num">${dataCurta(s.precisa)}</b><div class="tiny">${chipPrazo(s)}</div></td><td data-l="Previsão" class="n num">${s.data_fat ? 'entregue' : s.prev ? dataCurta(s.prev) : '—'}</td></tr>`).join('')}</tbody></table></div>`
  : '<p class="muted pad">Nada em andamento.</p>');

// ------------------------------------------------------------------ pendências por pessoa (comprador e gestor)
PAGINAS.pendencias = (_, q) => {
  if (!consulta()) return PAGINAS.minhas([], {});
  const porCoord = q.ver === 'coordenador';
  const base = filtrar(Dados.todas().filter(R.aberta), q);
  App.linhasAba = base.map((s) => s.id);
  const g = new Map();
  for (const s of base) { const k = porCoord ? s.coord || '' : s.por; g.set(k, [...(g.get(k) || []), s]); }
  const COLS = [['montar', 'Sem RC', (s) => !s.pend && R.etapaItem(s) === 'pendente'], ['suprimentos', 'Sem pedido', (s) => !s.pend && R.etapaItem(s) === 'rc'],
    ['entrega', 'A entregar', (s) => !s.pend && R.etapaItem(s) === 'oc'], ['confirmar', 'A confirmar', (s) => !s.pend && R.etapaItem(s) === 'faturado'], ['devolvidas', 'Devolvidas', (s) => !!s.pend]];
  const atrasada = (s) => R.prazo(s).situacao === 'atrasada';
  const grupos = [...g].map(([k, ls]) => ({ k, nome: porCoord ? k || 'Sem coordenador informado' : nomeDe(k), ls: ls.sort((a, b) => a.precisa.localeCompare(b.precisa)), atr: ls.filter(atrasada).length }))
    .sort((a, b) => b.ls.length - a.ls.length || a.nome.localeCompare(b.nome));
  const tot = (f) => base.filter(f).length;
  const ver = (v) => link('/pendencias', { q: q.q, dep: q.dep, ver: v });
  const cel = (n, rot, href, cls = '') => `<span class="pc ${n ? '' : 'zero'} ${cls}"><b>${n}</b><small>${rot}</small></span>`;
  return `<div class="head"><div><h1>Pendências por pessoa</h1><p class="muted">${plural(base.length, 'item em andamento', 'itens em andamento')} de ${plural(grupos.length, porCoord ? 'coordenador' : 'pessoa', porCoord ? 'coordenadores' : 'pessoas')}. Abra um nome para ver os itens.</p></div>
    <form class="filters" data-busca="pendencias" role="search">${porCoord ? '<input type="hidden" name="ver" value="coordenador">' : ''}<input type="search" name="q" value="${esc(q.q || '')}" placeholder="Buscar pessoa, item, RC ou pedido" aria-label="Buscar">
      <select name="dep" aria-label="Departamento" data-auto><option value="">Todos os departamentos</option>${opcoes(cad().departamentos.map((d) => d.nome), q.dep)}</select></form></div>
  <div class="resumo"><a class="rs${porCoord ? '' : ' on'}" href="${ver('')}">Por quem pediu</a><a class="rs${porCoord ? ' on' : ''}" href="${ver('coordenador')}">Por coordenador</a>
    ${COLS.map(([, r, f]) => `<span class="rs fixo"><b class="num">${tot(f)}</b>${r[0].toLowerCase() + r.slice(1)}</span>`).join('')}<span class="rs fixo ${tot(atrasada) ? 'alerta' : ''}"><b class="num">${tot(atrasada)}</b>${tot(atrasada) === 1 ? 'atrasada' : 'atrasadas'}</span>
    <button type="button" class="rs xls" data-click="excel-aba"><b>⇩</b><span>Baixar em Excel</span></button></div>
  ${grupos.map((x) => {
    const conf = x.ls.filter((s) => R.etapaItem(s) === 'faturado');
    const m = !porCoord && comprador() && conf.length ? emailAviso(conf) : null;
    return `<details class="card pessoa"${grupos.length === 1 ? ' open' : ''}><summary><span class="pn"><b>${esc(x.nome)}</b><small>${porCoord ? plural(new Set(x.ls.map((s) => s.por)).size, 'solicitante', 'solicitantes') : esc(pessoa(x.k)?.dep || '')}</small></span>
      ${cel(x.ls.length, 'no total', '', 'tt')}${COLS.map(([, r, f]) => cel(x.ls.filter(f).length, r)).join('')}${cel(x.atr, 'Atrasadas', '', 'atr')}</summary>
      <div class="acts-p">${porCoord ? '' : `<a class="btn sm" href="${link('/meu', { por: x.k })}">Painel desta pessoa</a>${comprador() ? `<a class="btn sm" href="${link('/compras', { por: x.k, aba: COLS.find(([, , f]) => x.ls.some(f))?.[0] })}">Ver em Compras</a>` : ''}${m ? `<a class="btn sm" href="${esc(m)}">Pedir confirmação por e-mail</a>` : ''}`}</div>
      ${tabelaLinhas(x.ls, porCoord)}</details>`; }).join('') || '<div class="card empty"><h2>Nada pendente</h2><p>Nenhum item em andamento com esse filtro.</p></div>'}`;
};

// ------------------------------------------------------------------ gerencial: quem gasta mais e menos
PAGINAS.gerencial = (_, q) => {
  if (!consulta()) return PAGINAS.minhas([], {});
  const periodo = NOME_PERIODO[q.periodo] ? q.periodo : '12m';
  const inicio = inicioPeriodo(periodo);
  const menos = q.ordem === 'menos';
  const SEM = 'sem';
  const DIM = [
    ['cc', 'Centro de custo', 'Centros de custo', (s) => ccDe(s)?.codigo, (v) => comNome(v, indiceCad().custo.get(v)?.descricao)],
    ['cultura', 'Cultura', 'Culturas', (s) => ccDe(s)?.cultura, (v) => v],
    ['area', 'Área', 'Áreas', (s) => ccDe(s)?.area, (v) => v],
    ['conta', 'Conta contábil', 'Contas contábeis', (s) => contaDe(s)?.codigo, (v) => comNome(v, indiceCad().conta.get(v)?.nome)],
  ];
  const rot = (d, v) => (v === SEM ? `Sem ${d[1].toLowerCase()}` : d[4](v));
  const quando = (s) => R.dia(s.data_oc || s.criado);
  // o gasto é o valor do pedido emitido, no mês em que ele saiu
  const gastos = Dados.todas().filter((s) => pedidoBRL(s) != null).map((s) => ({ s, v: pedidoBRL(s), em: quando(s), d: Object.fromEntries(DIM.map((d) => [d[0], d[3](s) || SEM])) }));
  const passa = (x, exceto) => DIM.every(([k]) => k === exceto || !q[k] || x.d[k] === q[k]);
  const noPer = gastos.filter((x) => !inicio || x.em >= inicio);
  const lista = noPer.filter((x) => passa(x));
  App.linhasAba = lista.map((x) => x.s.id);
  const soma = (xs) => somar(xs.map((x) => x.v));
  const total = soma(lista);
  const url = (extra) => link('/gerencial', { periodo: periodo === '12m' ? '' : periodo, ordem: menos ? 'menos' : '', ...Object.fromEntries(DIM.map(([k]) => [k, q[k]])), ...extra });
  const agrupar = (xs, k) => { const m = new Map(); for (const x of xs) { const o = m.get(x.d[k]) || { k: x.d[k], v: 0, n: 0 }; o.v += x.v; o.n++; m.set(o.k, o); } return [...m.values()].sort((a, b) => b.v - a.v); };
  let anterior = null;
  if (inicio) { const dias = R.dias(inicio, R.hoje()); const i0 = R.somar(inicio, -dias); anterior = soma(gastos.filter((x) => x.em >= i0 && x.em < inicio && passa(x))); }
  const varia = anterior ? (total - anterior) / anterior : null;
  const semClasse = lista.filter((x) => x.d.cc === SEM || x.d.conta === SEM);
  const aComprar = Dados.todas().filter((s) => R.aberta(s) && !s.oc && passa({ d: Object.fromEntries(DIM.map((d) => [d[0], d[3](s) || SEM])) }));
  const topo = (k) => agrupar(lista, k).find((x) => x.k !== SEM);
  const [tCc, tConta] = [topo('cc'), topo('conta')];
  const ranking = (d) => {
    // com um filtro escolhido no próprio quadro, os outros valores continuam à vista para comparar e trocar
    const xs = noPer.filter((x) => passa(x, d[0]));
    const t = soma(xs);
    const todos = agrupar(xs, d[0]);
    const semC = todos.filter((x) => x.k === SEM);
    let gr = todos.filter((x) => x.k !== SEM);
    const max = gr[0]?.v || 1;
    if (menos) gr = gr.reverse();
    const vis = [...gr.slice(0, 8), ...semC];
    return `<section class="card pad" data-ind><h2>${d[2]}</h2><p class="muted small" style="margin:4px 0 18px">${gr.length ? `${menos ? 'Do que gasta menos para o que gasta mais' : 'Do que gasta mais para o que gasta menos'}${gr.length > 8 ? `, ${8} de ${gr.length}` : ''}.` : 'Sem gastos classificados no período.'}</p>
      <div class="bars">${vis.map((x) => `<a class="bar din${q[d[0]] === x.k ? ' on' : ''}${x.k === SEM ? ' sem' : ''}" href="${url({ [d[0]]: q[d[0]] === x.k ? '' : x.k })}" title="${esc(rot(d, x.k))}: ${moeda(x.v)} em ${plural(x.n, 'item', 'itens')}"><span>${x.k !== SEM && rot(d, x.k).startsWith(`${x.k} · `) ? `${esc(rot(d, x.k).slice(x.k.length + 3))} <small>${esc(x.k)}</small>` : esc(rot(d, x.k))}</span><span class="b"><i style="width:${Math.min(100, (100 * x.v) / max).toFixed(1)}%"></i></span><span class="v">${moedaCurta(x.v)}</span><span class="p">${pctTxt(x.v, t)}</span></a>`).join('')}</div></section>`;
  };
  const meses = dic();
  lista.forEach((x) => { const m = x.em.slice(0, 7); meses[m] = r2((meses[m] || 0) + x.v); });
  const porMes = Object.entries(meses).sort().slice(-12);
  const ccs = agrupar(lista, 'cc');
  if (menos) ccs.reverse();
  const maiores = [...lista].sort((a, b) => b.v - a.v).slice(0, 10);
  const ativos = DIM.filter(([k]) => q[k]);
  const subt = [NOME_PERIODO[periodo], ...ativos.map((d) => rot(d, q[d[0]]))].join(' · ');
  return `<div class="head"><div><h1>Gerencial</h1><p class="muted">Quanto foi gasto em pedidos emitidos, e onde. Clique numa barra para filtrar.</p></div>
    <form class="filters" data-busca="gerencial">${ativos.map(([k]) => `<input type="hidden" name="${k}" value="${esc(q[k])}">`).join('')}${seletorPeriodo(periodo)}
      <select name="ordem" aria-label="Ordem" data-auto>${opcoes([['', 'Mais gastam primeiro'], ['menos', 'Menos gastam primeiro']], menos ? 'menos' : '', (x) => x[0], (x) => x[1])}</select></form></div>
  ${ativos.length ? `<div class="resumo">${ativos.map((d) => `<a class="rs on" href="${url({ [d[0]]: '' })}" title="Tirar este filtro">${d[1]}: <b>${esc(rot(d, q[d[0]]))}</b> ✕</a>`).join('')}<a class="flimpar" href="${url(Object.fromEntries(DIM.map(([k]) => [k, ''])))}">Limpar filtros</a></div>` : ''}
  ${botoesPdf('Gerencial de compras', subt)}
  <div class="kpis" data-ind>
    ${kpi('Gasto no período', moedaCurta(total), `${plural(lista.length, 'item', 'itens')} em ${plural(new Set(lista.flatMap((x) => numerosDe(x.s.oc))).size, 'pedido', 'pedidos')}${varia != null ? ` · ${varia >= 0 ? '+' : '−'}${pctTxt(Math.abs(varia), 1)} sobre o período anterior` : ''}`, 'hero')}
    ${kpi('Centro que mais gasta', tCc ? pctTxt(tCc.v, total) : '—', tCc ? `${esc(rot(DIM[0], tCc.k))}, ${moedaCurta(tCc.v)}` : 'sem gastos no período')}
    ${kpi('Conta que mais gasta', tConta ? pctTxt(tConta.v, total) : '—', tConta ? `${esc(rot(DIM[3], tConta.k))}, ${moedaCurta(tConta.v)}` : 'sem gastos no período')}
    ${kpi('Ainda a comprar', moedaCurta(somar(aComprar.map(R.valor))), `estimado em ${plural(aComprar.length, 'item', 'itens')} sem pedido, de qualquer data`)}
  </div>
  ${semClasse.length ? `<p class="banner info" style="margin-top:20px"><b>${moeda(soma(semClasse))} sem conta ou centro de custo</b>${plural(semClasse.length, 'item precisa', 'itens precisam')} do código SAP ou da classificação para entrar nos quadros certos.</p>` : ''}
  <div class="grid2 sect" data-ind>${ranking(DIM[0])}${ranking(DIM[3])}</div>
  <div class="grid2 sect" data-ind>${ranking(DIM[1])}${ranking(DIM[2])}</div>
  <section class="card pad sect"><h2>Gasto por mês</h2><p class="muted small" style="margin-top:6px">Em reais, pelo mês em que o pedido foi emitido.</p>${porMes.length ? mesesCols(porMes, 'Gasto por mês', true) : '<p class="muted" style="margin-top:16px">Sem gastos no período.</p>'}</section>
  <section class="card sect"><div class="pad" style="padding-bottom:8px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center"><h2>Por centro de custo</h2>${lista.length ? '<button type="button" class="btn sm" data-click="excel-aba">Baixar os itens em Excel</button>' : ''}</div><div class="scroll"><table class="stack"><thead><tr><th>Centro de custo</th><th>Área</th><th>Cultura</th><th class="n">Itens</th><th class="n">Gasto</th><th class="n">Parte do total</th><th>Conta que mais pesa</th></tr></thead><tbody>
    ${ccs.map((x) => { const c = indiceCad().custo.get(x.k); const ct = agrupar(lista.filter((y) => y.d.cc === x.k), 'conta')[0]; return `<tr><td data-l="Centro de custo"><a class="nm" href="${url({ cc: x.k })}">${esc(rot(DIM[0], x.k))}</a></td><td data-l="Área">${esc(c?.area || '—')}</td><td data-l="Cultura">${esc(c?.cultura || '—')}</td><td data-l="Itens" class="n">${x.n}</td><td data-l="Gasto" class="n num">${moeda(x.v)}</td><td data-l="Parte do total" class="n">${pctTxt(x.v, total)}</td><td data-l="Conta que mais pesa" class="tiny">${esc(rot(DIM[3], ct.k))}<span class="muted"> · ${pctTxt(ct.v, x.v)}</span></td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">Sem gastos no período.</td></tr>'}
  </tbody></table></div></section>
  <section class="card sect"><div class="pad" style="padding-bottom:8px"><h2>Maiores compras</h2></div><div class="scroll"><table class="stack"><thead><tr><th>Item</th><th>Quem pediu</th><th>Fornecedor</th><th>Centro de custo</th><th class="n">Pedido em</th><th class="n">Valor</th></tr></thead><tbody>
    ${maiores.map(({ s, v, em, d }) => `<tr><td data-l="Item"><a class="nm" href="#/s/${s.id}">${esc(s.titulo)}</a></td><td data-l="Quem pediu">${esc(nomeDe(s.por))}</td><td data-l="Fornecedor">${esc(s.forn || '—')}</td><td data-l="Centro de custo" class="tiny">${esc(rot(DIM[0], d.cc))}</td><td data-l="Pedido em" class="n num">${dataCurta(em)}</td><td data-l="Valor" class="n num">${moeda(v)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Sem gastos no período.</td></tr>'}
  </tbody></table></div></section>`;
};

// ------------------------------------------------------------------ cadastros: bases que vêm de planilha
const BASES = dic({
  materiais: { nome: 'materiais', um: 'material', chave: 'codigo', cols: [['codigo', 'Código SAP', ['codigo sap', 'codigo do material', 'material', 'codigo']], ['descricao', 'Descrição', ['descricao', 'texto breve', 'denominacao', 'nome']],
    ['grupo', 'Grupo de material', ['grupo de material', 'grupo de mercadorias', 'grupo']], ['conta', 'Conta contábil', ['conta contabil', 'conta do razao', 'conta']]], ex: [['10001234', 'Luva nitrílica M', 'EPI', '4110607']] },
  contas: { nome: 'contas contábeis', um: 'conta', chave: 'codigo', cols: [['codigo', 'Conta', ['conta contabil', 'conta do razao', 'conta', 'codigo']], ['nome', 'Nome', ['nome', 'descricao', 'denominacao', 'texto']]], ex: [['4110607', 'EPI e uniformes']] },
  custos: { nome: 'centros de custo', um: 'centro de custo', chave: 'codigo', cols: [['codigo', 'Centro de custo', ['centro de custo', 'codigo', 'cc']], ['descricao', 'Nome', ['nome', 'descricao', 'denominacao']], ['area', 'Área', ['area']], ['cultura', 'Cultura', ['cultura']],
    ['centro', 'Fazenda (centro do SAP)', ['fazenda', 'centro do sap', 'centro']], ['dep', 'Departamento', ['departamento', 'setor']]], ex: [['10102001', 'Algodão Pantanal', 'Produção', 'Algodão', 'PN01', 'Produção Algodão']] },
  coordenadores: { nome: 'coordenadores', um: 'coordenador', chave: 'nome', cols: [['nome', 'Nome', ['nome', 'coordenador']]], ex: [['Nome do coordenador']] },
});
const barraBase = (k) => `<div class="base-imp"><label class="btn sm">Importar planilha<input type="file" accept=".xlsx,.csv,.txt" data-base="${k}" hidden></label><button type="button" class="link small" data-click="modelo-base" data-base="${k}">Baixar modelo</button><span class="tiny muted">Quem já existe é atualizado; ninguém é apagado.</span></div>`;
C['modelo-base'] = (el) => { const b = BASES[el.dataset.base]; if (b) baixarArquivo(Planilha.paraXlsx([['Modelo', [b.cols.map((c) => c[1]), ...b.ex]]]), `modelo-${el.dataset.base}.xlsx`); };
function lerBase(b, linhas) {
  const i0 = linhas.slice(0, 15).findIndex((r) => { const ix = mapearColunas(r, b.cols); return b.cols.slice(0, 2).every(([k]) => ix[k] != null); });
  if (i0 < 0) throw new Error(`Não achei as colunas ${b.cols.slice(0, 2).map((c) => `“${c[1]}”`).join(' e ')}. Baixe o modelo e compare.`);
  const ix = mapearColunas(linhas[i0], b.cols);
  const itens = new Map();
  for (const r of linhas.slice(i0 + 1)) {
    const x = {};
    for (const [k] of b.cols) if (ix[k] != null) x[k] = limpo(r[ix[k]]).slice(0, 120) || null;
    if (x[b.chave]) itens.set(chaveMat(x[b.chave]), x);
  }
  if (!itens.size) throw new Error('A planilha não tem nenhuma linha preenchida abaixo do cabeçalho.');
  return itens;
}
/** Junta as linhas novas às que existem, pelo código. Campo vazio na planilha não apaga o que já estava preenchido. */
function juntarBase(b, atuais, itens) {
  const resta = new Map(itens);
  const out = atuais.map((x) => {
    const n = resta.get(chaveMat(x[b.chave]));
    if (!n) return x;
    resta.delete(chaveMat(x[b.chave]));
    return { ...x, ...Object.fromEntries(Object.entries(n).filter(([k, v]) => v != null && k !== b.chave)) };
  });
  return [...out, ...[...resta.values()].map((x) => (b === BASES.materiais ? x : { ...x, ativo: true }))];
}
A['importar-base'] = async (fd) => {
  const k = fd.get('base');
  const b = BASES[k];
  const f = fd.get('arquivo');
  if (!b || !f?.size) return;
  const itens = lerBase(b, await Planilha.ler(f));
  const atuais = k === 'materiais' ? Dados.materiais() : cad()[k];
  const ja = new Set(atuais.map((x) => chaveMat(x[b.chave])));
  const novos = [...itens.keys()].filter((c) => !ja.has(c)).length;
  if (!confirm(`Importar ${b.nome}: ${novos} para incluir e ${itens.size - novos} para atualizar. Continuar?`)) return;
  if (k === 'materiais') await Dados.alterarMateriais((l) => juntarBase(b, l, itens));
  else await Dados.alterarCad((c) => { c[k] = juntarBase(b, c[k] || [], itens); });
  flash(`${b.nome[0].toUpperCase()}${b.nome.slice(1)}: ${plural(novos, 'incluído', 'incluídos')}, ${plural(itens.size - novos, 'atualizado', 'atualizados')}.`);
  render();
};
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.matches('[data-base][type=file]') || !el.files?.[0]) return;
  const fd = new FormData();
  fd.set('base', el.dataset.base);
  fd.set('arquivo', el.files[0]);
  el.value = '';
  rodar(() => A['importar-base'](fd));
});
A['mat-salvar'] = async (fd) => {
  const x = Object.fromEntries(['codigo', 'descricao', 'grupo', 'conta'].map((k) => [k, limpo(fd.get(k)).slice(0, 120) || null]));
  if (!x.codigo || !x.descricao) throw new Error('Informe o código e a descrição do material.');
  if (x.conta && !cad().contas.some((c) => c.codigo === x.conta)) throw new Error('Essa conta não está no cadastro de contas contábeis.');
  await Dados.alterarMateriais((l) => { const i = l.findIndex((m) => chaveMat(m.codigo) === chaveMat(x.codigo)); if (i >= 0) l[i] = { ...l[i], ...x, codigo: l[i].codigo }; else l.push(x); return l; });
  flash('Material salvo.');
  render();
};
C['mat-excluir'] = (el) => {
  if (!confirm(`Tirar o material ${el.dataset.codigo} do cadastro? As solicitações com esse código ficam sem a conta automática.`)) return;
  rodar(async () => { await Dados.alterarMateriais((l) => l.filter((m) => m.codigo !== el.dataset.codigo)); flash('Material tirado do cadastro.'); render(); });
};
C['mat-editar'] = (el) => {
  const m = materialDe(el.dataset.codigo);
  const f = document.getElementById('form-mat');
  if (!m || !f) return;
  for (const k of ['codigo', 'descricao', 'grupo', 'conta']) f.elements[k].value = m[k] || '';
  f.elements.descricao.focus();
};
function secaoMateriais(q) {
  if (q.mat != null) setTimeout(() => document.getElementById('materiais')?.scrollIntoView(), 30); // depois de buscar, continua aqui
  const todos = Dados.materiais();
  const p = norm(q.mat).split(' ').filter(Boolean);
  const achados = todos.filter((m) => p.every((w) => norm(`${m.codigo} ${m.descricao} ${m.grupo} ${m.conta}`).includes(w)));
  const c = cad();
  const grupos = [...new Set(todos.map((m) => m.grupo).filter(Boolean))].sort();
  return `<section class="card pad sect" id="materiais"><h2>Materiais</h2><p class="muted small" style="margin:6px 0 14px">O código SAP diz o grupo e a conta contábil. ${todos.length} no cadastro.</p>${barraBase('materiais')}
    <form class="filters" data-busca="admin/cadastros" role="search" style="margin:14px 0"><input type="search" name="mat" value="${esc(q.mat || '')}" placeholder="Buscar código, nome, grupo ou conta" aria-label="Buscar material"><button class="btn sm">Buscar</button></form>
    <div class="scroll"><table><thead><tr><th>Código SAP</th><th>Descrição</th><th>Grupo</th><th>Conta contábil</th><th></th></tr></thead><tbody>
    ${achados.slice(0, 15).map((m) => `<tr><td class="num"><b>${esc(m.codigo)}</b></td><td>${esc(m.descricao)}</td><td>${esc(m.grupo || '—')}</td><td class="tiny">${m.conta ? esc(comNome(m.conta, indiceCad().conta.get(m.conta)?.nome || 'fora do cadastro de contas')) : '<span class="falta">sem conta</span>'}</td>
      <td class="n" style="white-space:nowrap"><button type="button" class="link small" data-click="mat-editar" data-codigo="${esc(m.codigo)}">Editar</button> · <button type="button" class="link warn small" data-click="mat-excluir" data-codigo="${esc(m.codigo)}">Tirar</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nenhum material.</td></tr>'}</tbody></table></div>
    ${achados.length > 15 ? `<p class="tiny muted" style="margin-top:8px">Mostrando 15 de ${achados.length}. Use a busca.</p>` : ''}
    <form data-acao="mat-salvar" id="form-mat" class="mat-novo"><input type="text" name="codigo" placeholder="Código SAP" aria-label="Código SAP"><input type="text" name="descricao" placeholder="Descrição" aria-label="Descrição"><input type="text" name="grupo" placeholder="Grupo" aria-label="Grupo" list="grupos-mat"><datalist id="grupos-mat">${grupos.map((g) => `<option value="${esc(g)}"></option>`).join('')}</datalist>
      <select name="conta" aria-label="Conta contábil"><option value="">Conta contábil</option>${opcoes(c.contas, '', (x) => x.codigo, (x) => comNome(x.codigo, x.nome))}</select><button class="btn">Salvar material</button></form></section>`;
}
function secaoSap() {
  const cols = sapColunas();
  const n = Math.max(15, cols.length);
  return `<section class="card pad sect"><h2>Cópia para o SAP</h2><p class="muted small" style="margin:6px 0 18px">Deixe as colunas na mesma ordem da sua tela da ME51N. É assim que o botão “Copiar para o SAP” monta as linhas.</p>
    <form data-acao="sap-layout"><div class="sapcols">${Array.from({ length: n }, (_, i) => `<label><span>${i + 1}ª</span><select name="col" aria-label="Coluna ${i + 1}"><option value="">—</option>${opcoes(Object.keys(SAP_CAMPOS), cols[i], (k) => k, (k) => SAP_CAMPOS[k][0])}</select></label>`).join('')}</div>
      <label class="check small" style="margin-top:14px"><input type="checkbox" name="cabecalho" ${cad().sap_cabecalho ? 'checked' : ''}> Copiar também os nomes das colunas (para colar no Excel)</label><br><button class="btn" style="margin-top:14px">Salvar colunas</button></form></section>`;
}
