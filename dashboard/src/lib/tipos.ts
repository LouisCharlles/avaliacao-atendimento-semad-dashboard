export type Perfil = 'atendimento' | 'assessoria_tecnica' | 'administrador';

export interface Usuario {
  usuario: string;
  nome: string;
  perfil: Perfil;
  perfilRotulo: string;
}

/** Conta do painel, como a página de gestão de usuários (administrador) a vê. */
export interface Conta extends Usuario {
  id: number;
  ativo: boolean;
  criadoEm: string;
  ultimoLoginEm: string | null;
  /** Sessões dos últimos 30 dias. */
  sessoes: { quantidade: number; usoMedioSegundos: number | null; online: boolean };
}

/** Sessões encerradas nos últimos 30 dias, de todas as contas. */
export interface ResumoSessoes {
  quantidade: number;
  usoMedioSegundos: number | null;
}

export interface Filtros {
  inicio: string;
  fim: string;
  setor: string | null;
}

export interface OpcaoDistribuicao {
  valor: number;
  rotulo: string;
  emoji: string;
  quantidade: number;
  percentual: number | null;
}

export interface PerguntaResumo {
  id: string;
  curto: string;
  texto: string;
  media: number | null;
  satisfacao: number | null;
  distribuicao: OpcaoDistribuicao[];
}

export interface OpcaoResolucao {
  valor: 'total' | 'parcial' | 'nao' | 'andamento';
  rotulo: string;
  emoji: string;
  quantidade: number;
  percentual: number | null;
}

export interface SetorResumo {
  sigla: string;
  nome: string;
  total: number;
  mediaCordialidade: number | null;
  mediaClareza: number | null;
  mediaTempo: number | null;
  satisfacao: number | null;
  resolvidasTotal: number | null;
}

export interface Comentario {
  id: number;
  respondidoEm: string;
  setor: string;
  q1: number;
  q2: number;
  q3: number;
  q4: number;
  q5: OpcaoResolucao['valor'];
  comentario: string;
}

export interface Painel {
  filtros: Filtros;
  periodoAnterior: Filtros;
  geradoEm: string;
  indicadores: {
    total: number;
    totalAnterior: number;
    satisfacaoGeral: number | null;
    satisfacaoGeralAnterior: number | null;
    mediaCeat: number | null;
    mediaCeatAnterior: number | null;
    resolvidasTotal: number | null;
    resolvidasTotalAnterior: number | null;
    comentarios: number;
  };
  perguntas: PerguntaResumo[];
  resolucao: { id: string; curto: string; texto: string; opcoes: OpcaoResolucao[] };
  serieDiaria: { dia: string; total: number; satisfacao: number | null }[];
  porHora: { hora: number; total: number }[];
  porSetor: SetorResumo[];
  comentarios: Comentario[];
}

// ---------- Auditoria (administrador)
export type TipoAuditoria = 'login' | 'contas' | 'sessoes';

export interface FiltrosAuditoria {
  tipo: TipoAuditoria;
  inicio: string;
  fim: string;
  usuario: string | null;
  alertas: boolean;
  pagina: number;
}

export interface RegistroLogin {
  id: number;
  em: string;
  usuario: string;
  nome: string | null;
  sucesso: boolean;
  ip: string | null;
}

export interface RegistroConta {
  id: number;
  em: string;
  ator: string;
  acao: string;
  acaoRotulo: string;
  alvo: string;
  detalhes: string;
  ip: string | null;
}

export interface RegistroSessao {
  id: string;
  usuario: string;
  nome: string;
  ip: string | null;
  navegador: string;
  navegadorCompleto: string | null;
  iniciadaEm: string;
  encerradaEm: string | null;
  motivo: string | null;
  motivoRotulo: string | null;
  usoSegundos: number;
}

export interface RespostaAuditoria {
  filtros: Omit<FiltrosAuditoria, 'pagina'>;
  pagina: number;
  porPagina: number;
  total: number;
  contagens: Record<TipoAuditoria, { total: number; alertas: number }>;
  usuarios: { usuario: string; nome: string }[];
  itens: (RegistroLogin | RegistroConta | RegistroSessao)[];
}
