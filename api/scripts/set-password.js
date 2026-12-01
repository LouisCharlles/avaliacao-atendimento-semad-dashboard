// Redefine a senha de um usuário do painel (o hash bcrypt é gravado no banco).
// Uso: npm run set-password -- <usuario>
// A senha é lida do terminal (não fica no histórico do shell). Para automação,
// defina NEW_PASSWORD no ambiente.
import readline from 'node:readline';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';
import { config } from '../src/config.js';
import { migrar } from '../src/db/migrate.js';

const usuario = process.argv[2]?.trim().toLowerCase();
if (!usuario) {
  console.error('Uso: npm run set-password -- <usuario>');
  process.exit(1);
}

async function lerSenha() {
  if (process.env.NEW_PASSWORD) return process.env.NEW_PASSWORD;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    rl.question('Nova senha: ', (s) => {
      rl.close();
      resolve(s);
    });
    rl._writeToOutput = () => {}; // não ecoa a senha
  });
}

const senha = await lerSenha();
if (!senha || senha.length < 6) {
  console.error('\nA senha deve ter pelo menos 6 caracteres.');
  process.exit(1);
}

const hash = await bcrypt.hash(senha, config.bcryptCusto);
// Garante que a tabela de sessões existe (caso a API ainda não tenha reiniciado).
await migrar();
// Senha nova e encerramento das sessões abertas com a senha anterior, juntos (transação).
const cliente = await pool.connect();
let rowCount = 0;
try {
  await cliente.query('BEGIN');
  const r = await cliente.query(
    'UPDATE usuarios SET senha_hash = $1, sessao_versao = sessao_versao + 1 WHERE usuario = $2 RETURNING id',
    [hash, usuario],
  );
  rowCount = r.rowCount;
  if (rowCount) {
    await cliente.query(
      "UPDATE sessoes SET encerrada_em = now(), motivo = 'revogada' WHERE usuario_id = $1 AND encerrada_em IS NULL",
      [r.rows[0].id],
    );
  }
  await cliente.query('COMMIT');
} catch (err) {
  await cliente.query('ROLLBACK').catch(() => undefined);
  throw err;
} finally {
  cliente.release();
}
await pool.end();
if (!rowCount) {
  console.error(`\nUsuário "${usuario}" não encontrado.`);
  process.exit(1);
}
console.log(`\nSenha de "${usuario}" atualizada.`);
