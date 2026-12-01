// Liga a sessão às abas abertas do painel.
//
// - Cada aba logada segura uma trava compartilhada da Web Locks API ("semad-aba"). O navegador
//   solta a trava quando a aba é fechada e responde à consulta mesmo que a aba esteja ocupada
//   (gerando PDF) ou recarregando. Navegadores sem Web Locks usam o BroadcastChannel.
// - O sessionStorage marca a aba logada e guarda a hora em que a página foi descarregada. A marca
//   só é aceita sem consultar as outras abas num F5 (recarga logo após descarregar). Uma aba
//   restaurada (Ctrl+Shift+T ou restauração do navegador) passa pela consulta como uma aba nova.
// - Uma aba sem marca válida, sem nenhuma outra aba do painel aberta, encerra a sessão anterior.

const CHAVE = 'semad_aba';
const CHAVE_SAIDA = 'semad_aba_saida';
const TRAVA = 'semad-aba';
const TEMPO_RESPOSTA_MS = 600;
const RECARGA_MAXIMA_MS = 15_000;

type Mensagem = { tipo: 'alguem-ai' } | { tipo: 'estou-aqui' } | { tipo: 'saiu' } | { tipo: 'entrou' };

const canal: BroadcastChannel | null =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('semad-sessao') : null;

const travas: LockManager | null = typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null;

function ler(chave: string): string | null {
  try {
    return sessionStorage.getItem(chave);
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: string | null) {
  try {
    if (valor === null) sessionStorage.removeItem(chave);
    else sessionStorage.setItem(chave, valor);
  } catch {
    /* sessionStorage indisponível: a aba se comporta como nova a cada carregamento */
  }
}

// Hora em que a página foi descarregada (F5, fechamento, navegação para outro site).
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => gravar(CHAVE_SAIDA, String(Date.now())));
}

export function abaMarcada(): boolean {
  return ler(CHAVE) === '1';
}

/** A marca vale sem consultar as outras abas? Só num F5: recarga logo depois de descarregar. */
export function abaRecarregada(): boolean {
  if (!abaMarcada()) return false;
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  const saida = Number(ler(CHAVE_SAIDA));
  return nav?.type === 'reload' && saida > 0 && Date.now() - saida < RECARGA_MAXIMA_MS;
}

// ---- Trava da aba logada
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

/** A aba passou a estar logada. */
export function marcarAba() {
  gravar(CHAVE, '1');
  segurarTrava();
}

/** A aba saiu da sessão. */
export function desmarcarAba() {
  gravar(CHAVE, null);
  soltarTrava();
}

function enviar(m: Mensagem) {
  canal?.postMessage(m);
}

/** Avisa as outras abas que a sessão acabou (elas voltam para o login). */
export const avisarSaida = () => enviar({ tipo: 'saiu' });
/** Avisa as outras abas que o usuário entrou (abas no login entram também). */
export const avisarEntrada = () => enviar({ tipo: 'entrou' });

function perguntarPeloCanal(): Promise<boolean> {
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
    }, TEMPO_RESPOSTA_MS);
    c.addEventListener('message', aoReceber);
    enviar({ tipo: 'alguem-ai' });
  });
}

/** Há outra aba do painel com sessão aberta? (Chame antes de esta aba segurar a trava.) */
export async function outraAbaAberta(): Promise<boolean> {
  if (travas) {
    try {
      const estado = await travas.query();
      return (estado.held ?? []).some((t) => t.name === TRAVA);
    } catch {
      /* cai para o canal */
    }
  }
  return perguntarPeloCanal();
}

/** Responde às outras abas e reage a login/logout feitos nelas. Retorna a função de limpeza. */
export function ouvirAbas(opcoes: { onSaiu: () => void; onEntrou: () => void }) {
  const c = canal;
  if (!c) return () => undefined;
  const aoReceber = (e: MessageEvent<Mensagem>) => {
    switch (e.data?.tipo) {
      case 'alguem-ai':
        // Responde mesmo durante a verificação de um F5 (a marca já vale).
        if (abaMarcada()) enviar({ tipo: 'estou-aqui' });
        break;
      case 'saiu':
        opcoes.onSaiu();
        break;
      case 'entrou':
        opcoes.onEntrou();
        break;
    }
  };
  c.addEventListener('message', aoReceber);
  return () => c.removeEventListener('message', aoReceber);
}
