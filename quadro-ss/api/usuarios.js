// Cadastro de usuários (somente administrador). PIN nunca sai do servidor.
const L = require("./_lib");
const crypto = require("crypto");

module.exports = async function handler(req, res) {
  L.cabecalhos(res);
  if (L.semBanco(res)) return;
  try {
    if (req.method === "GET") {
      const u = await L.exigir(req, res, "ver"); if (!u) return;
      if ((req.query || {}).log) { // registro de quem fez o quê (só administrador)
        if (!L.pode(u, "usuarios")) return res.status(403).json({ error: "Somente o administrador." });
        const n = Math.min(5000, Math.max(50, Number(req.query.n) || 1500));
        return res.status(200).json({ itens: await L.historico(n - 1) });
      }
      const lista = Object.values(await L.usuarios(true)).map(L.publico).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
      // quem não é admin só recebe o básico (para designar executante e mostrar nomes)
      if (!L.pode(u, "usuarios")) return res.status(200).json({ usuarios: lista.filter(x => x.ativo).map(x => ({ id: x.id, nome: x.nome, perfil: x.perfil, setor: x.setor })) });
      return res.status(200).json({ usuarios: lista, perfis: L.PERFIS });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido." });
    const adm = await L.exigir(req, res, "usuarios"); if (!adm) return;
    const b = L.body(req);
    const acao = String(b.acao || "");
    const todos = await L.usuarios(true);

    if (acao === "salvar") {
      const novo = !b.id;
      const cur = novo ? null : todos[String(b.id)];
      if (!novo && !cur) return res.status(404).json({ error: "Usuário não encontrado." });
      const nome = L.txt(b.nome, 40), login = L.txt(b.login, 30).toLowerCase(), perfil = String(b.perfil || "");
      if (!nome) return res.status(400).json({ error: "Informe o nome." });
      if (!/^[a-z0-9._-]{3,30}$/.test(login)) return res.status(400).json({ error: "Login: 3 a 30 letras minúsculas, números, ponto, hífen ou _." });
      if (!L.PERFIS[perfil]) return res.status(400).json({ error: "Perfil inválido." });
      if (Object.values(todos).some(x => x.login === login && x.id !== (cur && cur.id))) return res.status(400).json({ error: "Esse login já existe." });
      if (cur && cur.id === adm.id && perfil !== "admin") return res.status(400).json({ error: "Você não pode tirar o seu próprio perfil de administrador." });
      const base = { nome, login, perfil, setor: L.txt(b.setor, 40), fone: L.txt(b.fone, 20).replace(/\D/g, ""), email: L.txt(b.email, 80), ativo: b.ativo !== false };
      let u;
      if (novo) {
        if (!L.pinValido(b.pin)) return res.status(400).json({ error: "PIN inicial: 4 a 8 números." });
        const salt = crypto.randomBytes(16).toString("hex");
        u = { id: L.rid(), ...base, salt, hash: L.hashPin(b.pin, salt), ver: 1, trocarPin: true, criado: Date.now() };
      } else {
        u = { ...cur, ...base };
        if (cur.id === adm.id) u.ativo = true;
        if (!u.ativo || u.perfil !== cur.perfil) u.ver = (cur.ver || 0) + 1; // derruba sessões
      }
      await L.hset("usuarios", u.id, u);
      L.limparCacheUsuarios();
      await L.log({ tipo: "usuario", by: adm.nome, uid: adm.id, txt: (novo ? "Criou" : "Alterou") + " usuário " + login + " (" + L.PERFIS[perfil] + (u.ativo ? "" : ", inativo") + ")" });
      return res.status(200).json({ usuario: L.publico(u) });
    }
    if (acao === "reset_pin") {
      const cur = todos[String(b.id)];
      if (!cur) return res.status(404).json({ error: "Usuário não encontrado." });
      if (!L.pinValido(b.pin)) return res.status(400).json({ error: "PIN: 4 a 8 números." });
      const salt = crypto.randomBytes(16).toString("hex");
      const u = { ...cur, salt, hash: L.hashPin(b.pin, salt), ver: (cur.ver || 0) + 1, trocarPin: cur.id !== adm.id };
      await L.hset("usuarios", u.id, u);
      await L.hset("tentativas", "l:" + u.login, { n: 0, ate: 0, em: Date.now() });
      L.limparCacheUsuarios();
      await L.log({ tipo: "usuario", by: adm.nome, uid: adm.id, txt: "Redefiniu o PIN de " + u.login });
      return res.status(200).json({ usuario: L.publico(u) });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) { return L.erro(res, e); }
};
