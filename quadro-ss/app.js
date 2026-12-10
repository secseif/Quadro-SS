/* Quadro de SS – aplicativo (v4). Sem dependências além do gerador de QR (qrcode.js). */
(() => {
"use strict";
// ============================================================ utilidades
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ls = { get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
const ST = [["pen", "Pendente"], ["and", "Em andamento"], ["peca", "Aguardando peça"], ["parada", "Aguardando parada"], ["terc", "Aguardando terceiro"], ["exec", "Executada"], ["nn", "Não é mais necessária"]];
const ST_N = Object.fromEntries(ST);
const ABERTOS = ["pen", "and", "peca", "parada", "terc"], AGUARD = ["peca", "parada", "terc"];
const PR = [["", "Sem prioridade"], ["urg", "Urgente"], ["imp", "Importante"], ["nor", "Normal"], ["bx", "Baixa"]];
const PR_N = Object.fromEntries(PR);
const PDOT = { "": "⚪", urg: "🔴", imp: "🟠", nor: "🟢", bx: "🔵" };
const PESO = { urg: 4, imp: 3, nor: 2, bx: 1 };
const PERFIS = { solicitante: "Solicitante", executante: "Executante", responsavel: "Responsável", gestor: "Gestor", admin: "Administrador" };
const SETORES = ["Instrumentação", "Caldeiraria", "Mecânica", "Elétrica", "Automação", "Obra civil", "Apoio", "BIO", "REF"];
const AREAS = ["100", "160", "163", "166", "191", "470", "COI", "Laboratório", "Sala de manutenção", "Torre", "Bacia 1", "Bacia 2", "Bacia 3", "Bacia 4", "Bacia 5", "Bacia 6", "Bacia 7", "Bacia 8", "Bacia 9", "Base de carregamento", "Matéria-prima", "Produtos químicos", "Biodiesel diário", "Utilidades"];
const areaOpts = (sel, vazio) => opts([["", vazio || "—"], ...AREAS.map(a => [a, /^\d+$/.test(a) ? "Área " + a : a])], sel || "");
// campo de setor com opção "Outro" (digitar)
function setorCampo(nome, valor, vazio) {
  const v = valor || "", outro = v && !SETORES.includes(v) && v !== "(em branco)";
  return `<span class="setorbox"><select name="${nome}" data-setor="1">${opts([["", vazio || "—"], ...SETORES.map(s => [s, s]), ["__outro", "Outro (digitar)…"]], outro ? "__outro" : v)}</select><input name="${nome}_outro" maxlength="40" placeholder="Digite o setor" value="${esc(outro ? v : "")}"${outro ? "" : " hidden"}></span>`;
}
const setorVal = (f, nome) => f[nome].value === "__outro" ? f[nome + "_outro"].value.trim() : f[nome].value;
document.addEventListener("change", e => { const s = e.target.closest("[data-setor]"); if (!s) return; const i = s.parentNode.querySelector("input"); i.hidden = s.value !== "__outro"; if (!i.hidden) i.focus(); });
const PST = { aguardando: "Aguardando abertura", aberta: "SS aberta", devolvida: "Devolvida para você", cancelada: "Cancelada" };
const TAGRX = /\b\d{3,4}[A-Z]{1,2}\d{1,3}[A-Z]?\b/g;
const CHEV = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;

let TOKEN = ls.get("qss_tok"), ME = null, PODE = [];
let CAD = [], state = {}, extras = {}, SLA = { urg: 24, imp: 72, nor: 168, bx: 360 }, REV = "", loaded = false, busy = 0;
let EQUIP_MAP = {}, EQUIP_PADRAO = 0;
let USERS = [], EQUIP = [], MEUS = [], TODOS = null, PREVS = null, CONFIG = null, USERS_ADM = null;
let visto = {}; try { visto = JSON.parse(ls.get("qss_visto") || "{}"); } catch (e) {}
const pode = a => PODE.includes(a);
const F = { q: "", st: "", pr: "", set: "", ar: "", sol: "", d1: "", d2: "", ord: ls.get("qss_ord") || "rec", modo: ls.get("qss_modo") || "lista", lim: 60 };
let view = "quadro", param = "";

function when(t) { if (!t) return ""; const d = new Date(t); return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
function dia(t) { return t ? new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : ""; }
function parseBR(s) { const m = /^(\d{2})\/(\d{2})\/(\d{2,4})$/.exec(s || ""); if (!m) return 0; const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return new Date(y, m[2] - 1, +m[1]).getTime(); }
function dIn(v) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ""); return m ? new Date(+m[1], m[2] - 1, +m[3]).getTime() : 0; }
function durTxt(ms) { const h = Math.abs(ms) / 36e5; return h < 24 ? Math.max(1, Math.round(h)) + " h" : Math.round(h / 24) + " d"; }
const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y, "pt"));
const opts = (arr, sel) => arr.map(([v, t]) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(t)}</option>`).join("");
const pill = p => p ? `<span class="pp pp-${p}"><i></i>${esc(PR_N[p])}</span>` : `<span class="pp pp-0"><i></i>Sem prioridade</span>`;
const PRD = PR.map(([v, t]) => [v, PDOT[v] + " " + t]);

function setorOf(of) {
  const s = String(of || "").toLowerCase().replace(/\(.*riscad[oa].*\)/, ""); const o = [];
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
  const orig = String(of || "").trim();
  if (!orig || orig === "(em branco)") return ["Sem setor"];
  return [orig.charAt(0).toUpperCase() + orig.slice(1)];
}
function areaDe(r) {
  const d = get(r.id); if (d.area) return d.area; if (r.area) return r.area;
  const s = String(r.desc || "").toUpperCase();
  if (/BASE DE CARREGAMENTO|CARREGAMENTO DE (BIO|ÓLEO|OLEO|GLICERINA)/.test(s)) return "Base de carregamento";
  if (/TORRE DE RESFRIAMENTO/.test(s)) return "Torre";
  if (/LABORAT/.test(s)) return "Laboratório";
  const m = s.match(/\b(100|160|163|166|191|470)[A-Z]{1,3}\d/) || s.match(/[A-Z]{2,4}(100|160|163|166|191|470)\.\d/);
  if (m) return m[1];
  const e = tagsOf(r).map(t => EQUIP_MAP[t]).find(Boolean); return e && e.area || "";
}
const areaTxt = a => a ? (/^\d+$/.test(a) ? "Área " + a : a) : "";
function toast(t, ms) { const el = $("toast"); el.innerHTML = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), ms || 3500); }
let noteKey = "";
function note(t, k, html) { noteKey = t ? k || "" : ""; const n = $("note"); if (html) n.innerHTML = t; else n.textContent = t; n.style.display = t ? "block" : "none"; }

// ============================================================ API
async function api(path, o = {}) {
  const r = await fetch(path, { method: o.method || "GET", cache: "no-store", headers: { "Content-Type": "application/json", ...(TOKEN ? { Authorization: "Bearer " + TOKEN } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && TOKEN && !path.startsWith("/api/auth?") && !(o.body && o.body.acao === "trocar_pin")) { sair("Sua sessão expirou. Entre novamente."); }
  if (!r.ok) throw Object.assign(new Error(j.error || "Erro " + r.status), { status: r.status });
  return j;
}
const post = (path, body) => api(path, { method: "POST", body });

// fotos: compressão no aparelho, envio e exibição com autenticação
async function comprimir(file) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(file); });
  const max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
  const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", 0.8));
  const b64 = await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1]); fr.readAsDataURL(blob); });
  return { b64, mime: "image/jpeg", url: URL.createObjectURL(blob) };
}
async function enviarFotos(files) {
  const ids = [];
  for (const f of files) { const c = await comprimir(f); const j = await post("/api/foto", { b64: c.b64, mime: c.mime }); fotoCache.set(j.id, c.url); ids.push(j.id); }
  return ids;
}
const fotoCache = new Map();
async function fotoURL(id) {
  if (fotoCache.has(id)) return fotoCache.get(id);
  const p = fetch("/api/foto?id=" + encodeURIComponent(id), { headers: { Authorization: "Bearer " + TOKEN } }).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(b => URL.createObjectURL(b));
  fotoCache.set(id, p);
  try { const u = await p; fotoCache.set(id, u); return u; } catch (e) { fotoCache.delete(id); return ""; }
}
function carregarFotos(root) {
  root.querySelectorAll("img[data-foto]:not([src])").forEach(async im => { const u = await fotoURL(im.dataset.foto); if (u) im.src = u; else im.alt = "Foto indisponível"; });
}
function thumbs(lista) {
  if (!lista || !lista.length) return "";
  return `<div class="thumbs">${lista.map(f => `<button type="button" data-zoom="${esc(f.id || f)}"><img data-foto="${esc(f.id || f)}" alt="Foto"><small>${esc(f.tipo === "depois" ? "Depois" : f.tipo === "comentario" ? "Comentário" : f.tipo ? "Antes" : "")}</small></button>`).join("")}</div>`;
}
function fotoInput(id, label) {
  return `<div class="fotoin"><label class="btn sm"><input type="file" accept="image/*" multiple hidden data-fotos="${id}">${esc(label || "Adicionar fotos")}</label><span class="prev" id="${id}-prev"></span></div>`;
}
const pend = {}; // arquivos escolhidos por campo
document.addEventListener("change", e => {
  const inp = e.target.closest("[data-fotos]"); if (!inp) return;
  const k = inp.dataset.fotos; pend[k] = [...(pend[k] || []), ...inp.files].slice(0, 4); inp.value = "";
  const pv = $(k + "-prev"); if (pv) pv.innerHTML = pend[k].map(f => `<img src="${URL.createObjectURL(f)}" alt="">`).join("") + (pend[k].length ? ` <button type="button" class="link" data-limpa="${k}">limpar</button>` : "");
});
document.addEventListener("click", e => {
  const l = e.target.closest("[data-limpa]"); if (l) { delete pend[l.dataset.limpa]; const pv = $(l.dataset.limpa + "-prev"); if (pv) pv.innerHTML = ""; return; }
  const z = e.target.closest("[data-zoom]"); if (z) { e.stopPropagation(); lightbox(z.dataset.zoom); }
});
function lightbox(id) {
  const d = document.createElement("div"); d.className = "modal center"; d.style.zIndex = 70;
  d.innerHTML = `<div class="mbox" style="width:min(1000px,100%);padding:12px;background:#111"><button class="x" style="float:right" aria-label="Fechar">×</button><img class="zoom" data-foto="${esc(id)}" alt="Foto"></div>`;
  d.addEventListener("click", ev => { if (ev.target === d || ev.target.closest(".x")) d.remove(); });
  document.body.appendChild(d); carregarFotos(d);
}

// ============================================================ modal
let modalFixo = false;
function abrirModal(html, centro, fixo) {
  $("mcont").innerHTML = html; $("modal").classList.toggle("center", !!centro); $("modal").hidden = false; modalFixo = !!fixo;
  document.body.style.overflow = "hidden"; carregarFotos($("mcont"));
  const f = $("mcont").querySelector("input:not([type=file]),textarea,select"); if (f && centro) setTimeout(() => f.focus(), 50);
}
function fecharModal(forcar) { if (modalFixo && !forcar) return; $("modal").hidden = true; $("mcont").innerHTML = ""; document.body.style.overflow = ""; painelId = ""; modalFixo = false; }
$("modal").addEventListener("click", e => { if (e.target === $("modal") || e.target.closest("[data-fechar]")) fecharModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("modal").hidden) fecharModal(); });

// ============================================================ login
async function mostrarLogin(msg) {
  $("app").hidden = true; $("login").hidden = false; fecharModal(true);
  lerro(msg || ""); $("fesqueci").hidden = $("fredef").hidden = true;
  try { const j = await api("/api/auth"); if (!$("fesqueci").hidden || !$("fredef").hidden) return; $("fprimeiro").hidden = j.temUsuarios; $("flogin").hidden = !j.temUsuarios; (j.temUsuarios ? $("l-login") : $("p-senha")).focus(); }
  catch (e) { lerro(e.message); $("flogin").hidden = false; }
}
function telaLogin(qual) { ["flogin", "fesqueci", "fredef", "fprimeiro"].forEach(id => ($(id).hidden = id !== qual)); lerro(""); $("e-ok").hidden = true; }
let TOK_REDEF = "";
$("l-esqueci").addEventListener("click", e => { e.preventDefault(); telaLogin("fesqueci"); $("e-ident").value = $("l-login").value; $("e-ident").focus(); });
document.querySelectorAll(".l-voltar").forEach(a => a.addEventListener("click", e => { e.preventDefault(); TOK_REDEF = ""; telaLogin("flogin"); $("l-login").focus(); }));
$("fesqueci").addEventListener("submit", async e => {
  e.preventDefault(); const b = $("fesqueci").querySelector("button"); b.disabled = true; lerro(""); $("e-ok").hidden = true;
  try { const j = await post("/api/auth", { acao: "esqueci", ident: $("e-ident").value }); $("e-ok").textContent = j.msg; $("e-ok").hidden = false; }
  catch (err) { lerro(err.message); } finally { b.disabled = false; }
});
$("fredef").addEventListener("submit", async e => {
  e.preventDefault(); lerro("");
  if ($("r-pin").value !== $("r-pin2").value) return lerro("Os dois PINs não são iguais.");
  const b = $("fredef").querySelector("button"); b.disabled = true;
  try { const j = await post("/api/auth", { acao: "redefinir", token: TOK_REDEF, pin: $("r-pin").value }); TOK_REDEF = ""; $("r-pin").value = $("r-pin2").value = ""; telaLogin("flogin"); entrar(j); toast("PIN redefinido. Você já está conectado."); }
  catch (err) { lerro(err.message); } finally { b.disabled = false; }
});
function lerro(t) { $("lerro").textContent = t; $("lerro").hidden = !t; }
function entrar(j) { TOKEN = j.token; ls.set("qss_tok", TOKEN); ME = j.user; PODE = j.pode || []; iniciarApp(); }
$("flogin").addEventListener("submit", async e => {
  e.preventDefault(); const b = e.submitter || $("flogin").querySelector("button"); b.disabled = true; lerro("");
  try { entrar(await post("/api/auth", { acao: "login", login: $("l-login").value, pin: $("l-pin").value })); $("l-pin").value = ""; }
  catch (err) { lerro(err.message); } finally { b.disabled = false; }
});
$("fprimeiro").addEventListener("submit", async e => {
  e.preventDefault(); lerro("");
  try { entrar(await post("/api/auth", { acao: "primeiro", senha: $("p-senha").value, nome: $("p-nome").value, login: $("p-login").value, pin: $("p-pin").value, email: $("p-email").value })); }
  catch (err) { lerro(err.message); }
});
function sair(msg) { TOKEN = ""; ls.del("qss_tok"); ME = null; PODE = []; clearInterval(timers.a); clearInterval(timers.b); mostrarLogin(msg); }

// ============================================================ app: abas e rotas
const TABS = [
  ["quadro", "Quadro", () => true],
  ["tarefas", "Minhas tarefas", () => pode("status"), "b-tar"],
  ["solicitar", "Solicitar", () => pode("pedir")],
  ["meus", "Meus pedidos", () => true, "b-meus"],
  ["equip", "Equipamentos", () => true],
  ["gestao", "Gestão", () => pode("abrir") || pode("usuarios"), "b-gest"],
  ["indicadores", "Indicadores", () => pode("indicadores")],
];
const timers = {};
function iniciarApp() {
  $("login").hidden = true; $("app").hidden = false;
  $("tabs").innerHTML = TABS.filter(t => t[2]()).map(t => `<a href="#${t[0]}" data-v="${t[0]}">${t[1]}${t[3] ? ` <span class="badge" id="${t[3]}"></span>` : ""}</a>`).join("");
  $("views").innerHTML = TABS.filter(t => t[2]()).map(t => `<section class="view wrap" id="v-${t[0]}" hidden></section>`).join("");
  renderUser(); route();
  carregarTudo();
  clearInterval(timers.a); clearInterval(timers.b);
  timers.a = setInterval(() => { if (!document.hidden) loadQuadro(); }, 30e3);
  timers.b = setInterval(() => { if (!document.hidden) { loadMeus(); if (pode("abrir")) loadTodos(); } }, 60e3);
  if (ME.trocarPin) abrirTrocaPin(true);
}
async function carregarTudo() {
  await Promise.all([loadQuadro(), loadMeus(), loadUsers(), loadEquip(), pode("abrir") ? loadTodos() : null]);
}
function route() {
  const h = decodeURIComponent((location.hash || "#quadro").slice(1)); const [v, ...p] = h.split("/");
  const ok = TABS.find(t => t[0] === v && t[2]());
  view = ok ? v : "quadro"; param = p.join("/");
  document.querySelectorAll(".view").forEach(s => (s.hidden = s.id !== "v-" + view));
  document.querySelectorAll("#tabs a").forEach(a => (a.dataset.v === view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (noteKey === "nav") note("");
  render();
  if (view === "meus") setTimeout(() => { marcarVistos(); badges(); }, 3000);
}
addEventListener("hashchange", () => { if (location.hash.startsWith("#redefinir=")) return location.reload(); fecharModal(true); route(); scrollTo(0, 0); });
function render() {
  if (!ME) return;
  ({ quadro: rQuadro, tarefas: rTarefas, solicitar: rSolicitar, meus: rMeus, equip: rEquip, gestao: rGestao, indicadores: rInd }[view] || rQuadro)();
  badges();
  if (painelId && !$("modal").hidden) renderPainel();
}
function renderUser() {
  const ini = ME.nome.split(/\s+/).map(s => s[0]).slice(0, 2).join("").toUpperCase();
  $("userbtn").innerHTML = `<span class="av">${esc(ini)}</span><span><b>${esc(ME.nome.split(" ")[0])}</b> <small>${esc(PERFIS[ME.perfil])}</small></span>`;
}
$("userbtn").addEventListener("click", () => abrirMenuUsuario());

// ============================================================ dados
async function loadQuadro() {
  if (busy) return;
  try {
    const j = await api("/api/ss?rev=" + encodeURIComponent(REV));
    if (busy || j.same) return;
    state = j.data || {}; extras = j.extras || {}; SLA = j.sla || SLA; REV = j.rev; loaded = true;
    if (noteKey === "load") note("");
    render();
  } catch (e) { if (e.status !== 401) note(loaded ? "Sem conexão com o servidor no momento. Tentando de novo…" : "Não foi possível carregar o quadro: " + e.message, "load"); }
}
async function loadMeus() { try { MEUS = (await api("/api/pedidos")).pedidos || []; if (view === "meus") rMeus(); badges(); avisoNovidade(); } catch (e) {} }
async function loadTodos() { try { TODOS = (await api("/api/pedidos?todos=1")).pedidos || []; if (view === "gestao") rGestao(); badges(); } catch (e) {} }
async function loadUsers() { try { USERS = (await api("/api/usuarios")).usuarios || []; } catch (e) {} }
async function loadEquip() { try { const j = await api("/api/equip"); EQUIP = j.equip || []; EQUIP_PADRAO = j.padrao || 0; EQUIP_MAP = Object.fromEntries(EQUIP.map(e => [e.tag, e])); if (view === "equip" || view === "quadro") render(); } catch (e) {} }

function allRows() {
  const ex = Object.entries(extras).map(([id, e]) => ({ id, ss: e.ss, data: e.data, sol: e.sol, desc: e.desc, of: e.of, tag: e.tag || "", area: e.area || "", criado: e.criado || 0, extra: true })).sort((a, b) => a.criado - b.criado);
  return CAD.concat(ex);
}
const rowById = id => allRows().find(r => r.id === id);
const get = id => state[id] || { status: "pen", votos: {}, prio: "" };
const stOf = id => get(id).status || "pen";
const inicioDe = r => (r.extra && r.criado) || parseBR(r.data);
function prazoDe(r) { const d = get(r.id); const h = SLA[d.prio || "nor"] || SLA.nor; return inicioDe(r) + h * 36e5; }
function fimDe(r) { const d = get(r.id); return d.status === "exec" ? (d.fech && d.fech.at) || d.at || 0 : 0; }
function atrasada(r) { return ABERTOS.includes(stOf(r.id)) && Date.now() > prazoDe(r); }
function tagsOf(r) { const s = new Set(); if (r.tag) s.add(r.tag.toUpperCase()); (String(r.desc).toUpperCase().match(TAGRX) || []).forEach(t => s.add(t)); return [...s]; }
function podeStatus(r) {
  if (pode("statusTodas")) return true; if (!pode("status")) return false;
  const d = get(r.id); if (d.exec && d.exec.id === ME.id) return true; if (!ME.setor) return true;
  return setorOf(r.of).some(s => s.toLowerCase() === ME.setor.toLowerCase());
}
function slaTag(r) {
  const st = stOf(r.id);
  if (!ABERTOS.includes(st)) { const f = fimDe(r); if (st === "exec" && f) return f <= prazoDe(r) ? `<span class="tag good">No prazo</span>` : `<span class="tag">Fora do prazo</span>`; return ""; }
  const rest = prazoDe(r) - Date.now();
  if (rest < 0) return `<span class="tag bad">Atrasada ${durTxt(rest)}</span>`;
  if (rest < 24 * 36e5) return `<span class="tag warn">Vence em ${durTxt(rest)}</span>`;
  return "";
}
function counts(rs) {
  const c = { ab: 0, and: 0, ag: 0, exec: 0, late: 0, urg: 0, imp: 0 };
  rs.forEach(r => { const s = stOf(r.id); if (ABERTOS.includes(s)) { c.ab++; const p = get(r.id).prio; if (p === "urg") c.urg++; if (p === "imp") c.imp++; if (atrasada(r)) c.late++; } if (s === "and") c.and++; if (AGUARD.includes(s)) c.ag++; if (s === "exec") c.exec++; });
  return c;
}

// ============================================================ ações em SS
// aplica na tela na hora (otimista) e confirma com o servidor em segundo plano
function previa(id, acao, x) {
  const d = JSON.parse(JSON.stringify(get(id))); d.votos = d.votos || {};
  if (acao === "voto") { if (x.valor) d.votos[ME.id] = { n: ME.nome, p: x.valor, at: Date.now() }; else delete d.votos[ME.id]; }
  if (acao === "oficial") d.prioOf = x.valor;
  if (acao === "obs") d.obs = x.valor;
  if (acao === "area") d.area = x.valor;
  if (acao === "status") d.status = x.valor;
  if (acao === "designar") { const u = USERS.find(y => y.id === x.uid); d.exec = u ? { id: u.id, nome: u.nome } : null; }
  const c = {}; Object.values(d.votos).forEach(v => { if (v && PESO[v.p]) c[v.p] = (c[v.p] || 0) + 1; });
  let w = ""; Object.keys(c).forEach(p => { if (!w || c[p] > c[w] || (c[p] === c[w] && PESO[p] > PESO[w])) w = p; });
  d.div = Object.keys(c).length > 1; d.prio = d.prioOf || w;
  return d;
}
async function acaoSS(id, acao, extra) {
  busy++;
  const antes = state[id];
  if (["voto", "oficial", "obs", "area", "status", "designar"].includes(acao)) { state[id] = previa(id, acao, extra || {}); render(); }
  try {
    const j = await post("/api/ss", { id, acao, ...extra });
    state[id] = j.doc; REV = "";
    render(); return j.doc;
  } catch (e) { state[id] = antes; toast("Não salvou: " + esc(e.message), 5000); render(); throw e; }
  finally { busy--; }
}
function mudarStatus(id, v) {
  if (v === "exec") return abrirFechamento(id);
  toast("Status: " + esc(ST_N[v]));
  acaoSS(id, "status", { valor: v }).catch(() => {});
}
function abrirFechamento(id) {
  const r = rowById(id);
  abrirModal(`<div class="mhead"><div><h2>Concluir SS ${esc(r.ss)}</h2><span class="mut small">${esc(r.desc)}</span></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<form class="mbody" id="ffech">
