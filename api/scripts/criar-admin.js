// Cria uma conta de administrador (ou promove uma conta existente a administrador).
// Uso: npm run criar-admin -- <usuario> ["Nome completo"]
// A senha é lida do terminal (não fica no histórico do shell). Para automação, defina NEW_PASSWORD.
// Promover uma conta existente redefine a senha dela e encerra as sessões abertas.
import readline from 'node:readline';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';
import { config } from '../src/config.js';
import { migrar } from '../src/db/migrate.js';

const usuario = process.argv[2]?.trim().toLowerCase();
const nome = process.argv[3]?.trim() || 'Administrador do Sistema';

if (!usuario || !/^[a-z0-9._-]{3,50}$/.test(usuario)) {
  console.error('Uso: npm run criar-admin -- <usuario> ["Nome completo"]');
  console.error('O usuário deve ter de 3 a 50 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.');
  process.exit(1);
}

function perguntar(texto) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    rl.question(texto, (s) => {
      rl.close();
      process.stdout.write('\n');
      resolve(s);
    });
    rl._writeToOutput = () => {}; // não ecoa a senha
  });
}

async function lerSenha() {
  if (process.env.NEW_PASSWORD) return process.env.NEW_PASSWORD;
  const senha = await perguntar('Senha do administrador: ');
  const confirmacao = await perguntar('Confirme a senha: ');
  if (senha !== confirmacao) {
    console.error('As senhas não conferem.');
    process.exit(1);
  }
  return senha;
}

const senha = await lerSenha();
if (!senha || senha.length < 6 || Buffer.byteLength(senha, 'utf8') > 72) {
  console.error('A senha deve ter de 6 a 72 caracteres.');
  process.exit(1);
}

// Garante que o banco já tem o perfil administrador (caso a API ainda não tenha reiniciado).
await migrar();

const hash = await bcrypt.hash(senha, config.bcryptCusto);
// Conta, encerramento das sessões abertas com a senha anterior e auditoria, juntos (transação).
const cliente = await pool.connect();
let rows;
try {
  await cliente.query('BEGIN');
  ({ rows } = await cliente.query(
    `INSERT INTO usuarios (usuario, nome, perfil, senha_hash) VALUES ($1, $2, 'administrador', $3)
     ON CONFLICT (usuario) DO UPDATE
       SET perfil = 'administrador', ativo = TRUE, senha_hash = EXCLUDED.senha_hash,
           sessao_versao = usuarios.sessao_versao + 1
     RETURNING id, (xmax = 0) AS criado`,
    [usuario, nome, hash],
  ));
  await cliente.query(
    "UPDATE sessoes SET encerrada_em = now(), motivo = 'revogada' WHERE usuario_id = $1 AND encerrada_em IS NULL",
    [rows[0].id],
  );
  await cliente.query(
    "INSERT INTO auditoria_usuarios (ator, acao, alvo, detalhes) VALUES ('(terminal)', $1, $2, $3)",
    [rows[0].criado ? 'criar' : 'promover_admin', usuario, { perfil: 'administrador' }],
  );
  await cliente.query('COMMIT');
} catch (err) {
  await cliente.query('ROLLBACK').catch(() => undefined);
  throw err;
} finally {
  cliente.release();
}
await pool.end();
console.log(
  rows[0].criado
    ? `Administrador "${usuario}" criado.`
    : `Usuário "${usuario}" já existia: agora é administrador ativo, com a nova senha.`,
);
