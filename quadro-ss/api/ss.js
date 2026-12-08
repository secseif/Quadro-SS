// Quadro: status, prioridade (por votos + oficial do responsável), observação e histórico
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
      const [raw, extras] = await Promise.all([L.hgetall("ss"), L.hgetall("extras")]);
      const data = {};
      for (const [k, v] of Object.entries(raw)) data[k] = L.consenso(L.migrar(v));
      return res.status(200).json({ data, extras, precisaCodigo: !!L.CODIGO, temAdmin: !!L.ADMIN });
    }
    if (req.method === "POST") {
      const b = L.body(req);
      if (!L.codigoOk(b)) return res.status(401).json({ error: "Código da equipe incorreto." });
      const id = String(b.id || "");
      if (!ID.test(id)) return res.status(400).json({ error: "SS inválida." });
      const by = L.txt(b.by, 40);
      if (!by) return res.status(400).json({ error: "Informe seu nome." });
      const campo = String(b.campo || "");
      const doc = L.migrar(await L.hget("ss", id));
      let ent = { id, tipo: "quadro", by };
      if (campo === "status") {
        doc.status = L.ST.includes(b.valor) ? b.valor : "pen"; ent.status = doc.status;
      } else if (campo === "obs") {
        doc.obs = L.txt(b.valor, 200); ent.obs = doc.obs || "(observação apagada)";
      } else if (campo === "prio") {
        const p = L.PR.includes(b.valor) ? b.valor : "";
        const k = L.chave(by);
        if (p) doc.votos[k] = { n: by, p, at: Date.now() }; else delete doc.votos[k];
        ent.voto = p || "retirou";
      } else if (campo === "oficial") {
        if (!L.isAdmin(req)) return res.status(401).json({ error: "Só o responsável define a prioridade oficial." });
        doc.prioOf = L.PR.includes(b.valor) ? b.valor : "";
        ent.oficial = doc.prioOf || "removida";
      } else return res.status(400).json({ error: "Campo inválido." });
      doc.by = by; doc.at = Date.now();
      const rf = L.ref(b.ref); if (rf && rf.ss) doc.ref = rf;
      L.consenso(doc);
      await L.hset("ss", id, doc);
      await L.log(ent);
      return res.status(200).json({ ok: true, doc });
    }
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Método não permitido." });
  } catch (e) {
    return res.status(500).json({ error: "Erro no banco: " + e.message });
  }
};
