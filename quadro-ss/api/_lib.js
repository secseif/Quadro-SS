// Núcleo da API do Quadro de SS: armazenamento, segurança, perfis e regras de negócio.
// Arquivos que começam com "_" não viram rota no Vercel.
const crypto = require("crypto");
const CADERNO = require("../caderno.json");

// ---------------------------------------------------------------- armazenamento
const PLANILHA = (process.env.PLANILHA_URL || "").trim();
const SEGREDO = (process.env.PLANILHA_SEGREDO || "").trim();
const R_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const R_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ADMIN = (process.env.ADMIN_SENHA || "").trim();

async function gas(cmd) {
  const r = await fetch(PLANILHA, {
    method: "POST", redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ segredo: SEGREDO, cmd }),
  });
  const t = await r.text();
  let j;
  try { j = JSON.parse(t); } catch (e) { throw new Error("A planilha não respondeu. Confira PLANILHA_URL e se a implantação está para 'Qualquer pessoa'."); }
  if (j.error) throw new Error(j.error);
  return j.result;
}
async function redis(cmd) {
  const r = await fetch(R_URL, { method: "POST", headers: { Authorization: "Bearer " + R_TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const temBanco = () => !!(PLANILHA || (R_URL && R_TOKEN));
const fetchT = (u, o, ms) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms || 15000); return fetch(u, { ...o, signal: c.signal }).finally(() => clearTimeout(t)); };
const cmd = c => (PLANILHA ? gas(c) : redis(c));

function plano(arr) {
  const out = {};
  for (let i = 0; i < (arr || []).length; i += 2) { try { out[arr[i]] = JSON.parse(arr[i + 1]); } catch (e) {} }
  return out;
}
const hgetall = async k => plano(await cmd(["HGETALL", k]));
async function hgetallMany(keys) {
  if (PLANILHA) { const r = await gas(["MGETALL", keys]); const o = {}; keys.forEach(k => (o[k] = plano(r[k]))); return o; }
  const vals = await Promise.all(keys.map(k => redis(["HGETALL", k])));
  const o = {}; keys.forEach((k, i) => (o[k] = plano(vals[i]))); return o;
}
async function hget(k, f) { const v = await cmd(["HGET", k, f]); return v ? JSON.parse(v) : null; }
async function hset(k, f, obj) { await cmd(["HSET", k, f, JSON.stringify(obj)]); if (!PLANILHA) await redis(["INCR", "rev"]); }
async function hdel(k, f) { await cmd(["HDEL", k, f]); if (!PLANILHA) await redis(["INCR", "rev"]); }
// várias operações numa única viagem até a planilha (muito mais rápido)
async function multi(cmds) {
  if (PLANILHA) { const r = await gas(["MULTI", cmds]); r.forEach(x => { if (x && x.erro) throw new Error(x.erro); }); return r; }
  const out = [];
  for (const c of cmds) { out.push(await redis(c)); if (["HSET", "HDEL"].includes(c[0])) await redis(["INCR", "rev"]); }
  return out;
}
const js = v => { try { return v ? JSON.parse(v) : null; } catch (e) { return null; } };
const mapa = arr => plano(arr || []);
async function hmset(k, pares) {
  if (PLANILHA) return gas(["HMSET", k, pares.map(([a, o]) => [a, JSON.stringify(o)])]);
  for (const [a, o] of pares) await redis(["HSET", k, a, JSON.stringify(o)]);
  await redis(["INCR", "rev"]); return pares.length;
}
async function snap(uid, revCli, keys) {
  if (PLANILHA) {
    const r = await gas(["SNAP", { rev: String(revCli || ""), uid, keys }]);
    const o = { rev: String(r.rev), user: js(r.user) };
    if (r.dados) { o.dados = {}; keys.forEach(k => (o.dados[k] = plano(r.dados[k]))); }
    return o;
  }
  const [rv, us] = await Promise.all([redis(["GET", "rev"]), redis(["HGET", "usuarios", uid])]);
  const o = { rev: String(rv || "0"), user: js(us) };
  if (String(revCli) !== o.rev) o.dados = await hgetallMany(keys);
  return o;
}
async function rev() { return String(PLANILHA ? await gas(["REV"]) : (await redis(["GET", "rev"])) || "0"); }
async function log(e) {
  await cmd(["LPUSH", "historico", JSON.stringify({ ...e, at: e.at || Date.now() })]);
  if (!PLANILHA) await redis(["LTRIM", "historico", "0", "9999"]);
}
async function historico(n) {
  const arr = (await cmd(["LRANGE", "historico", "0", String(n || 4999)])) || [];
  const out = []; for (const s of arr) { try { out.push(JSON.parse(s)); } catch (e) {} }
  return out;
}
function exigePlanilha() { if (!PLANILHA) throw Object.assign(new Error("Fotos e e-mails precisam da Planilha Google configurada (PLANILHA_URL)."), { status: 400 }); }
async function upload(b64, mime, nome) { exigePlanilha(); return gas(["UPLOAD", nome, mime, b64]); }
async function foto(id) { exigePlanilha(); return gas(["FOTO", id]); }
async function backup(manter) { exigePlanilha(); return gas(["BACKUP", { manter: manter || 8 }]); }
async function email(to, assunto, html, pdf, nomePdf) { exigePlanilha(); return gas(["EMAIL", { to, assunto, html, pdf: !!pdf, nomePdf: nomePdf || "relatorio.pdf" }]); }

// ---------------------------------------------------------------- utilidades
const txt = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
function body(req) {
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = Object.fromEntries(new URLSearchParams(b)); } }
  return b && typeof b === "object" ? b : {};
}
const rid = () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
function hojeISO(d) {
  const x = new Date((d || Date.now()) - 4 * 3600e3); // Cuiabá (UTC-4)
  return x.toISOString().slice(0, 10);
}
function hojeBR(d) { const [y, m, dd] = hojeISO(d).split("-"); return `${dd}/${m}/${y.slice(2)}`; }
function dataBR(s) { // "dd/mm/yy" -> ms (meia-noite de Cuiabá)
  const m = /^(\d{2})\/(\d{2})\/(\d{2,4})$/.exec(s || "");
  if (!m) return 0;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  return Date.UTC(y, m[2] - 1, +m[1], 4);
}
function erro(res, e) {
  const st = e.status || 500;
  return res.status(st).json({ error: st === 500 ? "Erro no servidor: " + e.message : e.message });
}
function semBanco(res) {
  if (temBanco()) return false;
  res.status(500).json({ error: "Planilha não conectada. Configure PLANILHA_URL e PLANILHA_SEGREDO no Vercel (veja o LEIA-ME) e faça Redeploy." });
  return true;
}
function cabecalhos(res) { res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Content-Type-Options", "nosniff"); }

// ---------------------------------------------------------------- segurança: PIN, token, perfis
const SESSAO = (process.env.SESSION_SECRET || "").trim() || crypto.createHash("sha256").update("qss|" + SEGREDO + "|" + ADMIN + "|" + (R_TOKEN || "")).digest("hex");
const b64u = b => Buffer.from(b).toString("base64url");
function assinar(dados, dias) {
  const p = b64u(JSON.stringify({ ...dados, e: Date.now() + (dias || 30) * 864e5 }));
  const s = crypto.createHmac("sha256", SESSAO).update(p).digest("base64url");
  return p + "." + s;
}
function verificar(tok) {
  const [p, s] = String(tok || "").split(".");
  if (!p || !s) return null;
  const esp = crypto.createHmac("sha256", SESSAO).update(p).digest("base64url");
  const a = Buffer.from(s), b = Buffer.from(esp);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const d = JSON.parse(Buffer.from(p, "base64url").toString()); return d.e > Date.now() ? d : null; } catch (e) { return null; }
}
function hashPin(pin, salt) { return crypto.scryptSync(String(pin), salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex"); }
function confere(pin, u) {
  const h = Buffer.from(hashPin(pin, u.salt), "hex"), e = Buffer.from(u.hash || "", "hex");
  return h.length === e.length && crypto.timingSafeEqual(h, e);
}
function pinValido(pin) { return /^\d{4,8}$/.test(String(pin || "")); }
const senhaAdminOk = s => !!ADMIN && typeof s === "string" && s.length === ADMIN.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(ADMIN));

const PERFIS = { solicitante: "Solicitante", executante: "Executante", responsavel: "Responsável", gestor: "Gestor", admin: "Administrador" };
const BASE = ["ver", "pedir", "votar", "comentar", "foto"];
const PODE = {
  solicitante: BASE,
  executante: [...BASE, "status", "fechar"],
  gestor: [...BASE, "indicadores"],
  responsavel: [...BASE, "status", "statusTodas", "fechar", "abrir", "designar", "oficial", "equip", "prev", "config", "indicadores"],
};
PODE.admin = [...PODE.responsavel, "usuarios"];
const pode = (u, acao) => !!u && (PODE[u.perfil] || []).includes(acao);

let cacheU = { t: 0, m: null };
async function usuarios(forcar) {
  if (!forcar && cacheU.m && Date.now() - cacheU.t < 30e3) return cacheU.m;
  cacheU = { t: Date.now(), m: await hgetall("usuarios") };
  return cacheU.m;
}
const limparCacheUsuarios = () => { cacheU = { t: 0, m: null }; };
const publico = u => ({ id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, setor: u.setor || "", fone: u.fone || "", email: u.email || "", ativo: u.ativo !== false, trocarPin: !!u.trocarPin, avisoNovidades: u.avisoNovidades !== false });

async function autenticar(req) {
  const h = String(req.headers.authorization || "");
  const d = verificar(h.startsWith("Bearer ") ? h.slice(7) : "");
  if (!d) return null;
  const u = (await usuarios())[d.u];
  if (!u || u.ativo === false || (u.ver || 0) !== (d.v || 0)) return null; // ver muda ao trocar/resetar PIN: derruba sessões antigas
  return u;
}
function tokenDe(req) {
  const h = String(req.headers.authorization || "");
  return verificar(h.startsWith("Bearer ") ? h.slice(7) : "");
}
const valido = (u, d) => u && u.ativo !== false && (u.ver || 0) === (d.v || 0);
// lê o usuário + o que a ação precisa, tudo numa viagem só
async function contexto(req, res, acao, leituras) {
  const d = tokenDe(req);
  if (!d) { res.status(401).json({ error: "Sessão expirada. Entre novamente." }); return null; }
  const r = await multi([["HGET", "usuarios", d.u], ...(leituras || [])]);
  const u = js(r[0]);
  if (!valido(u, d)) { res.status(401).json({ error: "Sessão expirada. Entre novamente." }); return null; }
  if (acao && !pode(u, acao)) { res.status(403).json({ error: "Seu perfil não permite essa ação." }); return null; }
  cacheU.m && (cacheU.m[u.id] = u);
  return { u, r: r.slice(1) };
}
async function exigir(req, res, acao) {
  const u = await autenticar(req);
  if (!u) { res.status(401).json({ error: "Sessão expirada. Entre novamente." }); return null; }
  if (acao && !pode(u, acao)) { res.status(403).json({ error: "Seu perfil não permite essa ação." }); return null; }
  return u;
}

// ---------------------------------------------------------------- avisos (e-mail dos gestores + grupo de WhatsApp)
const WZ = {
  prov: (process.env.WHATSAPP_PROVEDOR || "").trim().toLowerCase(),
  token: (process.env.WHATSAPP_TOKEN || "").trim(),
  inst: (process.env.WHATSAPP_INSTANCIA || "").trim(),
  client: (process.env.WHATSAPP_CLIENT_TOKEN || "").trim(),
  grupo: (process.env.WHATSAPP_GRUPO || "").trim(),
};
const temZap = () => !!(WZ.prov && WZ.token && WZ.grupo && (WZ.prov !== "zapi" || WZ.inst));
async function zap(texto) {
  if (!temZap()) return "não configurado";
  let r;
  if (WZ.prov === "zapi") {
    r = await fetchT(`https://api.z-api.io/instances/${encodeURIComponent(WZ.inst)}/token/${encodeURIComponent(WZ.token)}/send-text`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(WZ.client ? { "Client-Token": WZ.client } : {}) },
      body: JSON.stringify({ phone: WZ.grupo, message: texto }),
    });
  } else if (WZ.prov === "whapi") {
    r = await fetchT("https://gate.whapi.cloud/messages/text", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + WZ.token },
      body: JSON.stringify({ to: WZ.grupo, body: texto }),
    });
  } else return "provedor desconhecido";
  return r.ok ? "enviado" : "erro " + r.status;
}
function destinatarios(cfg, users) {
  const s = new Set((cfg && cfg.emails) || []);
  Object.values(users || {}).forEach(u => { if (u && u.ativo !== false && u.email && ["gestor", "responsavel", "admin"].includes(u.perfil)) s.add(String(u.email).toLowerCase()); });
  return [...s].filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)).slice(0, 30);
}
const escH = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function emailSimples(titulo, linhas, link) {
  return `<div style="font-family:Arial,sans-serif;color:#18201a;max-width:640px"><div style="height:4px;background:#1d6b38"></div>
<h2 style="color:#1d6b38;margin:14px 0 10px">${escH(titulo)}</h2><table style="border-collapse:collapse;font-size:14px">${linhas.filter(l => l[1]).map(([k, v]) => `<tr><td style="padding:5px 12px 5px 0;color:#66706a;vertical-align:top">${escH(k)}</td><td style="padding:5px 0"><b>${escH(v)}</b></td></tr>`).join("")}</table>
${link ? `<p style="margin-top:16px"><a href="${escH(link)}" style="background:#1d6b38;color:#fff;padding:9px 14px;border-radius:6px;text-decoration:none">Abrir o Quadro de SS</a></p>` : ""}
<p style="color:#9aa59d;font-size:11px">Aviso automático do Quadro de SS</p></div>`;
}
const emailOk = u => u && u.ativo !== false && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email || "");
// e-mail para quem pediu quando a(s) SS dele viram O.S. (lista agrupada por pessoa)
async function emailVirouOS(u, lista, cfg, site) {
  if (!emailOk(u) || !lista.length || (cfg && cfg.avisoSolicitanteEmail === false) || !PLANILHA) return "";
  const um = lista.length === 1, x = lista[0];
  const assunto = um ? `Sua SS ${x.ss} virou O.S.${x.os ? " " + x.os : ""}` : `${lista.length} SS suas viraram O.S.`;
  const html = um
    ? emailSimples(`Sua SS ${x.ss} virou ordem de serviço`, [["Nº da SS", x.ss], ["Nº da O.S.", x.os || "(sem número)"], ["Serviço", x.desc], ["Situação", ST_NOME[x.status]], ["Executante", x.exec]], site ? site + "/#meus" : "")
    : `<div style="font-family:Arial,sans-serif;color:#18201a;max-width:640px"><div style="height:4px;background:#1d6b38"></div><h2 style="color:#1d6b38;margin:14px 0 10px">Suas SS viraram ordem de serviço</h2>
<table style="border-collapse:collapse;font-size:14px"><tr style="color:#66706a"><td style="padding:4px 12px 4px 0">SS</td><td style="padding:4px 12px 4px 0">O.S.</td><td>Serviço</td></tr>${lista.map(i => `<tr><td style="padding:4px 12px 4px 0"><b>${escH(i.ss)}</b></td><td style="padding:4px 12px 4px 0">${escH(i.os || "—")}</td><td>${escH(String(i.desc || "").slice(0, 90))}</td></tr>`).join("")}</table>
${site ? `<p style="margin-top:16px"><a href="${escH(site)}/#meus" style="background:#1d6b38;color:#fff;padding:9px 14px;border-radius:6px;text-decoration:none">Ver meus pedidos</a></p>` : ""}<p style="color:#9aa59d;font-size:11px">Aviso automático do Quadro de SS</p></div>`;
  return email(u.email, assunto, html).then(() => "ok", e => "erro: " + e.message);
}
// ---------- novidade na SS: e-mail para TODOS os envolvidos (inclusive quem fez a atualização)
// envolvidos = quem pediu · executante · supervisor da oficina (Gestor/Responsável/Admin com o mesmo Setor da SS)
const NOVIDADE = ["comentar", "foto", "status", "fechar", "os", "designar", "peca", "confirmar", "obs", "programar", "area", "oficial", "risco", "chk_set", "tempo", "solfim"];
const semAcento = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const TAG_RX = /\b(?:[A-Z]{1,5}\d{2,4}[A-Z]?\d*(?:\.\d+)?|\d{3}[A-Z]{1,3}\d{1,3}[A-Z]?)\b/;
async function avisarEnvolvidos({ req, u, id, row, d, acao, b, sid, jaPush }) {
  const tag = String(row.tag || (String(row.desc || "").toUpperCase().match(TAG_RX) || [""])[0]).toUpperCase();
  const [pr, cr, er] = await multi([["HGET", "pedidos", id.startsWith("p-") ? id.slice(2) : "-"], ["HGET", "config", "geral"], ["HGET", "equip", tag || "-"]]);
  const cfg = js(cr) || {}; if (cfg.avisoNovidades === false) return;
  const ped = js(pr), eq = js(er), us = await usuarios();
  const dono = sid || (ped && ped.uid !== "sistema" && ped.uid) || "";
  const setores = setorOf(row.of), setN = setores.map(semAcento);
  const sup = gestao(us); // toda a gestão acompanha todas as SS
  let alvo = [...new Set([dono, d.exec && d.exec.id, ...sup, u.id].filter(Boolean))];
  if (acao === "os" && dono) alvo = alvo.filter(x => x !== dono); // quem pediu já recebe o e-mail próprio "sua SS virou O.S."
  const nm = u.nome, fs = Array.isArray(b.fotos) ? b.fotos.length : 0, q = t => "“" + t + "”";
  const dt = iso => String(iso || "").split("-").reverse().join("/");
  const PRN = { urg: "Urgente", imp: "Importante", nor: "Normal", bai: "Baixa", "": "sem prioridade" };
  const RN = { eletrica: "elétrica", confinado: "espaço confinado", quente: "trabalho a quente", altura: "altura" };
  // [assunto curto, o que foi feito (frase sem o sujeito)]
  const o = {
    comentar: ["fez um comentário", `fez um comentário${fs ? ` (com ${fs} foto${fs > 1 ? "s" : ""})` : ""}: ${q(txt(b.txt, 400))}`, "na"],
    foto: [fs > 1 ? `anexou ${fs} fotos` : "anexou uma foto", `anexou ${fs > 1 ? fs + " fotos" : "uma foto"} (${b.tipo === "depois" ? "depois do serviço" : "do problema"})`, "na"],
    status: d.status === "and" ? ["iniciou", "iniciou a execução", ""] : ["mudou o status", `mudou o status para ${q(ST_NOME[d.status])}${d.status === "peca" && d.peca && d.peca.desc ? " – peça: " + d.peca.desc : ""}`, "da"],
    fechar: ["finalizou", `finalizou${d.fech && d.fech.txt ? ": " + q(d.fech.txt) : ""}${d.fech && d.fech.horas ? ` (${String(d.fech.horas).replace(".", ",")} h)` : ""}`, ""],
    os: ["registrou a O.S.", `registrou a O.S.${d.os && d.os.n ? " nº " + d.os.n : " (sem número)"}`, "da"],
    designar: ["definiu o executante", d.exec ? `definiu ${d.exec.nome} como executante` : "tirou o executante"],
    peca: ["atualizou a peça", "atualizou a peça: " + ([d.peca && d.peca.desc, d.peca && d.peca.req && "req. " + d.peca.req, d.peca && d.peca.prev && "previsão " + dt(d.peca.prev)].filter(Boolean).join(" · ") || "sem detalhes")],
    confirmar: [b.ok ? "confirmou que resolveu" : "reabriu", b.ok ? "confirmou que ficou resolvido" : `reabriu: ${q(txt(b.motivo, 200))}`],
    obs: ["escreveu observação", d.obs ? `escreveu a observação ${q(d.obs)}` : "apagou a observação"],
    programar: ["programou", d.prog ? `programou para ${dt(d.prog)}${d.exec ? " com " + d.exec.nome : ""}` : "tirou da programação"],
    area: ["mudou a área", `mudou a área para ${q(d.area || "—")}`],
    oficial: ["definiu a prioridade", d.prioOf ? `definiu a prioridade oficial: ${q(PRN[d.prioOf] || d.prioOf)}` : "voltou a prioridade para a votação"],
    risco: ["marcou riscos", (d.risco || []).length ? "marcou os riscos: " + d.risco.map(x => RN[x] || x).join(", ") : "tirou os riscos"],
    chk_set: ["definiu o checklist", (d.chk || []).length ? `definiu o checklist (${d.chk.length} itens)` : "removeu o checklist"],
    tempo: ["iniciou", "iniciou a execução", ""],
    solfim: [b.r === "sim" ? "disse que já foi feita" : "disse que ainda não foi feita", b.r === "sim" ? "respondeu pelo e-mail que a atividade já foi finalizada (falta concluir no quadro)" : "respondeu pelo e-mail que a atividade ainda não foi finalizada"],
  }[acao];
  if (!o) return;
  const equip = tag ? tag + (eq && eq.nome ? " – " + eq.nome : "") : String(row.desc || "").slice(0, 60);
  const site = siteDe(req, cfg), link = site ? site + "/#ss/" + encodeURIComponent(id) : "";
  const papel = uid => uid === dono ? " que você solicitou" : d.exec && uid === d.exec.id ? " em que você é o executante" : "";
  const motivo = uid => uid === dono ? "Você recebe porque solicitou esta SS." : d.exec && uid === d.exec.id ? "Você recebe porque é o executante." : sup.includes(uid) ? "Você recebe porque faz parte da gestão." : "Cópia da sua atualização.";
  const prep = o[2] === undefined ? "na" : o[2]; // "iniciou a SS", "finalizou a SS", "fez um comentário na SS"
  const tarefas = [];
  for (const uid of alvo) {
    const x = us[uid]; if (!emailOk(x) || x.avisoNovidades === false || !PLANILHA) continue;
    const eu = uid === u.id, quem = eu ? "Você" : nm;
    const alvoSS = `<b>SS ${escH(row.ss)}</b>${escH(papel(uid))}`;
    const frase = prep === "" ? `<b>${escH(quem)}</b> ${escH(o[1].split(":")[0].replace(/ a execução$/, ""))} a ${alvoSS}${o[1].includes(":") ? ":" + escH(o[1].slice(o[1].indexOf(":") + 1)) : ""}<br><span style="color:#66706a">${escH(equip)}</span>`
      : `<b>${escH(quem)}</b> ${escH(o[1].split(":")[0])} ${prep} ${alvoSS}${o[1].includes(":") ? ":" + escH(o[1].slice(o[1].indexOf(":") + 1)) : ""}<br><span style="color:#66706a">${escH(equip)}</span>`;
    const html = `<div style="font-family:Arial,sans-serif;color:#18201a;max-width:640px"><div style="height:4px;background:#1d6b38"></div>
<p style="font-size:16px;line-height:1.5;margin:16px 0 14px">${frase}</p>
<table style="border-collapse:collapse;font-size:14px">${[["Serviço", row.desc], ["Situação", ST_NOME[d.status]], ["O.S.", d.os && d.os.n], ["Executante", d.exec && d.exec.nome], ["Quando", new Date().toLocaleString("pt-BR", { timeZone: "America/Cuiaba", dateStyle: "short", timeStyle: "short" })]].filter(l => l[1]).map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#66706a;vertical-align:top">${escH(k)}</td><td style="padding:4px 0">${escH(v)}</td></tr>`).join("")}</table>
${link ? `<p style="margin-top:16px"><a href="${escH(link)}" style="background:#1d6b38;color:#fff;padding:9px 14px;border-radius:6px;text-decoration:none">Abrir a SS ${escH(row.ss)}</a></p>` : ""}
<p style="color:#9aa59d;font-size:11px">${escH(motivo(uid))} Aviso automático do Quadro de SS · para não receber, desmarque em seu nome › “Receber e-mail a cada novidade”.</p></div>`;
    const extraAss = acao === "comentar" ? `: “${txt(b.txt, 60)}”` : tag ? " – " + tag : "";
    tarefas.push(email(x.email, `${eu ? "Você" : nm} ${o[0]} ${prep === "" ? "a" : prep} SS ${row.ss}${extraAss}`, html).catch(() => ""));
  }
  const pushAlvo = alvo.filter(x => x !== u.id && !(jaPush || []).includes(x));
  if (pushAlvo.length) tarefas.push(pushPara(pushAlvo, { t: `${nm.split(" ")[0]} ${o[0]} ${prep === "" ? "a" : prep} SS ${row.ss}`, b: (o[1].includes(":") ? o[1].slice(o[1].indexOf(":") + 1).trim() + " · " : "") + String(row.desc || "").slice(0, 100), u: "/#ss/" + id, tag: "ss-" + id }).catch(() => 0));
  await Promise.all(tarefas);
}

// dispara e-mail e WhatsApp em paralelo, sem travar a resposta por erro de aviso
async function avisar({ cfg, users, assunto, titulo, linhas, link, zapTxt, tipo }) {
  const t = [];
  const liga = k => !cfg || cfg[k] !== false;
  if (liga(tipo === "pedido" ? "avisoPedidoEmail" : "avisoAberturaEmail")) {
    const para = destinatarios(cfg, users);
    if (para.length && PLANILHA) t.push(email(para.join(","), assunto, emailSimples(titulo, linhas, link)).catch(e => "erro e-mail: " + e.message));
  }
  if (liga(tipo === "pedido" ? "avisoPedidoZap" : "avisoAberturaZap") && temZap()) t.push(zap(zapTxt).catch(e => "erro WhatsApp: " + e.message));
  return Promise.all(t);
}
const siteDe = (req, cfg) => (cfg && cfg.site) || process.env.SITE_URL || (req.headers.host ? "https://" + req.headers.host : "");

// ---------------------------------------------------------------- notificações push no celular
const PUSH = require("./_push");
const vapidPublica = () => PUSH.chaves(SESSAO).pubB64;
// mapaPush: { uid: {subs:[...]} } já lido (evita viagem); se não vier, lê só os usuários necessários
async function pushPara(uids, msg, mapaPush) {
  uids = [...new Set((uids || []).filter(Boolean))];
  if (!uids.length) return 0;
  let m = mapaPush;
  if (!m) { const r = await multi(uids.map(u => ["HGET", "push", u])); m = {}; uids.forEach((u, i) => { m[u] = js(r[i]); }); }
  let n = 0; const mortos = [];
  await Promise.all(uids.map(async uid => {
    const reg = m[uid]; if (!reg || !Array.isArray(reg.subs) || !reg.subs.length) return;
    const st = await Promise.all(reg.subs.map(sub => PUSH.enviar(sub, msg, SESSAO)));
    n += st.filter(x => x >= 200 && x < 300).length;
    const vivos = reg.subs.filter((_, i) => ![403, 404, 410].includes(st[i]));
    if (vivos.length !== reg.subs.length) mortos.push(["HSET", "push", uid, JSON.stringify({ ...reg, subs: vivos })]);
  }));
  if (mortos.length) await multi(mortos).catch(() => {});
  return n;
}
const gestao = users => Object.values(users || {}).filter(u => u && u.ativo !== false && ["gestor", "responsavel", "admin"].includes(u.perfil)).map(u => u.id);
const quemAbre = users => Object.values(users || {}).filter(u => u && u.ativo !== false && ["responsavel", "admin"].includes(u.perfil)).map(u => u.id);
function aparelho(req) {
  const ua = String(req.headers["user-agent"] || "");
  const so = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "outro";
  const nav = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "navegador";
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || (req.socket && req.socket.remoteAddress) || "";
  return { disp: nav + " · " + so, ip: ip.slice(0, 45) };
}

// ---------------------------------------------------------------- regras de SS
const ST = ["aos", "pen", "and", "peca", "parada", "terc", "exec", "nn"];
const ST_NOME = { aos: "Aguardando O.S.", pen: "Pendente", and: "Em andamento", peca: "Aguardando peça", parada: "Aguardando parada", terc: "Aguardando terceiro", exec: "Executada", nn: "Não é mais necessária" };
const ABERTOS = ["aos", "pen", "and", "peca", "parada", "terc"];
const PR = ["", "urg", "imp", "nor", "bx"];
const PR_NOME = { "": "Sem prioridade", urg: "Urgente", imp: "Importante", nor: "Normal", bx: "Baixa" };
const PESO = { urg: 4, imp: 3, nor: 2, bx: 1 };
const SLA_PADRAO = { urg: 24, imp: 72, nor: 168, bx: 360 }; // horas

function consenso(d) {
  const c = {};
  for (const v of Object.values(d.votos || {})) if (v && PESO[v.p]) c[v.p] = (c[v.p] || 0) + 1;
  let w = "";
  for (const p of Object.keys(c)) if (!w || c[p] > c[w] || (c[p] === c[w] && PESO[p] > PESO[w])) w = p;
  d.div = Object.keys(c).length > 1;
  d.prio = d.prioOf || w;
  return d;
}
const chave = n => String(n || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);
function migrar(cur) {
  const d = cur ? { ...cur } : { status: "pen", obs: "" };
  if (!d.votos) { d.votos = {}; if (d.prio && d.by) d.votos[chave(d.by)] = { n: d.by, p: d.prio, at: d.at || Date.now() }; }
  if (!ST.includes(d.status)) d.status = "pen";
  // etapa de O.S.: a SS só ganha status de execução depois de virar O.S.
  // (as já executadas ou "não é mais necessária" contam como resolvidas)
  if (!d.os && d.status !== "aos") {
    if (d.status === "exec" || d.status === "nn") d.os = { n: "", auto: true };
    else { d.stPrev = d.status; d.status = "aos"; }
  }
  d.prioOf = d.prioOf || "";
  return consenso(d);
}
const SETORES = ["Instrumentação", "Caldeiraria", "Mecânica", "Elétrica", "Automação", "Obra civil", "Apoio", "BIO", "REF"];
const AREAS = ["100", "160", "163", "166", "191", "470", "COI", "Laboratório", "Sala de manutenção", "Torre", "Bacia 1", "Bacia 2", "Bacia 3", "Bacia 4", "Bacia 5", "Bacia 6", "Bacia 7", "Bacia 8", "Bacia 9", "Base de carregamento", "Matéria-prima", "Produtos químicos", "Biodiesel diário", "Utilidades"];
function areaDe(r, d) {
  if (d && d.area) return d.area;
  if (r.area) return r.area;
  const s = String(r.desc || "").toUpperCase();
  if (/BASE DE CARREGAMENTO|CARREGAMENTO DE (BIO|ÓLEO|OLEO|GLICERINA)/.test(s)) return "Base de carregamento";
  if (/TORRE DE RESFRIAMENTO/.test(s)) return "Torre";
  if (/LABORAT/.test(s)) return "Laboratório";
  const m = s.match(/\b(100|160|163|166|191|470)[A-Z]{1,3}\d/) || s.match(/[A-Z]{2,4}(100|160|163|166|191|470)\.\d/);
  return m ? m[1] : "";
}
function setorOf(of) {
  const orig = String(of || "").trim();
  const s = orig.toLowerCase().replace(/\(.*riscad[oa].*\)/, "");
  const o = [];
  if (/instrum|\bmi00\b/.test(s)) o.push("Instrumentação");
  if (/cald|\bcd00\b/.test(s)) o.push("Caldeiraria");
  if (/mec[aâ]n|\bmm00\b/.test(s)) o.push("Mecânica");
  if (/el[eé]tri|\bme00\b/.test(s)) o.push("Elétrica");
  if (/automa|\bauto\b/.test(s)) o.push("Automação");
  if (/\bbio\b/.test(s)) o.push("BIO");
  if (/\bref\b/.test(s)) o.push("REF");
  if (/obra|civil/.test(s)) o.push("Obra civil");
  if (/\bapoio\b/.test(s)) o.push("Apoio");
  if (o.length) return o;
  if (!orig || orig === "(em branco)") return ["Sem setor"];
  return [orig.charAt(0).toUpperCase() + orig.slice(1)];
}
const CAD_MAP = Object.fromEntries(CADERNO.map(r => [r.id, r]));
function linha(id, extras) {
  const e = extras && extras[id];
  if (e) return { id, ss: e.ss, data: e.data, sol: e.sol, desc: e.desc, of: e.of, tag: e.tag || "", area: e.area || "", inicio: e.criado || dataBR(e.data), extra: true };
  const r = CAD_MAP[id];
  return r ? { ...r, tag: "", inicio: dataBR(r.data) } : null;
}
function montar(ssDocs, extras, sla) {
  const S = { ...SLA_PADRAO, ...(sla || {}) };
  const ids = [...CADERNO.map(r => r.id), ...Object.keys(extras || {}).sort((a, b) => (extras[a].criado || 0) - (extras[b].criado || 0))];
  const agora = Date.now();
  return ids.map(id => {
    const r = linha(id, extras); if (!r) return null;
    const d = migrar(ssDocs[id]);
    const aberto = ABERTOS.includes(d.status);
    const prazo = r.inicio ? r.inicio + (S[d.prio || "nor"] || S.nor) * 3600e3 : 0;
    const fim = d.status === "exec" ? (d.fech && d.fech.at) || d.at : 0;
    return { ...r, d, area: areaDe(r, d), aberto, prazo, atrasada: aberto && prazo && agora > prazo, fim, noPrazo: fim && prazo ? fim <= prazo : null, setores: setorOf(r.of) };
  }).filter(Boolean);
}

module.exports = {
  multi, hmset, snap, js, mapa, tokenDe, valido, contexto, SETORES, AREAS, areaDe, zap, temZap, avisar, destinatarios, siteDe,
  CADERNO, PLANILHA, ADMIN, temBanco, cmd, hgetall, hgetallMany, hget, hset, hdel, rev, log, historico, upload, foto, email, backup,
  txt, body, rid, hojeISO, hojeBR, dataBR, erro, semBanco, cabecalhos,
  assinar, verificar, hashPin, confere, pinValido, senhaAdminOk, PERFIS, PODE, pode, usuarios, limparCacheUsuarios, publico, autenticar, exigir,
  vapidPublica, pushPara, quemAbre, gestao, aparelho, emailSimples, emailVirouOS, emailOk, avisarEnvolvidos, NOVIDADE,
  ST, ST_NOME, ABERTOS, PR, PR_NOME, PESO, SLA_PADRAO, consenso, migrar, setorOf, linha, montar, chave,
};
