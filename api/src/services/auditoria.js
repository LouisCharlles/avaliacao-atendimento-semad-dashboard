import ExcelJS from 'exceljs';
import { z } from 'zod';
import { query } from '../db.js';
import { config } from '../config.js';
import { PERFIS } from '../domain.js';
import { normalizarFiltros } from './estatisticas.js';

export const POR_PAGINA = 50;
const LIMITE_EXPORTACAO = 50_000;

export const TIPOS = ['login', 'contas', 'sessoes'];

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const vazioParaIndefinido = z.literal('').transform(() => undefined);

const filtrosSchema = z.object({
  tipo: z.enum(TIPOS).default('login'),
  inicio: dataIso.optional().or(vazioParaIndefinido),
  fim: dataIso.optional().or(vazioParaIndefinido),
  usuario: z.string().trim().toLowerCase().max(50).optional().or(vazioParaIndefinido),
  alertas: z.enum(['1', '0', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true'),
  pagina: z.coerce.number().int().min(1).max(100_000).default(1),
});

/** Valida e completa os filtros (padrão: últimos 30 dias, no fuso dos relatórios). */
export function normalizarFiltrosAuditoria(raw) {
  const f = filtrosSchema.parse(raw);
  const { inicio, fim } = normalizarFiltros({ inicio: f.inicio, fim: f.fim });
  return { tipo: f.tipo, inicio, fim, usuario: f.usuario ?? null, alertas: f.alertas, pagina: f.pagina };
}

// ------------------------------------------------------------------ rótulos legíveis

export const ROTULO_ACAO = {
  criar: 'Criou a conta',
  editar: 'Editou a conta',
  redefinir_senha: 'Redefiniu a senha',
  trocar_propria_senha: 'Trocou a própria senha',
};

export const ROTULO_MOTIVO = {
  logout: 'Saiu (botão Sair)',
  aba_fechada: 'Fechou a aba',
  inatividade: 'Inatividade',
  expirada: 'Tempo máximo atingido',
  revogada: 'Revogada (senha, perfil ou situação alterados)',
};

const rotuloPerfil = (p) => PERFIS[p] ?? p;
const rotuloAtivo = (v) => (v ? 'Ativa' : 'Desativada');

/** Descreve em português o que mudou numa ação sobre conta. */
export function descreverDetalhes(acao, detalhes) {
  if (!detalhes) return '';
  if (acao === 'criar') {
    return [detalhes.nome && `Nome: ${detalhes.nome}`, detalhes.perfil && `Perfil: ${rotuloPerfil(detalhes.perfil)}`]
      .filter(Boolean)
      .join(' · ');
  }
  if (acao === 'editar') {
    const partes = [];
    if (detalhes.nome) partes.push(`Nome: ${detalhes.nome.de} → ${detalhes.nome.para}`);
    if (detalhes.perfil) {
      partes.push(`Perfil: ${rotuloPerfil(detalhes.perfil.de)} → ${rotuloPerfil(detalhes.perfil.para)}`);
    }
    if (detalhes.ativo) partes.push(`Situação: ${rotuloAtivo(detalhes.ativo.de)} → ${rotuloAtivo(detalhes.ativo.para)}`);
    return partes.join(' · ');
  }
  return '';
}

/** Resume o "user agent": "Chrome 131 · Windows". */
export function resumirNavegador(ua) {
  if (!ua) return '';
  const nav =
    [
      [/Edg(?:A|iOS)?\/(\d+)/, 'Edge'],
      [/OPR\/(\d+)/, 'Opera'],
      [/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
      [/(?:Chrome|CriOS)\/(\d+)/, 'Chrome'],
      [/Version\/(\d+).*Safari/, 'Safari'],
    ]
      .map(([re, nome]) => {
        const m = ua.match(re);
        return m ? `${nome} ${m[1]}` : null;
      })
      .find(Boolean) ?? 'Outro navegador';
  const so =
    [
      [/Windows/, 'Windows'],
      [/Android/, 'Android'],
      [/iPhone|iPad/, 'iOS'],
      [/Mac OS X|Macintosh/, 'macOS'],
      [/CrOS/, 'ChromeOS'],
      [/Linux/, 'Linux'],
    ].find(([re]) => re.test(ua))?.[1] ?? '';
  return so ? `${nav} · ${so}` : nav;
}

// ------------------------------------------------------------------ consultas

/**
 * Monta a consulta de cada tipo. Período convertido para instantes no fuso dos relatórios,
 * assim a comparação usa o índice/coluna diretamente. $1 = fuso, $2 = início, $3 = fim.
 */
function montar(f) {
  const params = [config.fusoRelatorio, f.inicio, f.fim];
  const periodo = (col) =>
    `${col} >= ($2::date)::timestamp AT TIME ZONE $1 AND ${col} < (($3::date + 1))::timestamp AT TIME ZONE $1`;
  const cond = [];
  let sql;
  let ordem;

  if (f.tipo === 'login') {
    cond.push(periodo('a.criado_em'));
    if (f.usuario) {
      params.push(f.usuario);
      cond.push(`lower(a.usuario) = $${params.length}`);
    }
    if (f.alertas) cond.push('NOT a.sucesso');
    sql = `SELECT a.id, a.criado_em AS em, a.usuario, u.nome, a.sucesso, a.ip
             FROM auditoria_login a LEFT JOIN usuarios u ON u.usuario = lower(a.usuario)`;
    ordem = 'a.criado_em DESC, a.id DESC';
  } else if (f.tipo === 'contas') {
    cond.push(periodo('a.criado_em'));
    if (f.usuario) {
      params.push(f.usuario);
      cond.push(`(a.ator = $${params.length} OR a.alvo = $${params.length})`);
    }
    // Alterações sensíveis: senha redefinida pelo administrador, mudança de perfil ou de situação.
    if (f.alertas) cond.push(`(a.acao = 'redefinir_senha' OR (a.acao = 'editar' AND (a.detalhes ? 'perfil' OR a.detalhes ? 'ativo')))`);
    sql = `SELECT a.id, a.criado_em AS em, a.ator, a.acao, a.alvo, a.detalhes, a.ip FROM auditoria_usuarios a`;
    ordem = 'a.criado_em DESC, a.id DESC';
  } else {
    cond.push(periodo('s.iniciada_em'));
    if (f.usuario) {
      params.push(f.usuario);
      cond.push(`u.usuario = $${params.length}`);
    }
    if (f.alertas) cond.push(`s.motivo = 'revogada'`);
    sql = `SELECT s.id, u.usuario, u.nome, s.ip, s.navegador, s.iniciada_em, s.encerrada_em, s.motivo,
                  s.ultima_atividade_em,
                  extract(epoch FROM s.ultima_atividade_em - s.iniciada_em)::int AS uso_segundos
             FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id`;
    ordem = 's.iniciada_em DESC, s.id DESC';
  }
  return { sql, where: cond.length ? `WHERE ${cond.join(' AND ')}` : '', ordem, params };
}

function formatarLinha(tipo, r) {
  if (tipo === 'login') {
    return { id: Number(r.id), em: r.em, usuario: r.usuario, nome: r.nome ?? null, sucesso: r.sucesso, ip: r.ip };
  }
  if (tipo === 'contas') {
    return {
      id: Number(r.id),
      em: r.em,
      ator: r.ator,
      acao: r.acao,
      acaoRotulo: ROTULO_ACAO[r.acao] ?? r.acao,
      alvo: r.alvo,
      detalhes: descreverDetalhes(r.acao, r.detalhes),
      ip: r.ip,
    };
  }
  return {
    id: r.id,
    usuario: r.usuario,
    nome: r.nome,
    ip: r.ip,
    navegador: resumirNavegador(r.navegador),
    navegadorCompleto: r.navegador,
    iniciadaEm: r.iniciada_em,
    encerradaEm: r.encerrada_em,
    motivo: r.motivo,
    motivoRotulo: r.motivo ? ROTULO_MOTIVO[r.motivo] ?? r.motivo : null,
    usoSegundos: Math.max(0, r.uso_segundos ?? 0),
  };
}

/** Quantos registros cada aba tem no período/usuário escolhidos (sem o filtro de alertas). */
async function contarPorTipo(f) {
  const contagens = {};
  for (const tipo of TIPOS) {
    const total = montar({ ...f, tipo, alertas: false });
    const alerta = montar({ ...f, tipo, alertas: true });
    const [{ rows: t }, { rows: a }] = await Promise.all([
      query(`SELECT count(*)::int AS n FROM (${total.sql} ${total.where}) x`, total.params),
      query(`SELECT count(*)::int AS n FROM (${alerta.sql} ${alerta.where}) x`, alerta.params),
    ]);
    contagens[tipo] = { total: t[0].n, alertas: a[0].n };
  }
  return contagens;
}

export async function consultarAuditoria(raw) {
  const f = normalizarFiltrosAuditoria(raw);
  const { sql, where, ordem, params } = montar(f);
  const offset = (f.pagina - 1) * POR_PAGINA;
  const [linhas, total, contagens, usuarios] = await Promise.all([
    query(`${sql} ${where} ORDER BY ${ordem} LIMIT ${POR_PAGINA} OFFSET ${offset}`, params),
    query(`SELECT count(*)::int AS n FROM (${sql} ${where}) x`, params),
    contarPorTipo(f),
    query('SELECT usuario, nome FROM usuarios ORDER BY usuario'),
  ]);
  return {
    filtros: { tipo: f.tipo, inicio: f.inicio, fim: f.fim, usuario: f.usuario, alertas: f.alertas },
    pagina: f.pagina,
    porPagina: POR_PAGINA,
    total: total.rows[0].n,
    contagens,
    usuarios: usuarios.rows,
    itens: linhas.rows.map((r) => formatarLinha(f.tipo, r)),
  };
}

// ------------------------------------------------------------------ Excel

const AZUL = 'FF104873';
const TITULO_TIPO = { login: 'Tentativas de login', contas: 'Ações em contas', sessoes: 'Sessões de uso' };

const dataHora = (d) =>
  d ? new Date(d).toLocaleString('pt-BR', { timeZone: config.fusoRelatorio, dateStyle: 'short', timeStyle: 'medium' }) : '';
const dataBr = (iso) => iso.split('-').reverse().join('/');

function duracaoTexto(s) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min` : `${s} s`;
}

export async function gerarExcelAuditoria(raw, gerador) {
  const f = normalizarFiltrosAuditoria(raw);
  const { sql, where, ordem, params } = montar(f);
  const { rows } = await query(`${sql} ${where} ORDER BY ${ordem} LIMIT ${LIMITE_EXPORTACAO}`, params);
  const itens = rows.map((r) => formatarLinha(f.tipo, r));

  const colunas = {
    login: [
      ['Data e hora', 20, (i) => dataHora(i.em)],
      ['Usuário informado', 20, (i) => i.usuario],
      ['Nome', 28, (i) => i.nome ?? '(conta inexistente)'],
      ['Resultado', 12, (i) => (i.sucesso ? 'Sucesso' : 'Falhou')],
      ['IP', 18, (i) => i.ip ?? ''],
    ],
    contas: [
      ['Data e hora', 20, (i) => dataHora(i.em)],
      ['Quem fez', 18, (i) => i.ator],
      ['Ação', 24, (i) => i.acaoRotulo],
      ['Conta afetada', 18, (i) => i.alvo],
      ['Detalhes', 50, (i) => i.detalhes],
      ['IP', 18, (i) => i.ip ?? ''],
    ],
    sessoes: [
      ['Usuário', 18, (i) => i.usuario],
      ['Nome', 28, (i) => i.nome],
      ['Início', 20, (i) => dataHora(i.iniciadaEm)],
      ['Fim', 20, (i) => (i.encerradaEm ? dataHora(i.encerradaEm) : 'Em andamento')],
      ['Tempo de uso', 14, (i) => duracaoTexto(i.usoSegundos)],
      ['Como terminou', 34, (i) => i.motivoRotulo ?? 'Em andamento'],
      ['IP', 18, (i) => i.ip ?? ''],
      ['Navegador', 26, (i) => i.navegador],
    ],
  }[f.tipo];

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sistema de Avaliação do Atendimento — SEMAD';
  const sheet = wb.addWorksheet(TITULO_TIPO[f.tipo]);
  sheet.mergeCells(1, 1, 1, colunas.length);
  sheet.getCell(1, 1).value = `Auditoria — ${TITULO_TIPO[f.tipo]}`;
  sheet.getCell(1, 1).font = { bold: true, size: 14, color: { argb: AZUL } };
  sheet.mergeCells(2, 1, 2, colunas.length);
  const filtros = [
    `Período: ${dataBr(f.inicio)} a ${dataBr(f.fim)}`,
    f.usuario ? `Usuário: ${f.usuario}` : 'Todos os usuários',
    f.alertas ? 'Somente falhas/alertas' : null,
    `${itens.length} registro(s)`,
    `Gerado por ${gerador.nome} em ${dataHora(new Date())}`,
  ].filter(Boolean);
  sheet.getCell(2, 1).value = filtros.join(' · ');
  sheet.getCell(2, 1).font = { size: 10, color: { argb: 'FF52514E' } };
  sheet.addRow([]);

  const cab = sheet.addRow(colunas.map(([t]) => t));
  cab.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
    c.alignment = { vertical: 'middle' };
  });
  cab.height = 22;
  colunas.forEach(([, largura], i) => {
    sheet.getColumn(i + 1).width = largura;
  });
  for (const item of itens) {
    const linha = sheet.addRow(colunas.map(([, , valor]) => valor(item)));
    const falha = (f.tipo === 'login' && !item.sucesso) || (f.tipo === 'sessoes' && item.motivo === 'revogada');
    if (falha) linha.font = { color: { argb: 'FF8C1D18' } };
  }
  sheet.views = [{ state: 'frozen', ySplit: 4 }];
  sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: colunas.length } };

  const nome = `auditoria-${f.tipo}-${f.inicio}-a-${f.fim}.xlsx`;
  return { nome, buffer: await wb.xlsx.writeBuffer() };
}
