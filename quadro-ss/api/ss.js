// Quadro de SS: leitura rápida (1 viagem: versão + usuário + dados só se mudou) e ações em 2 viagens no máximo.
const L = require("./_lib");
const ID = /^(\d{3}-[0-9a-z]{1,12}|[pdv]-[a-z0-9]{6,30})$/;
const FOTO = /^[A-Za-z0-9_-]{10,80}$/;
const fotosOk = a => (Array.isArray(a) ? a : []).filter(x => FOTO.test(String(x))).slice(0, 6);

function podeStatus(u, d, row) {
  if (L.pode(u, "statusTodas")) return true;
  if (!L.pode(u, "status")) return false;
  if (d.exec && d.exec.id === u.id) return true;
  if (!u.setor) return true;
  return L.setorOf(row.of).some(s => s.toLowerCase() === u.setor.toLowerCase());
}

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    const q = req.query || {};
    if (req.method === "GET") {
      if (q.coment) {
        const c = await L.contexto(req, res, "ver", [["HGET", "coment", String(q.coment)]]); if (!c) return;
        const x = L.js(c.r[0]);
        return res.status(200).json({ itens: (x && x.itens) || [] });
      }
      const d = L.tokenDe(req);
      if (!d) return res.status(401).json({ error: "Sessão expirada. Entre novamente." });
      const s = await L.snap(d.u, q.rev, ["ss", "extras", "config"]);
      if (!L.valido(s.user, d)) return res.status(401).json({ error: "Sessão expirada. Entre novamente." });
      if (!s.dados) return res.status(200).json({ same: true, rev: s.rev });
      const data = {};
      for (const [k, v] of Object.entries(s.dados.ss)) data[k] = L.migrar(v);
      const g = s.dados.config.geral || {};
      return res.status(200).json({ rev: s.rev, data, extras: s.dados.extras, sla: { ...L.SLA_PADRAO, ...(g.sla || {}) } });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });

    const b = L.body(req);
    const id = String(b.id || ""), acao = String(b.acao || "");
    if (!ID.test(id)) return res.status(400).json({ error: "SS inválida." });
    const ehExtra = /^[pdv]-/.test(id);
    // viagem 1: usuário + documento da SS (+ dados extras e comentários quando precisa)
    const leit = [["HGET", "ss", id], ["HGET", "extras", ehExtra ? id : "-"]];
    if (acao === "comentar") leit.push(["HGET", "coment", id]);
    if (acao === "designar" || (acao === "programar" && b.uid)) leit.push(["HGET", "usuarios", String(b.uid || "-")]);
    const c = await L.contexto(req, res, "ver", leit); if (!c) return;
    const u = c.u;
    const extras = ehExtra ? { [id]: L.js(c.r[1]) } : {};
    const row = L.linha(id, extras);
    if (!row) return res.status(404).json({ error: "SS não encontrada." });
    const d = L.migrar(L.js(c.r[0]));
    const ent = { id, ss: row.ss, by: u.nome, uid: u.id, at: Date.now() };
    const neg = (m, s) => res.status(s || 403).json({ error: m });
    const escritas = [];

    if (acao === "status") {
      const v = String(b.valor || "");
      if (!L.ST.includes(v) || v === "exec" || v === "aos") return neg("Status inválido. Para concluir use 'Executada' (pede o fechamento).", 400);
      if (d.status === "aos") return neg("Esta SS ainda está aguardando O.S. Marque primeiro que ela virou O.S.", 400);
      if (!podeStatus(u, d, row)) return neg("Seu perfil não pode mudar o status desta SS.");
      if (d.status === "exec" && d.fech) d.fechAnt = [...(d.fechAnt || []), d.fech].slice(-5), d.fech = null;
      if (d.status !== v) d.stAt = Date.now();
      d.status = v; ent.status = v;
    } else if (acao === "os") { // a SS virou O.S. (número opcional) / corrigir número / desfazer
      if (b.desfazer) {
        if (!L.pode(u, "designar")) return neg("Só o responsável pode desfazer a O.S.");
        if (d.status === "exec") return neg("SS executada: reabra antes de desfazer a O.S.", 400);
        if (d.status !== "aos") d.stPrev = d.status;
        d.os = null; d.status = "aos"; d.stAt = Date.now(); ent.txt = "Voltou para Aguardando O.S.";
      } else {
        if (!podeStatus(u, d, row)) return neg("Seu perfil não pode registrar a O.S. desta SS.");
        const n = L.txt(b.n, 20), novo = d.status === "aos";
        d.os = { n, por: u.nome, uid: u.id, at: Date.now() };
        if (novo) {
          const v = String(b.status || "");
          d.status = L.ST.includes(v) && !["aos", "exec", "nn"].includes(v) ? v : d.stPrev && !["aos", "exec", "nn"].includes(d.stPrev) ? d.stPrev : "pen";
          delete d.stPrev; d.stAt = Date.now(); ent.status = d.status;
        }
        ent.txt = novo ? "Virou O.S." + (n ? " nº " + n : "") : "Nº da O.S.: " + (n || "—");
      }
    } else if (acao === "check") { // marca item do checklist
      if (!podeStatus(u, d, row) && !L.pode(u, "designar")) return neg("Seu perfil não pode marcar o checklist desta SS.");
      const i = Number(b.i);
      if (!Array.isArray(d.chk) || !d.chk[i]) return neg("Item não encontrado.", 400);
      d.chk[i] = b.ok ? { ...d.chk[i], ok: true, por: u.nome, at: Date.now() } : { t: d.chk[i].t, ok: false };
      ent.txt = (b.ok ? "Marcou " : "Desmarcou ") + "no checklist: " + d.chk[i].t;
    } else if (acao === "chk_set") { // define/edita o checklist
      if (!L.pode(u, "designar")) return neg("Só o responsável edita o checklist.");
      const itens = String(b.itens || "").split(/\n/).map(t => L.txt(t, 120)).filter(Boolean).slice(0, 30);
      const ant = {}; (d.chk || []).forEach(x => { ant[x.t] = x; });
      d.chk = itens.map(t => ant[t] || { t, ok: false });
      ent.txt = itens.length ? `Definiu checklist (${itens.length} itens)` : "Removeu o checklist";
    } else if (acao === "programar") { // programação da semana
      if (!L.pode(u, "designar")) return neg("Só o responsável programa as SS.");
      const dia = String(b.dia || "");
      if (dia && !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return neg("Data inválida.", 400);
      d.prog = dia;
      ent.txt = dia ? "Programou para " + dia.split("-").reverse().join("/") : "Tirou da programação";
      if (b.uid !== undefined) {
        const alvo = b.uid ? L.js(c.r[c.r.length - 1]) : null;
        if (b.uid && (!alvo || alvo.ativo === false)) return neg("Usuário não encontrado.", 400);
        const antes = d.exec && d.exec.id;
        d.exec = alvo ? { id: alvo.id, nome: alvo.nome } : null;
        if ((d.exec && d.exec.id) !== antes) ent.txt += alvo ? " · executante " + alvo.nome : " · sem executante";
      }
    } else if (acao === "fechar") {
      if (!L.pode(u, "fechar") || !podeStatus(u, d, row)) return neg("Seu perfil não pode concluir esta SS.");
      if (d.status === "aos") return neg("Esta SS ainda está aguardando O.S. Marque primeiro que ela virou O.S.", 400);
      const t = L.txt(b.txt, 600);
      if (!t) return neg("Descreva o serviço realizado.", 400);
      const horas = Math.max(0, Math.min(999, Number(String(b.horas || "0").replace(",", ".")) || 0));
      d.fech = { txt: t, horas, pecas: L.txt(b.pecas, 300), por: u.nome, uid: u.id, at: Date.now() };
      if (Array.isArray(d.chk) && d.chk.length) d.fech.chkPend = d.chk.filter(x => !x.ok).length;
      d.status = "exec"; d.stAt = Date.now();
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
    } else if (acao === "area") {
      if (!L.pode(u, "status")) return neg("Sem permissão para mudar a área.");
      d.area = L.txt(b.valor, 40); ent.txt = "Área: " + (d.area || "—");
    } else if (acao === "designar") {
      if (!L.pode(u, "designar")) return neg("Só o responsável designa o executante.");
      const alvo = b.uid ? L.js(c.r[c.r.length - 1]) : null;
      if (b.uid && (!alvo || alvo.ativo === false)) return neg("Usuário não encontrado.", 400);
      d.exec = alvo ? { id: alvo.id, nome: alvo.nome } : null;
      ent.txt = alvo ? "Designou para " + alvo.nome : "Removeu o executante";
    } else if (acao === "comentar") {
      if (!L.pode(u, "comentar")) return neg("Sem permissão.");
      const t = L.txt(b.txt, 600), fs = fotosOk(b.fotos);
      if (!t && !fs.length) return neg("Escreva o comentário.", 400);
      const cm = L.js(c.r[2]) || { itens: [] };
      cm.itens = [...cm.itens, { by: u.nome, uid: u.id, txt: t, fotos: fs, at: Date.now() }].slice(-200);
      cm.ref = { ss: row.ss, desc: (row.desc || "").slice(0, 120) };
      escritas.push(["HSET", "coment", id, JSON.stringify(cm)]);
      d.ncom = cm.itens.length;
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
    d.ref = { ss: row.ss, desc: (row.desc || "").slice(0, 300), sol: row.sol, of: L.setorOf(row.of).join(" / "), area: L.areaDe(row, d) };
    d.h = [ent, ...(d.h || [])].slice(0, 40); // histórico da SS dentro dela: abre na hora
    L.consenso(d);
    // avisos no celular (em paralelo com a gravação)
    const avisos = [];
    const resumo = `SS ${row.ss} – ${String(row.desc || "").slice(0, 110)}`;
    const execAntes = (L.migrar(L.js(c.r[0])).exec || {}).id;
    if (d.exec && d.exec.id !== u.id && d.exec.id !== execAntes && (acao === "designar" || acao === "programar"))
      avisos.push(L.pushPara([d.exec.id], { t: "SS designada para você", b: resumo + (d.prog ? " · programada " + d.prog.split("-").reverse().slice(0, 2).join("/") : ""), u: "/#tarefas", tag: "ss-" + id, urgente: d.prio === "urg" }));
    const sid = ehExtra && extras[id] && extras[id].sid;
    if (acao === "fechar" && sid && sid !== u.id)
      avisos.push(L.pushPara([sid], { t: `SS ${row.ss} concluída`, b: (row.desc || "").slice(0, 100) + " · por " + u.nome, u: "/#meus", tag: "ss-" + id }));
    // viagem 2: grava tudo de uma vez
    await Promise.all([L.multi([["HSET", "ss", id, JSON.stringify(d)], ...escritas, ["LPUSH", "historico", JSON.stringify(ent)]]), ...avisos.map(a => a.catch(() => 0))]);
    return res.status(200).json({ ok: true, doc: d });
  } catch (e) { return L.erro(res, e); }
};
