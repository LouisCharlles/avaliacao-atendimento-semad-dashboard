// Sessões do painel: criação, encerramento e registro de atividade.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db.js';

export const MOTIVOS = ['logout', 'aba_fechada', 'inatividade', 'expirada', 'revogada'];

export async function criarSessao(usuarioId, req) {
  const id = crypto.randomUUID();
  await query('INSERT INTO sessoes (id, usuario_id, ip, navegador) VALUES ($1, $2, $3, $4)', [
    id,
    usuarioId,
    req.ip,
    String(req.get('user-agent') ?? '').slice(0, 300),
  ]);
  return id;
}

/**
 * Encerra as sessões vencidas (todas, ou só a informada). A data de encerramento é o momento
 * em que a sessão de fato terminou: o último sinal da aba, o fim do prazo de inatividade ou o
 * fim da duração máxima.
 */
export function encerrarVencidas(sessaoId = null, executor = { query }) {
  return executor.query(
    `UPDATE sessoes SET
       motivo = CASE
         WHEN ultimo_sinal_em < now() - make_interval(secs => $2) THEN 'aba_fechada'
         WHEN ultima_atividade_em < now() - make_interval(secs => $3) THEN 'inatividade'
         ELSE 'expirada' END,
       encerrada_em = CASE
         WHEN ultimo_sinal_em < now() - make_interval(secs => $2) THEN ultimo_sinal_em
         WHEN ultima_atividade_em < now() - make_interval(secs => $3)
           THEN ultima_atividade_em + make_interval(secs => $3)
         ELSE iniciada_em + make_interval(secs => $4) END
     WHERE encerrada_em IS NULL
       AND ($1::uuid IS NULL OR id = $1::uuid)
       AND (ultimo_sinal_em < now() - make_interval(secs => $2)
         OR ultima_atividade_em < now() - make_interval(secs => $3)
         OR iniciada_em < now() - make_interval(secs => $4))`,
    [sessaoId, config.sessaoSemSinalS, config.sessaoInatividadeS, config.sessaoMaximaS],
  );
}

/** Encerra uma sessão aberta. "aba_fechada" usa o último sinal da aba como horário de término. */
export async function encerrarSessao(sessaoId, motivo) {
  await encerrarVencidas(sessaoId);
  await query(
    `UPDATE sessoes SET motivo = $2::varchar,
       encerrada_em = CASE WHEN $2::varchar = 'aba_fechada' THEN ultimo_sinal_em ELSE now() END,
       ultima_atividade_em = CASE WHEN $2::varchar = 'logout' THEN now() ELSE ultima_atividade_em END
     WHERE id = $1 AND encerrada_em IS NULL`,
    [sessaoId, motivo],
  );
}

/** Encerra todas as sessões abertas de uma conta (troca de senha, perfil ou desativação). */
export function encerrarSessoesDoUsuario(usuarioId, executor = { query }) {
  return executor.query(
    "UPDATE sessoes SET encerrada_em = now(), motivo = 'revogada' WHERE usuario_id = $1 AND encerrada_em IS NULL",
    [usuarioId],
  );
}

/**
 * Registra o sinal da aba e, se houve interação, a atividade. Grava no máximo a cada 15 s
 * por sessão para não escrever no banco a cada requisição.
 */
export function registrarSinal(sessaoId, ativo) {
  return query(
    `UPDATE sessoes SET ultimo_sinal_em = now(),
       ultima_atividade_em = CASE WHEN $2 THEN now() ELSE ultima_atividade_em END
     WHERE id = $1 AND encerrada_em IS NULL
       AND (ultimo_sinal_em < now() - interval '15 seconds'
         OR ($2 AND ultima_atividade_em < now() - interval '15 seconds'))`,
    [sessaoId, ativo],
  );
}

/** Varredura periódica: fecha as sessões de abas que pararam de dar sinal. */
export function iniciarVarredura(intervaloMs = 60_000) {
  const t = setInterval(() => {
    encerrarVencidas().catch((err) => console.error('[api] Falha ao encerrar sessões vencidas:', err.message));
  }, intervaloMs);
  t.unref();
  return t;
}
