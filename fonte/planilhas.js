/* Leitura de planilhas no navegador, sem bibliotecas: .xlsx (zip + XML) e .csv (Excel em português usa ";").
   Nada sai do computador: o arquivo é lido aqui e só o resultado vai para os dados cifrados. */
const Planilha = (() => {
  const td = new TextDecoder();

  // Uma planilha pequena pode ser montada para virar gigabytes ou bilhões de linhas e travar o navegador.
  const MAX = { aberto: 100 * 1024 * 1024, linhas: 100000, colunas: 500 };
  const inflar = (u8) => Cripto.fluxo(u8, new DecompressionStream('deflate-raw'), MAX.aberto);

  /** Abre um .zip e devolve uma função que lê um arquivo de dentro dele como texto. */
  function zip(buf) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    let fim = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
    }
    if (fim < 0) throw new Error('Não consegui abrir a planilha (.xlsx inválido).');
    const n = dv.getUint16(fim + 10, true);
    let p = dv.getUint32(fim + 16, true);
    const arquivos = dic();
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const metodo = dv.getUint16(p + 10, true);
      const tam = dv.getUint32(p + 20, true);
      const ln = dv.getUint16(p + 28, true);
      const le = dv.getUint16(p + 30, true);
      const lc = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      arquivos[td.decode(u8.subarray(p + 46, p + 46 + ln))] = { metodo, tam, off };
      p += 46 + ln + le + lc;
    }
    return async (nome) => {
      const a = arquivos[nome];
      if (!a) return null;
      const ini = a.off + 30 + dv.getUint16(a.off + 26, true) + dv.getUint16(a.off + 28, true);
      const dados = u8.subarray(ini, ini + a.tam);
      if (a.metodo === 0) return td.decode(dados);
      if (a.metodo === 8) return td.decode(await inflar(dados));
      throw new Error('Planilha compactada de um jeito que o app não lê. Salve de novo como .xlsx.');
    };
  }

  const coluna = (ref) => {
    let n = 0;
    for (const ch of ref.replace(/[^A-Z]/g, '')) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
  };
  const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
  const textos = (el) => [...el.getElementsByTagName('t')].map((t) => t.textContent).join('');

  async function xlsx(buf) {
    const ler = zip(buf);
    const ss = await ler('xl/sharedStrings.xml');
    const strings = ss ? [...xml(ss).getElementsByTagName('si')].map(textos) : [];
    // primeira aba, pelo caminho que o próprio arquivo indica
    let caminho = 'xl/worksheets/sheet1.xml';
    const wb = await ler('xl/workbook.xml');
    const rels = await ler('xl/_rels/workbook.xml.rels');
    if (wb && rels) {
      const aba = xml(wb).getElementsByTagName('sheet')[0];
      const rid = aba?.getAttribute('r:id');
      const r = [...xml(rels).getElementsByTagName('Relationship')].find((x) => x.getAttribute('Id') === rid);
      const alvo = r?.getAttribute('Target');
      if (alvo) caminho = alvo.startsWith('/') ? alvo.slice(1) : `xl/${alvo.replace(/^\.\//, '')}`;
    }
    const folha = await ler(caminho);
    if (!folha) throw new Error('Não achei a primeira aba da planilha.');
    const linhas = [];
    for (const row of xml(folha).getElementsByTagName('row')) {
      const r = [];
      let i = 0;
      for (const c of row.getElementsByTagName('c')) {
        const ref = c.getAttribute('r');
        if (ref) i = coluna(ref);
        if (!(i >= 0 && i < MAX.colunas)) break;
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0]?.textContent;
        let val = '';
        if (t === 's') val = strings[+v] ?? '';
        else if (t === 'inlineStr') val = textos(c);
        else if (t === 'str' || t === 'e') val = v ?? '';
        else if (t === 'b') val = v === '1';
        else if (v != null && v !== '') val = Number(v);
        r[i++] = val;
      }
      const num = +row.getAttribute('r');
      const pos = num ? num - 1 : linhas.length;
      if (!(pos >= 0 && pos < MAX.linhas)) throw new Error(`A planilha passa de ${MAX.linhas.toLocaleString('pt-BR')} linhas. Divida em partes.`);
      linhas[pos] = r;
    }
    return Array.from(linhas, (r) => Array.from(r || [], (x) => x ?? ''));
  }

  function csv(texto) {
    texto = texto.replace(/^﻿/, '');
    const primeira = texto.split(/\r?\n/, 1)[0];
    const sep = [';', '\t', ','].map((s) => [s, primeira.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
    const linhas = [];
    let r = [];
    let campo = '';
    let aspas = false;
    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (aspas) {
        if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch;
      } else if (ch === '"') aspas = true;
      else if (ch === sep) { r.push(campo); campo = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && texto[i + 1] === '\n') i++;
        r.push(campo); linhas.push(r); r = []; campo = '';
      } else campo += ch;
    }
    if (campo || r.length) { r.push(campo); linhas.push(r); }
    return linhas;
  }

  const decodificar = (u8) => {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { return new TextDecoder('windows-1252').decode(u8); }
  };

  /** Lê a primeira aba de um .xlsx ou um .csv e devolve linhas (listas de células). */
  async function ler(arquivo) {
    if (arquivo.size > 25 * 1024 * 1024) throw new Error('Planilha grande demais (máximo 25 MB).');
    const buf = await arquivo.arrayBuffer();
    const u8 = new Uint8Array(buf);
    let linhas;
    if (u8[0] === 0x50 && u8[1] === 0x4b) linhas = await xlsx(buf);
    else if (/\.xls$/i.test(arquivo.name) || (u8[0] === 0xd0 && u8[1] === 0xcf)) throw new Error('Esse é o formato .xls antigo. Abra no Excel, salve como .xlsx e tente de novo.');
    else linhas = csv(decodificar(u8));
    return linhas.filter((r) => r.some((c) => String(c ?? '').trim()));
  }

  /** Número do jeito brasileiro ("1.234,56"), do Excel (1234.56) ou com "R$". */
  function numero(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    let t = String(v ?? '').trim().replace(/R\$|\s/g, '');
    if (!t) return null;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }

  /** Data em número de série do Excel, "dd.mm.aaaa", "dd/mm/aaaa" ou "aaaa-mm-dd" → "aaaa-mm-dd". */
  function data(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
    const t = String(v ?? '').trim();
    let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = t.match(/^\d{4}-\d{2}-\d{2}/);
    return m ? m[0] : null;
  }

  /** Monta um .csv que o Excel em português abre direto (";" e acentos certos). */
  function paraCsv(linhas) {
    // Texto que começa com = + - @ vira fórmula no Excel (e uma fórmula pode buscar coisas na internet ou rodar comandos).
    // Um apóstrofo na frente faz o Excel mostrar como texto. Números (1.234,56 ou -5) passam como estão.
    const cel = (v) => {
      let t = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(t) && !/^-?[\d.,]+$/.test(t)) t = `'${t}`;
      return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    return `﻿${linhas.map((r) => r.map(cel).join(';')).join('\r\n')}`;
  }

  // ---------------- escrita de .xlsx (zip sem compressão + XML). O texto vai como texto, nunca como fórmula.
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (const b of u8) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zipar(arquivos) {
    const te = new TextEncoder();
    const partes = [];
    const indice = [];
    let pos = 0;
    for (const [nome, txt] of arquivos) {
      const n = te.encode(nome);
      const d = te.encode(txt);
      const cab = (assina, extra) => { // cabeçalho local (30 bytes) ou do índice (46 bytes)
        const v = new DataView(new ArrayBuffer(extra ? 46 : 30));
        v.setUint32(0, assina, true);
        const o = extra ? 2 : 0;
        if (extra) v.setUint16(4, 20, true);
        v.setUint16(4 + o, 20, true); v.setUint16(6 + o, 0x0800, true); v.setUint16(12 + o, 0x21, true); // data fixa: 1980-01-01
        v.setUint32(14 + o, crc32(d), true); v.setUint32(18 + o, d.length, true); v.setUint32(22 + o, d.length, true); v.setUint16(26 + o, n.length, true);
        if (extra) v.setUint32(42, pos, true);
        return new Uint8Array(v.buffer);
      };
      indice.push(cab(0x02014b50, true), n);
      partes.push(cab(0x04034b50, false), n, d);
      pos += 30 + n.length + d.length;
    }
    const tam = indice.reduce((a, b) => a + b.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tam, true); fim.setUint32(16, pos, true);
    return new Blob([...partes, ...indice, new Uint8Array(fim.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const letra = (i) => { let s = ''; for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  // caracteres de controle e metades soltas de emoji não são aceitos em XML e o Excel recusaria o arquivo
  const x = (v) => String(v).slice(0, 32000).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').toWellFormed()
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** abas: [[nome, linhas]]. A primeira linha é o cabeçalho. Célula: texto, número, {data:'aaaa-mm-dd'} ou {moeda: n}. */
  function paraXlsx(abas) {
    const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const PK = 'http://schemas.openxmlformats.org/package/2006';
    const TP = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    const folha = (linhas) => {
      const n = Math.max(1, ...linhas.map((r) => r.length));
      const larg = Array.from({ length: n }, (_, i) => Math.min(48, Math.max(9, ...linhas.slice(0, 300).map((r) => (r[i]?.data ? 11 : r[i]?.moeda != null ? 13 : String(r[i] ?? '').length + 2)))));
      const cel = (v, i, j) => {
        const ref = `${letra(j)}${i + 1}`;
        if (v == null || v === '' || (typeof v === 'object' && v.data == null && v.moeda == null)) return '';
        if (i === 0) return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
        if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : '';
        if (v.moeda != null) return `<c r="${ref}" s="3"><v>${Number(v.moeda)}</v></c>`;
        if (v.data != null) return `<c r="${ref}" s="2"><v>${Math.round(Date.parse(`${String(v.data).slice(0, 10)}T00:00:00Z`) / 864e5) + 25569}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      };
      return `${H}<worksheet ${NS}><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${
        larg.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${
        linhas.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => cel(v, i, j)).join('')}</row>`).join('')}</sheetData>${
        linhas.length > 1 ? `<autoFilter ref="A1:${letra(n - 1)}${linhas.length}"/>` : ''}</worksheet>`;
    };
    return zipar([
      ['[Content_Types].xml', `${H}<Types xmlns="${PK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TP}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TP}.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TP}.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `${H}<Relationships xmlns="${PK}/relationships"><Relationship Id="rId1" Type="${RT}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${H}<workbook ${NS} xmlns:r="${RT}"><sheets>${abas.map(([nome], i) => `<sheet name="${x(nome.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${PK}/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RT}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${RT}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${H}<styleSheet ${NS}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF183029"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>`],
      ...abas.map(([, linhas], i) => [`xl/worksheets/sheet${i + 1}.xml`, folha(linhas)]),
    ]);
  }

  return { ler, numero, data, paraCsv, paraXlsx };
})();
