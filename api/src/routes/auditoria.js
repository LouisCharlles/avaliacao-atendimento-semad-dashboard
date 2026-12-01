import { Router } from 'express';
import { ZodError } from 'zod';
import { exigirAdmin, exigirSessao } from '../middleware/auth.js';
import { consultarAuditoria, gerarExcelAuditoria } from '../services/auditoria.js';

// Auditoria: logins, ações em contas e sessões de uso. Somente administrador.
export const auditoriaRouter = Router();

auditoriaRouter.use(exigirSessao, exigirAdmin);

function tratar(err, res, next) {
  if (err instanceof ZodError) return res.status(400).json({ erro: 'Filtros inválidos.' });
  return next(err);
}

auditoriaRouter.get('/', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await consultarAuditoria(req.query));
  } catch (err) {
    tratar(err, res, next);
  }
});

auditoriaRouter.get('/exportar/excel', async (req, res, next) => {
  try {
    const { nome, buffer } = await gerarExcelAuditoria(req.query, req.usuario);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    tratar(err, res, next);
  }
});
