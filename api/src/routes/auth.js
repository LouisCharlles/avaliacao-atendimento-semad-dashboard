import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { pool, query } from '../db.js';
import { emitirToken, exigirSessao, lerToken, limparCookie, nomeCookie, opcoesCookie } from '../middleware/auth.js';
import { criarSessao, encerrarSessao, encerrarSessoesDoUsuario } from '../services/sessoes.js';
import { PERFIS } from '../domain.js';

export const authRouter = Router();

// Hash fictício para igualar o tempo de resposta quando o usuário não existe.
const HASH_FALSO = bcrypt.hashSync('usuario-inexistente', 10);

const limiteLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { erro: 'Muitas tentativas de login. Aguarde 15 minutos e tente novamente.' },
});

// Troca da própria senha com a sessão aberta: limita por conta (não por IP), para que uma sessão
// esquecida aberta não sirva para adivinhar a senha atual. Só conta senha atual errada; erros de
// preenchimento (nova senha curta, confirmação, etc.) não gastam tentativas.
const limiteMinhaSenha = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => !res.locals.senhaAtualErrada,
  keyGenerator: (req) => `usuario:${req.usuario.id}`,
  message: { erro: 'Muitas tentativas com a senha atual errada. Aguarde 15 minutos e tente novamente.' },
});

const loginSchema = z.object({
  usuario: z.string().trim().min(1).max(50),
  senha: z.string().min(1).max(200),
});

// bcrypt considera só os primeiros 72 bytes da senha; acima disso o resto seria ignorado em silêncio.
export const novaSenhaSchema = z
  .string()
  .min(6, 'A nova senha deve ter pelo menos 6 caracteres.')
  .refine((s) => Buffer.byteLength(s, 'utf8') <= 72, 'A nova senha deve ter no máximo 72 caracteres.');

const trocarSenhaSchema = z.object({
  usuario: z.string().trim().min(1).max(50),
  senhaAtual: z.string().min(1).max(200),
  novaSenha: novaSenhaSchema,
});

const minhaSenhaSchema = z.object({
  senhaAtual: z.string().min(1).max(200),
  novaSenha: novaSenhaSchema,
});

function publico(u) {
  return { usuario: u.usuario, nome: u.nome, perfil: u.perfil, perfilRotulo: PERFIS[u.perfil] };
}

authRouter.post('/login', limiteLogin, async (req, res, next) => {
  try {
    const dados = loginSchema.safeParse(req.body);
    if (!dados.success) return res.status(400).json({ erro: 'Informe usuário e senha.' });
    const { usuario, senha } = dados.data;

    const { rows } = await query(
      'SELECT id, usuario, nome, perfil, senha_hash, sessao_versao FROM usuarios WHERE usuario = $1 AND ativo',
      [usuario.toLowerCase()],
    );
    const u = rows[0];
    const ok = await bcrypt.compare(senha, u?.senha_hash ?? HASH_FALSO);

    await query('INSERT INTO auditoria_login (usuario, sucesso, ip) VALUES ($1, $2, $3)', [
      usuario.slice(0, 50),
      Boolean(u && ok),
      req.ip,
    ]);

    if (!u || !ok) return res.status(401).json({ erro: 'Usuário ou senha inválidos.' });

    await query('UPDATE usuarios SET ultimo_login_em = now() WHERE id = $1', [u.id]);
    const sessaoId = await criarSessao(u.id, req);
    res.cookie(nomeCookie(req), emitirToken(u, sessaoId), opcoesCookie(req));
    return res.json({ usuario: publico(u) });
  } catch (err) {
    return next(err);
  }
});

