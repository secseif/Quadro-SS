// Pedidos de SS: a equipe pede; o responsável abre no sistema da empresa e informa o número.
// Avisa por e-mail os gestores e o grupo de WhatsApp quando chega um pedido e quando a SS é aberta.
const L = require("./_lib");
const { gerarPreventivas } = require("./_prev");
const PID = /^[a-z0-9]{6,30}$/;
const FOTO = /^[A-Za-z0-9_-]{10,80}$/;
const fotosOk = a => (Array.isArray(a) ? a : []).filter(x => FOTO.test(String(x))).slice(0, 6);
const TAG = s => L.txt(s, 30).toUpperCase().replace(/[^A-Z0-9.\-/]/g, "");
const PRN = { "": "Sem prioridade", urg: "Urgente", imp: "Importante", nor: "Normal", bx: "Baixa" };
const PRE = { urg: "🔴", imp: "🟠", nor: "🟢", bx: "🔵", "": "⚪" };

// página simples aberta pelo link do e-mail "A atividade foi finalizada?" (confirma com um clique;
// o GET só mostra a pergunta, para que leitores automáticos de e-mail não respondam sozinhos)
const escH = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function pagina(res, titulo, corpo) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(200).send(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Quadro de SS</title>
<style>body{font-family:Arial,sans-serif;background:#f5f7f4;color:#18201a;margin:0;padding:24px}.c{max-width:520px;margin:30px auto;background:#fff;border:1px solid #e2e8df;border-radius:12px;padding:24px}h1{color:#1d6b38;font-size:21px;margin:0 0 10px}button{font:inherit;padding:11px 16px;border-radius:7px;border:1px solid #1d6b38;cursor:pointer;margin:6px 8px 0 0}.s{background:#1d6b38;color:#fff}.n{background:#fff;color:#1d6b38}a{color:#1d6b38}p{line-height:1.5}</style></head>
<body><div class="c"><h1>${escH(titulo)}</h1>${corpo}<p style="margin-top:20px"><a href="/">Abrir o Quadro de SS</a></p></div></body></html>`);
}
async function respostaEmail(req, res) {
  const b = req.method === "POST" ? L.body(req) : req.query || {};
  const d0 = L.verificar(String(b.respEmail || ""));
  if (!d0 || !d0.rs) return pagina(res, "Link vencido", "<p>Este link não vale mais. Responda pelo Quadro de SS, em Meus pedidos.</p>");
  const [sr, er] = await L.multi([["HGET", "ss", d0.rs], ["HGET", "extras", /^[pdv]-/.test(d0.rs) ? d0.rs : "-"]]);
  const row = L.linha(d0.rs, /^[pdv]-/.test(d0.rs) ? { [d0.rs]: L.js(er) } : {});
  if (!row) return pagina(res, "SS não encontrada", "<p>Esta SS não está mais no quadro.</p>");
  const d = L.migrar(L.js(sr));
  const cab = `<p><b>SS ${escH(row.ss)}</b><br>${escH(row.desc)}</p>`;
  if (d.status === "exec" || d.status === "nn") return pagina(res, "Esta SS já foi encerrada", cab + "<p>A manutenção já registrou a conclusão. Obrigado!</p>");
  const r = b.r === "sim" ? "sim" : "nao";
  if (req.method !== "POST") return pagina(res, "A atividade foi finalizada?", cab + `<form method="post" action="/api/pedidos"><input type="hidden" name="respEmail" value="${escH(b.respEmail)}">
<button class="s" name="r" value="sim"${r === "sim" ? " autofocus" : ""}>Sim, foi finalizada</button><button class="n" name="r" value="nao"${r === "nao" ? " autofocus" : ""}>Não, ainda não</button></form>`);
  const us = await L.usuarios(true), u = us[d0.u] || { nome: "Quem pediu" };
  const agora = Date.now(), ent = { id: d0.rs, ss: row.ss, by: u.nome, uid: d0.u, at: agora };
  d.solFim = r === "sim" ? { at: agora, por: u.nome } : { nao: true, at: agora, por: u.nome };
  ent.txt = r === "sim" ? "Quem pediu informou que a atividade já foi finalizada (falta concluir no quadro)" : "Quem pediu informou que a atividade ainda não foi finalizada";
  d.h = [ent, ...(d.h || [])].slice(0, 40);
  d.ref = d.ref || { ss: row.ss, desc: String(row.desc || "").slice(0, 300), sol: row.sol, of: L.setorOf(row.of).join(" / "), area: L.areaDe(row, d) };
  await Promise.all([
    L.multi([["HSET", "ss", d0.rs, JSON.stringify(d)], ["LPUSH", "historico", JSON.stringify(ent)]]),
    L.avisarEnvolvidos({ req, u: { ...u, id: d0.u }, id: d0.rs, row, d, acao: "solfim", b: { r }, sid: (L.js(er) || {}).sid }).catch(() => {}),
  ]);
  return pagina(res, "Obrigado!", cab + (r === "sim" ? "<p>Avisamos a manutenção para conferir e concluir a SS no quadro.</p>" : "<p>Anotado. A manutenção continua com a SS em aberto.</p>"));
}

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    const q0 = req.query || {};
    if (q0.respEmail || (req.method === "POST" && L.body(req).respEmail)) return respostaEmail(req, res);
    if (req.method === "GET") {
      const q = req.query || {};
      const c = await L.contexto(req, res, "ver", [["HGETALL", "pedidos"]]); if (!c) return;
      const todos = Object.values(L.mapa(c.r[0])).filter(Boolean);
      if (q.todos) {
        if (!L.pode(c.u, "abrir")) return res.status(403).json({ error: "Somente o responsável." });
        gerarPreventivas(false).catch(() => {});
        return res.status(200).json({ pedidos: todos.sort((a, b) => b.criado - a.criado) });
      }
      return res.status(200).json({ pedidos: todos.filter(p => p.uid === c.u.id).sort((a, b) => b.criado - a.criado) });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const b = L.body(req);
    const acao = String(b.acao || "");
    const campos = () => ({
      tag: TAG(b.tag), area: L.txt(b.area, 40), local: L.txt(b.local, 80), desc: L.txt(b.desc, 600), oficina: L.txt(b.oficina, 40),
      prio: L.PR.includes(b.prio) ? b.prio : "", fotos: fotosOk(b.fotos),
    });
    const notifica = ["criar", "abrir", "nova_ss"].includes(acao);
    const leit = [["HGET", "pedidos", PID.test(String(b.id || "")) ? String(b.id) : "-"]];
    if (notifica) leit.push(["HGET", "config", "geral"], ["HGETALL", "usuarios"], ["HGETALL", "push"]);
    if (b.exec) leit.push(["HGET", "usuarios", String(b.exec)]);
    const c = await L.contexto(req, res, "ver", leit); if (!c) return;
    const u = c.u;
    const p = L.js(c.r[0]);
    const cfg = notifica ? L.js(c.r[1]) || {} : {};
    const users = notifica ? L.mapa(c.r[2]) : {};
    const pushs = notifica ? L.mapa(c.r[3]) : {};
    const alvo = b.exec ? L.js(c.r[c.r.length - 1]) : null;
    const site = L.siteDe(req, cfg);
    const resumo = x => (x.tag ? x.tag + " – " : x.local ? x.local + " – " : "") + x.desc;

    if (acao === "criar") {
      if (!L.pode(u, "pedir")) return res.status(403).json({ error: "Sem permissão." });
      const cp = campos();
      if (!cp.desc) return res.status(400).json({ error: "Descreva o que precisa ser feito." });
      const np = { id: L.rid(), uid: u.id, nome: u.nome, fone: u.fone || "", ...cp, status: "aguardando", criado: Date.now(), atualizado: Date.now(), ss: "", resp: "" };
      const [, av] = await Promise.all([
        L.multi([["HSET", "pedidos", np.id, JSON.stringify(np)], ["LPUSH", "historico", JSON.stringify({ tipo: "pedido", by: u.nome, uid: u.id, at: Date.now(), txt: "Novo pedido: " + resumo(cp).slice(0, 90) })]]),
        L.avisar({ cfg, users, tipo: "pedido", assunto: `${u.nome} solicitou uma SS – ${cp.tag || cp.area || resumo(cp).slice(0, 40)}`, titulo: `${u.nome} solicitou uma SS`,
          linhas: [["Solicitante", u.nome], ["Equipamento", cp.tag], ["Área", cp.area], ["Local", cp.local], ["Serviço", cp.desc], ["Setor", cp.oficina], ["Prioridade", PRN[cp.prio]], ["Fotos", cp.fotos.length ? cp.fotos.length + " foto(s)" : ""]], link: site,
          zapTxt: `🛠️ *Nova solicitação de SS*\n${PRE[cp.prio]} ${PRN[cp.prio]}${cp.area ? " · Área " + cp.area : ""}\n*${resumo(cp)}*\nPedido por ${u.nome}${cp.oficina ? " · " + cp.oficina : ""}\nAguardando abertura: ${site}` }),
        L.pushPara(L.gestao(users).filter(x => x !== u.id), { t: `${u.nome.split(" ")[0]} solicitou uma SS`, b: resumo(cp).slice(0, 130), u: "/#gestao/pedidos", tag: "ped-" + np.id, urgente: cp.prio === "urg" }, pushs).catch(() => 0),
      ]);
      return res.status(200).json({ ok: true, pedido: np, avisos: av });
    }

    if (acao === "nova_ss" || acao === "abrir") {
      if (!L.pode(u, "abrir")) return res.status(403).json({ error: "Somente o responsável." });
      const ss = L.txt(b.ss, 20);
      if (!ss) return res.status(400).json({ error: "Informe o número da SS." });
      let chk = null, id, extra, votos = {}, prioOf = "", fotos = [], novoPed = null, solicitante = null, sol, area, of, desc, tag, prio;
      if (acao === "abrir") {
        if (!p) return res.status(404).json({ error: "Pedido não encontrado." });
        if (p.status !== "aguardando") return res.status(400).json({ error: "Esse pedido já foi tratado." });
        of = L.txt(b.oficina, 40) || p.oficina || ""; prio = L.PR.includes(b.prio) ? b.prio : p.prio;
        area = L.txt(b.area, 40) || p.area || ""; tag = p.tag || ""; sol = p.nome; desc = resumo(p);
        id = "p-" + p.id;
        extra = { ss, data: L.hojeBR(p.criado), sol, desc, of: of || "(em branco)", tag, area, criado: p.criado, pedido: p.id, sid: p.uid !== "sistema" ? p.uid : "" };
        solicitante = p.uid !== "sistema" ? users[p.uid] : null;
        if (p.prio && p.uid !== "sistema") votos[p.uid] = { n: p.nome, p: p.prio, at: p.criado };
        prioOf = prio && (prio !== p.prio || p.uid === "sistema") ? prio : "";
        fotos = (p.fotos || []).map(f => ({ id: f, tipo: "antes", by: p.nome, at: p.criado }));
        chk = Array.isArray(p.chk) ? p.chk.slice(0, 30).map(t => ({ t: L.txt(t, 120), ok: false })) : null;
        novoPed = { ...p, ssid: "p-" + p.id, status: "aberta", ss, oficina: of, area, prio, atualizado: Date.now(), aberto: Date.now(), por: u.nome, resp: L.txt(b.resp, 300) };
      } else {
        desc = L.txt(b.desc, 600);
        if (!desc) return res.status(400).json({ error: "Informe a descrição da SS." });
        const solU = b.solId ? users[String(b.solId)] : null; // solicitante cadastrado (pedido feito pessoalmente)
        if (b.solId && (!solU || solU.ativo === false)) return res.status(400).json({ error: "Solicitante não encontrado." });
        tag = TAG(b.tag); of = L.txt(b.oficina, 40) || "(em branco)"; sol = solU ? solU.nome : L.txt(b.sol, 40) || u.nome; area = L.txt(b.area, 40);
        prio = L.PR.includes(b.prio) ? b.prio : ""; prioOf = prio;
        const descPura = desc;
        desc = (tag ? tag + " – " : "") + desc;
        id = "d-" + L.rid();
        extra = { ss, data: L.hojeBR(), sol, desc, of, tag, area, criado: Date.now() };
        if (solU) { // aparece em "Meus pedidos" da pessoa como SS já aberta
          const pid = L.rid();
          novoPed = { id: pid, uid: solU.id, nome: solU.nome, fone: solU.fone || "", tag, area, local: "", desc: descPura, oficina: of === "(em branco)" ? "" : of, prio, fotos: [],
            status: "aberta", ss, criado: Date.now(), atualizado: Date.now(), aberto: Date.now(), por: u.nome, resp: "", direto: true };
          novoPed.ssid = id; extra.pedido = pid; extra.sid = solU.id;
          solicitante = solU;
        }
      }
      const ent = { id, ss, tipo: "aberta", by: u.nome, uid: u.id, at: Date.now() };
      const doc = L.consenso({
        status: "pen", obs: "", by: u.nome, uid: u.id, at: Date.now(), votos, prioOf, area,
        exec: alvo && alvo.ativo !== false ? { id: alvo.id, nome: alvo.nome } : null, fotos, stAt: Date.now(),
        ...(b.virouOS ? { os: { n: L.txt(b.os, 20), por: u.nome, uid: u.id, at: Date.now() } } : { status: "aos" }), ...(chk && chk.length ? { chk } : {}),
        ref: { ss, desc: desc.slice(0, 300), sol, of: L.setorOf(of).join(" / "), area }, h: [ent],
      });
      const esc = [["HSET", "extras", id, JSON.stringify(extra)], ["HSET", "ss", id, JSON.stringify(doc)], ["LPUSH", "historico", JSON.stringify(ent)]];
      if (novoPed) esc.push(["HSET", "pedidos", novoPed.id, JSON.stringify(novoPed)]);
      const pr = doc.prio;
      const avisoSol = async () => { // e-mail para quem pediu (pelo sistema ou pessoalmente)
        if (!solicitante || !L.emailOk(solicitante) || cfg.avisoSolicitanteEmail === false) return "";
        return L.email(solicitante.email, `Sua solicitação virou a SS ${ss}`, L.emailSimples(`Sua solicitação foi aberta: SS ${ss}`,
          [["Nº da SS", ss], ["O.S.", doc.os ? (doc.os.n ? "nº " + doc.os.n : "já virou O.S.") : "aguardando virar O.S. (você será avisado)"], ["Serviço", desc], ["Área", area], ["Setor", L.setorOf(of).join(" / ")], ["Prioridade", PRN[pr]], ["Executante", doc.exec && doc.exec.nome], ["Aberta por", u.nome]], site ? site + "/#meus" : "")).then(() => "e-mail solicitante ok", e => "erro e-mail solicitante: " + e.message);
      };
      const [, av, avs] = await Promise.all([
        L.multi(esc),
        L.avisar({ cfg, users, tipo: "abertura", assunto: `${u.nome} registrou a SS ${ss}${doc.os ? " (já é O.S." + (doc.os.n ? " " + doc.os.n : "") + ")" : ""} – ${tag || area || sol}`, titulo: `${u.nome} registrou a SS ${ss}`,
          linhas: [["Nº da SS", ss], ["O.S.", doc.os ? (doc.os.n ? "nº " + doc.os.n : "já virou O.S.") : "aguardando virar O.S."], ["Serviço", desc], ["Solicitante", sol], ["Área", area], ["Setor", L.setorOf(of).join(" / ")], ["Prioridade", PRN[pr]], ["Executante", doc.exec && doc.exec.nome], ["Aberta por", u.nome]], link: site,
          zapTxt: `✅ *SS ${ss} aberta*\n${PRE[pr]} ${PRN[pr]}${area ? " · Área " + area : ""}\n*${desc}*\nSolicitante: ${sol}${doc.exec ? "\nExecutante: " + doc.exec.nome : ""}\n${site}` }),
        avisoSol(),
        L.pushPara(L.gestao(users).filter(x => x !== u.id && x !== (solicitante && solicitante.id) && x !== (doc.exec && doc.exec.id)), { t: `${u.nome.split(" ")[0]} registrou a SS ${ss}${doc.os ? " (O.S." + (doc.os.n ? " " + doc.os.n : "") + ")" : ""}`, b: `${sol}: ${desc.slice(0, 110)}`, u: "/#ss/" + id, tag: "ss-" + id }, pushs).catch(() => 0),
        solicitante && solicitante.id !== u.id ? L.pushPara([solicitante.id], { t: `Sua solicitação virou a SS ${ss}`, b: desc.slice(0, 120), u: "/#meus", tag: "ss-" + id }, pushs).catch(() => 0) : 0,
        doc.exec && doc.exec.id !== u.id ? L.pushPara([doc.exec.id], { t: "SS designada para você", b: `SS ${ss} – ${desc.slice(0, 110)}`, u: "/#tarefas", tag: "ss-" + id, urgente: pr === "urg" }, pushs).catch(() => 0) : 0,
      ]);
      return res.status(200).json({ ok: true, id, pedido: novoPed, avisos: av, avisoSolicitante: avs ? (avs.startsWith("erro") ? avs : "enviado") : (solicitante && !solicitante.email ? "sem e-mail" : "") });
    }

    if (!p) return res.status(404).json({ error: "Pedido não encontrado." });
    if (acao === "reenviar" || acao === "cancelar_meu") {
      if (p.uid !== u.id) return res.status(403).json({ error: "Esse pedido não é seu." });
      if (acao === "cancelar_meu") {
        if (!["aguardando", "devolvida"].includes(p.status)) return res.status(400).json({ error: "Esse pedido já foi tratado." });
        Object.assign(p, { status: "cancelada", resp: "Cancelado por quem pediu.", atualizado: Date.now(), por: u.nome });
      } else {
        if (p.status !== "devolvida") return res.status(400).json({ error: "Só dá para reenviar pedido devolvido." });
        const cp = campos();
        if (!cp.desc) return res.status(400).json({ error: "Descreva o que precisa ser feito." });
        Object.assign(p, cp, { status: "aguardando", atualizado: Date.now(), reenviado: Date.now() });
      }
      await L.multi([["HSET", "pedidos", p.id, JSON.stringify(p)]]);
      return res.status(200).json({ ok: true, pedido: p });
    }
    if (!L.pode(u, "abrir")) return res.status(403).json({ error: "Somente o responsável." });
    if (acao === "devolver" || acao === "cancelar") {
      const resp = L.txt(b.resp, 300);
      if (acao === "devolver" && !resp) return res.status(400).json({ error: "Escreva o que falta para devolver." });
      Object.assign(p, { status: acao === "devolver" ? "devolvida" : "cancelada", resp, atualizado: Date.now(), por: u.nome });
      await L.multi([["HSET", "pedidos", p.id, JSON.stringify(p)]]);
      return res.status(200).json({ ok: true, pedido: p });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) { return L.erro(res, e); }
};
