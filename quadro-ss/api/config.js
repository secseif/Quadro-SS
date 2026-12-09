// Configurações: prazos (SLA) por prioridade, e-mails do resumo diário e do relatório mensal.
const L = require("./_lib");

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    const u = await L.exigir(req, res, "config"); if (!u) return;
    const g = (await L.hget("config", "geral")) || {};
    if (req.method === "GET") return res.status(200).json({ sla: { ...L.SLA_PADRAO, ...(g.sla || {}) }, emails: g.emails || [], resumo: g.resumo !== false, relatorio: g.relatorio !== false, site: g.site || "" });
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const b = L.body(req);
    const sla = {};
    for (const k of ["urg", "imp", "nor", "bx"]) {
      const h = Math.round(Number(b.sla && b.sla[k]));
      if (!(h >= 1 && h <= 8760)) return res.status(400).json({ error: "Prazos devem estar entre 1 hora e 365 dias." });
      sla[k] = h;
    }
    const emails = String(b.emails || "").split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
    const ruim = emails.find(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (ruim) return res.status(400).json({ error: "E-mail inválido: " + ruim });
    const n = { ...g, sla, emails: emails.slice(0, 20), resumo: b.resumo !== false, relatorio: b.relatorio !== false, site: L.txt(b.site, 120) };
    await L.hset("config", "geral", n);
    await L.log({ tipo: "config", by: u.nome, uid: u.id, txt: "Alterou configurações (prazos/e-mails)" });
    return res.status(200).json({ ok: true });
  } catch (e) { return L.erro(res, e); }
};
