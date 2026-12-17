/* Quadro de SS – aplicativo (v4). Sem dependências além do gerador de QR (qrcode.js). */
(() => {
"use strict";
// ============================================================ utilidades
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ls = { get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
const ST = [["aos", "Aguardando O.S."], ["pen", "Pendente"], ["and", "Em andamento"], ["peca", "Aguardando peça"], ["parada", "Aguardando parada"], ["terc", "Aguardando terceiro"], ["exec", "Executada"], ["nn", "Não é mais necessária"]];
const ST_N = Object.fromEntries(ST);
const ABERTOS = ["aos", "pen", "and", "peca", "parada", "terc"], AGUARD = ["peca", "parada", "terc"];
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
document.addEventListener("change", e => { const s = e.target.closest("[data-osel]"); if (!s) return; const i = s.parentNode.querySelector("input"); i.hidden = s.value !== "1"; if (!i.hidden) i.focus(); });
document.addEventListener("change", e => { const s = e.target.closest("[data-solsel]"); if (!s) return; const i = s.parentNode.querySelector("input"); i.hidden = s.value !== "__outro"; if (!i.hidden) i.focus(); });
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
const hojeISO = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const isoDe = t => { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const somaISO = (iso, n) => { const d = new Date(dIn(iso)); d.setDate(d.getDate() + n); return isoDe(d.getTime()); };
const brISO = (iso, ano) => iso ? iso.split("-").reverse().slice(0, ano ? 3 : 2).join("/") : "";
const DSEM = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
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
  const json = (r.headers.get("content-type") || "").includes("json");
  const j = json ? await r.json().catch(() => ({})) : {};
  if (r.ok && !json) throw Object.assign(new Error("O servidor deu uma resposta inesperada. Atualize a página e tente de novo."), { status: 502 });
  if (r.status === 401 && TOKEN && !path.startsWith("/api/auth?") && !(o.body && o.body.acao === "trocar_pin")) { sair("Sua sessão expirou. Entre novamente."); }
  if (!r.ok) throw Object.assign(new Error(j.error || "Erro " + r.status), { status: r.status, dados: j });
  return j;
}
const post = (path, body) => api(path, { method: "POST", body });

// ---------- sem internet: o que a pessoa faz fica guardado no celular e é enviado quando o sinal voltar
const ehRede = e => e && !e.status;
let FILA = []; try { FILA = JSON.parse(ls.get("qss_fila") || "[]"); } catch (e) { FILA = []; }
function salvarFila() { try { localStorage.setItem("qss_fila", JSON.stringify(FILA)); return true; } catch (e) { return false; } }
function enfileirar(it) { FILA.push({ ...it, at: Date.now() }); if (!salvarFila()) { FILA.pop(); toast("A memória do aparelho está cheia: não deu para guardar. Tente sem fotos.", 7000); return false; } mostrarFila(); return true; }
function mostrarFila() {
  if (FILA.length) note(`📶 Sem internet: ${FILA.length} ${FILA.length > 1 ? "itens guardados" : "item guardado"} no celular. ${FILA.length > 1 ? "Serão enviados" : "Será enviado"} sozinho quando o sinal voltar.`, "fila");
  else if (noteKey === "fila") note("");
}
async function enviarFila() {
  if (!FILA.length || enviarFila.on || !TOKEN) return;
  enviarFila.on = 1; let n = 0;
  try {
    while (FILA.length) {
      const it = FILA[0], body = { ...it.body };
      if (it.fotos && it.fotos.length) { const ids = []; for (const f of it.fotos) ids.push((await post("/api/foto", { b64: f.b64, mime: f.mime })).id); body.fotos = [...(body.fotos || []), ...ids]; it.fotos = []; salvarFila(); }
      try { await post(it.path, body); n++; } catch (e) { if (ehRede(e)) throw e; toast("Um item guardado não foi aceito: " + esc(e.message), 8000); }
      FILA.shift(); salvarFila();
    }
  } catch (e) {} finally { enviarFila.on = 0; mostrarFila(); }
  if (n) { toast(n + (n > 1 ? " itens guardados foram enviados." : " item guardado foi enviado."), 5000); REV = ""; loadQuadro(); loadMeus(); }
}
addEventListener("online", () => setTimeout(enviarFila, 1500));
setInterval(() => { if (FILA.length) enviarFila(); }, 30e3);
// fotos: tenta enviar; sem internet, guarda comprimidas para enviar depois
async function fotosOuGuardar(files) {
  if (!files || !files.length) return { ids: [], guardar: [] };
  try { return { ids: await enviarFotos(files), guardar: [] }; }
  catch (e) { if (!ehRede(e)) throw e; const g = []; for (const f of files) { const c = await comprimir(f, 1280, 0.7); g.push({ b64: c.b64, mime: c.mime }); } return { ids: [], guardar: g }; }
}
// cópia local dos dados para abrir sem internet
function guardarCache() { try { localStorage.setItem("qss_cache", JSON.stringify({ state, extras, rev: REV, sla: SLA, meus: MEUS, users: USERS, me: ME, pode: PODE, at: Date.now() })); } catch (e) {} }
function lerCache() { try { return JSON.parse(ls.get("qss_cache") || "null"); } catch (e) { return null; } }

// ---------- ditado por voz (microfone) nos campos de texto
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const micBtn = alvo => SR ? `<button type="button" class="mic" data-mic="${alvo}" aria-label="Falar em vez de digitar" title="Falar em vez de digitar">🎤</button>` : "";
let ouvindo = null;
document.addEventListener("click", e => {
  const b = e.target.closest("[data-mic]"); if (!b || !SR) return;
  e.preventDefault();
  if (ouvindo) { try { ouvindo.stop(); } catch (x) {} return; }
  const alvo = $(b.dataset.mic); if (!alvo) return;
  const rec = new SR(); rec.lang = "pt-BR"; rec.interimResults = false; rec.maxAlternatives = 1;
  rec.onresult = ev => { const t = Array.from(ev.results).map(r => r[0].transcript).join(" ").trim(); if (!t) return; alvo.value = (alvo.value ? alvo.value.replace(/\s+$/, "") + " " : "") + t.charAt(0).toUpperCase() + t.slice(1); alvo.dataset.sujo = "1"; alvo.dispatchEvent(new Event("input", { bubbles: true })); };
  rec.onerror = ev => { if (ev.error === "not-allowed") toast("Libere o microfone para este site nas configurações do navegador."); else if (ev.error !== "no-speech" && ev.error !== "aborted") toast("Não consegui ouvir. Tente de novo."); };
  rec.onend = () => { ouvindo = null; document.querySelectorAll(".mic.on").forEach(x => x.classList.remove("on")); };
  try { rec.start(); ouvindo = rec; b.classList.add("on"); } catch (x) { ouvindo = null; }
});

// ---------- riscos e itens de segurança antes de iniciar
const RISCOS = { eletrica: ["⚡ Elétrica", ["Equipamento bloqueado e etiquetado (LOTO)", "Ausência de tensão testada"]], confinado: ["🕳️ Espaço confinado", ["PET (permissão de entrada) emitida", "Atmosfera medida", "Vigia presente"]], quente: ["🔥 Trabalho a quente", ["PT de trabalho a quente emitida", "Extintor no local", "Área livre de inflamáveis"]], altura: ["🪜 Altura", ["PT de trabalho em altura emitida", "Cinto e ancoragem conferidos"]] };
const controles = d => ["Área liberada pela operação", "EPIs conferidos", ...(d.risco || []).flatMap(r => (RISCOS[r] || [0, []])[1])];
function pedirSeg(id) {
  const r = rowById(id), lista = controles(get(id));
  return new Promise(ok => {
    abrirModal(`<div class="mhead"><div><h2>Antes de iniciar</h2><span class="mut small">SS ${esc(r.ss)} · ${esc((get(id).risco || []).map(x => RISCOS[x][0]).join("  "))}</span></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<div class="mbody"><div class="chklist seg">${lista.map((t, i) => `<label class="chk"><input type="checkbox" data-sg="${i}"><span>${esc(t)}</span></label>`).join("")}</div>
<div class="acts" style="margin-top:12px"><button class="btn pri" id="sgok" type="button" disabled>Tudo conferido, iniciar</button><button class="btn" type="button" id="sgno">Voltar</button></div></div>`, true);
    let feito = false; const fim = v => { if (feito) return; feito = true; fecharModal(true); ok(v); };
    const cks = [...$("mcont").querySelectorAll("[data-sg]")];
    cks.forEach(c => c.addEventListener("change", () => { $("sgok").disabled = !cks.every(x => x.checked); }));
    $("sgok").addEventListener("click", () => fim(lista)); $("sgno").addEventListener("click", () => fim(null));
    $("mcont").querySelector("[data-fechar]").addEventListener("click", () => fim(null));
  });
}
const precisaSeg = id => { const d = get(id); return (d.risco || []).length && !d.seg; };
function pedirPeca(id, atual) {
  const p = atual || get(id).peca || {};
  return new Promise(ok => {
    abrirModal(`<div class="mhead"><div><h2>Aguardando peça</h2><span class="mut small">Opcional: ajuda a cobrar o almoxarifado e o fornecedor.</span></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<form class="mbody" id="fpc"><label class="fld"><span>Qual peça?</span><input name="desc" maxlength="120" value="${esc(p.desc || "")}" placeholder="Ex.: Selo mecânico 35 mm"></label>
<div class="grid2"><label class="fld"><span>Nº requisição / pedido</span><input name="req" maxlength="40" value="${esc(p.req || "")}"></label><label class="fld"><span>Previsão de chegada</span><input name="prev" type="date" value="${esc(p.prev || "")}"></label></div>
<div class="acts"><button class="btn pri" type="submit">Salvar</button><button class="btn" type="button" id="pcpula">${atual ? "Cancelar" : "Pular"}</button></div></form>`, true);
    let feito = false; const fim = v => { if (feito) return; feito = true; fecharModal(true); ok(v); };
    $("fpc").addEventListener("submit", e => { e.preventDefault(); const f = e.target; fim({ desc: f.desc.value, req: f.req.value, prev: f.prev.value }); });
    $("pcpula").addEventListener("click", () => fim(atual ? null : {})); $("mcont").querySelector("[data-fechar]").addEventListener("click", () => fim(null));
  });
}
const fmtMin = ms => { const m = Math.round(ms / 6e4); return m < 60 ? m + " min" : Math.floor(m / 60) + "h" + String(m % 60).padStart(2, "0"); };
const tempoTot = d => d.tempo ? Object.values(d.tempo.tot || {}).reduce((a, b) => a + b, 0) + Object.values(d.tempo.on || {}).reduce((a, i) => a + Math.max(0, Date.now() - i), 0) : 0;
const souSolicitante = id => (extras[id] || {}).sid === ME.id || MEUS.some(p => (p.ssid || "p-" + p.id) === id);

// fotos: compressão no aparelho, envio e exibição com autenticação
async function comprimir(file, maxPx, q) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(file); });
  const max = maxPx || 1600, k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
  const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", q || 0.8));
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
  mostrarFotosPend(k);
});
function mostrarFotosPend(k) {
  const pv = $(k + "-prev"); if (!pv || !pend[k]) return;
  pv.innerHTML = pend[k].map(f => `<img src="${URL.createObjectURL(f)}" alt="">`).join("") + (pend[k].length ? ` <button type="button" class="link" data-limpa="${k}">limpar</button>` : "");
}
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
function confirmar(titulo, texto, botao, perigo) {
  return new Promise(ok => {
    abrirModal(`<div class="mhead"><h2>${esc(titulo)}</h2><button class="x" data-fechar aria-label="Fechar">×</button></div><div class="mbody"><p style="margin:0 0 14px">${esc(texto)}</p>
<div class="acts"><button class="btn ${perigo ? "dan" : "pri"}" id="cfsim" type="button">${esc(botao)}</button><button class="btn" id="cfnao" type="button">Voltar</button></div></div>`, true);
    let feito = false; const fim = v => { if (feito) return; feito = true; fecharModal(true); ok(v); };
    $("cfsim").addEventListener("click", () => fim(true)); $("cfnao").addEventListener("click", () => fim(false));
    $("mcont").querySelector("[data-fechar]").addEventListener("click", () => fim(false));
  });
}
function sincronizarPedido(p) { // mantém "Meus pedidos" e a Gestão iguais logo após qualquer ação
  if (!p) return;
  const a = MEUS.find(x => x.id === p.id); if (a) Object.assign(a, p);
  if (TODOS) { const i = TODOS.findIndex(x => x.id === p.id); if (i >= 0) TODOS[i] = p; else TODOS.unshift(p); }
  if (view === "meus") rMeus(); if (view === "gestao") rGestao(); badges();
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
function sair(msg) { if (TOKEN && PUSH_OK) desativarPush(TOKEN); faixa("fx-push", ""); TOKEN = ""; ls.del("qss_tok"); ME = null; PODE = []; clearInterval(timers.a); clearInterval(timers.b); mostrarLogin(msg); }

// ============================================================ app: abas e rotas
const TABS = [
  ["quadro", "Quadro", () => true],
  ["tarefas", "Minhas tarefas", () => pode("status"), "b-tar"],
  ["solicitar", "Solicitar", () => pode("pedir")],
  ["meus", "Meus pedidos", () => true, "b-meus"],
  ["equip", "Equipamentos", () => true],
  ["gestao", "Gestão", () => pode("abrir") || pode("usuarios"), "b-gest"],
  ["indicadores", "Indicadores", () => pode("indicadores")],
  ["tv", "Modo TV", () => true, "", true],
];
const timers = {};
let wake = null;
function tvLigado(on) {
  clearInterval(timers.tv);
  if (on) {
    timers.tv = setInterval(() => { if (view === "tv") { loadQuadro(); rTv(); } }, 20e3);
    try { if (navigator.wakeLock && !wake) navigator.wakeLock.request("screen").then(w => { wake = w; w.addEventListener("release", () => { wake = null; }); }).catch(() => {}); } catch (e) {}
  } else if (wake) { wake.release().catch(() => {}); wake = null; }
}
function iniciarApp() {
  $("login").hidden = true; $("app").hidden = false;
  $("tabs").innerHTML = TABS.filter(t => t[2]() && !t[4]).map(t => `<a href="#${t[0]}" data-v="${t[0]}">${t[1]}${t[3] ? ` <span class="badge" id="${t[3]}"></span>` : ""}</a>`).join("");
  $("views").innerHTML = TABS.filter(t => t[2]()).map(t => `<section class="view wrap" id="v-${t[0]}" hidden></section>`).join("");
  renderUser(); route();
  carregarTudo();
  clearInterval(timers.a); clearInterval(timers.b);
  timers.a = setInterval(() => { if (!document.hidden) loadQuadro(); }, 30e3);
  timers.b = setInterval(() => { if (!document.hidden) { loadMeus(); if (pode("abrir")) loadTodos(); } }, 60e3);
  if (ME.trocarPin) abrirTrocaPin(true);
  setTimeout(() => { if (ME && view !== "tv") conviteAvisos(); }, 2500);
  if (!window._visConvite) { window._visConvite = 1; document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && ME) conviteAvisos(); }); }
}
async function carregarTudo() {
  await Promise.all([loadQuadro(), loadMeus(), loadUsers(), loadEquip(), pode("abrir") ? loadTodos() : null]);
}
let abrirSSDireto = "";
function abrirPendente() { if (abrirSSDireto && loaded && rowById(abrirSSDireto)) { const i = abrirSSDireto; abrirSSDireto = ""; abrirPainel(i); } }
function route() {
  const h = decodeURIComponent((location.hash || "#quadro").slice(1)); const [v, ...p] = h.split("/");
  if (v === "ss" && p.length) { abrirSSDireto = p.join("/"); history.replaceState(null, "", "#quadro"); }
  const ok = TABS.find(t => t[0] === v && t[2]());
  view = ok ? v : "quadro"; param = p.join("/");
  document.querySelectorAll(".view").forEach(s => (s.hidden = s.id !== "v-" + view));
  document.body.classList.toggle("tvmode", view === "tv"); tvLigado(view === "tv");
  document.querySelectorAll("#tabs a").forEach(a => (a.dataset.v === view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (noteKey === "nav") note("");
  render(); abrirPendente();
  if (view === "meus") setTimeout(() => { marcarVistos(); badges(); }, 3000);
}
addEventListener("hashchange", () => { if (location.hash.startsWith("#redefinir=")) return location.reload(); fecharModal(true); route(); scrollTo(0, 0); });
// ---- guarda o que a pessoa está digitando quando a tela é redesenhada pelas atualizações automáticas
document.addEventListener("input", e => { if (e.target.matches && e.target.matches("input,textarea,select")) e.target.dataset.sujo = "1"; }, true);
document.addEventListener("change", e => { if (e.target.matches && e.target.matches("input,textarea,select")) e.target.dataset.sujo = "1"; }, true);
function chaveCampo(el, i) { const f = el.form || el.closest("[id]"), d = el.closest("[data-pid]"); return (f ? f.id : "") + "|" + (d ? d.dataset.pid : "") + "|" + (el.name || el.id || "#" + i) + "|" + (el.type === "radio" ? el.value : ""); }
function camposDe(root) { return root ? [...root.querySelectorAll("input,textarea,select")].filter(el => el.type !== "file" && el.type !== "hidden" && !el.matches("[data-ja],[data-st],[data-chk]")) : []; }
function esquecer(id) { const f = $(id); if (!f) return; f.reset(); camposDe(f).forEach(el => delete el.dataset.sujo); }
function preservar(fn) {
  const roots = [$("views"), $("mcont")];
  const salvo = new Map(); let foco = null;
  roots.forEach(r => camposDe(r).forEach((el, i) => {
    const k = chaveCampo(el, i);
    if (el.dataset.sujo) salvo.set(k, { v: el.value, c: el.checked });
    if (el === document.activeElement) foco = { k, a: el.selectionStart, b: el.selectionEnd };
  }));
  fn();
  if (!salvo.size && !foco) return;
  roots.forEach(r => camposDe(r).forEach((el, i) => {
    const k = chaveCampo(el, i), x = salvo.get(k);
    if (x) { if (el.type === "checkbox" || el.type === "radio") el.checked = x.c; else el.value = x.v; el.dataset.sujo = "1"; if (el.dataset.setor || el.dataset.solsel || el.dataset.osel) { const i = el.parentNode.querySelector("input"); if (i) i.hidden = el.value !== "__outro"; } }
    if (foco && foco.k === k && document.activeElement !== el) { el.focus({ preventScroll: true }); try { if (foco.a != null) el.setSelectionRange(foco.a, foco.b); } catch (e) {} }
  }));
  Object.keys(pend).forEach(mostrarFotosPend);
}
function render() {
  if (!ME) return;
  preservar(() => {
    ({ quadro: rQuadro, tarefas: rTarefas, solicitar: rSolicitar, meus: rMeus, equip: rEquip, gestao: rGestao, indicadores: rInd, tv: rTv }[view] || rQuadro)();
    badges();
    if (painelId && !$("modal").hidden) renderPainel();
  });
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
    if (noteKey === "load" || noteKey === "off") note("");
    render(); guardarCache(); abrirPendente(); if (FILA.length) enviarFila();
  } catch (e) { if (e.status !== 401 && !FILA.length) note(loaded ? "Sem conexão com o servidor no momento. Tentando de novo…" : "Não foi possível carregar o quadro: " + e.message, "load"); }
}
async function loadMeus() { try { const locais = FILA.some(x => x.path === "/api/pedidos") ? MEUS.filter(p => p.local) : []; MEUS = [...locais, ...((await api("/api/pedidos")).pedidos || [])]; guardarCache(); if (view === "meus") preservar(rMeus); badges(); avisoNovidade(); } catch (e) {} }
async function loadTodos() { try { TODOS = (await api("/api/pedidos?todos=1")).pedidos || []; if (view === "gestao") preservar(rGestao); badges(); } catch (e) {} }
async function loadUsers() { try { USERS = (await api("/api/usuarios")).usuarios || []; } catch (e) {} }
async function loadEquip() { try { const j = await api("/api/equip"); EQUIP = j.equip || []; EQUIP_PADRAO = j.padrao || 0; EQUIP_MAP = Object.fromEntries(EQUIP.map(e => [e.tag, e])); if (view === "equip" || view === "quadro") render(); } catch (e) {} }

function allRows() {
  const ex = Object.entries(extras).map(([id, e]) => ({ id, ss: e.ss, data: e.data, sol: e.sol, desc: e.desc, of: e.of, tag: e.tag || "", area: e.area || "", criado: e.criado || 0, extra: true })).sort((a, b) => a.criado - b.criado);
  return CAD.concat(ex);
}
const rowById = id => allRows().find(r => r.id === id);
const get = id => state[id] || { status: "aos", votos: {}, prio: "" };
const stOf = id => get(id).status || "aos";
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
  const c = { ab: 0, os: 0, and: 0, ag: 0, exec: 0, late: 0, urg: 0, imp: 0 };
  rs.forEach(r => { const s = stOf(r.id); if (s === "aos") c.os++; if (ABERTOS.includes(s)) { c.ab++; const p = get(r.id).prio; if (p === "urg") c.urg++; if (p === "imp") c.imp++; if (atrasada(r)) c.late++; } if (s === "and") c.and++; if (AGUARD.includes(s)) c.ag++; if (s === "exec") c.exec++; });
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
  if (acao === "programar") { d.prog = x.dia; if (x.uid !== undefined) { const u = USERS.find(y => y.id === x.uid); d.exec = u ? { id: u.id, nome: u.nome } : null; } }
  if (acao === "fechar") { d.status = "exec"; d.fech = { txt: x.txt, horas: x.horas, pecas: x.pecas, por: ME.nome, at: Date.now() }; d.conf = null; }
  if (acao === "peca") d.peca = x.peca;
  if (acao === "status" && x.peca) d.peca = x.peca;
  if (acao === "status" && x.seg) d.seg = { por: ME.nome };
  if (acao === "risco") d.risco = x.itens;
  if (acao === "tempo") { d.tempo = JSON.parse(JSON.stringify(d.tempo || { on: {}, tot: {} })); d.tempo.on = d.tempo.on || {}; d.tempo.tot = d.tempo.tot || {}; if (x.modo === "ini") { d.tempo.on[ME.id] = d.tempo.on[ME.id] || Date.now(); if (d.status !== "and") d.status = "and"; if (x.seg) d.seg = { por: ME.nome }; } else if (d.tempo.on[ME.id]) { d.tempo.tot[ME.id] = (d.tempo.tot[ME.id] || 0) + Date.now() - d.tempo.on[ME.id]; delete d.tempo.on[ME.id]; } }
  if (acao === "confirmar") { if (x.ok) d.conf = { ok: true, por: ME.nome }; else { d.conf = { ok: false, motivo: x.motivo }; d.status = "pen"; d.fech = null; } }
  if (acao === "os") { d.os = { n: x.n || "", por: ME.nome }; if (d.status === "aos") d.status = x.status || "pen"; }
  if (acao === "check" && d.chk && d.chk[x.i]) d.chk[x.i] = { ...d.chk[x.i], ok: !!x.ok, por: ME.nome };
  const c = {}; Object.values(d.votos).forEach(v => { if (v && PESO[v.p]) c[v.p] = (c[v.p] || 0) + 1; });
  let w = ""; Object.keys(c).forEach(p => { if (!w || c[p] > c[w] || (c[p] === c[w] && PESO[p] > PESO[w])) w = p; });
  d.div = Object.keys(c).length > 1; d.prio = d.prioOf || w;
  return d;
}
async function acaoSS(id, acao, extra, guardar) {
  busy++;
  const antes = state[id];
  if (["voto", "oficial", "obs", "area", "status", "designar", "programar", "check", "os", "fechar", "peca", "risco", "tempo", "confirmar"].includes(acao)) { state[id] = previa(id, acao, extra || {}); render(); }
  try {
    const j = await post("/api/ss", { id, acao, ...extra });
    state[id] = j.doc; REV = "";
    render(); guardarCache();
    if (guardar && guardar.length) { enfileirar({ path: "/api/ss", body: { id, acao: "foto", tipo: acao === "fechar" ? "depois" : "antes" }, fotos: guardar }); enviarFila(); }
    return j.doc;
  } catch (e) {
    if (ehRede(e) && acao !== "os_lote" && enfileirar({ path: "/api/ss", body: { id, acao, ...extra }, fotos: guardar || [] })) { guardarCache(); return state[id]; }
    state[id] = antes; render();
    if (!(e.dados && e.dados.seg)) toast("Não salvou: " + esc(e.message), 5000);
    throw e;
  }
  finally { busy--; }
}
function mudarStatus(id, v) {
  if (stOf(id) === "aos" && v !== "aos") return abrirOS(id, v);
  if (v === "aos") return toast(pode("designar") ? "Para voltar a Aguardando O.S., use “Desfazer O.S.” no painel da SS." : "Só o responsável pode voltar a SS para Aguardando O.S.", 5000);
  if (v === "exec") return abrirFechamento(id);
  (async () => {
    const x = { valor: v };
    if (v === "and" && precisaSeg(id)) { const sg = await pedirSeg(id); if (!sg) return render(); x.seg = sg; }
    if (v === "peca") { const pc = await pedirPeca(id); if (!pc) return render(); if (pc.desc || pc.req || pc.prev) x.peca = pc; }
    toast("Status: " + esc(ST_N[v]));
    acaoSS(id, "status", x).catch(() => {});
  })();
}
async function trabalho(id, modo) {
  const x = { modo };
  if (modo === "ini" && stOf(id) !== "and" && precisaSeg(id)) { const sg = await pedirSeg(id); if (!sg) return abrirPainel(id); x.seg = sg; abrirPainel(id); }
  acaoSS(id, "tempo", x).then(() => toast(modo === "ini" ? "Cronômetro ligado. Bom trabalho!" : "Pausado.")).catch(() => {});
}
// confirmação de quem pediu (painel e Meus pedidos)
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-conf]"); if (!b) return;
  const id = b.dataset.cid;
  if (b.dataset.conf === "sim") { acaoSS(id, "confirmar", { ok: 1 }).then(() => { toast("Obrigado! SS encerrada."); badges(); if (view === "meus") rMeus(); }).catch(() => {}); return; }
  abrirModal(`<div class="mhead"><h2>O que ainda está errado?</h2><button class="x" data-fechar aria-label="Fechar">×</button></div>
<form class="mbody" id="freab"><div class="micwrap"><textarea id="rmot" name="m" maxlength="300" required placeholder="Ex.: continua vazando pela gaxeta"></textarea>${micBtn("rmot")}</div>
<div class="acts"><button class="btn pri" type="submit">Reabrir a SS</button><button class="btn" type="button" data-fechar>Voltar</button></div></form>`, true);
  $("freab").addEventListener("submit", ev => { ev.preventDefault(); const m = ev.target.m.value.trim(); if (!m) return; fecharModal(true); acaoSS(id, "confirmar", { ok: 0, motivo: m }).then(() => { toast("SS reaberta. A manutenção foi avisada."); badges(); if (view === "meus") rMeus(); }).catch(() => {}); });
});
// relógio do cronômetro no painel
setInterval(() => document.querySelectorAll(".rel[data-desde]").forEach(x => { x.textContent = fmtMin(Date.now() - +x.dataset.desde); }), 30e3);
// a SS virou O.S.: número opcional e o status com que ela começa
function abrirOS(id, depois) {
  const r = rowById(id); if (!r) return;
  if (!podeStatus(r)) return toast("Seu perfil não pode registrar a O.S. desta SS.");
  const d = get(id), ini = depois && !["aos", "exec", "nn"].includes(depois) ? depois : d.stPrev && !["aos", "exec", "nn"].includes(d.stPrev) ? d.stPrev : "pen";
  abrirModal(`<div class="mhead"><div><h2>SS ${esc(r.ss)} virou O.S.?</h2><span class="mut small">${esc(String(r.desc).slice(0, 140))}</span></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<form class="mbody" id="fos"><div class="grid2"><label class="fld"><span>Nº da O.S. (se tiver)</span><input name="n" maxlength="20" inputmode="numeric" placeholder="Ex.: 45871" value="${esc((d.os && d.os.n) || "")}"></label>
<label class="fld"><span>Começa como</span><select name="st">${opts(ST.filter(x => ABERTOS.includes(x[0]) && x[0] !== "aos"), ini)}</select></label></div>
${depois === "exec" ? `<p class="mut small" style="margin:0">Depois de confirmar, abre o fechamento para registrar o serviço feito.</p>` : ""}
<p class="mut small" style="margin:0">Se ainda não virou O.S., é só fechar: a SS continua em “Aguardando O.S.”.</p>
<div class="acts"><button class="btn pri" type="submit">Sim, virou O.S.</button><button class="btn" type="button" data-fechar>Ainda não</button></div></form>`, true);
  $("fos").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target; fecharModal(true);
    try { await acaoSS(id, "os", { n: f.n.value, status: f.st.value }); toast("SS " + esc(r.ss) + " virou O.S." + (f.n.value.trim() ? " nº " + esc(f.n.value.trim()) : "") + "."); if (depois === "exec") abrirFechamento(id); } catch (err) {}
  });
}
function abrirFechamento(id) {
  const r = rowById(id);
  abrirModal(`<div class="mhead"><div><h2>Concluir SS ${esc(r.ss)}</h2><span class="mut small">${esc(r.desc)}</span></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<form class="mbody" id="ffech">${(() => { const pc = (get(id).chk || []).filter(x => !x.ok); return pc.length ? `<div class="alert" style="margin:0">Checklist com ${pc.length} item(ns) não marcado(s): ${esc(pc.slice(0, 4).map(x => x.t).join("; "))}${pc.length > 4 ? "…" : ""}. Marque no painel da SS ou explique no serviço realizado.</div>` : ""; })()}
<label class="fld"><span>Serviço realizado *</span><div class="micwrap"><textarea name="txt" id="ftxt" maxlength="600" required placeholder="Ex.: Trocado rolamento do lado acoplado, alinhado e testado."></textarea>${micBtn("ftxt")}</div></label>
<div class="grid2"><label class="fld"><span>Horas trabalhadas${tempoTot(get(id)) ? ` <small class="mut">(cronômetro: ${fmtMin(tempoTot(get(id)))})</small>` : ""}</span><input name="horas" inputmode="decimal" placeholder="Ex.: 2,5" value="${tempoTot(get(id)) ? String(Math.round(tempoTot(get(id)) / 36e4) / 10).replace(".", ",") : ""}"></label>
<label class="fld"><span>Peças / materiais usados</span><input name="pecas" maxlength="300" placeholder="Ex.: Rolamento 6205"></label></div>
<div class="fld"><span>Fotos de depois (opcional)</span>${fotoInput("ffech-f", "Tirar ou escolher fotos")}</div>
<div class="acts"><button class="btn pri" type="submit">Concluir SS</button><button class="btn" type="button" data-fechar>Cancelar</button></div></form>`, true);
  $("ffech").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target, b = f.querySelector("button[type=submit]"); b.disabled = true; b.textContent = "Salvando…";
    try { const fo = await fotosOuGuardar(pend["ffech-f"] || []); delete pend["ffech-f"];
      await acaoSS(id, "fechar", { txt: f.txt.value, horas: f.horas.value, pecas: f.pecas.value, fotos: fo.ids }, fo.guardar); fecharModal(true); toast("SS " + esc(r.ss) + " concluída." + (FILA.length ? " (guardado no celular)" : "")); }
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
  const tags = (d.os && d.os.n ? `<span class="tag">O.S. ${esc(d.os.n)}</span>` : "") + (d.tempo && d.tempo.on && Object.keys(d.tempo.on).length ? `<span class="tag info">⏱ em execução</span>` : "") + (st === "peca" && d.peca && d.peca.prev && d.peca.prev < hojeISO() ? `<span class="tag bad">peça atrasada</span>` : "") + ((d.risco || []).length && ABERTOS.includes(st) ? `<span class="tag warn" title="${esc(d.risco.map(x => RISCOS[x][0]).join(", "))}">⚠ risco</span>` : "") + (d.reab && ABERTOS.includes(st) ? `<span class="tag bad">reaberta</span>` : "") + (d.solFim && !d.solFim.nao && ABERTOS.includes(st) ? `<span class="tag good" title="Quem pediu respondeu por e-mail que a atividade já foi finalizada">quem pediu: já feito</span>` : "") + slaTag(r) + (d.prog && ABERTOS.includes(st) ? `<span class="tag${d.prog < hojeISO() ? " bad" : d.prog === hojeISO() ? " good" : ""}">📅 ${d.prog === hojeISO() ? "hoje" : esc(brISO(d.prog))}</span>` : "") + (d.exec ? `<span class="tag info">${esc(d.exec.nome)}</span>` : "") + (d.prioOf ? `<span class="tag good">Prioridade oficial</span>` : "") + (d.div && !d.prioOf ? `<span class="tag warn">Votos divergentes</span>` : "") + (r.extra ? `<span class="tag">Pelo painel</span>` : "") + (d.ncom ? `<span class="tag">${d.ncom} coment.</span>` : "") + ((d.fotos || []).length ? `<span class="tag">${d.fotos.length} foto(s)</span>` : "");
  const sel = st === "aos" ? (podeStatus(r) ? `<button type="button" class="btn sm osbtn" data-os="${esc(r.id)}">Virou O.S.?</button>` : `<span class="tag warn">Aguardando O.S.</span>`)
    : podeStatus(r) ? `<select class="sts s-${st}" data-st="${esc(r.id)}" aria-label="Status">${opts(ST.filter(x => x[0] !== "aos"), st)}</select>` : `<span class="tag">${esc(ST_N[st])}</span>`;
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
    const o2 = e.target.closest("[data-os]"); if (o2) { abrirOS(o2.dataset.os); return; }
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
<span class="sp"></span><span id="cnt"></span><button class="link" id="clr" type="button">Limpar filtros</button><button class="link" id="xls" type="button">Baixar Excel</button><a class="link" href="#tv">Modo TV</a>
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
  $("board").innerHTML = t("", c.ab, "Em aberto", "abertos|") + t("t-os", c.os, "Aguardando O.S.", "aos|") + t("t-run", c.and, "Em andamento", "and|") + t("t-wait", c.ag, "Aguardando", "aguard|") + t("t-late", c.late, "Atrasadas", "late|") + t("t-urg", c.urg, "Urgentes em aberto", "abertos|urg") + t("t-imp", c.imp, "Importantes em aberto", "abertos|imp") + t("t-ok", c.exec, "Executadas", "exec|");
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
  const L = [["SS", "Data", "Solicitante", "Descrição", "Equipamento", "Área", "Setor", "Status", "Nº O.S.", "Prioridade", "Prioridade oficial", "Executante", "Prazo", "Atrasada", "Serviço realizado", "Horas", "Peças", "Concluída em", "Observação", "Atualizado por", "Atualizado em"]];
  rs.forEach(r => { const d = get(r.id), f = d.fech || {}; L.push([r.ss, r.data, r.sol, r.desc, tagsOf(r).join(" "), areaTxt(areaDe(r)), setorOf(r.of).join(" / "), ST_N[stOf(r.id)], d.os ? (d.os.n || "Sim") : "", PR_N[d.prio || ""], d.prioOf ? "Sim" : "", d.exec ? d.exec.nome : "", ABERTOS.includes(stOf(r.id)) ? when(prazoDe(r)) : "", atrasada(r) ? "Sim" : "", f.txt || "", f.horas || "", f.pecas || "", f.at ? when(f.at) : "", d.obs || "", d.by || "", d.at ? when(d.at) : ""]); });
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
function trabalhoHTML(id, d, r, st) {
  if (!podeStatus(r) || !ABERTOS.includes(st) || st === "aos") return "";
  const on = d.tempo && d.tempo.on && d.tempo.on[ME.id], tot = tempoTot(d);
  return `<div class="trab">${on ? `<button class="btn sm" id="ptpausa" type="button">⏸ Pausar</button><span class="small"><b class="rel" data-desde="${on}">${fmtMin(Date.now() - on)}</b> <span class="mut">trabalhando agora</span></span>` : `<button class="btn sm pri" id="ptini" type="button">▶ Iniciar trabalho</button>`}${tot ? `<span class="mut small">total ${fmtMin(tot)}</span>` : ""}</div>`;
}
function pecaRiscoHTML(id, d, r, st) {
  const ed = podeStatus(r) || pode("designar"), rs = d.risco || [], p = d.peca || {};
  const peca = (st === "peca" || p.desc || p.req) ? `<div class="small" style="margin-bottom:8px">🔩 <b>Peça:</b> ${esc([p.desc || "não informada", p.req && "req. " + p.req].filter(Boolean).join(" · "))}${p.prev ? ` · chega ${esc(brISO(p.prev))}${p.prev < hojeISO() && st === "peca" ? ` <span class="tag bad">atrasada</span>` : ""}` : ""}${ed ? ` <button class="link" id="ppeca" type="button">editar</button>` : ""}</div>` : "";
  const risco = ed ? `<div class="riscos"><span class="mut small">Riscos:</span>${Object.entries(RISCOS).map(([k, v]) => `<button type="button" class="rk" data-rk="${k}" aria-pressed="${rs.includes(k)}">${esc(v[0])}</button>`).join("")}${d.seg ? `<span class="tag good" title="${esc((d.seg.itens || []).join("; "))}">✔ segurança conferida${d.seg.por ? " · " + esc(d.seg.por.split(" ")[0]) : ""}</span>` : ""}</div>`
    : rs.length ? `<div class="small">⚠ <b>Riscos:</b> ${esc(rs.map(x => RISCOS[x][0]).join("  "))}</div>` : "";
  return peca || risco ? `<div class="sec">${peca}${risco}</div>` : "";
}
function confHTML(id, d, st) {
  if (st !== "exec" || (d.conf && d.conf.ok) || !souSolicitante(id)) return "";
  return `<div class="sec conf"><h4>Ficou resolvido?</h4><p class="small mut" style="margin:0 0 8px">Concluída por ${esc((d.fech && d.fech.por) || "manutenção")}. Confirme para encerrar ou reabra se o problema continua.</p>
<div class="acts"><button class="btn pri sm" type="button" data-conf="sim" data-cid="${esc(id)}">👍 Sim, resolvido</button><button class="btn sm" type="button" data-conf="nao" data-cid="${esc(id)}">Não, reabrir</button></div></div>`;
}
let chkEdit = "";
function chkHTML(id, d, r) {
  const chk = d.chk || [], podeM = podeStatus(r) || pode("designar");
  if (!chk.length && !pode("designar")) return "";
  if (chkEdit === id) return `<div class="sec"><h4>Checklist</h4><textarea id="pchkt" rows="6" placeholder="Um item por linha&#10;Ex.: Verificar vibração&#10;Reapertar base&#10;Lubrificar rolamentos">${esc(chk.map(x => x.t).join("\n"))}</textarea>
<div class="acts" style="margin-top:8px"><button class="btn sm pri" id="pchksalva" type="button">Salvar checklist</button><button class="btn sm" id="pchkcanc" type="button">Cancelar</button></div></div>`;
  const feitos = chk.filter(x => x.ok).length;
  return `<div class="sec"><h4>Checklist ${chk.length ? `<span class="tag ${feitos === chk.length ? "good" : ""}">${feitos}/${chk.length}</span>` : ""}</h4>
${chk.length ? `<div class="chklist">${chk.map((x, i) => `<label class="chk"><input type="checkbox" data-chk="${i}"${x.ok ? " checked" : ""}${podeM ? "" : " disabled"}><span>${esc(x.t)}${x.ok && x.por ? ` <small class="mut">· ${esc(x.por)}</small>` : ""}</span></label>`).join("")}</div>` : `<p class="mut small" style="margin:0 0 6px">Sem checklist. Útil para padronizar inspeções e preventivas.</p>`}
${pode("designar") ? `<button class="link" id="pchked" type="button">${chk.length ? "Editar itens" : "Criar checklist"}</button>` : ""}</div>`;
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
<div><span>Área</span>${pode("status") ? `<select id="parea" data-ja style="height:34px">${areaOpts(areaDe(r), "— definir —")}</select>` : esc(areaTxt(areaDe(r)) || "—")}</div>
<div><span>Programada para</span>${pode("designar") ? `<input type="date" id="pprog" data-ja value="${esc(d.prog || "")}" style="height:34px">` : esc(d.prog ? brISO(d.prog, 1) : "—")}</div>
<div><span>Executante</span>${pode("designar") ? `<select id="pexec" data-ja style="height:34px">${opts([["", "— ninguém —"], ...execs.map(u => [u.id, u.nome + (u.setor ? " · " + u.setor : "")])], d.exec ? d.exec.id : "")}</select>` : esc(d.exec ? d.exec.nome : "—")}</div>
</div>
<div class="acts" style="margin-top:12px;align-items:flex-end">${st === "aos"
  ? `<div class="osbox"><b>Aguardando O.S.</b><span class="mut small">Os status (em andamento, executada…) liberam quando a SS virar O.S.</span>${podeStatus(r) ? `<button class="btn pri sm" id="posbtn" type="button">Virou O.S.</button>` : ""}</div>`
  : `<label class="fld" style="min-width:220px">Status${podeStatus(r) ? `<select class="sts s-${st}" id="pst" data-ja>${opts(ST.filter(x => x[0] !== "aos"), st)}</select>` : `<span class="tag" style="justify-self:start">${esc(ST_N[st])}</span>`}</label>
${trabalhoHTML(id, d, r, st)}<div class="small"><span class="mut">O.S.</span> <b>${d.os && d.os.n ? esc(d.os.n) : d.os && d.os.auto ? "—" : "sem número"}</b>${podeStatus(r) ? ` <button class="link" id="posed" type="button">${d.os && d.os.n ? "corrigir nº" : "informar nº"}</button>` : ""}${pode("designar") && st !== "exec" ? ` · <button class="link" id="posdes" type="button">desfazer O.S.</button>` : ""}</div>`}</div></div>

<div class="sec"><h4>Prioridade</h4><div class="grid2">
<label class="fld"><span>Seu voto</span><select id="pvoto" data-ja>${opts(PRD.map(([v, t]) => [v, v ? t : "Não votei"]), meuVoto)}</select></label>
${pode("oficial") ? `<label class="fld"><span>Prioridade oficial (responsável)</span><select id="pofi" data-ja>${opts(PRD.map(([v, t]) => [v, v ? t : "Seguir os votos"]), d.prioOf || "")}</select></label>` : ""}</div>
<div class="vlist" style="margin-top:10px">${d.prioOf ? `<span class="tag good" style="justify-self:start">Prioridade oficial definida pelo responsável</span>` : ""}${d.div && !d.prioOf ? `<span class="tag warn" style="justify-self:start">Votos divergentes</span>` : ""}
${vs.length ? Object.keys(g).sort((a, b) => PESO[b] - PESO[a]).map(p => `<div>${pill(p)} <span class="mut">— ${esc(g[p].join(", "))}</span></div>`).join("") : `<span class="mut">Ninguém votou ainda. Vale a prioridade mais votada; no empate, a mais grave.</span>`}</div></div>

${d.solFim && !d.solFim.nao && ABERTOS.includes(st) ? `<div class="sec conf"><b>${esc(d.solFim.por)} informou que a atividade já foi finalizada</b> <span class="mut small">(${esc(when(d.solFim.at))}, pelo e-mail). Confira e conclua a SS.</span></div>` : ""}${pecaRiscoHTML(id, d, r, st)}${confHTML(id, d, st)}${chkHTML(id, d, r)}
${d.fech ? `<div class="sec"><h4>Fechamento</h4>${d.conf && d.conf.ok ? `<p class="small" style="margin:0 0 6px"><span class="tag good">✔ ${esc(d.conf.por)} confirmou que ficou resolvido</span></p>` : ""}<p style="margin:0 0 8px">${esc(d.fech.txt)}</p><div class="kv"><div><span>Horas</span>${esc(String(d.fech.horas || "—").replace(".", ","))}</div><div><span>Peças</span>${esc(d.fech.pecas || "—")}</div><div><span>Concluída por</span>${esc(d.fech.por)}</div><div><span>Em</span>${esc(when(d.fech.at))}</div></div></div>` : ""}

<div class="sec"><h4>Fotos</h4>${thumbs(d.fotos) || `<p class="mut small" style="margin:0 0 8px">Nenhuma foto.</p>`}
<div class="acts" style="margin-top:8px">${fotoInput("pfoto", "Adicionar fotos")}<select id="pfototipo" style="height:32px;width:auto;font-size:13px">${opts([["antes", "Antes / problema"], ["depois", "Depois / serviço feito"]], "antes")}</select><button class="btn sm pri" id="pfotobtn" type="button">Enviar fotos</button></div></div>

<div class="sec"><h4>Comentários</h4><div class="coms">${com ? (com.length ? com.map(c => `<div class="com"><b>${esc(c.by)}</b> <span class="mut">${esc(when(c.at))}</span><div>${esc(c.txt)}</div>${thumbs((c.fotos || []).map(f => ({ id: f })))}</div>`).join("") : `<span class="mut small">Sem comentários.</span>`) : `<span class="mut small">Carregando…</span>`}</div>
<div class="micwrap"><textarea id="pcom" maxlength="600" placeholder="Escreva um comentário (ex.: peça chega quinta)">${esc(rascunho)}</textarea>${micBtn("pcom")}</div>
<div class="acts" style="margin-top:8px">${fotoInput("pcomf", "Foto")}<button class="btn pri sm" id="pcombtn" type="button">Comentar</button></div></div>

<div class="sec"><h4>Observação rápida</h4><div class="acts"><input id="pobs" maxlength="200" value="${esc(obsAtual ?? (d.obs || ""))}" placeholder="Ex.: aguardando peça" style="flex:1"><button class="btn sm" id="pobsbtn" type="button">Salvar</button></div></div>

<div class="sec hist"><h4>Histórico</h4>${(hist.length ? `<ol>${hist.slice(0, 40).map(e => `<li><span class="mut">${esc(when(e.at))}</span> · <b>${esc(e.by || "alguém")}</b>: ${histTxt(e)}</li>`).join("")}</ol>` : `<span class="mut small">Nenhuma mudança registrada pelo sistema ainda (o histórico completo fica na aba Histórico da planilha).</span>`)}</div>
</div>`;
  if (novo || $("modal").hidden) abrirModal(html); else { const sc = $("modal").querySelector(".mbox").scrollTop; $("mcont").innerHTML = html; $("modal").querySelector(".mbox").scrollTop = sc; carregarFotos($("mcont")); }
  if (ativo && $(ativo)) $(ativo).focus();
  const on = (i, ev, fn) => { const x = $(i); if (x) x.addEventListener(ev, fn); };
  on("pst", "change", e => mudarStatus(id, e.target.value));
  on("posbtn", "click", () => abrirOS(id));
  on("ptini", "click", () => trabalho(id, "ini"));
  on("ptpausa", "click", () => trabalho(id, "pausa"));
  on("ppeca", "click", async () => { const pc = await pedirPeca(id, get(id).peca || {}); abrirPainel(id); if (pc) acaoSS(id, "peca", { peca: pc }).then(() => toast("Peça atualizada.")).catch(() => {}); });
  $("mcont").querySelectorAll("[data-rk]").forEach(bt => bt.addEventListener("click", () => { const k = bt.dataset.rk, at = get(id).risco || []; const n = at.includes(k) ? at.filter(x => x !== k) : [...at, k]; acaoSS(id, "risco", { itens: n }).catch(() => {}); }));
  on("posed", "click", () => { const n = prompt("Nº da O.S.:", (d.os && d.os.n) || ""); if (n !== null) acaoSS(id, "os", { n }).then(() => toast("Nº da O.S. salvo.")).catch(() => {}); });
  on("posdes", "click", async () => { if (await confirmar("Desfazer O.S.?", "A SS volta para “Aguardando O.S.” e os status ficam bloqueados até marcar de novo.", "Sim, desfazer")) { abrirPainel(id); acaoSS(id, "os", { desfazer: 1 }).then(() => toast("SS voltou para Aguardando O.S.")).catch(() => {}); } });
  on("pvoto", "change", e => acaoSS(id, "voto", { valor: e.target.value }).then(() => toast("Voto registrado.")));
  on("pofi", "change", e => acaoSS(id, "oficial", { valor: e.target.value }).then(() => toast("Prioridade oficial atualizada.")));
  on("parea", "change", e => acaoSS(id, "area", { valor: e.target.value }).then(() => toast("Área atualizada.")));
  on("pexec", "change", e => acaoSS(id, "designar", { uid: e.target.value }).then(() => toast("Executante atualizado.")));
  on("pprog", "change", e => acaoSS(id, "programar", { dia: e.target.value }).then(() => toast(e.target.value ? "Programada para " + esc(brISO(e.target.value, 1)) + "." : "Tirada da programação.")).catch(() => {}));
  $("mcont").querySelectorAll("[data-chk]").forEach(c => c.addEventListener("change", () => acaoSS(id, "check", { i: +c.dataset.chk, ok: c.checked }).catch(() => {})));
  on("pchked", "click", () => { chkEdit = id; renderPainel(); const t = $("pchkt"); if (t) t.focus(); });
  on("pchkcanc", "click", () => { chkEdit = ""; renderPainel(); });
  on("pchksalva", "click", () => { const v = $("pchkt").value; chkEdit = ""; acaoSS(id, "chk_set", { itens: v }).then(() => toast("Checklist salvo.")).catch(() => {}); });
  on("pobsbtn", "click", () => acaoSS(id, "obs", { valor: $("pobs").value }).then(() => toast("Observação salva.")));
  on("pfotobtn", "click", async e => {
    if (!(pend.pfoto || []).length) return toast("Escolha as fotos primeiro.");
    e.target.disabled = true; e.target.textContent = "Enviando…";
    try { const fo = await fotosOuGuardar(pend.pfoto); delete pend.pfoto; if (fo.guardar.length) { enfileirar({ path: "/api/ss", body: { id, acao: "foto", tipo: $("pfototipo").value }, fotos: fo.guardar }); toast("Sem internet: fotos guardadas no celular."); } else { await acaoSS(id, "foto", { fotos: fo.ids, tipo: $("pfototipo").value }); toast("Fotos anexadas."); } }
    catch (err) { toast("Falhou: " + esc(err.message)); } finally { if (e.target.isConnected) { e.target.disabled = false; e.target.textContent = "Enviar fotos"; } }
  });
  on("pcombtn", "click", async e => {
    const t = $("pcom").value.trim(); if (!t && !(pend.pcomf || []).length) return $("pcom").focus();
    e.target.disabled = true;
    const tmp = { by: ME.nome, txt: t, fotos: [], at: Date.now() };
    painelCom[id] = [...(painelCom[id] || []), tmp]; $("pcom").value = ""; renderPainel();
    try { const fo = await fotosOuGuardar(pend.pcomf || []); delete pend.pcomf; await acaoSS(id, "comentar", { txt: t, fotos: fo.ids }, fo.guardar); if (fo.ids.length) await carregarExtrasPainel(id); toast(FILA.length ? "Sem internet: comentário guardado no celular." : "Comentário enviado."); }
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
${(() => { const h = hojeISO(), hoje = byPrio(minhas.filter(r => get(r.id).prog && get(r.id).prog <= h)), fut = minhas.filter(r => get(r.id).prog > h).sort((a, b) => get(a.id).prog.localeCompare(get(b.id).prog)), sem = byPrio(minhas.filter(r => !get(r.id).prog));
  if (!minhas.length) return `<div class="list" id="tl1">${listaHTML([], 0, "Nenhuma SS em aberto designada para você.")}</div>`;
  return `${hoje.length ? `<h3 style="margin-top:0">Programadas para hoje <span class="tag good">${hoje.length}</span></h3><div class="list" id="tl1">${listaHTML(hoje)}</div>` : ""}
${fut.length ? `<h3>Próximos dias <span class="tag">${fut.length}</span></h3><div class="list" id="tl4">${listaHTML(fut)}</div>` : ""}
${sem.length ? `<h3>Sem data programada <span class="tag">${sem.length}</span></h3><div class="list" id="tl5">${listaHTML(sem)}</div>` : ""}`; })()}
${ME.setor ? `<h3>Do setor ${esc(ME.setor)} sem executante <span class="tag">${setor.length}</span></h3><div class="list" id="tl2">${listaHTML(byPrio(setor), 40)}</div>` : ""}
<h3>Concluídas recentemente por você</h3><div class="list" id="tl3">${listaHTML(feitas, 0, "Nenhuma ainda.")}</div>`;
  ["tl1", "tl2", "tl3", "tl4", "tl5"].forEach(i => $(i) && ligarLista($(i)));
}

// ============================================================ SOLICITAR
// SS em aberto e pedidos aguardando para os mesmos equipamentos (evita SS repetida)
function duplicadas(tags, ignorarPid) {
  const T = new Set(tags.map(t => t.toUpperCase()).filter(Boolean)); if (!T.size) return { ss: [], ped: [] };
  const ss = allRows().filter(r => ABERTOS.includes(stOf(r.id)) && tagsOf(r).some(t => T.has(t)));
  const fonte = [...(TODOS || []), ...MEUS.filter(m => !(TODOS || []).some(t => t.id === m.id))];
  const ped = fonte.filter(p => p.status === "aguardando" && p.id !== ignorarPid && (T.has(String(p.tag || "").toUpperCase()) || (String(p.desc || "").toUpperCase().match(TAGRX) || []).some(t => T.has(t))));
  return { ss, ped };
}
function dupHTML(dp, compacto) {
  if (!dp.ss.length && !dp.ped.length) return "";
  const it = [...dp.ss.map(r => { const d = get(r.id); return `<li><button type="button" class="link" data-open="${esc(r.id)}"><b>SS ${esc(r.ss)}</b></button> ${pill(d.prio)} <span class="tag">${esc(ST_N[stOf(r.id)])}</span> <span class="mut">${esc(String(r.desc).slice(0, 90))}</span></li>`; }),
    ...dp.ped.map(p => `<li><b>Pedido de ${esc(p.nome)}</b> <span class="tag warn">Aguardando abertura</span> <span class="mut">${esc(String(p.desc).slice(0, 90))}</span></li>`)];
  return `<div class="dupbox"><b>⚠ ${compacto ? "Possível duplicada" : "Já existe SS em aberto para este equipamento"}</b>${compacto ? "" : `<span class="mut small"> — se for o mesmo problema, abra a SS e <b>vote na prioridade</b> ou comente em vez de pedir de novo.</span>`}<ul>${it.slice(0, 6).join("")}</ul>${it.length > 6 ? `<span class="mut small">… e mais ${it.length - 6}</span>` : ""}</div>`;
}
function tagsConhecidas() { return uniq([...EQUIP.map(e => e.tag), ...allRows().flatMap(tagsOf)]); }
function rSolicitar() {
  const el = $("v-solicitar"); if (!el) return;
  const tag = (param || "").toUpperCase(), eq = EQUIP.find(e => e.tag === tag);
  el.innerHTML = `<div class="head"><div><h2>Nova solicitação de serviço</h2><p class="mut">O responsável abre a SS no sistema da empresa e você recebe o número em "Meus pedidos".</p></div></div>
<form class="card" id="fped" style="max-width:780px;display:grid;gap:12px">
<div class="grid3"><label class="fld"><span>Equipamento (TAG)</span><input name="tag" id="ftag" list="dl-tags" maxlength="30" value="${esc(tag)}" placeholder="Ex.: 163P6A" autocapitalize="characters"></label>
<label class="fld"><span>Área *</span><select name="area" required>${areaOpts(eq ? eq.area : "", "Escolha a área")}</select></label>
<label class="fld"><span>Local / referência</span><input name="local" maxlength="80" value="${esc(eq ? eq.nome : "")}" placeholder="Ex.: perto da bomba de glicerina"></label></div>
<div id="dup"></div>
<label class="fld"><span>O que precisa ser feito *</span><div class="micwrap"><textarea name="desc" id="fdesc" maxlength="600" required placeholder="Descreva o problema: o que está acontecendo, desde quando, se há risco."></textarea>${micBtn("fdesc")}</div></label>
<div class="grid2"><label class="fld"><span>Setor (oficina)</span>${setorCampo("oficina", eq ? eq.setor : "", "Não sei")}</label>
<label class="fld"><span>Prioridade sugerida</span><select name="prio">${opts(PRD, "")}</select></label></div>
<div class="fld"><span>Fotos do problema (até 4)</span>${fotoInput("fped-f", "Tirar ou escolher fotos")}</div>
<div class="acts"><button class="btn pri" type="submit">Enviar solicitação</button></div></form>
<datalist id="dl-tags">${tagsConhecidas().map(t => `<option value="${esc(t)}">${esc((EQUIP_MAP[t] || {}).nome || "")}</option>`).join("")}</datalist>`;
  let tdup = 0;
  const verDup = () => { const f = $("fped"); if (!f) return; const tg = [f.tag.value.trim(), ...(f.desc.value.toUpperCase().match(TAGRX) || [])]; $("dup").innerHTML = dupHTML(duplicadas(tg)); };
  $("fped").addEventListener("input", e => { if (e.target.name === "tag" || e.target.name === "desc") { clearTimeout(tdup); tdup = setTimeout(verDup, 350); } });
  $("dup").addEventListener("click", e => { const o = e.target.closest("[data-open]"); if (o) abrirPainel(o.dataset.open); });
  verDup();
  $("ftag").addEventListener("change", e => { const q = EQUIP_MAP[e.target.value.trim().toUpperCase()]; if (!q) return; const f = $("fped"); if (q.area && !f.area.value) f.area.value = q.area; if (!f.local.value) f.local.value = q.nome || ""; if (q.setor && !f.oficina.value && SETORES.includes(q.setor)) f.oficina.value = q.setor; });
  $("fped").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target, b = f.querySelector("button[type=submit]");
    if (!f.desc.value.trim()) return f.desc.focus();
    if (!f.area.value) { f.area.focus(); return toast("Escolha a área."); }
    b.disabled = true; b.textContent = "Enviando…";
    try {
      const fo = await fotosOuGuardar(pend["fped-f"] || []); delete pend["fped-f"];
      const corpo = { acao: "criar", tag: f.tag.value, area: f.area.value, local: f.local.value, desc: f.desc.value, oficina: setorVal(f, "oficina"), prio: f.prio.value, fotos: fo.ids };
      let j;
      try { if (fo.guardar.length) throw Object.assign(new Error("offline"), { status: 0 }); j = await post("/api/pedidos", corpo); }
      catch (e2) {
        if (!ehRede(e2) || !enfileirar({ path: "/api/pedidos", body: corpo, fotos: fo.guardar })) throw e2;
        MEUS.unshift({ id: "local-" + Date.now(), uid: ME.id, nome: ME.nome, ...corpo, status: "aguardando", criado: Date.now(), atualizado: Date.now(), local: true });
        esquecer("fped"); location.hash = "#meus"; toast("Sem internet: pedido guardado no celular. Será enviado sozinho quando o sinal voltar.", 7000); return;
      }
      visto[j.pedido.id] = j.pedido.atualizado; ls.set("qss_visto", JSON.stringify(visto));
      MEUS.unshift(j.pedido); esquecer("fped"); location.hash = "#meus"; toast("Pedido enviado! Você verá aqui quando a SS for aberta.", 5000);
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
<div class="hd"><span class="tag ${p.status === "aberta" ? "good" : p.status === "devolvida" ? "warn" : ""}">${esc(p.local ? "Guardado no celular" : PST[p.status] || p.status)}</span><span class="mut small">Pedido em ${esc(when(p.criado))}</span>${p.prio ? pill(p.prio) : ""}</div>
${p.status === "aberta" ? (() => { const sid = p.ssid || "p-" + p.id, sd = get(sid), sst = rowById(sid) ? stOf(sid) : ""; return `<div style="margin-top:8px"><span class="mut small">Número da SS</span><div class="ssno">SS ${esc(p.ss)}${sst ? ` <span class="tag ${sst === "exec" ? "good" : sst === "and" ? "info" : ""}">${esc(ST_N[sst])}</span>` : ""}</div><span class="mut small">Aberta por ${esc(p.por || "responsável")} em ${esc(when(p.aberto))}</span> · <button class="link" data-verss="${esc(sid)}">Ver andamento</button></div>${sst === "exec" && !(sd.conf && sd.conf.ok) && (!sd.fech || Date.now() - (sd.fech.at || 0) < 30 * 864e5) ? `<div class="conf" style="margin-top:10px"><b>A manutenção concluiu. Ficou resolvido?</b><div class="acts" style="margin-top:6px"><button class="btn pri sm" type="button" data-conf="sim" data-cid="${esc(sid)}">👍 Sim, resolvido</button><button class="btn sm" type="button" data-conf="nao" data-cid="${esc(sid)}">Não, reabrir</button></div></div>` : sd.conf && sd.conf.ok ? `<div class="small" style="margin-top:6px"><span class="tag good">✔ Você confirmou que ficou resolvido</span></div>` : ""}`; })() : ""}
<p class="d" style="margin-top:8px">${esc(resumoPed(p))}</p>${p.area ? `<span class="mut small">${esc(areaTxt(p.area))}</span>` : ""}${thumbs((p.fotos || []).map(f => ({ id: f })))}
${p.resp ? `<div class="resp"><b>Responsável:</b> ${esc(p.resp)}</div>` : ""}
${p.status === "devolvida" ? `<form class="stack" data-re="1" style="margin-top:10px"><label class="fld"><span>Corrija e reenvie</span><textarea name="desc" maxlength="600">${esc(p.desc)}</textarea></label><div class="grid2"><input name="tag" maxlength="30" value="${esc(p.tag || "")}" placeholder="TAG do equipamento"><input name="local" maxlength="80" value="${esc(p.local || "")}" placeholder="Local"></div><div class="acts"><button class="btn pri sm" type="submit">Reenviar</button></div></form>` : ""}
${["aguardando", "devolvida"].includes(p.status) && !p.local ? `<div class="acts" style="margin-top:8px"><button class="btn sm dan" type="button" data-cancel="1">Cancelar pedido</button></div>` : ""}
</article>`).join("") : `<div class="card empty">Você ainda não fez pedidos. <a href="#solicitar">Fazer uma solicitação</a></div>`}</div>`;
  const L = $("meuslist"); carregarFotos(L);
  L.addEventListener("click", async e => {
    const v = e.target.closest("[data-verss]"); if (v) { if (rowById(v.dataset.verss)) abrirPainel(v.dataset.verss); else toast("A SS ainda está sendo carregada. Tente em instantes."); return; }
    const b = e.target.closest("[data-cancel]"); if (!b) return;
    const id = b.closest("[data-pid]").dataset.pid;
    if (!(await confirmar("Cancelar pedido?", "O pedido sai da fila de abertura e não poderá ser reaberto. Se precisar depois, faça uma nova solicitação.", "Sim, cancelar pedido", true))) return;
    try { const j = await post("/api/pedidos", { acao: "cancelar_meu", id }); visto[id] = j.pedido.atualizado; ls.set("qss_visto", JSON.stringify(visto)); sincronizarPedido(j.pedido); toast("Pedido cancelado."); } catch (err) { toast(esc(err.message), 5000); }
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
function eqStats(rs) {
  if (!rs.length) return `<div class="card empty" style="margin-top:14px">Nenhuma SS registrada para este equipamento.</div>`;
  const fe = rs.filter(r => stOf(r.id) === "exec"), horas = fe.reduce((s, r) => s + ((get(r.id).fech || {}).horas || 0), 0);
  const ini = rs.map(inicioDe).filter(Boolean).sort((a, b) => a - b);
  const mtbf = ini.length > 1 ? (ini[ini.length - 1] - ini[0]) / (ini.length - 1) : 0;
  const mttr = fe.length ? fe.reduce((s, r) => s + Math.max(0, fimDe(r) - inicioDe(r)), 0) / fe.length : 0;
  const nf = n => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const ult = ini.length ? ini[ini.length - 1] : 0;
  const meses = []; const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
  for (let i = 11; i >= 0; i--) { const a = new Date(m0); a.setMonth(a.getMonth() - i); const b = new Date(a); b.setMonth(b.getMonth() + 1); meses.push({ l: a.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""), n: rs.filter(r => inicioDe(r) >= a && inicioDe(r) < b).length }); }
  const mx = Math.max(1, ...meses.map(m => m.n));
  const pecas = fe.filter(r => (get(r.id).fech || {}).pecas).sort((a, b) => fimDe(b) - fimDe(a));
  return `<div class="kpis" style="margin-top:14px">
<div class="kpi"><b>${rs.length}</b><span>SS no total</span></div>
<div class="kpi"><b>${fe.length}</b><span>Concluídas</span></div>
<div class="kpi"><b>${nf(horas)} h</b><span>Horas de manutenção</span></div>
<div class="kpi"><b>${mtbf ? nf(mtbf / 864e5) + " d" : "—"}</b><span>Intervalo médio entre SS</span></div>
<div class="kpi"><b>${mttr ? (mttr < 864e5 ? Math.max(1, Math.round(mttr / 36e5)) + " h" : nf(mttr / 864e5) + " d") : "—"}</b><span>Tempo médio de atendimento</span></div>
<div class="kpi"><b>${ult ? esc(dia(ult)) : "—"}</b><span>Última SS</span></div></div>
<div class="charts"><div class="card chart"><h4>SS por mês (12 meses)</h4><p>Muitas SS seguidas indicam falha que volta: avalie trocar em vez de consertar.</p>
<div class="vb" style="height:110px">${meses.map(m => `<div class="g"><i style="height:${m.n / mx * 100}%;background:#e8a200"><b>${m.n || ""}</b></i></div>`).join("")}</div><div class="vbl">${meses.map(m => `<span>${esc(m.l)}</span>`).join("")}</div></div>
<div class="card chart"><h4>Peças trocadas</h4><p>Registradas no fechamento das SS.</p>${pecas.length ? `<div class="hb">${pecas.slice(0, 10).map(r => `<div><em>SS ${esc(r.ss)}</em><span class="small">${esc(get(r.id).fech.pecas)}</span><b class="mut" style="font-weight:400">${esc(dia(fimDe(r)))}</b></div>`).join("")}</div>` : `<p class="mut small">Nenhuma peça registrada ainda.</p>`}</div></div>`;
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
${eqStats(rs)}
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
  const secs = [["pedidos", "Pedidos", pode("abrir")], ["programacao", "Programação", pode("designar")], ["preventivas", "Preventivas", pode("prev")], ["config", "Configurações", pode("config")], ["usuarios", "Usuários", pode("usuarios")], ["registro", "Registro", pode("usuarios")]].filter(s => s[2]);
  if (!secs.some(s => s[0] === gsec)) gsec = secs[0][0];
  el.innerHTML = `<div class="head"><div><h2>Gestão</h2><p class="mut">Abertura de SS, programação, preventivas, prazos e acessos.</p></div>
<span class="seg">${secs.map(s => `<button type="button" data-g="${s[0]}" aria-pressed="${s[0] === gsec}">${s[1]}${s[0] === "pedidos" ? ` <span class="badge">${(TODOS || []).filter(p => p.status === "aguardando").length || ""}</span>` : ""}</button>`).join("")}</span></div><div id="gbody"></div>`;
  el.querySelector(".seg").addEventListener("click", e => { const b = e.target.closest("[data-g]"); if (b) location.hash = "#gestao/" + b.dataset.g; });
  ({ pedidos: gPedidos, programacao: gProg, preventivas: gPrev, config: gConfig, usuarios: gUsuarios, registro: gRegistro }[gsec])();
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
  B.innerHTML = `<div class="acts" style="justify-content:flex-end;margin:-4px 0 10px"><button class="btn" id="impgatec" type="button">Importar do GATEC</button></div>${div ? `<div class="card" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span><b>${div}</b> SS em aberto têm votos de prioridade divergentes. Defina a prioridade oficial no painel de cada uma.</span><button class="btn sm" id="vdiv" type="button">Ver no quadro</button></div>` : ""}
<h3 style="margin-top:0">Aguardando abertura <span class="tag">${ag.length}</span></h3>
<div class="stack" id="gag">${ag.length ? ag.map(p => `<article class="card ped" data-s="aguardando" data-pid="${esc(p.id)}">${head(p)}${dupHTML(duplicadas([p.tag, ...(String(p.desc).toUpperCase().match(TAGRX) || [])], p.id), true)}
<form class="stack" style="margin-top:12px"><div class="grid4"><label class="fld"><span>Nº da SS aberta *</span><input name="ss" maxlength="20" inputmode="numeric" placeholder="Ex.: 115230"></label>
<label class="fld"><span>Setor</span>${setorCampo("of", p.oficina || "")}</label>
<label class="fld"><span>Área</span><select name="area">${areaOpts(p.area || "")}</select></label>
<label class="fld"><span>Prioridade</span><select name="prio">${opts(PRD, p.prio || "")}</select></label>
<label class="fld"><span>Executante</span><select name="exec">${opts([["", "— definir depois —"], ...execs.map(u => [u.id, u.nome])], "")}</select></label>
<label class="fld"><span>Já virou O.S.?</span><span class="setorbox"><select name="virouOS" data-osel="1">${opts([["", "Não, aguardando O.S."], ["1", "Sim, já é O.S."]], "")}</select><input name="os" maxlength="20" inputmode="numeric" placeholder="Nº da O.S. (opcional)" hidden></span></label></div>
<label class="fld"><span>Recado para quem pediu (obrigatório para devolver)</span><input name="resp" maxlength="300" placeholder="Ex.: informe o TAG do equipamento"></label>
<div class="acts"><button class="btn pri" type="submit" value="abrir">Registrar SS aberta</button><button class="btn" type="submit" value="devolver">Devolver</button><button class="btn dan" type="submit" value="cancelar">Cancelar</button></div></form></article>`).join("") : `<div class="card empty">Nenhum pedido aguardando.</div>`}</div>
<h3>Abertas recentemente</h3><div class="stack">${ab.length ? ab.map(p => { const w = waLink(p, p.ss); return `<article class="card ped" data-s="aberta">${head(p)}<div class="hd" style="margin-top:6px"><span class="ssno">SS ${esc(p.ss)}</span><span class="mut small">aberta ${esc(when(p.aberto))} por ${esc(p.por || "")}</span></div><div class="acts" style="margin-top:8px">${w ? `<a class="btn wa sm" href="${esc(w)}" target="_blank" rel="noopener">Avisar quem pediu</a>` : `<span class="mut small">Sem celular cadastrado: a pessoa vê o número em "Meus pedidos".</span>`}<a class="btn sm" href="${esc(grupoLink(p))}" target="_blank" rel="noopener">Compartilhar no grupo</a></div></article>`; }).join("") : `<div class="card empty">Nenhuma ainda.</div>`}</div>
<h3>Devolvidas (aguardando quem pediu) <span class="tag">${dv.length}</span></h3><div class="stack">${dv.length ? dv.map(p => `<article class="card ped" data-s="devolvida">${head(p)}<div class="resp"><b>Recado:</b> ${esc(p.resp)}</div></article>`).join("") : `<div class="card empty">Nenhuma.</div>`}</div>
<h3>Cadastrar SS direto (sem pedido)</h3>
<form class="card stack" id="fnova"><div class="grid4"><label class="fld"><span>Nº da SS *</span><input name="ss" maxlength="20" inputmode="numeric"></label><label class="fld"><span>Equipamento (TAG)</span><input name="tag" maxlength="30" list="dl-tags2"></label>
<label class="fld"><span>Quem pediu</span><span class="setorbox"><select name="solId" data-solsel="1">${opts([...USERS.filter(x => x.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome, "pt")).map(x => [x.id, x.nome + (x.setor ? " · " + x.setor : "")]), ["__outro", "Outra pessoa (digitar)…"]], ME.id)}</select><input name="sol" maxlength="40" placeholder="Nome de quem pediu" hidden></span></label><label class="fld"><span>Área</span><select name="area">${areaOpts("")}</select></label></div>
<label class="fld"><span>Descrição *</span><textarea name="desc" maxlength="600"></textarea></label>
<div class="grid3"><label class="fld"><span>Setor</span>${setorCampo("of", "")}</label><label class="fld"><span>Prioridade</span><select name="prio">${opts(PRD, "")}</select></label><label class="fld"><span>Executante</span><select name="exec">${opts([["", "— definir depois —"], ...execs.map(u => [u.id, u.nome])], "")}</select></label></div>
<label class="fld" style="max-width:420px"><span>Já virou O.S.?</span><span class="setorbox"><select name="virouOS" data-osel="1">${opts([["", "Não, aguardando O.S."], ["1", "Sim, já é O.S."]], "")}</select><input name="os" maxlength="20" inputmode="numeric" placeholder="Nº da O.S. (opcional)" hidden></span></label>
<div class="acts"><button class="btn pri" type="submit">Cadastrar no quadro</button></div></form><datalist id="dl-tags2">${tagsConhecidas().map(t => `<option value="${esc(t)}">`).join("")}</datalist>`;
  carregarFotos(B);
  B.addEventListener("click", e => { const o = e.target.closest(".dupbox [data-open]"); if (o) abrirPainel(o.dataset.open); });
  $("impgatec").addEventListener("click", abrirImportacao);
  if ($("vdiv")) $("vdiv").addEventListener("click", () => { Object.assign(F, { st: "div", pr: "" }); location.hash = "#quadro"; });
  $("gag").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target, a = (e.submitter && e.submitter.value) || "abrir", id = f.closest("[data-pid]").dataset.pid;
    if (a === "abrir" && !f.ss.value.trim()) { f.ss.focus(); return toast("Digite o número da SS aberta no sistema."); }
    if (a === "devolver" && !f.resp.value.trim()) { f.resp.focus(); return toast("Escreva no recado o que falta."); }
    if (a === "cancelar" && !(await confirmar("Cancelar este pedido?", "Ele sai da fila de abertura e quem pediu vê o pedido como cancelado" + (f.resp.value.trim() ? ", com o seu recado." : ". Se quiser explicar o motivo, escreva no campo de recado antes."), "Sim, cancelar pedido", true))) return;
    f.querySelectorAll("button").forEach(b => (b.disabled = true));
    try {
      const j = await post("/api/pedidos", { acao: a, id, ss: f.ss.value, oficina: setorVal(f, "of"), area: f.area.value, prio: f.prio.value, exec: f.exec.value, resp: f.resp.value, virouOS: f.virouOS.value, os: f.os.value });
      REV = ""; loadQuadro(); esquecer(f.id); sincronizarPedido(j.pedido);
      if (a === "abrir") { const w = waLink(j.pedido, j.pedido.ss); toast(`SS ${esc(j.pedido.ss)} registrada.${w ? ` <a href="${esc(w)}" target="_blank" rel="noopener" style="color:inherit;font-weight:700">Avisar no WhatsApp</a>` : ""}`, 9000); }
      else toast(a === "devolver" ? "Pedido devolvido." : "Pedido cancelado.");
    } catch (err) { toast(esc(err.message)); f.querySelectorAll("button").forEach(b => (b.disabled = false)); }
  });
  $("fnova").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    if (!f.ss.value.trim() || !f.desc.value.trim()) return toast("Preencha o número e a descrição.");
    const outro = f.solId.value === "__outro";
    if (outro && !f.sol.value.trim()) { f.sol.focus(); return toast("Digite o nome de quem pediu."); }
    try { const j = await post("/api/pedidos", { acao: "nova_ss", ss: f.ss.value, tag: f.tag.value, solId: outro ? "" : f.solId.value, sol: outro ? f.sol.value : "", area: f.area.value, oficina: setorVal(f, "of"), desc: f.desc.value, prio: f.prio.value, exec: f.exec.value, virouOS: f.virouOS.value, os: f.os.value });
      const av = j.avisoSolicitante === "enviado" ? " Quem pediu foi avisado por e-mail." : j.avisoSolicitante === "sem e-mail" ? " Quem pediu não tem e-mail cadastrado (só vê em Meus pedidos)." : j.avisoSolicitante ? " Não foi possível enviar o e-mail para quem pediu." : "";
      toast("SS " + esc(f.ss.value) + " cadastrada no quadro." + av, 7000); esquecer("fnova"); if (j.pedido) sincronizarPedido(j.pedido); if ($("fnova")) { $("fnova").solId.value = ME.id; $("fnova").sol.hidden = true; $("fnova").os.hidden = true; } REV = ""; loadQuadro(); }
    catch (err) { toast(esc(err.message)); }
  });
}
// ---------- importação do relatório de Solicitações do GATEC (copiar e colar ou arquivo CSV)
function lerTabela(txt) { // TSV/CSV com campos entre aspas (inclusive com quebra de linha)
  txt = String(txt || "").replace(/\r\n?/g, "\n"); const pl = txt.split("\n")[0] || "";
  const sep = pl.includes("\t") ? "\t" : (pl.split(";").length >= pl.split(",").length ? ";" : ",");
  const out = []; let row = [], cel = "", q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"') { if (txt[i + 1] === '"') { cel += '"'; i++; } else q = false; } else cel += c; continue; }
    if (c === '"' && cel === "") q = true; else if (c === sep) { row.push(cel.trim()); cel = ""; } else if (c === "\n") { row.push(cel.trim()); out.push(row); row = []; cel = ""; } else cel += c;
  }
  if (cel || row.length) { row.push(cel.trim()); out.push(row); }
  return out.filter(r => r.some(x => x));
}
const normSS = s => String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
const SETOR_GATEC = [[/INSTRUMENTA/i, "Instrumentação"], [/CALDEIRAR/i, "Caldeiraria"], [/MEC[AÂ]NIC/i, "Mecânica"], [/EL[EÉ]TRIC/i, "Elétrica"], [/AUTOMA/i, "Automação"], [/REFRIGERA/i, "Refrigeração"], [/CIVIL/i, "Obra civil"]];
function interpretarGatec(linhas) {
  const hi = linhas.findIndex(r => r.some(c => /n[úu]mero\s*ss/i.test(c)) || (r.some(c => /^ss$/i.test(c)) && r.some(c => /^o\.?\s?s\.?$/i.test(c))));
  if (hi < 0) return { erro: "Não achei o cabeçalho. Copie a tabela junto com a linha de títulos (Número SS, Status SS, O.S…)." };
  const H = linhas[hi], dados = linhas.slice(hi + 1);
  const cont = {}; dados.forEach(r => { cont[r.length] = (cont[r.length] || 0) + 1; });
  const tam = +Object.entries(cont).sort((a, b) => b[1] - a[1])[0][0];
  const off = Math.max(0, tam - H.length); // o GATEC copia uma coluna de nº da linha sem título
  const col = rx => { const i = H.findIndex(c => rx.test(c)); return i < 0 ? -1 : i + off; };
  const c = { ss: col(/n[úu]mero\s*ss|^ss$/i), stss: col(/status\s*ss/i), os: col(/^o\.?\s?s\.?$/i), stos: col(/status\s*os/i), desc: col(/desc\.?\s*ss/i), det: col(/desc\.?\s*detalhada/i), nome: col(/^nome$/i), data: col(/data\s*solic/i), dest: col(/desc\.?\s*equipe\s*dest/i), mot: col(/^motivo$/i), tag: col(/^tag$/i), cc: col(/^c\.?\s*custo/i), local: col(/desc\.?\s*local/i) };
  if (c.ss < 0) return { erro: "Não achei a coluna Número SS." };
  const v = (r, i) => i >= 0 ? (r[i] || "").trim() : "";
  const itens = dados.map(r => {
    const ss = v(r, c.ss); if (!/\d{3,}/.test(ss)) return null;
    const stss = v(r, c.stss), stos = v(r, c.stos), os = /OS GERADA|^4\b/i.test(stss) || v(r, c.os) ? v(r, c.os) : "";
    let st = "aos";
    if (/CANCEL/i.test(stss)) st = "nn";
    else if (os) st = /CONCLU/i.test(stos) ? "exec" : /CANCEL/i.test(stos) ? "nn" : /ANDAMENTO/i.test(stos) ? "and" : "pen";
    const dest = v(r, c.dest), of = (SETOR_GATEC.find(([rx]) => rx.test(dest)) || [0, ""])[1];
    return { ss, os, st, motivo: v(r, c.mot), cc: v(r, c.cc), local: v(r, c.local), novo: { desc: v(r, c.desc) || v(r, c.det), sol: v(r, c.nome).toLowerCase().replace(/(^|\s)\S/g, x => x.toUpperCase()), data: v(r, c.data), of, tag: v(r, c.tag) } };
  }).filter(Boolean);
  return { itens };
}
function abrirImportacao() {
  abrirModal(`<div class="mhead"><div><h2>Importar do GATEC</h2><span class="mut small">PROMAN → Relatórios → Solicitações: selecione a tabela com os títulos, copie (Ctrl+C) e cole aqui (Ctrl+V). Também aceita arquivo .csv.</span></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<div class="mbody"><textarea id="imptxt" rows="6" placeholder="Cole aqui a tabela do GATEC (com a linha de títulos)"></textarea>
<div class="acts" style="margin-top:8px"><label class="btn sm"><input type="file" id="impfile" accept=".csv,.txt,.tsv" hidden>Escolher arquivo .csv</label><span class="mut small" id="impinfo"></span></div>
<div id="impprev"></div></div>`, true);
  let itens = [];
  const prev = () => {
    const r = interpretarGatec(lerTabela($("imptxt").value));
    if (!$("imptxt").value.trim()) { $("impprev").innerHTML = ""; return; }
    if (r.erro) { $("impprev").innerHTML = `<div class="alert">${esc(r.erro)}</div>`; itens = []; return; }
    itens = r.itens;
    const idx = {}; allRows().forEach(x => { (idx[normSS(x.ss)] = idx[normSS(x.ss)] || []).push(x); });
    let viraOS = 0, numero = 0, muda = 0, aguard = 0, fora = 0;
    const noRel = new Set(itens.map(it => normSS(it.ss)));
    const faltando = allRows().filter(x => stOf(x.id) === "aos" && !noRel.has(normSS(x.ss)));
    const foraL = itens.filter(it => !idx[normSS(it.ss)] && it.st !== "nn");
    const ccs = {}; foraL.forEach(it => { if (it.cc) ccs[it.cc] = (ccs[it.cc] || 0) + 1; });
    const ccPad = ls.get("qss_cc") || "2130", ccSel = ccs[ccPad] ? ccPad : (Object.keys(ccs)[0] || "");
    itens.forEach(it => {
      const rs = idx[normSS(it.ss)];
      if (!rs) { fora++; return; }
      rs.forEach(x => { const d = get(x.id), s0 = stOf(x.id);
        if (it.os && s0 === "aos") viraOS++; else if (it.os && d.os && !d.os.n) numero++;
        if (it.st && !["exec", "nn"].includes(s0) && (it.st === "nn" || it.st === "exec" || (it.st === "and" && s0 !== "and" && (s0 !== "aos" || it.os)))) muda++;
        if (!it.os && it.st === "aos") aguard++; });
    });
    $("impprev").innerHTML = `<div class="impres"><div><b>${itens.length}</b> SS lidas do GATEC</div>
<div>✅ <b>${viraOS}</b> vão virar O.S. (com o número)</div>${numero ? `<div>🔢 <b>${numero}</b> recebem o nº da O.S.</div>` : ""}
<div>⏳ <b>${aguard}</b> continuam aguardando geração de O.S.</div></div>
<label class="chk" style="align-items:flex-start"><input type="checkbox" id="impst" checked><span>Atualizar também a situação pelo GATEC (<b>${muda}</b> SS): concluída → Executada, andamento → Em andamento, cancelada → Não é mais necessária</span></label>
<p class="mut small" style="margin:8px 0 4px">A ligação é pelo <b>número da SS</b>. As ${fora} SS do relatório que não estão no quadro (outros setores da usina) são ignoradas.</p>
${foraL.length && Object.keys(ccs).length ? `<label class="chk" style="align-items:flex-start;margin-top:6px"><input type="checkbox" id="impnov"><span>Trazer para o quadro as SS do centro de custo <select id="impcc" style="height:30px;width:auto;font-size:13px;padding:0 6px">${opts(Object.entries(ccs).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, k + (k === "2130" ? " – Biodiesel" : "") + " (" + n + ")"]), ccSel)}</select> que ainda não estão nele</span></label>` : ""}
${faltando.length ? `<details style="margin-top:8px"><summary class="small"><b>${faltando.length}</b> SS do quadro aguardando O.S. não aparecem neste relatório</summary><p class="mut small" style="margin:6px 0">Pode ser número digitado errado no quadro ou relatório filtrado por outro período.</p><div class="small" style="max-height:140px;overflow:auto">${faltando.slice(0, 200).map(x => `SS ${esc(x.ss)} – ${esc(String(x.desc).slice(0, 70))}`).join("<br>")}</div></details>` : ""}
<div class="acts" style="margin-top:10px"><button class="btn pri" id="impok" type="button"${viraOS + numero + muda || foraL.length ? "" : " disabled"}>Importar</button><button class="btn" type="button" data-fechar>Cancelar</button></div>`;
    $("impok").addEventListener("click", async ev => {
      ev.target.disabled = true; ev.target.textContent = "Importando…";
      try {
        const novas = !!($("impnov") && $("impnov").checked), cc = $("impcc") ? $("impcc").value : "";
        if (novas && cc) ls.set("qss_cc", cc);
        const envio = itens.map(it => novas && cc && it.cc !== cc ? { ...it, novo: null } : it);
        const j = await post("/api/ss", { acao: "os_lote", itens: envio, status: $("impst").checked, novas });
        fecharModal(true); REV = ""; await loadQuadro();
        abrirModal(`<div class="mhead"><h2>Importação concluída</h2><button class="x" data-fechar aria-label="Fechar">×</button></div><div class="mbody"><div class="impres">
<div>✅ <b>${j.marcadas.length}</b> viraram O.S.</div><div>🔢 <b>${j.numero.length}</b> receberam o nº da O.S.</div><div>🔄 <b>${j.status.length}</b> tiveram a situação atualizada</div>${j.novas.length ? `<div>➕ <b>${j.novas.length}</b> SS novas no quadro</div>` : ""}<div>⏳ <b>${j.aguardando}</b> continuam aguardando O.S.</div></div>
${j.naoAchou.length ? `<p class="mut small">${j.naoAchou.length} SS do relatório não estão no quadro (não foram trazidas).</p>` : ""}<div class="acts"><button class="btn pri" type="button" data-fechar>OK</button></div></div>`, true);
      } catch (err) { toast(esc(err.message), 6000); ev.target.disabled = false; ev.target.textContent = "Importar"; }
    });
  };
  let t = 0; $("imptxt").addEventListener("input", () => { clearTimeout(t); t = setTimeout(prev, 300); });
  $("impfile").addEventListener("change", e => {
    const f = e.target.files[0]; if (!f) return;
    const ler = enc => new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.readAsText(f, enc); });
    ler("utf-8").then(tx => tx.includes("\ufffd") ? ler("windows-1252") : tx).then(tx => { $("imptxt").value = tx; $("impinfo").textContent = f.name; prev(); });
  });
}

