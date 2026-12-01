import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ErroApi } from '../lib/api';
import type { Conta, Perfil, ResumoSessoes, Usuario } from '../lib/tipos';
import { dataHoraBr, duracao } from '../lib/formato';
import Cartao from '../components/Cartao';
import CampoSenha from '../components/CampoSenha';
import Modal from '../components/Modal';
import Rodape from '../components/Rodape';

const SENHA_MINIMA = 6;

const PERFIS_PADRAO: Record<Perfil, string> = {
  atendimento: 'Atendimento',
  assessoria_tecnica: 'Assessoria Técnica',
  administrador: 'Administrador',
};

type Modo = null | { tipo: 'novo' } | { tipo: 'editar'; conta: Conta } | { tipo: 'senha'; conta: Conta };

interface Props {
  usuario: Usuario;
  onSessaoExpirada: (mensagem?: string) => void;
}

export default function UsuariosPagina({ usuario, onSessaoExpirada }: Props) {
  const [contas, setContas] = useState<Conta[] | null>(null);
  const [perfis, setPerfis] = useState<Record<Perfil, string>>(PERFIS_PADRAO);
  const [resumo, setResumo] = useState<ResumoSessoes | null>(null);
  const [modo, setModo] = useState<Modo>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);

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
    setModo(null);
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
          <Cartao
            className="c12"
            titulo="Contas"
            subtitulo="Contas desativadas não conseguem entrar, mas o histórico é preservado"
            acoes={
              <button className="btn btn--primario" onClick={() => setModo({ tipo: 'novo' })} aria-haspopup="dialog">
                <span aria-hidden>＋</span> Novo usuário
              </button>
            }
          >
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
                              <button className="btn btn--pequeno" onClick={() => setModo({ tipo: 'editar', conta: c })} aria-haspopup="dialog">
                                Editar
                              </button>
                              {!propria && (
                                <>
                                  <button className="btn btn--pequeno" onClick={() => setModo({ tipo: 'senha', conta: c })} aria-haspopup="dialog">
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

        </div>

        {modo?.tipo === 'novo' && (
          <FormNovo perfis={perfis} onConcluir={concluir} onSessaoExpirada={onSessaoExpirada} onCancelar={() => setModo(null)} />
        )}
        {modo?.tipo === 'editar' && (
          <FormEditar
            key={modo.conta.id}
            conta={modo.conta}
            propria={modo.conta.usuario === usuario.usuario}
            perfis={perfis}
            onConcluir={concluir}
            onSessaoExpirada={onSessaoExpirada}
            onCancelar={() => setModo(null)}
          />
        )}
        {modo?.tipo === 'senha' && (
          <FormSenha
            key={modo.conta.id}
            conta={modo.conta}
            onConcluir={concluir}
            onSessaoExpirada={onSessaoExpirada}
            onCancelar={() => setModo(null)}
          />
        )}
      </main>
      <Rodape />
    </>
  );
}

interface FormProps {
  onConcluir: (mensagem: string) => void;
  onSessaoExpirada: (mensagem?: string) => void;
  onCancelar: () => void;
}

/** Erro de um formulário: 401 encerra a sessão; o resto aparece dentro do modal. */
function mensagemErro(err: unknown, padrao: string, onSessaoExpirada: (m?: string) => void): string | null {
  if (err instanceof ErroApi && err.status === 401) {
    onSessaoExpirada(err.message);
    return null;
  }
  return err instanceof Error ? err.message : padrao;
}

