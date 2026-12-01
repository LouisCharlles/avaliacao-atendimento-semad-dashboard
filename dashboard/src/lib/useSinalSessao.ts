import { useEffect, useRef } from 'react';
import { api, ErroApi } from './api';

// Intervalo do sinal da aba. O servidor encerra a sessão sem sinal por 5 minutos (aba fechada)
// e sem interação por 30 minutos (inatividade).
const INTERVALO_MS = 60_000;
const EVENTOS: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'mousemove'];

/**
 * Enquanto houver sessão, envia um sinal periódico ao servidor informando se houve interação
 * desde o último sinal. Se o servidor encerrar a sessão (inatividade, revogação, expiração),
 * chama onEncerrada com a mensagem recebida.
 */
export function useSinalSessao(ativo: boolean, onEncerrada: (mensagem: string) => void) {
  const interagiu = useRef(false);
  const aoEncerrar = useRef(onEncerrada);
  aoEncerrar.current = onEncerrada;

  useEffect(() => {
    if (!ativo) return undefined;
    interagiu.current = false;
    const marcar = () => {
      interagiu.current = true;
    };
    EVENTOS.forEach((ev) => window.addEventListener(ev, marcar, { passive: true, capture: true }));

    const enviar = async () => {
      const houve = interagiu.current;
      interagiu.current = false;
      try {
        await api.sinal(houve);
      } catch (e) {
        if (e instanceof ErroApi && e.status === 401) aoEncerrar.current(e.message);
        else if (houve) interagiu.current = true; // falha de rede: reenvia a atividade no próximo sinal
      }
    };
    const t = setInterval(enviar, INTERVALO_MS);
    // Ao voltar para a aba, confere a sessão na hora (navegadores atrasam timers de abas ocultas).
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') enviar();
    };
    document.addEventListener('visibilitychange', aoVoltar);

    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
      EVENTOS.forEach((ev) => window.removeEventListener(ev, marcar, { capture: true }));
    };
  }, [ativo]);
}
