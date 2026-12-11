// Quadro de SS: leitura rápida (1 viagem: versão + usuário + dados só se mudou) e ações em 2 viagens no máximo.
const L = require("./_lib");
const ID = /^(\d{3}-[0-9a-z]{1,12}|[pdv]-[a-z0-9]{6,30})$/;
const FOTO = /^[A-Za-z0-9_-]{10,80}$/;
const fotosOk = a => (Array.isArray(a) ? a : []).filter(x => FOTO.test(String(x))).slice(0, 6);

// controles exigidos antes de iniciar SS com risco
const RISCOS = {
  eletrica: ["Equipamento bloqueado e etiquetado (LOTO)", "Ausência de tensão testada"],
  confinado: ["PET (permissão de entrada) emitida", "Atmosfera medida", "Vigia presente"],
  quente: ["PT de trabalho a quente emitida", "Extintor no local", "Área livre de inflamáveis"],
  altura: ["PT de trabalho em altura emitida", "Cinto e ancoragem conferidos"],
};
const tempoParar = (d, ate) => { const t = d.tempo; if (!t || !t.on) return; for (const [uid, ini] of Object.entries(t.on)) t.tot[uid] = (t.tot[uid] || 0) + Math.max(0, (ate || Date.now()) - ini); t.on = {}; };
const tempoTotal = d => d.tempo ? Object.values(d.tempo.tot || {}).reduce((a, b) => a + b, 0) + Object.values(d.tempo.on || {}).reduce((a, ini) => a + Math.max(0, Date.now() - ini), 0) : 0;

function podeStatus(u, d, row) {
  if (L.pode(u, "statusTodas")) return true;
  if (!L.pode(u, "status")) return false;
  if (d.exec && d.exec.id === u.id) return true;
  if (!u.setor) return true;
  return L.setorOf(row.of).some(s => s.toLowerCase() === u.setor.toLowerCase());
}

