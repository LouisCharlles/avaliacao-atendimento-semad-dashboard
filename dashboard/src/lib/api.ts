import type { Conta, Filtros, FiltrosAuditoria, Painel, Perfil, RespostaAuditoria, ResumoSessoes, Usuario } from './tipos';

// Requisições automáticas (sem ação do usuário) não contam como atividade da sessão.
const PASSIVO = { 'X-Sinal': 'passivo' };

// Em produção o dashboard é servido pelo nginx na mesma origem da API (/api).
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ErroApi extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

async function requisicao<T>(caminho: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${caminho}`, {
      credentials: 'include',
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    });
  } catch {
    throw new ErroApi(0, 'Não foi possível conectar ao servidor.');
  }
  if (res.status === 204) return undefined as T;
  const corpo = await res.json().catch(() => ({}));
  if (!res.ok) throw new ErroApi(res.status, corpo.erro ?? 'Erro inesperado.');
  return corpo as T;
}

export function paramsFiltros(f: Filtros): string {
  const p = new URLSearchParams({ inicio: f.inicio, fim: f.fim });
  if (f.setor) p.set('setor', f.setor);
  return p.toString();
}

export function paramsAuditoria(f: FiltrosAuditoria): string {
  const p = new URLSearchParams({ tipo: f.tipo, inicio: f.inicio, fim: f.fim, pagina: String(f.pagina) });
  if (f.usuario) p.set('usuario', f.usuario);
  if (f.alertas) p.set('alertas', '1');
  return p.toString();
}

async function baixar(caminho: string, nomePadrao: string, erroPadrao: string): Promise<void> {
  const res = await fetch(`${BASE}${caminho}`, { credentials: 'include' });
  if (!res.ok) {
    const corpo = await res.json().catch(() => ({}));
    throw new ErroApi(res.status, corpo.erro ?? erroPadrao);
  }
  const nome = res.headers.get('Content-Disposition')?.match(/filename="(.+)"/)?.[1] ?? nomePadrao;
  baixarBlob(await res.blob(), nome);
}

export const api = {
  login: (usuario: string, senha: string) =>
    requisicao<{ usuario: Usuario }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ usuario, senha }) }),
  trocarSenha: (usuario: string, senhaAtual: string, novaSenha: string) =>
    requisicao<void>('/api/auth/trocar-senha', {
      method: 'POST',
      body: JSON.stringify({ usuario, senhaAtual, novaSenha }),
    }),
  alterarMinhaSenha: (senhaAtual: string, novaSenha: string) =>
    requisicao<void>('/api/auth/minha-senha', { method: 'POST', body: JSON.stringify({ senhaAtual, novaSenha }) }),
  logout: (motivo?: 'aba_fechada') =>
    requisicao<void>('/api/auth/logout', { method: 'POST', body: JSON.stringify(motivo ? { motivo } : {}) }),
  sessao: () => requisicao<{ usuario: Usuario }>('/api/auth/me', { headers: PASSIVO }),
  sinal: (houveInteracao: boolean) =>
    requisicao<void>('/api/auth/sinal', {
      method: 'POST',
      headers: { 'X-Sinal': houveInteracao ? 'ativo' : 'passivo' },
    }),
  marcadorDados: () => requisicao<{ marcador: string }>('/api/painel/marcador', { headers: PASSIVO }),
  painel: (f: Filtros, automatico = false) =>
    requisicao<Painel>(`/api/painel?${paramsFiltros(f)}`, automatico ? { headers: PASSIVO } : undefined),

  // Gestão de contas (somente administrador).
  usuarios: () => requisicao<{ usuarios: Conta[]; perfis: Record<Perfil, string>; resumoSessoes: ResumoSessoes }>('/api/usuarios'),
  criarUsuario: (dados: { usuario: string; nome: string; perfil: Perfil; senha: string }) =>
    requisicao<{ usuario: Conta }>('/api/usuarios', { method: 'POST', body: JSON.stringify(dados) }),
  editarUsuario: (id: number, dados: { nome?: string; perfil?: Perfil; ativo?: boolean }) =>
    requisicao<{ usuario: Conta }>(`/api/usuarios/${id}`, { method: 'PATCH', body: JSON.stringify(dados) }),
  redefinirSenha: (id: number, senha: string) =>
    requisicao<void>(`/api/usuarios/${id}/senha`, { method: 'POST', body: JSON.stringify({ senha }) }),

  baixarExcel: (f: Filtros) =>
    baixar(`/api/painel/exportar/excel?${paramsFiltros(f)}`, 'avaliacao-atendimento.xlsx', 'Falha ao gerar o Excel.'),

  // Auditoria (somente administrador).
  auditoria: (f: FiltrosAuditoria) => requisicao<RespostaAuditoria>(`/api/auditoria?${paramsAuditoria(f)}`),
  baixarExcelAuditoria: (f: FiltrosAuditoria) =>
    baixar(`/api/auditoria/exportar/excel?${paramsAuditoria(f)}`, 'auditoria.xlsx', 'Falha ao gerar o Excel.'),
};

export function baixarBlob(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
