import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ErroApi } from '../lib/api';
import type { Filtros, Painel, Usuario } from '../lib/tipos';
import { NOME_SETOR } from '../lib/dominio';
import { dataBr, horaBr, numero } from '../lib/formato';
import BarraFiltros, { intervaloDoPreset, MenuExportar, type Preset } from '../components/BarraFiltros';
import Indicadores from '../components/Indicadores';
import Cartao from '../components/Cartao';
import TabelaSetores from '../components/TabelaSetores';
import ListaComentarios from '../components/ListaComentarios';
import Rodape from '../components/Rodape';
import GraficoLikert from '../charts/GraficoLikert';
import GraficoResolucao from '../charts/GraficoResolucao';
import GraficoEvolucao from '../charts/GraficoEvolucao';
import GraficoHorario from '../charts/GraficoHorario';
import GraficoSetores from '../charts/GraficoSetores';

// Renovação completa periódica (reserva) e consulta rápida que detecta avaliações novas.
const ATUALIZAR_A_CADA_MS = 2 * 60 * 1000;
const VERIFICAR_NOVAS_A_CADA_MS = 10 * 1000;

interface Props {
  usuario: Usuario;
  onSessaoExpirada: (mensagem?: string) => void;
}

export default function PainelPagina({ usuario, onSessaoExpirada }: Props) {
  const [preset, setPreset] = useState<Preset>('30d');
  const [filtros, setFiltros] = useState<Filtros>({ ...intervaloDoPreset('30d')!, setor: null });
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);
  const [exportando, setExportando] = useState<string | null>(null);
  const raiz = useRef<HTMLDivElement>(null);

  const carregar = useCallback(
    async (f: Filtros, automatico = false) => {
      try {
        const p = await api.painel(f, automatico);
        setPainel(p);
        setErro(null);
        setAtualizadoEm(new Date());
      } catch (e) {
        if (e instanceof ErroApi && e.status === 401) return onSessaoExpirada(e.message);
        setErro(e instanceof Error ? e.message : 'Falha ao carregar os dados.');
      }
    },
    [onSessaoExpirada],
  );

  useEffect(() => {
    carregar(filtros);
    const t = setInterval(() => carregar(filtros, true), ATUALIZAR_A_CADA_MS);
    return () => clearInterval(t);
  }, [filtros, carregar]);

  // Tempo real: quando chega avaliação nova do totem, recarrega em até ~10 s. Só com a aba visível.
  const marcador = useRef<string | null>(null);
  useEffect(() => {
    let ativo = true;
    async function verificar() {
      if (document.visibilityState !== 'visible') return;
      try {
        const { marcador: atual } = await api.marcadorDados();
        if (!ativo) return;
        if (marcador.current !== null && atual !== marcador.current) carregar(filtros, true);
        marcador.current = atual;
      } catch (e) {
        if (ativo && e instanceof ErroApi && e.status === 401) onSessaoExpirada(e.message);
        // Falha passageira (rede, API reiniciando): tenta de novo no próximo ciclo.
      }
    }
    verificar();
    const t = setInterval(verificar, VERIFICAR_NOVAS_A_CADA_MS);
    document.addEventListener('visibilitychange', verificar);
    return () => {
      ativo = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', verificar);
    };
  }, [filtros, carregar, onSessaoExpirada]);

  async function exportar(tipo: 'pdf' | 'excel') {
    if (!painel || !raiz.current) return;
    setExportando(tipo === 'pdf' ? 'Gerando PDF…' : 'Gerando Excel…');
    try {
      if (tipo === 'excel') await api.baixarExcel(filtros);
      else {
        const { exportarPdf } = await import('../lib/exportarPdf');
        await exportarPdf(painel, usuario, raiz.current);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha na exportação.');
    } finally {
      setExportando(null);
    }
  }

  const total = painel?.indicadores.total ?? 0;
  const setorRotulo = filtros.setor ? `${filtros.setor} · ${NOME_SETOR[filtros.setor]}` : 'Todos os setores';

  return (
    <>
      <main className="conteudo" ref={raiz}>
        <div className="titulo-pagina">
          <div>
            <h1>Avaliação do atendimento</h1>
            <p>
              {dataBr(filtros.inicio)} a {dataBr(filtros.fim)} · {setorRotulo}
              {painel && ` · ${numero(total)} avaliações`}
            </p>
          </div>
          {atualizadoEm && (
            <span className="atualizado">
              <span className="ponto" aria-hidden /> Atualizado às {horaBr(atualizadoEm)} · em tempo real
            </span>
          )}
        </div>

        <BarraFiltros
          filtros={filtros}
          preset={preset}
          onChange={(f, p) => {
            setFiltros(f);
            setPreset(p);
          }}
          exportar={<MenuExportar onExcel={() => exportar('excel')} onPdf={() => exportar('pdf')} ocupado={exportando} />}
        />

        {erro && <div className="aviso" role="alert">{erro}</div>}

        {!painel ? (
          <div className="carregando">
            <div className="spinner" aria-hidden />
            <span>Carregando indicadores…</span>
          </div>
        ) : (
          <>
            <Indicadores ind={painel.indicadores} />

            <div className="grade">
              <Cartao
                className="c12"
                exportId="likert"
                titulo="Como os servidores avaliaram o atendimento"
                subtitulo="Distribuição das respostas das perguntas 1 a 4, da melhor (azul) à pior (vermelho)"
              >
                <GraficoLikert perguntas={painel.perguntas} total={total} />
              </Cartao>

              <Cartao
                className="c5"
                exportId="resolucao"
                titulo="A demanda foi solucionada?"
                subtitulo="Pergunta 5 · solução ou encaminhamento pelo setor responsável"
              >
                <GraficoResolucao opcoes={painel.resolucao.opcoes} total={total} />
              </Cartao>

              <Cartao className="c7" exportId="evolucao" titulo="Evolução diária" subtitulo="Volume de avaliações e índice de satisfação por dia">
                <GraficoEvolucao serie={painel.serieDiaria} />
              </Cartao>

              <Cartao
                className="c7"
                exportId="setores"
                titulo="Satisfação por setor responsável"
                subtitulo="Respostas positivas nas perguntas 2 a 4 · ordenado da maior para a menor"
              >
                <GraficoSetores setores={painel.porSetor} />
              </Cartao>

              <Cartao className="c5" exportId="horario" titulo="Horários de maior procura" subtitulo="Avaliações registradas por hora do dia">
                <GraficoHorario porHora={painel.porHora} />
              </Cartao>

              <Cartao className="c12" titulo="Indicadores por setor" subtitulo="Clique no nome da coluna para ordenar">
                <TabelaSetores setores={painel.porSetor} />
              </Cartao>

              <Cartao className="c12" titulo="O que os servidores disseram" subtitulo="Comentários opcionais deixados no totem">
                <ListaComentarios comentarios={painel.comentarios} />
              </Cartao>
            </div>
          </>
        )}
      </main>
      <Rodape />
    </>
  );
}
