// ================================================================== importações por planilha
// 1) solicitante: vários itens de uma vez (cada linha vira uma solicitação)
// 2) comprador: relatório de pedidos do SAP, que lança o pedido e o valor efetivamente comprado

// ------------------------------------------------------------------ valores: estimado na RC x pedido
const r2 = (n) => Math.round(n * 100) / 100;
/** Diferença entre o valor do pedido (SAP) e o estimado na solicitação/RC. Só compara em reais. */
function difPedido(s) {
  const rc = R.valor(s);
  const oc = s.oc_valor;
  if (rc == null || oc == null || (s.oc_moeda && s.oc_moeda !== 'BRL')) return null;
  return { rc, oc, dif: r2(oc - rc), pct: rc ? (oc - rc) / rc : null };
}
const valorMoeda = (v, m) => (m && m !== 'BRL' ? `${esc(m)} ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : moeda(v));
function chipDif(d, curto = false) {
  if (!d) return '';
  if (Math.abs(d.dif) < 0.01) return '<span class="dif dif-igual">igual ao estimado</span>';
  const sinal = d.dif > 0 ? '+' : '−';
  const pct = d.pct != null ? ` (${sinal}${(Math.abs(d.pct) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)` : '';
  return `<span class="dif dif-${d.dif > 0 ? 'mais' : 'menos'}" title="Pedido ${moeda(d.oc)} · estimado ${moeda(d.rc)}">${sinal}${moeda(Math.abs(d.dif))}${curto ? '' : pct}</span>`;
}
/** Linha "Pedido" no bloco do item, no detalhe da solicitação. */
function valorPedidoHtml(s) {
  if (s.oc_valor == null) return '';
  const d = difPedido(s);
  const unit = s.oc_qtd ? s.oc_valor / s.oc_qtd : null;
  return `<span class="tiny vped">Pedido <b class="num">${valorMoeda(s.oc_valor, s.oc_moeda)}</b>${unit != null ? ` <span class="muted num">(${valorMoeda(unit, s.oc_moeda)} / ${esc(s.un)}${s.oc_qtd !== s.qtd ? ` · ${numero(s.oc_qtd)} ${esc(s.un)}` : ''})</span>` : ''} ${chipDif(d)}</span>`;
}

/** Valor do pedido em reais (pedidos em outra moeda ficam de fora das somas). */
const pedidoBRL = (s) => (s.oc_valor != null && !s.cancelada && (s.oc_moeda || 'BRL') === 'BRL' ? s.oc_valor : null);
const numerosDe = (txt) => String(txt || '').split('/').map((x) => x.trim()).filter(Boolean);
const somar = (xs) => r2(xs.reduce((a, b) => a + (b || 0), 0));
const pctTxt = (a, b) => (b ? `${((100 * a) / b).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—');
/** R$ 12,3 mil · R$ 1,2 mi: para rótulos de gráfico. */
function moedaCurta(v) {
  const a = Math.abs(v);
  const f = (n, d) => n.toLocaleString('pt-BR', { maximumFractionDigits: d });
  if (a >= 1e6) return `R$ ${f(v / 1e6, 1)} mi`;
  if (a >= 1e4) return `R$ ${f(v / 1e3, 0)} mil`;
  if (a >= 1e3) return `R$ ${f(v / 1e3, 1)} mil`;
  return `R$ ${f(v, 0)}`;
}

/** Números do período: quantas solicitações, RCs e pedidos, e quanto dinheiro passou por cada etapa. */
function totaisPainel(lista) {
  const validas = lista.filter((s) => !s.cancelada);
  const comRc = validas.filter((s) => s.rc);
  const comOc = validas.filter((s) => s.oc);
  const entregues = validas.filter((s) => R.status(s) === 'entregue');
  const rcs = new Set(comRc.flatMap((s) => numerosDe(s.rc)));
  const ocs = new Set(comOc.flatMap((s) => numerosDe(s.oc)));
  const est = (xs) => somar(xs.map(R.valor));
  const ped = (xs) => somar(xs.map(pedidoBRL));
  const comp = validas.map((s) => difPedido(s)).filter(Boolean);
  return {
    total: lista.length, canceladas: lista.length - validas.length, andamento: lista.filter(R.aberta).length,
    validas, comRc, comOc, entregues, rcs: rcs.size, ocs: ocs.size,
    semPreco: validas.filter((s) => R.valor(s) == null).length,
    outraMoeda: comOc.filter((s) => s.oc_valor != null && (s.oc_moeda || 'BRL') !== 'BRL').length,
    semValorOc: comOc.filter((s) => s.oc_valor == null).length,
    est, ped,
    comp: { n: comp.length, est: somar(comp.map((d) => d.rc)), ped: somar(comp.map((d) => d.oc)) },
  };
}

function secaoTotais(T) {
  const dif = r2(T.comp.ped - T.comp.est);
  const exec = T.ped(T.comOc);
  const caixa = (l, v, s, cls = '', box = '') => `<div class="card kpi ${box}"><div class="l">${l}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;
  const etapas = [
    ['Solicitado', 'todas as solicitações não canceladas', T.validas, false],
    ['Em RC', 'já incluídas numa requisição no SAP', T.comRc, false],
    ['Com pedido (OC)', 'o comprador já emitiu o pedido', T.comOc, true],
    ['Recebido', 'confirmado por quem pediu', T.entregues, true],
  ].map(([n, d, xs, ex]) => ({ n, d, qtd: xs.length, est: T.est(xs), ped: ex ? T.ped(xs) : 0, ex,
    semEst: ex ? T.ped(xs.filter((s) => R.valor(s) == null)) : 0 }));
  const maxV = Math.max(1, ...etapas.map((e) => Math.max(e.est, e.ped)));
  const barra = (v, cls) => `<span class="b ${cls}"><i style="width:${((100 * v) / maxV).toFixed(1)}%"></i></span>`;
  return `<section class="sect" data-ind><h2 class="sr">Números do período</h2>
  <div class="kpis">
    ${caixa('Solicitações', T.total, `${T.andamento} em andamento · ${plural(T.canceladas, 'cancelada', 'canceladas')}`)}
    ${caixa('RCs criadas', T.rcs, `${plural(T.comRc.length, 'item', 'itens')} em requisição`)}
    ${caixa('Pedidos (OC) emitidos', T.ocs, `${plural(T.comOc.length, 'item', 'itens')} com pedido`)}
    ${caixa('Entregues', T.entregues.length, `${pctTxt(T.entregues.length, T.validas.length)} das solicitações`)}
  </div>
  <div class="kpis" style="margin-top:20px">
    ${caixa('Valor solicitado', moeda(T.est(T.validas)), `estimado por quem pediu${T.semPreco ? ` · ${plural(T.semPreco, 'item sem preço', 'itens sem preço')}` : ''}`, 'sm')}
    ${caixa('Valor executado', moeda(exec), `soma dos pedidos emitidos${T.semValorOc ? ` · ${plural(T.semValorOc, 'pedido sem valor', 'pedidos sem valor')}` : ''}${T.outraMoeda ? ` · ${T.outraMoeda} em outra moeda` : ''}`, 'sm', 'hero')}
    ${caixa(dif > 0 ? 'Executado acima do solicitado' : dif < 0 ? 'Economia sobre o solicitado' : 'Solicitado x executado', T.comp.n ? `${dif > 0 ? '+' : dif < 0 ? '−' : ''}${moeda(Math.abs(dif))}` : '—',
      T.comp.n ? `${pctTxt(Math.abs(dif), T.comp.est)} ${dif >= 0 ? 'acima' : 'abaixo'} · em ${plural(T.comp.n, 'item', 'itens')} com os dois valores` : 'nenhum item com estimado e pedido', `sm ${dif > 0 ? 'mais' : dif < 0 ? 'menos' : ''}`)}
    ${caixa('Valor já entregue', moeda(T.ped(T.entregues)), 'valor dos pedidos já recebidos', 'sm')}
  </div>
  <section class="card pad" style="margin-top:20px"><h2>Do pedido à entrega</h2>
    <p class="muted small" style="margin-top:6px">Quantos itens chegaram a cada etapa e quanto dinheiro eles representam. <b>Solicitado</b> é o preço estimado por quem pediu; <b>executado</b> é o valor do pedido (OC), lançado à mão ou pelo relatório do SAP. Itens sem preço estimado entram no executado, mas não no solicitado; por isso a diferença justa é a do quadro acima, que compara só itens com os dois valores.</p>
    <div class="scroll"><table class="funil"><thead><tr><th>Etapa</th><th class="n">Itens</th><th class="n">Solicitado</th><th class="n">Executado</th><th class="vis" aria-hidden="true"></th></tr></thead><tbody>
    ${etapas.map((e) => `<tr><td><b>${e.n}</b><div class="tiny muted">${e.d}</div></td><td class="n">${e.qtd}</td><td class="n">${moeda(e.est)}</td><td class="n">${e.ex ? moeda(e.ped) : '<span class="muted">ainda sem pedido</span>'}${e.semEst ? `<div class="tiny muted">${moeda(e.semEst)} de itens sem preço estimado</div>` : ''}</td>
      <td class="vis" aria-hidden="true">${barra(e.est, 'est')}${e.ex ? barra(e.ped, 'ped') : ''}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="flowleg"><div><i class="lg-est"></i><b>Solicitado</b></div><div><i class="lg-ped"></i><b>Executado</b></div></div>
  </section></section>`;
}

/** Valor dos pedidos por mês de emissão e os fornecedores que mais receberam. */
function secaoMovimentado(T) {
  const meses = dic();
  const forn = dic(); // a chave é texto digitado: um fornecedor “__proto__” não pode alterar os objetos do app
  for (const s of T.comOc) {
    const v = pedidoBRL(s);
    if (v == null) continue;
    if (s.data_oc) { const m = s.data_oc.slice(0, 7); meses[m] = (meses[m] || 0) + v; }
    const f = (s.forn || 'Sem fornecedor').trim();
    const x = (forn[f] ||= { v: 0, n: 0 });
    x.v += v; x.n++;
  }
  const porMes = Object.entries(meses).sort().slice(-12);
  const top = Object.entries(forn).sort((a, b) => b[1].v - a[1].v).slice(0, 6);
  const vazio = '<p class="muted" style="margin-top:16px">Ainda não há pedidos com valor no período. Lance o valor no pedido ou use <b>Importar pedidos do SAP</b>, em <a href="#/compras">Compras</a>.</p>';
  return `<div class="grid2 sect">
    <section class="card pad"><h2>Valor executado por mês</h2><p class="muted small" style="margin-top:6px">Soma dos pedidos, em reais, pelo mês em que foram emitidos.</p>
      ${porMes.length ? mesesCols(porMes, 'Valor dos pedidos por mês', true) : vazio}</section>
    <section class="card pad"><h2 style="margin-bottom:20px">Fornecedores com mais valor</h2>
      ${top.length ? `<div class="bars">${top.map(([n, x]) => `<div class="bar"><span title="${esc(n)}">${esc(n)}<span class="tiny muted"> · ${plural(x.n, 'item', 'itens')}</span></span><span class="b"><i style="width:${((100 * x.v) / top[0][1].v).toFixed(1)}%"></i></span><span class="v">${moedaCurta(x.v)}</span></div>`).join('')}</div>` : vazio}</section>
  </div>`;
}

/** Itens em que o pedido mais se afastou do estimado. */
function secaoValores(lista) {
  const com = lista.map((s) => [s, difPedido(s)]).filter(([, d]) => d);
  if (!com.length) return '';
  const top = (sinal) => com.filter(([, d]) => Math.sign(d.dif) === sinal).sort((a, b) => sinal * (b[1].dif - a[1].dif)).slice(0, 5);
  const lista5 = (itens) => (itens.length ? `<ul class="rank">${itens.map(([s, d]) => `<li><a href="#/s/${s.id}">${esc(s.titulo)}</a><span class="muted tiny">${esc(s.centro)} · pedido ${esc(s.oc)}</span>${chipDif(d)}</li>`).join('')}</ul>` : '<p class="muted small">Nenhum.</p>');
  return `<section class="card pad sect"><h2>Solicitado x executado, item a item</h2>
    <p class="muted small" style="margin-top:6px">Onde o valor do pedido mais se afastou do preço estimado na solicitação.</p>
    <div class="grid2" style="margin-top:12px"><div><h3>Maiores aumentos</h3>${lista5(top(1))}</div><div><h3>Maiores economias</h3>${lista5(top(-1))}</div></div></section>`;
}

// ------------------------------------------------------------------ solicitante: itens por planilha
const COLS_ITENS = [
  ['grupo', 'Grupo de material', ['grupo de material', 'grupo de mercadorias', 'grupo']],
  ['titulo', 'Item (o que precisa)', ['item o que precisa', 'item', 'o que precisa', 'descricao do item', 'descricao', 'produto']],
  ['qtd', 'Quantidade', ['quantidade', 'qtd', 'qtde', 'quant']],
  ['un', 'Unidade', ['unidade', 'un', 'um', 'unid']],
  ['emb', 'Conteúdo da embalagem (se for caixa, pacote...)', ['conteudo da embalagem', 'embalagem', 'conteudo']],
  ['preco', 'Preço unitário estimado (R$)', ['preco unitario estimado', 'preco unitario', 'preco', 'valor unitario', 'valor']],
  ['desc', 'Especificação', ['especificacao', 'detalhes', 'observacao', 'observacoes', 'obs']],
  ['marca', 'Marca e modelo', ['marca e modelo', 'marca', 'modelo']],
  ['sap', 'Código SAP', ['codigo sap', 'codigo do material', 'material', 'codigo', 'sap']],
  ['link', 'Link de referência', ['link de referencia', 'link', 'url']],
];
const MAX_ITENS_PLANILHA = 100;

function mapearColunas(cab, defs) {
  const n = cab.map(norm);
  const ix = {};
  const usadas = new Set();
  for (const modo of ['igual', 'comeca']) {
    for (const [campo, , nomes] of defs) {
      if (ix[campo] != null) continue;
      for (const nome of nomes) {
        const i = n.findIndex((x, j) => !usadas.has(j) && (modo === 'igual' ? x === nome : x.startsWith(nome)));
        if (i >= 0) { ix[campo] = i; usadas.add(i); break; }
      }
    }
  }
  return ix;
}

function unidadeDe(v) {
  const t = norm(v);
  if (!t) return null;
  const un = cad().unidades.filter((u) => u.ativo !== false);
  return (un.find((u) => norm(u.sigla) === t) || un.find((u) => norm(u.nome) === t)
    || un.find((u) => norm(u.nome).startsWith(t) || t.startsWith(norm(u.nome))))?.sigla || null;
}

function lerItensPlanilha(linhas) {
  const i0 = linhas.slice(0, 15).findIndex((r) => { const ix = mapearColunas(r, COLS_ITENS); return ix.titulo != null && ix.qtd != null; });
  if (i0 < 0) throw new Error('Não achei as colunas “Item” e “Quantidade”. Baixe o modelo e preencha nele.');
  const ix = mapearColunas(linhas[i0], COLS_ITENS);
  const v = (r, k) => (ix[k] != null ? String(r[ix[k]] ?? '').trim() : '');
  const itens = [];
  const avisos = [];
  linhas.slice(i0 + 1).forEach((r, j) => {
    const titulo = v(r, 'titulo').slice(0, 160);
    if (!titulo) return;
    const linha = i0 + j + 2;
    const it = { linha, grupo: v(r, 'grupo').slice(0, 60) || null, titulo, qtd: Planilha.numero(ix.qtd != null ? r[ix.qtd] : ''), un: unidadeDe(v(r, 'un')), emb: v(r, 'emb').slice(0, 40) || null,
      preco: Planilha.numero(ix.preco != null ? r[ix.preco] : ''), desc: v(r, 'desc') || null, marca: v(r, 'marca').slice(0, 160) || null,
      sap: v(r, 'sap').slice(0, 40) || null, link: urlSegura(v(r, 'link')) };
    if (v(r, 'un') && !it.un) avisos.push(`Linha ${linha}: a unidade “${v(r, 'un')}” não existe no app. Escolha na lista.`);
    if (!(it.qtd > 0) || it.qtd > LIMITE.qtd) { avisos.push(`Linha ${linha}: quantidade vazia ou inválida.`); it.qtd = null; }
    if (v(r, 'link') && !it.link) avisos.push(`Linha ${linha}: o link foi ignorado (precisa começar com http:// ou https://).`);
    if (it.preco != null && !(it.preco >= 0 && it.preco <= LIMITE.preco)) { avisos.push(`Linha ${linha}: preço inválido, deixado em branco.`); it.preco = null; }
    itens.push(it);
  });
  if (!itens.length) throw new Error('A planilha não tem nenhum item preenchido abaixo do cabeçalho.');
  if (itens.length > MAX_ITENS_PLANILHA) throw new Error(`São ${itens.length} itens. Importe até ${MAX_ITENS_PLANILHA} por vez.`);
  return { itens, avisos };
}

/** Cada planilha leva um grupo de material só. O código SAP manda; sem código (ou fora do cadastro), vale a coluna.
 *  Devolve o grupo ou interrompe a importação dizendo em que linhas está o problema. */
function conferirGrupo(itens, jaNoFormulario) {
  const conhecidos = new Map(Dados.materiais().filter((m) => m.grupo).map((m) => [norm(m.grupo), m.grupo]));
  const linhas = (xs) => { const l = xs.map((x) => x.linha); return `${l.length === 1 ? 'linha' : 'linhas'} ${l.slice(0, 15).join(', ')}${l.length > 15 ? ` e mais ${l.length - 15}` : ''}`; };
  const falhar = (msg, lista = []) => { throw Object.assign(new Error(msg), { lista }); };
  const choque = itens.filter((x) => { const g = materialDe(x.sap)?.grupo; return g && x.grupo && norm(g) !== norm(x.grupo); });
  if (choque.length) falhar('A planilha não foi importada: o grupo escrito não é o do código SAP.', choque.slice(0, 12).map((x) => `Linha ${x.linha}: ${x.titulo} está como “${x.grupo}”, mas o código ${x.sap} é de “${materialDe(x.sap).grupo}”.`));
  for (const x of itens) x.grupo = materialDe(x.sap)?.grupo || (x.grupo && (conhecidos.get(norm(x.grupo)) || x.grupo));
  const sem = itens.filter((x) => !x.grupo);
  if (sem.length) falhar(`A planilha não foi importada: falta o grupo de material (${linhas(sem)}). Preencha a coluna “Grupo de material” ou o código SAP.`);
  const fora = conhecidos.size ? itens.filter((x) => !conhecidos.has(norm(x.grupo))) : [];
  if (fora.length) falhar(`A planilha não foi importada: grupo que não existe no cadastro (${linhas(fora)}).`, [`Grupos aceitos: ${[...conhecidos.values()].sort().join(', ')}.`]);
  const g = new Map();
  for (const x of itens) g.set(norm(x.grupo), [...(g.get(norm(x.grupo)) || []), x]);
  if (g.size > 1) falhar(`A planilha não foi importada: ela mistura ${g.size} grupos de material. Faça uma planilha para cada grupo.`, [...g.values()].map((xs) => `${xs[0].grupo}: ${linhas(xs)}`));
  const grupo = itens[0].grupo;
  const outro = jaNoFormulario.find((x) => x && norm(x) !== norm(grupo));
  if (outro) falhar(`A planilha não foi importada: esta solicitação já tem itens de “${outro}”, e a planilha é de “${grupo}”. Envie primeiro a que está aberta.`);
  return grupo;
}

async function importarItens(arquivo) {
  const form = document.getElementById('form-sol');
  const msg = form?.querySelector('[data-msg-planilha]');
  if (!form || !msg) return;
  msg.className = 'hint';
  msg.textContent = 'Lendo a planilha…';
  try {
    const { itens, avisos } = lerItensPlanilha(await Planilha.ler(arquivo));
    const caixa = document.getElementById('itens');
    const cheios = [...caixa.querySelectorAll('[data-item]')].filter((el) => el.querySelector('[data-titulo]').value.trim());
    const grupo = conferirGrupo(itens, cheios.map((el) => materialDe(el.querySelector('[name$="-sap"]').value)?.grupo || el.querySelector('[data-grupo]').value));
    caixa.querySelectorAll('[data-item]').forEach((el) => { if (!el.querySelector('[data-titulo]').value.trim()) el.remove(); });
    const base = Date.now() % 100000;
    itens.forEach((it, i) => caixa.insertAdjacentHTML('beforeend', itemForm(base + i, it)));
    form._renumerar();
    form._totais();
    App.sujo = true;
    msg.className = avisos.length ? 'hint aviso-planilha' : 'hint ok-planilha';
    msg.innerHTML = `<b>${plural(itens.length, 'item importado', 'itens importados')} do grupo ${esc(grupo)}.</b> Cada um vira uma solicitação. Preencha as etapas 2 e 3 e confira os itens antes de enviar.${avisos.length ? `<ul>${avisos.slice(0, 12).map((a) => `<li>${esc(a)}</li>`).join('')}${avisos.length > 12 ? `<li>…e mais ${avisos.length - 12}.</li>` : ''}</ul>` : ''}`;
    caixa.querySelector('[data-item]')?.scrollIntoView({ block: 'start' });
  } catch (e) {
    console.error(e);
    msg.className = 'hint erro-planilha';
    msg.innerHTML = `<b>${esc(e.message || String(e))}</b>${e.lista?.length ? `<ul>${e.lista.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
  }
}

C['modelo-itens'] = () => {
  const un = cad().unidades.filter((u) => u.ativo !== false);
  const contagem = un.find((u) => u.grupo !== 'Embalagem')?.sigla || 'un';
  const embal = un.find((u) => u.grupo === 'Embalagem')?.sigla || 'cx';
  const grupos = [...new Set(Dados.materiais().map((m) => m.grupo).filter(Boolean))].sort();
  const g = grupos.find((x) => /epi/i.test(x)) || grupos[0] || 'EPI';
  baixarArquivo(Planilha.paraXlsx([['Itens', [
    COLS_ITENS.map(([, nome]) => nome),
    [g, 'Luva nitrílica tamanho M', 10, embal, '100 un', 32, 'Sem pó, azul', 'Supermax', '', ''],
    [g, 'Óculos de proteção', 12, contagem, '', 9.9, '', '', '', 'https://exemplo.com/produto'],
  ]], ['Grupos', [['Um grupo por planilha'], ...grupos.map((x) => [x])]]]), 'modelo-itens-compras.xlsx');
};

// ------------------------------------------------------------------ comprador: relatório de pedidos do SAP
const COLS_SAP = [
  ['oc', 'Documento de compras', ['documento de compras', 'pedido', 'documento compras']],
  ['item', 'Item', ['item']],
  ['rc', 'Requisição de compra', ['requisicao de compra', 'requisicao', 'rc']],
  ['irc', 'Item RC', ['item rc', 'item da requisicao', 'item requisicao']],
  ['forn', 'Fornecedor', ['fornecedor centro fornecedor', 'fornecedor']],
  ['data', 'Data do documento', ['data do documento', 'data documento']],
  ['elim', 'Código de eliminação', ['codigo de eliminacao']],
  ['qtd', 'Qtd.pedido', ['qtd pedido', 'quantidade do pedido', 'quantidade pedido']],
  ['preco', 'Preço líquido', ['preco liquido']],
  ['moeda', 'Moeda', ['moeda']],
  ['por', 'Unidade preço', ['unidade preco', 'por']],
];

function lerRelatorioSap(linhas) {
  const i0 = linhas.slice(0, 15).findIndex((r) => { const ix = mapearColunas(r, COLS_SAP); return ix.oc != null && ix.rc != null && ix.irc != null; });
  if (i0 < 0) throw new Error('Não reconheci o relatório. Ele precisa das colunas “Documento de compras”, “Requisição de compra” e “Item RC”, como na lista de pedidos do SAP (ME2N).');
  const ix = mapearColunas(linhas[i0], COLS_SAP);
  for (const k of ['qtd', 'preco']) if (ix[k] == null) throw new Error(`Falta a coluna “${COLS_SAP.find((c) => c[0] === k)[1]}” no relatório.`);
  const v = (r, k) => (ix[k] != null ? r[ix[k]] : '');
  const grupos = new Map();
  const vistos = new Set();
  const resumo = { linhas: 0, eliminadas: 0, semRc: 0, invalidas: 0 };
  for (const r of linhas.slice(i0 + 1)) {
    const oc = digitos(v(r, 'oc'));
    if (!oc) continue;
    resumo.linhas++;
    if (String(v(r, 'elim') ?? '').trim()) { resumo.eliminadas++; continue; }
    const rc = digitos(v(r, 'rc')).replace(/^0+/, '');
    if (!rc) { resumo.semRc++; continue; }
    const chaveOc = `${oc}|${Number(digitos(v(r, 'item')))}`;
    if (vistos.has(chaveOc)) continue; // divisões de remessa repetem o item do pedido
    vistos.add(chaveOc);
    const k = `${rc}|${Number(digitos(v(r, 'irc')))}`;
    const qtd = Planilha.numero(v(r, 'qtd')) || 0;
    const por = Planilha.numero(v(r, 'por')) || 1;
    const preco = Planilha.numero(v(r, 'preco')) || 0;
    // devolução, estorno ou valor absurdo: não entra na conta (fica contado como linha inválida)
    if (qtd < 0 || preco < 0 || por <= 0 || (qtd * preco) / por > LIMITE.pedido) { resumo.invalidas++; vistos.delete(chaveOc); continue; }
    const moedaLin = String(v(r, 'moeda') || 'BRL').trim().toUpperCase() || 'BRL';
    if (!Higiene.MOEDA.test(moedaLin)) { resumo.invalidas++; vistos.delete(chaveOc); continue; }
    const g = grupos.get(k) || { ocs: [], qtd: 0, valor: 0, moeda: moedaLin, forn: null, data: null };
    if (!g.ocs.includes(oc)) g.ocs.push(oc);
    g.qtd += qtd;
    g.valor += (qtd * preco) / por;
    g.forn ||= String(v(r, 'forn') || '').replace(/^\s*\d+\s+/, '').trim() || null;
    const d = Planilha.data(v(r, 'data'));
    if (d && (!g.data || d < g.data)) g.data = d;
    grupos.set(k, g);
  }
  if (!grupos.size) throw new Error('O relatório não tem nenhum pedido ligado a uma RC.');
  return { grupos, resumo };
}

function planoSap({ grupos, resumo }, arquivo) {
  const mudancas = [];
  const achados = new Set();
  let iguais = 0;
  for (const s of Dados.todas()) {
    if (!s.rc || s.cancelada) continue;
    const k = `${String(s.rc).replace(/^0+/, '')}|${Number(s.item_rc)}`;
    const g = grupos.get(k);
    if (!g) continue;
    achados.add(k);
    const novo = { oc: g.ocs.join(' / '), data_oc: s.data_oc || g.data || R.hoje(), forn: g.forn || s.forn || null,
      oc_qtd: Math.round(g.qtd * 1000) / 1000, oc_valor: r2(g.valor), oc_moeda: g.moeda };
    if (Object.keys(novo).every((x) => String(s[x] ?? '') === String(novo[x] ?? ''))) { iguais++; continue; }
    mudancas.push({ id: s.id, novo, novoPedido: !s.oc, rc: s.rc, item_rc: s.item_rc });
  }
  return { arquivo, ...resumo, itensRelatorio: grupos.size, foraDoApp: grupos.size - achados.size, iguais, mudancas };
}

PAGINAS['importar-sap'] = () => {
  if (!comprador()) return PAGINAS.minhas([], {});
  const p = App.importacao;
  if (!p) return `<a class="back" href="#/compras">← Compras</a><div class="card empty"><h2>Nenhum relatório carregado</h2><p>Em Compras, use “Importar pedidos do SAP”.</p></div>`;
  const linhas = p.mudancas.slice(0, 300).map((m) => {
    const s = Dados.sol(m.id);
    if (!s) return '';
    const d = difPedido({ ...s, ...m.novo });
    return `<tr><td><a href="#/s/${s.id}">${esc(s.titulo)}</a><div class="tiny muted">${esc(nomeDe(s.por))} · ${esc(s.centro)}</div></td>
      <td class="num tiny">RC ${esc(s.rc)} · item ${esc(s.item_rc)}</td>
      <td class="num tiny">${m.novoPedido ? '<span class="tag t-mont" style="margin:0 0 4px">novo</span><br>' : ''}${esc(m.novo.oc)}</td>
      <td class="tiny">${esc(m.novo.forn || '—')}</td>
      <td class="n num">${R.valor(s) != null ? moeda(R.valor(s)) : '—'}</td>
      <td class="n num">${valorMoeda(m.novo.oc_valor, m.novo.oc_moeda)}</td>
      <td class="n">${chipDif(d) || '<span class="tiny muted">—</span>'}</td></tr>`;
  }).join('');
  const novos = p.mudancas.filter((m) => m.novoPedido).length;
  return `<a class="back" href="#/compras">← Compras</a>
  <div class="head"><div><h1>Importar pedidos do SAP</h1><p class="muted">${esc(p.arquivo)} · ${p.linhas} linhas lidas</p></div></div>
  <section class="card pad sect"><div class="kpis kpis3">
    <div class="kpi flat"><div class="l">Solicitações a atualizar</div><div class="v sm">${p.mudancas.length}</div><div class="s">${novos} com pedido novo, ${p.mudancas.length - novos} com valor ou fornecedor atualizado</div></div>
    <div class="kpi flat"><div class="l">Já estavam em dia</div><div class="v sm">${p.iguais}</div><div class="s">nada muda nelas</div></div>
    <div class="kpi flat"><div class="l">Fora do app</div><div class="v sm">${p.foraDoApp}</div><div class="s">itens de RC do relatório sem solicitação aqui (outras áreas ou antigos)</div></div>
  </div>
  <p class="muted small" style="margin-top:16px">Ignoradas: ${plural(p.eliminadas, 'linha eliminada', 'linhas eliminadas')} no SAP, ${plural(p.semRc, 'linha sem RC', 'linhas sem RC')}${p.invalidas ? ` e ${plural(p.invalidas, 'linha com quantidade ou preço inválido (devolução, estorno ou valor absurdo)', 'linhas com quantidade ou preço inválido (devolução, estorno ou valor absurdo)')}` : ''}.
    O app liga cada linha à solicitação pelo número da RC e do item da RC. Preços “por 1.000” ou “por 50” já são convertidos para a unidade.</p></section>
  ${p.mudancas.length ? `<section class="card sect"><div class="scroll"><table><thead><tr><th>Solicitação</th><th>RC</th><th>Pedido</th><th>Fornecedor</th><th class="n">Estimado</th><th class="n">Pedido</th><th class="n">Diferença</th></tr></thead>
    <tbody>${linhas}</tbody></table></div>${p.mudancas.length > 300 ? `<p class="muted small pad">Mostrando 300 de ${p.mudancas.length}.</p>` : ''}</section>
    <div class="formbar"><span class="muted small">Cada solicitação ganha um registro no histórico. Itens com pedido passam para “Entrega”.</span>
      <span style="display:flex;gap:10px"><a class="btn" href="#/compras">Cancelar</a><button class="btn pri" data-click="aplicar-sap">Atualizar ${plural(p.mudancas.length, 'solicitação', 'solicitações')}</button></span></div>`
    : '<div class="card empty"><h2>Nada para atualizar</h2><p>As solicitações com RC deste relatório já estão em dia.</p></div>'}`;
};

C['aplicar-sap'] = (el) => rodar(async () => {
  const p = App.importacao;
  if (!p?.mudancas.length) return;
  const porId = new Map(p.mudancas.map((m) => [m.id, m]));
  await Dados.alterarVarias([...porId.keys()], (s) => {
    const m = porId.get(s.id);
    if (!m) return;
    const antes = s.oc;
    Object.assign(s, m.novo);
    const d = difPedido(s);
    reg(s, `${antes ? `Pedido ${m.novo.oc} atualizado` : `Pedido (OC) ${m.novo.oc} lançado`} pelo relatório do SAP: ${valorMoeda(m.novo.oc_valor, m.novo.oc_moeda)}${m.novo.forn ? `, ${m.novo.forn}` : ''}${d ? `. Estimado na RC: ${moeda(d.rc)}` : ''}.`);
  }, (s) => { const m = porId.get(s.id); return !s.cancelada && s.rc === m?.rc && s.item_rc === m?.item_rc; });
  const n = p.mudancas.length;
  App.importacao = null;
  flash(`${plural(n, 'solicitação atualizada', 'solicitações atualizadas')} pelo relatório do SAP.`);
  ir(link('/compras', { aba: 'entrega' }));
}, el.closest('.formbar'));

// ------------------------------------------------------------------ arquivos escolhidos
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.matches('[data-planilha-itens]') && el.files?.[0]) {
    const f = el.files[0];
    el.value = '';
    importarItens(f);
  }
  if (el.matches('[data-relatorio-sap]') && el.files?.[0]) {
    const f = el.files[0];
    el.value = '';
    const rotulo = el.closest('label');
    if (rotulo) rotulo.classList.add('lendo');
    rodar(async () => {
      try {
        App.importacao = planoSap(lerRelatorioSap(await Planilha.ler(f)), f.name);
        ir('#/importar-sap');
      } finally { rotulo?.classList.remove('lendo'); }
    });
  }
});
