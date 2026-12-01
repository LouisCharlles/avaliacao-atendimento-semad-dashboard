import { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api';
import type { Usuario } from './lib/tipos';
import Login from './paginas/Login';
import PainelPagina from './paginas/Painel';
import UsuariosPagina from './paginas/Usuarios';
import Cabecalho, { type Pagina } from './components/Cabecalho';

function paginaDaUrl(): Pagina {
  return window.location.hash === '#usuarios' ? 'usuarios' : 'painel';
}

/**
 * Uma única URL: sem sessão mostra o login; com sessão mostra o painel.
 * O administrador também acessa a gestão de usuários (#usuarios).
 */
export default function App() {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [verificando, setVerificando] = useState(true);
  const [pagina, setPagina] = useState<Pagina>(paginaDaUrl);

  useEffect(() => {
    api
      .sessao()
      .then((r) => setUsuario(r.usuario))
      .catch(() => setUsuario(null))
      .finally(() => setVerificando(false));
  }, []);

  useEffect(() => {
    const aoMudar = () => setPagina(paginaDaUrl());
    window.addEventListener('hashchange', aoMudar);
    return () => window.removeEventListener('hashchange', aoMudar);
  }, []);

  const navegar = useCallback((p: Pagina) => {
    window.location.hash = p === 'usuarios' ? 'usuarios' : '';
    setPagina(p);
  }, []);

  const sessaoExpirada = useCallback(() => setUsuario(null), []);

  if (verificando) {
    return (
      <div className="carregando">
        <div className="spinner" aria-hidden />
        <span>Verificando sessão…</span>
      </div>
    );
  }

  if (!usuario) return <Login onEntrar={setUsuario} />;

  const admin = usuario.perfil === 'administrador';
  const atual: Pagina = admin ? pagina : 'painel';

  return (
    <>
      <Cabecalho
        usuario={usuario}
        pagina={atual}
        onNavegar={navegar}
        onSair={async () => {
          await api.logout().catch(() => undefined);
          setUsuario(null);
        }}
      />
      {atual === 'usuarios' ? (
        <UsuariosPagina usuario={usuario} onSessaoExpirada={sessaoExpirada} />
      ) : (
        <PainelPagina usuario={usuario} onSessaoExpirada={sessaoExpirada} />
      )}
    </>
  );
}
