// Quadro: status/prioridade/observação de cada SS + SS novas abertas pelo painel + histórico
const L = require("./_lib");
const ID = /^(\d{3}-[0-9a-z]{1,12}|[pd]-[a-z0-9]{6,24})$/;

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (L.semBanco(res)) return;
  try {
    if (req.method === "GET") {
      const hist = String((req.query && req.query.hist) || "");
      if (hist) {
        const arr = (await L.redis(["LRANGE", "historico", "0", "4999"])) || [];
        const out = [];
        for (const s of arr) { try { const e = JSON.parse(s); if (e.id === hist) out.push(e); } catch (e) {} }
        return res.status(200).json({ hist: out.slice(0, 100) });
      }
      const [data, extras] = await Promise.all([L.hgetall("ss"), L.hgetall("extras")]);
      return res.status(200).json({ data, extras, precisaCodigo: !!L.CODIGO, temAdmin: !!L.ADMIN });
    }
    if (req.method === "POST") {
      const b = L.body(req);
      if (!L.codigoOk(b)) return res.status(401).json({ error: "Código da equipe incorreto." });
      const id = String(b.id || "");
      if (!ID.test(id)) return res.status(400).json({ error: "SS inválida." });
      const by = L.txt(b.by, 40);
      if (!by) return res.status(400).json({ error: "Informe seu nome." });
      const doc = {
        status: L.ST.includes(b.status) ? b.status : "pen",
        prio: L.PR.includes(b.prio) ? b.prio : "",
        obs: L.txt(b.obs, 200), by, at: Date.now(),
      };
      await L.hset("ss", id, doc);
      await L.log({ id, tipo: "quadro", ...doc });
      return res.status(200).json({ ok: true, doc });
    }
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Método não permitido." });
  } catch (e) {
    return res.status(500).json({ error: "Erro no banco: " + e.message });
  }
};
