import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';

const exec = promisify(execFile);
const processQuery = "$pset=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name; $ids=@($pset | Where-Object { $_.Name -match 'ollama|runner|llama|ggml' } | ForEach-Object { $_.ProcessId }); for($depth=0;$depth -lt 3;$depth++){ $ids+=@($pset | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }); $ids=@($ids | Select-Object -Unique) }; Get-Process -Id $ids -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,WorkingSet64,PrivateMemorySize64 | ConvertTo-Json -Compress";

export async function sampleLocalResources(label) {
  const [gpu, ram] = await Promise.allSettled([
    exec('nvidia-smi', ['--query-gpu=name,memory.total,memory.used,memory.free', '--format=csv,noheader,nounits'], { windowsHide: true }),
    exec('powershell', ['-NoProfile', '-Command', processQuery], { windowsHide: true }),
  ]);
  let processRam;
  try { processRam = ram.status === 'fulfilled' ? JSON.parse(ram.value.stdout || '[]') : { unavailable: String(ram.reason) }; }
  catch { processRam = { unavailable: 'Process sample was not valid JSON' }; }
  return { at: new Date().toISOString(), label, systemFreeBytes: os.freemem(), systemTotalBytes: os.totalmem(), gpu: gpu.status === 'fulfilled' ? gpu.value.stdout.trim() : { unavailable: String(gpu.reason) }, processRam };
}
