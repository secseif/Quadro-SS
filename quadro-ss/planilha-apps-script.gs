/**
 * QUADRO DE SS – script da Planilha Google (versão 6)
 * Cole este código em: Planilha > Extensões > Apps Script (substitua TODO o conteúdo).
 * Use a MESMA senha abaixo na variável PLANILHA_SEGREDO do Vercel.
 * Depois: Implantar > Gerenciar implantações > lápis > Versão: Nova versão > Implantar
 * (vai pedir autorização nova para Drive e Gmail: fotos e e-mails).
 */
const SEGREDO = 'TROQUE-ESTA-SENHA';

const ST = { aos: 'Aguardando O.S.', pen: 'Pendente', and: 'Em andamento', peca: 'Aguardando peça', parada: 'Aguardando parada', terc: 'Aguardando terceiro', exec: 'Executada', nn: 'Não é mais necessária' };
const PR = { '': '', urg: 'Urgente', imp: 'Importante', nor: 'Normal', bx: 'Baixa' };
const PS = { aguardando: 'Aguardando abertura', aberta: 'SS aberta', devolvida: 'Devolvida', cancelada: 'Cancelada' };
const PERFIS = { solicitante: 'Solicitante', executante: 'Executante', responsavel: 'Responsável', gestor: 'Gestor', admin: 'Administrador' };

// Abas criadas automaticamente. Colunas A e B são do sistema (B fica oculta); as demais são só para leitura.
const ABAS = {
  ss: { nome: 'Quadro', cols: ['Chave', 'Dados (não editar)', 'Nº SS', 'Descrição', 'Solicitante', 'Setor', 'Área', 'Status', 'Prioridade', 'Prioridade oficial?', 'Votos', 'Executante', 'Serviço realizado', 'Horas', 'Peças', 'Observação', 'Atualizado por', 'Atualizado em', 'Nº O.S.'] },
  extras: { nome: 'SS novas', cols: ['Chave', 'Dados (não editar)', 'Nº SS', 'Data', 'Solicitante', 'Equipamento', 'Área', 'Descrição', 'Oficina'] },
  pedidos: { nome: 'Pedidos', cols: ['Chave', 'Dados (não editar)', 'Pedido em', 'Nome', 'Celular', 'Equipamento', 'Área', 'Local', 'Descrição', 'Oficina', 'Prioridade', 'Situação', 'Nº SS', 'Recado do responsável', 'Tratado por', 'Fotos'] },
  usuarios: { nome: 'Usuários', cols: ['Chave', 'Dados (não editar)', 'Nome', 'Login', 'Perfil', 'Setor', 'Celular', 'E-mail', 'Ativo'] },
  equip: { nome: 'Equipamentos', cols: ['Chave', 'Dados (não editar)', 'TAG', 'Nome', 'Tipo', 'Área', 'Setor', 'Observação'] },
  prev: { nome: 'Preventivas', cols: ['Chave', 'Dados (não editar)', 'Título', 'TAG', 'Setor', 'A cada (dias)', 'Próxima', 'Última', 'Ativa'] },
  coment: { nome: 'Comentários', cols: ['Chave', 'Dados (não editar)', 'Nº SS', 'Qtd.', 'Último comentário', 'Por', 'Em'] },
  config: { nome: 'Config', cols: ['Chave', 'Dados (não editar)'] },
  tentativas: { nome: 'Acessos', cols: ['Chave', 'Dados (não editar)', 'Tentativas erradas', 'Bloqueado até'] },
  historico: { nome: 'Histórico', cols: ['Quando', 'Dados (não editar)', 'Quem', 'SS', 'O que fez', 'Tipo', 'Aparelho', 'IP'] },
  push: { nome: 'Celulares (avisos)', cols: ['Chave', 'Dados (não editar)', 'Aparelhos'] },
};
const SEM_REV = { tentativas: 1, historico: 1, push: 1 };

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return saida({ error: 'Pedido inválido.' }); }
  if (req.segredo !== SEGREDO) return saida({ error: 'PLANILHA_SEGREDO diferente da senha do script.' });
  const op = req.cmd && req.cmd[0];
  const ESC = ['HSET', 'HDEL', 'LPUSH', 'UPLOAD', 'HMSET'];
  const escrita = ESC.indexOf(op) >= 0 || (op === 'MULTI' && req.cmd[1].some(c => ESC.indexOf(c[0]) >= 0));
  const lock = escrita ? LockService.getScriptLock() : null;
  if (lock) lock.waitLock(25000);
  try { return saida({ result: executar(req.cmd) }); }
  catch (err) { return saida({ error: String(err && err.message || err) }); }
  finally { if (lock) lock.releaseLock(); }
}
function doGet() { return saida({ ok: true, msg: 'Script do Quadro de SS funcionando (v6).' }); }
function saida(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function aba(chave) {
  const def = ABAS[chave] || { nome: chave, cols: ['Chave', 'Dados (não editar)'] };
  const pl = SpreadsheetApp.getActiveSpreadsheet();
  let sh = pl.getSheetByName(def.nome);
  if (!sh) {
    sh = pl.insertSheet(def.nome);
    sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols]).setFontWeight('bold').setBackground('#1d6b38').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange('A:B').setNumberFormat('@');
    sh.hideColumns(2);
  } else if (sh.getLastColumn() < def.cols.length) { // aba de versão anterior: atualiza o cabeçalho
    sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols]).setFontWeight('bold').setBackground('#1d6b38').setFontColor('#ffffff');
  }
  return sh;
}
function linhas(sh) { const n = sh.getLastRow() - 1; return n > 0 ? sh.getRange(2, 1, n, 2).getDisplayValues() : []; }
function acharLinha(sh, chave) {
  const n = sh.getLastRow() - 1;
  if (n <= 0) return 0;
  const f = sh.getRange(2, 1, n, 1).createTextFinder(chave).matchEntireCell(true).findNext();
  return f ? f.getRow() : 0;
}
function data(ms) { return ms ? new Date(Number(ms)) : ''; }
function subirRev() { const p = PropertiesService.getScriptProperties(); p.setProperty('rev', String(Number(p.getProperty('rev') || 0) + 1)); }

