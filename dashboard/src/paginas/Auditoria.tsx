import { useCallback, useEffect, useState } from 'react';
import { api, ErroApi } from '../lib/api';
import type {
  FiltrosAuditoria,
  RegistroConta,
  RegistroLogin,
  RegistroSessao,
  RespostaAuditoria,
  TipoAuditoria,
} from '../lib/tipos';
import { dataHoraBr, duracao, numero } from '../lib/formato';
import { intervaloDoPreset, SeletorPeriodo, type Preset } from '../components/BarraFiltros';
import Cartao from '../components/Cartao';
import Rodape from '../components/Rodape';

interface Props {
  onSessaoExpirada: (mensagem?: string) => void;
}

const ABAS: { id: TipoAuditoria; rotulo: string; alerta: string; descricao: string }[] = [
  {
    id: 'login',
    rotulo: 'Tentativas de login',
    alerta: 'Só falhas',
    descricao: 'Inclui a senha atual digitada errada ao trocar a senha',
  },
  {
    id: 'contas',
    rotulo: 'Ações em contas',
    alerta: 'Só alterações sensíveis',
    descricao: 'Sensíveis: senha redefinida pelo administrador, mudança de perfil ou desativação',
  },
  {
    id: 'sessoes',
    rotulo: 'Sessões de uso',
    alerta: 'Só revogadas',
    descricao: 'Tempo de uso: do login até a última interação. Revogada: senha, perfil ou situação alterados',
  },
];

