import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ErroApi } from '../lib/api';
import type { Conta, Perfil, ResumoSessoes, Usuario } from '../lib/tipos';
import { dataHoraBr, duracao } from '../lib/formato';
import Cartao from '../components/Cartao';
import CampoSenha from '../components/CampoSenha';
import Rodape from '../components/Rodape';

const SENHA_MINIMA = 6;

const PERFIS_PADRAO: Record<Perfil, string> = {
  atendimento: 'Atendimento',
  assessoria_tecnica: 'Assessoria Técnica',
  administrador: 'Administrador',
};

type Modo = { tipo: 'novo' } | { tipo: 'editar'; conta: Conta } | { tipo: 'senha'; conta: Conta };

interface Props {
  usuario: Usuario;
  onSessaoExpirada: (mensagem?: string) => void;
}

export default function UsuariosPagina({ usuario, onSessaoExpirada }: Props) {
  const [contas, setContas] = useState<Conta[] | null>(null);
  const [perfis, setPerfis] = useState<Record<Perfil, string>>(PERFIS_PADRAO);
  const [resumo, setResumo] = useState<ResumoSessoes | null>(null);
  const [modo, setModo] = useState<Modo>({ tipo: 'novo' });
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);
  const formulario = useRef<HTMLDivElement>(null);

  // O formulário fica abaixo da tabela: ao escolher Editar/Senha, rola até ele.
  useEffect(() => {
    if (modo.tipo !== 'novo') formulario.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [modo]);

  const tratarErro = useCallback(
    (e: unknown, padrao: string) => {
      if (e instanceof ErroApi && e.status === 401) return onSessaoExpirada(e.message);
      setSucesso(null);
      setErro(e instanceof Error ? e.message : padrao);
    },
    [onSessaoExpirada],
  );

  const carregar = useCallback(async () => {
    try {
      const r = await api.usuarios();
      setContas(r.usuarios);
      setPerfis(r.perfis);
      setResumo(r.resumoSessoes);
    } catch (e) {
      tratarErro(e, 'Falha ao carregar os usuários.');
    }
  }, [tratarErro]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  function concluir(mensagem: string) {
    setErro(null);
    setSucesso(mensagem);
    setModo({ tipo: 'novo' });
    carregar();
  }

  async function alternarAtivo(c: Conta) {
    const acao = c.ativo ? 'desativar' : 'reativar';
    if (!window.confirm(`Deseja ${acao} a conta "${c.usuario}"?`)) return;
    setOcupado(c.id);
    try {
      await api.editarUsuario(c.id, { ativo: !c.ativo });
      concluir(`Conta "${c.usuario}" ${c.ativo ? 'desativada' : 'reativada'}.`);
    } catch (e) {
      tratarErro(e, 'Não foi possível alterar a situação da conta.');
    } finally {
      setOcupado(null);
    }
  }

  const ativos = contas?.filter((c) => c.ativo).length ?? 0;

  return (
    <>
      <main className="conteudo">
        <div className="titulo-pagina">
          <div>
            <h1>Usuários do sistema</h1>
            <p>
              Crie contas, ajuste perfis e redefina senhas
              {contas && ` · ${contas.length} contas, ${ativos} ativas`}
            </p>
            {resumo && (
              <p className="tenue">
                {resumo.quantidade > 0 && resumo.usoMedioSegundos !== null
                  ? `Tempo médio de uso por sessão (30 dias): ${duracao(resumo.usoMedioSegundos)} em ${resumo.quantidade} ${resumo.quantidade === 1 ? 'sessão' : 'sessões'}`
                  : 'Ainda não há sessões encerradas nos últimos 30 dias para calcular o tempo médio de uso.'}
              </p>
            )}
          </div>
        </div>

        {erro && <div className="aviso" role="alert">{erro}</div>}
        {sucesso && !erro && (
          <div className="sucesso" role="status">
            <span aria-hidden>✅</span>
            <span>{sucesso}</span>
          </div>
        )}

        <div className="grade">
          <Cartao className="c12" titulo="Contas" subtitulo="Contas desativadas não conseguem entrar, mas o histórico é preservado">
            {!contas ? (
              <div className="vazio">Carregando…</div>
            ) : (
              <div className="tabela-wrap">
                <table className="tabela">
                  <thead>
                    <tr>
                      <th>Usuário</th>
                      <th>Nome</th>
                      <th>Perfil</th>
                      <th>Situação</th>
                      <th title="Abaixo: sessões encerradas nos últimos 30 dias e tempo médio de uso (do login até a última interação)">
                        Último acesso
                      </th>
                      <th><span className="sr-only">Ações</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {contas.map((c) => {
                      const propria = c.usuario === usuario.usuario;
                      return (
                        <tr key={c.id} className={c.ativo ? '' : 'linha--inativa'}>
                          <td>
                            <span className="sigla">{c.usuario}</span>
                            {propria && <span className="chip chip--voce">você</span>}
                          </td>
                          <td className="nome">{c.nome}</td>
                          <td>
                            <span className={`chip ${c.perfil === 'administrador' ? 'chip--admin' : ''}`}>
                              {c.perfilRotulo}
                            </span>
                          </td>
                          <td>
                            <span className={`chip ${c.ativo ? 'chip--ativo' : 'chip--inativo'}`}>
                              {c.ativo ? 'Ativa' : 'Desativada'}
                            </span>
                          </td>
                          <td>
                            {c.ultimoLoginEm ? dataHoraBr(c.ultimoLoginEm) : <span className="tenue">Nunca entrou</span>}
                            {c.sessoes.online && <span className="chip chip--ativo chip--online">online</span>}
                            {c.sessoes.quantidade > 0 && c.sessoes.usoMedioSegundos !== null && (
                              <small className="tenue linha-sessoes">
                                {c.sessoes.quantidade} {c.sessoes.quantidade === 1 ? 'sessão' : 'sessões'} em 30 dias · média{' '}
                                {duracao(c.sessoes.usoMedioSegundos)}
                              </small>
                            )}
                          </td>
                          <td>
                            <div className="acoes">
                              <button className="btn btn--pequeno" onClick={() => setModo({ tipo: 'editar', conta: c })}>
                                Editar
                              </button>
                              {!propria && (
                                <>
                                  <button className="btn btn--pequeno" onClick={() => setModo({ tipo: 'senha', conta: c })}>
                                    Senha
                                  </button>
                                  <button
                                    className={`btn btn--pequeno ${c.ativo ? 'btn--perigo' : ''}`}
                                    disabled={ocupado === c.id}
                                    onClick={() => alternarAtivo(c)}
                                  >
                                    {c.ativo ? 'Desativar' : 'Reativar'}
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Cartao>

          <div className="c6" ref={formulario}>
            {modo.tipo === 'novo' && (
              <FormNovo perfis={perfis} onConcluir={concluir} onErro={tratarErro} />
            )}
            {modo.tipo === 'editar' && (
              <FormEditar
                key={modo.conta.id}
                conta={modo.conta}
                propria={modo.conta.usuario === usuario.usuario}
                perfis={perfis}
                onConcluir={concluir}
                onErro={tratarErro}
                onCancelar={() => setModo({ tipo: 'novo' })}
              />
            )}
            {modo.tipo === 'senha' && (
              <FormSenha
                key={modo.conta.id}
                conta={modo.conta}
                onConcluir={concluir}
                onErro={tratarErro}
                onCancelar={() => setModo({ tipo: 'novo' })}
              />
            )}
          </div>
        </div>
      </main>
      <Rodape />
    </>
  );
}

interface FormProps {
  onConcluir: (mensagem: string) => void;
  onErro: (e: unknown, padrao: string) => void;
}

function SeletorPerfil({
  valor,
  onChange,
  perfis,
  desabilitado,
}: {
  valor: Perfil;
  onChange: (p: Perfil) => void;
  perfis: Record<Perfil, string>;
  desabilitado?: boolean;
}) {
  return (
    <div className="campo">
      <label htmlFor="conta-perfil">Perfil</label>
      <select
        id="conta-perfil"
        className="select select--bloco"
        value={valor}
        disabled={desabilitado}
        onChange={(e) => onChange(e.target.value as Perfil)}
      >
        {(Object.keys(perfis) as Perfil[]).map((p) => (
          <option key={p} value={p}>{perfis[p]}</option>
        ))}
      </select>
      {valor === 'administrador' && !desabilitado && (
        <small className="campo__ajuda">O administrador vê o painel e gerencia todas as contas.</small>
      )}
    </div>
  );
}

function validarSenha(senha: string, confirmacao: string): string | null {
  if (senha.length < SENHA_MINIMA) return `A senha deve ter pelo menos ${SENHA_MINIMA} caracteres.`;
  if (senha !== confirmacao) return 'A confirmação não confere com a senha.';
  return null;
}

function FormNovo({ perfis, onConcluir, onErro }: FormProps & { perfis: Record<Perfil, string> }) {
  const [usuario, setUsuario] = useState('');
  const [nome, setNome] = useState('');
  const [perfil, setPerfil] = useState<Perfil>('atendimento');
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [problema, setProblema] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const p = validarSenha(senha, confirmacao);
    setProblema(p);
    if (p) return;
    setEnviando(true);
    try {
      const login = usuario.trim().toLowerCase();
      await api.criarUsuario({ usuario: login, nome: nome.trim(), perfil, senha });
      onConcluir(`Conta "${login}" criada. Informe a senha ao usuário por um canal seguro.`);
    } catch (err) {
      onErro(err, 'Não foi possível criar a conta.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Cartao titulo="Nova conta" subtitulo="O usuário poderá trocar a senha pela tela de login">
      <form onSubmit={enviar} noValidate>
        <div className="campo">
          <label htmlFor="conta-usuario">Usuário</label>
          <input
            id="conta-usuario"
            autoComplete="off"
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            maxLength={50}
            required
          />
          <small className="campo__ajuda">Letras minúsculas, números, ponto, hífen ou sublinhado.</small>
        </div>
        <div className="campo">
          <label htmlFor="conta-nome">Nome</label>
          <input id="conta-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} required />
        </div>
        <SeletorPerfil valor={perfil} onChange={setPerfil} perfis={perfis} />
        <CampoSenha
          id="conta-senha"
          rotulo="Senha inicial"
          valor={senha}
          onChange={setSenha}
          autoComplete="new-password"
          ajuda={`Mínimo de ${SENHA_MINIMA} caracteres.`}
        />
        <CampoSenha id="conta-confirmacao" rotulo="Confirmar senha" valor={confirmacao} onChange={setConfirmacao} autoComplete="new-password" />
        {problema && <div className="erro" role="alert"><span aria-hidden>⚠️</span><span>{problema}</span></div>}
        <button
          className="btn btn--primario btn--bloco"
          disabled={enviando || !usuario.trim() || !nome.trim() || !senha || !confirmacao}
        >
          {enviando ? 'Criando…' : 'Criar conta'}
        </button>
      </form>
    </Cartao>
  );
}

function FormEditar({
  conta,
  propria,
  perfis,
  onConcluir,
  onErro,
  onCancelar,
}: FormProps & { conta: Conta; propria: boolean; perfis: Record<Perfil, string>; onCancelar: () => void }) {
  const [nome, setNome] = useState(conta.nome);
  const [perfil, setPerfil] = useState<Perfil>(conta.perfil);
  const [enviando, setEnviando] = useState(false);

  const mudou = nome.trim() !== conta.nome || perfil !== conta.perfil;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      const dados: { nome?: string; perfil?: Perfil } = {};
      if (nome.trim() !== conta.nome) dados.nome = nome.trim();
      if (perfil !== conta.perfil) dados.perfil = perfil;
      await api.editarUsuario(conta.id, dados);
      onConcluir(
        `Conta "${conta.usuario}" atualizada.` +
          (dados.perfil ? ' As sessões abertas dela foram encerradas.' : ''),
      );
    } catch (err) {
      onErro(err, 'Não foi possível salvar as alterações.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Cartao titulo={`Editar "${conta.usuario}"`} subtitulo="O nome de usuário não pode ser alterado">
      <form onSubmit={enviar} noValidate>
        <div className="campo">
          <label htmlFor="editar-nome">Nome</label>
          <input id="editar-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoFocus required />
        </div>
        <SeletorPerfil valor={perfil} onChange={setPerfil} perfis={perfis} desabilitado={propria} />
        {propria && <p className="campo__ajuda">Você não pode alterar o próprio perfil.</p>}
        <button className="btn btn--primario btn--bloco" disabled={enviando || !mudou || nome.trim().length < 2}>
          {enviando ? 'Salvando…' : 'Salvar alterações'}
        </button>
        <button type="button" className="login__link" onClick={onCancelar} disabled={enviando}>
          Cancelar
        </button>
      </form>
    </Cartao>
  );
}

function FormSenha({ conta, onConcluir, onErro, onCancelar }: FormProps & { conta: Conta; onCancelar: () => void }) {
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [problema, setProblema] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const p = validarSenha(senha, confirmacao);
    setProblema(p);
    if (p) return;
    setEnviando(true);
    try {
      await api.redefinirSenha(conta.id, senha);
      onConcluir(`Senha de "${conta.usuario}" redefinida. As sessões abertas dela foram encerradas.`);
    } catch (err) {
      onErro(err, 'Não foi possível redefinir a senha.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Cartao titulo={`Redefinir senha de "${conta.usuario}"`} subtitulo={conta.nome}>
      <form onSubmit={enviar} noValidate>
        <CampoSenha
          id="redef-senha"
          rotulo="Nova senha"
          valor={senha}
          onChange={setSenha}
          autoComplete="new-password"
          autoFocus
          ajuda={`Mínimo de ${SENHA_MINIMA} caracteres.`}
        />
        <CampoSenha id="redef-confirmacao" rotulo="Confirmar nova senha" valor={confirmacao} onChange={setConfirmacao} autoComplete="new-password" />
        {problema && <div className="erro" role="alert"><span aria-hidden>⚠️</span><span>{problema}</span></div>}
        <button className="btn btn--primario btn--bloco" disabled={enviando || !senha || !confirmacao}>
          {enviando ? 'Salvando…' : 'Redefinir senha'}
        </button>
        <button type="button" className="login__link" onClick={onCancelar} disabled={enviando}>
          Cancelar
        </button>
      </form>
    </Cartao>
  );
}
