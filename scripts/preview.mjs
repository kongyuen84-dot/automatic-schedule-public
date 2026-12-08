import { runCycle } from '../src/coordinator.mjs';
import { screenshotCycle } from '../fixtures/screenshot-cycle.mjs';
import { writeFile } from 'node:fs/promises';
import { toEventPreview } from '../src/event-preview.mjs';
const rows = new Map();
const tables = { async get(table, key) { return rows.get(`${table}/${key}`) ?? []; }, async upsert(table, key, row) { rows.set(`${table}/${key}`, [row]); return [row]; } };
const result = await runCycle(screenshotCycle(), { tables });
const preview = toEventPreview(result);
const json = JSON.stringify(preview, null, 2) + '\n';
const markdown = '# 活動預覽\n\n本機截圖文字示例，尚未寫入日曆。\n\n' + preview.events.map(event =>
  event.description.split('\n').map(line => line ? `${line}  ` : '').join('\n')
).join('\n\n---\n\n') + '\n';
await writeFile(new URL('../outputs/event-preview.json', import.meta.url), json);
await writeFile(new URL('../outputs/event-preview.md', import.meta.url), markdown);
console.log(json);