export default function AuditoriaPagina({ onSessaoExpirada }: Props) {
  const [preset, setPreset] = useState<Preset>('30d');
  const [filtros, setFiltros] = useState<FiltrosAuditoria>({
    tipo: 'login',
    ...intervaloDoPreset('30d')!,
    usuario: null,
    alertas: false,
    pagina: 1,
  });
  const [dados, setDados] = useState<RespostaAuditoria | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);

  const tratarErro = useCallback(
    (e: unknown, padrao: string) => {
      if (e instanceof ErroApi && e.status === 401) return onSessaoExpirada(e.message);
      setErro(e instanceof Error ? e.message : padrao);
    },
    [onSessaoExpirada],
  );

  useEffect(() => {
    let ativo = true;
    api
      .auditoria(filtros)
      .then((r) => {
        if (!ativo) return;
        setDados(r);
        setErro(null);
      })
      .catch((e) => ativo && tratarErro(e, 'Falha ao carregar a auditoria.'))
      .finally(() => ativo && setCarregando(false));
    return () => {
      ativo = false;
    };
  }, [filtros, tratarErro]);

  // Qualquer mudança de filtro volta para a primeira página.
  function mudar(parcial: Partial<FiltrosAuditoria>) {
    setCarregando(true);
    setFiltros((f) => ({ ...f, pagina: 1, ...parcial }));
  }

  function irParaPagina(pagina: number) {
    setCarregando(true);
    setFiltros((f) => ({ ...f, pagina }));
  }

  async function exportar() {
    setExportando(true);
    try {
      await api.baixarExcelAuditoria(filtros);
    } catch (e) {
      tratarErro(e, 'Falha ao gerar o Excel.');
    } finally {
      setExportando(false);
    }
  }

  const aba = ABAS.find((a) => a.id === filtros.tipo)!;
  const total = dados?.total ?? 0;
  const paginas = dados ? Math.max(1, Math.ceil(total / dados.porPagina)) : 1;
  const de = total === 0 ? 0 : (filtros.pagina - 1) * (dados?.porPagina ?? 50) + 1;
  const ate = Math.min(total, filtros.pagina * (dados?.porPagina ?? 50));

  return (
    <>
      <main className="conteudo">
        <div className="titulo-pagina">
          <div>
            <h1>Auditoria</h1>
            <p>Registros de acesso ao painel e de administração das contas</p>
          </div>
        </div>

        <div className="abas" role="tablist" aria-label="Tipo de registro">
          {ABAS.map((a) => {
            const c = dados?.contagens[a.id];
            return (
              <button
                key={a.id}
                role="tab"
                aria-selected={filtros.tipo === a.id}
                onClick={() => filtros.tipo !== a.id && mudar({ tipo: a.id })}
              >
                {a.rotulo}
                {c && <span className="abas__contagem">{numero(c.total)}</span>}
                {c && c.alertas > 0 && (
                  <span className="abas__alerta" title={`${a.alerta.replace('Só ', '')}: ${c.alertas}`}>
                    {numero(c.alertas)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="filtros">
          <SeletorPeriodo
            intervalo={filtros}
            preset={preset}
            onChange={(i, p) => {
              setPreset(p);
              mudar({ inicio: i.inicio, fim: i.fim });
            }}
          />
          <label className="sr-only" htmlFor="aud-usuario">Usuário</label>
          <select
            id="aud-usuario"
            className="select"
            value={filtros.usuario ?? ''}
            onChange={(e) => mudar({ usuario: e.target.value || null })}
          >
            <option value="">Todos os usuários</option>
            {dados?.usuarios.map((u) => (
              <option key={u.usuario} value={u.usuario}>
                {u.usuario} — {u.nome}
              </option>
            ))}
          </select>
          <label className="marcar">
            <input type="checkbox" checked={filtros.alertas} onChange={(e) => mudar({ alertas: e.target.checked })} />
            {aba.alerta}
          </label>
          <div className="filtros__espaco" />
          <button className="btn btn--primario" onClick={exportar} disabled={exportando || total === 0}>
            {exportando ? 'Gerando Excel…' : 'Exportar Excel'}
          </button>
        </div>

        {erro && <div className="aviso" role="alert">{erro}</div>}

        <Cartao
          titulo={aba.rotulo}
          subtitulo={aba.descricao}
          acoes={
            dados && total > 0 ? (
              <span className="tenue">
                {numero(de)}–{numero(ate)} de {numero(total)}
              </span>
            ) : undefined
          }
        >
          <div className={`tabela-wrap ${carregando ? 'carregando-tabela' : ''}`} aria-busy={carregando}>
            {!dados ? (
              <div className="vazio">Carregando…</div>
            ) : dados.itens.length === 0 ? (
              <div className="vazio">Nenhum registro com estes filtros.</div>
            ) : filtros.tipo === 'login' ? (
              <TabelaLogins itens={dados.itens as RegistroLogin[]} />
            ) : filtros.tipo === 'contas' ? (
              <TabelaContas itens={dados.itens as RegistroConta[]} />
            ) : (
              <TabelaSessoes itens={dados.itens as RegistroSessao[]} />
            )}
          </div>
          {paginas > 1 && (
            <div className="paginacao">
              <button
                className="btn btn--pequeno"
                disabled={filtros.pagina <= 1 || carregando}
                onClick={() => irParaPagina(filtros.pagina - 1)}
              >
                ← Anterior
              </button>
              <span>
                Página {filtros.pagina} de {paginas}
              </span>
              <button
                className="btn btn--pequeno"
                disabled={filtros.pagina >= paginas || carregando}
                onClick={() => irParaPagina(filtros.pagina + 1)}
              >
                Próxima →
              </button>
            </div>
          )}
        </Cartao>
      </main>
      <Rodape />
    </>
  );
}

function TabelaLogins({ itens }: { itens: RegistroLogin[] }) {
  return (
    <table className="tabela">
      <thead>
        <tr>
          <th>Data e hora</th>
          <th>Usuário informado</th>
          <th>Resultado</th>
          <th>IP</th>
        </tr>
      </thead>
      <tbody>
        {itens.map((i) => (
          <tr key={i.id} className={i.sucesso ? '' : 'linha--alerta'}>
            <td className="nowrap">{dataHoraBr(i.em)}</td>
            <td>
              <span className="sigla">{i.usuario}</span>
              {i.nome ? <small className="tenue linha-sessoes">{i.nome}</small> : <small className="tenue linha-sessoes">conta inexistente</small>}
            </td>
            <td>
              <span className={`chip ${i.sucesso ? 'chip--ativo' : 'chip--inativo'}`}>{i.sucesso ? 'Sucesso' : 'Falhou'}</span>
            </td>
            <td className="tenue">{i.ip ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TabelaContas({ itens }: { itens: RegistroConta[] }) {
  return (
    <table className="tabela">
      <thead>
        <tr>
          <th>Data e hora</th>
          <th>Quem fez</th>
          <th>Ação</th>
          <th>Conta afetada</th>
          <th>Detalhes</th>
          <th>IP</th>
        </tr>
      </thead>
      <tbody>
        {itens.map((i) => (
          <tr key={i.id}>
            <td className="nowrap">{dataHoraBr(i.em)}</td>
            <td><span className="sigla">{i.ator}</span></td>
            <td>{i.acaoRotulo}</td>
            <td><span className="sigla">{i.alvo}</span></td>
            <td>{i.detalhes || <span className="tenue">—</span>}</td>
            <td className="tenue">{i.ip ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TabelaSessoes({ itens }: { itens: RegistroSessao[] }) {
  return (
    <table className="tabela">
      <thead>
        <tr>
          <th>Usuário</th>
          <th>Início</th>
          <th>Fim</th>
          <th>Tempo de uso</th>
          <th>Como terminou</th>
          <th>IP · navegador</th>
        </tr>
      </thead>
      <tbody>
        {itens.map((i) => (
          <tr key={i.id} className={i.motivo === 'revogada' ? 'linha--alerta' : ''}>
            <td>
              <span className="sigla">{i.usuario}</span>
              <small className="tenue linha-sessoes">{i.nome}</small>
            </td>
            <td className="nowrap">{dataHoraBr(i.iniciadaEm)}</td>
            <td className="nowrap">{i.encerradaEm ? dataHoraBr(i.encerradaEm) : <span className="chip chip--ativo">em andamento</span>}</td>
            <td className="nowrap">{duracao(i.usoSegundos)}</td>
            <td>
              {i.motivoRotulo ? (
                <span className={i.motivo === 'revogada' ? 'chip chip--inativo' : ''}>{i.motivoRotulo}</span>
              ) : (
                <span className="tenue">—</span>
              )}
            </td>
            <td className="tenue" title={i.navegadorCompleto ?? undefined}>
              {i.ip ?? '—'}
              <small className="linha-sessoes">{i.navegador || '—'}</small>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
