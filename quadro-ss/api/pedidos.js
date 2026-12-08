// Pedidos de SS: a equipe pede, o responsável abre no sistema da empresa e informa o número
const L = require("./_lib");
const TOK = /^[a-z0-9]{16,40}$/;
const PID = /^[a-z0-9]{6,24}$/;
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const STATUS = ["aguardando", "aberta", "devolvida", "cancelada"];

function semDono(p) { const { dono, ...r } = p; return r; }

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (L.semBanco(res)) return;
  try {
    if (req.method === "GET") {
      const q = req.query || {};
      if (q.admin) {
        if (!L.ADMIN) return res.status(403).json({ error: "Área do responsável desligada: falta a variável ADMIN_SENHA no Vercel." });
        if (!L.isAdmin(req)) return res.status(401).json({ error: "Senha incorreta." });
        const all = Object.values(await L.hgetall("pedidos")).map(semDono).sort((a, b) => b.criado - a.criado);
        return res.status(200).json({ pedidos: all });
      }
      const dono = String(q.dono || "");
      if (!TOK.test(dono)) return res.status(400).json({ error: "Aparelho não identificado." });
      const mine = Object.values(await L.hgetall("pedidos")).filter(p => p.dono === dono).map(semDono).sort((a, b) => b.criado - a.criado);
      return res.status(200).json({ pedidos: mine });
    }
    if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Método não permitido." }); }

    const b = L.body(req);
    const acao = String(b.acao || "");

    // ----- ações da equipe -----
    if (acao === "criar" || acao === "reenviar" || acao === "cancelar_meu") {
      if (!L.codigoOk(b)) return res.status(401).json({ error: "Código da equipe incorreto." });
      const dono = String(b.dono || "");
      if (!TOK.test(dono)) return res.status(400).json({ error: "Aparelho não identificado." });
      if (acao === "cancelar_meu") {
        const p = await L.hget("pedidos", String(b.id || ""));
        if (!p || p.dono !== dono) return res.status(404).json({ error: "Pedido não encontrado." });
        if (!["aguardando", "devolvida"].includes(p.status)) return res.status(400).json({ error: "Esse pedido já foi tratado." });
        Object.assign(p, { status: "cancelada", resp: "Cancelado por quem pediu.", atualizado: Date.now(), por: p.nome });
        await L.hset("pedidos", p.id, p);
        return res.status(200).json({ ok: true, pedido: semDono(p) });
      }
      const campos = {
        nome: L.txt(b.nome, 40), fone: String(b.fone || "").replace(/\D/g, "").slice(0, 15),
        local: L.txt(b.local, 80), desc: L.txt(b.desc, 600), oficina: L.txt(b.oficina, 40),
        prio: L.PR.includes(b.prio) ? b.prio : "",
      };
      if (!campos.nome) return res.status(400).json({ error: "Informe seu nome." });
      if (!campos.desc) return res.status(400).json({ error: "Descreva o que precisa ser feito." });
      if (acao === "criar") {
        const p = { id: rid(), dono, ...campos, status: "aguardando", criado: Date.now(), atualizado: Date.now(), ss: "", resp: "" };
        await L.hset("pedidos", p.id, p);
        return res.status(200).json({ ok: true, pedido: semDono(p) });
      }
      const p = await L.hget("pedidos", String(b.id || ""));
      if (!p || p.dono !== dono) return res.status(404).json({ error: "Pedido não encontrado." });
      if (p.status !== "devolvida") return res.status(400).json({ error: "Só dá para reenviar pedido devolvido." });
      Object.assign(p, campos, { status: "aguardando", atualizado: Date.now(), reenviado: Date.now() });
      await L.hset("pedidos", p.id, p);
      return res.status(200).json({ ok: true, pedido: semDono(p) });
    }

    // ----- ações do responsável -----
    if (!L.ADMIN) return res.status(403).json({ error: "Área do responsável desligada: falta a variável ADMIN_SENHA no Vercel." });
    if (!L.isAdmin(req)) return res.status(401).json({ error: "Senha incorreta." });
    const por = L.txt(b.by, 40) || "Responsável";

    if (acao === "nova_ss") {
      const ss = L.txt(b.ss, 20), desc = L.txt(b.desc, 600);
      if (!ss || !desc) return res.status(400).json({ error: "Informe o número e a descrição da SS." });
      const id = "d-" + rid();
      const extra = { ss, data: L.hojeCuiaba(), sol: L.txt(b.sol, 40) || por, desc, of: L.txt(b.oficina, 40) || "(em branco)", criado: Date.now() };
      await L.hset("extras", id, extra);
      const doc = L.consenso({ status: "pen", obs: "", by: por, at: Date.now(), votos: {}, prioOf: L.PR.includes(b.prio) ? b.prio : "", ref: { ss, desc: desc.slice(0, 300), sol: extra.sol, of: extra.of } });
      await L.hset("ss", id, doc);
      await L.log({ id, tipo: "aberta", ss, by: por });
      return res.status(200).json({ ok: true, id });
    }

    const p = await L.hget("pedidos", String(b.id || ""));
    if (!p || !PID.test(p.id)) return res.status(404).json({ error: "Pedido não encontrado." });

    if (acao === "abrir") {
      const ss = L.txt(b.ss, 20);
      if (!ss) return res.status(400).json({ error: "Informe o número da SS." });
      const of = L.txt(b.oficina, 40) || p.oficina || "(em branco)";
      const prio = L.PR.includes(b.prio) ? b.prio : p.prio;
      const id = "p-" + p.id;
      const desc = (p.local ? p.local + " – " : "") + p.desc;
      await L.hset("extras", id, { ss, data: L.hojeCuiaba(), sol: p.nome, desc, of, criado: p.criado, pedido: p.id });
      const cur = await L.hget("ss", id);
      if (!cur) {
        const votos = {};
        if (p.prio) votos[L.chave(p.nome)] = { n: p.nome, p: p.prio, at: p.criado };
        // se o responsável mudou a prioridade ao abrir, ela vira a oficial
        const prioOf = prio && prio !== p.prio ? prio : "";
        await L.hset("ss", id, L.consenso({ status: "pen", obs: "", by: por, at: Date.now(), votos, prioOf, ref: { ss, desc: desc.slice(0, 300), sol: p.nome, of } }));
      }
      Object.assign(p, { status: "aberta", ss, oficina: of, prio, atualizado: Date.now(), aberto: Date.now(), por, resp: L.txt(b.resp, 300) });
      await L.hset("pedidos", p.id, p);
      await L.log({ id, tipo: "aberta", ss, by: por });
      return res.status(200).json({ ok: true, pedido: semDono(p) });
    }
    if (acao === "devolver" || acao === "cancelar") {
      const resp = L.txt(b.resp, 300);
      if (acao === "devolver" && !resp) return res.status(400).json({ error: "Escreva o que falta para devolver." });
      Object.assign(p, { status: acao === "devolver" ? "devolvida" : "cancelada", resp, atualizado: Date.now(), por });
      await L.hset("pedidos", p.id, p);
      return res.status(200).json({ ok: true, pedido: semDono(p) });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) {
    return res.status(500).json({ error: "Erro no banco: " + e.message });
  }
};
