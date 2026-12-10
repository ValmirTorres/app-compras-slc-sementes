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
const valorMoeda = (v, m) => (m && m !== 'BRL' ? `${m} ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : moeda(v));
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

/** Bloco do Painel: quanto se estimou nas RCs e quanto se pagou nos pedidos. */
function secaoValores(lista) {
  const com = lista.map((s) => [s, difPedido(s)]).filter(([, d]) => d);
  const semPreco = lista.filter((s) => s.oc_valor != null && !difPedido(s)).length;
  if (!com.length) {
    return `<section class="card pad sect"><h2>Estimado na RC x pedido</h2><p class="muted" style="margin-top:12px">Ainda não há pedidos com valor no período.
      Em <a href="#/compras">Compras</a>, use <b>Importar pedidos do SAP</b> com o relatório de pedidos: o app lança o número do pedido e o valor pago em cada solicitação.</p></section>`;
  }
  const est = com.reduce((a, [, d]) => a + d.rc, 0);
  const pago = com.reduce((a, [, d]) => a + d.oc, 0);
  const dif = r2(pago - est);
  const top = (sinal) => com.filter(([, d]) => Math.sign(d.dif) === sinal).sort((a, b) => sinal * (b[1].dif - a[1].dif)).slice(0, 5);
  const lista5 = (itens) => (itens.length ? `<ul class="rank">${itens.map(([s, d]) => `<li><a href="#/s/${s.id}">${esc(s.titulo)}</a><span class="muted tiny">${esc(s.centro)} · ${dataCurta(s.criado)}</span>${chipDif(d)}</li>`).join('')}</ul>` : '<p class="muted small">Nenhum.</p>');
  return `<section class="card pad sect"><h2>Estimado na RC x pedido</h2>
    <p class="muted small" style="margin-top:6px">${plural(com.length, 'item com', 'itens com')} preço estimado e pedido lançado no período${semPreco ? ` · ${semPreco === 1 ? '1 item sem preço estimado ou em outra moeda fica' : `${semPreco} itens sem preço estimado ou em outra moeda ficam`} de fora` : ''}.</p>
    <div class="kpis kpis3" style="margin-top:18px">
      <div class="kpi flat"><div class="l">Estimado nas RCs</div><div class="v sm">${moeda(est)}</div></div>
      <div class="kpi flat"><div class="l">Valor dos pedidos</div><div class="v sm">${moeda(pago)}</div></div>
      <div class="kpi flat"><div class="l">${dif > 0 ? 'Pago acima do estimado' : dif < 0 ? 'Economia sobre o estimado' : 'Diferença'}</div><div class="v sm ${dif > 0 ? 'mais' : dif < 0 ? 'menos' : ''}">${moeda(Math.abs(dif))}</div>
        <div class="s">${est ? `${((Math.abs(dif) / est) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% ${dif > 0 ? 'acima' : 'abaixo'}` : ''}</div></div>
    </div>
    <div class="grid2" style="margin-top:20px"><div><h3>Maiores aumentos</h3>${lista5(top(1))}</div><div><h3>Maiores economias</h3>${lista5(top(-1))}</div></div></section>`;
}

// ------------------------------------------------------------------ solicitante: itens por planilha
const COLS_ITENS = [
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
    const it = { titulo, qtd: Planilha.numero(ix.qtd != null ? r[ix.qtd] : ''), un: unidadeDe(v(r, 'un')), emb: v(r, 'emb').slice(0, 40) || null,
      preco: Planilha.numero(ix.preco != null ? r[ix.preco] : ''), desc: v(r, 'desc') || null, marca: v(r, 'marca').slice(0, 160) || null,
      sap: v(r, 'sap').slice(0, 40) || null, link: urlSegura(v(r, 'link')) };
    if (v(r, 'un') && !it.un) avisos.push(`Linha ${linha}: a unidade “${v(r, 'un')}” não existe no app. Escolha na lista.`);
    if (!(it.qtd > 0)) avisos.push(`Linha ${linha}: quantidade vazia ou inválida.`);
    if (v(r, 'link') && !it.link) avisos.push(`Linha ${linha}: o link foi ignorado (precisa começar com http:// ou https://).`);
    if (it.preco != null && it.preco < 0) it.preco = null;
    itens.push(it);
  });
  if (!itens.length) throw new Error('A planilha não tem nenhum item preenchido abaixo do cabeçalho.');
  if (itens.length > MAX_ITENS_PLANILHA) throw new Error(`São ${itens.length} itens. Importe até ${MAX_ITENS_PLANILHA} por vez.`);
  return { itens, avisos };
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
    caixa.querySelectorAll('[data-item]').forEach((el) => { if (!el.querySelector('[data-titulo]').value.trim()) el.remove(); });
    const base = Date.now() % 100000;
    itens.forEach((it, i) => caixa.insertAdjacentHTML('beforeend', itemForm(base + i, it)));
    form._renumerar();
    form._totais();
    App.sujo = true;
    msg.className = avisos.length ? 'hint aviso-planilha' : 'hint ok-planilha';
    msg.innerHTML = `<b>${plural(itens.length, 'item importado', 'itens importados')}.</b> Cada um vira uma solicitação. Preencha as etapas 2 e 3 e confira os itens antes de enviar.${avisos.length ? `<ul>${avisos.slice(0, 12).map((a) => `<li>${esc(a)}</li>`).join('')}${avisos.length > 12 ? `<li>…e mais ${avisos.length - 12}.</li>` : ''}</ul>` : ''}`;
    caixa.querySelector('[data-item]')?.scrollIntoView({ block: 'start' });
  } catch (e) {
    console.error(e);
    msg.className = 'hint erro-planilha';
    msg.textContent = e.message || String(e);
  }
}

C['modelo-itens'] = () => {
  const un = cad().unidades.filter((u) => u.ativo !== false);
  const contagem = un.find((u) => u.grupo !== 'Embalagem')?.sigla || 'un';
  const embal = un.find((u) => u.grupo === 'Embalagem')?.sigla || 'cx';
  const csv = Planilha.paraCsv([
    COLS_ITENS.map(([, nome]) => nome),
    ['Luva nitrílica tamanho M', '10', embal, '100 un', '32,00', 'Sem pó, azul', 'Supermax', '', ''],
    ['Álcool 70% 1 litro', '12', contagem, '', '9,90', '', '', '', 'https://exemplo.com/produto'],
  ]);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: 'modelo-itens-compras.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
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
  const resumo = { linhas: 0, eliminadas: 0, semRc: 0 };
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
    const g = grupos.get(k) || { ocs: [], qtd: 0, valor: 0, moeda: String(v(r, 'moeda') || 'BRL').trim().toUpperCase() || 'BRL', forn: null, data: null };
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
    mudancas.push({ id: s.id, novo, novoPedido: !s.oc });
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
  <p class="muted small" style="margin-top:16px">Ignoradas: ${plural(p.eliminadas, 'linha eliminada', 'linhas eliminadas')} no SAP e ${plural(p.semRc, 'linha sem RC', 'linhas sem RC')}.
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
  }, 'Relatório de pedidos do SAP');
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
