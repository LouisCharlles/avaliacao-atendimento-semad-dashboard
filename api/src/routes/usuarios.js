// Gestão de contas do painel. Acesso exclusivo do perfil administrador.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config.js';
import { pool, query } from '../db.js';
import { exigirAdmin, exigirSessao } from '../middleware/auth.js';
import { PERFIS } from '../domain.js';
import { novaSenhaSchema } from './auth.js';
import { encerrarSessoesDoUsuario, encerrarVencidas } from '../services/sessoes.js';

export const usuariosRouter = Router();

usuariosRouter.use(exigirSessao, exigirAdmin);

const perfilSchema = z.enum(Object.keys(PERFIS), { error: 'Perfil inválido.' });
const nomeSchema = z.string().trim().min(2, 'Informe o nome (mínimo de 2 caracteres).').max(120);

const criarSchema = z.object({
  usuario: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,50}$/, 'O usuário deve ter de 3 a 50 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.'),
  nome: nomeSchema,
  perfil: perfilSchema,
  senha: novaSenhaSchema,
});

const editarSchema = z
  .object({ nome: nomeSchema.optional(), perfil: perfilSchema.optional(), ativo: z.boolean().optional() })
  .refine((d) => Object.keys(d).length > 0, 'Nada para alterar.');

const senhaSchema = z.object({ senha: novaSenhaSchema });

const idSchema = z.coerce.number().int().positive();

function primeiroErro(resultado, padrao = 'Dados inválidos.') {
  return resultado.error.issues[0]?.message ?? padrao;
}

function publico(u) {
  return {
    id: u.id,
    usuario: u.usuario,
    nome: u.nome,
    perfil: u.perfil,
    perfilRotulo: PERFIS[u.perfil] ?? u.perfil,
    ativo: u.ativo,
    criadoEm: u.criado_em,
    ultimoLoginEm: u.ultimo_login_em,
    sessoes: u.sessoes_30d === undefined ? undefined : {
      quantidade: u.sessoes_30d,
      usoMedioSegundos: u.uso_medio_s === null ? null : Math.round(Number(u.uso_medio_s)),
      online: Boolean(u.online),
    },
  };
}

const COLUNAS = 'id, usuario, nome, perfil, ativo, criado_em, ultimo_login_em';

class ErroHttp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

