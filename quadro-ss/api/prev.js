// Manutenção preventiva programada: gera pedido automático na data certa.
const L = require("./_lib");
const { gerarPreventivas } = require("./_prev");

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    const u = await L.exigir(req, res, "prev"); if (!u) return;
    if (req.method === "GET") return res.status(200).json({ prev: Object.values(await L.hgetall("prev")).sort((a, b) => (a.proxima || "").localeCompare(b.proxima || "")) });
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const b = L.body(req);
    if (b.acao === "salvar") {
      const titulo = L.txt(b.titulo, 100), freq = Math.round(Number(b.freq));
      if (!titulo) return res.status(400).json({ error: "Informe o título da preventiva." });
      if (!(freq >= 1 && freq <= 3650)) return res.status(400).json({ error: "Frequência: de 1 a 3650 dias." });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.proxima || ""))) return res.status(400).json({ error: "Informe a data da próxima execução." });
      const id = b.id && /^[a-z0-9]{6,30}$/.test(b.id) ? b.id : L.rid();
      const cur = (await L.hget("prev", id)) || {};
      const p = { ...cur, id, titulo, tag: L.txt(b.tag, 30).toUpperCase(), area: L.txt(b.area, 40), setor: L.txt(b.setor, 40), desc: L.txt(b.desc, 400), freq, proxima: b.proxima, prio: L.PR.includes(b.prio) ? b.prio : "nor", itens: String(b.itens || "").split(/\n/).map(t => L.txt(t, 120)).filter(Boolean).slice(0, 30), ativo: b.ativo !== false, by: u.nome, at: Date.now() };
      await L.hset("prev", id, p);
      return res.status(200).json({ ok: true, prev: p });
    }
    if (b.acao === "excluir") { await L.hdel("prev", String(b.id || "")); return res.status(200).json({ ok: true }); }
    if (b.acao === "gerar") return res.status(200).json({ ok: true, gerados: await gerarPreventivas(true) });
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) { return L.erro(res, e); }
};