function legivel(chave, o) {
  if (chave === 'ss') {
    const r = o.ref || {}, f = o.fech || {};
    const votos = Object.keys(o.votos || {}).map(k => o.votos[k].n + ': ' + (PR[o.votos[k].p] || '')).join(', ');
    return [r.ss || '', r.desc || '', r.sol || '', r.of || '', o.area || r.area || '', ST[o.status] || '', PR[o.prio] || '', o.prioOf ? 'Sim' : '', votos, o.exec ? o.exec.nome : '', f.txt || '', f.horas || '', f.pecas || '', o.obs || '', o.by || '', data(o.at), o.os ? (o.os.n || 'Sim') : ''];
  }
  if (chave === 'extras') return [o.ss || '', o.data || '', o.sol || '', o.tag || '', o.area || '', o.desc || '', o.of || ''];
  if (chave === 'pedidos') return [data(o.criado), o.nome || '', o.fone || '', o.tag || '', o.area || '', o.local || '', o.desc || '', o.oficina || '', PR[o.prio] || '', PS[o.status] || o.status || '', o.ss || '', o.resp || '', o.por || '', (o.fotos || []).length || ''];
  if (chave === 'usuarios') return [o.nome || '', o.login || '', PERFIS[o.perfil] || o.perfil || '', o.setor || '', o.fone || '', o.email || '', o.ativo === false ? 'Não' : 'Sim'];
  if (chave === 'equip') return [o.tag || '', o.nome || '', o.tipo || '', o.area || '', o.setor || '', o.obs || ''];
  if (chave === 'prev') return [o.titulo || '', o.tag || '', o.setor || '', o.freq || '', o.proxima || '', o.ultima || '', o.ativo === false ? 'Não' : 'Sim'];
  if (chave === 'coment') { const it = o.itens || [], u = it[it.length - 1] || {}; return [(o.ref || {}).ss || '', it.length, u.txt || '', u.by || '', data(u.at)]; }
  if (chave === 'tentativas') return [o.n || 0, o.ate ? data(o.ate) : ''];
  if (chave === 'push') return [(o.subs || []).map(function (x) { return x.disp || 'aparelho'; }).join(', ')];
  return [];
}
function textoHist(o) {
  if (o.tipo === 'aberta') return 'SS aberta nº ' + o.ss;
  if (o.txt) return o.txt;
  if (o.voto) return o.voto === 'retirou' ? 'Retirou o voto de prioridade' : 'Votou prioridade ' + (PR[o.voto] || o.voto);
  if (o.oficial) return o.oficial === 'removida' ? 'Removeu a prioridade oficial' : 'Definiu prioridade oficial ' + (PR[o.oficial] || o.oficial);
  if (o.status) return 'Status: ' + (ST[o.status] || o.status);
  if (o.obs) return 'Observação: ' + o.obs;
  return '';
}
function pastaFotos() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('pasta');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder('Quadro de SS - Fotos');
  p.setProperty('pasta', f.getId());
  return f;
}

