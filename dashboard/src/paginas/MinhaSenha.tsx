import { useState, type FormEvent } from 'react';
import { api, ErroApi } from '../lib/api';
import type { Usuario } from '../lib/tipos';
import Cartao from '../components/Cartao';
import CampoSenha from '../components/CampoSenha';

const SENHA_MINIMA = 6;

interface Props {
  usuario: Usuario;
  onSessaoExpirada: (mensagem?: string) => void;
  onVoltar: () => void;
}

/** Troca da própria senha com a sessão aberta (qualquer perfil). */
export default function MinhaSenhaPagina({ usuario, onSessaoExpirada, onVoltar }: Props) {
  const [senhaAtual, setSenhaAtual] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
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
    setSucesso(null);
    if (problema) {
      setErro(problema);
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await api.alterarMinhaSenha(senhaAtual, novaSenha);
      setSenhaAtual('');
      setNovaSenha('');
      setConfirmacao('');
      setSucesso('Senha alterada. Use a nova senha no próximo login. Se a conta estava aberta em outro computador, aquela sessão foi encerrada.');
    } catch (err) {
      if (err instanceof ErroApi && err.status === 401) return onSessaoExpirada(err.message);
      setErro(err instanceof Error ? err.message : 'Não foi possível alterar a senha.');
      setSenhaAtual('');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="conteudo">
      <div className="titulo-pagina">
        <div>
          <h1>Minha senha</h1>
          <p>
            Conta <strong>{usuario.usuario}</strong> · {usuario.nome}
          </p>
        </div>
      </div>

      <div className="minha-senha">
        <Cartao titulo="Alterar senha" subtitulo="Informe a senha atual e escolha uma nova.">
          <form onSubmit={enviar} noValidate>
            {sucesso && (
              <div className="sucesso" role="status">
                <span aria-hidden>✅</span>
                <span>{sucesso}</span>
              </div>
            )}
            {/* Campo oculto: ajuda o gerenciador de senhas do navegador a associar a conta. */}
            <input type="text" name="username" autoComplete="username" value={usuario.usuario} readOnly hidden />
            <CampoSenha
              id="minha-atual"
              rotulo="Senha atual"
              valor={senhaAtual}
              onChange={setSenhaAtual}
              autoComplete="current-password"
              autoFocus
            />
            <CampoSenha
              id="minha-nova"
              rotulo="Nova senha"
              valor={novaSenha}
              onChange={setNovaSenha}
              autoComplete="new-password"
              ajuda={`Mínimo de ${SENHA_MINIMA} caracteres.`}
            />
            <CampoSenha
              id="minha-confirmacao"
              rotulo="Confirmar nova senha"
              valor={confirmacao}
              onChange={setConfirmacao}
              autoComplete="new-password"
            />
            {erro && (
              <div className="erro" role="alert">
                <span aria-hidden>⚠️</span>
                <span>{erro}</span>
              </div>
            )}
            <button className="btn btn--primario btn--bloco" disabled={enviando || !preenchido}>
              {enviando ? 'Salvando…' : 'Salvar nova senha'}
            </button>
            <button type="button" className="login__link" onClick={onVoltar} disabled={enviando}>
              ← Voltar ao painel
            </button>
          </form>
        </Cartao>
      </div>
    </main>
  );
}
