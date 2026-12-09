// Fotos: envio (guardadas numa pasta privada do Google Drive) e exibição só para usuários logados.
const L = require("./_lib");
const FOTO = /^[A-Za-z0-9_-]{10,80}$/;
const TIPOS = ["image/jpeg", "image/png", "image/webp"];

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    const u = await L.exigir(req, res, "foto"); if (!u) return;
    if (req.method === "GET") {
      const id = String((req.query || {}).id || "");
      if (!FOTO.test(id)) return res.status(400).json({ error: "Foto inválida." });
      let f = null;
      try { f = await L.foto(id); } catch (e) { return res.status(404).json({ error: "Foto não encontrada." }); }
      if (!f || !TIPOS.includes(f.mime)) return res.status(404).json({ error: "Foto não encontrada." });
      res.setHeader("Content-Type", f.mime);
      res.setHeader("Cache-Control", "private, max-age=604800, immutable");
      return res.status(200).send(Buffer.from(f.b64, "base64"));
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const b = L.body(req);
    const mime = String(b.mime || "");
    const b64 = String(b.b64 || "");
    if (!TIPOS.includes(mime)) return res.status(400).json({ error: "Envie uma imagem JPG, PNG ou WEBP." });
    if (!/^[A-Za-z0-9+/=]+$/.test(b64) || b64.length > 3.2e6) return res.status(400).json({ error: "Imagem inválida ou muito grande (máx. ~2 MB)." });
    const ext = mime.split("/")[1].replace("jpeg", "jpg");
    const id = await L.upload(b64, mime, `ss-${L.hojeISO()}-${u.login}-${Date.now()}.${ext}`);
    await L.log({ tipo: "foto", by: u.nome, uid: u.id, txt: "Enviou uma foto" });
    return res.status(200).json({ id });
  } catch (e) { return L.erro(res, e); }
};
