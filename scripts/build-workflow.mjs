import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { screenshotCycle } from '../fixtures/screenshot-cycle.mjs';
import { TABLE_COLUMNS, TABLES } from '../src/coordinator.mjs';

const core = (await readFile(new URL('../src/coordinator.mjs', import.meta.url), 'utf8')).replace(/^export /gm, '');
const eventView = (await readFile(new URL('../src/event-preview.mjs', import.meta.url), 'utf8')).replace(/^export /gm, '');
const nodes = [], connections = {};
function node(name, type, typeVersion, parameters, position, extra = {}) {
  nodes.push({ id: name.toLowerCase().replaceAll(' ', '-'), name, type: `n8n-nodes-base.${type}`, typeVersion, parameters, position, ...extra });
}
function connect(from, to, index = 0) {
  const main = (connections[from] ??= { main: [] }).main;
  while (main.length <= index) main.push([]);
  main[index].push({ node: to, type: 'main', index: 0 });
}
node('Manual Preview', 'manualTrigger', 1, {}, [0, 0]);
node('Labelled Input', 'code', 2, { mode: 'runOnceForAllItems', jsCode: `// Screenshot-derived fixture; replace only with a reviewed cycle input.\nreturn [{json: { input: ${JSON.stringify(screenshotCycle())} }}];` }, [220, 0]);
node('Start Cycle', 'code', 2, { mode: 'runOnceForAllItems', jsCode: `${core}\nreturn [{json: { state: startCycle($input.first().json.input) }}];` }, [440, 0]);
node('Dispatch', 'code', 2, { mode: 'runOnceForAllItems', jsCode: `${core}\nconst frame = $input.first().json;\nreturn [{json: nextStep(frame.state, frame.response)}];` }, [660, 0]);
node('Route Command', 'switch', 3.2, { mode: 'expression', numberOutputs: 3, output: "={{ $json.done || $json.halted ? 2 : $json.command.type === 'table.get' ? 0 : 1 }}" }, [880, 0]);
const table = { __rl: true, mode: 'name', value: '={{ $json.command.table }}' };
const filters = { conditions: [{ keyName: 'key', condition: 'eq', keyValue: '={{ $json.command.key }}' }] };
node('Read Data Table', 'dataTable', 1.1, { resource: 'row', operation: 'get', dataTableId: table, matchType: 'allConditions', filters, returnAll: true }, [1100, -180], { alwaysOutputData: true, onError: 'continueRegularOutput' });
node('Persist Data Table', 'dataTable', 1.1, {
  resource: 'row', operation: 'upsert', dataTableId: table, matchType: 'allConditions', filters,
  columns: { mappingMode: 'defineBelow', value: Object.fromEntries(Object.keys(TABLE_COLUMNS).map(key => [key, `={{ $json.command.row.${key} }}`])), schema: Object.entries(TABLE_COLUMNS).map(([id, type]) => ({ id, displayName: id, type, required: false, defaultMatch: false, display: true, canBeUsedToMatch: true })), matchingColumns: [], attemptToConvertTypes: false, convertFieldsToString: false }, options: {},
}, [1100, 120], { alwaysOutputData: true, onError: 'continueRegularOutput' });
const acknowledge = `const frame = $('Dispatch').itemMatching(0).json;
const rows = $input.all().map(item => item.json);
const failure = rows.find(row => row.error);
return [{json: {state: frame.state, response: failure ? {error: typeof failure.error === 'string' ? failure.error : JSON.stringify(failure.error)} : {rows: rows.filter(row => typeof row.key === 'string')}}}];`;
node('Acknowledge Read', 'code', 2, { mode: 'runOnceForAllItems', jsCode: acknowledge }, [1320, -180]);
node('Acknowledge Persistence', 'code', 2, { mode: 'runOnceForAllItems', jsCode: acknowledge }, [1320, 120]);
node('Preview Or Retained Failure', 'code', 2, { mode: 'runOnceForAllItems', jsCode: `${eventView}
const frame = $input.first().json;
const view = toEventPreview(frame.done ? frame.result : {...frame.state.result, status:'halted', error:frame.error});
if (!frame.done) view.technicalRecovery = {resumeState:frame.state};
return [{json:view}];` }, [1100, 360]);
connect('Manual Preview', 'Labelled Input'); connect('Labelled Input', 'Start Cycle'); connect('Start Cycle', 'Dispatch'); connect('Dispatch', 'Route Command');
connect('Route Command', 'Read Data Table', 0); connect('Route Command', 'Persist Data Table', 1); connect('Route Command', 'Preview Or Retained Failure', 2);
connect('Read Data Table', 'Acknowledge Read'); connect('Persist Data Table', 'Acknowledge Persistence'); connect('Acknowledge Read', 'Dispatch'); connect('Acknowledge Persistence', 'Dispatch');
const workflow = { name: 'Automatic Schedule — disabled text preview', active: false, nodes, connections, settings: { executionOrder: 'v1', timezone: 'Asia/Tokyo', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all' }, pinData: {}, tags: [] };
await mkdir(new URL('../workflows/', import.meta.url), { recursive: true });
await writeFile(new URL('../workflows/automatic-schedule-preview.json', import.meta.url), JSON.stringify(workflow, null, 2) + '\n');

// Keep the screenshot preview credentialless. Import this separate, inactive
// template only when X entitlement and its actual wire contract are available.
const xWorkflow = JSON.parse(JSON.stringify(workflow));
xWorkflow.name = 'Automatic Schedule — disabled X intake template';
const xInput = { version: 1, namespace: 'automatic-schedule-x', sourceId: 'sukiiro_drop', cycleId: 'set-at-execution', retrievedAt: 'set-at-execution', intake: {
  kind: 'x', contract: { verified: false, fieldsParameter: 'tweet.fields', longTextPath: 'note_tweet.text', referencesField: 'referenced_tweets', editHistoryField: 'edit_history_tweet_ids' },
  bounds: { maxPages: 5, maxPosts: 3200, pageSize: 100, startTime: 'set-at-execution' },
} };
xWorkflow.nodes.find(n => n.name === 'Labelled Input').parameters.jsCode = `// STOP: no X entitlement or wire contract is assumed. Leave verified:false until a bounded authorized probe confirms every configured field. Configure a Bearer Auth credential on X Read Only HTTP; never paste tokens here.\nconst input = ${JSON.stringify(xInput)};\ninput.cycleId = 'x:' + Date.now();\ninput.retrievedAt = new Date().toISOString();\ninput.intake.bounds.startTime = new Date(Date.now() - 30*86400000).toISOString();\nreturn [{json:{input}}];`;
xWorkflow.nodes.find(n => n.name === 'Route Command').parameters = { mode: 'expression', numberOutputs: 4, output: "={{ $json.done || $json.halted ? 3 : $json.command.type === 'table.get' ? 0 : $json.command.type === 'table.upsert' ? 1 : 2 }}" };
xWorkflow.connections['Route Command'].main = [
  [{ node: 'Read Data Table', type: 'main', index: 0 }], [{ node: 'Persist Data Table', type: 'main', index: 0 }],
  [{ node: 'X Read Only HTTP', type: 'main', index: 0 }], [{ node: 'Preview Or Retained Failure', type: 'main', index: 0 }],
];
xWorkflow.nodes.push({ id: 'x-read-only-http', name: 'X Read Only HTTP', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [1100, -420], onError: 'continueRegularOutput', parameters: {
  method: 'GET', url: '={{ $json.command.request.url }}', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth',
  sendQuery: true, specifyQuery: 'json', jsonQuery: '={{ JSON.stringify($json.command.request.query) }}',
  options: { timeout: 30000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } },
} });
xWorkflow.nodes.push({ id: 'acknowledge-x-http', name: 'Acknowledge X HTTP', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1320, -420], parameters: { mode: 'runOnceForAllItems', jsCode: `const frame = $('Dispatch').itemMatching(0).json;
const response = $input.first().json;
return [{json:{state:frame.state,response:response.error ? {error:typeof response.error === 'string' ? response.error : JSON.stringify(response.error)} : {statusCode:response.statusCode,headers:response.headers ?? {},body:response.body}}}];` } });
xWorkflow.connections['X Read Only HTTP'] = { main: [[{ node: 'Acknowledge X HTTP', type: 'main', index: 0 }]] };
xWorkflow.connections['Acknowledge X HTTP'] = { main: [[{ node: 'Dispatch', type: 'main', index: 0 }]] };
await writeFile(new URL('../workflows/automatic-schedule-x-intake.json', import.meta.url), JSON.stringify(xWorkflow, null, 2) + '\n');