<label class="fld"><span>Serviço realizado *</span><textarea name="txt" maxlength="600" required placeholder="Ex.: Trocado rolamento do lado acoplado, alinhado e testado."></textarea></label>
<div class="grid2"><label class="fld"><span>Horas trabalhadas</span><input name="horas" inputmode="decimal" placeholder="Ex.: 2,5"></label>
<label class="fld"><span>Peças / materiais usados</span><input name="pecas" maxlength="300" placeholder="Ex.: Rolamento 6205"></label></div>
<div class="fld"><span>Fotos de depois (opcional)</span>${fotoInput("ffech-f", "Tirar ou escolher fotos")}</div>
<div class="acts"><button class="btn pri" type="submit">Concluir SS</button><button class="btn" type="button" data-fechar>Cancelar</button></div></form>`, true);
  $("ffech").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target, b = f.querySelector("button[type=submit]"); b.disabled = true; b.textContent = "Salvando…";
    try { const fotos = await enviarFotos(pend["ffech-f"] || []); delete pend["ffech-f"];
      await acaoSS(id, "fechar", { txt: f.txt.value, horas: f.horas.value, pecas: f.pecas.value, fotos }); fecharModal(true); toast("SS " + esc(r.ss) + " concluída."); }
    catch (err) { b.disabled = false; b.textContent = "Concluir SS"; }
  });
}

// ============================================================ lista / kanban
function filtrar(rs) {
  const q = F.q.trim().toLowerCase(), d1 = dIn(F.d1), d2 = dIn(F.d2);
  return rs.filter(r => {
    const d = get(r.id), s = d.status || "pen";
    if (F.st === "abertos" && !ABERTOS.includes(s)) return false;
    if (F.st === "aguard" && !AGUARD.includes(s)) return false;
    if (F.st === "late" && !atrasada(r)) return false;
    if (F.st === "div" && !(d.div && !d.prioOf && ABERTOS.includes(s))) return false;
    if (F.st && !["abertos", "aguard", "late", "div"].includes(F.st) && s !== F.st) return false;
    if (F.pr && (F.pr === "none" ? d.prio : d.prio !== F.pr)) return false;
    if (F.set && !setorOf(r.of).includes(F.set)) return false;
    if (F.ar && areaDe(r) !== F.ar) return false;
    if (F.sol && r.sol !== F.sol) return false;
    if (d1 || d2) { const t = parseBR(r.data); if (!t || (d1 && t < d1) || (d2 && t > d2)) return false; }
    if (q && !(r.ss + " " + r.desc + " " + r.sol + " " + r.of + " " + (d.obs || "") + " " + (d.exec ? d.exec.nome : "") + " " + tagsOf(r).join(" ")).toLowerCase().includes(q)) return false;
    return true;
  });
}
function ordenar(rs) {
  const k = F.ord;
  const v = r => k === "rec" ? -inicioDe(r) : k === "ant" ? inicioDe(r) : k === "prazo" ? (ABERTOS.includes(stOf(r.id)) ? prazoDe(r) : 9e15) : -((PESO[get(r.id).prio] || 0) * 1e15) + prazoDe(r);
  return rs.map(r => [v(r), r]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
function linhaHTML(r) {
  const d = get(r.id), st = d.status || "pen", p = d.prio || "";
  const tags = slaTag(r) + (d.exec ? `<span class="tag info">${esc(d.exec.nome)}</span>` : "") + (d.prioOf ? `<span class="tag good">Prioridade oficial</span>` : "") + (d.div && !d.prioOf ? `<span class="tag warn">Votos divergentes</span>` : "") + (r.extra ? `<span class="tag">Pelo painel</span>` : "") + (d.ncom ? `<span class="tag">${d.ncom} coment.</span>` : "") + ((d.fotos || []).length ? `<span class="tag">${d.fotos.length} foto(s)</span>` : "");
  const sel = podeStatus(r) ? `<select class="sts s-${st}" data-st="${esc(r.id)}" aria-label="Status">${opts(ST, st)}</select>` : `<span class="tag">${esc(ST_N[st])}</span>`;
  return `<article class="r${p === "urg" && ABERTOS.includes(st) ? " cu" : ""}" data-s="${st}" data-id="${esc(r.id)}">