// Troca de senha feita pela tela de login: exige usuário + senha atual.
// Usa o mesmo limitador do login (contador compartilhado por IP), para não dobrar as tentativas
// de adivinhar a senha, e registra a verificação na auditoria como uma tentativa de autenticação.
authRouter.post('/trocar-senha', limiteLogin, async (req, res, next) => {
  try {
    const dados = trocarSenhaSchema.safeParse(req.body);
    if (!dados.success) {
      const problemaNova = dados.error.issues.find((i) => i.path[0] === 'novaSenha');
      return res.status(400).json({ erro: problemaNova?.message ?? 'Preencha todos os campos.' });
    }
    const { usuario, senhaAtual, novaSenha } = dados.data;

    const { rows } = await query('SELECT id, senha_hash FROM usuarios WHERE usuario = $1 AND ativo', [
      usuario.toLowerCase(),
    ]);
    const u = rows[0];
    const ok = await bcrypt.compare(senhaAtual, u?.senha_hash ?? HASH_FALSO);

    await query('INSERT INTO auditoria_login (usuario, sucesso, ip) VALUES ($1, $2, $3)', [
      usuario.slice(0, 50),
      Boolean(u && ok),
      req.ip,
    ]);

    if (!u || !ok) return res.status(401).json({ erro: 'Usuário ou senha atual inválidos.' });
    if (novaSenha === senhaAtual) {
      return res.status(400).json({ erro: 'A nova senha deve ser diferente da senha atual.' });
    }

    const hash = await bcrypt.hash(novaSenha, config.bcryptCusto);
    // Senha nova e encerramento das sessões abertas com a senha antiga, juntos (transação).
    const cliente = await pool.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query('UPDATE usuarios SET senha_hash = $1, sessao_versao = sessao_versao + 1 WHERE id = $2', [
        hash,
        u.id,
      ]);
      await encerrarSessoesDoUsuario(u.id, cliente);
      await cliente.query('COMMIT');
    } catch (err) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      cliente.release();
    }
    limparCookie(req, res);
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

// Troca da própria senha por quem já está logado. Exige a senha atual. A sessão em uso continua
// aberta (recebe um cookie novo); as outras sessões da conta são encerradas, como na troca pelo login.
// Erros respondem 400/429, nunca 401: no painel, 401 significa "sessão encerrada" e faria logout.
authRouter.post('/minha-senha', exigirSessao, limiteMinhaSenha, async (req, res, next) => {
  try {
    const dados = minhaSenhaSchema.safeParse(req.body);
    if (!dados.success) {
      const problemaNova = dados.error.issues.find((i) => i.path[0] === 'novaSenha');
      return res.status(400).json({ erro: problemaNova?.message ?? 'Preencha todos os campos.' });
    }
    const { senhaAtual, novaSenha } = dados.data;

    const { rows } = await query('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
    const ok = await bcrypt.compare(senhaAtual, rows[0]?.senha_hash ?? HASH_FALSO);
    if (!ok) {
      res.locals.senhaAtualErrada = true;
      await query('INSERT INTO auditoria_login (usuario, sucesso, ip) VALUES ($1, false, $2)', [
        req.usuario.usuario,
        req.ip,
      ]);
      return res.status(400).json({ erro: 'A senha atual está incorreta.', campo: 'senhaAtual' });
    }
    if (novaSenha === senhaAtual) {
      return res.status(400).json({ erro: 'A nova senha deve ser diferente da senha atual.' });
    }

    const hash = await bcrypt.hash(novaSenha, config.bcryptCusto);
    const cliente = await pool.connect();
    let atualizado;
    try {
      await cliente.query('BEGIN');
      ({
        rows: [atualizado],
      } = await cliente.query(
        `UPDATE usuarios SET senha_hash = $1, sessao_versao = sessao_versao + 1 WHERE id = $2
         RETURNING id, usuario, nome, perfil, sessao_versao`,
        [hash, req.usuario.id],
      ));
      await cliente.query(
        `UPDATE sessoes SET encerrada_em = now(), motivo = 'revogada'
          WHERE usuario_id = $1 AND encerrada_em IS NULL AND id <> $2`,
        [req.usuario.id, req.sessaoId],
      );
      await cliente.query(
        'INSERT INTO auditoria_usuarios (ator, acao, alvo, detalhes, ip) VALUES ($1, $2, $3, NULL, $4)',
        [req.usuario.usuario, 'trocar_propria_senha', req.usuario.usuario, req.ip],
      );
      await cliente.query('COMMIT');
    } catch (err) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      cliente.release();
    }
    // Novo cookie com a versão de sessão atualizada: sem ele, a própria sessão seria revogada.
    // O prazo máximo continua contado do login (iniciada_em, conferido no banco).
    res.cookie(nomeCookie(req), emitirToken(atualizado, req.sessaoId), opcoesCookie(req));
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

// Encerra a sessão. O painel envia motivo "aba_fechada" quando é aberto numa aba nova sem
// nenhuma outra aba do painel aberta: a sessão anterior terminou quando a última aba fechou.
authRouter.post('/logout', async (req, res, next) => {
  try {
    const payload = lerToken(req);
    if (typeof payload?.sid === 'string') {
      const motivo = req.body?.motivo === 'aba_fechada' ? 'aba_fechada' : 'logout';
      await encerrarSessao(payload.sid, motivo).catch((err) => {
        // sid malformado (token antigo): não há sessão para encerrar.
        if (err.code !== '22P02') throw err;
      });
    }
    limparCookie(req, res);
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

// Sinal periódico da aba aberta. Com "X-Sinal: passivo" mantém a sessão viva sem contar como
// atividade do usuário; sem o cabeçalho (ou "ativo") registra também a atividade.
authRouter.post('/sinal', exigirSessao, (req, res) => {
  res.status(204).end();
});

authRouter.get('/me', exigirSessao, (req, res) => {
  res.json({ usuario: publico(req.usuario) });
});
