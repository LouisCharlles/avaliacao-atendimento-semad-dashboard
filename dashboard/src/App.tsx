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
import AuditoriaPagina from './paginas/Auditoria';
import ModalSenha from './components/ModalSenha';
import { useNovaVersao } from './lib/useNovaVersao';
import Cabecalho, { type Pagina } from './components/Cabecalho';

// Endereços sem "#": /, /usuarios e /auditoria. O nginx devolve o app para qualquer caminho
// (try_files), então recarregar (F5) mantém a página.
const CAMINHO: Record<Pagina, string> = { painel: '/', usuarios: '/usuarios', auditoria: '/auditoria' };
// Páginas exclusivas do administrador.
const SO_ADMIN: Pagina[] = ['usuarios', 'auditoria'];

function paginaDaUrl(): Pagina {
  // Compatibilidade com links antigos (#usuarios, #minha-senha): troca pelo endereço novo.
  const hash = window.location.hash.replace(/^#/, '');
  if (hash) window.history.replaceState(null, '', hash === 'usuarios' ? CAMINHO.usuarios : CAMINHO.painel);
  const caminho = window.location.pathname.replace(/\/+$/, '') || '/';
  return (Object.keys(CAMINHO) as Pagina[]).find((p) => CAMINHO[p] === caminho) ?? 'painel';
}

function irPara(p: Pagina, substituir = false) {
  if (window.location.pathname === CAMINHO[p] && !window.location.search && !window.location.hash) return;
  if (substituir) window.history.replaceState(null, '', CAMINHO[p]);
  else window.history.pushState(null, '', CAMINHO[p]);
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
  const [modalSenha, setModalSenha] = useState(false);
  const [confirmacao, setConfirmacao] = useState<string | null>(null);
  const novaVersao = useNovaVersao();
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
    setModalSenha(false);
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
    window.addEventListener('popstate', aoMudar);
    return () => window.removeEventListener('popstate', aoMudar);
  }, []);

  const navegar = useCallback((p: Pagina) => {
    irPara(p);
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

  // Perfil sem acesso a uma página de administrador (/usuarios, /auditoria): a tela já mostra o
  // painel (ver "atual" abaixo); aqui só corrige o endereço.
  useEffect(() => {
    if (usuario && usuario.perfil !== 'administrador' && SO_ADMIN.includes(pagina)) irPara('painel', true);
  }, [usuario, pagina]);

  useEffect(() => {
    if (!confirmacao) return;
    const t = setTimeout(() => setConfirmacao(null), 6_000);
    return () => clearTimeout(t);
  }, [confirmacao]);

  const avisoVersao = novaVersao.pendente && (
    <div className="aviso-versao" role="status">
      <span>Há uma nova versão do painel.</span>
      <button className="btn btn--pequeno" onClick={novaVersao.atualizar}>
        Atualizar agora
      </button>
    </div>
  );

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
      <>
        <Login
          aviso={aviso}
          onEntrar={(u) => {
            // Todo login começa no painel, qualquer que seja o endereço aberto antes.
            irPara('painel', true);
            setPagina('painel');
            entrar(u);
            avisarEntrada();
          }}
        />
        {avisoVersao}
      </>
    );
  }

  const admin = usuario.perfil === 'administrador';
  // "Usuários" e "Auditoria" são só do administrador: os outros perfis veem o painel.
  const atual: Pagina = admin || !SO_ADMIN.includes(pagina) ? pagina : 'painel';

  return (
    <>
      <Cabecalho
        usuario={usuario}
        pagina={atual}
        onNavegar={navegar}
        onAlterarSenha={() => setModalSenha(true)}
        onSair={async () => {
          await api.logout().catch(() => undefined);
          sair();
          avisarSaida();
        }}
      />
      {atual === 'usuarios' ? (
        <UsuariosPagina usuario={usuario} onSessaoExpirada={sessaoExpirada} />
      ) : atual === 'auditoria' ? (
        <AuditoriaPagina onSessaoExpirada={sessaoExpirada} />
      ) : (
        <PainelPagina usuario={usuario} onSessaoExpirada={sessaoExpirada} />
      )}
      {modalSenha && (
        <ModalSenha
          usuario={usuario}
          onFechar={() => setModalSenha(false)}
          onConcluido={() => {
            setModalSenha(false);
            setConfirmacao('Senha alterada. Use a nova senha no próximo login.');
          }}
          onSessaoExpirada={sessaoExpirada}
        />
      )}
      {confirmacao && (
        <div className="confirmacao" role="status">
          <span aria-hidden>✅</span>
          <span>{confirmacao}</span>
          <button className="confirmacao__fechar" onClick={() => setConfirmacao(null)} aria-label="Fechar aviso">
            ×
          </button>
        </div>
      )}
      {avisoVersao}
    </>
  );
}