<div class="rm" data-open="${esc(r.id)}"><div class="no c-no">SS ${esc(r.ss)}<small>${esc(r.data)}</small></div>
<div class="c-ds"><p class="d">${esc(r.desc)}</p><div class="meta"><span>${esc(r.sol)}</span><span class="sep">${esc(setorOf(r.of).join(" / "))}</span>${areaDe(r) ? `<span class="sep">${esc(areaTxt(areaDe(r)))}</span>` : ""}${tags}</div></div>
<div class="c-pr">${pill(p)}</div><div class="c-st">${sel}</div><span class="chev">${CHEV}</span></div></article>`;
}
function listaHTML(rs, lim, vazio) {
  if (!rs.length) return `<div class="empty">${esc(vazio || "Nenhuma SS encontrada.")}</div>`;
  const vis = rs.slice(0, lim || 1e9);
  return `<div class="lh"><span>SS</span><span>Descrição</span><span>Prioridade</span><span>Status</span><span></span></div>${vis.map(linhaHTML).join("")}${rs.length > vis.length ? `<button class="more" data-mais="1">Mostrar mais (${rs.length - vis.length} restantes)</button>` : ""}`;
}
function ligarLista(el) {
  el.addEventListener("click", e => {
    if (e.target.closest("select")) return;
    if (e.target.closest("[data-mais]")) { F.lim += 60; render(); return; }
    const o = e.target.closest("[data-open]"); if (o) abrirPainel(o.dataset.open);
  });
  el.addEventListener("change", e => { const s = e.target.closest("[data-st]"); if (s) mudarStatus(s.dataset.st, s.value); });
}
function kanbanHTML(rs) {
  const cols = ST.map(([k, t]) => { let it = rs.filter(r => stOf(r.id) === k); const tot = it.length; it = ABERTOS.includes(k) ? it.slice(0, 60) : it.sort((a, b) => fimDe(b) - fimDe(a)).slice(0, 25);
    return `<div class="col" data-col="${k}"><h4><span>${esc(t)}</span><span>${tot}</span></h4>${it.map(r => { const d = get(r.id); return `<div class="kc" draggable="${podeStatus(r)}" data-s="${k}" data-k="${esc(r.id)}"><b>SS ${esc(r.ss)}</b> ${pill(d.prio)}<p>${esc(String(r.desc).slice(0, 110))}</p><div class="meta">${slaTag(r)}${d.exec ? `<span class="tag info">${esc(d.exec.nome)}</span>` : ""}<span>${esc(setorOf(r.of)[0])}</span></div></div>`; }).join("")}${tot > it.length ? `<p class="mut small">… mais ${tot - it.length} (use a lista)</p>` : ""}</div>`; });
  return `<div class="kb">${cols.join("")}</div>`;
}
function ligarKanban(el) {
  let arr = "";
  el.addEventListener("dragstart", e => { const c = e.target.closest(".kc"); if (!c) return; arr = c.dataset.k; e.dataTransfer.effectAllowed = "move"; });
  el.addEventListener("dragover", e => { const c = e.target.closest(".col"); if (!c || !arr) return; e.preventDefault(); el.querySelectorAll(".col.over").forEach(x => x.classList.remove("over")); c.classList.add("over"); });
  el.addEventListener("drop", e => { const c = e.target.closest(".col"); el.querySelectorAll(".col.over").forEach(x => x.classList.remove("over")); if (!c || !arr) return; e.preventDefault(); const id = arr; arr = ""; if (stOf(id) !== c.dataset.col) mudarStatus(id, c.dataset.col); });
  el.addEventListener("dragend", () => { arr = ""; el.querySelectorAll(".col.over").forEach(x => x.classList.remove("over")); });
  el.addEventListener("click", e => { const c = e.target.closest(".kc"); if (c) abrirPainel(c.dataset.k); });
}

// ============================================================ QUADRO
function rQuadro() {
  const el = $("v-quadro"); if (!el) return;
  if (!el.dataset.ok) {
    el.dataset.ok = 1;
    el.innerHTML = `<div class="kp" id="board"></div><div class="prog"><div class="bar" id="bar"></div><span id="barlbl"></span></div>
<div class="filters"><div class="fl">
<input id="q" type="search" placeholder="Buscar nº, equipamento (ex.: 163P6A), descrição, executante" aria-label="Buscar">
<select id="fs" aria-label="Status"></select><select id="fp" aria-label="Prioridade"></select><select id="fo" aria-label="Setor"></select><select id="far" aria-label="Área"></select><select id="fsol" aria-label="Solicitante"></select></div>
<div class="fl2"><label class="dt">De <input id="fd1" type="date"></label><label class="dt">até <input id="fd2" type="date"></label>
<label class="dt">Ordenar <select id="ford" style="height:34px;font-size:14px;width:auto">${opts([["rec", "Mais recentes"], ["ant", "Mais antigas"], ["prio", "Prioridade"], ["prazo", "Prazo mais próximo"]], F.ord)}</select></label>
<span class="sp"></span><span id="cnt"></span><button class="link" id="clr" type="button">Limpar filtros</button><button class="link" id="xls" type="button">Baixar Excel</button>
<span class="seg" role="group" aria-label="Visualização"><button type="button" data-modo="lista">Lista</button><button type="button" data-modo="kanban">Kanban</button></span></div></div>
<div id="qbody"></div>`;
    const bind = (id, k, ev) => $(id).addEventListener(ev || "change", () => { F[k] = $(id).value; F.lim = 60; if (k === "ord") ls.set("qss_ord", F.ord); rQuadro(); });
    bind("q", "q", "input"); bind("fs", "st"); bind("fp", "pr"); bind("fo", "set"); bind("far", "ar"); bind("fsol", "sol"); bind("fd1", "d1"); bind("fd2", "d2"); bind("ford", "ord");
    $("clr").addEventListener("click", () => { Object.assign(F, { q: "", st: "", pr: "", set: "", ar: "", sol: "", d1: "", d2: "", lim: 60 }); ["q", "fd1", "fd2"].forEach(i => ($(i).value = "")); rQuadro(); });
    el.querySelector(".seg").addEventListener("click", e => { const b = e.target.closest("[data-modo]"); if (!b) return; F.modo = b.dataset.modo; ls.set("qss_modo", F.modo); rQuadro(); });
    $("board").addEventListener("click", e => { const b = e.target.closest(".tile"); if (!b) return; const [st, pr] = b.dataset.f.split("|"); const on = F.st === st && F.pr === (pr || ""); F.st = on ? "" : st; F.pr = on ? "" : pr || ""; F.lim = 60; rQuadro(); });
    ligarLista($("qbody")); ligarKanban($("qbody"));
    $("xls").addEventListener("click", () => exportar(ordenar(filtrar(allRows()))));
  }
  const rs = allRows();
  $("fs").innerHTML = opts([["", "Status: todos"], ["abertos", "Em aberto (todos)"], ["late", "Atrasadas"], ["aguard", "Aguardando (peça/parada/terceiro)"], ["div", "Prioridade divergente"], ...ST], F.st);
  $("fp").innerHTML = opts([["", "Prioridade: todas"], ["none", "⚪ Sem prioridade"], ...PRD.slice(1)], F.pr);
  const sets = new Set(rs.flatMap(r => setorOf(r.of)));
  $("fo").innerHTML = opts([["", "Setor: todos"], ...[...SETORES, "Sem setor"].filter(s => sets.has(s)).map(s => [s, s])], F.set);
  $("fsol").innerHTML = opts([["", "Solicitante: todos"], ...uniq(rs.map(r => r.sol)).map(s => [s, s])], F.sol);
  const ars = new Set(rs.map(areaDe).filter(Boolean));
  $("far").innerHTML = opts([["", "Área: todas"], ...AREAS.filter(a => ars.has(a)).map(a => [a, areaTxt(a)]), ...[...ars].filter(a => !AREAS.includes(a)).map(a => [a, a])], F.ar);
  $("fo").innerHTML = opts([["", "Setor: todos"], ...[...SETORES, ...uniq([...sets].filter(s => !SETORES.includes(s) && s !== "Sem setor")), "Sem setor"].filter(s => sets.has(s)).map(s => [s, s])], F.set);
  const c = counts(rs), t = (cls, n, l, f) => `<button type="button" class="tile ${cls}" data-f="${f}" aria-pressed="${f === F.st + "|" + F.pr || (f === F.st + "|" && !F.pr)}"><b>${n}</b><span>${l}</span></button>`;
  $("board").innerHTML = t("", c.ab, "Em aberto", "abertos|") + t("t-run", c.and, "Em andamento", "and|") + t("t-wait", c.ag, "Aguardando", "aguard|") + t("t-late", c.late, "Atrasadas", "late|") + t("t-urg", c.urg, "Urgentes em aberto", "abertos|urg") + t("t-imp", c.imp, "Importantes em aberto", "abertos|imp") + t("t-ok", c.exec, "Executadas", "exec|");
  const tot = rs.length, nn = rs.filter(r => stOf(r.id) === "nn").length, pc = n => (n / tot * 100).toFixed(2) + "%";
  $("bar").innerHTML = `<i style="width:${pc(c.exec)};background:#4caf2f"></i><i style="width:${pc(c.and)};background:#3b82f6"></i><i style="width:${pc(c.ag)};background:#8b5cf6"></i><i style="width:${pc(nn)};background:#9aa0a6"></i>`;
  $("barlbl").textContent = `${Math.round((c.exec + nn) / tot * 100)}% resolvidas · ${tot} SS`;
  el.querySelectorAll("[data-modo]").forEach(b => b.setAttribute("aria-pressed", b.dataset.modo === F.modo));
  const fr = ordenar(filtrar(rs));
  $("cnt").textContent = `${fr.length} de ${tot}`;
  const a = document.activeElement;
  if (a && a.closest && a.closest("#qbody select")) return; // não atrapalha quem está escolhendo
  $("qbody").innerHTML = F.modo === "kanban" ? kanbanHTML(fr) : `<div class="list">${listaHTML(fr, F.lim)}</div>`;
}

function exportar(rs) {
  const cel = v => { v = String(v ?? ""); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const L = [["SS", "Data", "Solicitante", "Descrição", "Equipamento", "Área", "Setor", "Status", "Prioridade", "Prioridade oficial", "Executante", "Prazo", "Atrasada", "Serviço realizado", "Horas", "Peças", "Concluída em", "Observação", "Atualizado por", "Atualizado em"]];
  rs.forEach(r => { const d = get(r.id), f = d.fech || {}; L.push([r.ss, r.data, r.sol, r.desc, tagsOf(r).join(" "), areaTxt(areaDe(r)), setorOf(r.of).join(" / "), ST_N[d.status || "pen"], PR_N[d.prio || ""], d.prioOf ? "Sim" : "", d.exec ? d.exec.nome : "", ABERTOS.includes(d.status || "pen") ? when(prazoDe(r)) : "", atrasada(r) ? "Sim" : "", f.txt || "", f.horas || "", f.pecas || "", f.at ? when(f.at) : "", d.obs || "", d.by || "", d.at ? when(d.at) : ""]); });
  const blob = new Blob(["\ufeff" + L.map(l => l.map(cel).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "quadro-ss-" + new Date().toLocaleDateString("pt-BR").replace(/\//g, "-") + ".csv";
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast(rs.length + " SS exportadas (abre no Excel).");
}

// ============================================================ painel da SS
let painelId = "";
const painelHist = {}, painelCom = {};
function abrirPainel(id) { painelId = id; renderPainel(true); carregarExtrasPainel(id); }
async function carregarExtrasPainel(id) {
  if (!(get(id).ncom > 0)) { painelCom[id] = []; if (painelId === id) renderPainel(); return; }
  try { painelCom[id] = (await api("/api/ss?coment=" + encodeURIComponent(id))).itens || []; }
  catch (e) { painelCom[id] = painelCom[id] || []; }
  if (painelId === id) renderPainel();
}
function histTxt(e) {
  if (e.tipo === "aberta") return "SS aberta nº " + esc(e.ss);
  if (e.txt) return esc(e.txt);
  if (e.voto) return e.voto === "retirou" ? "retirou o voto de prioridade" : "votou prioridade " + esc(PR_N[e.voto]);
  if (e.oficial) return e.oficial === "removida" ? "removeu a prioridade oficial" : "definiu prioridade oficial " + esc(PR_N[e.oficial]);
  if (e.status) return "status: " + esc(ST_N[e.status] || e.status);
  if (e.obs) return "observação: “" + esc(e.obs) + "”";
  return "";
}
function renderPainel(novo) {
  const id = painelId, r = rowById(id); if (!r) return;
  const d = get(id), st = d.status || "pen";
  const rascunho = !novo && $("pcom") ? $("pcom").value : "", obsAtual = !novo && $("pobs") ? $("pobs").value : null;
  const ativo = document.activeElement && document.activeElement.id;
  const vs = Object.entries(d.votos || {}).filter(([, v]) => v && PESO[v.p]);
  const g = {}; vs.forEach(([, v]) => (g[v.p] = g[v.p] || []).push(v.n));
  const meuVoto = ((d.votos || {})[ME.id] || {}).p || "";
  const execs = USERS.filter(u => ["executante", "responsavel", "admin"].includes(u.perfil));
  const tags = tagsOf(r), prazo = prazoDe(r);
  const hist = d.h || [], com = painelCom[id];
  const html = `<div class="mhead"><div><h2>SS ${esc(r.ss)}</h2><div class="meta" style="margin-top:4px"><span class="tag">${esc(ST_N[st])}</span>${pill(d.prio)}${slaTag(r)}</div></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<div class="mbody">