function Erro({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return (
    <div className="erro" role="alert">
      <span aria-hidden>⚠️</span>
      <span>{texto}</span>
    </div>
  );
}

function Acoes({ enviando, desabilitado, rotulo, rotuloEnviando, onCancelar }: {
  enviando: boolean;
  desabilitado: boolean;
  rotulo: string;
  rotuloEnviando: string;
  onCancelar: () => void;
}) {
  return (
    <div className="modal__acoes">
      <button type="button" className="btn" onClick={onCancelar} disabled={enviando}>
        Cancelar
      </button>
      <button className="btn btn--primario" disabled={enviando || desabilitado}>
        {enviando ? rotuloEnviando : rotulo}
      </button>
    </div>
  );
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
  if (new TextEncoder().encode(senha).length > 72) return 'A senha deve ter no máximo 72 caracteres.';
  if (senha !== confirmacao) return 'A confirmação não confere com a senha.';
  return null;
}

function FormNovo({ perfis, onConcluir, onSessaoExpirada, onCancelar }: FormProps & { perfis: Record<Perfil, string> }) {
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
      setProblema(mensagemErro(err, 'Não foi possível criar a conta.', onSessaoExpirada));
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Novo usuário" subtitulo="O usuário poderá trocar a senha depois, em Alterar senha" onFechar={onCancelar} bloqueado={enviando}>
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
        <Erro texto={problema} />
        <Acoes
          enviando={enviando}
          desabilitado={!usuario.trim() || !nome.trim() || !senha || !confirmacao}
          rotulo="Criar conta"
          rotuloEnviando="Criando…"
          onCancelar={onCancelar}
        />
      </form>
    </Modal>
  );
}

function FormEditar({
  conta,
  propria,
  perfis,
  onConcluir,
  onSessaoExpirada,
  onCancelar,
}: FormProps & { conta: Conta; propria: boolean; perfis: Record<Perfil, string> }) {
  const [nome, setNome] = useState(conta.nome);
  const [perfil, setPerfil] = useState<Perfil>(conta.perfil);
  const [problema, setProblema] = useState<string | null>(null);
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
      setProblema(mensagemErro(err, 'Não foi possível salvar as alterações.', onSessaoExpirada));
      setEnviando(false);
    }
  }

  return (
    <Modal titulo={`Editar "${conta.usuario}"`} subtitulo="O nome de usuário não pode ser alterado" onFechar={onCancelar} bloqueado={enviando}>
      <form onSubmit={enviar} noValidate>
        <div className="campo">
          <label htmlFor="editar-nome">Nome</label>
          <input id="editar-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} required />
        </div>
        <SeletorPerfil valor={perfil} onChange={setPerfil} perfis={perfis} desabilitado={propria} />
        {propria && <p className="campo__ajuda">Você não pode alterar o próprio perfil.</p>}
        <Erro texto={problema} />
        <Acoes
          enviando={enviando}
          desabilitado={!mudou || nome.trim().length < 2}
          rotulo="Salvar alterações"
          rotuloEnviando="Salvando…"
          onCancelar={onCancelar}
        />
      </form>
    </Modal>
  );
}

function FormSenha({ conta, onConcluir, onSessaoExpirada, onCancelar }: FormProps & { conta: Conta }) {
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
      setProblema(mensagemErro(err, 'Não foi possível redefinir a senha.', onSessaoExpirada));
      setEnviando(false);
    }
  }

  return (
    <Modal titulo={`Redefinir senha de "${conta.usuario}"`} subtitulo={conta.nome} onFechar={onCancelar} bloqueado={enviando}>
      <form onSubmit={enviar} noValidate>
        <CampoSenha
          id="redef-senha"
          rotulo="Nova senha"
          valor={senha}
          onChange={setSenha}
          autoComplete="new-password"
          ajuda={`Mínimo de ${SENHA_MINIMA} caracteres. As sessões abertas desta conta serão encerradas.`}
        />
        <CampoSenha id="redef-confirmacao" rotulo="Confirmar nova senha" valor={confirmacao} onChange={setConfirmacao} autoComplete="new-password" />
        <Erro texto={problema} />
        <Acoes enviando={enviando} desabilitado={!senha || !confirmacao} rotulo="Redefinir senha" rotuloEnviando="Salvando…" onCancelar={onCancelar} />
      </form>
    </Modal>
  );
}
