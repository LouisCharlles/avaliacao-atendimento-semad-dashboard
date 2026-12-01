import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';

interface Props {
  titulo: string;
  subtitulo?: ReactNode;
  onFechar: () => void;
  /** Enquanto salva: não fecha por Esc, clique fora ou "×". */
  bloqueado?: boolean;
  children: ReactNode;
}

/**
 * Modal central (<dialog> nativo): prende o foco, fecha com Esc, "×" e clique no fundo.
 * Ao abrir, foca o primeiro campo visível do formulário.
 */
export default function Modal({ titulo, subtitulo, onFechar, bloqueado = false, children }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const comecouNoFundo = useRef(false);

  useEffect(() => {
    const d = dialogo.current;
    if (d && !d.open) d.showModal();
    // showModal() foca o primeiro elemento (o "×"); o certo é começar pelo primeiro campo.
    d?.querySelector<HTMLElement>('.modal__caixa input:not([hidden]):not([type=hidden]), .modal__caixa select, .modal__caixa textarea')?.focus();
    return () => d?.close();
  }, []);

  function fechar() {
    if (!bloqueado) onFechar();
  }

  // Clique no fundo fecha, só se começou no fundo: selecionar texto e soltar fora não fecha.
  function aoClicar(e: MouseEvent<HTMLDialogElement>) {
    if (e.target === dialogo.current && comecouNoFundo.current) fechar();
    comecouNoFundo.current = false;
  }

  return (
    <dialog
      ref={dialogo}
      className="modal"
      aria-labelledby="modal-titulo"
      onCancel={(e) => {
        e.preventDefault(); // Esc: fecha pelo React, para o estado ficar coerente
        fechar();
      }}
      onMouseDown={(e) => {
        comecouNoFundo.current = e.target === dialogo.current;
      }}
      onClick={aoClicar}
    >
      <div className="modal__caixa">
        <div className="modal__topo">
          <div>
            <h2 id="modal-titulo">{titulo}</h2>
            {subtitulo && <p>{subtitulo}</p>}
          </div>
          <button type="button" className="modal__fechar" onClick={fechar} aria-label="Fechar" disabled={bloqueado}>
            ×
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
