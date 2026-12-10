/* Criptografia no navegador (WebCrypto).
   - Chave mestra K (AES-256-GCM, 32 bytes): cifra a página e todos os dados.
   - Cada pessoa tem a própria senha; K fica "embrulhada" com uma chave derivada da senha
     (PBKDF2-SHA256, 600.000 iterações). No repositório só ficam textos cifrados.
   - Formato cifrado: {"v":1,"iv":base64,"ct":base64}; o conteúdo é JSON comprimido (gzip). */
const Cripto = (() => {
  const te = new TextEncoder();
  const td = new TextDecoder();
  const ITER = 600000;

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

  const emailHash = (email) => sha256hex(String(email || '').trim().toLowerCase());

  async function kek(senha, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(senha), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  const chave = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

  async function fluxo(u8, transf) {
    return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(transf)).arrayBuffer());
  }
  const gz = (u8) => fluxo(u8, new CompressionStream('gzip'));
  const gunz = (u8) => fluxo(u8, new DecompressionStream('gzip'));

  async function cifrar(k, u8) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, u8));
    return { v: 1, iv: b64.para(iv), ct: b64.para(ct) };
  }
  async function decifrar(k, obj) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.de(obj.iv) }, k, b64.de(obj.ct)));
  }
  const cifrarJSON = async (k, dado) => cifrar(k, await gz(te.encode(JSON.stringify(dado))));
  const decifrarJSON = async (k, obj) => JSON.parse(td.decode(await gunz(await decifrar(k, obj))));

  /** Abre a chave mestra com a senha da pessoa. Lança erro se a senha estiver errada. */
  async function abrir(entrada, senha) {
    const k = await kek(senha, b64.de(entrada.salt), entrada.iter || ITER);
    return decifrar(k, { iv: entrada.iv, ct: entrada.w });
  }
  /** Embrulha a chave mestra com uma senha (para dar acesso ou trocar senha). */
  async function embrulhar(rawK, senha) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const c = await cifrar(await kek(senha, salt, ITER), rawK);
    return { salt: b64.para(salt), iter: ITER, iv: c.iv, w: c.ct };
  }

  function senhaAleatoria() {
    const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const r = crypto.getRandomValues(new Uint8Array(14));
    return [...r].map((n) => letras[n % letras.length]).join('').replace(/(.{4})(.{4})(.{6})/, '$1-$2-$3');
  }

  return { b64, te, td, sha256hex, emailHash, chave, gz, gunz, cifrar, decifrar, cifrarJSON, decifrarJSON, abrir,
    embrulhar, senhaAleatoria, ITER };
})();
