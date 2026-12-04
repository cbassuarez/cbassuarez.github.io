// Isolated client/audio regression; never connects to the production room.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { WebSocketServer } from 'ws';

const base = new URL('../public/labs/string/', import.meta.url);
const output = resolve(process.env.STRING_PLUCK_EVIDENCE_DIR || '../string-clean-pluck');
await mkdir(output, { recursive: true });
const names = ['script.js', 'bow-controller.js', 'bow-engine.js'];
const hashes = async () => Object.fromEntries(await Promise.all(names.map(async name => [name, createHash('sha256').update(await readFile(new URL(name, base))).digest('hex')])));
const raw = await readFile(new URL('script.js', base), 'utf8');
// Observers wrap the actual function body without changing synthesis statements.
let instrumented = raw.replace(/(^  function playPluck\([^\n]+\n)([\s\S]*?)(^  }$)/m, (_, head, body, tail) => head + `
    const probe=window.__pluckQA;
    const trace={at:performance.now(),who,gain,x:x01,y:y01,identity:deriveIdentity(who),profile:{...PLUCK_TIMBRE},nodes:[],oscillators:[],automation:[]};
    probe.calls.push(trace);probe.current=trace;
    try {
` + body + `
      trace.analyser=audioCtx.createAnalyser();trace.analyser.fftSize=1024;signal.connect(trace.analyser);
    } finally {probe.current=null;}
` + tail);
assert.notEqual(instrumented, raw, 'Expected production pluck function exists');
instrumented = instrumented.replace('  function injectBridgeImpulse(sim, impulse) {', '  function injectBridgeImpulse(sim, impulse) { window.__pluckQA.visualImpulses++;');
const evidence = { startedUtc: new Date().toISOString(), scope: 'Two isolated desktop Chrome processes. Loopback static server serves actual production source with function-entry/native-graph observers; an in-memory WS fixture relays actual client messages. No public requests or backend acceptance claim. Native nodes, passive waveform taps and Worklet messages establish signal generation, not acoustic/human or physical-device acceptance.', sourceBefore: await hashes(), checks: [], errors: [], pass: false };
const clients = [], peers = new Map();
const server = createServer(async (request, response) => {
  const file = new URL(request.url, 'http://local').pathname.split('/').at(-1) || 'index.html';
  if (file === 'favicon.ico') { response.writeHead(204); response.end(); return; }
  try {
    const content = file === 'script.js' ? instrumented : await readFile(new URL(file, base));
    response.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : 'text/html');response.end(content);
  } catch { response.writeHead(404);response.end(); }
});
const socketServer = new WebSocketServer({ server });
const broadcast = (event, except) => { for (const client of peers.keys()) if (client !== except && client.readyState === 1) client.send(JSON.stringify(event)); };
socketServer.on('connection', (socket, request) => {
  const who = new URL(request.url, 'http://local').searchParams.get('who'), id = randomUUID();
  const peer = { who, id, bow: null };peers.set(socket, peer);
  socket.send(JSON.stringify({ type: 'hello', who, bowId: id, bows: [...peers.values()].filter(p => p.bow).map(p => p.bow), members: [...peers.values()].map(p => ({ who:p.who, source:'web' })), cursors: [...peers.values()].map(p => ({ who:p.who, source:'web', x:.5 })), plucks: [], serverNow: Date.now() }));
  broadcast({ type:'join', who, source:'web' }, socket);
  socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (['pluck','cursor'].includes(message.type)) broadcast({ ...message, who, source:'web', t:Date.now() },socket);
    if (message.type === 'bow') { const event={...message,who,id,source:'web',t:Date.now()};peer.bow=message.state==='end'?null:event;broadcast(event,socket); }
    if (message.type === 'ping') socket.send(JSON.stringify({ type:'pong' }));
  });
  socket.on('close', () => { peers.delete(socket);if(peer.bow)broadcast({...peer.bow,state:'end',reason:'disconnect'});broadcast({type:'leave',who}); });
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
evidence.fixtureUrl=`http://127.0.0.1:${port}`;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(callback,label,timeout=7000) { const end=Date.now()+timeout;while(Date.now()<end){if(await callback())return;await sleep(30);}throw new Error('Timed out: '+label); }
function observe(who) {
  localStorage.setItem('prae:string:who',who);
  const p=window.__pluckQA={calls:[],current:null,contexts:[],worklets:[],controllers:[],params:new WeakMap(),down:[],visualImpulses:0};
  let Controller;
  Object.defineProperty(window,'StringBowController',{configurable:true,get:()=>Controller,set:Original=>{Controller=class extends Original{constructor(...args){super(...args);p.controllers.push(this);}};}});
  const Context=window.AudioContext;
  window.AudioContext=class extends Context{constructor(...args){super(...args);p.contexts.push(this);}};
  for(const factory of ['createGain','createOscillator','createWaveShaper','createBiquadFilter','createStereoPanner']) {
    const original=Context.prototype[factory];if(!original)continue;
    Context.prototype[factory]=function(...args){const node=original.apply(this,args);if(p.current){p.current.nodes.push(node);for(const name of ['gain','frequency','Q','pan'])if(node[name])p.params.set(node[name],{node,name});}return node;};
  }
  for(const method of ['setValueAtTime','linearRampToValueAtTime','exponentialRampToValueAtTime']) {
    const original=AudioParam.prototype[method];
    AudioParam.prototype[method]=function(value,time){const owner=p.params.get(this);if(p.current&&owner)p.current.automation.push({node:p.current.nodes.indexOf(owner.node),param:owner.name,method,value,time});return original.call(this,value,time);};
  }
  const start=OscillatorNode.prototype.start;
  OscillatorNode.prototype.start=function(...args){p.current?.oscillators.push({node:this,native:this instanceof OscillatorNode});return start.apply(this,args);};
  const Worklet=window.AudioWorkletNode;
  window.AudioWorkletNode=class extends Worklet{constructor(...args){super(...args);const entry={node:this,native:this instanceof Worklet,messages:[]};p.worklets.push(entry);this.port.addEventListener('message',event=>entry.messages.push(event.data));this.port.start();}};
  window.addEventListener('pointerdown',event=>{if(event.target?.id==='stage')p.down.push({at:performance.now(),trusted:event.isTrusted});},true);
}
async function open(name,who) {
  const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--mute-audio']});
  const page=await browser.newPage();await page.setViewport({width:980,height:740});await page.evaluateOnNewDocument(observe,who);
  const client={name,who,browser,page};clients.push(client);page.on('pageerror',error=>evidence.errors.push({client:name,error:String(error)}));
  await page.goto(`http://127.0.0.1:${port}/index.html?api=http://127.0.0.1:${port}&help=1`);
  await page.click('#string-help-dialog .enter');
  await until(()=>page.evaluate(()=>window.__pluckQA.controllers[0].ownBowId),'server-authored ID');return client;
}
async function snapshot(client) {
  return client.page.evaluate(()=>{
    const p=window.__pluckQA,c=p.controllers[0];
    const curveHash=curve=>{let hash=2166136261;for(const value of new Uint32Array(curve.buffer))hash=Math.imul(hash^value,16777619)>>>0;return hash;};
    return {who:localStorage.getItem('prae:string:who'),ownBowId:c.ownBowId,gesture:!!c.gesture,down:p.down,visualImpulses:p.visualImpulses,
      calls:p.calls.map(call=>{const data=new Float32Array(call.analyser.fftSize);call.analyser.getFloatTimeDomainData(data);return{at:call.at,who:call.who,gain:call.gain,x:call.x,y:call.y,identity:call.identity,profile:call.profile,peak:Math.max(...data.map(Math.abs)),
        oscillators:call.oscillators.map(o=>({native:o.native,type:o.node.type,frequency:o.node.frequency.value})),automation:call.automation,
        nodes:call.nodes.map(node=>({type:node.constructor.name,gain:node.gain?.value,frequency:node.frequency?.value,Q:node.Q?.value,pan:node.pan?.value,curveHash:node.curve&&curveHash(node.curve),curveLength:node.curve?.length}))};}),
      worklets:p.worklets.map(w=>({native:w.native,trace:w.messages.at(-1)})),
      voices:[...c.voices.values()].map(entry=>({key:entry.key,active:entry.active,pressure:entry.pressure,frequency:entry.frequency,trace:p.worklets.find(w=>w.node===entry.voice?.node)?.messages.at(-1)}))};
  });
}
async function reset(...participants){for(const client of participants)await client.page.evaluate(()=>{window.__pluckQA.calls=[];window.__pluckQA.down=[];window.__pluckQA.visualImpulses=0;});}
async function shortPress(client){await client.page.mouse.move(519.4,458.8);await client.page.mouse.down();await sleep(40);await client.page.mouse.up();}
const expectedPitch=(who,x)=>{const a=parseInt(who.slice(0,4),16),c=parseInt(who.slice(8,12),16);return 41.2*Math.pow(1046.5/41.2,x)*Math.pow(2,[-2,-1,-1,0,0,1,1,2][(c>>10)&7]+(((a>>8)/255-.5)*40)/1200);};
function timbre(call){const fundamental=call.oscillators[0].frequency;return{profile:call.profile,partials:call.oscillators.map(o=>({native:o.native,type:o.type,ratio:Math.round(o.frequency/fundamental*1e5)/1e5})),
  // The first GainNode is the moving envelope; following gains are static partial weights.
  gains:call.nodes.filter(n=>n.type==='GainNode').slice(1).map(n=>n.gain),
  shapers:call.nodes.filter(n=>n.type==='WaveShaperNode'),filters:call.nodes.filter(n=>n.type==='BiquadFilterNode'),
  envelope:call.automation.filter(a=>a.param==='gain').map(({time,...event})=>({...event,after:Math.round((time-call.automation[0].time)*1e5)/1e5}))};}
