const { projectRoot } = require('./project-paths.cjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');

async function main() {
  const production = process.env.NODE_ENV === 'production';
  const url = new URL(process.env.DATABASE_URL);
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    (production && !process.argv.includes('--production'))
  ) {
    throw new Error(
      'Bootstrap exige MySQL local; produção exige --production e arquivo protegido.',
    );
  }
  const connection = await mysql.createConnection(
    require('./mysql-config.cjs').mysqlConfig(),
  );
  try {
    // Serialize concurrent CLI invocations before checking for an administrator.
    const [[lock]] = await connection.query(
      "SELECT GET_LOCK(CONCAT(DATABASE(), ':bootstrap'), 10) AS acquired",
    );
    if (Number(lock.acquired) !== 1) throw new Error('Bootstrap ocupado.');
    await connection.beginTransaction();
    const [existing] = await connection.query(
      `SELECT u.id FROM usuarios u JOIN perfis p ON p.id = u.perfil_id
       WHERE u.perfil_id = 1 OR JSON_EXTRACT(p.permissoes, '$.admin') = true
       OR JSON_EXTRACT(p.permissoes, '$.todas') = true LIMIT 1`,
    );
    if (existing.length) {
      await connection.rollback();
      console.log(
        'Já existe um administrador. Nenhuma conta ou senha foi alterada.',
      );
      return;
    }
    let supplied = {};
    if (production) {
      const file = process.env.BOOTSTRAP_ADMIN_FILE;
      if (!file) throw new Error('Forneça BOOTSTRAP_ADMIN_FILE protegido.');
      const stat = await fs.lstat(file);
      if (
        !stat.isFile() ||
        stat.size > 4096 ||
        (process.platform !== 'win32' && stat.mode & 0o077)
      )
        throw new Error(
          'Arquivo de bootstrap deve ser regular, privado (0600) e até 4KB.',
        );
      supplied = JSON.parse(await fs.readFile(file, 'utf8'));
      if (
        typeof supplied.email !== 'string' ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supplied.email) ||
        typeof supplied.password !== 'string' ||
        supplied.password.length < 16 ||
        new Set(supplied.password).size < 8
      )
        throw new Error(
          'Arquivo exige email e password forte com pelo menos 16 caracteres.',
        );
    }
    const email =
      supplied.email ||
      process.env.BOOTSTRAP_ADMIN_EMAIL ||
      'admin@sinstock.local';
    const senha =
      supplied.password ||
      process.env.BOOTSTRAP_ADMIN_PASSWORD ||
      randomBytes(18).toString('base64url');
    if (senha.length < 8 || Buffer.byteLength(senha, 'utf8') > 72)
      throw new Error(
        'Senha deve ter ao menos 8 caracteres e no máximo 72 bytes.',
      );
    await connection.execute(
      'INSERT IGNORE INTO perfis (id, nome, permissoes) VALUES (1, ?, ?), (2, ?, ?)',
      [
        'Administrador',
        JSON.stringify({ admin: true, todas: true }),
        'Operador',
        JSON.stringify({ operacoes: true }),
      ],
    );
    await connection.execute(
      'INSERT INTO usuarios (nome, email, senha_hash, perfil_id, ativo) VALUES (?, ?, ?, 1, true)',
      [
        production ? 'Administrador' : 'Administrador local',
        email.trim().toLowerCase(),
        await bcrypt.hash(senha, 12),
      ],
    );
    // Never print credentials into CI or tool logs. This ignored file is for the local developer.
    if (!production) {
      const destination = path.join(projectRoot, '.tmp/admin-local.json');
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(
        destination,
        JSON.stringify(
          { email, senha, acesso: 'http://localhost:3000/frontend/' },
          null,
          2,
        ) + '\n',
        { mode: 0o600, flag: 'wx' },
      );
    }
    await connection.commit();
    console.log(
      production
        ? 'Primeiro administrador criado. Remova o arquivo temporário de credenciais.'
        : 'Administrador local criado. Credenciais em .tmp/admin-local.json (não versionado).',
    );
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}
main().catch(() => {
  console.error(
    'Bootstrap recusado ou indisponível. Verifique modo, arquivo privado, banco e permissões; nenhuma senha foi redefinida.',
  );
  process.exitCode = 1;
});
