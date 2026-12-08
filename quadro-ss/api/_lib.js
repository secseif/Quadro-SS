// Funções comuns da API (arquivos com _ não viram rota no Vercel)
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const CODIGO = (process.env.CODIGO_EQUIPE || "").trim();
const ADMIN = (process.env.ADMIN_SENHA || "").trim();

const ST = ["pen", "and", "exec", "nn"];
const PR = ["", "urg", "imp", "nor", "bx"];

async function redis(cmd) {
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
  await redis(["LTRIM", "historico", "0", "4999"]);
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
  if (URL_ && TOKEN) return false;
  res.status(500).json({ error: "Banco não conectado. No Vercel: Storage > Upstash Redis > Connect, depois Redeploy." });
  return true;
}
module.exports = { redis, hgetall, hget, hset, log, body, txt, isAdmin, codigoOk, hojeCuiaba, semBanco, ST, PR, CODIGO, ADMIN };
