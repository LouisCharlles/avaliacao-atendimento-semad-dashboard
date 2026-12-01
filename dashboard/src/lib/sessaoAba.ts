// Liga a sessão às abas abertas do painel.
//
// Cada aba marca o sessionStorage após o login (o sessionStorage sobrevive ao F5, mas some
// quando a aba é fechada). Uma aba nova, sem a marca, pergunta às outras abas pelo
// BroadcastChannel se alguma está com sessão aberta: se sim, compartilha a sessão; se não,
// a última aba foi fechada e a sessão é encerrada antes de mostrar o login.

const CHAVE = 'semad_aba';
const TEMPO_RESPOSTA_MS = 400;

type Mensagem = { tipo: 'alguem-ai' } | { tipo: 'estou-aqui' } | { tipo: 'saiu' } | { tipo: 'entrou' };

const canal: BroadcastChannel | null =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('semad-sessao') : null;

export function abaMarcada(): boolean {
  try {
    return sessionStorage.getItem(CHAVE) === '1';
  } catch {
    return false;
  }
}

export function marcarAba() {
  try {
    sessionStorage.setItem(CHAVE, '1');
  } catch {
    /* sessionStorage indisponível: a aba se comporta como nova a cada carregamento */
  }
}

export function desmarcarAba() {
  try {
    sessionStorage.removeItem(CHAVE);
  } catch {
    /* idem */
  }
}

function enviar(m: Mensagem) {
  canal?.postMessage(m);
}

/** Avisa as outras abas que o usuário saiu (elas voltam para o login). */
export const avisarSaida = () => enviar({ tipo: 'saiu' });
/** Avisa as outras abas que o usuário entrou (abas no login entram também). */
export const avisarEntrada = () => enviar({ tipo: 'entrou' });

/** Pergunta se há outra aba do painel com sessão aberta. */
export function outraAbaAberta(): Promise<boolean> {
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

/** Responde às outras abas e reage a login/logout feitos nelas. Retorna a função de limpeza. */
export function ouvirAbas(opcoes: { logado: () => boolean; onSaiu: () => void; onEntrou: () => void }) {
  const c = canal;
  if (!c) return () => undefined;
  const aoReceber = (e: MessageEvent<Mensagem>) => {
    switch (e.data?.tipo) {
      case 'alguem-ai':
        if (opcoes.logado() && abaMarcada()) enviar({ tipo: 'estou-aqui' });
        break;
      case 'saiu':
        opcoes.onSaiu();
        break;
      case 'entrou':
        if (!opcoes.logado()) opcoes.onEntrou();
        break;
    }
  };
  c.addEventListener('message', aoReceber);
  return () => c.removeEventListener('message', aoReceber);
}
