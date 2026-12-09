// Cadastro de equipamentos (TAG). Todos veem; responsável cadastra/edita.
const L = require("./_lib");
const TAG = s => L.txt(s, 30).toUpperCase().replace(/[^A-Z0-9.\-/]/g, "");

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    if (req.method === "GET") {
      const u = await L.exigir(req, res, "ver"); if (!u) return;
      return res.status(200).json({ equip: Object.values(await L.hgetall("equip")).sort((a, b) => a.tag.localeCompare(b.tag)) });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const u = await L.exigir(req, res, "equip"); if (!u) return;
    const b = L.body(req);
    const um = x => {
      const tag = TAG(x.tag);
      if (!tag || tag.length < 2) return null;
      return { tag, nome: L.txt(x.nome, 80), area: L.txt(x.area, 60), setor: L.txt(x.setor, 40), obs: L.txt(x.obs, 300) };
    };
    if (b.acao === "salvar") {
      const e = um(b); if (!e) return res.status(400).json({ error: "Informe o TAG (ex.: 163P6A)." });
      const cur = await L.hget("equip", e.tag);
      const n = { ...(cur || { criado: Date.now() }), ...e, at: Date.now(), by: u.nome };
      if (b.tagAntigo && TAG(b.tagAntigo) !== e.tag) await L.hdel("equip", TAG(b.tagAntigo));
      await L.hset("equip", e.tag, n);
      return res.status(200).json({ ok: true, equip: n });
    }
    if (b.acao === "importar") {
      const lista = (Array.isArray(b.lista) ? b.lista : []).slice(0, 300).map(um).filter(Boolean);
      const atuais = await L.hgetall("equip");
      let n = 0;
      for (const e of lista) if (!atuais[e.tag]) { await L.hset("equip", e.tag, { ...e, criado: Date.now(), by: u.nome }); n++; }
      return res.status(200).json({ ok: true, criados: n });
    }
    if (b.acao === "excluir") {
      await L.hdel("equip", TAG(b.tag));
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) { return L.erro(res, e); }
};
