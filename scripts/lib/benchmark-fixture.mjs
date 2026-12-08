import { runCycle, startCycle, nextStep } from '../../src/coordinator.mjs';
import { screenshotCycle } from '../../fixtures/screenshot-cycle.mjs';

export const modelInput = () => { const input = screenshotCycle(); delete input.extraction; input.model = { name: 'qwen3.5:9b-q4_K_M', numCtx: 8192, numPredict: 2500, maxInputBytes: 14000 }; return input; };
const memoryTables = () => { const rows = new Map(); return { async get(table, key) { return rows.get(`${table}/${key}`) ?? []; }, async upsert(table, key, row) { rows.set(`${table}/${key}`, [row]); return [row]; } }; };
export async function extractionRequest() {
  const input = modelInput(), tables = memoryTables();
  let frame = nextStep(startCycle(input));
  while (frame.command?.type !== 'model.extract') {
    if (frame.done || frame.halted) throw new Error('Could not prepare the existing extraction request');
    const command = frame.command;
    const response = command.type === 'model.ps' ? { statusCode: 200, body: { models: [] } } : { rows: command.type === 'table.get' ? await tables.get(command.table, command.key) : await tables.upsert(command.table, command.key, command.row) };
    frame = nextStep(frame.state, response);
  }
  return frame.command.request;
}
export async function evaluateExtraction(response) {
  const result = await runCycle(modelInput(), { tables: memoryTables(), model: { async ps() { return { statusCode: 200, body: { models: [] } }; }, async extract() { return response; }, async unload() { return { statusCode: 200, body: { done: true } }; } } });
  const expected = screenshotCycle().extraction.events[0], actual = result.events[0];
  let correct = 0, incorrect = 0;
  for (const [name, value] of Object.entries(expected.fields)) {
    if (actual?.fields[name]?.normalized === value.normalized) correct++;
    else if (actual?.fields[name]) incorrect++;
  }
  if (actual) incorrect += Object.keys(actual.fields).filter(name => !expected.fields[name]).length;
  const ticketPeriodsCorrect = !!actual && actual.ticketSales.length === expected.ticketSales.length && actual.ticketSales.every((sale, i) => sale.label.normalized === expected.ticketSales[i].label.normalized && sale.period.normalized === expected.ticketSales[i].period.normalized);
  return { hallucinatedCriticalValues: actual ? Object.entries(actual.fields).filter(([name, value]) => ['date', 'show', 'doors', 'performance', 'meetAndGreet'].includes(name) && expected.fields[name]?.normalized !== value.normalized).length : 0, status: result.status, correctFields: correct, incorrectFields: incorrect, expectedFields: Object.keys(expected.fields).length, fieldPrecision: correct + incorrect ? correct / (correct + incorrect) : null, fieldRecall: correct / Object.keys(expected.fields).length, ticketPeriodsCorrect, eventCorrect: correct === Object.keys(expected.fields).length && incorrect === 0 && ticketPeriodsCorrect, previewEligibility: actual ? 1 : 0, reviewItems: result.reviewItems, falseMergeRate: null, limitation: 'One screenshot transcription; validation envelope is the existing Qwen coordinator. This does not activate or prove production support for a candidate model.' };
}
