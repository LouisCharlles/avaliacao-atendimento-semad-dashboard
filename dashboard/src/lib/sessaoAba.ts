// Liga a sessão às abas abertas do painel.
//
// Quem diz se há outra aba do painel aberta:
// - Web Locks API (só em HTTPS/localhost): cada aba logada segura a trava compartilhada
//   "semad-aba". O navegador a solta quando a aba fecha e responde à consulta mesmo com a outra
//   aba ocupada. Se a trava está segurada, há outra aba.
// - BroadcastChannel: a aba nova pergunta "alguém aí?" e toda aba logada responde, mesmo em
//   segundo plano (mensagens não sofrem a limitação de timers das abas ocultas).
// - Registro no localStorage: cada aba logada grava seu id e a hora a cada 20 s, e se remove no
//   pagehide. Serve só para esperar mais: se há entrada recente (até 25 s) e ninguém respondeu,
//   a aba pode estar ocupada (gerando PDF), então a espera vai até 4 s. Sem resposta, a entrada
//   é tratada como órfã (aba fechada sem chegar a se remover) e não mantém a sessão.
//
const CHAVE = 'semad_aba';
const CHAVE_SAIDA = 'semad_aba_saida';
const CHAVE_REGISTRO = 'semad_abas';
const TRAVA = 'semad-aba';
const RECARGA_MAXIMA_MS = 20_000;
const RENOVAR_MS = 20_000;
const RECENTE_MS = 25_000;
const VALIDADE_REGISTRO_MS = 90_000;
const TEMPO_RESPOSTA_MS = 800;
const TEMPO_RESPOSTA_OCUPADA_MS = 4_000;

type Mensagem = { tipo: 'saiu' } | { tipo: 'entrou' } | { tipo: 'alguem-ai' } | { tipo: 'estou-aqui' };

const canal: BroadcastChannel | null =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('semad-sessao') : null;

const travas: LockManager | null =
  typeof navigator !== 'undefined' && 'locks' in navigator && window.isSecureContext ? navigator.locks : null;

const ID_ABA = Math.random().toString(36).slice(2) + Date.now().toString(36);

function ler(area: Storage | undefined, chave: string): string | null {
  try {
    return area?.getItem(chave) ?? null;
  } catch {
    return null;
  }
}

function gravar(area: Storage | undefined, chave: string, valor: string | null) {
  try {
    if (valor === null) area?.removeItem(chave);
    else area?.setItem(chave, valor);
  } catch {
    /* armazenamento indisponível */
  }
}

const sessao = () => (typeof sessionStorage !== 'undefined' ? sessionStorage : undefined);
const local = () => (typeof localStorage !== 'undefined' ? localStorage : undefined);

// ---- Registro de abas vivas (localStorage)
type Registro = Record<string, number>;

function lerRegistro(): Registro {
  try {
    const r = JSON.parse(ler(local(), CHAVE_REGISTRO) ?? '{}');
    return r && typeof r === 'object' ? (r as Registro) : {};
  } catch {
    return {};
  }
}

function atualizarRegistro(mudar: (r: Registro) => void) {
  const r = lerRegistro();
  const agora = Date.now();
  for (const [id, hora] of Object.entries(r)) if (agora - hora > VALIDADE_REGISTRO_MS) delete r[id];
  mudar(r);
  gravar(local(), CHAVE_REGISTRO, Object.keys(r).length ? JSON.stringify(r) : null);
}

let renovacao: ReturnType<typeof setInterval> | null = null;

function registrar() {
  atualizarRegistro((r) => (r[ID_ABA] = Date.now()));
  if (!renovacao) renovacao = setInterval(() => atualizarRegistro((r) => (r[ID_ABA] = Date.now())), RENOVAR_MS);
}

function desregistrar() {
  if (renovacao) clearInterval(renovacao);
  renovacao = null;
  atualizarRegistro((r) => delete r[ID_ABA]);
}

// ---- Trava (Web Locks)
let querTrava = false;
let soltar: (() => void) | null = null;

function segurarTrava() {
  if (!travas || querTrava) return;
  querTrava = true;
  travas
    .request(TRAVA, { mode: 'shared' }, () =>
      querTrava ? new Promise<void>((resolver) => (soltar = resolver)) : undefined,
    )
    .catch(() => undefined);
}