<div class="sec"><p style="margin:0 0 12px;font-size:16px">${esc(r.desc)}</p>
<div class="kv"><div><span>Solicitante</span>${esc(r.sol)}</div><div><span>Data</span>${esc(r.data)}</div><div><span>Setor</span>${esc(setorOf(r.of).join(" / "))}${SETORES.includes(r.of) || r.of === "(em branco)" ? "" : ` <span class="mut small">(${esc(r.of)})</span>`}</div>
<div><span>Prazo (${esc(PR_N[d.prio || "nor"] || "Normal")})</span>${ABERTOS.includes(st) ? esc(when(prazo)) : "—"}</div>
${tags.length ? `<div><span>Equipamento</span>${tags.map(t => `<a href="#equip/${encodeURIComponent(t)}">${esc(t)}</a>`).join(", ")}</div>` : ""}
<div><span>Área</span>${pode("status") ? `<select id="parea" style="height:34px">${areaOpts(areaDe(r), "— definir —")}</select>` : esc(areaTxt(areaDe(r)) || "—")}</div>
<div><span>Executante</span>${pode("designar") ? `<select id="pexec" style="height:34px">${opts([["", "— ninguém —"], ...execs.map(u => [u.id, u.nome + (u.setor ? " · " + u.setor : "")])], d.exec ? d.exec.id : "")}</select>` : esc(d.exec ? d.exec.nome : "—")}</div>
</div>
<div class="acts" style="margin-top:12px"><label class="fld" style="min-width:220px">Status${podeStatus(r) ? `<select class="sts s-${st}" id="pst">${opts(ST, st)}</select>` : `<span class="tag" style="justify-self:start">${esc(ST_N[st])}</span>`}</label></div></div>

<div class="sec"><h4>Prioridade</h4><div class="grid2">
<label class="fld"><span>Seu voto</span><select id="pvoto">${opts(PRD.map(([v, t]) => [v, v ? t : "Não votei"]), meuVoto)}</select></label>
${pode("oficial") ? `<label class="fld"><span>Prioridade oficial (responsável)</span><select id="pofi">${opts(PRD.map(([v, t]) => [v, v ? t : "Seguir os votos"]), d.prioOf || "")}</select></label>` : ""}</div>
<div class="vlist" style="margin-top:10px">${d.prioOf ? `<span class="tag good" style="justify-self:start">Prioridade oficial definida pelo responsável</span>` : ""}${d.div && !d.prioOf ? `<span class="tag warn" style="justify-self:start">Votos divergentes</span>` : ""}
${vs.length ? Object.keys(g).sort((a, b) => PESO[b] - PESO[a]).map(p => `<div>${pill(p)} <span class="mut">— ${esc(g[p].join(", "))}</span></div>`).join("") : `<span class="mut">Ninguém votou ainda. Vale a prioridade mais votada; no empate, a mais grave.</span>`}</div></div>

${d.fech ? `<div class="sec"><h4>Fechamento</h4><p style="margin:0 0 8px">${esc(d.fech.txt)}</p><div class="kv"><div><span>Horas</span>${esc(String(d.fech.horas || "—").replace(".", ","))}</div><div><span>Peças</span>${esc(d.fech.pecas || "—")}</div><div><span>Concluída por</span>${esc(d.fech.por)}</div><div><span>Em</span>${esc(when(d.fech.at))}</div></div></div>` : ""}

<div class="sec"><h4>Fotos</h4>${thumbs(d.fotos) || `<p class="mut small" style="margin:0 0 8px">Nenhuma foto.</p>`}
<div class="acts" style="margin-top:8px">${fotoInput("pfoto", "Adicionar fotos")}<select id="pfototipo" style="height:32px;width:auto;font-size:13px">${opts([["antes", "Antes / problema"], ["depois", "Depois / serviço feito"]], "antes")}</select><button class="btn sm pri" id="pfotobtn" type="button">Enviar fotos</button></div></div>

<div class="sec"><h4>Comentários</h4><div class="coms">${com ? (com.length ? com.map(c => `<div class="com"><b>${esc(c.by)}</b> <span class="mut">${esc(when(c.at))}</span><div>${esc(c.txt)}</div>${thumbs((c.fotos || []).map(f => ({ id: f })))}</div>`).join("") : `<span class="mut small">Sem comentários.</span>`) : `<span class="mut small">Carregando…</span>`}</div>
<textarea id="pcom" maxlength="600" placeholder="Escreva um comentário (ex.: peça chega quinta)">${esc(rascunho)}</textarea>
<div class="acts" style="margin-top:8px">${fotoInput("pcomf", "Foto")}<button class="btn pri sm" id="pcombtn" type="button">Comentar</button></div></div>

<div class="sec"><h4>Observação rápida</h4><div class="acts"><input id="pobs" maxlength="200" value="${esc(obsAtual ?? (d.obs || ""))}" placeholder="Ex.: aguardando peça" style="flex:1"><button class="btn sm" id="pobsbtn" type="button">Salvar</button></div></div>

<div class="sec hist"><h4>Histórico</h4>${(hist.length ? `<ol>${hist.slice(0, 40).map(e => `<li><span class="mut">${esc(when(e.at))}</span> · <b>${esc(e.by || "alguém")}</b>: ${histTxt(e)}</li>`).join("")}</ol>` : `<span class="mut small">Nenhuma mudança registrada pelo sistema ainda (o histórico completo fica na aba Histórico da planilha).</span>`)}</div>
</div>`;
  if (novo || $("modal").hidden) abrirModal(html); else { const sc = $("modal").querySelector(".mbox").scrollTop; $("mcont").innerHTML = html; $("modal").querySelector(".mbox").scrollTop = sc; carregarFotos($("mcont")); }
  if (ativo && $(ativo)) $(ativo).focus();
  const on = (i, ev, fn) => { const x = $(i); if (x) x.addEventListener(ev, fn); };
  on("pst", "change", e => mudarStatus(id, e.target.value));
  on("pvoto", "change", e => acaoSS(id, "voto", { valor: e.target.value }).then(() => toast("Voto registrado.")));
  on("pofi", "change", e => acaoSS(id, "oficial", { valor: e.target.value }).then(() => toast("Prioridade oficial atualizada.")));
  on("parea", "change", e => acaoSS(id, "area", { valor: e.target.value }).then(() => toast("Área atualizada.")));
  on("pexec", "change", e => acaoSS(id, "designar", { uid: e.target.value }).then(() => toast("Executante atualizado.")));
  on("pobsbtn", "click", () => acaoSS(id, "obs", { valor: $("pobs").value }).then(() => toast("Observação salva.")));
  on("pfotobtn", "click", async e => {
    if (!(pend.pfoto || []).length) return toast("Escolha as fotos primeiro.");
    e.target.disabled = true; e.target.textContent = "Enviando…";
    try { const fotos = await enviarFotos(pend.pfoto); delete pend.pfoto; await acaoSS(id, "foto", { fotos, tipo: $("pfototipo").value }); toast("Fotos anexadas."); }
    catch (err) { toast("Falhou: " + esc(err.message)); } finally { if (e.target.isConnected) { e.target.disabled = false; e.target.textContent = "Enviar fotos"; } }
  });
  on("pcombtn", "click", async e => {
    const t = $("pcom").value.trim(); if (!t && !(pend.pcomf || []).length) return $("pcom").focus();
    e.target.disabled = true;
    const tmp = { by: ME.nome, txt: t, fotos: [], at: Date.now() };
    painelCom[id] = [...(painelCom[id] || []), tmp]; $("pcom").value = ""; renderPainel();
    try { const fotos = await enviarFotos(pend.pcomf || []); delete pend.pcomf; await acaoSS(id, "comentar", { txt: t, fotos }); if (fotos.length) await carregarExtrasPainel(id); toast("Comentário enviado."); }
    catch (err) { painelCom[id] = (painelCom[id] || []).filter(x => x !== tmp); renderPainel(); } finally { if (e.target.isConnected) e.target.disabled = false; }
  });
}

// ============================================================ MINHAS TAREFAS
function rTarefas() {
  const el = $("v-tarefas"); if (!el) return;
  const rs = allRows();
  const minhas = ordenar.call(null, rs.filter(r => (get(r.id).exec || {}).id === ME.id && ABERTOS.includes(stOf(r.id))));
  const setor = ME.setor ? rs.filter(r => !get(r.id).exec && ABERTOS.includes(stOf(r.id)) && setorOf(r.of).some(s => s.toLowerCase() === ME.setor.toLowerCase())) : [];
  const feitas = rs.filter(r => (get(r.id).exec || {}).id === ME.id && stOf(r.id) === "exec").sort((a, b) => fimDe(b) - fimDe(a)).slice(0, 10);
  const byPrio = a => a.sort((x, y) => (PESO[get(y.id).prio] || 0) - (PESO[get(x.id).prio] || 0) || prazoDe(x) - prazoDe(y));
  el.innerHTML = `<div class="head"><div><h2>Minhas tarefas</h2><p class="mut">SS designadas para você, das mais urgentes para as menos.</p></div></div>
<div class="list" id="tl1">${listaHTML(byPrio(minhas), 0, "Nenhuma SS em aberto designada para você.")}</div>
${ME.setor ? `<h3>Do setor ${esc(ME.setor)} sem executante <span class="tag">${setor.length}</span></h3><div class="list" id="tl2">${listaHTML(byPrio(setor), 40)}</div>` : ""}
<h3>Concluídas recentemente por você</h3><div class="list" id="tl3">${listaHTML(feitas, 0, "Nenhuma ainda.")}</div>`;
  ["tl1", "tl2", "tl3"].forEach(i => $(i) && ligarLista($(i)));
}

// ============================================================ SOLICITAR
function tagsConhecidas() { return uniq([...EQUIP.map(e => e.tag), ...allRows().flatMap(tagsOf)]); }
function rSolicitar() {
  const el = $("v-solicitar"); if (!el) return;
  const tag = (param || "").toUpperCase(), eq = EQUIP.find(e => e.tag === tag);
  el.innerHTML = `<div class="head"><div><h2>Nova solicitação de serviço</h2><p class="mut">O responsável abre a SS no sistema da empresa e você recebe o número em "Meus pedidos".</p></div></div>
<form class="card" id="fped" style="max-width:780px;display:grid;gap:12px">
<div class="grid3"><label class="fld"><span>Equipamento (TAG)</span><input name="tag" id="ftag" list="dl-tags" maxlength="30" value="${esc(tag)}" placeholder="Ex.: 163P6A" autocapitalize="characters"></label>
<label class="fld"><span>Área *</span><select name="area" required>${areaOpts(eq ? eq.area : "", "Escolha a área")}</select></label>
<label class="fld"><span>Local / referência</span><input name="local" maxlength="80" value="${esc(eq ? eq.nome : "")}" placeholder="Ex.: perto da bomba de glicerina"></label></div>
<label class="fld"><span>O que precisa ser feito *</span><textarea name="desc" maxlength="600" required placeholder="Descreva o problema: o que está acontecendo, desde quando, se há risco."></textarea></label>
<div class="grid2"><label class="fld"><span>Setor (oficina)</span>${setorCampo("oficina", eq ? eq.setor : "", "Não sei")}</label>
<label class="fld"><span>Prioridade sugerida</span><select name="prio">${opts(PRD, "")}</select></label></div>
<div class="fld"><span>Fotos do problema (até 4)</span>${fotoInput("fped-f", "Tirar ou escolher fotos")}</div>
<div class="acts"><button class="btn pri" type="submit">Enviar solicitação</button></div></form>
<datalist id="dl-tags">${tagsConhecidas().map(t => `<option value="${esc(t)}">${esc((EQUIP_MAP[t] || {}).nome || "")}</option>`).join("")}</datalist>`;
  $("ftag").addEventListener("change", e => { const q = EQUIP_MAP[e.target.value.trim().toUpperCase()]; if (!q) return; const f = $("fped"); if (q.area && !f.area.value) f.area.value = q.area; if (!f.local.value) f.local.value = q.nome || ""; if (q.setor && !f.oficina.value && SETORES.includes(q.setor)) f.oficina.value = q.setor; });
  $("fped").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target, b = f.querySelector("button[type=submit]");
    if (!f.desc.value.trim()) return f.desc.focus();
    if (!f.area.value) { f.area.focus(); return toast("Escolha a área."); }
    b.disabled = true; b.textContent = "Enviando…";
    try {
      const fotos = await enviarFotos(pend["fped-f"] || []); delete pend["fped-f"];
      const j = await post("/api/pedidos", { acao: "criar", tag: f.tag.value, area: f.area.value, local: f.local.value, desc: f.desc.value, oficina: setorVal(f, "oficina"), prio: f.prio.value, fotos });
      visto[j.pedido.id] = j.pedido.atualizado; ls.set("qss_visto", JSON.stringify(visto));
      MEUS.unshift(j.pedido); location.hash = "#meus"; toast("Pedido enviado! Você verá aqui quando a SS for aberta.", 5000);
    } catch (err) { toast("Não enviou: " + esc(err.message), 5000); b.disabled = false; b.textContent = "Enviar solicitação"; }
  });
}

// ============================================================ MEUS PEDIDOS
const isNew = p => p.status !== "aguardando" && p.atualizado > (visto[p.id] || 0);
function marcarVistos() { MEUS.forEach(p => { if (isNew(p)) visto[p.id] = p.atualizado; }); ls.set("qss_visto", JSON.stringify(visto)); if (noteKey === "novo") note(""); }
function avisoNovidade() {
  if (view === "meus") return;
  const ab = MEUS.find(p => isNew(p) && p.status === "aberta"), dv = MEUS.find(p => isNew(p) && p.status === "devolvida");
  if (ab) note(`Sua solicitação foi aberta como <b>SS ${esc(ab.ss)}</b>. <a href="#meus">Ver meus pedidos</a>`, "novo", true);
  else if (dv) note(`Uma solicitação sua foi devolvida pelo responsável. <a href="#meus">Ver</a>`, "novo", true);
}
const resumoPed = p => (p.tag ? p.tag + " – " : p.local ? p.local + " – " : "") + p.desc;
function rMeus() {
  const el = $("v-meus"); if (!el) return;
  el.innerHTML = `<div class="head"><div><h2>Meus pedidos</h2><p class="mut">Acompanhe as solicitações que você fez.</p></div><a class="btn pri" href="#solicitar">Nova solicitação</a></div>
