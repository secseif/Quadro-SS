// Quadro de SS: leitura (com controle de versão), status, fechamento, votos, prioridade oficial,
// executante, observação, comentários, fotos e histórico.
const L = require("./_lib");
const ID = /^(\d{3}-[0-9a-z]{1,12}|[pdv]-[a-z0-9]{6,30})$/;
const FOTO = /^[A-Za-z0-9_-]{10,80}$/;

function podeStatus(u, d, row) {
  if (L.pode(u, "statusTodas")) return true;
  if (!L.pode(u, "status")) return false;
  if (d.exec && d.exec.id === u.id) return true;
  if (!u.setor) return true;
  return L.setorOf(row.of).some(s => s.toLowerCase() === u.setor.toLowerCase());
}
const fotosOk = a => (Array.isArray(a) ? a : []).filter(x => FOTO.test(String(x))).slice(0, 6);

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    const u = await L.exigir(req, res, "ver"); if (!u) return;
    const q = req.query || {};
    if (req.method === "GET") {
      if (q.hist) {
        const id = String(q.hist);
        const h = (await L.historico(4999)).filter(e => e.id === id).slice(0, 100);
        return res.status(200).json({ hist: h });
      }
      if (q.coment) {
        const c = await L.hget("coment", String(q.coment));
        return res.status(200).json({ itens: (c && c.itens) || [] });
      }
      const r = await L.rev();
      if (q.rev && String(q.rev) === r) return res.status(200).json({ same: true, rev: r });
      const m = await L.hgetallMany(["ss", "extras", "config"]);
      const data = {};
      for (const [k, v] of Object.entries(m.ss)) data[k] = L.migrar(v);
      const g = m.config.geral || {};
      return res.status(200).json({ rev: r, data, extras: m.extras, sla: { ...L.SLA_PADRAO, ...(g.sla || {}) } });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });

    const b = L.body(req);
    const id = String(b.id || ""), acao = String(b.acao || "");
    if (!ID.test(id)) return res.status(400).json({ error: "SS inválida." });
    const extras = id.includes("-") && /^[pdv]-/.test(id) ? { [id]: await L.hget("extras", id) } : {};
    const row = L.linha(id, extras);
    if (!row) return res.status(404).json({ error: "SS não encontrada." });
    const d = L.migrar(await L.hget("ss", id));
    const ent = { id, ss: row.ss, by: u.nome, uid: u.id };
    const neg = (m, s) => res.status(s || 403).json({ error: m });

    if (acao === "status") {
      const v = String(b.valor || "");
      if (!L.ST.includes(v) || v === "exec") return neg("Status inválido. Para concluir use 'Executada' (pede o fechamento).", 400);
      if (!podeStatus(u, d, row)) return neg("Seu perfil não pode mudar o status desta SS.");
      if (d.status === "exec" && d.fech) d.fechAnt = [...(d.fechAnt || []), d.fech].slice(-5), d.fech = null;
      d.status = v; ent.status = v;
    } else if (acao === "fechar") {
      if (!L.pode(u, "fechar") || !podeStatus(u, d, row)) return neg("Seu perfil não pode concluir esta SS.");
      const t = L.txt(b.txt, 600);
      if (!t) return neg("Descreva o serviço realizado.", 400);
      const horas = Math.max(0, Math.min(999, Number(String(b.horas || "0").replace(",", ".")) || 0));
      d.fech = { txt: t, horas, pecas: L.txt(b.pecas, 300), por: u.nome, uid: u.id, at: Date.now() };
      d.status = "exec";
      const fs = fotosOk(b.fotos);
      if (fs.length) d.fotos = [...(d.fotos || []), ...fs.map(f => ({ id: f, tipo: "depois", by: u.nome, at: Date.now() }))].slice(-20);
      ent.status = "exec"; ent.txt = "Concluiu: " + t + (horas ? ` (${horas} h)` : "");
    } else if (acao === "voto") {
      if (!L.pode(u, "votar")) return neg("Sem permissão para votar.");
      const p = L.PR.includes(b.valor) ? b.valor : "";
      if (p) d.votos[u.id] = { n: u.nome, p, at: Date.now() }; else delete d.votos[u.id];
      ent.voto = p || "retirou";
    } else if (acao === "oficial") {
      if (!L.pode(u, "oficial")) return neg("Só o responsável define a prioridade oficial.");
      d.prioOf = L.PR.includes(b.valor) ? b.valor : "";
      ent.oficial = d.prioOf || "removida";
    } else if (acao === "obs") {
      if (!L.pode(u, "comentar")) return neg("Sem permissão.");
      d.obs = L.txt(b.valor, 200); ent.obs = d.obs || "(observação apagada)";
    } else if (acao === "designar") {
      if (!L.pode(u, "designar")) return neg("Só o responsável designa o executante.");
      const alvo = b.uid ? (await L.usuarios())[String(b.uid)] : null;
      if (b.uid && (!alvo || alvo.ativo === false)) return neg("Usuário não encontrado.", 400);
      d.exec = alvo ? { id: alvo.id, nome: alvo.nome } : null;
      ent.txt = alvo ? "Designou para " + alvo.nome : "Removeu o executante";
    } else if (acao === "comentar") {
      if (!L.pode(u, "comentar")) return neg("Sem permissão.");
      const t = L.txt(b.txt, 600), fs = fotosOk(b.fotos);
      if (!t && !fs.length) return neg("Escreva o comentário.", 400);
      const c = (await L.hget("coment", id)) || { itens: [] };
      c.itens = [...c.itens, { by: u.nome, uid: u.id, txt: t, fotos: fs, at: Date.now() }].slice(-200);
      c.ref = { ss: row.ss, desc: (row.desc || "").slice(0, 120) };
      await L.hset("coment", id, c);
      d.ncom = c.itens.length;
      ent.txt = "Comentou: " + (t || "(foto)");
      if (fs.length) d.fotos = [...(d.fotos || []), ...fs.map(f => ({ id: f, tipo: "comentario", by: u.nome, at: Date.now() }))].slice(-20);
    } else if (acao === "foto") {
      if (!L.pode(u, "foto")) return neg("Sem permissão.");
      const fs = fotosOk(b.fotos), tipo = ["antes", "depois"].includes(b.tipo) ? b.tipo : "antes";
      if (!fs.length) return neg("Nenhuma foto enviada.", 400);
      d.fotos = [...(d.fotos || []), ...fs.map(f => ({ id: f, tipo, by: u.nome, at: Date.now() }))].slice(-20);
      ent.txt = `Anexou ${fs.length} foto(s) (${tipo})`;
    } else return neg("Ação desconhecida.", 400);

    d.by = u.nome; d.uid = u.id; d.at = Date.now();
    d.ref = { ss: row.ss, desc: (row.desc || "").slice(0, 300), sol: row.sol, of: L.setorOf(row.of).join(" / ") };
    L.consenso(d);
    await L.hset("ss", id, d);
    await L.log(ent);
    return res.status(200).json({ ok: true, doc: d });
  } catch (e) { return L.erro(res, e); }
};
