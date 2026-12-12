/**
 * Runs the database integration suite against a disposable PostgreSQL container, then removes it.
 *   node scripts/run-integration.js                          (integration suite)
 *   node scripts/run-integration.js --script=scripts/benchmark-retrieval.ts   (run one script against the same database)
 * Environment: Q2C_TEST_DB_PORT or Q2C_TEST_PG_PORT (default 55432), Q2C_CONTAINER_CLI (podman or docker, default podman),
 * Q2C_TEST_DB_IMAGE (default postgres:18-alpine), Q2C_KEEP_TEST_DB=1 to leave the container running.
 * It never reads DATABASE_URL, so the development database is not touched.
 */
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const port = String(process.env.Q2C_TEST_DB_PORT ?? process.env.Q2C_TEST_PG_PORT ?? 55432);
const cli = process.env.Q2C_CONTAINER_CLI ?? 'podman';
const image = process.env.Q2C_TEST_DB_IMAGE ?? 'postgres:18-alpine';
const name = `q2c-test-db-${port}`;
const url = `postgresql://postgres:postgres@127.0.0.1:${port}/q2c_test?schema=public`;
const run = (command, args, options = {}) => spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32', ...options });
const quiet = (args) => spawnSync(cli, args, { encoding: 'utf8', shell: process.platform === 'win32' });
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

if (!/^\d{4,5}$/.test(port)) { console.error('Q2C_TEST_DB_PORT must be a port number'); process.exit(2); }
quiet(['rm', '-f', name]);
const started = quiet(['run', '-d', '--name', name, '-e', 'POSTGRES_PASSWORD=postgres', '-e', 'POSTGRES_DB=q2c_test', '-p', `127.0.0.1:${port}:5432`, image]);
if (started.status !== 0) {
  quiet(['rm', '-f', name]);
  console.error(`Could not start the test database on port ${port}. Pick another with Q2C_TEST_DB_PORT.\n` + (started.stderr || started.stdout));
  process.exit(2);
}

let status = 1;
try {
  let ready = false;
  for (let attempt = 0; attempt < 60 && !ready; attempt++) {
    sleep(1000);
    ready = quiet(['exec', name, 'pg_isready', '-U', 'postgres', '-d', 'q2c_test', '-h', '127.0.0.1']).status === 0;
  }
  if (!ready) throw new Error('Test database did not become ready');
  const env = { ...process.env, DATABASE_URL: url, TEST_DATABASE_URL: url };
  const cwd = path.join(__dirname, '..');
  if (run('npx', ['prisma', 'migrate', 'deploy'], { env, cwd }).status !== 0) throw new Error('Migrations failed');
  const script = process.argv.slice(2).find(arg => arg.startsWith('--script='));
  status = (script
    ? run('node', ['-r', './tests/regression/register-paths.js', '-r', 'ts-node/register', script.slice('--script='.length)], { env: { ...env, TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs","moduleResolution":"node"}' }, cwd })
    : run('npm', ['run', 'test:integration', '--', ...process.argv.slice(2)], { env, cwd })).status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  if (process.env.Q2C_KEEP_TEST_DB !== '1') quiet(['rm', '-f', name]);
}
process.exit(status);