/** Executa fn numa transação; um ErroHttp lançado vira a resposta com o status dele. */
async function emTransacao(res, next, fn) {
  let cliente;
  try {
    cliente = await pool.connect();
    await cliente.query('BEGIN');
    const resultado = await fn(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (err) {
    await cliente?.query('ROLLBACK').catch(() => undefined);
    if (err instanceof ErroHttp) res.status(err.status).json({ erro: err.message });
    else next(err);
    return undefined;
  } finally {
    cliente?.release();
  }
}

function auditar(cliente, req, acao, alvo, detalhes = null) {
  return cliente.query(
    'INSERT INTO auditoria_usuarios (ator, acao, alvo, detalhes, ip) VALUES ($1, $2, $3, $4, $5)',
    [req.usuario.usuario, acao, alvo, detalhes, req.ip],
  );
}

// Tempo de uso de uma sessão encerrada: do login até a última interação do usuário.
const USO = 'extract(epoch FROM s.ultima_atividade_em - s.iniciada_em)';
const JANELA = "s.iniciada_em >= now() - interval '30 days'";

// Lista todas as contas (ativas primeiro), com as estatísticas de sessão dos últimos 30 dias.
usuariosRouter.get('/', async (req, res, next) => {
  try {
    await encerrarVencidas();
    const { rows } = await query(
      `SELECT u.id, u.usuario, u.nome, u.perfil, u.ativo, u.criado_em, u.ultimo_login_em,
              st.sessoes_30d, st.uso_medio_s, st.online
         FROM usuarios u
         LEFT JOIN LATERAL (
           SELECT count(*) FILTER (WHERE s.encerrada_em IS NOT NULL AND ${JANELA})::int AS sessoes_30d,
                  avg(${USO}) FILTER (WHERE s.encerrada_em IS NOT NULL AND ${JANELA}) AS uso_medio_s,
                  bool_or(s.encerrada_em IS NULL) AS online
             FROM sessoes s WHERE s.usuario_id = u.id
         ) st ON true
        ORDER BY u.ativo DESC, u.usuario`,
    );
    const resumo = (
      await query(
        `SELECT count(*)::int AS quantidade, avg(${USO}) AS uso_medio_s
           FROM sessoes s WHERE s.encerrada_em IS NOT NULL AND ${JANELA}`,
      )
    ).rows[0];
    res.json({
      usuarios: rows.map(publico),
      perfis: PERFIS,
      resumoSessoes: {
        quantidade: resumo.quantidade,
        usoMedioSegundos: resumo.uso_medio_s === null ? null : Math.round(Number(resumo.uso_medio_s)),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Cria uma conta.
usuariosRouter.post('/', async (req, res, next) => {
  const dados = criarSchema.safeParse(req.body);
  if (!dados.success) return res.status(400).json({ erro: primeiroErro(dados) });
  const { usuario, nome, perfil, senha } = dados.data;
  const criado = await emTransacao(res, next, async (cliente) => {
    const hash = await bcrypt.hash(senha, config.bcryptCusto);
    const { rows } = await cliente.query(
      `INSERT INTO usuarios (usuario, nome, perfil, senha_hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (usuario) DO NOTHING RETURNING ${COLUNAS}`,
      [usuario, nome, perfil, hash],
    );
    if (!rows[0]) throw new ErroHttp(409, `O usuário "${usuario}" já existe.`);
    await auditar(cliente, req, 'criar', usuario, { nome, perfil });
    return rows[0];
  });
  if (criado) res.status(201).json({ usuario: publico(criado) });
});

// Edita nome, perfil e/ou situação (ativo).
usuariosRouter.patch('/:id', async (req, res, next) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ erro: 'Identificador inválido.' });
  const dados = editarSchema.safeParse(req.body);
  if (!dados.success) return res.status(400).json({ erro: primeiroErro(dados) });
  const mudancas = dados.data;

  const proprio = id.data === req.usuario.id;
  if (proprio && (mudancas.perfil !== undefined || mudancas.ativo !== undefined)) {
    return res
      .status(400)
      .json({ erro: 'Você não pode alterar o próprio perfil nem desativar a própria conta.' });
  }

  const editado = await emTransacao(res, next, async (cliente) => {
    // Trava os administradores ativos: duas edições simultâneas não podem remover o último.
    await cliente.query("SELECT id FROM usuarios WHERE perfil = 'administrador' AND ativo FOR UPDATE");
    const atual = (await cliente.query(`SELECT ${COLUNAS} FROM usuarios WHERE id = $1 FOR UPDATE`, [id.data]))
      .rows[0];
    if (!atual) throw new ErroHttp(404, 'Usuário não encontrado.');

    const novo = { nome: atual.nome, perfil: atual.perfil, ativo: atual.ativo, ...mudancas };
    const deixaDeSerAdminAtivo =
      atual.perfil === 'administrador' && atual.ativo && (novo.perfil !== 'administrador' || !novo.ativo);
    if (deixaDeSerAdminAtivo) {
      const { rows } = await cliente.query(
        "SELECT count(*)::int AS n FROM usuarios WHERE perfil = 'administrador' AND ativo AND id <> $1",
        [atual.id],
      );
      if (rows[0].n === 0) throw new ErroHttp(400, 'Não é possível remover o último administrador ativo.');
    }

    // Mudança de perfil ou de situação encerra as sessões abertas da conta.
    const revoga = novo.perfil !== atual.perfil || novo.ativo !== atual.ativo;
    const { rows } = await cliente.query(
      `UPDATE usuarios SET nome = $1, perfil = $2, ativo = $3,
         sessao_versao = sessao_versao + $4
       WHERE id = $5 RETURNING ${COLUNAS}`,
      [novo.nome, novo.perfil, novo.ativo, revoga ? 1 : 0, atual.id],
    );
    if (revoga) await encerrarSessoesDoUsuario(atual.id, cliente);

    const detalhes = {};
    for (const campo of ['nome', 'perfil', 'ativo']) {
      if (novo[campo] !== atual[campo]) detalhes[campo] = { de: atual[campo], para: novo[campo] };
    }
    if (Object.keys(detalhes).length) await auditar(cliente, req, 'editar', atual.usuario, detalhes);
    return rows[0];
  });
  if (editado) res.json({ usuario: publico(editado) });
});

// Redefine a senha de outra conta (a própria é trocada pela tela de login, com a senha atual).
usuariosRouter.post('/:id/senha', async (req, res, next) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ erro: 'Identificador inválido.' });
  if (id.data === req.usuario.id) {
    return res.status(400).json({ erro: 'Para a sua própria senha, use "Alterar senha", no topo da tela.' });
  }
  const dados = senhaSchema.safeParse(req.body);
  if (!dados.success) return res.status(400).json({ erro: primeiroErro(dados) });

  const ok = await emTransacao(res, next, async (cliente) => {
    const hash = await bcrypt.hash(dados.data.senha, config.bcryptCusto);
    const { rows } = await cliente.query(
      'UPDATE usuarios SET senha_hash = $1, sessao_versao = sessao_versao + 1 WHERE id = $2 RETURNING usuario',
      [hash, id.data],
    );
    if (!rows[0]) throw new ErroHttp(404, 'Usuário não encontrado.');
    await encerrarSessoesDoUsuario(id.data, cliente);
    await auditar(cliente, req, 'redefinir_senha', rows[0].usuario);
    return true;
  });
  if (ok) res.status(204).end();
});
