// API do Quadro de SS: guarda status/prioridade/observação de cada SS no Upstash Redis.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const CODIGO = (process.env.CODIGO_EQUIPE || "").trim(); // opcional: código para poder marcar

const ST = ["pen", "and", "exec", "nn"];
const PR = ["", "urg", "imp", "nor", "bx"];

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!URL_ || !TOKEN) {
    return res.status(500).json({ error: "Banco não conectado. No Vercel: Storage > Upstash Redis > Connect, depois Redeploy." });
  }
  try {
    if (req.method === "GET") {
      const arr = (await redis(["HGETALL", "ss"])) || [];
      const out = {};
      for (let i = 0; i < arr.length; i += 2) {
        try { out[arr[i]] = JSON.parse(arr[i + 1]); } catch (e) {}
      }
      return res.status(200).json({ data: out, precisaCodigo: !!CODIGO });
    }
    if (req.method === "POST") {
      let b = req.body;
      if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
      b = b || {};
      if (CODIGO && String(b.codigo || "").trim() !== CODIGO) {
        return res.status(401).json({ error: "Código da equipe incorreto." });
      }
      const id = String(b.id || "");
      if (!/^\d{3}-[0-9a-z]{1,12}$/.test(id)) return res.status(400).json({ error: "SS inválida." });
      const status = ST.includes(b.status) ? b.status : "pen";
      const prio = PR.includes(b.prio) ? b.prio : "";
      const obs = String(b.obs || "").slice(0, 200);
      const by = String(b.by || "").trim().slice(0, 40);
      if (!by) return res.status(400).json({ error: "Informe seu nome." });
      const doc = { status, prio, obs, by, at: Date.now() };
      await redis(["HSET", "ss", id, JSON.stringify(doc)]);
      await redis(["LPUSH", "historico", JSON.stringify({ id, ...doc })]);
      await redis(["LTRIM", "historico", "0", "1999"]);
      return res.status(200).json({ ok: true, doc });
    }
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Método não permitido." });
  } catch (e) {
    return res.status(500).json({ error: "Erro no banco: " + e.message });
  }
};