const setupNodes = [{ id: 'setup-manual', name: 'Manual Table Setup', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} }];
const setupConnections = {};
let setupPrevious = 'Manual Table Setup';
for (const [index, tableName] of Object.values(TABLES).entries()) {
  const name = `Create ${tableName}`;
  setupNodes.push({ id: `create-table-${index}`, name, type: 'n8n-nodes-base.dataTable', typeVersion: 1.1, position: [(index + 1) * 240, 0], parameters: { resource: 'table', operation: 'create', tableName, columns: { column: Object.entries(TABLE_COLUMNS).map(([name, type]) => ({ name, type })) }, options: { createIfNotExists: true } } });
  setupConnections[setupPrevious] = { main: [[{ node: name, type: 'main', index: 0 }]] };
  setupPrevious = name;
}
await writeFile(new URL('../workflows/setup-data-tables.json', import.meta.url), JSON.stringify({ name: 'Automatic Schedule — manual four-table setup', active: false, nodes: setupNodes, connections: setupConnections, settings: workflow.settings, pinData: {}, tags: [] }, null, 2) + '\n');
await writeFile(new URL('../workflows/data-table-contracts.json', import.meta.url), JSON.stringify({ version: 1, tables: Object.values(TABLES).map(name => ({ name, columns: TABLE_COLUMNS, domainKey: 'key', matching: 'allConditions', uniqueness: 'single-writer prerequisite; no database uniqueness guarantee' })) }, null, 2) + '\n');
console.log('Generated inactive native preview, X intake template, four-table setup and shared table contracts.');
// Model calls are native credentialless localhost HTTP, independent of X auth.
function withModelRoute(base, name, inputCode) {
  const out=JSON.parse(JSON.stringify(base));out.name=name;
  if(inputCode)out.nodes.find(n=>n.name==='Labelled Input').parameters.jsCode=inputCode;
  const hasX=out.nodes.some(n=>n.name==='X Read Only HTTP');
  out.nodes.find(n=>n.name==='Route Command').parameters={mode:'expression',numberOutputs:hasX?6:5,output:hasX?"={{ $json.done || $json.halted ? 5 : $json.command.type === 'table.get' ? 0 : $json.command.type === 'table.upsert' ? 1 : $json.command.type.startsWith('source.') ? 2 : $json.command.type === 'model.ps' ? 3 : 4 }}":"={{ $json.done || $json.halted ? 4 : $json.command.type === 'table.get' ? 0 : $json.command.type === 'table.upsert' ? 1 : $json.command.type === 'model.ps' ? 2 : 3 }}"};
  const target=n=>[{node:n,type:'main',index:0}];
  out.connections['Route Command'].main=[target('Read Data Table'),target('Persist Data Table'),...(hasX?[target('X Read Only HTTP')]:[]),target('Local Ollama Read HTTP'),target('Local Ollama HTTP'),target('Preview Or Retained Failure')];
  // n8n hides dependent body fields when sendBody is an expression in imported JSON.
  // Separate GET and POST commands so this parent parameter is a literal boolean.
  out.nodes.push({id:'local-ollama-read-http',name:'Local Ollama Read HTTP',type:'n8n-nodes-base.httpRequest',typeVersion:4.4,position:[1100,-650],onError:'continueRegularOutput',parameters:{method:'GET',url:'={{ $json.command.request.url }}',sendHeaders:false,sendBody:false,options:{timeout:240000,response:{response:{fullResponse:true,neverError:true,responseFormat:'json'}}}}});
  out.nodes.push({id:'local-ollama-http',name:'Local Ollama HTTP',type:'n8n-nodes-base.httpRequest',typeVersion:4.4,position:[1100,-800],onError:'continueRegularOutput',parameters:{method:'POST',url:'={{ $json.command.request.url }}',sendHeaders:false,sendBody:true,contentType:'json',specifyBody:'json',jsonBody:'={{ JSON.stringify($json.command.request.body ?? {}) }}',options:{timeout:240000,response:{response:{fullResponse:true,neverError:true,responseFormat:'json'}}}}});
  out.nodes.push({id:'acknowledge-model-http',name:'Acknowledge Model HTTP',type:'n8n-nodes-base.code',typeVersion:2,position:[1320,-650],parameters:{mode:'runOnceForAllItems',jsCode:`const frame = $('Dispatch').itemMatching(0).json; const r=$input.first().json; return [{json:{state:frame.state,response:r.error?{error:typeof r.error==='string'?r.error:JSON.stringify(r.error)}:{statusCode:r.statusCode,headers:r.headers??{},body:r.body}}}];`}});
  out.connections['Local Ollama Read HTTP']={main:[target('Acknowledge Model HTTP')]};out.connections['Local Ollama HTTP']={main:[target('Acknowledge Model HTTP')]};out.connections['Acknowledge Model HTTP']={main:[target('Dispatch')]};return out;
}
const modelSettings={name:'qwen3.5:9b-q4_K_M',numCtx:8192,numPredict:2500,maxInputBytes:14000};
const modelInput=screenshotCycle();delete modelInput.extraction;modelInput.model=modelSettings;
await writeFile(new URL('../workflows/automatic-schedule-model-preview.json',import.meta.url),JSON.stringify(withModelRoute(workflow,'Automatic Schedule — disabled local Qwen screenshot benchmark preview',`// Actual local inference on a screenshot-derived text transcription, never actual X. No Calendar writes.\nreturn [{json:{input:${JSON.stringify(modelInput)}}}];`),null,2)+'\n');
const integrated=withModelRoute(xWorkflow,'Automatic Schedule — disabled X + Qwen template');
integrated.nodes.find(n=>n.name==='Labelled Input').parameters.jsCode+=`\n// Model enabled only after verified X intake; this template remains inactive.\n`;
// Insert model config before returning the input (verified:false remains intact).
integrated.nodes.find(n=>n.name==='Labelled Input').parameters.jsCode=integrated.nodes.find(n=>n.name==='Labelled Input').parameters.jsCode.replace('return [{json:{input}}];',`input.model=${JSON.stringify(modelSettings)}; return [{json:{input}}];`);
await writeFile(new URL('../workflows/automatic-schedule-x-model.json',import.meta.url),JSON.stringify(integrated,null,2)+'\n');

