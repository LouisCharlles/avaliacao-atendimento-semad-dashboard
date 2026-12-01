import 'dotenv/config';

function obrigatorio(nome) {
  const valor = process.env[nome];
  if (!valor) {
    throw new Error(`Variável de ambiente obrigatória não definida: ${nome}`);
  }
  return valor;
}

/** Lê um prazo em segundos (valor da variável × fator). Vazio usa o padrão; inválido gera erro. */
function prazoS(nome, padrao, fator) {
  const bruto = process.env[nome];
  if (bruto === undefined || bruto.trim() === '') return padrao * fator;
  const segundos = Math.round(Number(bruto) * fator);
  // Limite de 30 dias: evita valores absurdos e estouro de inteiro no banco.
  if (!Number.isFinite(segundos) || segundos < 1 || segundos > 30 * 86400) {
    throw new Error(`Variável de ambiente ${nome} inválida (recebido: "${bruto}").`);
  }
  return segundos;
}

const ambiente = process.env.NODE_ENV ?? 'development';

export const config = {
  ambiente,
  porta: Number(process.env.PORT ?? 3000),
  databaseUrl: obrigatorio('DATABASE_URL'),
  jwtSecret: obrigatorio('JWT_SECRET'),
  // Sessões do painel (em segundos): duração máxima (também a validade do token), inatividade
  // e tempo sem sinal da aba (a aba envia um sinal por minuto, mesmo em segundo plano).
  sessaoMaximaS: prazoS('SESSION_MAX_HOURS', 8, 3600),
  sessaoInatividadeS: prazoS('SESSION_IDLE_MINUTES', 30, 60),
  sessaoSemSinalS: prazoS('SESSION_HEARTBEAT_TIMEOUT_SECONDS', 300, 1),
  // Em produção atrás de HTTPS, defina COOKIE_SECURE=true.
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  // Chave compartilhada que o app do totem envia no cabeçalho X-Totem-Key.
  totemApiKey: obrigatorio('TOTEM_API_KEY'),
  // Origens permitidas para o dashboard em desenvolvimento (separadas por vírgula).
  corsOrigens: (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // Fuso usado para agrupar avaliações por dia/hora nos relatórios.
  fusoRelatorio: process.env.REPORT_TIMEZONE ?? 'America/Fortaleza',
  bcryptCusto: Number(process.env.BCRYPT_COST ?? 12),
  // Usuários iniciais (criados apenas se ainda não existirem no banco).
  usuariosIniciais: [
    {
      usuario: process.env.ATENDIMENTO_USER ?? 'atendimento',
      nome: process.env.ATENDIMENTO_NAME ?? 'Equipe de Atendimento',
      perfil: 'atendimento',
      senha: process.env.ATENDIMENTO_PASSWORD,
    },
    {
      usuario: process.env.ASSESSORIA_USER ?? 'assessoria',
      nome: process.env.ASSESSORIA_NAME ?? 'Assessoria Técnica',
      perfil: 'assessoria_tecnica',
      senha: process.env.ASSESSORIA_PASSWORD,
    },
  ],
};

if (config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET deve ter pelo menos 32 caracteres.');
}