const pecaDe = p => ({ desc: L.txt(p.desc, 120), req: L.txt(p.req, 40), prev: /^\d{4}-\d{2}-\d{2}$/.test(String(p.prev || "")) ? p.prev : "" });
const controles = d => ["Área liberada pela operação", "EPIs conferidos", ...(d.risco || []).flatMap(r => RISCOS[r] || [])];
function seguro(d, b, u) { // sem risco marcado: passa direto; com risco: exige todos os itens confirmados
  if (!Array.isArray(d.risco) || !d.risco.length || d.seg) return true;
  const req = controles(d), ok = Array.isArray(b.seg) ? b.seg : [];
  if (!req.every(x => ok.includes(x))) return false;
  d.seg = { por: u.nome, at: Date.now(), itens: req };
  return true;
}
const normSS = s => String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
// importa do sistema da empresa (relatório de Solicitações do GATEC/PROMAN):
// itens [{ss, os, st, motivo, novo:{desc, sol, data, of, tag}}]
//   os   = nº da O.S. gerada ("" se a SS ainda aguarda geração)
//   st   = situação no GATEC já traduzida: "aos" | "pen" | "and" | "exec" | "nn"
// opções: status (atualiza a situação pelo GATEC), novas (cria no quadro as SS que não existem)
async function osLote(req, res, b) {
  const u = await L.exigir(req, res, "designar"); if (!u) return;
  const ST_OK = ["aos", "pen", "and", "exec", "nn"];
  const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, 3000).map(x => ({ ss: normSS(x.ss), ssTxt: L.txt(x.ss, 20), os: L.txt(x.os, 20), st: ST_OK.includes(x.st) ? x.st : "", motivo: L.txt(x.motivo, 200), novo: x.novo || null })).filter(x => x.ss);
  if (!itens.length) return res.status(400).json({ error: "Nenhuma linha com número de SS." });
  const opStatus = b.status !== false, opNovas = !!b.novas;
  const m = await L.hgetallMany(["ss", "extras"]);
  const rows = L.montar(m.ss, m.extras), porSS = {};
  rows.forEach(r => { (porSS[normSS(r.ss)] = porSS[normSS(r.ss)] || []).push(r); });
  const out = { marcadas: [], numero: [], status: [], novas: [], ja: 0, aguardando: 0, naoAchou: [] }, agora = Date.now();
  const paresSS = [], paresEx = [], viraram = []; let virouAgora = false;
  const aplicar = (d, it, ent, ehNova) => { // devolve true se mudou algo
    let mudou = false; const txt = [];
    if (it.os && (!d.os || d.status === "aos")) {
      d.os = { n: it.os, por: u.nome, uid: u.id, at: agora, imp: true };
      if (d.status === "aos") { d.status = d.stPrev && !["aos", "exec", "nn"].includes(d.stPrev) ? d.stPrev : "pen"; delete d.stPrev; d.stAt = agora; }
      txt.push("Virou O.S. nº " + it.os); if (!ehNova) { out.marcadas.push(it.ssTxt); virouAgora = true; } mudou = true;
    } else if (it.os && d.os && !d.os.n) { d.os = { ...d.os, n: it.os }; txt.push("Nº da O.S.: " + it.os); out.numero.push(it.ssTxt); mudou = true; }
    if ((opStatus || ehNova) && it.st && !["exec", "nn"].includes(d.status)) {
      const alvo = it.st;
      if (alvo === "nn" || (alvo === "exec" && (d.os || it.os)) || (alvo === "and" && d.status !== "aos" && d.status !== "and")) {
        if (alvo === "exec") d.fech = { txt: "Concluída no GATEC" + (it.os ? " (O.S. " + it.os + ")" : ""), horas: 0, pecas: "", por: "GATEC", at: agora };
        if (alvo === "nn" && !d.os) d.os = { n: "", auto: true };
        d.status = alvo; d.stAt = agora; ent.status = alvo;
        txt.push((alvo === "exec" ? "Concluída" : alvo === "nn" ? "Cancelada" : "Em andamento") + " no GATEC" + (it.motivo ? ": " + it.motivo : ""));
        if (!ehNova) out.status.push(it.ssTxt); mudou = true;
      }
    }
    if (mudou) ent.txt = txt.join(" · ") + " (importado do GATEC)";
    return mudou;
  };
  for (const it of itens) {
    const rs = porSS[it.ss];
    if (!rs) {
      if (opNovas && it.novo && it.st !== "nn") { // SS que existe no GATEC e ainda não está no quadro
        const n = it.novo, id = "d-" + L.rid();
        const extra = { ss: it.ssTxt, data: /^\d{2}\/\d{2}\/\d{2,4}$/.test(n.data || "") ? n.data : L.hojeBR(), sol: L.txt(n.sol, 40) || "GATEC", desc: (n.tag ? L.txt(n.tag, 30) + " – " : "") + (L.txt(n.desc, 600) || "(sem descrição)"), of: L.txt(n.of, 40) || "(em branco)", tag: L.txt(n.tag, 30).toUpperCase(), area: "", criado: agora, gatec: true };
        const d = L.migrar({ status: "aos", obs: "", votos: {}, by: u.nome, uid: u.id, at: agora, stAt: agora });
        const ent = { id, ss: extra.ss, tipo: "aberta", by: u.nome, uid: u.id, at: agora };
        aplicar(d, it, ent, true);
        d.ref = { ss: extra.ss, desc: extra.desc.slice(0, 300), sol: extra.sol, of: L.setorOf(extra.of).join(" / "), area: "" }; d.h = [ent];
        paresEx.push([id, extra]); paresSS.push([id, d]); out.novas.push(it.ssTxt);
        porSS[it.ss] = [{ id, ss: extra.ss, d }];
      } else out.naoAchou.push(it.ssTxt);
      continue;
    }
    for (const r of rs) {
      const d = r.d, ent = { id: r.id, ss: r.ss, by: u.nome, uid: u.id, at: agora };
      virouAgora = false;
      if (!aplicar(d, it, ent, false)) { if (d.status === "aos" && !it.os) out.aguardando++; else out.ja++; continue; }
      d.by = u.nome; d.uid = u.id; d.at = agora;
      d.ref = { ss: r.ss, desc: String(r.desc || "").slice(0, 300), sol: r.sol, of: L.setorOf(r.of).join(" / "), area: L.areaDe(r, d) };
      d.h = [ent, ...(d.h || [])].slice(0, 40);
      paresSS.push([r.id, d]);
      if (virouAgora) viraram.push({ id: r.id, ss: r.ss, os: d.os.n, desc: r.desc, status: d.status, exec: d.exec && d.exec.nome });
    }
  }
  // e-mail para quem pediu: um por pessoa, com a lista das SS dela que viraram O.S.
  const avisarDonos = async () => {
    if (!viraram.length) return;
    const [mp, cr] = await L.multi([["HGETALL", "pedidos"], ["HGET", "config", "geral"]]);
    const cfg = L.js(cr) || {}, peds = L.mapa(mp), dono = {};
    Object.values(peds).forEach(p => { if (p && p.status === "aberta" && p.uid !== "sistema") dono[p.ssid || "p-" + p.id] = p.uid; });
    Object.entries(m.extras || {}).forEach(([id, x]) => { const e = L.js(x) || x; if (e && e.sid) dono[id] = e.sid; });
    const por = {}; viraram.forEach(v => { const uid = dono[v.id]; if (uid) (por[uid] = por[uid] || []).push(v); });
    if (!Object.keys(por).length) return;
    const us = await L.usuarios();
    await Promise.all(Object.entries(por).map(([uid, l]) => L.emailVirouOS(us[uid], l, cfg, L.siteDe(req, cfg)).catch(() => "")));
  };
  if (paresEx.length) await L.hmset("extras", paresEx);
  if (paresSS.length) {
    await L.hmset("ss", paresSS);
    await avisarDonos().catch(() => {});
    await L.log({ tipo: "ss", by: u.nome, uid: u.id, txt: `Importou do GATEC: ${out.marcadas.length} viraram O.S., ${out.numero.length} receberam nº, ${out.status.length} tiveram a situação atualizada, ${out.novas.length} SS novas` });
  }
  const uniq = a => [...new Set(a)];
  return res.status(200).json({ ok: true, marcadas: uniq(out.marcadas), numero: uniq(out.numero), status: uniq(out.status), novas: uniq(out.novas), ja: out.ja, aguardando: out.aguardando, naoAchou: uniq(out.naoAchou).slice(0, 200) });
}