// Separate future sync template: existing screenshot/model previews stay credentialless.
const full = JSON.parse(JSON.stringify(integrated));
full.name = 'Automatic Schedule — disabled X + Qwen + Calendar template';
const fullInput = full.nodes.find(n => n.name === 'Labelled Input');
fullInput.parameters.jsCode = fullInput.parameters.jsCode.replace('return [{json:{input}}];', `input.identityMatching=true;
input.calendarSync={enabled:false,gates:{xAccess:false,oauthVerified:false,qualityValidated:false,allWritersSerialized:false}};
// Expected primary is fixed in the coordinator: primary-user@example.com.
// Keep every gate false until the corresponding deployment evidence exists.
return [{json:{input}}];`);
full.nodes.push({ id: 'disabled-three-day-schedule', name: 'Disabled Three Day Schedule', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.4, disabled: true, position: [0, -220], parameters: { rule: { interval: [{ field: 'days', daysInterval: 3, triggerAtHour: 9, triggerAtMinute: 0 }] } } });
full.connections['Disabled Three Day Schedule'] = { main: [[{ node: 'Labelled Input', type: 'main', index: 0 }]] };
const target = name => [{ node: name, type: 'main', index: 0 }];
full.nodes.find(n => n.name === 'Route Command').parameters = {
  mode: 'expression', numberOutputs: 12,
  output: "={{ $json.done || $json.halted ? 8 : $json.command.type === 'table.get' ? 0 : $json.command.type === 'table.upsert' ? 1 : $json.command.type.startsWith('source.') ? 2 : $json.command.type === 'model.ps' ? 3 : ['model.extract','model.unload'].includes($json.command.type) ? 4 : ['calendar.getPrimary','calendar.get'].includes($json.command.type) ? 5 : ['calendar.insert','calendar.patch'].includes($json.command.type) ? 6 : ['table.findEvents','table.findJobs'].includes($json.command.type) ? 7 : $json.command.type === 'media.prepare' ? 10 : $json.command.type.startsWith('spotify.') ? 11 : 9 }}",
};
full.connections['Route Command'].main = [target('Read Data Table'), target('Persist Data Table'), target('X Read Only HTTP'), target('Local Ollama Read HTTP'), target('Local Ollama HTTP'), target('Google Calendar Read HTTP'), target('Google Calendar OAuth2 HTTP'), target('Find Source Events'), target('Preview Or Retained Failure'), target('Unsupported Command'),target('Prepare Setlist Media'),target('Prepare Spotify Request')];
full.nodes.push({ id: 'find-source-events', name: 'Find Source Events', type: 'n8n-nodes-base.dataTable', typeVersion: 1.1, position: [1100, 600], alwaysOutputData: true, onError: 'continueRegularOutput', parameters: {
  resource: 'row', operation: 'get', dataTableId: table, matchType: 'allConditions', returnAll: true,
  filters: { conditions: [{ keyName: 'source_id', condition: 'eq', keyValue: '={{ $json.command.sourceId }}' }] },
} });
full.nodes.push({ id: 'acknowledge-source-events', name: 'Acknowledge Source Events', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1320, 600], parameters: { mode: 'runOnceForAllItems', jsCode: acknowledge } });
full.connections['Find Source Events'] = { main: [target('Acknowledge Source Events')] };
full.connections['Acknowledge Source Events'] = { main: [target('Dispatch')] };
full.nodes.push({ id: 'google-calendar-read-http', name: 'Google Calendar Read HTTP', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [1100, -1000], onError: 'continueRegularOutput', parameters: {
  method: 'GET', url: '={{ $json.command.request.url }}',
  authentication: 'predefinedCredentialType', nodeCredentialType: 'googleCalendarOAuth2Api',
  sendHeaders: true, specifyHeaders: 'json', jsonHeaders: '={{ JSON.stringify($json.command.request.headers ?? {}) }}', sendBody: false,
  options: { timeout: 30000, redirect: { redirect: { followRedirects: false } }, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } },
} });
full.nodes.push({ id: 'google-calendar-oauth2-http', name: 'Google Calendar OAuth2 HTTP', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [1100, -1150], onError: 'continueRegularOutput', parameters: {
  method: '={{ $json.command.request.method }}', url: '={{ $json.command.request.url }}',
  authentication: 'predefinedCredentialType', nodeCredentialType: 'googleCalendarOAuth2Api',
  sendHeaders: true, specifyHeaders: 'json', jsonHeaders: '={{ JSON.stringify($json.command.request.headers ?? {}) }}',
  sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.command.request.body ?? {}) }}',
  options: { timeout: 30000, redirect: { redirect: { followRedirects: false } }, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } },
} });
full.nodes.push({ id: 'acknowledge-calendar-http', name: 'Acknowledge Calendar HTTP', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1320, -900], parameters: { mode: 'runOnceForAllItems', jsCode: `const frame = $('Dispatch').itemMatching(0).json;
const r = $input.first().json;
return [{json:{state:frame.state,command:frame.command,response:r.error ? {error:typeof r.error==='string'?r.error:JSON.stringify(r.error)} : {statusCode:r.statusCode,headers:r.headers??{},body:r.body}}}];` } });
full.connections['Google Calendar Read HTTP'] = { main: [target('Acknowledge Calendar HTTP')] };
full.connections['Google Calendar OAuth2 HTTP'] = { main: [target('Acknowledge Calendar HTTP')] };
full.connections['Acknowledge Calendar HTTP'] = { main: [target('Dispatch')] };
full.nodes.push({ id: 'unsupported-command', name: 'Unsupported Command', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1100, 850], parameters: { mode: 'runOnceForAllItems', jsCode: `${eventView}
const frame = $input.first().json;
const view = toEventPreview({...frame.state.result, status:'halted', error:'Unsupported native command'});
view.technicalRecovery = {command:frame.command, resumeState:frame.state};
return [{json:view}];` } });

