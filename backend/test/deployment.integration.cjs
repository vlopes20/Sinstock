require('../scripts/project-paths.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const mysql = require('mysql2/promise');
const { projectRoot } = require('../scripts/project-paths.cjs');
const { mysqlConfig } = require('../scripts/mysql-config.cjs');

test(
  'fresh migrations, production bootstrap, compiled server outside cwd and backup restore',
  { timeout: 180000 },
  async () => {
    const database = 'sinstock_test_deploy_' + randomBytes(8).toString('hex');
    assert.match(database, /^sinstock_test_deploy_[a-f0-9]+$/);
    const config = mysqlConfig();
    const db = await mysql.createConnection({ ...config, database: undefined });
    await fs.mkdir(path.join(projectRoot, '.tmp'), { recursive: true });
    const temporary = await fs.mkdtemp(
      path.join(projectRoot, '.tmp', 'deploy-'),
    );
    let created = false,
      server;
    const source = new URL(process.env.DATABASE_URL);
    source.pathname = '/' + database;
    const env = {
      ...process.env,
      DATABASE_URL: source.href,
      NODE_ENV: 'production',
    };
    const run = (args, extra = {}) =>
      execFileSync(process.execPath, args, {
        cwd: projectRoot,
        env: { ...env, ...extra },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 120000,
      });
    try {
      await db.query(
        'CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
        [database],
      );
      created = true;
      run([require.resolve('prisma/build/index.js'), 'migrate', 'deploy']);
      // migrate deploy is idempotent; neither reset nor db push is used.
      run([require.resolve('prisma/build/index.js'), 'migrate', 'deploy']);
      const [[triggers]] = await db.execute(
        'SELECT COUNT(*) AS n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?',
        [database],
      );
      assert.equal(Number(triggers.n), 4);
      const file = path.join(temporary, 'credentials.json');
      env.BOOTSTRAP_ADMIN_FILE = file;
      const password = randomBytes(24).toString('base64url');
      await fs.writeFile(
        file,
        JSON.stringify({ email: 'admin@example.test', password: 'weak' }),
        { mode: 0o600 },
      );
      assert.throws(() =>
        run(['backend/scripts/bootstrap-admin.cjs', '--production']),
      );
      const [[untouched]] = await db.query('SELECT COUNT(*) AS n FROM ??', [
        database + '.usuarios',
      ]);
      assert.equal(Number(untouched.n), 0);
      await fs.writeFile(
        file,
        JSON.stringify({ email: 'admin@example.test', password }),
        { mode: 0o600 },
      );
      assert.throws(() => run(['backend/scripts/bootstrap-admin.cjs']));
      const execute = require('node:util').promisify(
        require('node:child_process').execFile,
      );
      const attempts = await Promise.all(
        [1, 2].map(() =>
          execute(
            process.execPath,
            ['backend/scripts/bootstrap-admin.cjs', '--production'],
            { cwd: projectRoot, env, timeout: 30000, windowsHide: true },
          ),
        ),
      );
      assert.equal(
        attempts.filter((result) =>
          /Primeiro administrador criado/.test(result.stdout),
        ).length,
        1,
      );
      assert.equal(
        attempts.filter((result) =>
          /Nenhuma conta ou senha/.test(result.stdout),
        ).length,
        1,
      );
      assert.ok(
        attempts.every(
          (result) =>
            !result.stdout.includes(password) &&
            !result.stderr.includes(password),
        ),
      );
      await db.changeUser({ database });
      const [[before]] = await db.query(
        'SELECT senha_hash FROM usuarios WHERE perfil_id = 1',
      );
      assert.match(
        run(['backend/scripts/bootstrap-admin.cjs', '--production']),
        /Nenhuma conta ou senha/,
      );
      const [[after]] = await db.query(
        'SELECT COUNT(*) AS n, MAX(senha_hash) AS senha_hash FROM usuarios',
      );
      assert.equal(Number(after.n), 1);
      assert.equal(before.senha_hash, after.senha_hash);
      await fs.rm(file);
      // Restore tool creates and removes only its own sinstock_restore_* database.
      const output = path.join(temporary, 'backup');
      run(['backend/scripts/mysql-backup.cjs', 'backup', output]);
      const [snapshot] = await fs.readdir(output);
      assert.match(
        run([
          'backend/scripts/mysql-backup.cjs',
          'verify',
          path.join(output, snapshot),
        ]),
        /corresponde ao original/,
      );
      const net = require('node:net');
      const listener = net.createServer();
      await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
      const port = listener.address().port;
      await new Promise((resolve) => listener.close(resolve));
      server = spawn(
        process.execPath,
        [path.join(projectRoot, 'dist/main.js')],
        {
          cwd: os.tmpdir(),
          windowsHide: true,
          stdio: 'ignore',
          env: {
            ...env,
            PORT: String(port),
            TRUST_PROXY: 'loopback',
            JWT_SECRET: randomBytes(48).toString('base64url'),
            FRONTEND_URL: 'https://inventory.example.test/frontend/',
            CORS_ORIGIN: 'https://inventory.example.test',
            SMTP_ENABLED: 'true',
            SMTP_HOST: 'smtp.example.test',
            SMTP_PORT: '587',
            SMTP_SECURE: 'false',
            SMTP_USER: 'dummy',
            SMTP_PASS: 'dummy',
            SMTP_FROM: 'test@example.test',
          },
        },
      );
      const base = `http://127.0.0.1:${port}`;
      let ready = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        if (server.exitCode !== null)
          throw new Error('Compiled production server exited before readiness');
        try {
          ready = (await fetch(base + '/health/ready')).ok;
        } catch {}
        if (ready) break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      assert.ok(ready, 'production readiness');
      assert.equal((await fetch(base + '/frontend/')).status, 200);
      assert.equal((await fetch(base + '/api')).status, 404);
      assert.equal((await fetch(base + '/.env')).status, 404);
      const login = await fetch(base + '/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'admin@example.test', senha: password }),
      });
      assert.equal(login.status, 201);
    } finally {
      if (server && server.exitCode === null) {
        const closed = new Promise((resolve) => server.once('exit', resolve));
        server.kill('SIGTERM');
        await closed;
      }
      if (created) await db.query('DROP DATABASE ??', [database]);
      await db.end();
      await fs.rm(temporary, { recursive: true, force: true });
    }
  },
);
