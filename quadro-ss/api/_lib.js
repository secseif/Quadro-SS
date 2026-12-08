// Funções comuns da API (arquivos com _ não viram rota no Vercel)
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const CODIGO = (process.env.CODIGO_EQUIPE || "").trim();
const ADMIN = (process.env.ADMIN_SENHA || "").trim();

const ST = ["pen", "and", "exec", "nn"];
const PR = ["", "urg", "imp", "nor", "bx"];

const PLANILHA = (process.env.PLANILHA_URL || "").trim();
const SEGREDO = (process.env.PLANILHA_SEGREDO || "").trim();

// Grava na Planilha Google (se PLANILHA_URL estiver configurada) ou no Upstash Redis
async function redis(cmd) {
  if (PLANILHA) {
    if (cmd[0] === "LTRIM") return "OK"; // na planilha o histórico fica completo
    const r = await fetch(PLANILHA, {
      method: "POST", redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ segredo: SEGREDO, cmd }),
    });
    const txt = await r.text();
    let j; try { j = JSON.parse(txt); } catch (e) { throw new Error("A planilha não respondeu direito. Confira o link PLANILHA_URL e se a implantação está para 'Qualquer pessoa'."); }
    if (j.error) throw new Error(j.error);
    return j.result;
  }
  const r = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
async function hgetall(key) {
  const arr = (await redis(["HGETALL", key])) || [];
  const out = {};
  for (let i = 0; i < arr.length; i += 2) { try { out[arr[i]] = JSON.parse(arr[i + 1]); } catch (e) {} }
  return out;
}
async function hget(key, f) {
  const v = await redis(["HGET", key, f]);
  return v ? JSON.parse(v) : null;
}
const hset = (key, f, obj) => redis(["HSET", key, f, JSON.stringify(obj)]);
async function log(entry) {
  await redis(["LPUSH", "historico", JSON.stringify({ ...entry, at: entry.at || Date.now() })]);
  if (!PLANILHA) await redis(["LTRIM", "historico", "0", "4999"]);
}
function body(req) {
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b || {};
}
const txt = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const isAdmin = req => !!ADMIN && String(req.headers["x-admin-senha"] || "").trim() === ADMIN;
const codigoOk = b => !CODIGO || String(b.codigo || "").trim() === CODIGO;
function hojeCuiaba() {
  const d = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Cuiaba", day: "2-digit", month: "2-digit", year: "2-digit" });
  return d;
}
function semBanco(res) {
  if (PLANILHA || (URL_ && TOKEN)) return false;
  res.status(500).json({ error: "Planilha não conectada. Siga o LEIA-ME: crie a Planilha Google, cole o Apps Script e coloque PLANILHA_URL e PLANILHA_SEGREDO nas variáveis do Vercel, depois Redeploy." });
  return true;
}
// ---- prioridade por votos ----
const PESO = { urg: 4, imp: 3, nor: 2, bx: 1 };
const chave = n => String(n || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);
function consenso(doc) {
  const votos = doc.votos || {};
  const cont = {};
  for (const v of Object.values(votos)) if (v && PESO[v.p]) cont[v.p] = (cont[v.p] || 0) + 1;
  const tipos = Object.keys(cont);
  let venc = "";
  for (const p of tipos) {
    if (!venc || cont[p] > cont[venc] || (cont[p] === cont[venc] && PESO[p] > PESO[venc])) venc = p;
  }
  doc.div = tipos.length > 1;
  doc.prio = doc.prioOf || venc;
  return doc;
}
// documentos antigos (antes dos votos): a prioridade vira voto de quem marcou
function migrar(cur) {
  const d = cur ? { ...cur } : { status: "pen", prio: "", obs: "" };
  if (!d.votos) { d.votos = {}; if (d.prio && d.by) d.votos[chave(d.by)] = { n: d.by, p: d.prio, at: d.at || Date.now() }; }
  d.prioOf = d.prioOf || "";
  return d;
}

const ref = r => r && typeof r === "object" ? { ss: txt(r.ss, 20), desc: txt(r.desc, 300), sol: txt(r.sol, 40), of: txt(r.of, 40) } : undefined;

module.exports = { ref, PESO, chave, consenso, migrar, redis, hgetall, hget, hset, log, body, txt, isAdmin, codigoOk, hojeCuiaba, semBanco, ST, PR, CODIGO, ADMIN };
