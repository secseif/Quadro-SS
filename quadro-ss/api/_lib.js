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
async function email(to, assunto, html, pdf, nomePdf) { exigePlanilha(); return gas(["EMAIL", { to, assunto, html, pdf: !!pdf, nomePdf: nomePdf || "relatorio.pdf" }]); }

// ---------------------------------------------------------------- utilidades
const txt = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
function body(req) {
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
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
const publico = u => ({ id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, setor: u.setor || "", fone: u.fone || "", email: u.email || "", ativo: u.ativo !== false, trocarPin: !!u.trocarPin });

async function autenticar(req) {
  const h = String(req.headers.authorization || "");
  const d = verificar(h.startsWith("Bearer ") ? h.slice(7) : "");
  if (!d) return null;
  const u = (await usuarios())[d.u];
  if (!u || u.ativo === false || (u.ver || 0) !== (d.v || 0)) return null; // ver muda ao trocar/resetar PIN: derruba sessões antigas
  return u;
}
async function exigir(req, res, acao) {
  const u = await autenticar(req);
  if (!u) { res.status(401).json({ error: "Sessão expirada. Entre novamente." }); return null; }
  if (acao && !pode(u, acao)) { res.status(403).json({ error: "Seu perfil não permite essa ação." }); return null; }
  return u;
}

// ---------------------------------------------------------------- regras de SS
const ST = ["pen", "and", "peca", "parada", "terc", "exec", "nn"];
const ST_NOME = { pen: "Pendente", and: "Em andamento", peca: "Aguardando peça", parada: "Aguardando parada", terc: "Aguardando terceiro", exec: "Executada", nn: "Não é mais necessária" };
const ABERTOS = ["pen", "and", "peca", "parada", "terc"];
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
  d.prioOf = d.prioOf || "";
  return consenso(d);
}
function setorOf(of) {
  const s = String(of || "").toLowerCase().replace(/\(.*riscad[oa].*\)/, "");
  const o = [];
  if (/instrum|\bmi00\b/.test(s)) o.push("Instrumentação");
  if (/cald|\bcd00\b/.test(s)) o.push("Caldeiraria");
  if (/mec[aâ]n|\bmm00\b/.test(s)) o.push("Mecânica");
  if (/el[eé]tri|\bme00\b/.test(s)) o.push("Elétrica");
  if (/automa|\bauto\b/.test(s)) o.push("Automação");
  if (/\bbio\b/.test(s)) o.push("BIO");
  if (/\bref\b/.test(s)) o.push("REF");
  return o.length ? o : ["Sem setor"];
}
const CAD_MAP = Object.fromEntries(CADERNO.map(r => [r.id, r]));
function linha(id, extras) {
  const e = extras && extras[id];
  if (e) return { id, ss: e.ss, data: e.data, sol: e.sol, desc: e.desc, of: e.of, tag: e.tag || "", inicio: e.criado || dataBR(e.data), extra: true };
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
    return { ...r, d, aberto, prazo, atrasada: aberto && prazo && agora > prazo, fim, noPrazo: fim && prazo ? fim <= prazo : null, setores: setorOf(r.of) };
  }).filter(Boolean);
}

module.exports = {
  CADERNO, PLANILHA, ADMIN, temBanco, cmd, hgetall, hgetallMany, hget, hset, hdel, rev, log, historico, upload, foto, email,
  txt, body, rid, hojeISO, hojeBR, dataBR, erro, semBanco, cabecalhos,
  assinar, verificar, hashPin, confere, pinValido, senhaAdminOk, PERFIS, PODE, pode, usuarios, limparCacheUsuarios, publico, autenticar, exigir,
  ST, ST_NOME, ABERTOS, PR, PR_NOME, PESO, SLA_PADRAO, consenso, migrar, setorOf, linha, montar, chave,
};
