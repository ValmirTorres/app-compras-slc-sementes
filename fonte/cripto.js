/* Criptografia no navegador (WebCrypto). Mesmo formato de ferramentas/compras.py.
   - Chave mestra K (AES-256-GCM, 32 bytes aleatórios): cifra a página e todos os dados.
   - Cada pessoa tem a própria senha; K fica "embrulhada" com uma chave derivada da senha
     (PBKDF2-SHA256, 600.000 iterações, sal aleatório por pessoa). Ninguém guarda senha.
   - Todo texto cifrado é amarrado ao lugar onde está (dado associado do AES-GCM): um arquivo
     copiado para outro caminho não abre, então ninguém troca um dado pelo outro sem ser notado.
   - O e-mail aparece só como hash com um sal próprio desta instalação.
   - Formato: {"v":2,"iv":base64,"ct":base64}; o conteúdo é JSON comprimido (gzip). */
const Cripto = (() => {
  const te = new TextEncoder();
  const td = new TextDecoder();
  const ITER = 600000;
  const ITER_MAX = 10000000; // o número de iterações vem de um arquivo público: fora da faixa, é recusado
  const MAX_ABERTO = 200 * 1024 * 1024; // conteúdo descomprimido (barra "bomba" de compressão)
  const V = 2;

  const b64 = {
    para(u8) {
      let s = '';
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      return btoa(s);
    },
    de(txt) {
      const s = atob(String(txt).replace(/\s/g, ''));
      const u8 = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
      return u8;
    },
  };

  async function sha256hex(txt) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(txt)));
    return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const normEmail = (email) => String(email || '').trim().toLowerCase();
  const emailHash = (email, sal) => sha256hex(`${sal}:${normEmail(email)}`);

  // dados associados: amarram cada texto cifrado ao seu lugar
  const aad = {
    arquivo: (caminho) => `compras/v${V}/arquivo/${caminho}`,
    pacote: () => `compras/v${V}/pacote`,
    chave: (h) => `compras/v${V}/chave/${h}`,
  };

  async function kek(senha, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(senha), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // a chave mestra vira um objeto não exportável: o código do app não consegue lê-la de volta
  const chave = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

  /** Passa os bytes por um (des)compressor, parando se a saída passar de `max`. */
  async function fluxo(u8, transf, max = MAX_ABERTO) {
    const leitor = new Blob([u8]).stream().pipeThrough(transf).getReader();
    const partes = [];
    let total = 0;
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.length;
      if (total > max) { leitor.cancel().catch(() => {}); throw new Error('Arquivo grande demais depois de descompactado.'); }
      partes.push(value);
    }
    const out = new Uint8Array(total);
    let i = 0;
    for (const p of partes) { out.set(p, i); i += p.length; }
    return out;
  }
  const gz = (u8) => fluxo(u8, new CompressionStream('gzip'));
  const gunz = (u8) => fluxo(u8, new DecompressionStream('gzip'));

  function alg(iv, ad) {
    return ad ? { name: 'AES-GCM', iv, additionalData: te.encode(ad) } : { name: 'AES-GCM', iv };
  }
  async function cifrar(k, u8, ad) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt(alg(iv, ad), k, u8));
    return { v: V, iv: b64.para(iv), ct: b64.para(ct) };
  }
  async function decifrar(k, obj, ad) {
    if (!obj || obj.v !== V) throw new Error('Formato de dado desconhecido.');
    return new Uint8Array(await crypto.subtle.decrypt(alg(b64.de(obj.iv), ad), k, b64.de(obj.ct)));
  }
  const cifrarJSON = async (k, dado, ad) => cifrar(k, await gz(te.encode(JSON.stringify(dado))), ad);
  const decifrarJSON = async (k, obj, ad) => JSON.parse(td.decode(await gunz(await decifrar(k, obj, ad))));

  /** Abre a chave mestra com a senha da pessoa. Lança erro se a senha estiver errada. */
  async function abrir(entrada, senha, h) {
    const { iter } = entrada;
    if (!Number.isInteger(iter) || iter < ITER || iter > ITER_MAX) throw new Error('Acesso fora do padrão.');
    const k = await kek(senha, b64.de(entrada.salt), iter);
    return decifrar(k, { v: V, iv: entrada.iv, ct: entrada.w }, aad.chave(h));
  }
  /** Embrulha a chave mestra com uma senha (para dar acesso ou trocar senha). */
  async function embrulhar(rawK, senha, h) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const c = await cifrar(await kek(senha, salt, ITER), rawK, aad.chave(h));
    return { salt: b64.para(salt), iter: ITER, iv: c.iv, w: c.ct };
  }

  /** Identificador imprevisível (não revela a hora nem dá para adivinhar o próximo). */
  function aleatorio(n, letras = 'abcdefghijklmnopqrstuvwxyz0123456789') {
    const r = new Uint32Array(n);
    crypto.getRandomValues(r);
    return [...r].map((x) => letras[x % letras.length]).join('');
  }

  function senhaAleatoria() {
    const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const s = aleatorio(16, letras);
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12)}`;
  }

  const COMUNS = ['123456', '654321', 'senha', 'password', 'qwerty', 'asdf', 'abc123', 'abcdef', 'slc', 'sementes', 'semente', 'agricola',
    'compras', 'suprimentos', 'brasil', 'admin', 'mudar', 'trocar', 'teste', 'acesso', 'login', 'bemvindo', 'iloveyou', 'deus', 'jesus',
    'amor', 'flamengo', 'corinthians', 'palmeiras', 'gremio', 'soja', 'algodao', 'milho', 'fazenda', 'janeiro', 'fevereiro', 'marco',
    'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro', '2024', '2025', '2026', '2027'];
  /** Regras de senha: devolve o problema, ou null se estiver boa. */
  function problemaSenha(senha, email) {
    const s = String(senha || '');
    const baixa = s.toLowerCase();
    const usuario = normEmail(email).split('@')[0];
    if (s.length < 12) return 'Use pelo menos 12 caracteres. Uma frase curta é fácil de lembrar e difícil de adivinhar.';
    if (new Set(s).size < 5) return 'A senha repete muitos caracteres. Misture mais.';
    if (usuario.length >= 3 && baixa.includes(usuario)) return 'A senha não pode conter o seu e-mail.';
    const semComuns = COMUNS.reduce((t, c) => t.split(c).join(''), baixa.replace(/[\d\W_]+/g, ''));
    if (semComuns.length < 6) return 'A senha é parecida demais com senhas comuns (nome da empresa, “senha”, sequências).';
    return null;
  }

  return { V, b64, te, td, sha256hex, emailHash, aad, chave, gz, gunz, fluxo, cifrar, decifrar, cifrarJSON, decifrarJSON, abrir,
    embrulhar, aleatorio, senhaAleatoria, problemaSenha, ITER };
})();