<div class="stack" id="meuslist">${MEUS.length ? MEUS.map(p => `<article class="card ped${isNew(p) ? " isnew" : ""}" data-s="${esc(p.status)}" data-pid="${esc(p.id)}">
<div class="hd"><span class="tag ${p.status === "aberta" ? "good" : p.status === "devolvida" ? "warn" : ""}">${esc(PST[p.status] || p.status)}</span><span class="mut small">Pedido em ${esc(when(p.criado))}</span>${p.prio ? pill(p.prio) : ""}</div>
${p.status === "aberta" ? `<div style="margin-top:8px"><span class="mut small">Número da SS</span><div class="ssno">SS ${esc(p.ss)}</div><span class="mut small">Aberta por ${esc(p.por || "responsável")} em ${esc(when(p.aberto))}</span> · <button class="link" data-verss="p-${esc(p.id)}">Ver andamento</button></div>` : ""}
<p class="d" style="margin-top:8px">${esc(resumoPed(p))}</p>${p.area ? `<span class="mut small">${esc(areaTxt(p.area))}</span>` : ""}${thumbs((p.fotos || []).map(f => ({ id: f })))}
${p.resp ? `<div class="resp"><b>Responsável:</b> ${esc(p.resp)}</div>` : ""}
${p.status === "devolvida" ? `<form class="stack" data-re="1" style="margin-top:10px"><label class="fld"><span>Corrija e reenvie</span><textarea name="desc" maxlength="600">${esc(p.desc)}</textarea></label><div class="grid2"><input name="tag" maxlength="30" value="${esc(p.tag || "")}" placeholder="TAG do equipamento"><input name="local" maxlength="80" value="${esc(p.local || "")}" placeholder="Local"></div><div class="acts"><button class="btn pri sm" type="submit">Reenviar</button></div></form>` : ""}
${["aguardando", "devolvida"].includes(p.status) ? `<div class="acts" style="margin-top:8px"><button class="btn sm dan" type="button" data-cancel="1">Cancelar pedido</button></div>` : ""}
</article>`).join("") : `<div class="card empty">Você ainda não fez pedidos. <a href="#solicitar">Fazer uma solicitação</a></div>`}</div>`;
  const L = $("meuslist"); carregarFotos(L);
  L.addEventListener("click", async e => {
    const v = e.target.closest("[data-verss]"); if (v) { if (rowById(v.dataset.verss)) abrirPainel(v.dataset.verss); else toast("A SS ainda está sendo carregada. Tente em instantes."); return; }
    const b = e.target.closest("[data-cancel]"); if (!b) return;
    if (b.dataset.ok !== "1") { b.dataset.ok = "1"; b.textContent = "Toque de novo para confirmar"; return; }
    const id = b.closest("[data-pid]").dataset.pid;
    try { const j = await post("/api/pedidos", { acao: "cancelar_meu", id }); Object.assign(MEUS.find(x => x.id === id), j.pedido); visto[id] = j.pedido.atualizado; ls.set("qss_visto", JSON.stringify(visto)); rMeus(); } catch (err) { toast(esc(err.message)); }
  });
  L.addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target.closest("[data-re]"); const id = f.closest("[data-pid]").dataset.pid, p = MEUS.find(x => x.id === id);
    try { const j = await post("/api/pedidos", { acao: "reenviar", id, tag: f.tag.value, local: f.local.value, desc: f.desc.value, oficina: p.oficina, prio: p.prio, fotos: p.fotos }); Object.assign(p, j.pedido); visto[id] = p.atualizado; ls.set("qss_visto", JSON.stringify(visto)); rMeus(); toast("Pedido reenviado."); }
    catch (err) { toast(esc(err.message)); }
  });
}

// ============================================================ EQUIPAMENTOS
function qrSVG(texto) {
  if (typeof qrcode !== "function") return "";
  const q = qrcode(0, "M"); q.addData(texto); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}
const urlEquip = t => location.origin + "/#equip/" + encodeURIComponent(t);
function imprimirEtiquetas(lista) {
  $("print").innerHTML = `<div class="labels">${lista.map(e => `<div class="lab">${qrSVG(urlEquip(e.tag))}<b>${esc(e.tag)}</b><small>${esc(e.nome || "")}</small><small>Aponte a câmera para pedir serviço ou ver o histórico</small></div>`).join("")}</div>`;
  setTimeout(() => { window.print(); }, 100);
}
function ssDoEquip(tag) { return allRows().filter(r => tagsOf(r).includes(tag)); }
const EQF = { q: "", a: "", t: "", lim: 100 };
function rEquip() {
  const el = $("v-equip"); if (!el) return;
  if (param) return rEquipDet(param.toUpperCase());
  const rs = allRows(), cont = {};
  rs.forEach(r => tagsOf(r).forEach(t => { const c = cont[t] = cont[t] || { t: 0, ab: 0 }; c.t++; if (ABERTOS.includes(stOf(r.id))) c.ab++; }));
  const q = EQF.q.trim().toLowerCase();
  const lista = EQUIP.filter(e => (!EQF.a || e.area === EQF.a) && (!EQF.t || e.tipo === EQF.t) && (!q || (e.tag + " " + e.nome + " " + e.tipo + " " + e.area + " " + e.setor).toLowerCase().includes(q)));
  const novos = Object.keys(cont).filter(t => !EQUIP_MAP[t]);
  const faltam = Math.max(0, EQUIP_PADRAO - EQUIP.length);
  const tipos = uniq(EQUIP.map(e => e.tipo)), ars = new Set(EQUIP.map(e => e.area));
  const vis = lista.slice(0, EQF.lim);
  el.innerHTML = `<div class="head"><div><h2>Equipamentos</h2><p class="mut">${EQUIP.length} cadastrados · histórico de SS por equipamento e etiquetas com QR Code.</p></div>
<div class="acts">${pode("equip") ? `<button class="btn${faltam ? " pri" : ""}" id="eqpad" type="button">${faltam ? `Carregar equipamentos da planta (${EQUIP_PADRAO})` : "Completar com a lista da planta"}</button><button class="btn" id="eqnovo" type="button">Novo equipamento</button>${novos.length ? `<button class="btn" id="eqimp" type="button">Importar ${novos.length} TAGs das SS</button>` : ""}` : ""}<button class="btn" id="eqprint" type="button"${lista.length ? "" : " disabled"}>Imprimir etiquetas QR (${lista.length})</button></div></div>
<div class="filters" style="margin:0 0 12px"><div class="fl" style="grid-template-columns:minmax(0,2fr) repeat(2,minmax(0,1fr))"><input id="eq" type="search" placeholder="Buscar TAG, nome, tipo ou setor" value="${esc(EQF.q)}">
<select id="eqa">${opts([["", "Área: todas"], ...AREAS.filter(a => ars.has(a)).map(a => [a, areaTxt(a)])], EQF.a)}</select><select id="eqt">${opts([["", "Tipo: todos"], ...tipos.map(x => [x, x])], EQF.t)}</select></div></div>
<div class="tablebox scroll"><table class="t"><thead><tr><th>TAG</th><th>Nome</th><th>Tipo</th><th>Área</th><th>Setor</th><th class="n">Em aberto</th><th class="n">Total de SS</th></tr></thead><tbody>
${vis.length ? vis.map(e => `<tr class="click" data-tag="${esc(e.tag)}"><td><b>${esc(e.tag)}</b></td><td>${esc(e.nome)}</td><td>${esc(e.tipo || "")}</td><td>${esc(areaTxt(e.area))}</td><td>${esc(e.setor)}</td><td class="n">${(cont[e.tag] || {}).ab || ""}</td><td class="n">${(cont[e.tag] || {}).t || ""}</td></tr>`).join("") : `<tr><td colspan="7" class="empty">${EQUIP.length ? "Nenhum equipamento com esses filtros." : "Nenhum equipamento cadastrado ainda." + (pode("equip") ? " Clique em “Carregar equipamentos da planta”." : "")}</td></tr>`}
</tbody></table>${lista.length > vis.length ? `<button class="more" id="eqmais" type="button">Mostrar mais (${lista.length - vis.length} restantes)</button>` : ""}</div>
${novos.length ? `<h3>TAGs citadas nas SS sem cadastro</h3><div class="acts">${novos.sort().map(t => `<a class="tag" href="#equip/${encodeURIComponent(t)}">${esc(t)} (${cont[t].t})</a>`).join("")}</div>` : ""}`;
  const s = $("eq"); s.addEventListener("input", () => { EQF.q = s.value; EQF.lim = 100; const pos = s.selectionStart; rEquip(); const n = $("eq"); n.focus(); n.setSelectionRange(pos, pos); });
  $("eqa").addEventListener("change", e => { EQF.a = e.target.value; EQF.lim = 100; rEquip(); });
  $("eqt").addEventListener("change", e => { EQF.t = e.target.value; EQF.lim = 100; rEquip(); });
  if ($("eqmais")) $("eqmais").addEventListener("click", () => { EQF.lim += 200; rEquip(); });
  el.querySelector("tbody").addEventListener("click", e => { const tr = e.target.closest("[data-tag]"); if (tr) location.hash = "#equip/" + encodeURIComponent(tr.dataset.tag); });
  $("eqprint").addEventListener("click", () => imprimirEtiquetas(lista));
  if ($("eqnovo")) $("eqnovo").addEventListener("click", () => formEquip({}));
  if ($("eqpad")) $("eqpad").addEventListener("click", async e => {
    e.target.disabled = true; e.target.textContent = "Carregando… (pode levar alguns segundos)";
    try { const j = await post("/api/equip", { acao: "padrao" }); toast(`${j.criados} cadastrados e ${j.completados} completados.`, 6000); await loadEquip(); } catch (err) { toast(esc(err.message)); e.target.disabled = false; }
  });
  if ($("eqimp")) $("eqimp").addEventListener("click", async e => {
    e.target.disabled = true;
    const lista2 = novos.map(t => { const r = rs.find(x => tagsOf(x).includes(t)); return { tag: t, area: r ? areaDe(r) : "", setor: r ? setorOf(r.of)[0].replace("Sem setor", "") : "" }; });
    try { const j = await post("/api/equip", { acao: "importar", lista: lista2 }); toast(j.criados + " equipamentos cadastrados. Complete os nomes depois."); await loadEquip(); } catch (err) { toast(esc(err.message)); e.target.disabled = false; }
  });
}
function rEquipDet(tag) {
  const el = $("v-equip"), e = EQUIP.find(x => x.tag === tag) || { tag }, rs = ordenar(ssDoEquip(tag)), ab = rs.filter(r => ABERTOS.includes(stOf(r.id)));
  el.innerHTML = `<p class="noprint"><a href="#equip">← Equipamentos</a></p>
<div class="card" style="display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start;justify-content:space-between">
<div style="flex:1;min-width:240px"><h2>${esc(tag)}</h2><p class="mut" style="margin:0 0 12px">${esc(e.nome || (e.criado ? "" : "Equipamento ainda não cadastrado"))}</p>
<div class="kv"><div><span>Tipo</span>${esc(e.tipo || "—")}</div><div><span>Área</span>${esc(areaTxt(e.area) || "—")}</div><div><span>Setor</span>${esc(e.setor || "—")}</div><div><span>SS em aberto</span>${ab.length}</div><div><span>Total de SS</span>${rs.length}</div></div>
${e.obs ? `<p class="small" style="margin-top:10px">${esc(e.obs)}</p>` : ""}
<div class="acts" style="margin-top:14px"><a class="btn pri" href="#solicitar/${encodeURIComponent(tag)}">Solicitar serviço neste equipamento</a>${pode("equip") ? `<button class="btn" id="eqed" type="button">${e.criado ? "Editar" : "Cadastrar"}</button>` : ""}<button class="btn" id="eqlab" type="button">Imprimir etiqueta</button></div></div>
<div style="text-align:center"><div class="qr">${qrSVG(urlEquip(tag))}</div><div class="mut small" style="margin-top:4px">QR para colar no equipamento</div></div></div>
<h3>Histórico de SS deste equipamento</h3><div class="list" id="eql">${listaHTML(rs)}</div>`;
  ligarLista($("eql"));
  $("eqlab").addEventListener("click", () => imprimirEtiquetas([e]));
  if ($("eqed")) $("eqed").addEventListener("click", () => formEquip(e));
}
function formEquip(e) {
  abrirModal(`<div class="mhead"><h2>${e.criado ? "Editar" : "Novo"} equipamento</h2><button class="x" data-fechar aria-label="Fechar">×</button></div>
