import type { Usuario } from '../lib/tipos';
import logoBranco from '../assets/logos/semad-branco-horizontal.png';

export type Pagina = 'painel' | 'usuarios' | 'auditoria';

interface Props {
  usuario: Usuario;
  pagina: Pagina;
  onNavegar: (p: Pagina) => void;
  onAlterarSenha: () => void;
  onSair: () => void;
}

function iniciais(nome: string) {
  return nome
    .split(/\s+/)
    .filter((p) => p.length > 2)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export default function Cabecalho({ usuario, pagina, onNavegar, onAlterarSenha, onSair }: Props) {
  const admin = usuario.perfil === 'administrador';
  return (
    <header className="cabecalho">
      <div className="cabecalho__in">
        <img className="cabecalho__logo" src={logoBranco} alt="Prefeitura de São Luís — SEMAD" />
        <span className="cabecalho__sep" />
        <div className="cabecalho__titulo">
          Painel de Avaliação do Atendimento
          <small>Central de Atendimento ao Servidor · CEAT</small>
        </div>
        {admin && (
          <nav className="navegacao" aria-label="Seções">
            <button aria-current={pagina === 'painel' ? 'page' : undefined} onClick={() => onNavegar('painel')}>
              Painel
            </button>
            <button aria-current={pagina === 'usuarios' ? 'page' : undefined} onClick={() => onNavegar('usuarios')}>
              Usuários
            </button>
            <button aria-current={pagina === 'auditoria' ? 'page' : undefined} onClick={() => onNavegar('auditoria')}>
              Auditoria
            </button>
          </nav>
        )}
        <div className="cabecalho__espaco" />
        <div className="usuario">
          <div className="usuario__avatar" aria-hidden>{iniciais(usuario.nome) || 'U'}</div>
          <div className="usuario__txt">
            <div className="usuario__nome">{usuario.nome}</div>
            <div className="usuario__perfil">Perfil: {usuario.perfilRotulo}</div>
          </div>
          <button className="btn btn--fantasma" onClick={onAlterarSenha} aria-haspopup="dialog">
            Alterar senha
          </button>
          <button className="btn btn--fantasma" onClick={onSair}>Sair</button>
        </div>
      </div>
      <div className="cabecalho__faixa" />
    </header>
  );
}
