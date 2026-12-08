// Exercise the actual installed n8n against a fresh, isolated local user folder.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join, basename } from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:net';
import { randomBytes, createHash } from 'node:crypto';

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const cli = option('--n8n') ?? process.env.N8N_CLI;
if (!cli) throw new Error('Provide --n8n <existing n8n/bin/n8n> or N8N_CLI. Nothing is downloaded.');
const project = resolve(option('--project') ?? '.');
const workflowFile = resolve(project, option('--workflow') ?? 'workflows/automatic-schedule-preview.json');
if (!['automatic-schedule-preview.json', 'automatic-schedule-model-preview.json'].includes(basename(workflowFile))) throw new Error('This isolated harness accepts only the two local preview workflows, never the X/Calendar template.');
const numberOfRuns = Number(option('--runs') ?? '2');
if (![1, 2].includes(numberOfRuns)) throw new Error('--runs must be 1 or 2.');
const usesModel = basename(workflowFile) === 'automatic-schedule-model-preview.json';
const workflowSource = await readFile(workflowFile, 'utf8');
const workflowSha256 = createHash('sha256').update(workflowSource).digest('hex');
const contract = JSON.parse(await readFile(resolve(project, 'workflows/data-table-contracts.json'), 'utf8'));
const folder = resolve('.runtime', `native-preview-${Date.now()}`);
await mkdir(folder, { recursive: true });
const workflowSnapshot = join(folder, basename(workflowFile));
await writeFile(workflowSnapshot, workflowSource);
const brokerPort = await new Promise((accept, reject) => {
  const server = createServer();
  server.on('error', reject);
  server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => accept(port)); });
});
const env = { ...process.env, DB_TYPE: 'sqlite', DB_SQLITE_DATABASE: 'database.sqlite', DB_TABLE_PREFIX: '', N8N_USER_FOLDER: folder, N8N_ENCRYPTION_KEY: randomBytes(32).toString('hex'), N8N_RUNNERS_BROKER_PORT: String(brokerPort), N8N_LICENSE_ACTIVATION_KEY: '', N8N_DIAGNOSTICS_ENABLED: 'false', N8N_VERSION_NOTIFICATIONS_ENABLED: 'false', N8N_PERSONALIZATION_ENABLED: 'false' };
// n8n 2.49.8's execute command omits the Data Table module lifecycle.
// Initialize that installed native module in this test process, as server mode does.
// No installed file is patched; this compatibility bootstrap is local to the harness.
const runner = join(folder, 'n8n-cli-with-data-tables.cjs');
await writeFile(runner, `const {createRequire}=require('node:module');\nconst installed=createRequire(${JSON.stringify(resolve(cli))});\ninstalled('reflect-metadata');\ninstalled('../dist/config');\nconst {Execute}=installed('../dist/commands/execute.js');\nconst init=Execute.prototype.init;\nExecute.prototype.init=async function(){await init.call(this);await this.moduleRegistry.initModules(this.instanceSettings.instanceType,['data-table']);};\ninstalled(${JSON.stringify(resolve(cli))});\n`);
const nodes = [{ id: 'manual', name: 'Manual', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} }];
const connections = {};
let previous = 'Manual';
for (const [i, table] of contract.tables.entries()) {
  const name = `Create ${table.name}`;
  nodes.push({ id: `table-${i}`, name, type: 'n8n-nodes-base.dataTable', typeVersion: 1.1, position: [(i + 1) * 220, 0], parameters: { resource: 'table', operation: 'create', tableName: table.name, columns: { column: Object.entries(table.columns).map(([name, type]) => ({ name, type })) }, options: { createIfNotExists: true } } });
  connections[previous] = { main: [[{ node: name, type: 'main', index: 0 }]] };
  previous = name;
}
const bootstrap = { name: 'Isolated preview table bootstrap', active: false, nodes, connections, settings: { executionOrder: 'v1', timezone: 'Asia/Tokyo' } };
const bootstrapFile = join(folder, 'bootstrap.json');
await writeFile(bootstrapFile, JSON.stringify(bootstrap, null, 2));