function pastaBackup() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('pastaBackup');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder('Quadro de SS - Backups');
  p.setProperty('pastaBackup', f.getId());
  return f;
}

function executar(cmd) {
  const op = cmd[0], chave = cmd[1];
  if (op === 'REV') return PropertiesService.getScriptProperties().getProperty('rev') || '0';
  if (op === 'MULTI') return chave.map(c => { try { return executar(c); } catch (e) { return { erro: String(e && e.message || e) }; } });
  if (op === 'SNAP') { // [SNAP, {rev, uid, keys}] -> versão + usuário + dados (só se mudou)
    const a = chave, rev = PropertiesService.getScriptProperties().getProperty('rev') || '0';
    const out = { rev: rev, user: a.uid ? executar(['HGET', 'usuarios', a.uid]) : null };
    if (String(a.rev) !== rev) out.dados = executar(['MGETALL', a.keys]);
    return out;
  }
  if (op === 'HMSET') { // [HMSET, chave, [[k, json], ...]] grava vários de uma vez (só novos ou atualiza)
    const sh = aba(chave), n = sh.getLastRow() - 1;
    const idx = {}; if (n > 0) sh.getRange(2, 1, n, 1).getDisplayValues().forEach((r, i) => { idx[r[0]] = i + 2; });
    const novos = [];
    cmd[2].forEach(p => {
      let o = {}; try { o = JSON.parse(p[1]); } catch (e) {}
      const linha = [p[0], p[1]].concat(legivel(chave, o));
      if (idx[p[0]]) sh.getRange(idx[p[0]], 1, 1, linha.length).setValues([linha]); else novos.push(linha);
    });
    if (novos.length) {
      const w = Math.max.apply(null, novos.map(l => l.length));
      novos.forEach(l => { while (l.length < w) l.push(''); });
      const r0 = sh.getLastRow() + 1;
      sh.getRange(r0, 1, novos.length, 2).setNumberFormat('@');
      sh.getRange(r0, 1, novos.length, w).setValues(novos);
    }
    if (!SEM_REV[chave]) subirRev();
    return novos.length;
  }
  if (op === 'HGETALL') { const out = []; linhas(aba(chave)).forEach(l => { if (l[0]) out.push(l[0], l[1]); }); return out; }
  if (op === 'MGETALL') {
    const res = {};
    chave.forEach(k => { const out = []; linhas(aba(k)).forEach(l => { if (l[0]) out.push(l[0], l[1]); }); res[k] = out; });
    return res;
  }
  if (op === 'HGET') { const sh = aba(chave), r = acharLinha(sh, cmd[2]); return r ? sh.getRange(r, 2).getDisplayValue() : null; }
  if (op === 'HSET') {
    const sh = aba(chave), k = cmd[2], json = cmd[3];
    if (json.length > 49000) throw new Error('Registro grande demais para a planilha.');
    let o = {}; try { o = JSON.parse(json); } catch (e) {}
    const linha = [k, json].concat(legivel(chave, o));
    const r = acharLinha(sh, k);
    if (r) sh.getRange(r, 1, 1, linha.length).setValues([linha]);
    else { sh.appendRow(linha); sh.getRange(sh.getLastRow(), 1, 1, 2).setNumberFormat('@'); }
    if (!SEM_REV[chave]) subirRev();
    return 1;
  }
  if (op === 'HDEL') { const sh = aba(chave), r = acharLinha(sh, cmd[2]); if (r) sh.deleteRow(r); subirRev(); return r ? 1 : 0; }
  if (op === 'LPUSH') {
    const sh = aba(chave);
    let o = {}; try { o = JSON.parse(cmd[2]); } catch (e) {}
    sh.appendRow([data(o.at || Date.now()), cmd[2], o.by || '', o.ss || o.id || '', textoHist(o), o.tipo || (o.id ? 'ss' : ''), o.disp || '', o.ip || '']);
    return sh.getLastRow() - 1;
  }
  if (op === 'LRANGE') {
    const sh = aba(chave), total = sh.getLastRow() - 1;
    if (total <= 0) return [];
    const qtd = Math.min(total, Number(cmd[3]) + 1 || total);
    return sh.getRange(sh.getLastRow() - qtd + 1, 2, qtd, 1).getDisplayValues().map(v => v[0]).reverse();
  }
  if (op === 'UPLOAD') { // [UPLOAD, nome, mime, base64]
    const mime = cmd[2];
    if (['image/jpeg', 'image/png', 'image/webp'].indexOf(mime) < 0) throw new Error('Tipo de imagem não permitido.');
    const blob = Utilities.newBlob(Utilities.base64Decode(cmd[3]), mime, String(cmd[1]).slice(0, 120));
    return pastaFotos().createFile(blob).getId();
  }
  if (op === 'FOTO') { // só entrega arquivos que estão na pasta de fotos do sistema
    const pasta = pastaFotos(), f = DriveApp.getFileById(cmd[1]);
    const pais = f.getParents(); let ok = false;
    while (pais.hasNext()) if (pais.next().getId() === pasta.getId()) ok = true;
    if (!ok) throw new Error('Foto não encontrada.');
    const b = f.getBlob();
    return { mime: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) };
  }
  if (op === 'EMAIL') { // [EMAIL, {to, assunto, html, pdf, nomePdf}]
    const m = chave, anexos = [];
    if (m.pdf) anexos.push(Utilities.newBlob(m.html, 'text/html', 'r.html').getAs('application/pdf').setName(m.nomePdf || 'relatorio.pdf'));
    MailApp.sendEmail({ to: m.to, subject: m.assunto, htmlBody: m.html, attachments: anexos, name: 'Quadro de SS' });
    return 'OK';
  }
  if (op === 'BACKUP') { // [BACKUP, {manter}] copia a planilha inteira para a pasta de backups e apaga as mais antigas
    const pl = SpreadsheetApp.getActiveSpreadsheet(), pasta = pastaBackup();
    const nome = 'Quadro de SS - backup ' + Utilities.formatDate(new Date(), 'America/Cuiaba', 'yyyy-MM-dd HH-mm');
    const copia = DriveApp.getFileById(pl.getId()).makeCopy(nome, pasta);
    const lista = [], it = pasta.getFiles();
    while (it.hasNext()) { const f = it.next(); lista.push({ f: f, t: f.getDateCreated().getTime() }); }
    lista.sort(function (a, b) { return b.t - a.t; });
    const manter = Math.max(2, Math.min(52, Number(chave && chave.manter) || 8));
    lista.slice(manter).forEach(function (x) { x.f.setTrashed(true); });
    return { nome: nome, url: copia.getUrl(), pasta: pasta.getUrl(), total: Math.min(lista.length, manter) };
  }
  throw new Error('Comando desconhecido: ' + op);
}

// Rode esta função uma vez pelo editor (botão Executar) para autorizar Drive e Gmail.
function autorizar() { pastaFotos(); pastaBackup(); MailApp.getRemainingDailyQuota(); Logger.log('Autorizado. Pasta de fotos: ' + pastaFotos().getUrl()); }
