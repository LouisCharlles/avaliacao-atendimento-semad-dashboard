import { useEffect, useRef, useState } from 'react';

declare const __VERSAO_APP__: string;

const VERIFICAR_A_CADA_MS = 60 * 1000;

/** Há um formulário em uso? (modal aberto ou campo com foco): não recarregar por cima. */
function usuarioOcupado(): boolean {
  if (document.querySelector('dialog[open]')) return true;
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/**
 * Detecta uma versão nova do painel publicada no servidor (/version.json, gerado a cada build).
 * Recarrega a página sozinho quando o usuário não está preenchendo nada; senão devolve
 * `pendente = true` para mostrar o aviso, e tenta de novo nos próximos ciclos.
 * O recarregamento mantém a sessão e a página atual (é tratado como F5).
 */
export function useNovaVersao(): { pendente: boolean; atualizar: () => void } {
  const [pendente, setPendente] = useState(false);
  const novaDetectada = useRef(false);

  useEffect(() => {
    let ativo = true;
    async function verificar() {
      if (!novaDetectada.current) {
        try {
          const res = await fetch('/version.json', { cache: 'no-store' });
          if (!res.ok) return; // em desenvolvimento não existe; falha passageira: tenta depois
          const { versao } = (await res.json()) as { versao?: string };
          if (!ativo || !versao || versao === __VERSAO_APP__) return;
          novaDetectada.current = true;
        } catch {
          return;
        }
      }
      if (usuarioOcupado()) setPendente(true);
      else window.location.reload();
    }
    const t = setInterval(verificar, VERIFICAR_A_CADA_MS);
    const aoVoltar = () => document.visibilityState === 'visible' && verificar();
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      ativo = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, []);

  return { pendente, atualizar: () => window.location.reload() };
}
