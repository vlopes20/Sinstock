// Run only as a one-off administrative job, never in the web service.
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { bootstrapConfig } = require('./bootstrap-policy.cjs');

async function main() {
  const args = ['--production', '--northflank-initial'];
  bootstrapConfig(process.env, args);
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.DEPLOYMENT_TOPOLOGY !== 'northflank'
  )
    throw new Error('Job exclusivo da instalação inicial Northflank.');
  const directory = await mkdtemp(path.join(tmpdir(), 'sinstock-bootstrap-'));
  const file = path.join(directory, 'admin.json');
  try {
    await writeFile(
      file,
      JSON.stringify({
        email: process.env.BOOTSTRAP_ADMIN_EMAIL,
        password: process.env.BOOTSTRAP_ADMIN_PASSWORD,
      }),
      { mode: 0o600, flag: 'wx' },
    );
    const env = { ...process.env, BOOTSTRAP_ADMIN_FILE: file };
    delete env.BOOTSTRAP_ADMIN_EMAIL;
    delete env.BOOTSTRAP_ADMIN_PASSWORD;
    delete process.env.BOOTSTRAP_ADMIN_EMAIL;
    delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
    const code = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [path.join(__dirname, 'bootstrap-admin.cjs'), ...args],
        {
          env,
          stdio: ['ignore', 'inherit', 'inherit'],
          windowsHide: true,
        },
      );
      child.once('error', reject);
      child.once('exit', (status) => resolve(status ?? 1));
    });
    process.exitCode = code;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch(() => {
  console.error(
    'Bootstrap Northflank recusado. Verifique job, TLS, hostname e segredos temporários.',
  );
  process.exitCode = 1;
});
