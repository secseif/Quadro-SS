// Login por usuário + PIN, primeiro acesso do administrador e troca de PIN.
const L = require("./_lib");
const crypto = require("crypto");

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
      if (!u || u.ativo === false || !L.confere(pin, u)) {
        const n = (tent.ate && tent.ate <= Date.now() ? 0 : tent.n) + 1;
        await L.hset("tentativas", k, { n, ate: n >= 5 ? Date.now() + 15 * 60e3 : 0, em: Date.now() });
        return res.status(401).json({ error: n >= 5 ? "Usuário bloqueado por 15 minutos após 5 tentativas erradas." : "Usuário ou PIN incorretos." });
      }
      if (tent.n) await L.hset("tentativas", k, { n: 0, ate: 0, em: Date.now() });
      return res.status(200).json({ token: L.assinar({ u: u.id, v: u.ver || 0 }), user: L.publico(u), pode: L.PODE[u.perfil] || [] });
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

    if (acao === "perfil") { // a própria pessoa atualiza celular/e-mail
      const u = await L.exigir(req, res); if (!u) return;
      const nu = { ...u, fone: L.txt(b.fone, 20).replace(/\D/g, ""), email: L.txt(b.email, 80) };
      await L.hset("usuarios", u.id, nu);
      L.limparCacheUsuarios();
      return res.status(200).json({ user: L.publico(nu) });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) { return L.erro(res, e); }
};
