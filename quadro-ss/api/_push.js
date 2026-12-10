// Notificações push (Web Push, padrão aberto dos navegadores): sem serviço pago e sem configuração extra.
// A chave VAPID é derivada do SESSION_SECRET; a mensagem vai criptografada (RFC 8291 / aes128gcm).
const crypto = require("crypto");
const https = require("https");

const b64u = b => Buffer.from(b).toString("base64url");
let CHAVES = null;
function chaves(segredo) {
  if (CHAVES) return CHAVES;
  const d = crypto.createHash("sha256").update("vapid|" + segredo).digest();
  const ec = crypto.createECDH("prime256v1");
  ec.setPrivateKey(d);
  const pub = ec.getPublicKey(); // 65 bytes, não comprimida
  const priv = crypto.createPrivateKey({ key: { kty: "EC", crv: "P-256", d: b64u(d), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: "jwk" });
  CHAVES = { pub, pubB64: b64u(pub), priv };
  return CHAVES;
}

function jwt(aud, k, contato) {
  const h = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const p = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contato || "mailto:avisos@quadro-ss.app" }));
  const sig = crypto.sign("sha256", Buffer.from(h + "." + p), { key: k.priv, dsaEncoding: "ieee-p1363" });
  return h + "." + p + "." + b64u(sig);
}

const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();
function cifrar(texto, p256dh, auth) {
  const ua = Buffer.from(p256dh, "base64url"), seg = Buffer.from(auth, "base64url");
  if (ua.length !== 65 || seg.length !== 16) throw new Error("assinatura inválida");
  const ec = crypto.createECDH("prime256v1"); ec.generateKeys();
  const as = ec.getPublicKey(), seg2 = ec.computeSecret(ua);
  const ikm = hmac(hmac(seg, seg2), Buffer.concat([Buffer.from("WebPush: info\0"), ua, as, Buffer.from([1])]));
  const sal = crypto.randomBytes(16), prk = hmac(sal, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
  const c = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const corpo = Buffer.concat([c.update(Buffer.concat([Buffer.from(texto), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([sal, rs, Buffer.from([65]), as, corpo]);
}

// envia uma notificação para uma assinatura; resolve com o status HTTP (404/410 = assinatura morta)
function enviar(sub, msg, segredo, envio) {
  return new Promise(res => {
    try {
      const k = chaves(segredo), u = new URL(sub.endpoint);
      if (u.protocol !== "https:") return res(400);
      const corpo = cifrar(JSON.stringify(msg).slice(0, 3000), sub.keys.p256dh, sub.keys.auth);
      const r = (envio || https.request)(u, { method: "POST", timeout: 8000, headers: {
        TTL: "86400", Urgency: msg.urgente ? "high" : "normal", "Content-Type": "application/octet-stream", "Content-Encoding": "aes128gcm",
        "Content-Length": corpo.length, Authorization: "vapid t=" + jwt(u.origin, k) + ", k=" + k.pubB64,
      } }, rr => { rr.resume(); res(rr.statusCode); });
      r.on("error", () => res(0)); r.on("timeout", () => { r.destroy(); res(0); });
      r.end(corpo);
    } catch (e) { res(400); }
  });
}

module.exports = { chaves, enviar, cifrar, jwt };