// ---------- programação da semana (arrastar SS para os dias)
const PG = { ini: "", set: "", ex: "", q: "" };
function segundaDe(iso) { const d = new Date(dIn(iso)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDe(d.getTime()); }
function gProg() {
  const B = $("gbody"), h = hojeISO();
  if (!PG.ini) PG.ini = segundaDe(h);
  const dias = Array.from({ length: 7 }, (_, i) => somaISO(PG.ini, i)), fimS = dias[6];
  const ok = r => { const d = get(r.id); return (!PG.set || setorOf(r.of).includes(PG.set)) && (!PG.ex || (PG.ex === "-" ? !d.exec : (d.exec || {}).id === PG.ex)) && (!PG.q || (r.ss + " " + r.desc + " " + (d.exec ? d.exec.nome : "")).toLowerCase().includes(PG.q.toLowerCase())); };
  const rs = allRows().filter(ok);
  const ab = rs.filter(r => ABERTOS.includes(stOf(r.id)));
  const peso = r => (PESO[get(r.id).prio] || 0);
  const semData = ab.filter(r => { const p = get(r.id).prog; return !p || p < h; }).sort((a, b) => (get(b.id).prog ? 1 : 0) - (get(a.id).prog ? 1 : 0) || peso(b) - peso(a) || prazoDe(a) - prazoDe(b));
  const noDia = iso => rs.filter(r => get(r.id).prog === iso && (ABERTOS.includes(stOf(r.id)) || iso <= h || stOf(r.id) === "exec")).sort((a, b) => (stOf(a.id) === "exec") - (stOf(b.id) === "exec") || peso(b) - peso(a));
  const card = r => { const d = get(r.id), st = stOf(r.id); return `<div class="pgc${st === "exec" ? " ok" : ""}" draggable="${st !== "exec"}" data-k="${esc(r.id)}"><div><b>SS ${esc(r.ss)}</b> ${pill(d.prio)}${d.prog && d.prog < h && st !== "exec" ? `<span class="tag bad">era ${esc(brISO(d.prog))}</span>` : ""}</div><p>${esc(String(r.desc).slice(0, 90))}</p><div class="meta">${d.exec ? `<span class="tag info">${esc(d.exec.nome)}</span>` : `<span class="tag warn">sem executante</span>`}<span>${esc(setorOf(r.of)[0])}</span>${st === "exec" ? `<span class="tag good">feita</span>` : AGUARD.includes(st) ? `<span class="tag">${esc(ST_N[st])}</span>` : ""}</div></div>`; };
  const execs = USERS.filter(u => ["executante", "responsavel", "admin"].includes(u.perfil));
  const sets = uniq(allRows().filter(r => ABERTOS.includes(stOf(r.id))).flatMap(r => setorOf(r.of)));
  B.innerHTML = `<div class="head"><p class="mut" style="margin:0">Arraste as SS para o dia em que serão feitas. No celular, toque na SS e escolha a data em <b>Programada para</b>. O executante vê a agenda em <b>Minhas tarefas</b> e a TV mostra a programação do dia.</p></div>
<div class="filters" style="margin:0 0 12px"><div class="pgbar"><button class="btn sm" type="button" id="pgant" aria-label="Semana anterior">‹</button><b>${esc(brISO(dias[0]))} a ${esc(brISO(fimS, 1))}</b><button class="btn sm" type="button" id="pgprox" aria-label="Próxima semana">›</button><button class="link" type="button" id="pghoje">Esta semana</button>
<span class="sp"></span><input id="pgq" type="search" placeholder="Buscar SS" value="${esc(PG.q)}" style="max-width:180px"><select id="pgset">${opts([["", "Setor: todos"], ...sets.map(x => [x, x])], PG.set)}</select><select id="pgex">${opts([["", "Executante: todos"], ["-", "Sem executante"], ...execs.map(u => [u.id, u.nome])], PG.ex)}</select></div></div>
<div class="pg" id="pg"><div class="pgcol pgsem" data-dia=""><h4><span>Sem data / reprogramar</span><span>${semData.length}</span></h4>${semData.slice(0, 80).map(card).join("") || `<p class="mut small">Tudo programado.</p>`}${semData.length > 80 ? `<p class="mut small">… mais ${semData.length - 80} (use a busca ou o filtro)</p>` : ""}</div>
${dias.map(iso => { const l = noDia(iso), dd = new Date(dIn(iso)); return `<div class="pgcol${iso === h ? " hoje" : ""}${iso < h ? " passado" : ""}" data-dia="${iso}"><h4><span>${DSEM[dd.getDay()]} ${esc(brISO(iso))}${iso === h ? " · hoje" : ""}</span><span>${l.length}</span></h4>${l.map(card).join("")}</div>`; }).join("")}</div>`;
  const ir = n => { PG.ini = somaISO(PG.ini, n); gProg(); };
  $("pgant").addEventListener("click", () => ir(-7)); $("pgprox").addEventListener("click", () => ir(7)); $("pghoje").addEventListener("click", () => { PG.ini = segundaDe(h); gProg(); });
  $("pgset").addEventListener("change", e => { PG.set = e.target.value; gProg(); }); $("pgex").addEventListener("change", e => { PG.ex = e.target.value; gProg(); });
  $("pgq").addEventListener("input", e => { PG.q = e.target.value; const pos = e.target.selectionStart; gProg(); const n = $("pgq"); n.focus(); n.setSelectionRange(pos, pos); });
  const G = $("pg"); let arr = "";
  G.addEventListener("click", e => { const c = e.target.closest("[data-k]"); if (c) abrirPainel(c.dataset.k); });
  G.addEventListener("dragstart", e => { const c = e.target.closest("[data-k]"); if (!c) return; arr = c.dataset.k; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", arr); c.classList.add("drag"); });
  G.addEventListener("dragend", e => { const c = e.target.closest("[data-k]"); if (c) c.classList.remove("drag"); });
  G.addEventListener("dragover", e => { const c = e.target.closest(".pgcol"); if (!c || !arr) return; e.preventDefault(); G.querySelectorAll(".over").forEach(x => x !== c && x.classList.remove("over")); c.classList.add("over"); });
  G.addEventListener("dragleave", e => { const c = e.target.closest(".pgcol"); if (c && !c.contains(e.relatedTarget)) c.classList.remove("over"); });
  G.addEventListener("drop", e => {
    const c = e.target.closest(".pgcol"); G.querySelectorAll(".over").forEach(x => x.classList.remove("over")); if (!c || !arr) return; e.preventDefault();
    const id = arr, dia = c.dataset.dia; arr = "";
    if ((get(id).prog || "") === dia) return;
    acaoSS(id, "programar", { dia }).then(() => toast(dia ? "Programada para " + esc(DSEM[new Date(dIn(dia)).getDay()]) + " " + esc(brISO(dia)) + "." : "Tirada da programação.")).catch(() => {});
  });
}
async function gPrev() {
  const B = $("gbody");
  if (!PREVS) { B.innerHTML = `<div class="card empty">Carregando…</div>`; try { PREVS = (await api("/api/prev")).prev || []; } catch (e) { B.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; } return gsec === "preventivas" && $("gbody") ? gPrev() : undefined; }
  B.innerHTML = `<div class="head"><p class="mut">Cada preventiva vira um pedido em "Aguardando abertura" na data programada (o sistema confere todo dia).</p><div class="acts"><button class="btn" id="pvger" type="button">Gerar vencidas agora</button><button class="btn pri" id="pvnovo" type="button">Nova preventiva</button></div></div>
<div class="tablebox scroll"><table class="t"><thead><tr><th>Preventiva</th><th>Equipamento</th><th>Área</th><th>Setor</th><th class="n">A cada</th><th>Próxima</th><th>Última</th><th>Situação</th></tr></thead><tbody>
${PREVS.length ? PREVS.map(p => `<tr class="click" data-pv="${esc(p.id)}"><td><b>${esc(p.titulo)}</b>${p.desc ? `<div class="mut small">${esc(p.desc)}</div>` : ""}${(p.itens || []).length ? `<div class="mut small">☑ checklist com ${p.itens.length} itens</div>` : ""}</td><td>${esc(p.tag)}</td><td>${esc(areaTxt(p.area))}</td><td>${esc(p.setor)}</td><td class="n">${esc(p.freq)} dias</td><td>${esc(p.proxima.split("-").reverse().join("/"))}</td><td>${esc((p.ultima || "").split("-").reverse().join("/") || "—")}</td><td>${p.ativo ? `<span class="tag good">Ativa</span>` : `<span class="tag">Pausada</span>`}</td></tr>`).join("") : `<tr><td colspan="8" class="empty">Nenhuma preventiva cadastrada.</td></tr>`}</tbody></table></div>`;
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
<label class="fld"><span>Checklist (um item por linha – vira caixinhas para marcar na SS)</span><textarea name="itens" rows="5" placeholder="Verificar vibração&#10;Medir temperatura do mancal&#10;Reapertar base&#10;Lubrificar rolamentos">${esc((p.itens || []).join("\n"))}</textarea></label>
<div class="acts"><button class="btn pri" type="submit">Salvar</button>${p.id ? `<button class="btn dan" type="button" id="fpvdel">Excluir</button>` : ""}</div></form><datalist id="dl-tags3">${tagsConhecidas().map(t => `<option value="${esc(t)}">`).join("")}</datalist>`, true);
  $("fpv").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    try { await post("/api/prev", { acao: "salvar", id: p.id, titulo: f.titulo.value, tag: f.tag.value, area: f.area.value, setor: setorVal(f, "setor"), freq: f.freq.value, proxima: f.proxima.value, prio: f.prio.value, ativo: f.ativo.checked, desc: f.desc.value, itens: f.itens.value }); fecharModal(true); PREVS = null; gPrev(); toast("Preventiva salva."); }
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
<label class="chk"><input type="checkbox" name="avisoAberturaZap"${c.avisoAberturaZap ? " checked" : ""}> Grupo do WhatsApp quando uma SS for <b>aberta</b></label>
<label class="chk"><input type="checkbox" name="avisoSolicitanteEmail"${c.avisoSolicitanteEmail ? " checked" : ""}> E-mail para <b>quem pediu</b> quando a SS dele for aberta e quando virar O.S.</label></div>
<div class="acts">${c.temZap ? `<span class="tag good">WhatsApp conectado</span><button class="btn sm" type="button" id="tzap">Enviar mensagem de teste ao grupo</button>` : `<span class="tag warn">WhatsApp automático não configurado</span><span class="mut small">Configure as variáveis WHATSAPP_ no Vercel (veja o LEIA-ME). Enquanto isso, use o botão “Compartilhar no grupo” em Pedidos.</span>`}</div>
<h3>E-mails automáticos</h3>
<label class="fld"><span>Destinatários extras (um por linha)</span><textarea name="emails" placeholder="eliton@empresa.com.br&#10;gerente@empresa.com.br">${esc(c.emails.join("\n"))}</textarea></label>
<label class="chk"><input type="checkbox" name="resumo"${c.resumo ? " checked" : ""}> Resumo diário às 7h (urgentes, atrasadas, pedidos aguardando)</label>
<label class="chk"><input type="checkbox" name="relatorio"${c.relatorio ? " checked" : ""}> Relatório mensal em PDF no dia 1º</label>
<h3>Cópia de segurança (backup)</h3>
<p class="mut small" style="margin:0">Uma cópia inteira da planilha vai para a pasta <b>Quadro de SS - Backups</b> no Google Drive. Ficam guardadas as 8 últimas. Para recuperar algo, abra a cópia e copie a aba de volta.</p>
<div class="acts">${c.backup ? `<span class="tag good">Último backup: ${esc(when(c.backup.at))}</span>${c.backup.url ? `<a class="link" href="${esc(c.backup.url)}" target="_blank" rel="noopener">Abrir a cópia</a>` : ""}` : `<span class="tag warn">Nenhum backup feito ainda</span>`}<button class="btn sm" type="button" id="bkagora">Fazer backup agora</button></div>
<h3>Avisos por e-mail para quem pediu</h3>
<label class="chk" style="align-items:flex-start"><input type="checkbox" name="avisoSolAtraso"${c.avisoSolAtraso ? " checked" : ""}><span>Avisar quem pediu quando o pedido demorar para ser aberto, quando a SS demorar para virar O.S. e perguntar se a atividade foi finalizada (cada aviso sai uma vez; a pergunta repete no máximo 3 vezes)</span></label>
<div class="grid3"><label class="fld"><span>Pedido sem abrir há (dias)</span><input name="diasAbertura" type="number" min="1" max="60" value="${esc(c.diasAbertura)}"></label>
<label class="fld"><span>Aguardando O.S. há (dias)</span><input name="diasOS" type="number" min="1" max="60" value="${esc(c.diasOS)}"></label>
<label class="fld"><span>Perguntar se finalizou após (dias de O.S.)</span><input name="diasFim" type="number" min="1" max="60" value="${esc(c.diasFim)}"></label></div>
<h3>Novidades nas SS</h3>
<label class="chk" style="align-items:flex-start"><input type="checkbox" name="avisoNovidades"${c.avisoNovidades ? " checked" : ""}><span>Avisar por e-mail e no celular toda a gestão (Gestor, Responsável e Administrador), quem pediu, o executante e também quem fez a atualização (cópia por e-mail) a cada novidade na SS: comentário, foto, status, O.S., executante, peça, programação, área, prioridade oficial, riscos, conclusão, reabertura… (no celular, quem fez não recebe). <span class="mut small">Supervisor da oficina = usuário Gestor/Responsável com o mesmo Setor da SS no cadastro.</span></span></label>
<h3>Lembretes no celular</h3>
<label class="chk"><input type="checkbox" name="lembretes"${c.lembretes ? " checked" : ""}> Todo dia de manhã, avisar no celular: SS aguardando O.S. há mais de 2 dias e peças atrasadas (responsáveis) e SS sem atualização há 7 dias (executante)</label>
<label class="chk"><input type="checkbox" name="backupAuto"${c.backupAuto ? " checked" : ""}> Backup automático toda segunda-feira</label>
<label class="fld"><span>Endereço do sistema (para o link nos e-mails)</span><input name="site" maxlength="120" value="${esc(c.site || location.origin)}"></label>
<div class="acts"><button class="btn pri" type="submit">Salvar configurações</button><button class="btn" type="button" data-cron="resumo">Enviar resumo agora (teste)</button><button class="btn" type="button" data-cron="relatorio">Enviar relatório do mês anterior (teste)</button></div>
<p class="mut small" style="margin:0">Os envios automáticos dependem da variável <b>CRON_SECRET</b> no Vercel (veja o LEIA-ME). Os e-mails saem da conta Google dona da planilha.</p></form>`;
  $("fcfg").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    try { await post("/api/config", { sla: { urg: f.urg.value, imp: f.imp.value, nor: f.nor.value, bx: f.bx.value }, emails: f.emails.value, resumo: f.resumo.checked, relatorio: f.relatorio.checked, site: f.site.value, avisoPedidoEmail: f.avisoPedidoEmail.checked, avisoAberturaEmail: f.avisoAberturaEmail.checked, avisoPedidoZap: f.avisoPedidoZap.checked, avisoAberturaZap: f.avisoAberturaZap.checked, avisoSolicitanteEmail: f.avisoSolicitanteEmail.checked, backupAuto: f.backupAuto.checked, lembretes: f.lembretes.checked, avisoNovidades: f.avisoNovidades.checked, avisoSolAtraso: f.avisoSolAtraso.checked, diasAbertura: f.diasAbertura.value, diasOS: f.diasOS.value, diasFim: f.diasFim.value }); CONFIG = null; REV = ""; loadQuadro(); gConfig(); toast("Configurações salvas."); }
    catch (err) { toast(esc(err.message), 5000); }
  });
  $("bkagora").addEventListener("click", async e => {
    e.target.disabled = true; e.target.textContent = "Copiando a planilha… (até 1 min)";
    try { const j = await api("/api/cron?acao=backup"); if (j.backup === "feito") { toast("Backup feito: " + esc(j.backupInfo.nome), 6000); CONFIG = null; gConfig(); } else toast("Backup não feito: " + esc(j.backup) + (/desconhecido/i.test(j.backup) ? " – atualize o Apps Script para a v6 (veja o LEIA-ME)." : ""), 9000); }
    catch (err) { toast(esc(err.message), 6000); } finally { if (e.target.isConnected) { e.target.disabled = false; e.target.textContent = "Fazer backup agora"; } }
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

// ---------- registro de quem fez o quê (somente administrador)
let LOG = null; const LG = { q: "", who: "", tp: "", d1: "", d2: "", lim: 200 };
const TIPO_LOG = { acesso: "Acesso", ss: "SS", aberta: "SS aberta", pedido: "Pedido", usuario: "Usuário", config: "Configuração", preventiva: "Preventiva", backup: "Backup", equip: "Equipamento" };
const tipoLog = e => e.tipo || (e.id ? "ss" : "outro");
async function gRegistro(forcar) {
  const B = $("gbody");
  if (!LOG || forcar) { B.innerHTML = `<div class="card empty">Carregando o registro…</div>`; try { LOG = (await api("/api/usuarios?log=1&n=3000")).itens || []; } catch (e) { B.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; } if (gsec !== "registro" || !$("gbody")) return; }
  const q = LG.q.trim().toLowerCase(), a = dIn(LG.d1), b = LG.d2 ? dIn(LG.d2) + 864e5 : 0;
  const fl = LOG.filter(e => (!LG.who || e.by === LG.who) && (!LG.tp || tipoLog(e) === LG.tp) && (!a || e.at >= a) && (!b || e.at < b) && (!q || ((e.by || "") + " " + (e.ss || "") + " " + histTxt(e) + " " + (e.disp || "") + " " + (e.ip || "")).toLowerCase().includes(q)));
  const vis = fl.slice(0, LG.lim), erros = LOG.filter(e => tipoLog(e) === "acesso" && /errado|inativo/i.test(e.txt || "") && Date.now() - e.at < 7 * 864e5).length;
  B.innerHTML = `<div class="head"><p class="mut" style="margin:0">Tudo o que foi feito no sistema: entradas, tentativas de PIN errado, mudanças em SS, pedidos, usuários e configurações. Últimos ${LOG.length} registros.${erros ? ` <span class="tag warn">${erros} tentativa(s) de PIN errado em 7 dias</span>` : ""}</p><div class="acts"><button class="btn sm" id="lgatu" type="button">Atualizar</button><button class="btn sm" id="lgxls" type="button">Baixar Excel</button></div></div>
<div class="filters" style="margin:0 0 12px"><div class="fl" style="grid-template-columns:minmax(0,2fr) repeat(4,minmax(0,1fr))"><input id="lgq" type="search" placeholder="Buscar texto, SS, aparelho ou IP" value="${esc(LG.q)}">
<select id="lgwho">${opts([["", "Pessoa: todas"], ...uniq(LOG.map(e => e.by)).map(x => [x, x])], LG.who)}</select>
<select id="lgtp">${opts([["", "Tipo: todos"], ...Object.entries(TIPO_LOG).filter(([k]) => LOG.some(e => tipoLog(e) === k))], LG.tp)}</select>
<input id="lgd1" type="date" value="${esc(LG.d1)}" aria-label="De"><input id="lgd2" type="date" value="${esc(LG.d2)}" aria-label="Até"></div></div>
<div class="tablebox scroll"><table class="t"><thead><tr><th>Quando</th><th>Quem</th><th>Tipo</th><th>SS</th><th>O que fez</th><th>Aparelho / IP</th></tr></thead><tbody>
${vis.length ? vis.map(e => `<tr${e.tipo === "acesso" && /errado|inativo/i.test(e.txt || "") ? ` class="lgbad"` : ""}><td style="white-space:nowrap">${esc(when(e.at))}</td><td>${esc(e.by || "—")}</td><td><span class="tag">${esc(TIPO_LOG[tipoLog(e)] || "Outro")}</span></td><td>${esc(e.ss || "")}</td><td>${histTxt(e)}</td><td class="mut small">${esc([e.disp, e.ip].filter(Boolean).join(" · "))}</td></tr>`).join("") : `<tr><td colspan="6" class="empty">Nada encontrado com esses filtros.</td></tr>`}</tbody></table>${fl.length > vis.length ? `<button class="more" id="lgmais" type="button">Mostrar mais (${fl.length - vis.length} restantes)</button>` : ""}</div>`;
  const re = () => { LG.lim = 200; gRegistro(); };
  $("lgq").addEventListener("input", e => { LG.q = e.target.value; const pos = e.target.selectionStart; re(); const n = $("lgq"); n.focus(); n.setSelectionRange(pos, pos); });
  [["lgwho", "who"], ["lgtp", "tp"], ["lgd1", "d1"], ["lgd2", "d2"]].forEach(([i, k]) => $(i).addEventListener("change", e => { LG[k] = e.target.value; re(); }));
  if ($("lgmais")) $("lgmais").addEventListener("click", () => { LG.lim += 300; gRegistro(); });
  $("lgatu").addEventListener("click", () => gRegistro(true));
  $("lgxls").addEventListener("click", () => {
    const cel = v => { v = String(v ?? ""); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const tmp = document.createElement("div");
    const linhas = [["Quando", "Quem", "Tipo", "SS", "O que fez", "Aparelho", "IP"], ...fl.map(e => { tmp.innerHTML = histTxt(e); return [when(e.at), e.by || "", TIPO_LOG[tipoLog(e)] || "Outro", e.ss || "", tmp.textContent, e.disp || "", e.ip || ""]; })];
    const blob = new Blob(["\ufeff" + linhas.map(l => l.map(cel).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a2 = document.createElement("a"); a2.href = URL.createObjectURL(blob); a2.download = "registro-quadro-ss-" + hojeISO() + ".csv"; a2.click(); setTimeout(() => URL.revokeObjectURL(a2.href), 2000);
  });
}

// ============================================================ INDICADORES
let periodo = 90;
function paradoDesde(r) { const d = get(r.id); if (d.stAt) return d.stAt; const h = (d.h || []).find(e => e.status === d.status); return (h && h.at) || d.at || inicioDe(r); }
function paradas() { return allRows().filter(r => AGUARD.includes(stOf(r.id))).map(r => ({ r, t: paradoDesde(r) })).sort((a, b) => a.t - b.t); }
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
  const horasP = {}; fech.forEach(r => { const d = get(r.id); if (d.tempo && d.tempo.tot && Object.keys(d.tempo.tot).length) Object.entries(d.tempo.tot).forEach(([uid, ms]) => { const n = (d.tempo.nomes || {})[uid] || (USERS.find(x => x.id === uid) || {}).nome || "—"; horasP[n] = (horasP[n] || 0) + ms / 36e5; }); else if (d.fech && d.fech.horas && d.fech.por !== "GATEC") horasP[d.fech.por] = (horasP[d.fech.por] || 0) + d.fech.horas; });
  const reab = rs.filter(r => (get(r.id).h || []).some(e => e.at >= ini && /Quem pediu reabriu/.test(e.txt || ""))).length;
  const confOk = fech.filter(r => (get(r.id).conf || {}).ok).length;
  const par = paradas();
  const porResp = {}; par.forEach(x => { const n = (get(x.r.id).exec || {}).nome || "Sem executante"; porResp[n] = (porResp[n] || 0) + 1; });
  el.innerHTML = `<div class="head"><div><h2>Indicadores de manutenção</h2><p class="mut">Últimos ${periodo} dias · atualizado ${esc(when(Date.now()))}</p></div>
<div class="acts noprint"><span class="seg">${[30, 90, 180, 365].map(p => `<button type="button" data-p="${p}" aria-pressed="${p === periodo}">${p} dias</button>`).join("")}</span><button class="btn" id="indpr" type="button">Imprimir / PDF</button></div></div>
<div class="kpis">
<div class="kpi"><b>${abertas.length}</b><span>SS abertas no período</span></div>
<div class="kpi"><b>${fech.length}</b><span>SS concluídas no período</span></div>
<div class="kpi"><b>${backlog.length}</b><span>Backlog atual (em aberto)</span></div>
<div class="kpi"><b style="color:var(--urg)">${late.length}</b><span>Atrasadas agora</span></div>
<div class="kpi"><b style="color:var(--imp)">${par.filter(x => Date.now() - x.t > 7 * 864e5).length}</b><span>Paradas há mais de 7 dias</span></div>
<div class="kpi"><b>${fech.length ? Math.round(noPrazo / fech.length * 100) + "%" : "—"}</b><span>Concluídas no prazo</span></div>
<div class="kpi"><b style="color:${reab ? "var(--urg)" : "inherit"}">${reab}</b><span>Reabertas por quem pediu${confOk ? ` · ${confOk} confirmadas` : ""}</span></div>
<div class="kpi"><b>${fech.length ? (mttr < 864e5 ? Math.max(1, Math.round(mttr / 36e5)) + " h" : nf(mttr / 864e5) + " d") : "—"}</b><span>Tempo médio de atendimento</span></div></div>
<div class="charts">
<div class="card chart" style="grid-column:1/-1"><h4>Abertas × concluídas por semana</h4><p>Se as concluídas ficam abaixo das abertas, o backlog cresce. Horas registradas no período: ${nf(horas)} h.</p>
<div class="vb">${sem.map(s => `<div class="g"><i style="height:${s.ab / mx * 100}%;background:#e8a200"><b>${s.ab || ""}</b></i><i style="height:${s.fe / mx * 100}%;background:#1d6b38"><b>${s.fe || ""}</b></i></div>`).join("")}</div>
<div class="vbl">${sem.map(s => `<span>${s.l}</span>`).join("")}</div><div class="legend"><span><i style="background:#e8a200"></i>Abertas</span><span><i style="background:#1d6b38"></i>Concluídas</span></div></div>
<div class="card chart" style="grid-column:1/-1"><h4>SS paradas aguardando peça, parada ou terceiro</h4><p>Há quanto tempo estão na mesma situação e quem é o responsável. Cobre as mais antigas primeiro.</p>
${par.length ? `<div class="tablebox scroll"><table class="t"><thead><tr><th>SS</th><th>Descrição</th><th>Aguardando</th><th class="n">Há</th><th>Responsável</th></tr></thead><tbody>${par.slice(0, 30).map(x => { const d = get(x.r.id), dd = (Date.now() - x.t) / 864e5; return `<tr class="click" data-open="${esc(x.r.id)}"><td><b>SS ${esc(x.r.ss)}</b></td><td>${esc(String(x.r.desc).slice(0, 90))}</td><td>${esc(ST_N[d.status])}</td><td class="n"><b style="color:${dd > 7 ? "var(--urg)" : dd > 3 ? "var(--imp)" : "inherit"}">${durTxt(Date.now() - x.t)}</b></td><td>${d.exec ? esc(d.exec.nome) : `<span class="mut">sem executante</span>`}</td></tr>`; }).join("")}</tbody></table></div>${par.length > 30 ? `<p class="mut small">… e mais ${par.length - 30}.</p>` : ""}
<div style="margin-top:12px"><h4 style="margin:0 0 6px;font-size:14px">Paradas por responsável</h4>${hbar(top(porResp), "w")}</div>` : `<p class="mut small">Nenhuma SS parada aguardando.</p>`}</div>
<div class="card chart"><h4>Backlog por setor</h4><p>SS em aberto hoje.</p>${hbar(top(porSetor))}</div>
<div class="card chart"><h4>Backlog por situação</h4><p>Onde as SS estão paradas.</p>${hbar(top(porSt), "w")}</div>
<div class="card chart"><h4>Pareto de equipamentos</h4><p>Equipamentos com mais SS abertas no período.</p>${hbar(pareto)}</div>
<div class="card chart"><h4>Quem mais solicita</h4><p>SS abertas no período por solicitante.</p>${hbar(top(porSol), "w")}</div>
<div class="card chart"><h4>Horas trabalhadas por pessoa</h4><p>Cronômetro das SS (ou horas do fechamento) concluídas no período.</p>${hbar(top(Object.fromEntries(Object.entries(horasP).map(([k, v]) => [k, Math.round(v * 10) / 10]))))}</div>
<div class="card chart"><h4>Conclusões por executante</h4><p>SS concluídas no período.</p>${hbar(top(porEx))}</div>
<div class="card chart"><h4>Atrasadas mais antigas</h4><p>Prioridade de cobrança.</p>${late.length ? `<div class="hb">${late.sort((a, b) => prazoDe(a) - prazoDe(b)).slice(0, 8).map(r => `<div><em>SS ${esc(r.ss)}</em><span class="small" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.desc)}</span><b style="color:var(--urg)">${durTxt(prazoDe(r) - Date.now())}</b></div>`).join("")}</div>` : `<p class="mut small">Nenhuma SS atrasada.</p>`}</div>
</div>`;
  el.querySelector(".seg").addEventListener("click", e => { const b = e.target.closest("[data-p]"); if (b) { periodo = +b.dataset.p; rInd(); } });
  el.querySelectorAll("tr[data-open]").forEach(t => t.addEventListener("click", () => abrirPainel(t.dataset.open)));
  $("indpr").addEventListener("click", () => { document.body.classList.add("printing-rep"); setTimeout(() => { window.print(); document.body.classList.remove("printing-rep"); }, 50); });
}

// ============================================================ MODO TV (tela da oficina)
function rTv() {
  const el = $("v-tv"); if (!el) return;
  const rs = allRows(), h = hojeISO(), ab = rs.filter(r => ABERTOS.includes(stOf(r.id)));
  const peso = r => (PESO[get(r.id).prio] || 0) * 10 + (atrasada(r) ? 5 : 0);
  const crit = ab.filter(r => get(r.id).prio === "urg" || atrasada(r)).sort((a, b) => peso(b) - peso(a) || prazoDe(a) - prazoDe(b));
  const prog = rs.filter(r => { const d = get(r.id); return d.prog === h || (d.prog && d.prog < h && ABERTOS.includes(stOf(r.id))); }).sort((a, b) => (stOf(a.id) === "exec") - (stOf(b.id) === "exec") || peso(b) - peso(a));
  const andam = ab.filter(r => stOf(r.id) === "and").sort((a, b) => peso(b) - peso(a));
  const feitasHoje = rs.filter(r => stOf(r.id) === "exec" && fimDe(r) && isoDe(fimDe(r)) === h).sort((a, b) => fimDe(b) - fimDe(a));
  const par = paradas();
  const item = r => { const d = get(r.id), st = stOf(r.id); return `<div class="tvi${st === "exec" ? " ok" : ""}" data-open="${esc(r.id)}"><div class="tvh"><b>SS ${esc(r.ss)}</b>${pill(d.prio)}${st === "exec" ? `<span class="tag good">Concluída</span>` : slaTag(r)}${d.prog && d.prog < h && st !== "exec" ? `<span class="tag bad">era p/ ${esc(brISO(d.prog))}</span>` : ""}</div><p>${esc(String(r.desc).slice(0, 120))}</p><div class="tvm">${d.exec ? `<span>👷 ${esc(d.exec.nome)}</span>` : `<span class="mut">sem executante</span>`}${areaDe(r) ? `<span>${esc(areaTxt(areaDe(r)))}</span>` : ""}<span>${esc(setorOf(r.of)[0])}</span>${st !== "exec" && st !== "pen" ? `<span>${esc(ST_N[st])}</span>` : ""}</div></div>`; };
  const col = (t, cls, lista, vazio, n) => `<section class="tvc ${cls}"><h3>${t}<span>${lista.length}</span></h3>${lista.length ? lista.slice(0, n || 7).map(item).join("") + (lista.length > (n || 7) ? `<p class="tvmais">+ ${lista.length - (n || 7)} no quadro</p>` : "") : `<p class="tvvazio">${vazio}</p>`}</section>`;
  const agora = new Date();
  el.innerHTML = `<header class="tvtop"><div class="brand"><span class="mk"><i></i></span><div><b>Quadro de SS</b><small>Manutenção · Biodiesel</small></div></div>
<div class="tvk">${[[ab.length, "Em aberto", ""], [ab.filter(r => stOf(r.id) === "aos").length, "Aguardando O.S.", "w"], [crit.filter(r => get(r.id).prio === "urg").length, "Urgentes", "u"], [ab.filter(atrasada).length, "Atrasadas", "u"], [andam.length, "Em andamento", "r"], [par.length, "Paradas aguardando", "w"], [feitasHoje.length, "Concluídas hoje", "g"]].map(([n, l, c]) => `<div class="${c}"><b>${n}</b><span>${l}</span></div>`).join("")}</div>
<div class="tvclock"><b>${agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</b><span>${agora.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}</span></div>
<div class="tvbtn"><button type="button" class="btn sm" id="tvfull">Tela cheia</button><a class="btn sm" href="#quadro">Sair</a></div></header>
<div class="tvgrid">${col("Urgentes e atrasadas", "c1", crit, "Nenhuma urgente ou atrasada 👍")}${col("Programação de hoje", "c2", prog, "Nada programado para hoje.", 8)}${col("Em andamento", "c3", andam, "Nenhuma em andamento.")}</div>
${feitasHoje.length ? `<footer class="tvfoot"><b>Concluídas hoje:</b> ${feitasHoje.slice(0, 12).map(r => `SS ${esc(r.ss)}${(get(r.id).fech || {}).por ? " (" + esc(get(r.id).fech.por.split(" ")[0]) + ")" : ""}`).join(" · ")}</footer>` : ""}`;
  $("tvfull").addEventListener("click", () => { try { const d = document.documentElement; const p = document.fullscreenElement ? document.exitFullscreen() : d.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) {} });
  el.querySelectorAll("[data-open]").forEach(x => x.addEventListener("click", () => abrirPainel(x.dataset.open)));
}

// ============================================================ badges e usuário
function badges() {
  const set = (id, n) => { const b = $(id); if (b) b.textContent = n || ""; };
  const nConf = MEUS.filter(p => { if (p.status !== "aberta") return false; const sid = p.ssid || "p-" + p.id, d = get(sid); return rowById(sid) && stOf(sid) === "exec" && !(d.conf && d.conf.ok) && (!d.fech || Date.now() - (d.fech.at || 0) < 30 * 864e5); }).length;
  const nNovo = MEUS.filter(isNew).length; set("b-meus", nNovo + nConf || "");
  set("b-gest", (TODOS || []).filter(p => p.status === "aguardando").length);
  set("b-tar", allRows().filter(r => (get(r.id).exec || {}).id === ME.id && ABERTOS.includes(stOf(r.id))).length);
  document.title = (nNovo ? `(${nNovo}) ` : "") + "Quadro de SS";
}
// ---------- avisos no celular (push)
const PUSH_OK = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const b64bytes = s => { const p = "=".repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function pushEstado() {
  if (!PUSH_OK) return "sem";
  if (Notification.permission === "denied") return "bloq";
  try { const r = await navigator.serviceWorker.ready; const sb = await r.pushManager.getSubscription(); return sb && Notification.permission === "granted" ? "on" : "off"; } catch (e) { return "sem"; }
}
async function ativarPush(silencioso) {
  if (!PUSH_OK) throw new Error(ehIOS ? "No iPhone, primeiro instale o app na tela de início (Compartilhar → Adicionar à Tela de Início) e abra por ele." : "Este navegador não aceita avisos.");
  const perm = silencioso ? Notification.permission : await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Permissão negada. Libere as notificações deste site nas configurações do navegador.");
  const { chave } = await api("/api/auth?vapid=1");
  const r = await navigator.serviceWorker.ready;
  let sb = await r.pushManager.getSubscription();
  if (sb && ls.get("qss_vapid") && ls.get("qss_vapid") !== chave) { await sb.unsubscribe(); sb = null; }
  if (!sb) sb = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64bytes(chave) });
  ls.set("qss_vapid", chave);
  return post("/api/auth", { acao: "push_sub", sub: sb.toJSON() });
}
async function desativarPush(tok) {
  try {
    const r = await navigator.serviceWorker.ready, sb = await r.pushManager.getSubscription(); if (!sb) return;
    await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (tok || TOKEN) }, body: JSON.stringify({ acao: "push_off", endpoint: sb.endpoint }) }).catch(() => {});
    await sb.unsubscribe();
  } catch (e) {}
}
// ---------- faixas fixas no rodapé (versão nova e notificações), sem atrapalhar os outros avisos
function faixa(id, html) {
  let box = $("faixas"); if (!box) { box = document.createElement("div"); box.id = "faixas"; document.body.appendChild(box); }
  let el = $(id);
  if (!html) { if (el) el.remove(); return null; }
  if (!el) { el = document.createElement("div"); el.id = id; el.className = "faixa"; id === "fx-ver" ? box.prepend(el) : box.appendChild(el); }
  el.innerHTML = html; return el;
}
const adiado = k => { const t = +ls.get(k) || 0; return t && Date.now() < t; };
const adiar = (k, dias) => ls.set(k, String(Date.now() + dias * 864e5));
async function conviteAvisos() { // a cada abertura: renova o aparelho ou convida a ativar as notificações
  if (view === "tv" || !ME) return;
  const st = await pushEstado();
  if (st === "on") { faixa("fx-push", ""); return ativarPush(true).catch(() => {}); }
  if (st === "off" && Notification.permission === "granted") return ativarPush(true).then(() => faixa("fx-push", "")).catch(() => {}); // já tinha permitido: só cadastra
  if (adiado("qss_push_nao")) return;
  const ios = ehIOS && !(navigator.standalone || matchMedia("(display-mode: standalone)").matches);
  let html = "";
  if (st === "off") html = `<span>🔔 <b>Ative as notificações</b> para saber na hora quando uma SS for aberta, virar O.S., receber comentário ou for concluída.</span><span class="fxb"><button class="btn sm pri" id="fxsim" type="button">Ativar</button><button class="link" id="fxnao" type="button">Agora não</button></span>`;
  else if (st === "bloq") html = `<span>🔕 <b>As notificações estão bloqueadas</b> neste aparelho, então você não recebe os avisos das SS.</span><span class="fxb"><button class="btn sm" id="fxcomo" type="button">Como liberar</button><button class="link" id="fxnao" type="button">Agora não</button></span>`;
  else if (ios) html = `<span>📲 <b>No iPhone</b>, as notificações só funcionam com o app instalado na tela de início.</span><span class="fxb"><button class="btn sm" id="fxcomo" type="button">Como instalar</button><button class="link" id="fxnao" type="button">Agora não</button></span>`;
  if (!html) return;
  faixa("fx-push", html);
  const on = (i, f) => { const b = $(i); if (b) b.addEventListener("click", f); };
  on("fxsim", async () => { try { await ativarPush(); faixa("fx-push", ""); toast("Notificações ativadas neste aparelho."); } catch (e) { toast(esc(e.message), 8000); conviteAvisos(); } });
  on("fxnao", () => { adiar("qss_push_nao", 3); faixa("fx-push", ""); });
  on("fxcomo", () => abrirModal(`<div class="mhead"><h2>${st === "bloq" ? "Liberar as notificações" : "Instalar no iPhone"}</h2><button class="x" data-fechar aria-label="Fechar">×</button></div><div class="mbody">${st === "bloq"
    ? `<p><b>App instalado (Android):</b> segure o ícone do Quadro de SS › <b>Informações do app</b> › <b>Notificações</b> › ligar.</p><p><b>No Chrome:</b> toque no <b>cadeado</b> ao lado do endereço › <b>Permissões</b> › <b>Notificações</b> › <b>Permitir</b>.</p><p><b>No computador:</b> clique no cadeado ao lado do endereço › Notificações › Permitir.</p><p class="mut small">Depois, volte aqui e toque em Ativar quando aparecer.</p>`
    : `<p>1. Abra o site no <b>Safari</b>.</p><p>2. Toque em <b>Compartilhar</b> (quadrado com seta).</p><p>3. Toque em <b>Adicionar à Tela de Início</b>.</p><p>4. Abra o Quadro de SS pelo ícone e toque em <b>Ativar</b> notificações.</p><p class="mut small">Precisa do iOS 16.4 ou mais novo.</p>`}<div class="acts"><button class="btn pri" type="button" data-fechar>Entendi</button></div></div>`, true));
}
// ---------- versão nova publicada: avisa quem está com o app aberto e atualiza com um toque
let swTinha = false;
function avisarVersaoNova() {
  faixa("fx-ver", `<span>✨ <b>Nova versão do Quadro de SS disponível.</b></span><span class="fxb"><button class="btn sm pri" id="fxatu" type="button">Atualizar agora</button></span>`);
  $("fxatu").addEventListener("click", () => { $("fxatu").disabled = true; $("fxatu").textContent = "Atualizando…"; location.reload(); });
}
if ("serviceWorker" in navigator) {
  swTinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (swTinha) avisarVersaoNova(); swTinha = true; });
  const checar = () => navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
  setInterval(checar, 5 * 60e3);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checar(); });
}
let instalar = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); instalar = e; });
function abrirMenuUsuario() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia("(display-mode: standalone)").matches;
  abrirModal(`<div class="mhead"><div><h2>${esc(ME.nome)}</h2><span class="mut small">${esc(PERFIS[ME.perfil])}${ME.setor ? " · " + esc(ME.setor) : ""} · usuário ${esc(ME.login)}</span></div><button class="x" data-fechar aria-label="Fechar">×</button></div>
<div class="mbody"><form class="sec stack" id="fperf"><h4>Contato</h4><div class="grid2"><label class="fld"><span>Celular (WhatsApp)</span><input name="fone" inputmode="tel" maxlength="20" value="${esc(ME.fone || "")}"></label><label class="fld"><span>E-mail</span><input name="email" type="email" maxlength="80" value="${esc(ME.email || "")}"></label></div><label class="chk"><input type="checkbox" name="avisoNovidades"${ME.avisoNovidades !== false ? " checked" : ""}> Receber e-mail a cada novidade nas SS em que estou envolvido (comentário, foto, status…)</label><div class="acts"><button class="btn sm pri" type="submit">Salvar</button></div></form>
<div class="sec"><h4>Avisos no celular</h4><div id="mpush" class="small">Verificando…</div></div>
<div class="sec"><h4>Segurança</h4><div class="acts"><button class="btn" id="mtpin" type="button">Trocar PIN</button><button class="btn dan" id="msair" type="button">Sair</button></div></div>
${standalone ? "" : `<div class="sec"><h4>Instalar como aplicativo</h4>${instalar ? `<button class="btn pri" id="minst" type="button">Instalar Quadro de SS</button>` : ios ? `<p class="small" style="margin:0">No iPhone: toque em <b>Compartilhar</b> (quadrado com seta) e depois em <b>Adicionar à Tela de Início</b>.</p>` : `<p class="small" style="margin:0">No Android/Chrome: menu <b>⋮</b> → <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>).</p>`}</div>`}</div>`, true);
  $("fperf").addEventListener("submit", async e => { e.preventDefault(); try { const j = await post("/api/auth", { acao: "perfil", fone: e.target.fone.value, email: e.target.email.value, avisoNovidades: e.target.avisoNovidades.checked }); ME = j.user; toast("Salvo."); } catch (err) { toast(esc(err.message)); } });
  $("mtpin").addEventListener("click", () => abrirTrocaPin(false));
  const desenhaPush = async () => {
    const st = await pushEstado(), el = $("mpush"); if (!el) return;
    el.innerHTML = st === "on" ? `<p style="margin:0 0 8px"><span class="tag good">Ativados neste aparelho</span> Você recebe aviso de SS aberta, concluída e designada para você${pode("abrir") ? ", e de novas solicitações" : ""}.</p><div class="acts"><button class="btn sm" id="pteste" type="button">Enviar aviso de teste</button><button class="btn sm" id="pdes" type="button">Desativar</button></div>`
      : st === "bloq" ? `<p style="margin:0">As notificações deste site estão <b>bloqueadas</b> no navegador. Libere em Configurações do navegador → Notificações → este site, e volte aqui.</p>`
      : st === "sem" ? `<p style="margin:0">${ehIOS ? "No iPhone, os avisos só funcionam com o app instalado: toque em <b>Compartilhar</b> → <b>Adicionar à Tela de Início</b> e abra pelo ícone." : "Este navegador não aceita avisos. Use o Chrome, Edge ou Firefox."}</p>`
      : `<p style="margin:0 0 8px">Receba no celular quando sua SS for aberta ou concluída e quando uma SS for designada para você.</p><button class="btn sm pri" id="patv" type="button">Ativar avisos neste aparelho</button>`;
    const on = (i, fn) => { const b = $(i); if (b) b.addEventListener("click", async () => { b.disabled = true; try { await fn(); } catch (e) { toast(esc(e.message), 7000); } desenhaPush(); }); };
    on("patv", async () => { await ativarPush(); faixa("fx-push", ""); toast("Avisos ativados."); });
    on("pdes", async () => { await desativarPush(); toast("Avisos desativados neste aparelho."); });
    on("pteste", async () => { const j = await post("/api/auth", { acao: "push_teste" }); toast(j.enviados ? "Aviso enviado. Deve chegar em alguns segundos." : "Não foi possível entregar. Desative e ative de novo.", 6000); });
  };
  desenhaPush();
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
    catch (e) {
      const c = lerCache();
      if (ehRede(e) && c && c.me) { // sem internet: abre com a última cópia guardada no celular
        ME = c.me; PODE = c.pode || []; state = c.state || {}; extras = c.extras || {}; SLA = c.sla || SLA; MEUS = c.meus || []; USERS = c.users || []; loaded = true;
        iniciarApp(); note("📶 Sem internet: mostrando os dados guardados no celular (" + when(c.at) + "). O que você fizer será enviado quando o sinal voltar.", "off");
        return;
      }
      if (e.status === 401) { TOKEN = ""; ls.del("qss_tok"); }
    }
  }
  mostrarLogin();
}
boot();
})();