<form class="mbody" id="feq"><div class="grid2"><label class="fld"><span>TAG *</span><input name="tag" maxlength="30" value="${esc(e.tag || "")}" required autocapitalize="characters"></label>
<label class="fld"><span>Nome</span><input name="nome" maxlength="80" value="${esc(e.nome || "")}" placeholder="Ex.: Bomba de glicerina 1"></label>
<label class="fld"><span>Tipo</span><input name="tipo" maxlength="40" value="${esc(e.tipo || "")}" placeholder="Ex.: Bomba"></label>
<label class="fld"><span>Área</span><select name="area">${areaOpts(e.area || "")}</select></label>
<label class="fld"><span>Setor responsável</span>${setorCampo("setor", e.setor || "")}</label></div>
<label class="fld"><span>Observação</span><textarea name="obs" maxlength="300">${esc(e.obs || "")}</textarea></label>
<div class="acts"><button class="btn pri" type="submit">Salvar</button>${e.criado ? `<button class="btn dan" type="button" id="feqdel">Excluir</button>` : ""}</div></form>`, true);
  $("feq").addEventListener("submit", async ev => {
    ev.preventDefault(); const f = ev.target;
    try { const j = await post("/api/equip", { acao: "salvar", tagAntigo: e.tag || "", tag: f.tag.value, nome: f.nome.value, tipo: f.tipo.value, area: f.area.value, setor: setorVal(f, "setor"), obs: f.obs.value }); fecharModal(true); await loadEquip(); location.hash = "#equip/" + encodeURIComponent(j.equip.tag); toast("Equipamento salvo."); }
    catch (err) { toast(esc(err.message)); }
  });
  if ($("feqdel")) $("feqdel").addEventListener("click", async ev => {
    if (ev.target.dataset.ok !== "1") { ev.target.dataset.ok = "1"; ev.target.textContent = "Confirmar exclusão"; return; }
    try { await post("/api/equip", { acao: "excluir", tag: e.tag }); fecharModal(true); await loadEquip(); location.hash = "#equip"; } catch (err) { toast(esc(err.message)); }
  });
}

// ============================================================ GESTÃO
let gsec = "pedidos";
function waLink(p, ss) {
  let f = String(p.fone || "").replace(/\D/g, ""); if (!f) return ""; if (f.length <= 11) f = "55" + f;
  return `https://wa.me/${f}?text=${encodeURIComponent(`Olá, ${p.nome}! Sua solicitação "${resumoPed(p).slice(0, 120)}" foi aberta como SS ${ss}. Acompanhe pelo Quadro de SS: ${location.origin}`)}`;
}
function grupoLink(p) { return "https://wa.me/?text=" + encodeURIComponent(`✅ SS ${p.ss} aberta\n${resumoPed(p)}\nSolicitante: ${p.nome}${p.area ? "\n" + areaTxt(p.area) : ""}\n${location.origin}`); }
function rGestao() {
  const el = $("v-gestao"); if (!el) return;
  if (param) gsec = param;
  const secs = [["pedidos", "Pedidos", pode("abrir")], ["preventivas", "Preventivas", pode("prev")], ["config", "Configurações", pode("config")], ["usuarios", "Usuários", pode("usuarios")]].filter(s => s[2]);
  if (!secs.some(s => s[0] === gsec)) gsec = secs[0][0];
  el.innerHTML = `<div class="head"><div><h2>Gestão</h2><p class="mut">Abertura de SS, preventivas, prazos e acessos.</p></div>
<span class="seg">${secs.map(s => `<button type="button" data-g="${s[0]}" aria-pressed="${s[0] === gsec}">${s[1]}${s[0] === "pedidos" ? ` <span class="badge">${(TODOS || []).filter(p => p.status === "aguardando").length || ""}</span>` : ""}</button>`).join("")}</span></div><div id="gbody"></div>`;
  el.querySelector(".seg").addEventListener("click", e => { const b = e.target.closest("[data-g]"); if (b) location.hash = "#gestao/" + b.dataset.g; });
  ({ pedidos: gPedidos, preventivas: gPrev, config: gConfig, usuarios: gUsuarios }[gsec])();
}
function gPedidos() {
  const B = $("gbody");
  if (!TODOS) { B.innerHTML = `<div class="card empty">Carregando…</div>`; loadTodos(); return; }
  const ag = TODOS.filter(p => p.status === "aguardando").sort((a, b) => a.criado - b.criado);
  const ab = TODOS.filter(p => p.status === "aberta").sort((a, b) => b.aberto - a.aberto).slice(0, 12);
  const dv = TODOS.filter(p => p.status === "devolvida");
  const div = allRows().filter(r => { const d = get(r.id); return d.div && !d.prioOf && ABERTOS.includes(stOf(r.id)); }).length;
  const execs = USERS.filter(u => ["executante", "responsavel", "admin"].includes(u.perfil));
  const head = p => `<div class="hd"><b>${esc(p.nome)}</b><span class="mut small">${esc(when(p.criado))}${p.fone ? " · " + esc(p.fone) : ""}</span>${p.prio ? pill(p.prio) : ""}${p.reenviado ? `<span class="tag warn">Reenviado</span>` : ""}${p.prev ? `<span class="tag info">Preventiva</span>` : ""}</div><p class="d" style="margin:6px 0 2px">${p.tag ? `<a href="#equip/${encodeURIComponent(p.tag)}"><b>${esc(p.tag)}</b></a> – ` : ""}${esc((p.local && !p.tag ? p.local + " – " : "") + p.desc)}</p>${p.oficina || p.area ? `<span class="mut small">${p.area ? esc(areaTxt(p.area)) : ""}${p.area && p.oficina ? " · " : ""}${p.oficina ? "Setor sugerido: " + esc(p.oficina) : ""}</span>` : ""}${thumbs((p.fotos || []).map(f => ({ id: f })))}`;
  B.innerHTML = `${div ? `<div class="card" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span><b>${div}</b> SS em aberto têm votos de prioridade divergentes. Defina a prioridade oficial no painel de cada uma.</span><button class="btn sm" id="vdiv" type="button">Ver no quadro</button></div>` : ""}
<h3 style="margin-top:0">Aguardando abertura <span class="tag">${ag.length}</span></h3>
<div class="stack" id="gag">${ag.length ? ag.map(p => `<article class="card ped" data-s="aguardando" data-pid="${esc(p.id)}">${head(p)}
<form class="stack" style="margin-top:12px"><div class="grid4"><label class="fld"><span>Nº da SS aberta *</span><input name="ss" maxlength="20" inputmode="numeric" placeholder="Ex.: 115230"></label>
<label class="fld"><span>Setor</span>${setorCampo("of", p.oficina || "")}</label>
<label class="fld"><span>Área</span><select name="area">${areaOpts(p.area || "")}</select></label>
<label class="fld"><span>Prioridade</span><select name="prio">${opts(PRD, p.prio || "")}</select></label>
<label class="fld"><span>Executante</span><select name="exec">${opts([["", "— definir depois —"], ...execs.map(u => [u.id, u.nome])], "")}</select></label></div>
<label class="fld"><span>Recado para quem pediu (obrigatório para devolver)</span><input name="resp" maxlength="300" placeholder="Ex.: informe o TAG do equipamento"></label>
<div class="acts"><button class="btn pri" type="submit" value="abrir">Registrar SS aberta</button><button class="btn" type="submit" value="devolver">Devolver</button><button class="btn dan" type="submit" value="cancelar">Cancelar</button></div></form></article>`).join("") : `<div class="card empty">Nenhum pedido aguardando.</div>`}</div>
<h3>Abertas recentemente</h3><div class="stack">${ab.length ? ab.map(p => { const w = waLink(p, p.ss); return `<article class="card ped" data-s="aberta">${head(p)}<div class="hd" style="margin-top:6px"><span class="ssno">SS ${esc(p.ss)}</span><span class="mut small">aberta ${esc(when(p.aberto))} por ${esc(p.por || "")}</span></div><div class="acts" style="margin-top:8px">${w ? `<a class="btn wa sm" href="${esc(w)}" target="_blank" rel="noopener">Avisar quem pediu</a>` : `<span class="mut small">Sem celular cadastrado: a pessoa vê o número em "Meus pedidos".</span>`}<a class="btn sm" href="${esc(grupoLink(p))}" target="_blank" rel="noopener">Compartilhar no grupo</a></div></article>`; }).join("") : `<div class="card empty">Nenhuma ainda.</div>`}</div>
<h3>Devolvidas (aguardando quem pediu) <span class="tag">${dv.length}</span></h3><div class="stack">${dv.length ? dv.map(p => `<article class="card ped" data-s="devolvida">${head(p)}<div class="resp"><b>Recado:</b> ${esc(p.resp)}</div></article>`).join("") : `<div class="card empty">Nenhuma.</div>`}</div>
<h3>Cadastrar SS direto (sem pedido)</h3>
<form class="card stack" id="fnova"><div class="grid4"><label class="fld"><span>Nº da SS *</span><input name="ss" maxlength="20" inputmode="numeric"></label><label class="fld"><span>Equipamento (TAG)</span><input name="tag" maxlength="30" list="dl-tags2"></label>
<label class="fld"><span>Solicitante</span><input name="sol" maxlength="40" value="${esc(ME.nome)}"></label><label class="fld"><span>Área</span><select name="area">${areaOpts("")}</select></label></div>
<label class="fld"><span>Descrição *</span><textarea name="desc" maxlength="600"></textarea></label>
<div class="grid3"><label class="fld"><span>Setor</span>${setorCampo("of", "")}</label><label class="fld"><span>Prioridade</span><select name="prio">${opts(PRD, "")}</select></label><label class="fld"><span>Executante</span><select name="exec">${opts([["", "— definir depois —"], ...execs.map(u => [u.id, u.nome])], "")}</select></label></div>
<div class="acts"><button class="btn pri" type="submit">Cadastrar no quadro</button></div></form><datalist id="dl-tags2">${tagsConhecidas().map(t => `<option value="${esc(t)}">`).join("")}</datalist>`;
  carregarFotos(B);
  if ($("vdiv")) $("vdiv").addEventListener("click", () => { Object.assign(F, { st: "div", pr: "" }); location.hash = "#quadro"; });
  $("gag").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target, a = (e.submitter && e.submitter.value) || "abrir", id = f.closest("[data-pid]").dataset.pid;
    if (a === "abrir" && !f.ss.value.trim()) { f.ss.focus(); return toast("Digite o número da SS aberta no sistema."); }
    if (a === "devolver" && !f.resp.value.trim()) { f.resp.focus(); return toast("Escreva no recado o que falta."); }
    f.querySelectorAll("button").forEach(b => (b.disabled = true));
    try {
      const j = await post("/api/pedidos", { acao: a, id, ss: f.ss.value, oficina: setorVal(f, "of"), area: f.area.value, prio: f.prio.value, exec: f.exec.value, resp: f.resp.value });
      TODOS[TODOS.findIndex(p => p.id === id)] = j.pedido; REV = ""; loadQuadro(); rGestao();
      if (a === "abrir") { const w = waLink(j.pedido, j.pedido.ss); toast(`SS ${esc(j.pedido.ss)} registrada.${w ? ` <a href="${esc(w)}" target="_blank" rel="noopener" style="color:inherit;font-weight:700">Avisar no WhatsApp</a>` : ""}`, 9000); }
      else toast(a === "devolver" ? "Pedido devolvido." : "Pedido cancelado.");
    } catch (err) { toast(esc(err.message)); f.querySelectorAll("button").forEach(b => (b.disabled = false)); }
  });
  $("fnova").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    if (!f.ss.value.trim() || !f.desc.value.trim()) return toast("Preencha o número e a descrição.");
    try { await post("/api/pedidos", { acao: "nova_ss", ss: f.ss.value, tag: f.tag.value, sol: f.sol.value, area: f.area.value, oficina: setorVal(f, "of"), desc: f.desc.value, prio: f.prio.value, exec: f.exec.value }); toast("SS " + esc(f.ss.value) + " cadastrada no quadro."); f.reset(); f.sol.value = ME.nome; REV = ""; loadQuadro(); }
    catch (err) { toast(esc(err.message)); }
  });
}
async function gPrev() {
  const B = $("gbody");
  if (!PREVS) { B.innerHTML = `<div class="card empty">Carregando…</div>`; try { PREVS = (await api("/api/prev")).prev || []; } catch (e) { B.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; } return gsec === "preventivas" && $("gbody") ? gPrev() : undefined; }
  B.innerHTML = `<div class="head"><p class="mut">Cada preventiva vira um pedido em "Aguardando abertura" na data programada (o sistema confere todo dia).</p><div class="acts"><button class="btn" id="pvger" type="button">Gerar vencidas agora</button><button class="btn pri" id="pvnovo" type="button">Nova preventiva</button></div></div>
<div class="tablebox scroll"><table class="t"><thead><tr><th>Preventiva</th><th>Equipamento</th><th>Área</th><th>Setor</th><th class="n">A cada</th><th>Próxima</th><th>Última</th><th>Situação</th></tr></thead><tbody>
${PREVS.length ? PREVS.map(p => `<tr class="click" data-pv="${esc(p.id)}"><td><b>${esc(p.titulo)}</b>${p.desc ? `<div class="mut small">${esc(p.desc)}</div>` : ""}</td><td>${esc(p.tag)}</td><td>${esc(areaTxt(p.area))}</td><td>${esc(p.setor)}</td><td class="n">${esc(p.freq)} dias</td><td>${esc(p.proxima.split("-").reverse().join("/"))}</td><td>${esc((p.ultima || "").split("-").reverse().join("/") || "—")}</td><td>${p.ativo ? `<span class="tag good">Ativa</span>` : `<span class="tag">Pausada</span>`}</td></tr>`).join("") : `<tr><td colspan="8" class="empty">Nenhuma preventiva cadastrada.</td></tr>`}</tbody></table></div>`;
  $("pvnovo").addEventListener("click", () => formPrev({}));
  B.querySelector("tbody").addEventListener("click", e => { const tr = e.target.closest("[data-pv]"); if (tr) formPrev(PREVS.find(p => p.id === tr.dataset.pv)); });
  $("pvger").addEventListener("click", async e => { e.target.disabled = true; try { const j = await post("/api/prev", { acao: "gerar" }); toast(j.gerados ? j.gerados + " pedido(s) gerado(s) em Pedidos." : "Nenhuma preventiva vencida hoje."); PREVS = null; loadTodos(); gPrev(); } catch (err) { toast(esc(err.message)); e.target.disabled = false; } });
}
function formPrev(p) {
  const hoje = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  abrirModal(`<div class="mhead"><h2>${p.id ? "Editar" : "Nova"} preventiva</h2><button class="x" data-fechar aria-label="Fechar">×</button></div>
<form class="mbody" id="fpv"><label class="fld"><span>Título *</span><input name="titulo" maxlength="100" value="${esc(p.titulo || "")}" placeholder="Ex.: Lubrificar rolamentos" required></label>
<div class="grid2"><label class="fld"><span>Equipamento (TAG)</span><input name="tag" maxlength="30" list="dl-tags3" value="${esc(p.tag || "")}"></label><label class="fld"><span>Área</span><select name="area">${areaOpts(p.area || "")}</select></label>
<label class="fld"><span>Setor</span>${setorCampo("setor", p.setor || "")}</label>
<label class="fld"><span>Repetir a cada (dias) *</span><input name="freq" type="number" min="1" max="3650" value="${esc(p.freq || 30)}" required></label><label class="fld"><span>Próxima execução *</span><input name="proxima" type="date" value="${esc(p.proxima || hoje)}" required></label>
<label class="fld"><span>Prioridade</span><select name="prio">${opts(PRD.slice(1), p.prio || "nor")}</select></label><label class="chk" style="align-self:end"><input type="checkbox" name="ativo"${p.ativo === false ? "" : " checked"}> Ativa</label></div>
<label class="fld"><span>Instruções</span><textarea name="desc" maxlength="400">${esc(p.desc || "")}</textarea></label>
<div class="acts"><button class="btn pri" type="submit">Salvar</button>${p.id ? `<button class="btn dan" type="button" id="fpvdel">Excluir</button>` : ""}</div></form><datalist id="dl-tags3">${tagsConhecidas().map(t => `<option value="${esc(t)}">`).join("")}</datalist>`, true);
  $("fpv").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    try { await post("/api/prev", { acao: "salvar", id: p.id, titulo: f.titulo.value, tag: f.tag.value, area: f.area.value, setor: setorVal(f, "setor"), freq: f.freq.value, proxima: f.proxima.value, prio: f.prio.value, ativo: f.ativo.checked, desc: f.desc.value }); fecharModal(true); PREVS = null; gPrev(); toast("Preventiva salva."); }
    catch (err) { toast(esc(err.message)); }
  });
  if ($("fpvdel")) $("fpvdel").addEventListener("click", async e => { if (e.target.dataset.ok !== "1") { e.target.dataset.ok = "1"; e.target.textContent = "Confirmar exclusão"; return; } try { await post("/api/prev", { acao: "excluir", id: p.id }); fecharModal(true); PREVS = null; gPrev(); } catch (err) { toast(esc(err.message)); } });
}
async function gConfig() {
  const B = $("gbody");
  if (!CONFIG) { B.innerHTML = `<div class="card empty">Carregando…</div>`; try { CONFIG = await api("/api/config"); } catch (e) { B.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; } return gsec === "config" && $("gbody") ? gConfig() : undefined; }
  const c = CONFIG, hd = h => (h % 24 === 0 ? h / 24 + " dia(s)" : h + " h");
  B.innerHTML = `<form class="card stack" id="fcfg"><h3 style="margin-top:0">Prazos de atendimento (SLA)</h3><p class="mut small" style="margin:0">Contados a partir da data da SS. SS sem prioridade usam o prazo Normal. Informe em horas.</p>
<div class="grid4">${[["urg", "🔴 Urgente"], ["imp", "🟠 Importante"], ["nor", "🟢 Normal"], ["bx", "🔵 Baixa"]].map(([k, t]) => `<label class="fld"><span>${t} (horas)</span><input name="${k}" type="number" min="1" max="8760" value="${esc(c.sla[k])}"><small class="mut">${hd(c.sla[k])}</small></label>`).join("")}</div>
<h3>Avisos na hora</h3>
<p class="mut small" style="margin:0">Recebem por e-mail: os usuários com perfil Gestor, Responsável ou Administrador que têm e-mail cadastrado${c.gestores && c.gestores.length ? ` (hoje: ${esc(c.gestores.join(", "))})` : " (nenhum com e-mail ainda: cadastre em Usuários)"} + os e-mails da lista abaixo.</p>
<div class="grid2"><label class="chk"><input type="checkbox" name="avisoPedidoEmail"${c.avisoPedidoEmail ? " checked" : ""}> E-mail quando alguém <b>solicitar</b> uma SS</label>
<label class="chk"><input type="checkbox" name="avisoAberturaEmail"${c.avisoAberturaEmail ? " checked" : ""}> E-mail quando uma SS for <b>aberta</b></label>
<label class="chk"><input type="checkbox" name="avisoPedidoZap"${c.avisoPedidoZap ? " checked" : ""}> Grupo do WhatsApp quando alguém <b>solicitar</b></label>
<label class="chk"><input type="checkbox" name="avisoAberturaZap"${c.avisoAberturaZap ? " checked" : ""}> Grupo do WhatsApp quando uma SS for <b>aberta</b></label></div>
<div class="acts">${c.temZap ? `<span class="tag good">WhatsApp conectado</span><button class="btn sm" type="button" id="tzap">Enviar mensagem de teste ao grupo</button>` : `<span class="tag warn">WhatsApp automático não configurado</span><span class="mut small">Configure as variáveis WHATSAPP_ no Vercel (veja o LEIA-ME). Enquanto isso, use o botão “Compartilhar no grupo” em Pedidos.</span>`}</div>
<h3>E-mails automáticos</h3>
<label class="fld"><span>Destinatários extras (um por linha)</span><textarea name="emails" placeholder="eliton@empresa.com.br&#10;gerente@empresa.com.br">${esc(c.emails.join("\n"))}</textarea></label>
<label class="chk"><input type="checkbox" name="resumo"${c.resumo ? " checked" : ""}> Resumo diário às 7h (urgentes, atrasadas, pedidos aguardando)</label>
<label class="chk"><input type="checkbox" name="relatorio"${c.relatorio ? " checked" : ""}> Relatório mensal em PDF no dia 1º</label>
<label class="fld"><span>Endereço do sistema (para o link nos e-mails)</span><input name="site" maxlength="120" value="${esc(c.site || location.origin)}"></label>
<div class="acts"><button class="btn pri" type="submit">Salvar configurações</button><button class="btn" type="button" data-cron="resumo">Enviar resumo agora (teste)</button><button class="btn" type="button" data-cron="relatorio">Enviar relatório do mês anterior (teste)</button></div>
<p class="mut small" style="margin:0">Os envios automáticos dependem da variável <b>CRON_SECRET</b> no Vercel (veja o LEIA-ME). Os e-mails saem da conta Google dona da planilha.</p></form>`;
  $("fcfg").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    try { await post("/api/config", { sla: { urg: f.urg.value, imp: f.imp.value, nor: f.nor.value, bx: f.bx.value }, emails: f.emails.value, resumo: f.resumo.checked, relatorio: f.relatorio.checked, site: f.site.value, avisoPedidoEmail: f.avisoPedidoEmail.checked, avisoAberturaEmail: f.avisoAberturaEmail.checked, avisoPedidoZap: f.avisoPedidoZap.checked, avisoAberturaZap: f.avisoAberturaZap.checked }); CONFIG = null; REV = ""; loadQuadro(); gConfig(); toast("Configurações salvas."); }
    catch (err) { toast(esc(err.message), 5000); }
  });
  if ($("tzap")) $("tzap").addEventListener("click", async e => { e.target.disabled = true; try { const j = await api("/api/config?testezap=1"); toast(j.zap === "enviado" ? "Mensagem enviada ao grupo." : "Não enviou: " + esc(j.zap), 6000); } catch (err) { toast(esc(err.message)); } finally { e.target.disabled = false; } });
  B.querySelectorAll("[data-cron]").forEach(b => b.addEventListener("click", async () => {
    b.disabled = true; const t = b.textContent; b.textContent = "Enviando…";
    try { const j = await api("/api/cron?acao=" + b.dataset.cron); const r = j[b.dataset.cron]; toast(r === "enviado" ? "E-mail enviado. Confira a caixa de entrada." : "Não enviado: " + esc(r), 6000); }
    catch (err) { toast(esc(err.message), 6000); } finally { b.disabled = false; b.textContent = t; }
  }));
}
async function gUsuarios() {
  const B = $("gbody");
  if (!USERS_ADM) { B.innerHTML = `<div class="card empty">Carregando…</div>`; try { USERS_ADM = (await api("/api/usuarios")).usuarios || []; } catch (e) { B.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; } return gsec === "usuarios" && $("gbody") ? gUsuarios() : undefined; }
  B.innerHTML = `<div class="head"><p class="mut">Cada pessoa entra com usuário e PIN próprios. O perfil define o que ela pode fazer.</p><button class="btn pri" id="unovo" type="button">Novo usuário</button></div>
<div class="tablebox scroll"><table class="t"><thead><tr><th>Nome</th><th>Usuário</th><th>Perfil</th><th>Setor</th><th>Celular</th><th>Situação</th></tr></thead><tbody>
${USERS_ADM.map(u => `<tr class="click" data-u="${esc(u.id)}"><td><b>${esc(u.nome)}</b>${u.email ? `<div class="mut small">${esc(u.email)}</div>` : ""}</td><td>${esc(u.login)}</td><td>${esc(PERFIS[u.perfil])}</td><td>${esc(u.setor || "—")}</td><td>${esc(u.fone || "—")}</td><td>${u.ativo ? (u.trocarPin ? `<span class="tag warn">PIN provisório</span>` : `<span class="tag good">Ativo</span>`) : `<span class="tag">Inativo</span>`}</td></tr>`).join("")}</tbody></table></div>
<div class="card" style="margin-top:12px"><h4 style="margin:0 0 8px">O que cada perfil pode fazer</h4><div class="small" style="display:grid;gap:4px">
<div><b>Solicitante:</b> pede SS, acompanha, comenta, vota prioridade e anexa fotos.</div>
<div><b>Executante:</b> tudo do solicitante + muda status e conclui SS (as designadas a ele ou do seu setor).</div>
<div><b>Gestor:</b> tudo do solicitante + Indicadores.</div>
<div><b>Responsável:</b> abre SS, designa executante, prioridade oficial, equipamentos, preventivas, prazos e e-mails.</div>
<div><b>Administrador:</b> tudo + cadastro de usuários.</div></div></div>`;
  $("unovo").addEventListener("click", () => formUser({}));
  B.querySelector("tbody").addEventListener("click", e => { const tr = e.target.closest("[data-u]"); if (tr) formUser(USERS_ADM.find(u => u.id === tr.dataset.u)); });
}
function formUser(u) {
  abrirModal(`<div class="mhead"><h2>${u.id ? "Editar usuário" : "Novo usuário"}</h2><button class="x" data-fechar aria-label="Fechar">×</button></div>
<form class="mbody" id="fus"><div class="grid2"><label class="fld"><span>Nome *</span><input name="nome" maxlength="40" value="${esc(u.nome || "")}" required></label>
<label class="fld"><span>Usuário (login) *</span><input name="login" maxlength="30" value="${esc(u.login || "")}" autocapitalize="none" placeholder="ex.: weverton" required></label>
<label class="fld"><span>Perfil *</span><select name="perfil">${opts(Object.entries(PERFIS), u.perfil || "solicitante")}</select></label>
<label class="fld"><span>Setor</span><select name="setor">${opts([["", "—"], ...SETORES.map(s => [s, s])], u.setor || "")}</select></label>
<label class="fld"><span>Celular (WhatsApp)</span><input name="fone" maxlength="20" inputmode="tel" value="${esc(u.fone || "")}"></label>
<label class="fld"><span>E-mail</span><input name="email" type="email" maxlength="80" value="${esc(u.email || "")}"></label>
${u.id ? `<label class="chk"><input type="checkbox" name="ativo"${u.ativo ? " checked" : ""}> Ativo (desmarque para bloquear o acesso)</label>` : `<label class="fld"><span>PIN inicial * (4 a 8 números)</span><input name="pin" inputmode="numeric" maxlength="8" required></label>`}</div>
${u.id ? "" : `<p class="mut small" style="margin:0">No primeiro acesso a pessoa será obrigada a trocar o PIN.</p>`}
<div class="acts"><button class="btn pri" type="submit">Salvar</button></div>
${u.id ? `<div class="sec"><h4>Redefinir PIN</h4><div class="acts"><input id="npin" inputmode="numeric" maxlength="8" placeholder="Novo PIN provisório" style="max-width:200px"><button class="btn" type="button" id="bpin">Redefinir</button></div><p class="mut small" style="margin:6px 0 0">Desbloqueia o usuário e encerra as sessões abertas. Ele troca o PIN no próximo acesso.</p>
<div class="acts" style="margin-top:8px"><button class="btn" type="button" id="blink"${u.email ? "" : " disabled"}>Enviar link de redefinição por e-mail</button></div><p class="mut small" style="margin:6px 0 0">${u.email ? "O link vai para " + esc(u.email) + " e vale 30 minutos." : "Cadastre um e-mail acima para poder enviar o link."}</p></div>` : ""}</form>`, true);
  $("fus").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    try { await post("/api/usuarios", { acao: "salvar", id: u.id, nome: f.nome.value, login: f.login.value, perfil: f.perfil.value, setor: f.setor.value, fone: f.fone.value, email: f.email.value, ativo: u.id ? f.ativo.checked : true, pin: f.pin ? f.pin.value : "" }); fecharModal(true); USERS_ADM = null; loadUsers(); gUsuarios(); toast("Usuário salvo."); }
    catch (err) { toast(esc(err.message), 5000); }
  });
  if ($("blink")) $("blink").addEventListener("click", async () => {
    try { await post("/api/auth", { acao: "esqueci", ident: u.login }); toast("Link enviado para " + esc(u.email) + "."); }
    catch (err) { toast(esc(err.message), 5000); }
  });
  if ($("bpin")) $("bpin").addEventListener("click", async () => {
    try { await post("/api/usuarios", { acao: "reset_pin", id: u.id, pin: $("npin").value }); toast("PIN redefinido. Passe o PIN provisório para " + esc(u.nome) + "."); fecharModal(true); USERS_ADM = null; gUsuarios(); }
    catch (err) { toast(esc(err.message)); }
  });
}