function soltarTrava() {
  querTrava = false;
  soltar?.();
  soltar = null;
}

// Ao descarregar (F5, fechamento, saída do site): guarda a hora e sai do registro. Se a página
// voltar do cache do navegador (botão Voltar), ela continua logada e volta ao registro.
let saiuDoRegistro = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    gravar(sessao(), CHAVE_SAIDA, String(Date.now()));
    if (renovacao) {
      desregistrar();
      soltarTrava(); // uma página guardada no cache do navegador não conta como aba aberta
      saiuDoRegistro = true;
    }
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && saiuDoRegistro && abaMarcada()) {
      registrar();
      segurarTrava();
    }
    saiuDoRegistro = false;
  });
}

export function abaMarcada(): boolean {
  return ler(sessao(), CHAVE) === '1';
}

/** A marca vale sem consultar as outras abas? (recarga logo após descarregar, ou aba descartada) */
export function abaRecarregada(): boolean {
  if (!abaMarcada()) return false;
  if ((document as Document & { wasDiscarded?: boolean }).wasDiscarded) return true;
  const saida = Number(ler(sessao(), CHAVE_SAIDA));
  return saida > 0 && Date.now() - saida < RECARGA_MAXIMA_MS;
}

/** A aba passou a estar logada. */
export function marcarAba() {
  gravar(sessao(), CHAVE, '1');
  segurarTrava();
  registrar();
}

/** A aba saiu da sessão. */
export function desmarcarAba() {
  gravar(sessao(), CHAVE, null);
  soltarTrava();
  desregistrar();
}

function perguntarPeloCanal(esperaMs: number): Promise<boolean> {
  const c = canal;
  if (!c) return Promise.resolve(false);
  return new Promise((resolver) => {
    const aoReceber = (e: MessageEvent<Mensagem>) => {
      if (e.data?.tipo !== 'estou-aqui') return;
      clearTimeout(limite);
      c.removeEventListener('message', aoReceber);
      resolver(true);
    };
    const limite = setTimeout(() => {
      c.removeEventListener('message', aoReceber);
      resolver(false);
    }, esperaMs);
    c.addEventListener('message', aoReceber);
    c.postMessage({ tipo: 'alguem-ai' } satisfies Mensagem);
  });
}

/** Há outra aba do painel com sessão aberta? (Chame antes de esta aba se marcar.) */
export async function outraAbaAberta(): Promise<boolean> {
  if (travas) {
    try {
      const estado = await travas.query();
      if ((estado.held ?? []).some((t) => t.name === TRAVA)) return true;
    } catch {
      /* sem resposta da Web Locks: segue pelo canal */
    }
  }
  const agora = Date.now();
  const recente = Object.entries(lerRegistro()).some(
    ([id, hora]) => id !== ID_ABA && agora - hora <= RECENTE_MS,
  );
  return perguntarPeloCanal(recente ? TEMPO_RESPOSTA_OCUPADA_MS : TEMPO_RESPOSTA_MS);
}

function enviar(m: Mensagem) {
  canal?.postMessage(m);
}

/** Avisa as outras abas que a sessão acabou (elas voltam para o login). */
export const avisarSaida = () => enviar({ tipo: 'saiu' });
/** Avisa as outras abas que o usuário entrou (abas no login entram também). */
export const avisarEntrada = () => enviar({ tipo: 'entrou' });

/** Reage a login/logout feitos em outras abas. Retorna a função de limpeza. */
export function ouvirAbas(opcoes: { onSaiu: () => void; onEntrou: () => void }) {
  const c = canal;
  if (!c) return () => undefined;
  const aoReceber = (e: MessageEvent<Mensagem>) => {
    if (e.data?.tipo === 'saiu') opcoes.onSaiu();
    else if (e.data?.tipo === 'entrou') opcoes.onEntrou();
    // Responde se esta aba está logada e no registro (também durante a verificação de um F5).
    else if (e.data?.tipo === 'alguem-ai' && renovacao) enviar({ tipo: 'estou-aqui' });
  };
  c.addEventListener('message', aoReceber);
  return () => c.removeEventListener('message', aoReceber);
}