// Dedicated credentialless original-media route; never uses X/Calendar credentials.
full.nodes.push({id:'prepare-setlist-media',name:'Prepare Setlist Media',type:'n8n-nodes-base.code',typeVersion:2,position:[1100,1000],parameters:{mode:'runOnceForAllItems',jsCode:`const frame=$input.first().json,c=frame.command;
if(c.type!=='media.prepare'||!Array.isArray(c.media)||!c.media.length||c.media.length>Math.min(c.limits?.maxImages??0,4)||!Number.isInteger(c.limits?.maxBytes)||c.limits.maxBytes<1||c.limits.maxBytes>8388608)throw new Error('invalid-media-command');
for(const m of c.media)if(typeof m.url!=='string'||!/^https:\\/\\/pbs\\.twimg\\.com\\/media\\/[A-Za-z0-9_-]+(?:\\.(?:jpg|jpeg|png|webp))?(?:\\?[A-Za-z0-9_=&%-]+)?$/.test(m.url))throw new Error('untrusted-media-url');
return c.media.map((m,index)=>({json:{mediaUrl:m.url,index}}));`}});
full.nodes.push({id:'download-original-setlist-media',name:'Download Original Setlist Media',type:'n8n-nodes-base.httpRequest',typeVersion:4.5,position:[1320,1000],onError:'continueRegularOutput',parameters:{method:'GET',url:'={{ $json.mediaUrl }}',sendHeaders:false,sendBody:false,options:{timeout:60000,redirect:{redirect:{followRedirects:false}},response:{response:{fullResponse:true,neverError:true,responseFormat:'file',outputPropertyName:'data'}}}}});
full.nodes.push({id:'acknowledge-setlist-media',name:'Acknowledge Setlist Media',type:'n8n-nodes-base.code',typeVersion:2,position:[1540,1000],parameters:{mode:'runOnceForAllItems',jsCode:`const frame=$('Dispatch').itemMatching(0).json,items=$input.all(),originals=$('Prepare Setlist Media').all();
try {
 if(items.length!==frame.command.media.length)throw new Error('media-download-incomplete');
 let total=0;const images=[];
 for(let i=0;i<items.length;i++){
  const item=items[i];if(item.json.error)throw new Error(typeof item.json.error==='string'?item.json.error:JSON.stringify(item.json.error));
  if(item.json.statusCode&&item.json.statusCode!==200)throw new Error('media-http:'+item.json.statusCode);
  const mimeType=(item.binary?.data?.mimeType??'').split(';')[0];if(!['image/jpeg','image/png','image/webp'].includes(mimeType))throw new Error('unsupported-media-type');
  const buffer=await this.helpers.getBinaryDataBuffer(i,'data');total+=buffer.length;if(total>frame.command.limits.maxBytes)throw new Error('media-capacity-exceeded');
  images.push({url:originals[i].json.mediaUrl,base64:buffer.toString('base64'),mimeType});
 }
 return [{json:{state:frame.state,response:{images}}}];
}catch(error){return [{json:{state:frame.state,response:{error:error.message}}}];}`}});
full.connections['Prepare Setlist Media']={main:[target('Download Original Setlist Media')]};
full.connections['Download Original Setlist Media']={main:[target('Acknowledge Setlist Media')]};
full.connections['Acknowledge Setlist Media']={main:[target('Dispatch')]};
// Catalog-only OAuth client credentials; no user scopes or playback permissions.
// The connected generator opens the credential gate only after an actual binding.
full.nodes.push({id:'prepare-spotify-request',name:'Prepare Spotify Request',type:'n8n-nodes-base.code',typeVersion:2,position:[1100,1250],parameters:{mode:'runOnceForAllItems',jsCode:`const frame=$input.first().json,c=frame.command;
const artistId='32QUb4ma7QmWGJsKI9I2Sx';
if(c.artistId!==artistId||!['spotify.search','spotify.catalog'].includes(c.type))return [{json:{state:frame.state,response:{error:'invalid-spotify-command'},spotifyDone:true}}];
const catalog=c.type==='spotify.catalog';
const request=catalog?{url:'https://api.spotify.com/v1/artists/'+artistId+'/albums',query:{include_groups:'album,single,appears_on,compilation',limit:10,offset:0}}:c.request;
if(!request||request.url!=='https://api.spotify.com/v1/search'&&!catalog||!catalog&&(request.query?.type!=='track'||request.query?.limit!==10||typeof request.query?.q!=='string'))return [{json:{state:frame.state,response:{error:'invalid-spotify-request'},spotifyDone:true}}];
return [{json:{state:frame.state,request,spotifyDone:false,spotify:{catalog,artistId,allowArtistSearchFallback:c.policy==='spotify-unique-title-v2',stage:catalog?'albums':'search',albums:[],tracks:[],albumIndex:0,requests:0,seen:[],totals:{},searchPages:[],retrievedAt:new Date().toISOString()}}}];`}});
full.nodes.push({id:'spotify-credential-gate',name:'Spotify Credential Gate',type:'n8n-nodes-base.switch',typeVersion:3.2,position:[1320,1250],parameters:{mode:'expression',numberOutputs:3,output:'={{ $json.spotifyDone ? 2 : 1 }}'}});
full.nodes.push({id:'spotify-catalog-http',name:'Spotify Catalog HTTP',type:'n8n-nodes-base.httpRequest',typeVersion:4.5,position:[1540,1250],onError:'continueRegularOutput',parameters:{method:'GET',url:'={{ $json.request.url }}',authentication:'genericCredentialType',genericAuthType:'oAuth2Api',sendQuery:true,specifyQuery:'json',jsonQuery:'={{ JSON.stringify($json.request.query) }}',sendBody:false,options:{timeout:30000,redirect:{redirect:{followRedirects:false}},response:{response:{fullResponse:true,neverError:true,responseFormat:'json'}}}}});
full.nodes.push({id:'spotify-credential-unavailable',name:'Spotify Credential Unavailable',type:'n8n-nodes-base.code',typeVersion:2,position:[1540,1450],parameters:{mode:'runOnceForAllItems',jsCode:`return [{json:{state:$input.first().json.state,response:{error:'needs-spotify-credential'}}}];`}});
full.nodes.push({id:'acknowledge-spotify-catalog',name:'Acknowledge Spotify Catalog',type:'n8n-nodes-base.code',typeVersion:2,position:[1760,1250],parameters:{mode:'runOnceForAllItems',jsCode:`const frame=$('Spotify Credential Gate').itemMatching(0).json,r=$input.first().json,s=frame.spotify;
const done=response=>[{json:{state:frame.state,response,spotifyDone:true}}];
if(r.error)return done({error:'spotify-http-failed'});
if(r.statusCode!==200)return done({error:'spotify-http-status-'+(r.statusCode??'missing'),statusCode:r.statusCode,body:r.body,headers:r.headers??{}});
if(!s.catalog)return done({statusCode:200,body:r.body});
try{
 s.requests++;const b=s.stage==='artist-search'?r.body?.tracks:r.body,q=frame.request.query;
 if(!Array.isArray(b?.items)||!Number.isInteger(b.total)||b.total<0||!Number.isInteger(b.offset)||b.offset!==q.offset||b.offset>1000&&s.stage==='artist-search'||b.limit!==10||b.items.length!==Math.min(10,b.total-b.offset)||b.next!==null&&typeof b.next!=='string')throw new Error('invalid-spotify-page');
 const signature=frame.request.url+'?offset='+q.offset;if(s.seen.includes(signature))throw new Error('repeated-spotify-page');s.seen.push(signature);
 const totalKey=frame.request.url;if(s.totals[totalKey]!==undefined&&s.totals[totalKey]!==b.total)throw new Error('unstable-spotify-total');s.totals[totalKey]=b.total;
 if(s.stage==='artist-search'&&(b.total<1||b.total>1000||s.searchPages.length>=100))throw new Error('spotify-search-capacity-exceeded');
 if(s.stage==='albums')for(const a of b.items){if(!/^[A-Za-z0-9]{22}$/.test(a.id))throw new Error('invalid-spotify-album');if(s.albums.includes(a.id))throw new Error('repeated-spotify-album');s.albums.push(a.id);}
 else for(const t of b.items){
  if(!/^[A-Za-z0-9]{22}$/.test(t.id)||typeof t.name!=='string'||!t.name.trim()||!Array.isArray(t.artists))throw new Error('invalid-spotify-track');
  if(s.stage==='artist-search'&&(!t.artists.length||t.artists.some(a=>a.id!==s.artistId)||t.uri!=='spotify:track:'+t.id||t.external_urls?.spotify!=='https://open.spotify.com/track/'+t.id||s.tracks.some(x=>x.id===t.id)))throw new Error('invalid-spotify-artist-search-track');
  if(t.artists.some(a=>a.id===s.artistId)&&!s.tracks.some(x=>x.id===t.id))s.tracks.push({id:t.id,name:t.name,uri:t.uri,external_urls:t.external_urls,artists:t.artists.map(a=>({id:a.id,name:a.name}))});
 }
 if(s.stage==='artist-search')s.searchPages.push({offset:b.offset,count:b.items.length,total:b.total,nextPresent:b.next!==null,trackIds:b.items.map(t=>t.id)});
 if(s.albums.length>150||s.tracks.length>5000)throw new Error('spotify-catalog-capacity-exceeded');
 const nextOffset=b.offset+b.items.length;
 if(b.next!==null){if(!b.items.length||nextOffset>=b.total)throw new Error('invalid-spotify-pagination');frame.request.query.offset=nextOffset;}
 else{
  if(nextOffset!==b.total)throw new Error('incomplete-spotify-pagination');
  if(s.stage==='artist-search')return done({artistId:s.artistId,complete:false,completeArtistCatalog:false,completeSearchSet:true,coverage:'spotify-artist-search-market',observedAt:new Date().toISOString(),tracks:s.tracks,provenance:{source:'spotify-web-api',url:'https://api.spotify.com/v1/search',query:{q:'artist:透色ドロップ',type:'track',market:'JP',limit:10,offset:0},retrievedAt:s.retrievedAt,paginationComplete:true,complete:false,completeArtistCatalog:false,completeSearchSet:true,coverage:'spotify-artist-search-market',total:b.total,requests:s.searchPages.length,pages:s.searchPages,fallback:{reason:'empty-artist-albums',url:'https://api.spotify.com/v1/artists/'+s.artistId+'/albums',total:0}}});
  if(s.stage==='albums'&&b.total===0&&b.offset===0&&s.seen.length===1&&s.allowArtistSearchFallback){
   s.stage='artist-search';frame.request={url:'https://api.spotify.com/v1/search',query:{q:'artist:透色ドロップ',type:'track',market:'JP',limit:10,offset:0}};
  }else{
   if(s.stage==='tracks')s.albumIndex++;
   if(s.stage==='albums')s.stage='tracks';
   if(s.albumIndex>=s.albums.length)return done({artistId:s.artistId,complete:true,observedAt:new Date().toISOString(),tracks:s.tracks,provenance:{source:'spotify-web-api',url:'https://api.spotify.com/v1/artists/'+s.artistId+'/albums',retrievedAt:s.retrievedAt,paginationComplete:true,albumCount:s.albums.length,requests:s.requests}});
   frame.request={url:'https://api.spotify.com/v1/albums/'+s.albums[s.albumIndex]+'/tracks',query:{limit:10,offset:0}};
  }
 }
 if(s.requests>=200||s.stage==='artist-search'&&s.searchPages.length>=100||s.albums.length>150||s.tracks.length>5000)throw new Error('spotify-catalog-capacity-exceeded');
 return [{json:{...frame,spotify:s,spotifyDone:false}}];
}catch(error){return done({error:error.message,artistId:s.artistId,complete:false,tracks:s.tracks});}`}});
full.nodes.push({id:'spotify-response-route',name:'Spotify Response Route',type:'n8n-nodes-base.switch',typeVersion:3.2,position:[1980,1250],parameters:{mode:'expression',numberOutputs:2,output:'={{ $json.spotifyDone ? 0 : 1 }}'}});
full.connections['Prepare Spotify Request']={main:[target('Spotify Credential Gate')]};
full.connections['Spotify Credential Gate']={main:[target('Spotify Catalog HTTP'),target('Spotify Credential Unavailable'),target('Dispatch')]};
full.connections['Spotify Catalog HTTP']={main:[target('Acknowledge Spotify Catalog')]};
full.connections['Spotify Credential Unavailable']={main:[target('Dispatch')]};
full.connections['Acknowledge Spotify Catalog']={main:[target('Spotify Response Route')]};
full.connections['Spotify Response Route']={main:[target('Dispatch'),target('Spotify Credential Gate')]};
await writeFile(new URL('../workflows/automatic-schedule-x-model-calendar.json', import.meta.url), JSON.stringify(full, null, 2) + '\n');
console.log('Generated inactive full Calendar template; schedule node disabled, production gates false, no credentials embedded.');