async function n8n(name, arguments_) {
  const output = await new Promise((accept, reject) => {
    const child = spawn(process.execPath, [runner, ...arguments_], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', data => { log += data; });
    child.stderr.on('data', data => { log += data; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`${name} timed out; inspect ${folder}`)); }, 120_000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('exit', code => { clearTimeout(timer); code === 0 ? accept(log) : reject(Object.assign(new Error(`${name} failed (${code}); inspect ${join(folder, `${name}.log`)}`), { log })); });
  }).catch(async error => { await writeFile(join(folder, `${name}.log`), error.log ?? error.message); delete error.log; throw error; });
  await writeFile(join(folder, `${name}.log`), output);
  return output;
}
function execution(log) {
  for (const match of log.matchAll(/(?:^|\n)(\{)/g)) {
    const start = match.index + (log[match.index] === '\n' ? 1 : 0);
    try { return JSON.parse(log.slice(start).trim()); } catch { /* Keep looking past diagnostic lines. */ }
  }
  throw new Error('n8n did not emit a complete raw execution result.');
}
function query(callback) {
  const db = new DatabaseSync(join(folder, '.n8n/database.sqlite'), { readOnly: true });
  try { return callback(db); } finally { db.close(); }
}
await n8n('import-bootstrap', ['import:workflow', '--input', bootstrapFile]);
await n8n('import-preview', ['import:workflow', '--input', workflowSnapshot]);
const ids = query(db => db.prepare('SELECT id,name FROM workflow_entity').all());
const bootstrapId = ids.find(row => row.name === bootstrap.name)?.id;
const previewId = ids.find(row => row.name !== bootstrap.name)?.id;
if (!bootstrapId || !previewId) throw new Error('Isolated workflow imports were not found.');
const initialized = execution(await n8n('bootstrap', ['execute', '--id', bootstrapId, '--rawOutput']));
if (initialized.status !== 'success') throw new Error('Native table bootstrap execution was not successful.');
const results = [];
for (let run = 1; run <= numberOfRuns; run++) {
  const result = execution(await n8n(`preview-${run}`, ['execute', '--id', previewId, '--rawOutput']));
  const resultData = result.data?.resultData;
  const last = resultData?.lastNodeExecuted;
  const output = resultData?.runData?.[last]?.at(-1)?.data?.main?.[0]?.[0]?.json;
  if (result.status !== 'success' || output?.status !== 'preview-ready') throw new Error(`Native preview ${run} did not finish preview-ready; inspect logs in ${folder}`);
  const visible = output.events?.[0];
  if (output.events?.length !== 1 || visible.date !== '2026-12-15' || visible.location !== 'SHIBUYA WWW X' || 'end' in visible || 'start' in visible || 'endDate' in visible || output.calendarPlan !== undefined) throw new Error('Native activity preview must show one date without Calendar transport boundaries.');
  // The command/result seam retains the transport payload; the terminal view does not.
  const internal = resultData.runData?.Dispatch?.at(-1)?.data?.main?.[0]?.[0]?.json?.result;
  const plan = internal?.calendarPlan?.[0];
  if (internal?.calendarPlan?.length !== 1 || plan.payload.start.date !== '2026-12-15' || plan.payload.end.date !== '2026-12-16') throw new Error('Internal one-day Calendar boundary is invalid.');
  for (const supportedText of ['開場／開演：18:15／19:00', '前方抽選：11月14日14:00〜11月23日23:59', '一般発売：11月27日20:00〜12月15日19:00']) {
    if (!visible.description.includes(supportedText)) throw new Error(`Native screenshot omitted a labelled schedule: ${supportedText}`);
  }
  results.push({ run, status: output.status, eventId: plan.eventId, date: visible.date, internalTransportCheck: 'passed', preview: visible });
}
if (results.length === 2 && results[0].eventId !== results[1].eventId) throw new Error('Replay changed Event identity.');
const rowCounts = query(db => {
  const tables = db.prepare('SELECT id,name FROM data_table').all();
  return tables.map(({ id, name }) => {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Unexpected native table identifier.');
    return { table: name, count: db.prepare(`SELECT COUNT(*) AS count FROM "data_table_user_${id}"`).get().count };
  });
});
if (rowCounts.length !== 4 || rowCounts.some(table => table.count !== 1)) throw new Error('Screenshot replay must retain one row in each of the four native tables.');
const report = { checkedAt: new Date().toISOString(), runtime: 'installed n8n', workflow: basename(workflowFile), workflowSha256, usesModel, compatibilityBootstrap: 'initialize native data-table module omitted by installed CLI execute command; installed files unchanged', scope: `isolated local screenshot ${usesModel ? 'with actual Ollama inference' : 'with supplied extraction'}; no X or Calendar writes`, folder, runs: results, rowCounts };
await writeFile(join(folder, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
