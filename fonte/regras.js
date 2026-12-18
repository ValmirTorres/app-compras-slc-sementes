/* Regras de negócio. Tudo é calculado na hora a partir dos dados gravados (status, prazos, urgência).
   Uma solicitação = um item. Várias solicitações podem dividir a mesma RC (item_rc 10, 20, 30…)
   e o mesmo pedido (OC). */
const R = (() => {
  const ETAPAS = [['nova', 'Recebida'], ['em_analise', 'Com o comprador'], ['rc_criada', 'RC criada'],
    ['oc_emitida', 'Pedido emitido'], ['entregue', 'Entregue']];
  const NOME = { ...Object.fromEntries(ETAPAS), aguardando_info: 'Devolvida para ajuste', cancelada: 'Cancelada' };
  const ORDEM = Object.fromEntries(ETAPAS.map(([k], i) => [k, i]));
  const PRIO = dic({ ALTA: 'Alta', MEDIA: 'Média', BAIXA: 'Baixa' });
  const PESO = { ALTA: 0, MEDIA: 1, BAIXA: 2 };
  const RECEB = dic({ total: 'Recebido completo', parcial: 'Recebido parcialmente', defeito: 'Recebido com defeito' });
  const NIVEIS = { atrasada: [0, 'Atrasada'], critica: [1, 'Prazo curto'], apertada: [2, 'Apertada'], ok: [3, 'Com folga'] };
  const PARAM_PADRAO = { sla_rc_dias: 5, sla_pedido_dias: 10, prazo_tipico_ALTA: 10, prazo_tipico_MEDIA: 25, prazo_tipico_BAIXA: 35,
    nota_minima_sem_comentario: 4 };
  const PARAM_NOME = {
    sla_rc_dias: 'Meta para o comprador criar a RC',
    sla_pedido_dias: 'Meta para o Suprimentos emitir o pedido',
    prazo_tipico_ALTA: 'Tempo médio de uma compra de prioridade Alta',
    prazo_tipico_MEDIA: 'Tempo médio de uma compra de prioridade Média',
    prazo_tipico_BAIXA: 'Tempo médio de uma compra de prioridade Baixa',
    nota_minima_sem_comentario: 'Avaliação que pede comentário',
  };
  /** Explicação de cada parâmetro, mostrada em Cadastros. */
  const PARAM_AJUDA = {
    sla_rc_dias: ['dias', 'Dias corridos, contados da abertura da solicitação, para o comprador incluir o item numa RC no SAP. É a base do indicador “RC criada no prazo” do Painel.'],
    sla_pedido_dias: ['dias', 'Dias corridos, contados da criação da RC, para o Suprimentos emitir o pedido. Passou disso, a RC aparece como atrasada na tela “Com Suprimentos”.'],
    prazo_tipico_ALTA: ['dias', 'Quanto tempo, em média, vai da solicitação até a entrega. O formulário avisa quem pede quando a data desejada é mais curta que isso, e a fila do comprador usa esse tempo para ordenar o que é mais urgente.'],
    prazo_tipico_MEDIA: ['dias', 'O mesmo, para prioridade Média.'],
    prazo_tipico_BAIXA: ['dias', 'O mesmo, para prioridade Baixa.'],
    nota_minima_sem_comentario: ['estrelas', 'Notas abaixo deste número precisam de um comentário. Com 4, as notas 1, 2 e 3 pedem que a pessoa explique o que deu errado; 4 e 5 não.'],
  };

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hoje = () => iso(new Date());
  const agora = () => { const d = new Date(); return `${iso(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const dia = (x) => (x ? String(x).slice(0, 10) : null);
  const dias = (a, b) => Math.round((Date.parse(`${dia(b)}T12:00:00`) - Date.parse(`${dia(a)}T12:00:00`)) / 864e5);
  const somar = (d, n) => { const x = new Date(`${dia(d)}T12:00:00`); x.setDate(x.getDate() + n); return iso(x); };

  const param = (cad, k) => Number(cad?.parametros?.[k] ?? PARAM_PADRAO[k]);
  const prazos = (cad) => Object.fromEntries(Object.keys(PESO).map((p) => [p, param(cad, `prazo_tipico_${p}`)]));
  const comprador = (u) => !!u && (u.papel === 'suprimentos' || u.papel === 'admin');

  function etapaItem(s) {
    if (s.cancelada) return 'cancelado';
    if (s.rec === 'total') return 'recebido';
    if (s.oc) return 'oc';
    if (s.rc) return 'rc';
    return 'pendente';
  }
  function etapaBase(s) {
    const e = etapaItem(s);
    if (e === 'cancelado') return 'cancelada';
    if (e === 'recebido') return 'entregue';
    if (e === 'oc') return 'oc_emitida';
    if (e === 'rc') return 'rc_criada';
    return s.resp ? 'em_analise' : 'nova';
  }
  function status(s) {
    const b = etapaBase(s);
    return s.pend && b !== 'entregue' && b !== 'cancelada' ? 'aguardando_info' : b;
  }
  const aberta = (s) => !['entregue', 'cancelada'].includes(status(s));
  const livre = (s) => etapaItem(s) === 'pendente' && !s.pend; // pode entrar numa RC

  function prazo(s) {
    const st = status(s);
    if (st === 'cancelada') return { situacao: 'cancelada', texto: 'Cancelada' };
    if (st === 'entregue') {
      if (!s.data_rec) return { situacao: 'sem_dado', texto: 'Entregue' };
      const a = dias(s.precisa, s.data_rec);
      if (a > 0) return { situacao: 'entregue_atrasada', dias: a, texto: `Entregue ${a} d após o prazo` };
      return { situacao: 'entregue_no_prazo', dias: 0, texto: 'Entregue no prazo' };
    }
    const d = dias(s.precisa, hoje());
    if (d > 0) return { situacao: 'atrasada', dias: d, texto: `${d} d de atraso` };
    if (d === 0) return { situacao: 'vence_logo', dias: 0, texto: 'Vence hoje' };
    if (d >= -5) return { situacao: 'vence_logo', dias: d, texto: `Vence em ${-d} d` };
    return { situacao: 'no_prazo', dias: d, texto: `Faltam ${-d} d` };
  }

  function urgencia(s, pz) {
    const d = dias(hoje(), s.precisa);
    const folga = d - (pz[s.prio] ?? 25);
    const nivel = d < 0 ? 'atrasada' : folga < 0 ? 'critica' : folga <= 7 ? 'apertada' : 'ok';
    const texto = d < 0 ? `${-d} d de atraso` : d === 0 ? 'Vence hoje' : `Faltam ${d} d`;
    return { nivel, dias: d, folga, nome: NIVEIS[nivel][1], texto };
  }
  function ordemUrgencia(pz) {
    const chave = (s) => {
      const u = urgencia(s, pz);
      return [NIVEIS[u.nivel][0], u.nivel === 'atrasada' ? u.dias : u.folga, PESO[s.prio] ?? 9, s.criado];
    };
    return (a, b) => {
      const x = chave(a);
      const y = chave(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
      return 0;
    };
  }

  const precisaJustificar = (s) => ['atrasada', 'entregue_atrasada'].includes(prazo(s).situacao) && !s.atraso_motivo;
  const problema = (s) => !s.cancelada && ['parcial', 'defeito'].includes(s.rec);
  // só pede avaliação de entregas recentes: depois de um mês ninguém lembra mais como foi
  const avaliacaoPendente = (s) => status(s) === 'entregue' && s.nota == null && s.origem !== 'sharepoint'
    && !!s.data_rec && dias(s.data_rec, hoje()) <= 30;
  const valor = (s) => (s.preco != null && !s.cancelada ? Math.round(s.preco * s.qtd * 100) / 100 : null);

  function datas(s) {
    return { nova: dia(s.criado), rc_criada: s.data_rc || null, oc_emitida: s.data_oc || null,
      entregue: etapaBase(s) === 'entregue' ? s.data_rec || null : null };
  }
  function progresso(s) {
    const base = etapaBase(s);
    const atual = ORDEM[base] ?? -1;
    const dt = datas(s);
    return ETAPAS.map(([k, nome], i) => {
      const estado = i < atual || base === 'entregue' ? 'feito' : i === atual ? 'atual' : 'futuro';
      return { k, nome, estado, data: estado !== 'futuro' ? dt[k] : null };
    });
  }
  function proximoPasso(s, nomeResp) {
    return {
      nova: 'O comprador da área vai juntar seu pedido a uma RC no SAP.',
      em_analise: `${nomeResp || 'O comprador'} está montando a RC no SAP.`,
      aguardando_info: s.rc ? 'O comprador pediu uma informação. Responda e reenvie.' : 'O comprador devolveu para você ajustar. Corrija e reenvie.',
      rc_criada: 'RC criada. Agora Suprimentos negocia e emite o pedido de compra.',
      oc_emitida: 'Pedido emitido pelo Suprimentos. Confirme aqui quando chegar.',
      entregue: 'Compra concluída.',
      cancelada: 'Solicitação cancelada.',
    }[status(s)];
  }
  function rcNoSla(cad, s) {
    const sla = param(cad, 'sla_rc_dias');
    if (s.data_rc) return dias(s.criado, s.data_rc) <= sla;
    if (aberta(s) && !s.rc && dias(s.criado, hoje()) > sla) return false;
    return null;
  }
  function medianas(lista) {
    const t = { rc: [], oc: [], entrega: [] };
    for (const s of lista) {
      const d = datas(s);
      if (d.rc_criada) t.rc.push(dias(d.nova, d.rc_criada));
      if (d.rc_criada && d.oc_emitida) t.oc.push(dias(d.rc_criada, d.oc_emitida));
      if (d.oc_emitida && d.entregue) t.entrega.push(dias(d.oc_emitida, d.entregue));
    }
    const med = (v) => { if (!v.length) return null; const o = [...v].sort((a, b) => a - b); const m = o.length >> 1; return Math.round(o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2); };
    return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, [med(v), v.length]]));
  }

  // permissões
  const podeVer = (u, s) => comprador(u) || s.por === u.id;
  function podeEditar(u, s) {
    const st = status(s);
    if (comprador(u)) return !['entregue', 'cancelada'].includes(st);
    // Quem pediu só altera enquanto a linha não tem número de RC: depois disso, ela já está no SAP.
    return s.por === u.id && etapaItem(s) === 'pendente';
  }
  function podeCancelar(u, s) {
    const st = status(s);
    if (comprador(u)) return !['entregue', 'cancelada'].includes(st);
    return s.por === u.id && ['nova', 'em_analise', 'aguardando_info'].includes(st);
  }
  const podeReceber = (u, s) => (comprador(u) || s.por === u.id) && etapaItem(s) === 'oc';
  const podeAvaliar = (u, s) => s.por === u.id && status(s) === 'entregue' && s.nota == null;
  const podeResponder = (u, s) => !!s.pend && (s.por === u.id || comprador(u));
  /** Linha travada para o solicitante: já tem RC e não foi devolvida. */
  const travada = (u, s) => !comprador(u) && etapaItem(s) !== 'pendente' && !(s.pend && etapaItem(s) === 'rc');

  function precisaDeMim(s) {
    if (s.pend && aberta(s)) return 'Ajustar e reenviar';
    if (etapaItem(s) === 'oc' && (['atrasada', 'vence_logo'].includes(prazo(s).situacao) || (s.prev && s.prev <= hoje()))) return 'Confirmar recebimento';
    if (avaliacaoPendente(s)) return 'Avaliar a compra';
    return null;
  }

  return { ETAPAS, NOME, PRIO, PESO, RECEB, NIVEIS, PARAM_PADRAO, PARAM_NOME, PARAM_AJUDA, hoje, agora, dia, dias, somar, param, prazos,
    comprador, etapaItem, etapaBase, status, aberta, livre, prazo, urgencia, ordemUrgencia, precisaJustificar, problema,
    avaliacaoPendente, valor, progresso, proximoPasso, rcNoSla, medianas, podeVer, podeEditar, podeCancelar, podeReceber,
    podeAvaliar, podeResponder, travada, precisaDeMim };
})();
