import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { encerrarSessao, encerrarVencidas, marcarFalhaBanco, registrarSinal } from '../services/sessoes.js';

// Cookies não separam porta nem esquema: sem nomes distintos, http://IP:8080 e https://IP (proxy)
// dividiriam a mesma sessão, embora as abas de um não enxerguem as do outro (localStorage,
// BroadcastChannel e Web Locks são por origem). Cada esquema tem o seu cookie.
const COOKIE_HTTP = 'semad_sessao';
const COOKIE_HTTPS = 'semad_sessao_https';

export function nomeCookie(req) {
  return req.secure ? COOKIE_HTTPS : COOKIE_HTTP;
}

export function limparCookie(req, res) {
  res.clearCookie(nomeCookie(req), { path: '/' });
}

export function emitirToken(usuario, sessaoId) {
  return jwt.sign(
    {
      sub: String(usuario.id),
      sid: sessaoId,
      usuario: usuario.usuario,
      nome: usuario.nome,
      perfil: usuario.perfil,
      sv: usuario.sessao_versao ?? 0,
    },
    config.jwtSecret,
    { expiresIn: config.sessaoMaximaS, issuer: 'semad-avaliacao' },
  );
}

export function opcoesCookie(req) {
  return {
    httpOnly: true,
    secure: config.cookieSecure || req.secure,
    sameSite: 'strict',
    path: '/',
    // Sem maxAge: cookie de sessão, descartado quando o navegador é fechado. O fim da sessão
    // ao fechar a aba é tratado pelo painel (sinal periódico) e pela tabela de sessões.
  };
}

function sessaoInvalida(req, res, mensagem) {
  limparCookie(req, res);
  return res.status(401).json({ erro: mensagem });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MENSAGEM_ENCERRADA = {
  inatividade: 'Sessão encerrada por inatividade. Faça login novamente.',
  expirada: 'Sessão expirada. Faça login novamente.',
};

/** Lê o token do cookie sem exigir que a sessão ainda seja válida (usado no logout). */
export function lerToken(req) {
  const token = req.cookies?.[nomeCookie(req)];
  if (!token) return null;
  try {
    return jwt.verify(token, config.jwtSecret, { issuer: 'semad-avaliacao', ignoreExpiration: true });
  } catch {
    return null;
  }
}

/**
 * Exige sessão válida. Além da assinatura do token, confere no banco se a sessão continua aberta
 * (não houve logout, aba fechada, inatividade nem expiração), se a conta continua ativa e se a
 * sessão não foi revogada (troca de senha, de perfil ou desativação). Usa o perfil atual do banco.
 *
 * Toda requisição conta como atividade do usuário, exceto as marcadas com "X-Sinal: passivo"
 * (sinal periódico da aba sem interação e atualização automática do painel).
 */
export async function exigirSessao(req, res, next) {
  const token = req.cookies?.[nomeCookie(req)];
  if (!token) return res.status(401).json({ erro: 'Sessão não encontrada. Faça login.' });
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { issuer: 'semad-avaliacao' });
  } catch (err) {
    // Token vencido: registra o fim da sessão (normalmente a varredura já o fez).
    const antigo = err.name === 'TokenExpiredError' ? lerToken(req) : null;
    if (typeof antigo?.sid === 'string' && UUID.test(antigo.sid)) {
      await encerrarSessao(antigo.sid, 'expirada').catch(() => undefined);
    }
    return sessaoInvalida(req, res, 'Sessão expirada. Faça login novamente.');
  }
  // Tokens emitidos antes do controle de sessões não têm "sid": exigem novo login.
  if (typeof payload.sid !== 'string' || !UUID.test(payload.sid)) {
    return sessaoInvalida(req, res, 'Sessão encerrada. Faça login novamente.');
  }
  try {
    // Registra primeiro o sinal/atividade desta requisição e só então confere os prazos.
    await registrarSinal(payload.sid, req.get('x-sinal') !== 'passivo');
    await encerrarVencidas(payload.sid);
    const { rows } = await query(
      `SELECT u.id, u.usuario, u.nome, u.perfil, u.ativo, u.sessao_versao, s.encerrada_em, s.motivo
         FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
        WHERE s.id = $1`,
      [payload.sid],
    );
    const u = rows[0];
    if (!u || String(u.id) !== payload.sub) {
      return sessaoInvalida(req, res, 'Sessão encerrada. Faça login novamente.');
    }
    if (u.encerrada_em) {
      return sessaoInvalida(req, res, MENSAGEM_ENCERRADA[u.motivo] ?? 'Sessão encerrada. Faça login novamente.');
    }
    if (!u.ativo || u.sessao_versao !== (payload.sv ?? 0)) {
      await encerrarSessao(payload.sid, 'revogada');
      return sessaoInvalida(req, res, 'Sessão encerrada. Faça login novamente.');
    }
    req.sessaoId = payload.sid;
    req.usuario = { id: u.id, usuario: u.usuario, nome: u.nome, perfil: u.perfil };
    return next();
  } catch (err) {
    marcarFalhaBanco();
    return next(err);
  }
}

/** Exige o perfil administrador. Use depois de exigirSessao. */
export function exigirAdmin(req, res, next) {
  if (req.usuario?.perfil !== 'administrador') {
    return res.status(403).json({ erro: 'Acesso restrito ao administrador.' });
  }
  return next();
}

/** Valida a chave do totem enviada no cabeçalho X-Totem-Key (comparação em tempo constante). */
export function exigirChaveTotem(req, res, next) {
  const recebida = Buffer.from(String(req.get('x-totem-key') ?? ''));
  const esperada = Buffer.from(config.totemApiKey);
  if (recebida.length !== esperada.length || !crypto.timingSafeEqual(recebida, esperada)) {
    return res.status(401).json({ erro: 'Totem não autorizado.' });
  }
  return next();
}