async function check(name,callback){const row={name,pass:false};evidence.checks.push(row);row.detail=await callback();row.pass=true;console.log('PASS '+name);}
let A,B;
try {
  A=await open('former-clean','0008004070a0');B=await open('former-crush4','7f180040a0ff');await sleep(100);
  const reference={toneBright:1,decaySec:2.1+17/31*4.2,harmonicMode:2,bitcrushBits:10};
  let toneA,toneB;
  for(const source of [A,B])await check(source.name+' short tap has one native attack despite peer presence; peer sounds once',async()=>{
    await reset(A,B);await shortPress(source);
    await until(async()=>{const s=await snapshot(source),other=await snapshot(source===A?B:A);return s.calls[0]?.peak>1e-6&&other.calls[0]?.peak>1e-6;},'native local and remote pluck waveform');
    const live={local:await snapshot(source),remote:await snapshot(source===A?B:A)};
    await sleep(650);const local=await snapshot(source),remote=await snapshot(source===A?B:A);
    assert.equal(local.calls.length,1,'no delayed sympathetic audio attack');assert.equal(remote.calls.length,1,'exactly one real remote attack');
    assert.equal(local.worklets.length,0);assert.equal(remote.worklets.length,0);
    assert.ok(local.visualImpulses>0&&remote.visualImpulses>0,'sympathetic visual impulses remain');
    const call=local.calls[0];assert.equal(call.who,source.who);assert.deepEqual(call.profile,reference);
    assert.ok(call.oscillators.every(o=>o.native));assert.equal(call.oscillators.length,3);
    // AudioParam.value is float32, while the source formula evaluates in doubles.
    assert.ok(Math.abs(call.oscillators[0].frequency-expectedPitch(source.who,call.x))<2e-4,'identity pitch preserved');
    if(source===A)toneA=timbre(call);else toneB=timbre(call);
    return{identityBitsBefore:call.identity.bitcrushBits,identityPitchHz:call.oscillators[0].frequency,localAttacks:1,remoteAttacks:1,localPeak:live.local.calls[0].peak,remotePeak:live.remote.calls[0].peak,visualImpulses:local.visualImpulses,noWorklets:true,nativeGraph:timbre(call)};
  });
  await check('formerly different identities use identical timbre with independent pitch preserved',async()=>{
    assert.deepEqual(toneA,toneB);return{matchedNormalizedNativeGraphs:true,sharedProfile:reference,identityPitchPreserved:true};
  });
  await check('original immediate pluck and real shared bow pressure/release still work',async()=>{
    await reset(A,B);const id=(await snapshot(A)).ownBowId;
    await A.page.mouse.down();
    await until(async()=>{const a=await snapshot(A),b=await snapshot(B);return a.voices.some(v=>v.key==='local'&&v.trace?.held&&v.trace.energy>.01)&&b.voices.some(v=>v.key==='remote:'+id&&v.trace?.held&&v.trace.energy>.01);},'local and remote native bow');
    await A.page.mouse.move(519.4,410.8,{steps:4});
    await until(async()=>(await snapshot(B)).voices.some(v=>v.key==='remote:'+id&&v.trace?.pressure>.7),'remote pressure update');
    const active={local:await snapshot(A),remote:await snapshot(B)};
    assert.ok(active.local.worklets.every(w=>w.native));assert.ok(active.remote.worklets.every(w=>w.native));
    await A.page.mouse.up();
    await until(async()=>!(await snapshot(B)).voices.find(v=>v.key==='remote:'+id)?.active,'remote bow end');
    await sleep(300);assert.equal((await snapshot(A)).calls.length,1);assert.equal((await snapshot(B)).calls.length,1);
    return{nativeLocalAndRemoteWorklets:true,remotePressure:active.remote.voices.find(v=>v.key==='remote:'+id).pressure,additionalReleasePlucks:0};
  });
  assert.deepEqual(evidence.errors,[]);evidence.pass=true;
}catch(error){evidence.failure=String(error.stack||error);evidence.failureState={};for(const client of clients)try{evidence.failureState[client.name]=await snapshot(client);}catch{}}
finally{for(const client of clients){await client.page.mouse.up().catch(()=>{});await client.browser.close().catch(()=>{});}for(const socket of peers.keys())socket.terminate();await new Promise(resolve=>socketServer.close(resolve));await new Promise(resolve=>server.close(resolve));}
evidence.sourceAfter=await hashes();evidence.sourceUnchanged=JSON.stringify(evidence.sourceBefore)===JSON.stringify(evidence.sourceAfter);evidence.pass&&=evidence.sourceUnchanged;evidence.finishedUtc=new Date().toISOString();
await writeFile(resolve(output,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');
await writeFile(resolve(output,'evidence.md'),['# Shared clean pluck regression','',`Result: **${evidence.pass?'PASS':'FAIL'}**.`,'',evidence.scope,'',...evidence.checks.map(c=>`- ${c.pass?'PASS':'FAIL'} — ${c.name}`),'',`JavaScript errors: ${evidence.errors.length}. Source unchanged: ${evidence.sourceUnchanged}.`,...(evidence.failure?['','```',evidence.failure,'```']:[])].join('\n')+'\n');
console.log(JSON.stringify({pass:evidence.pass,checks:evidence.checks.map(({name,pass})=>({name,pass})),errors:evidence.errors,failure:evidence.failure,evidence:resolve(output,'evidence.json')},null,2));
if(!evidence.pass)process.exitCode=1;
