// Gera pedidos de SS a partir das preventivas vencidas (rodado pelo cron diário e ao abrir a Gestão).
const L = require("./_lib");

function somaDias(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function gerarPreventivas(forcar) {
  const hoje = L.hojeISO();
  const cfg = (await L.hget("config", "geral")) || {};
  if (!forcar && cfg.prevRun === hoje) return 0;
  const prevs = await L.hgetall("prev");
  let n = 0;
  for (const p of Object.values(prevs)) {
    if (!p.ativo || !p.proxima || p.proxima > hoje) continue;
    const pid = L.rid();
    await L.hset("pedidos", pid, {
      id: pid, uid: "sistema", nome: "Preventiva automática", fone: "", tag: p.tag || "", area: p.area || "", local: p.tag || "",
      desc: "[Preventiva] " + p.titulo + (p.desc ? ": " + p.desc : ""), oficina: p.setor || "", prio: p.prio || "nor",
      status: "aguardando", criado: Date.now(), atualizado: Date.now(), ss: "", resp: "", fotos: [], prev: p.id, ...(Array.isArray(p.itens) && p.itens.length ? { chk: p.itens } : {}),
    });
    let prox = p.proxima;
    while (prox <= hoje) prox = somaDias(prox, Math.max(1, Number(p.freq) || 30));
    await L.hset("prev", p.id, { ...p, ultima: hoje, proxima: prox });
    await L.log({ tipo: "preventiva", by: "Sistema", txt: "Gerou pedido da preventiva: " + p.titulo });
    n++;
  }
  await L.hset("config", "geral", { ...cfg, prevRun: hoje });
  return n;
}
module.exports = { gerarPreventivas, somaDias };
