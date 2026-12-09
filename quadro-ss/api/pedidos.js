// Pedidos de SS: a equipe pede; o responsável abre no sistema da empresa e informa o número.
const L = require("./_lib");
const { gerarPreventivas } = require("./_prev");
const PID = /^[a-z0-9]{6,30}$/;
const FOTO = /^[A-Za-z0-9_-]{10,80}$/;
const fotosOk = a => (Array.isArray(a) ? a : []).filter(x => FOTO.test(String(x))).slice(0, 6);
const TAG = s => L.txt(s, 30).toUpperCase().replace(/[^A-Z0-9.\-/]/g, "");

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    const u = await L.exigir(req, res, "ver"); if (!u) return;
    if (req.method === "GET") {
      const q = req.query || {};
      if (q.todos) {
        if (!L.pode(u, "abrir")) return res.status(403).json({ error: "Somente o responsável." });
        try { await gerarPreventivas(false); } catch (e) {}
        const all = Object.values(await L.hgetall("pedidos")).sort((a, b) => b.criado - a.criado);
        return res.status(200).json({ pedidos: all });
      }
      const mine = Object.values(await L.hgetall("pedidos")).filter(p => p.uid === u.id).sort((a, b) => b.criado - a.criado);
      return res.status(200).json({ pedidos: mine });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const b = L.body(req);
    const acao = String(b.acao || "");
    const campos = () => ({
      tag: TAG(b.tag), local: L.txt(b.local, 80), desc: L.txt(b.desc, 600), oficina: L.txt(b.oficina, 40),
      prio: L.PR.includes(b.prio) ? b.prio : "", fotos: fotosOk(b.fotos),
    });

    if (acao === "criar") {
      if (!L.pode(u, "pedir")) return res.status(403).json({ error: "Sem permissão." });
      const c = campos();
      if (!c.desc) return res.status(400).json({ error: "Descreva o que precisa ser feito." });
      const p = { id: L.rid(), uid: u.id, nome: u.nome, fone: u.fone || "", ...c, status: "aguardando", criado: Date.now(), atualizado: Date.now(), ss: "", resp: "" };
      await L.hset("pedidos", p.id, p);
      await L.log({ tipo: "pedido", by: u.nome, uid: u.id, txt: "Novo pedido: " + (c.tag ? c.tag + " – " : "") + c.desc.slice(0, 80) });
      return res.status(200).json({ ok: true, pedido: p });
    }

    if (acao === "nova_ss") {
      if (!L.pode(u, "abrir")) return res.status(403).json({ error: "Somente o responsável." });
      const ss = L.txt(b.ss, 20), desc = L.txt(b.desc, 600);
      if (!ss || !desc) return res.status(400).json({ error: "Informe o número e a descrição da SS." });
      const id = "d-" + L.rid(), tag = TAG(b.tag), of = L.txt(b.oficina, 40) || "(em branco)", sol = L.txt(b.sol, 40) || u.nome;
      const full = (tag ? tag + " – " : "") + desc;
      await L.hset("extras", id, { ss, data: L.hojeBR(), sol, desc: full, of, tag, criado: Date.now() });
      const alvo = b.exec ? (await L.usuarios())[String(b.exec)] : null;
      await L.hset("ss", id, L.consenso({ status: "pen", obs: "", by: u.nome, uid: u.id, at: Date.now(), votos: {}, prioOf: L.PR.includes(b.prio) ? b.prio : "", exec: alvo ? { id: alvo.id, nome: alvo.nome } : null, ref: { ss, desc: full.slice(0, 300), sol, of: L.setorOf(of).join(" / ") } }));
      await L.log({ id, ss, tipo: "aberta", by: u.nome, uid: u.id });
      return res.status(200).json({ ok: true, id });
    }

    const p = await L.hget("pedidos", String(b.id || ""));
    if (!p || !PID.test(p.id)) return res.status(404).json({ error: "Pedido não encontrado." });

    if (acao === "reenviar" || acao === "cancelar_meu") {
      if (p.uid !== u.id) return res.status(403).json({ error: "Esse pedido não é seu." });
      if (acao === "cancelar_meu") {
        if (!["aguardando", "devolvida"].includes(p.status)) return res.status(400).json({ error: "Esse pedido já foi tratado." });
        Object.assign(p, { status: "cancelada", resp: "Cancelado por quem pediu.", atualizado: Date.now(), por: u.nome });
      } else {
        if (p.status !== "devolvida") return res.status(400).json({ error: "Só dá para reenviar pedido devolvido." });
        const c = campos();
        if (!c.desc) return res.status(400).json({ error: "Descreva o que precisa ser feito." });
        Object.assign(p, c, { status: "aguardando", atualizado: Date.now(), reenviado: Date.now() });
      }
      await L.hset("pedidos", p.id, p);
      return res.status(200).json({ ok: true, pedido: p });
    }

    if (!L.pode(u, "abrir")) return res.status(403).json({ error: "Somente o responsável." });
    if (acao === "abrir") {
      const ss = L.txt(b.ss, 20);
      if (!ss) return res.status(400).json({ error: "Informe o número da SS." });
      if (p.status !== "aguardando") return res.status(400).json({ error: "Esse pedido já foi tratado." });
      const of = L.txt(b.oficina, 40) || p.oficina || "";
      const prio = L.PR.includes(b.prio) ? b.prio : p.prio;
      const id = "p-" + p.id;
      const desc = (p.tag ? p.tag + " – " : p.local ? p.local + " – " : "") + p.desc;
      await L.hset("extras", id, { ss, data: L.hojeBR(p.criado), sol: p.nome, desc, of: of || "(em branco)", tag: p.tag || "", criado: p.criado, pedido: p.id });
      const votos = {};
      if (p.prio && p.uid !== "sistema") votos[p.uid] = { n: p.nome, p: p.prio, at: p.criado };
      const alvo = b.exec ? (await L.usuarios())[String(b.exec)] : null;
      const doc = L.consenso({
        status: "pen", obs: "", by: u.nome, uid: u.id, at: Date.now(), votos,
        prioOf: prio && (prio !== p.prio || p.uid === "sistema") ? prio : "",
        exec: alvo ? { id: alvo.id, nome: alvo.nome } : null,
        fotos: (p.fotos || []).map(f => ({ id: f, tipo: "antes", by: p.nome, at: p.criado })),
        ref: { ss, desc: desc.slice(0, 300), sol: p.nome, of: L.setorOf(of).join(" / ") },
      });
      await L.hset("ss", id, doc);
      Object.assign(p, { status: "aberta", ss, oficina: of, prio, atualizado: Date.now(), aberto: Date.now(), por: u.nome, resp: L.txt(b.resp, 300) });
      await L.hset("pedidos", p.id, p);
      await L.log({ id, ss, tipo: "aberta", by: u.nome, uid: u.id });
      return res.status(200).json({ ok: true, pedido: p });
    }
    if (acao === "devolver" || acao === "cancelar") {
      const resp = L.txt(b.resp, 300);
      if (acao === "devolver" && !resp) return res.status(400).json({ error: "Escreva o que falta para devolver." });
      Object.assign(p, { status: acao === "devolver" ? "devolvida" : "cancelada", resp, atualizado: Date.now(), por: u.nome });
      await L.hset("pedidos", p.id, p);
      return res.status(200).json({ ok: true, pedido: p });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) { return L.erro(res, e); }
};
