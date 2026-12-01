import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './lib/api';
import type { Usuario } from './lib/tipos';
import {
  abaMarcada,
  avisarEntrada,
  avisarSaida,
  desmarcarAba,
  marcarAba,
  outraAbaAberta,
  ouvirAbas,
} from './lib/sessaoAba';
import { useSinalSessao } from './lib/useSinalSessao';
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
 *
 * A sessão termina quando a última aba do painel é fechada (ver lib/sessaoAba.ts) e após
 * 30 minutos sem interação (o servidor decide; ver lib/useSinalSessao.ts).
 */
export default function App() {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [verificando, setVerificando] = useState(true);
  const [pagina, setPagina] = useState<Pagina>(paginaDaUrl);
  const [aviso, setAviso] = useState<string | null>(null);
  const logado = useRef(false);
  logado.current = usuario !== null;

  const entrar = useCallback((u: Usuario) => {
    marcarAba();
    setAviso(null);
    setUsuario(u);
  }, []);

  const sair = useCallback((mensagem: string | null = null) => {
    desmarcarAba();
    setAviso(mensagem);
    setUsuario(null);
  }, []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      if (!abaMarcada()) {
        if (await outraAbaAberta()) {
          marcarAba();
        } else {
          // Nenhuma aba do painel estava aberta: a sessão anterior acabou ao fechar a última aba.
          await api.logout('aba_fechada').catch(() => undefined);
          if (!cancelado) setVerificando(false);
          return;
        }
      }
      try {
        const r = await api.sessao();
        if (!cancelado) entrar(r.usuario);
      } catch {
        if (!cancelado) sair();
      } finally {
        if (!cancelado) setVerificando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [entrar, sair]);

  useEffect(
    () =>
      ouvirAbas({
        logado: () => logado.current,
        onSaiu: () => sair(),
        onEntrou: () => {
          api
            .sessao()
            .then((r) => entrar(r.usuario))
            .catch(() => undefined);
        },
      }),
    [entrar, sair],
  );

  useEffect(() => {
    const aoMudar = () => setPagina(paginaDaUrl());
    window.addEventListener('hashchange', aoMudar);
    return () => window.removeEventListener('hashchange', aoMudar);
  }, []);

  const navegar = useCallback((p: Pagina) => {
    window.location.hash = p === 'usuarios' ? 'usuarios' : '';
    setPagina(p);
  }, []);

  const sessaoExpirada = useCallback((mensagem?: string) => sair(mensagem ?? 'Sua sessão foi encerrada. Faça login novamente.'), [sair]);

  useSinalSessao(usuario !== null, sessaoExpirada);

  if (verificando) {
    return (
      <div className="carregando">
        <div className="spinner" aria-hidden />
        <span>Verificando sessão…</span>
      </div>
    );
  }

  if (!usuario) {
    return (
      <Login
        aviso={aviso}
        onEntrar={(u) => {
          entrar(u);
          avisarEntrada();
        }}
      />
    );
  }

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
          sair();
          avisarSaida();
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
