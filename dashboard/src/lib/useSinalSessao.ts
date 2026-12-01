import { useEffect, useRef } from 'react';
import { api, ErroApi } from './api';

// Sinal da aba a cada minuto (os navegadores mantêm ao menos um timer por minuto em abas ocultas).
// O servidor encerra a sessão sem sinal por 5 minutos (aba fechada) e sem interação por 30
// minutos (inatividade). A primeira interação depois de 20 s sem sinal é enviada na hora, para a
// última atividade ficar registrada com precisão.
const INTERVALO_MS = 60_000;
const INTERACAO_IMEDIATA_MS = 20_000;
const EVENTOS: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

/**
 * Enquanto houver sessão, envia um sinal periódico ao servidor informando se houve interação
 * desde o último sinal. Se o servidor encerrar a sessão (inatividade, revogação, expiração),
 * chama onEncerrada com a mensagem recebida.
 */
export function useSinalSessao(ativo: boolean, onEncerrada: (mensagem: string) => void) {
  const aoEncerrar = useRef(onEncerrada);
  aoEncerrar.current = onEncerrada;

  useEffect(() => {
    if (!ativo) return undefined;
    let vigente = true;
    let interagiu = false;
    let ultimoEnvio = Date.now();

    const enviar = async () => {
      const houve = interagiu;
      interagiu = false;
      ultimoEnvio = Date.now();
      try {
        await api.sinal(houve);
      } catch (e) {
        if (!vigente) return;
        if (e instanceof ErroApi && e.status === 401) aoEncerrar.current(e.message);
        else if (houve) interagiu = true; // falha de rede: reenvia a atividade no próximo sinal
      }
    };

    const marcar = () => {
      interagiu = true;
      if (Date.now() - ultimoEnvio > INTERACAO_IMEDIATA_MS) enviar();
    };
    // Movimento real do ponteiro (ignora eventos sintéticos de mudança de layout sob o cursor).
    const aoMover = (e: PointerEvent) => {
      if (e.movementX !== 0 || e.movementY !== 0) marcar();
    };
    EVENTOS.forEach((ev) => window.addEventListener(ev, marcar, { passive: true, capture: true }));
    window.addEventListener('pointermove', aoMover, { passive: true, capture: true });

    const t = setInterval(enviar, INTERVALO_MS);
    // De volta à aba: confere a sessão na hora.
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === 'visible') enviar();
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