// ============================================================ INDICADORES
let periodo = 90;
function rInd() {
  const el = $("v-indicadores"); if (!el) return;
  const fim = Date.now(), ini = fim - periodo * 864e5, rs = allRows();
  const abertas = rs.filter(r => inicioDe(r) >= ini), fech = rs.filter(r => fimDe(r) >= ini);
  const backlog = rs.filter(r => ABERTOS.includes(stOf(r.id))), late = backlog.filter(atrasada);
  const noPrazo = fech.filter(r => fimDe(r) <= prazoDe(r)).length;
  const mttr = fech.length ? fech.reduce((s, r) => s + Math.max(0, fimDe(r) - inicioDe(r)), 0) / fech.length : 0;
  const horas = fech.reduce((s, r) => s + ((get(r.id).fech || {}).horas || 0), 0);
  const nf = n => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  // semanas
  const sem = []; const w0 = new Date(); w0.setHours(0, 0, 0, 0); w0.setDate(w0.getDate() - ((w0.getDay() + 6) % 7));
  const nW = periodo <= 30 ? 6 : 12;
  for (let i = nW - 1; i >= 0; i--) { const a = w0.getTime() - i * 7 * 864e5, b = a + 7 * 864e5; sem.push({ l: new Date(a).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }), ab: rs.filter(r => inicioDe(r) >= a && inicioDe(r) < b).length, fe: rs.filter(r => fimDe(r) >= a && fimDe(r) < b).length }); }
  const mx = Math.max(1, ...sem.flatMap(s => [s.ab, s.fe]));
  const hbar = (pares, cls) => { const m = Math.max(1, ...pares.map(p => p[1])); return pares.length ? `<div class="hb">${pares.map(([k, v, x]) => `<div><em title="${esc(k)}">${esc(k)}</em><s class="${cls || ""}" style="width:${Math.max(2, v / m * 100)}%"></s><b>${v}${x ? `<span class="mut" style="font-weight:400"> ${x}</span>` : ""}</b></div>`).join("")}</div>` : `<p class="mut small">Sem dados no período.</p>`; };
  const porSetor = {}; backlog.forEach(r => setorOf(r.of).forEach(s => (porSetor[s] = (porSetor[s] || 0) + 1)));
  const porSt = {}; backlog.forEach(r => (porSt[ST_N[stOf(r.id)]] = (porSt[ST_N[stOf(r.id)]] || 0) + 1));
  const tg = {}; abertas.forEach(r => tagsOf(r).forEach(t => (tg[t] = (tg[t] || 0) + 1)));
  const topT = Object.entries(tg).sort((a, b) => b[1] - a[1]).slice(0, 10); const totT = Object.values(tg).reduce((a, b) => a + b, 0); let acum = 0;
  const pareto = topT.map(([k, v]) => { acum += v; return [k, v, "· " + Math.round(acum / totT * 100) + "% acum."]; });
  const porSol = {}; abertas.forEach(r => (porSol[r.sol] = (porSol[r.sol] || 0) + 1));
  const porEx = {}; fech.forEach(r => { const n = ((get(r.id).fech || {}).por) || "—"; porEx[n] = (porEx[n] || 0) + 1; });
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n || 10);
  el.innerHTML = `<div class="head"><div><h2>Indicadores de manutenção</h2><p class="mut">Últimos ${periodo} dias · atualizado ${esc(when(Date.now()))}</p></div>
<div class="acts noprint"><span class="seg">${[30, 90, 180, 365].map(p => `<button type="button" data-p="${p}" aria-pressed="${p === periodo}">${p} dias</button>`).join("")}</span><button class="btn" id="indpr" type="button">Imprimir / PDF</button></div></div>
<div class="kpis">
<div class="kpi"><b>${abertas.length}</b><span>SS abertas no período</span></div>
<div class="kpi"><b>${fech.length}</b><span>SS concluídas no período</span></div>
<div class="kpi"><b>${backlog.length}</b><span>Backlog atual (em aberto)</span></div>
<div class="kpi"><b style="color:var(--urg)">${late.length}</b><span>Atrasadas agora</span></div>
<div class="kpi"><b>${fech.length ? Math.round(noPrazo / fech.length * 100) + "%" : "—"}</b><span>Concluídas no prazo</span></div>
<div class="kpi"><b>${fech.length ? (mttr < 864e5 ? Math.max(1, Math.round(mttr / 36e5)) + " h" : nf(mttr / 864e5) + " d") : "—"}</b><span>Tempo médio de atendimento</span></div></div>
<div class="charts">
<div class="card chart" style="grid-column:1/-1"><h4>Abertas × concluídas por semana</h4><p>Se as concluídas ficam abaixo das abertas, o backlog cresce. Horas registradas no período: ${nf(horas)} h.</p>
<div class="vb">${sem.map(s => `<div class="g"><i style="height:${s.ab / mx * 100}%;background:#e8a200"><b>${s.ab || ""}</b></i><i style="height:${s.fe / mx * 100}%;background:#1d6b38"><b>${s.fe || ""}</b></i></div>`).join("")}</div>
<div class="vbl">${sem.map(s => `<span>${s.l}</span>`).join("")}</div><div class="legend"><span><i style="background:#e8a200"></i>Abertas</span><span><i style="background:#1d6b38"></i>Concluídas</span></div></div>
<div class="card chart"><h4>Backlog por setor</h4><p>SS em aberto hoje.</p>${hbar(top(porSetor))}</div>
<div class="card chart"><h4>Backlog por situação</h4><p>Onde as SS estão paradas.</p>${hbar(top(porSt), "w")}</div>
<div class="card chart"><h4>Pareto de equipamentos</h4><p>Equipamentos com mais SS abertas no período.</p>${hbar(pareto)}</div>
<div class="card chart"><h4>Quem mais solicita</h4><p>SS abertas no período por solicitante.</p>${hbar(top(porSol), "w")}</div>
<div class="card chart"><h4>Conclusões por executante</h4><p>SS concluídas no período.</p>${hbar(top(porEx))}</div>
<div class="card chart"><h4>Atrasadas mais antigas</h4><p>Prioridade de cobrança.</p>${late.length ? `<div class="hb">${late.sort((a, b) => prazoDe(a) - prazoDe(b)).slice(0, 8).map(r => `<div><em>SS ${esc(r.ss)}</em><span class="small" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.desc)}</span><b style="color:var(--urg)">${durTxt(prazoDe(r) - Date.now())}</b></div>`).join("")}</div>` : `<p class="mut small">Nenhuma SS atrasada.</p>`}</div>
</div>`;
  el.querySelector(".seg").addEventListener("click", e => { const b = e.target.closest("[data-p]"); if (b) { periodo = +b.dataset.p; rInd(); } });
  $("indpr").addEventListener("click", () => { document.body.classList.add("printing-rep"); setTimeout(() => { window.print(); document.body.classList.remove("printing-rep"); }, 50); });
}