// ---------- novidade na SS: avisa os envolvidos (quem pediu, executante e supervisor da oficina)
const semAcento = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const NOVIDADE = ["comentar", "foto", "status", "fechar", "os", "designar", "peca", "confirmar", "obs"];
async function avisarEnvolvidos({ req, u, id, row, d, acao, b, ehExtra, extras, jaPush }) {
  const [pr, cr] = await L.multi([["HGET", "pedidos", id.startsWith("p-") ? id.slice(2) : "-"], ["HGET", "config", "geral"]]);
  const cfg = L.js(cr) || {}; if (cfg.avisoNovidades === false) return;
  const ped = L.js(pr), us = await L.usuarios();
  const dono = (ehExtra && extras[id] && extras[id].sid) || (ped && ped.uid !== "sistema" && ped.uid) || "";
  const setores = L.setorOf(row.of).map(semAcento);
  const sup = Object.values(us).filter(x => x && x.ativo !== false && ["gestor", "responsavel", "admin"].includes(x.perfil) && x.setor && setores.includes(semAcento(x.setor))).map(x => x.id);
  const alvo = new Set([dono, d.exec && d.exec.id, ...sup].filter(Boolean)); alvo.delete(u.id);
  if (acao === "os") alvo.delete(dono); // quem pediu já recebe o e-mail "sua SS virou O.S."
  if (!alvo.size) return;
  const n1 = u.nome.split(" ")[0];
  const fs = Array.isArray(b.fotos) ? b.fotos.length : 0;
  const nov = {
    comentar: ["novo comentário", `${u.nome}: “${L.txt(b.txt, 300)}”${fs ? ` (+${fs} foto${fs > 1 ? "s" : ""})` : ""}`],
    foto: ["foto nova", `${u.nome} anexou ${fs} foto${fs > 1 ? "s" : ""} (${b.tipo === "depois" ? "depois do serviço" : "problema / antes"})`],
    status: ["status mudou", `Agora: ${L.ST_NOME[d.status]}${d.status === "peca" && d.peca && d.peca.desc ? " – " + d.peca.desc : ""}`],
    fechar: ["concluída", `Concluída por ${u.nome}: ${d.fech ? d.fech.txt : ""}`],
    os: ["virou O.S.", `Virou O.S.${d.os && d.os.n ? " nº " + d.os.n : ""}`],
    designar: ["executante definido", `Executante: ${d.exec ? d.exec.nome : "nenhum"}`],
    peca: ["peça atualizada", [d.peca && d.peca.desc, d.peca && d.peca.req && "req. " + d.peca.req, d.peca && d.peca.prev && "previsão " + d.peca.prev.split("-").reverse().join("/")].filter(Boolean).join(" · ") || "Peça atualizada"],
    confirmar: [b.ok ? "quem pediu confirmou" : "reaberta por quem pediu", b.ok ? `${u.nome} confirmou que ficou resolvido` : `${u.nome} reabriu: ${L.txt(b.motivo, 200)}`],
    obs: ["observação", `Observação: ${d.obs || "(apagada)"}`],
  }[acao];
  if (!nov) return;
  const site = L.siteDe(req, cfg), link = site ? site + "/#ss/" + encodeURIComponent(id) : "";
  const papel = uid => uid === dono ? "você pediu esta SS" : d.exec && uid === d.exec.id ? "você é o executante" : "supervisor da oficina";
  const tarefas = [];
  for (const uid of alvo) {
    const x = us[uid]; if (!x) continue;
    if (L.emailOk(x) && x.avisoNovidades !== false)
      tarefas.push(L.email(x.email, `SS ${row.ss} – ${nov[0]} (${n1})`, L.emailSimples(`SS ${row.ss}: ${nov[0]}`, [["Novidade", nov[1]], ["Serviço", row.desc], ["Situação", L.ST_NOME[d.status]], ["O.S.", d.os && d.os.n], ["Executante", d.exec && d.exec.nome], ["Por que recebeu", papel(uid)]], link)).catch(() => ""));
  }
  const pushAlvo = [...alvo].filter(x => !(jaPush || []).includes(x));
  if (pushAlvo.length) tarefas.push(L.pushPara(pushAlvo, { t: `SS ${row.ss}: ${nov[0]}`, b: nov[1].slice(0, 140), u: "/#ss/" + id, tag: "ss-" + id }).catch(() => 0));
  await Promise.all(tarefas);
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
    if (b.acao === "os_lote") return osLote(req, res, b);
    const id = String(b.id || ""), acao = String(b.acao || "");
    if (!ID.test(id)) return res.status(400).json({ error: "SS inválida." });
    const ehExtra = /^[pdv]-/.test(id);
    // viagem 1: usuário + documento da SS (+ dados extras e comentários quando precisa)
    let avisoOS = false;
    const leit = [["HGET", "ss", id], ["HGET", "extras", ehExtra ? id : "-"]];
    if (acao === "comentar") leit.push(["HGET", "coment", id]);
    if (acao === "confirmar") leit.push(["HGET", "pedidos", id.startsWith("p-") ? id.slice(2) : "-"]);
    if (acao === "os") leit.push(["HGET", "pedidos", id.startsWith("p-") ? id.slice(2) : "-"], ["HGET", "config", "geral"]);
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
      if (v === "and" && !seguro(d, b, u)) return res.status(400).json({ error: "Confirme os itens de segurança antes de iniciar.", seg: controles(d) });
      if (v === "peca" && b.peca) d.peca = pecaDe(b.peca);
      if (v !== "and") tempoParar(d);
      if (d.status === "exec" && d.fech) d.fechAnt = [...(d.fechAnt || []), d.fech].slice(-5), d.fech = null;
      if (d.status !== v) d.stAt = Date.now();
      d.status = v; ent.status = v;
    } else if (acao === "peca") { // qual peça, requisição e previsão (tudo opcional)
      if (!podeStatus(u, d, row) && !L.pode(u, "designar")) return neg("Sem permissão.");
      d.peca = pecaDe(b.peca || {}); ent.txt = "Peça: " + [d.peca.desc, d.peca.req && "req. " + d.peca.req, d.peca.prev && "previsão " + d.peca.prev.split("-").reverse().join("/")].filter(Boolean).join(" · ");
    } else if (acao === "risco") { // riscos da SS (exigem confirmação de segurança ao iniciar)
      if (!podeStatus(u, d, row) && !L.pode(u, "designar")) return neg("Sem permissão.");
      d.risco = (Array.isArray(b.itens) ? b.itens : []).filter(x => RISCOS[x]);
      if (!d.risco.length) d.seg = null;
      ent.txt = d.risco.length ? "Riscos: " + d.risco.join(", ") : "Sem riscos marcados";
    } else if (acao === "tempo") { // cronômetro de trabalho por executante
      if (!podeStatus(u, d, row)) return neg("Seu perfil não pode registrar tempo nesta SS.");
      if (!L.ABERTOS.includes(d.status) || d.status === "aos") return neg(d.status === "aos" ? "Marque primeiro que a SS virou O.S." : "SS encerrada.", 400);
      d.tempo = d.tempo || { on: {}, tot: {}, nomes: {} }; d.tempo.on = d.tempo.on || {}; d.tempo.tot = d.tempo.tot || {}; d.tempo.nomes = d.tempo.nomes || {};
      d.tempo.nomes[u.id] = u.nome;
      if (b.modo === "ini") {
        if (d.status !== "and") {
          if (!seguro(d, b, u)) return res.status(400).json({ error: "Confirme os itens de segurança antes de iniciar.", seg: controles(d) });
          d.status = "and"; d.stAt = Date.now(); ent.status = "and";
        }
        if (!d.tempo.on[u.id]) d.tempo.on[u.id] = Date.now();
        ent.txt = "Iniciou o trabalho";
      } else {
        const ini = d.tempo.on[u.id]; if (!ini) return neg("Seu cronômetro não está ligado.", 400);
        d.tempo.tot[u.id] = (d.tempo.tot[u.id] || 0) + Math.max(0, Date.now() - ini); delete d.tempo.on[u.id];
        ent.txt = "Pausou o trabalho (" + Math.round((Date.now() - ini) / 6e4) + " min)";
      }
    } else if (acao === "confirmar") { // quem pediu confirma se ficou resolvido
      const ex = extras[id] || {}, ped = L.js(c.r[c.r.length - 1]);
      const dono = ex.sid || (ped && ped.uid);
      if (!dono || dono !== u.id) return neg("Só quem pediu pode confirmar.");
      if (d.status !== "exec") return neg("A SS não está executada.", 400);
      if (b.ok) { d.conf = { ok: true, por: u.nome, at: Date.now() }; ent.txt = "Quem pediu confirmou: resolvido"; }
      else {
        const m = L.txt(b.motivo, 300); if (!m) return neg("Conte o que ainda está errado.", 400);
        d.conf = { ok: false, motivo: m, por: u.nome, at: Date.now() };
        if (d.fech) d.fechAnt = [...(d.fechAnt || []), d.fech].slice(-5);
        d.fech = null; d.status = "pen"; d.stAt = Date.now(); d.reab = (d.reab || 0) + 1; d.seg = null;
        ent.status = "pen"; ent.txt = "Quem pediu reabriu: " + m;
      }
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
        if (novo) avisoOS = true;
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
      tempoParar(d);
      const crono = Math.round(tempoTotal(d) / 36e4) / 10;
      const horas = Math.max(0, Math.min(999, Number(String(b.horas || "").replace(",", ".")) || crono || 0));
      d.fech = { txt: t, horas, pecas: L.txt(b.pecas, 300), por: u.nome, uid: u.id, at: Date.now() };
      if (Array.isArray(d.chk) && d.chk.length) d.fech.chkPend = d.chk.filter(x => !x.ok).length;
      d.status = "exec"; d.stAt = Date.now(); d.conf = null;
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
    if (avisoOS) { // e-mail e celular para quem pediu: "sua SS virou O.S."
      const ped = L.js(c.r[c.r.length - 2]), cfg = L.js(c.r[c.r.length - 1]) || {};
      const dono = (ehExtra && extras[id] && extras[id].sid) || (ped && ped.uid !== "sistema" && ped.uid);
      if (dono) avisos.push(L.usuarios().then(us => Promise.all([
        L.emailVirouOS(us[dono], [{ ss: row.ss, os: d.os.n, desc: row.desc, status: d.status, exec: d.exec && d.exec.nome }], cfg, L.siteDe(req, cfg)),
        dono !== u.id ? L.pushPara([dono], { t: `Sua SS ${row.ss} virou O.S.${d.os.n ? " " + d.os.n : ""}`, b: String(row.desc || "").slice(0, 110), u: "/#meus", tag: "ss-" + id }) : 0,
      ])));
    }
    const resumo = `SS ${row.ss} – ${String(row.desc || "").slice(0, 110)}`;
    const execAntes = (L.migrar(L.js(c.r[0])).exec || {}).id;
    if (d.exec && d.exec.id !== u.id && d.exec.id !== execAntes && (acao === "designar" || acao === "programar"))
      avisos.push(L.pushPara([d.exec.id], { t: "SS designada para você", b: resumo + (d.prog ? " · programada " + d.prog.split("-").reverse().slice(0, 2).join("/") : ""), u: "/#tarefas", tag: "ss-" + id, urgente: d.prio === "urg" }));
    const sid = ehExtra && extras[id] && extras[id].sid;
    if (acao === "fechar" && sid && sid !== u.id)
      avisos.push(L.pushPara([sid], { t: `SS ${row.ss} concluída – ficou resolvido?`, b: (row.desc || "").slice(0, 90) + " · por " + u.nome + ". Toque para confirmar.", u: "/#meus", tag: "ss-" + id }));
    if (acao === "confirmar" && !b.ok)
      avisos.push(L.usuarios().then(us => L.pushPara([...(d.exec ? [d.exec.id] : []), ...L.quemAbre(us)].filter(x => x !== u.id), { t: `SS ${row.ss} reaberta por quem pediu`, b: String(b.motivo || "").slice(0, 120), u: "/#quadro", tag: "ss-" + id, urgente: true })));
    if (NOVIDADE.includes(acao)) {
      const jaPush = [];
      if (d.exec && (acao === "designar")) jaPush.push(d.exec.id);
      if (acao === "fechar" && ehExtra && extras[id] && extras[id].sid) jaPush.push(extras[id].sid);
      avisos.push(avisarEnvolvidos({ req, u, id, row, d, acao, b, ehExtra, extras, jaPush }).catch(() => {}));
    }
    // viagem 2: grava tudo de uma vez
    await Promise.all([L.multi([["HSET", "ss", id, JSON.stringify(d)], ...escritas, ["LPUSH", "historico", JSON.stringify(ent)]]), ...avisos.map(a => a.catch(() => 0))]);
    return res.status(200).json({ ok: true, doc: d });
  } catch (e) { return L.erro(res, e); }
};
