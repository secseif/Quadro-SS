// Cadastro de equipamentos (TAG). Todos veem; responsável cadastra/edita/importa a lista da planta.
const L = require("./_lib");
const PADRAO = require("../equipamentos.json");
const TAG = s => L.txt(s, 30).toUpperCase().replace(/[^A-Z0-9.\-/]/g, "");
const um = x => {
  const tag = TAG(x.tag);
  if (!tag || tag.length < 2) return null;
  return { tag, nome: L.txt(x.nome, 80), tipo: L.txt(x.tipo, 40), area: L.txt(x.area, 40), setor: L.txt(x.setor, 40), obs: L.txt(x.obs, 300) };
};

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    if (req.method === "GET") {
      const c = await L.contexto(req, res, "ver", [["HGETALL", "equip"]]); if (!c) return;
      return res.status(200).json({ equip: Object.values(L.mapa(c.r[0])).filter(Boolean).sort((a, b) => a.tag.localeCompare(b.tag)), padrao: PADRAO.length });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const b = L.body(req);
    const c = await L.contexto(req, res, "equip", [["HGETALL", "equip"]]); if (!c) return;
    const atuais = L.mapa(c.r[0]);
    if (b.acao === "salvar") {
      const e = um(b); if (!e) return res.status(400).json({ error: "Informe o TAG (ex.: 163P6A)." });
      const n = { ...(atuais[e.tag] || { criado: Date.now() }), ...e, at: Date.now(), by: c.u.nome };
      const cmds = [["HSET", "equip", e.tag, JSON.stringify(n)]];
      if (b.tagAntigo && TAG(b.tagAntigo) !== e.tag) cmds.unshift(["HDEL", "equip", TAG(b.tagAntigo)]);
      await L.multi(cmds);
      return res.status(200).json({ ok: true, equip: n });
    }
    if (b.acao === "importar" || b.acao === "padrao") {
      const fonte = b.acao === "padrao" ? PADRAO : (Array.isArray(b.lista) ? b.lista : []).slice(0, 1000);
      // novos entram inteiros; os que já existem só têm os campos vazios completados (nada do que você editou é apagado)
      const vistos = new Set(); const pares = []; let criados = 0, completados = 0;
      for (const e of fonte.map(um)) {
        if (!e || vistos.has(e.tag)) continue; vistos.add(e.tag);
        const cur = atuais[e.tag];
        if (!cur) { pares.push([e.tag, { ...e, criado: Date.now(), by: c.u.nome }]); criados++; continue; }
        const vazio = ["nome", "tipo", "area", "setor"].filter(k => !cur[k] && e[k]);
        if (vazio.length) { const n = { ...cur }; vazio.forEach(k => (n[k] = e[k])); if (!n.obs && e.obs) n.obs = e.obs; pares.push([e.tag, n]); completados++; }
      }
      if (pares.length) await L.hmset("equip", pares);
      return res.status(200).json({ ok: true, criados, completados });
    }
    if (b.acao === "excluir") {
      await L.multi([["HDEL", "equip", TAG(b.tag)]]);
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) { return L.erro(res, e); }
};
