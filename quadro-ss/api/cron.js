// Tarefas automáticas (Vercel Cron, todo dia ~7h de Cuiabá):
// 1) gera pedidos das preventivas vencidas; 2) envia o resumo diário por e-mail;
// 3) no dia 1º envia o relatório do mês anterior em PDF.
// Também pode ser disparado pelo responsável na tela de Configurações (botões de teste).
const L = require("./_lib");
const { gerarPreventivas } = require("./_prev");

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dias = ms => (ms / 864e5).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const fmt = ms => new Date(ms - 4 * 3600e3).toISOString().slice(0, 10).split("-").reverse().join("/");

function tabela(cab, linhas) {
  if (!linhas.length) return `<p style="color:#66706a;margin:4px 0 14px">Nenhum.</p>`;
  return `<table style="border-collapse:collapse;width:100%;font-size:13px;margin:4px 0 16px"><tr>${cab.map(c => `<th style="text-align:left;background:#f0f4ee;padding:6px 8px;border-bottom:1px solid #e2e8df">${c}</th>`).join("")}</tr>${linhas.map(l => `<tr>${l.map(c => `<td style="padding:6px 8px;border-bottom:1px solid #eef2ec;vertical-align:top">${c}</td>`).join("")}</tr>`).join("")}</table>`;
}
function moldura(titulo, sub, corpo, site) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#18201a;max-width:760px;margin:0 auto">
<div style="height:4px;background:linear-gradient(90deg,#1d6b38 70%,#8cc63f 70% 88%,#e8a200 88%)"></div>
<h2 style="margin:16px 0 2px;color:#1d6b38">${esc(titulo)}</h2><div style="color:#66706a;font-size:13px;margin-bottom:16px">${esc(sub)}</div>
${corpo}
${site ? `<p style="margin-top:18px"><a href="${esc(site)}" style="background:#1d6b38;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Abrir o Quadro de SS</a></p>` : ""}
<p style="color:#9aa59d;font-size:11px;margin-top:20px">Mensagem automática do Quadro de SS · Manutenção Biodiesel</p></div>`;
}
function kpis(itens) {
  return `<table style="border-collapse:collapse;width:100%;margin-bottom:14px"><tr>${itens.map(([v, l, c]) => `<td style="border:1px solid #e2e8df;padding:10px;text-align:center"><div style="font-size:22px;font-weight:bold;color:${c || "#18201a"}">${esc(v)}</div><div style="font-size:11px;color:#66706a">${esc(l)}</div></td>`).join("")}</tr></table>`;
}

// desde quando a SS está na situação atual (campo novo stAt; nas antigas, pelo histórico da SS)
function paradoDesde(r) {
  const d = r.d; if (d.stAt) return d.stAt;
  const h = (d.h || []).find(e => e.status === d.status); return (h && h.at) || d.at || r.inicio || Date.now();
}
async function dados() {
  const m = await L.hgetallMany(["ss", "extras", "config", "pedidos"]);
  const g = m.config.geral || {};
  return { g, rows: L.montar(m.ss, m.extras, g.sla), pedidos: Object.values(m.pedidos) };
}

function resumoDiario(D, site) {
  const ab = D.rows.filter(r => r.aberto);
  const urg = ab.filter(r => r.d.prio === "urg");
  const atr = ab.filter(r => r.atrasada).sort((a, b) => a.prazo - b.prazo);
  const ag = D.pedidos.filter(p => p.status === "aguardando").sort((a, b) => a.criado - b.criado);
  const div = ab.filter(r => r.d.div && !r.d.prioOf);
  const par = ab.filter(r => ["peca", "parada", "terc"].includes(r.d.status)).map(r => ({ ...r, parado: paradoDesde(r) })).filter(r => Date.now() - r.parado > 3 * 864e5).sort((a, b) => a.parado - b.parado);
  const linhaSS = r => [`<b>SS ${esc(r.ss)}</b>`, esc(r.desc), esc(r.setores.join(" / ")), esc(L.ST_NOME[r.d.status]), r.d.exec ? esc(r.d.exec.nome) : "—", r.atrasada ? `<span style="color:#d7261e">${dias(Date.now() - r.prazo)} d</span>` : ""];
  const corpo = kpis([[ab.length, "Em aberto"], [urg.length, "Urgentes", "#d7261e"], [atr.length, "Atrasadas", "#d7261e"], [ag.length, "Pedidos aguardando", "#c46a00"], [div.length, "Prioridade divergente"]]) +
    `<h3 style="margin:10px 0 4px">Pedidos aguardando abertura</h3>` + tabela(["Pedido em", "Quem", "Equipamento", "Descrição"], ag.slice(0, 30).map(p => [fmt(p.criado), esc(p.nome), esc(p.tag || p.local || ""), esc(p.desc)])) +
    `<h3 style="margin:10px 0 4px">Urgentes em aberto</h3>` + tabela(["SS", "Descrição", "Setor", "Status", "Executante", "Atraso"], urg.slice(0, 30).map(linhaSS)) +
    `<h3 style="margin:10px 0 4px">Atrasadas (mais antigas primeiro)</h3>` + tabela(["SS", "Descrição", "Setor", "Status", "Executante", "Atraso"], atr.slice(0, 25).map(linhaSS)) +
    (atr.length > 25 ? `<p style="color:#66706a;font-size:12px">… e mais ${atr.length - 25} atrasadas no quadro.</p>` : "") +
    (par.length ? `<h3 style="margin:10px 0 4px">Paradas aguardando há mais de 3 dias</h3>` + tabela(["SS", "Descrição", "Aguardando", "Há", "Responsável"], par.slice(0, 25).map(r => [`<b>SS ${esc(r.ss)}</b>`, esc(r.desc), esc(L.ST_NOME[r.d.status]), `<span style="color:#c46a00">${dias(Date.now() - r.parado)} d</span>`, r.d.exec ? esc(r.d.exec.nome) : "<i>sem executante</i>"])) : "");
  return moldura("Resumo diário das SS", "Situação em " + fmt(Date.now()), corpo, site);
}

function relatorioMensal(D, ini, fim, rotulo, site) {
  const abertas = D.rows.filter(r => r.inicio >= ini && r.inicio < fim);
  const fech = D.rows.filter(r => r.fim >= ini && r.fim < fim);
  const mttr = fech.length ? fech.reduce((s, r) => s + Math.max(0, r.fim - r.inicio), 0) / fech.length : 0;
  const noPrazo = fech.filter(r => r.noPrazo).length;
  const horas = fech.reduce((s, r) => s + ((r.d.fech && r.d.fech.horas) || 0), 0);
  const back = D.rows.filter(r => r.aberto);
  const porSetor = {};
  for (const r of D.rows) for (const s of r.setores) {
    const x = porSetor[s] = porSetor[s] || { ab: 0, fe: 0, bk: 0 };
    if (r.inicio >= ini && r.inicio < fim) x.ab++;
    if (r.fim >= ini && r.fim < fim) x.fe++;
    if (r.aberto) x.bk++;
  }
  const tags = {};
  for (const r of abertas) { const t = r.tag || (String(r.desc).match(/\b\d{3,4}[A-Z]{1,3}\d{0,3}[A-Z]?\d?\b/) || [])[0]; if (t) tags[t] = (tags[t] || 0) + 1; }
  const top = Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const corpo = kpis([[abertas.length, "SS abertas no mês"], [fech.length, "SS concluídas"], [fech.length ? Math.round(noPrazo / fech.length * 100) + "%" : "—", "Concluídas no prazo"], [fech.length ? dias(mttr) + " d" : "—", "Tempo médio de atendimento"], [back.length, "Backlog atual"], [horas.toLocaleString("pt-BR"), "Horas registradas"]]) +
    `<h3 style="margin:10px 0 4px">Por setor</h3>` + tabela(["Setor", "Abertas no mês", "Concluídas no mês", "Backlog atual"], Object.entries(porSetor).sort((a, b) => b[1].bk - a[1].bk).map(([s, x]) => [esc(s), x.ab, x.fe, x.bk])) +
    `<h3 style="margin:10px 0 4px">Equipamentos com mais SS no mês</h3>` + tabela(["Equipamento", "SS"], top.map(([t, n]) => [esc(t), n])) +
    `<h3 style="margin:10px 0 4px">SS concluídas no mês</h3>` + tabela(["SS", "Descrição", "Concluída em", "Por", "Horas", "No prazo"], fech.sort((a, b) => a.fim - b.fim).slice(0, 80).map(r => [esc(r.ss), esc(r.desc), fmt(r.fim), esc((r.d.fech && r.d.fech.por) || r.d.by || ""), (r.d.fech && r.d.fech.horas) || "", r.noPrazo ? "Sim" : "Não"]));
  return moldura("Relatório mensal de manutenção – " + rotulo, "Período: " + fmt(ini) + " a " + fmt(fim - 1), corpo, site);
}

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    const q = req.query || {};
    const cron = process.env.CRON_SECRET && String(req.headers.authorization || "") === "Bearer " + process.env.CRON_SECRET;
    let manual = null;
    if (!cron) { manual = await L.exigir(req, res, "config"); if (!manual) return; }
    const D = await dados();
    const site = D.g.site || (process.env.SITE_URL || (req.headers.host ? "https://" + req.headers.host : ""));
    const para = (D.g.emails || []).join(",");
    const out = {};
    const acao = String(q.acao || (manual ? "" : "tudo"));

    if (acao === "tudo" || acao === "prev") out.preventivas = await gerarPreventivas(acao === "prev");
    const D2 = out.preventivas ? await dados() : D;
    if ((acao === "tudo" && D.g.resumo !== false) || acao === "resumo") {
      if (!para) out.resumo = "sem e-mails cadastrados";
      else { await L.email(para, "Resumo diário das SS – " + L.hojeBR(), resumoDiario(D2, site)); out.resumo = "enviado"; }
    }
    const hoje = L.hojeISO();
    if ((acao === "tudo" && hoje.endsWith("-01") && D.g.relatorio !== false) || acao === "relatorio") {
      const [y, m] = hoje.split("-").map(Number);
      const ini = Date.UTC(m === 1 ? y - 1 : y, (m + 10) % 12, 1, 4), fim = Date.UTC(y, m - 1, 1, 4);
      const rot = new Date(ini).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
      if (!para) out.relatorio = "sem e-mails cadastrados";
      else { await L.email(para, "Relatório mensal de manutenção – " + rot, relatorioMensal(D2, ini, fim, rot, site), true, "relatorio-ss-" + hoje.slice(0, 7) + ".pdf"); out.relatorio = "enviado"; }
    }
    // cópia de segurança semanal da planilha (segunda-feira) ou na hora pelo botão
    const ult = (D.g.backup && D.g.backup.at) || 0;
    if (acao === "backup" || (acao === "tudo" && D.g.backupAuto !== false && (new Date(Date.now() - 4 * 3600e3).getUTCDay() === 1 || Date.now() - ult > 8 * 864e5))) {
      try {
        const r = await L.backup(8);
        const g2 = (await L.hget("config", "geral")) || {};
        await L.hset("config", "geral", { ...g2, backup: { at: Date.now(), nome: r.nome, url: r.url, total: r.total } });
        await L.log({ tipo: "backup", by: manual ? manual.nome : "Sistema", uid: manual ? manual.id : "", txt: "Cópia de segurança da planilha: " + r.nome });
        out.backup = "feito"; out.backupInfo = r;
      } catch (e) { out.backup = "erro: " + e.message; }
    }
    return res.status(200).json({ ok: true, ...out });
  } catch (e) { return L.erro(res, e); }
};
