import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';

export const COOKIE_SESSAO = 'semad_sessao';

export function emitirToken(usuario) {
  return jwt.sign(
    {
      sub: String(usuario.id),
      usuario: usuario.usuario,
      nome: usuario.nome,
      perfil: usuario.perfil,
      sv: usuario.sessao_versao ?? 0,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiracao, issuer: 'semad-avaliacao' },
  );
}

export function opcoesCookie() {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: '/',
    maxAge: 8 * 60 * 60 * 1000,
  };
}

function sessaoInvalida(res, mensagem) {
  res.clearCookie(COOKIE_SESSAO, { path: '/' });
  return res.status(401).json({ erro: mensagem });
}

/**
 * Exige sessão válida. Além da assinatura do token, confere no banco se a conta continua ativa
 * e se a sessão não foi revogada (troca de senha, de perfil ou desativação), e usa o perfil atual
 * do banco, não o gravado no token.
 */
export async function exigirSessao(req, res, next) {
  const token = req.cookies?.[COOKIE_SESSAO];
  if (!token) return res.status(401).json({ erro: 'Sessão não encontrada. Faça login.' });
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { issuer: 'semad-avaliacao' });
  } catch {
    return sessaoInvalida(res, 'Sessão expirada. Faça login novamente.');
  }
  try {
    const { rows } = await query(
      'SELECT id, usuario, nome, perfil, sessao_versao FROM usuarios WHERE id = $1 AND ativo',
      [Number(payload.sub)],
    );
    const u = rows[0];
    // Tokens emitidos antes desta versão não têm "sv": valem como versão 0.
    if (!u || u.sessao_versao !== (payload.sv ?? 0)) {
      return sessaoInvalida(res, 'Sessão encerrada. Faça login novamente.');
    }
    req.usuario = { id: u.id, usuario: u.usuario, nome: u.nome, perfil: u.perfil };
    return next();
  } catch (err) {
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
