import { useState, type FormEvent } from 'react';
import { api, ErroApi } from '../lib/api';
import type { Usuario } from '../lib/tipos';
import CampoSenha from './CampoSenha';
import Modal from './Modal';

const SENHA_MINIMA = 6;

interface Props {
  usuario: Usuario;
  onFechar: () => void;
  onConcluido: () => void;
  onSessaoExpirada: (mensagem?: string) => void;
}

/** Modal "Alterar senha" da própria conta (qualquer perfil, com a sessão aberta). */
export default function ModalSenha({ usuario, onFechar, onConcluido, onSessaoExpirada }: Props) {
  const [senhaAtual, setSenhaAtual] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const preenchido = senhaAtual && novaSenha && confirmacao;

  function validar(): string | null {
    if (novaSenha.length < SENHA_MINIMA) return `A nova senha deve ter pelo menos ${SENHA_MINIMA} caracteres.`;
    if (new TextEncoder().encode(novaSenha).length > 72) return 'A nova senha deve ter no máximo 72 caracteres.';
    if (novaSenha !== confirmacao) return 'A confirmação não confere com a nova senha.';
    if (novaSenha === senhaAtual) return 'A nova senha deve ser diferente da senha atual.';
    return null;
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const problema = validar();
    if (problema) {
      setErro(problema);
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await api.alterarMinhaSenha(senhaAtual, novaSenha);
      onConcluido();
    } catch (err) {
      if (err instanceof ErroApi && err.status === 401) return onSessaoExpirada(err.message);
      setErro(err instanceof Error ? err.message : 'Não foi possível alterar a senha.');
      setSenhaAtual('');
      setEnviando(false);
    }
  }

  return (
    <Modal
      titulo="Alterar senha"
      subtitulo={
        <>
          Conta <strong>{usuario.usuario}</strong> · {usuario.nome}
        </>
      }
      onFechar={onFechar}
      bloqueado={enviando}
    >
      <form onSubmit={enviar} noValidate>
        {/* Campo oculto: ajuda o gerenciador de senhas do navegador a associar a conta. */}
        <input type="text" name="username" autoComplete="username" value={usuario.usuario} readOnly hidden />
        <CampoSenha id="modal-atual" rotulo="Senha atual" valor={senhaAtual} onChange={setSenhaAtual} autoComplete="current-password" />
        <CampoSenha
          id="modal-nova"
          rotulo="Nova senha"
          valor={novaSenha}
          onChange={setNovaSenha}
          autoComplete="new-password"
          ajuda={`Mínimo de ${SENHA_MINIMA} caracteres. Outros computadores com esta conta aberta serão desconectados.`}
        />
        <CampoSenha id="modal-confirmacao" rotulo="Confirmar nova senha" valor={confirmacao} onChange={setConfirmacao} autoComplete="new-password" />
        {erro && (
          <div className="erro" role="alert">
            <span aria-hidden>⚠️</span>
            <span>{erro}</span>
          </div>
        )}
        <div className="modal__acoes">
          <button type="button" className="btn" onClick={onFechar} disabled={enviando}>
            Cancelar
          </button>
          <button className="btn btn--primario" disabled={enviando || !preenchido}>
            {enviando ? 'Salvando…' : 'Salvar nova senha'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
