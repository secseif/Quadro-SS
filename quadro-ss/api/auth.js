// Login por usuário + PIN, primeiro acesso do administrador e troca de PIN.
const L = require("./_lib");
const crypto = require("crypto");

// marca do PIN atual (não expõe o hash): o link deixa de valer assim que o PIN muda
const marca = u => crypto.createHash("sha256").update("rp|" + (u.salt || "") + "|" + (u.hash || "")).digest("base64url").slice(0, 16);

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    if (req.method === "GET") {
      const q = req.query || {};
      if (q.me) {
        const u = await L.autenticar(req);
        if (!u) return res.status(401).json({ error: "Sessão expirada." });
        return res.status(200).json({ user: L.publico(u), pode: L.PODE[u.perfil] || [] });
      }
      if (q.vapid) return res.status(200).json({ chave: L.vapidPublica() });
      const us = await L.usuarios(true);
      return res.status(200).json({ temUsuarios: Object.keys(us).length > 0, temAdminSenha: !!L.ADMIN });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const b = L.body(req);
    const acao = String(b.acao || "");

    if (acao === "primeiro") { // cria o primeiro administrador (só funciona com a planilha vazia de usuários)
      const us = await L.usuarios(true);
      if (Object.keys(us).length) return res.status(400).json({ error: "O sistema já tem usuários. Peça acesso ao administrador." });
      if (!L.ADMIN) return res.status(400).json({ error: "Crie a variável ADMIN_SENHA no Vercel e faça Redeploy." });
      if (!L.senhaAdminOk(String(b.senha || ""))) return res.status(401).json({ error: "Senha de instalação (ADMIN_SENHA) incorreta." });
      const nome = L.txt(b.nome, 40), login = L.txt(b.login, 30).toLowerCase();
      if (!nome || !/^[a-z0-9._-]{3,30}$/.test(login)) return res.status(400).json({ error: "Informe nome e um login de 3 a 30 letras/números (sem espaço)." });
      if (!L.pinValido(b.pin)) return res.status(400).json({ error: "O PIN deve ter de 4 a 8 números." });
      const salt = crypto.randomBytes(16).toString("hex");
      const u = { id: L.rid(), nome, login, perfil: "admin", setor: "", fone: L.txt(b.fone, 20).replace(/\D/g, ""), email: L.txt(b.email, 80), ativo: true, salt, hash: L.hashPin(b.pin, salt), ver: 1, criado: Date.now() };
      await L.hset("usuarios", u.id, u);
      L.limparCacheUsuarios();
      await L.log({ tipo: "usuario", by: nome, uid: u.id, txt: "Primeiro administrador criado" });
      return res.status(200).json({ token: L.assinar({ u: u.id, v: u.ver }), user: L.publico(u), pode: L.PODE.admin });
    }

    if (acao === "login") {
      const login = L.txt(b.login, 30).toLowerCase(), pin = String(b.pin || "");
      if (!login || !pin) return res.status(400).json({ error: "Informe usuário e PIN." });
      const k = "l:" + login;
      const [tr, ur] = await L.multi([["HGET", "tentativas", k], ["HGETALL", "usuarios"]]);
      const tent = L.js(tr) || { n: 0, ate: 0 };
      const todosU = L.mapa(ur);
      if (tent.ate > Date.now()) {
        const min = Math.ceil((tent.ate - Date.now()) / 60e3);
        return res.status(429).json({ error: `Muitas tentativas erradas. Tente de novo em ${min} min.` });
      }
      const u = Object.values(todosU).find(x => x && x.login === login);
      const ap = L.aparelho(req);
      if (!u || u.ativo === false || !L.confere(pin, u)) {
        const n = (tent.ate && tent.ate <= Date.now() ? 0 : tent.n) + 1;
        await L.multi([["HSET", "tentativas", k, JSON.stringify({ n, ate: n >= 5 ? Date.now() + 15 * 60e3 : 0, em: Date.now() })],
          ["LPUSH", "historico", JSON.stringify({ tipo: "acesso", by: u ? u.nome : login, uid: u ? u.id : "", at: Date.now(), txt: (u && u.ativo === false ? "Tentou entrar (usuário inativo)" : "PIN errado no login \"" + login + "\"") + (n >= 5 ? " – bloqueado 15 min" : ""), ...ap })]]);
        return res.status(401).json({ error: n >= 5 ? "Usuário bloqueado por 15 minutos após 5 tentativas erradas." : "Usuário ou PIN incorretos." });
      }
      const esc = [["LPUSH", "historico", JSON.stringify({ tipo: "acesso", by: u.nome, uid: u.id, at: Date.now(), txt: "Entrou no sistema", ...ap })]];
      if (tent.n) esc.push(["HSET", "tentativas", k, JSON.stringify({ n: 0, ate: 0, em: Date.now() })]);
      await L.multi(esc);
      return res.status(200).json({ token: L.assinar({ u: u.id, v: u.ver || 0 }), user: L.publico(u), pode: L.PODE[u.perfil] || [] });
    }

    if (acao === "esqueci") { // envia por e-mail um link de redefinição (vale 30 min e só uma vez)
      const ident = L.txt(b.ident, 80).toLowerCase();
      const OK = { ok: true, msg: "Se esse usuário tiver e-mail cadastrado, o link foi enviado. Confira a caixa de entrada e o spam. O link vale por 30 minutos." };
      if (!ident) return res.status(400).json({ error: "Informe seu usuário ou e-mail." });
      const k = "r:" + ident;
      const [tr, ur, cr] = await L.multi([["HGET", "tentativas", k], ["HGETALL", "usuarios"], ["HGET", "config", "geral"]]);
      const tent = L.js(tr) || { n: 0, ate: 0 };
      if (tent.ate > Date.now()) return res.status(429).json({ error: "Muitos pedidos de redefinição. Tente de novo em alguns minutos." });
      const n = (tent.em && Date.now() - tent.em > 60 * 60e3 ? 0 : tent.n || 0) + 1; // máx. 3 pedidos por hora
      await L.hset("tentativas", k, { n, ate: n >= 3 ? Date.now() + 60 * 60e3 : 0, em: tent.n && n > 1 ? tent.em : Date.now() });
      const u = Object.values(L.mapa(ur)).find(x => x && x.ativo !== false && (x.login === ident || String(x.email || "").toLowerCase() === ident));
      if (!u || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email || "")) return res.status(200).json(OK); // não revela se o usuário existe
      const tok = L.assinar({ rp: u.id, v: u.ver || 0, h: marca(u) }, 30 / 1440);
      const link = L.siteDe(req, L.js(cr)) + "/#redefinir=" + tok;
      const html = `<div style="font-family:Arial,sans-serif;color:#18201a;max-width:560px"><div style="height:4px;background:#1d6b38"></div>
<h2 style="color:#1d6b38;margin:14px 0 10px">Redefinir PIN</h2>
<p>Olá, ${L.txt(u.nome, 40).replace(/[<>&"]/g, "")}. Recebemos um pedido para redefinir o PIN do usuário <b>${u.login}</b> no Quadro de SS.</p>
<p style="margin:18px 0"><a href="${link}" style="background:#1d6b38;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Criar novo PIN</a></p>
<p style="font-size:13px;color:#66706a">O link vale por 30 minutos e só pode ser usado uma vez. Se você não pediu, ignore este e-mail: seu PIN atual continua valendo.</p>
<p style="color:#9aa59d;font-size:11px">Aviso automático do Quadro de SS</p></div>`;
      await L.email(u.email, "Quadro de SS - redefinir PIN", html);
      await L.log({ tipo: "usuario", by: u.nome, uid: u.id, txt: "Pediu link de redefinição de PIN por e-mail" });
      return res.status(200).json(OK);
    }

    if (acao === "redefinir") { // usa o link do e-mail
      const d = L.verificar(b.token);
      const INV = "Link inválido ou expirado. Peça um novo em \"Esqueci meu PIN\".";
      if (!d || !d.rp) return res.status(400).json({ error: INV });
      if (!L.pinValido(b.pin)) return res.status(400).json({ error: "O PIN deve ter de 4 a 8 números." });
      const cur = await L.hget("usuarios", d.rp);
      if (!cur || cur.ativo === false || (cur.ver || 0) !== (d.v || 0) || marca(cur) !== d.h) return res.status(400).json({ error: INV });
      const salt = crypto.randomBytes(16).toString("hex");
      const nu = { ...cur, salt, hash: L.hashPin(b.pin, salt), ver: (cur.ver || 0) + 1, trocarPin: false }; // novo ver: link usado e sessões antigas encerradas
      await L.multi([["HSET", "usuarios", nu.id, JSON.stringify(nu)], ["HSET", "tentativas", "l:" + nu.login, JSON.stringify({ n: 0, ate: 0, em: Date.now() })]]);
      L.limparCacheUsuarios();
      await L.log({ tipo: "usuario", by: nu.nome, uid: nu.id, txt: "Redefiniu o PIN pelo link do e-mail" });
      return res.status(200).json({ token: L.assinar({ u: nu.id, v: nu.ver }), user: L.publico(nu), pode: L.PODE[nu.perfil] || [] });
    }

    if (acao === "trocar_pin") {
      const u = await L.exigir(req, res); if (!u) return;
      if (!L.confere(String(b.atual || ""), u)) return res.status(401).json({ error: "PIN atual incorreto." });
      if (!L.pinValido(b.nova)) return res.status(400).json({ error: "O novo PIN deve ter de 4 a 8 números." });
      if (String(b.nova) === String(b.atual)) return res.status(400).json({ error: "O novo PIN precisa ser diferente do atual." });
      const salt = crypto.randomBytes(16).toString("hex");
      const nu = { ...u, salt, hash: L.hashPin(b.nova, salt), ver: (u.ver || 0) + 1, trocarPin: false };
      await L.hset("usuarios", u.id, nu);
      L.limparCacheUsuarios();
      return res.status(200).json({ token: L.assinar({ u: nu.id, v: nu.ver }), user: L.publico(nu), pode: L.PODE[nu.perfil] || [] });
    }

    if (acao === "push_sub" || acao === "push_off" || acao === "push_teste") { // avisos no celular deste aparelho
      const sub = b.sub || {}, endpoint = String(sub.endpoint || b.endpoint || "");
      const c = await L.contexto(req, res, "ver", [["HGETALL", "push"]]); if (!c) return;
      const u = c.u, todosP = L.mapa(c.r[0]);
      if (acao === "push_teste") {
        const n = await L.pushPara([u.id], { t: "Teste do Quadro de SS", b: "Os avisos estão funcionando neste aparelho.", u: "/#quadro", tag: "teste" }, todosP);
        return res.status(200).json({ ok: true, enviados: n, aparelhos: ((todosP[u.id] || {}).subs || []).length });
      }
      if (!/^https:\/\/[^\s]{10,900}$/.test(endpoint)) return res.status(400).json({ error: "Aparelho inválido." });
      const esc = [];
      for (const [uid, reg] of Object.entries(todosP)) { // o mesmo aparelho só avisa a pessoa que está usando
        if (!reg || !Array.isArray(reg.subs)) continue;
        const f = reg.subs.filter(x => x.endpoint !== endpoint);
        if (uid !== u.id && f.length !== reg.subs.length) esc.push(["HSET", "push", uid, JSON.stringify({ ...reg, subs: f })]);
      }
      const meu = todosP[u.id] || { subs: [] };
      let subs = (meu.subs || []).filter(x => x.endpoint !== endpoint);
      if (acao === "push_sub") {
        const k = sub.keys || {};
        if (!/^[A-Za-z0-9_-]{80,100}$/.test(String(k.p256dh || "")) || !/^[A-Za-z0-9_-]{16,30}$/.test(String(k.auth || ""))) return res.status(400).json({ error: "Aparelho inválido." });
        subs = [...subs, { endpoint, keys: { p256dh: k.p256dh, auth: k.auth }, at: Date.now(), disp: L.aparelho(req).disp }].slice(-6);
      }
      esc.push(["HSET", "push", u.id, JSON.stringify({ subs })]);
      await L.multi(esc);
      return res.status(200).json({ ok: true, aparelhos: subs.length });
    }

    if (acao === "perfil") { // a própria pessoa atualiza celular/e-mail
      const u = await L.exigir(req, res); if (!u) return;
      const nu = { ...u, fone: L.txt(b.fone, 20).replace(/\D/g, ""), email: L.txt(b.email, 80), avisoNovidades: b.avisoNovidades !== false };
      await L.hset("usuarios", u.id, nu);
      L.limparCacheUsuarios();
      return res.status(200).json({ user: L.publico(nu) });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) { return L.erro(res, e); }
};
