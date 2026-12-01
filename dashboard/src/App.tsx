import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ErroApi } from './lib/api';
import type { Usuario } from './lib/tipos';
import {
  abaRecarregada,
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
import MinhaSenhaPagina from './paginas/MinhaSenha';
import Cabecalho, { type Pagina } from './components/Cabecalho';

const HASH_PAGINA: Record<Pagina, string> = { painel: '', usuarios: 'usuarios', senha: 'minha-senha' };

function paginaDaUrl(): Pagina {
  const hash = window.location.hash.replace(/^#/, '');
  const achada = (Object.keys(HASH_PAGINA) as Pagina[]).find((p) => HASH_PAGINA[p] && HASH_PAGINA[p] === hash);
  return achada ?? 'painel';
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
  const [semConexao, setSemConexao] = useState(false);
  const logado = useRef(false);
  logado.current = usuario !== null;
  // Outra aba avisou que entrou enquanto esta ainda verificava: não encerrar a sessão.
  const entrouOutraAba = useRef(false);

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
      if (abaRecarregada()) {
        marcarAba(); // F5: segura a trava já, antes de conferir a sessão
      } else if (await outraAbaAberta()) {
        marcarAba();
      } else if (!logado.current && !entrouOutraAba.current) {
        // Nenhuma aba do painel estava aberta: a sessão anterior acabou ao fechar a última aba.
        // (Se outra aba entrou durante a consulta, "entrou" já trouxe esta aba para a sessão.)
        desmarcarAba();
        await api.logout('aba_fechada').catch(() => undefined);
        if (!cancelado) setVerificando(false);
        return;
      }
      // Só um 401 tira a aba da sessão. Falha de rede ou do servidor (API reiniciando) mantém a
      // marca e tenta de novo, para um F5 durante a queda não encerrar uma sessão válida.
      while (!cancelado) {
        try {
          const r = await api.sessao();
          if (!cancelado) entrar(r.usuario);
          break;
        } catch (e) {
          if (cancelado) return;
          if (e instanceof ErroApi && e.status === 401) {
            sair();
            break;
          }
          setSemConexao(true);
          await new Promise((r) => setTimeout(r, 5_000));
        }
      }
      if (!cancelado) {
        setSemConexao(false);
        setVerificando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [entrar, sair]);

  useEffect(
    () =>
      ouvirAbas({
        onSaiu: () => sair(),
        // Outra aba entrou: entra também (ou atualiza a identidade, se outra conta entrou).
        onEntrou: () => {
          entrouOutraAba.current = true;
          api
            .sessao()
            .then((r) => {
              entrar(r.usuario);
              setVerificando(false);
            })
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
    window.location.hash = HASH_PAGINA[p];
    setPagina(p);
  }, []);

  const sessaoExpirada = useCallback(
    (mensagem?: string) => {
      if (!logado.current) return; // 401 atrasado de uma tela que já saiu
      sair(mensagem ?? 'Sua sessão foi encerrada. Faça login novamente.');
      avisarSaida();
    },
    [sair],
  );

  useSinalSessao(usuario !== null, sessaoExpirada);

  if (verificando) {
    return (
      <div className="carregando">
        <div className="spinner" aria-hidden />
        <span>{semConexao ? 'Servidor indisponível. Tentando reconectar…' : 'Verificando sessão…'}</span>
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
  // "Usuários" é só do administrador; "Minha senha" é de todos os perfis.
  const atual: Pagina = pagina === 'usuarios' && !admin ? 'painel' : pagina;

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
      ) : atual === 'senha' ? (
        <MinhaSenhaPagina usuario={usuario} onSessaoExpirada={sessaoExpirada} onVoltar={() => navegar('painel')} />
      ) : (
        <PainelPagina usuario={usuario} onSessaoExpirada={sessaoExpirada} />
      )}
    </>
  );
}