// ============================================================ badges e usuário
function badges() {
  const set = (id, n) => { const b = $(id); if (b) b.textContent = n || ""; };
  const nNovo = MEUS.filter(isNew).length; set("b-meus", nNovo);
  set("b-gest", (TODOS || []).filter(p => p.status === "aguardando").length);
  set("b-tar", allRows().filter(r => (get(r.id).exec || {}).id === ME.id && ABERTOS.includes(stOf(r.id))).length);
  document.title = (nNovo ? `(${nNovo}) ` : "") + "Quadro de SS";
}
let instalar = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); instalar = e; });
function abrirMenuUsuario() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia("(display-mode: standalone)").matches;
  abrirModal(`<div class="mhead"><div><h2>${esc(ME.nome)}</h2><span class="mut small">${esc(PERFIS[ME.perfil])}${ME.setor ? " · " + esc(ME.setor) : ""} · usuário ${esc(ME.login)}</span></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<div class="mbody"><form class="sec stack" id="fperf"><h4>Contato</h4><div class="grid2"><label class="fld"><span>Celular (WhatsApp)</span><input name="fone" inputmode="tel" maxlength="20" value="${esc(ME.fone || "")}"></label><label class="fld"><span>E-mail</span><input name="email" type="email" maxlength="80" value="${esc(ME.email || "")}"></label></div><div class="acts"><button class="btn sm pri" type="submit">Salvar contato</button></div></form>
<div class="sec"><h4>Segurança</h4><div class="acts"><button class="btn" id="mtpin" type="button">Trocar PIN</button><button class="btn dan" id="msair" type="button">Sair</button></div></div>
${standalone ? "" : `<div class="sec"><h4>Instalar como aplicativo</h4>${instalar ? `<button class="btn pri" id="minst" type="button">Instalar Quadro de SS</button>` : ios ? `<p class="small" style="margin:0">No iPhone: toque em <b>Compartilhar</b> (quadrado com seta) e depois em <b>Adicionar à Tela de Início</b>.</p>` : `<p class="small" style="margin:0">No Android/Chrome: menu <b>⋮</b> → <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>).</p>`}</div>`}</div>`, true);
  $("fperf").addEventListener("submit", async e => { e.preventDefault(); try { const j = await post("/api/auth", { acao: "perfil", fone: e.target.fone.value, email: e.target.email.value }); ME = j.user; toast("Contato salvo."); } catch (err) { toast(esc(err.message)); } });
  $("mtpin").addEventListener("click", () => abrirTrocaPin(false));
  $("msair").addEventListener("click", () => { fecharModal(true); sair(""); });
  if ($("minst")) $("minst").addEventListener("click", async () => { instalar.prompt(); await instalar.userChoice; instalar = null; fecharModal(true); });
}
function abrirTrocaPin(obrig) {
  abrirModal(`<div class="mhead"><div><h2>${obrig ? "Crie seu PIN pessoal" : "Trocar PIN"}</h2>${obrig ? `<span class="mut small">Você entrou com um PIN provisório. Crie um PIN só seu para continuar.</span>` : ""}</div>${obrig ? "" : `<button class="x" data-fechar aria-label="Fechar">×</button>`}</div>
<form class="mbody" id="ftp"><label class="fld"><span>PIN atual</span><input name="atual" type="password" inputmode="numeric" maxlength="8" required autocomplete="current-password"></label>
<label class="fld"><span>Novo PIN (4 a 8 números)</span><input name="nova" type="password" inputmode="numeric" maxlength="8" required autocomplete="new-password"></label>
<label class="fld"><span>Repita o novo PIN</span><input name="rep" type="password" inputmode="numeric" maxlength="8" required autocomplete="new-password"></label>
<div class="acts"><button class="btn pri" type="submit">Salvar PIN</button>${obrig ? `<button class="btn" type="button" id="tpsair">Sair</button>` : ""}</div></form>`, true, obrig);
  $("ftp").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    if (f.nova.value !== f.rep.value) return toast("Os PINs novos não conferem.");
    try { const j = await post("/api/auth", { acao: "trocar_pin", atual: f.atual.value, nova: f.nova.value }); TOKEN = j.token; ls.set("qss_tok", TOKEN); ME = j.user; fecharModal(true); toast("PIN alterado."); }
    catch (err) { toast(esc(err.message)); }
  });
  if ($("tpsair")) $("tpsair").addEventListener("click", () => { fecharModal(true); sair(""); });
}

// ============================================================ início
document.addEventListener("visibilitychange", () => { if (!document.hidden && ME) { loadQuadro(); loadMeus(); } });
async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  try { CAD = await fetch("/caderno.json", { cache: "no-cache" }).then(r => r.json()); } catch (e) { CAD = []; }
  if (location.hash.startsWith("#redefinir=")) { // link do e-mail: tira o código da barra de endereço e pede o novo PIN
    TOK_REDEF = location.hash.slice(11); history.replaceState(null, "", location.pathname + location.search);
    TOKEN = ""; ls.del("qss_tok");
    $("app").hidden = true; $("login").hidden = false; telaLogin("fredef"); $("r-pin").focus(); return;
  }
  if (TOKEN) {
    try { const j = await api("/api/auth?me=1"); ME = j.user; PODE = j.pode || []; return iniciarApp(); }
    catch (e) { if (e.status !== 401) { /* servidor fora: tenta de novo depois */ } TOKEN = ""; ls.del("qss_tok"); }
  }
  mostrarLogin();
}
boot();
})();
