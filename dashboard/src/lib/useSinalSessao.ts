import { useEffect, useRef } from 'react';
import { api, ErroApi, urlSinalOculta } from './api';

// Intervalo do sinal da aba. O servidor encerra a sessão sem sinal por 5 minutos (aba fechada;
// para aba oculta o prazo é o de inatividade) e sem interação por 30 minutos (inatividade).
const INTERVALO_MS = 60_000;
const EVENTOS: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

const oculta = () => document.visibilityState === 'hidden';

/**
 * Enquanto houver sessão, envia um sinal periódico ao servidor informando se houve interação
 * desde o último sinal e se a aba está visível. Se o servidor encerrar a sessão (inatividade,
 * revogação, expiração), chama onEncerrada com a mensagem recebida.
 */
export function useSinalSessao(ativo: boolean, onEncerrada: (mensagem: string) => void) {
  const interagiu = useRef(false);
  const aoEncerrar = useRef(onEncerrada);
  aoEncerrar.current = onEncerrada;

  useEffect(() => {
    if (!ativo) return undefined;
    let vigente = true;
    interagiu.current = false;
    const marcar = () => {
      interagiu.current = true;
    };
    // Movimento real do ponteiro (ignora eventos sintéticos de mudança de layout sob o cursor).
    const aoMover = (e: PointerEvent) => {
      if (e.movementX !== 0 || e.movementY !== 0) interagiu.current = true;
    };
    EVENTOS.forEach((ev) => window.addEventListener(ev, marcar, { passive: true, capture: true }));
    window.addEventListener('pointermove', aoMover, { passive: true, capture: true });

    const enviar = async () => {
      const houve = interagiu.current;
      interagiu.current = false;
      try {
        await api.sinal(houve, oculta());
      } catch (e) {
        if (!vigente) return;
        if (e instanceof ErroApi && e.status === 401) aoEncerrar.current(e.message);
        else if (houve) interagiu.current = true; // falha de rede: reenvia a atividade no próximo sinal
      }
    };
    const t = setInterval(enviar, INTERVALO_MS);
    const aoMudarVisibilidade = () => {
      if (oculta()) {
        // O navegador pode atrasar ou suspender os timers da aba oculta: avisa o servidor já.
        if (!navigator.sendBeacon?.(urlSinalOculta)) enviar();
      } else {
        enviar(); // de volta à aba: confere a sessão na hora
      }
    };
    document.addEventListener('visibilitychange', aoMudarVisibilidade);

    return () => {
      vigente = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      EVENTOS.forEach((ev) => window.removeEventListener(ev, marcar, { capture: true }));
      window.removeEventListener('pointermove', aoMover, { capture: true });
    };
  }, [ativo]);
}
