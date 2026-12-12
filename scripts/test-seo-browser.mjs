// One isolated acceptance pass against built files. No live API, socket or write traffic.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { getSeoPage } from '../src/seo-pages.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const dist=resolve(root,process.env.SEO_DIST_DIR||'dist');
const output=resolve(root,process.env.SEO_BROWSER_REPORT||'../seo-readiness/browser-acceptance.json');
const evidence={pass:false,scope:'Built HTML in one isolated desktop Chrome. All API responses are local inert fixtures; external HTTP and all native WebSockets are blocked before egress. Metadata is observed after real client navigation. No public writes, audio controls or Search Console actions. The 390px viewport is desktop Chrome, not physical iPhone evidence.',checks:[],requests:[],violations:[],errors:[],screenshots:[]};
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.md':'text/plain; charset=utf-8','.txt':'text/plain; charset=utf-8'};
const server=createServer(async(request,response)=>{
  if(!['GET','HEAD'].includes(request.method)){response.writeHead(405);response.end();return;}
  try{
    const path=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
    let file=resolve(dist,'.'+path);
    if(file!==dist&&!file.startsWith(dist+sep)){response.writeHead(400);response.end();return;}
    try{if((await stat(file)).isDirectory())file=resolve(file,'index.html');await access(file);}
    catch{file=resolve(dist,'404.html');response.statusCode=404;}
    response.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');
    response.setHeader('Cache-Control','no-store');
    response.end(request.method==='HEAD'?undefined:await readFile(file));
  }catch{response.writeHead(500);response.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser, page;
async function chromePath(){for(const candidate of [process.env.CHROME_PATH,process.env.PUPPETEER_EXECUTABLE_PATH,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean)){try{await access(candidate,constants.X_OK);return candidate;}catch{}}throw Error('Set CHROME_PATH to an installed Chrome executable');}
function apiFixture(path){
  if(path==='/api/hit')return{value:1234,since:'2025-12-11'};
  if(path==='/api/status')return{status:{text:'SEO acceptance status',at:'2026-12-12T00:00:00Z'}};
  if(path==='/api/feed')return{items:[],sources:{},currentActivity:null};
  if(path==='/api/guestbook')return{entries:[]};
  if(path==='/api/board')return{posts:[]};
  if(path==='/api/contact-config')return{turnstileSiteKey:''};
  if(path.startsWith('/api/tmayd/'))return{intakeOpen:false,printingOpen:false,archiveOpen:false,status:'inactive'};
  return{};
}
try{
  browser=await puppeteer.launch({executablePath:await chromePath(),headless:true,args:['--mute-audio']});
  page=await browser.newPage();page.setDefaultTimeout(10000);await page.setViewport({width:1280,height:900});
  page.on('pageerror',error=>evidence.errors.push(String(error)));
  const network=await page.createCDPSession();await network.send('Network.enable');
  network.on('Network.webSocketCreated',event=>evidence.violations.push({kind:'native-websocket-created',url:event.url}));
  await page.exposeFunction('__seoBlockedSocket',(raw,frame)=>{
    const url=new URL(raw);evidence.requests.push({kind:'blocked-websocket',url:url.origin+url.pathname,frame});
  });
  await page.evaluateOnNewDocument(()=>{
    // The existing 404 doubles as the CoRoom artwork. Keep its socket pending
    // without a real connection or invented participant/error messages.
    window.WebSocket=class extends EventTarget{
      static CONNECTING=0;static OPEN=1;static CLOSING=2;static CLOSED=3;
      readyState=0;bufferedAmount=0;extensions='';protocol='';binaryType='blob';
      constructor(raw){super();this.url=String(raw);window.__seoBlockedSocket(this.url,location.pathname);}
      send(){throw new DOMException('Native WebSocket prohibited by SEO acceptance','InvalidStateError');}
      close(){this.readyState=3;}
    };
  });
  await page.setRequestInterception(true);
  page.on('request',request=>{
    const url=new URL(request.url()),method=request.method();
    if(!['GET','HEAD'].includes(method)){evidence.requests.push({kind:'blocked-write',method,url:url.origin+url.pathname});void request.abort().catch(()=>{});return;}
    if(url.pathname.startsWith('/api/')){evidence.requests.push({kind:'api-fixture',method,url:url.origin+url.pathname});void request.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*','cache-control':'no-store'},body:JSON.stringify(apiFixture(url.pathname))}).catch(()=>{});return;}
    if(['data:','blob:','about:'].includes(url.protocol)||url.origin===origin){void request.continue().catch(()=>{});return;}
    evidence.requests.push({kind:'blocked-external',method,url:url.origin+url.pathname});void request.abort().catch(()=>{});
  });
  const initial=await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:20000});assert.equal(initial.status(),200);
  await page.waitForFunction(title=>document.title===title,{},getSeoPage('/').title);
  await page.waitForSelector('.shell-left-pane');
  await page.waitForFunction(()=>document.body.textContent.includes('SEO acceptance status'));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  // References live only in this test process's page; nothing is written back to dist.
  await page.evaluate(()=>{window.__seoShell={document,left:document.querySelector('.shell-left-pane'),header:document.querySelector('.shell-header'),footer:document.querySelector('.site-footer')};});
  const metadata=()=>page.evaluate(()=>({title:document.title,descriptions:[...document.head.querySelectorAll('meta[name="description"]')].map(e=>e.content),robots:[...document.head.querySelectorAll('meta[name="robots"]')].map(e=>e.content),canonicals:[...document.head.querySelectorAll('link[rel="canonical"]')].map(e=>e.href),ogTitle:[...document.head.querySelectorAll('meta[property="og:title"]')].map(e=>e.content),ogUrl:[...document.head.querySelectorAll('meta[property="og:url"]')].map(e=>e.content),twitterTitle:[...document.head.querySelectorAll('meta[name="twitter:title"]')].map(e=>e.content),structured:[...document.head.querySelectorAll('script#site-structured-data[type="application/ld+json"]')].map(e=>JSON.parse(e.textContent)),sameDocument:window.__seoShell?.document===document,sameLeft:window.__seoShell?.left===document.querySelector('.shell-left-pane'),sameHeader:window.__seoShell?.header===document.querySelector('.shell-header'),sameFooter:window.__seoShell?.footer===document.querySelector('.site-footer')}));
  async function check(path,persistent){
    const expected=getSeoPage(path);await page.waitForFunction(title=>document.title===title,{},expected.title);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const actual=await metadata();assert.equal(actual.title,expected.title);assert.deepEqual(actual.descriptions,[expected.description]);assert.deepEqual(actual.robots,[expected.robots]);assert.deepEqual(actual.canonicals,expected.canonical?[expected.canonical]:[]);assert.deepEqual(actual.ogTitle,[expected.title]);assert.deepEqual(actual.ogUrl,expected.canonical?[expected.canonical]:[]);assert.deepEqual(actual.twitterTitle,[expected.title]);assert.equal(actual.structured.length,expected.indexable?1:0);
    if(expected.indexable)assert.ok(actual.structured[0]['@graph'].some(entity=>entity.url===expected.canonical));
    if(persistent)for(const key of ['sameDocument','sameLeft','sameHeader','sameFooter'])assert.equal(actual[key],true,path+' keeps '+key);
    evidence.checks.push({path,title:actual.title,canonical:actual.canonicals[0]||null,indexable:expected.indexable,persistent,pass:true});
  }
  async function click(route,{temporary=false}={}){
    const found=await page.evaluate(({route,temporary})=>{
      const existing=[...document.querySelectorAll('a[href]')].find(a=>a.getAttribute('href')===route&&a.closest('.shell-header'))||[...document.querySelectorAll('a[href]')].find(a=>a.getAttribute('href')===route);
      if(existing){existing.click();return true;}
      if(!temporary)return false;
      // Exercise the existing SPA click handler without a form submission.
      const a=document.createElement('a');a.href=route;a.textContent='SEO navigation fixture';document.body.append(a);a.click();a.remove();return true;
    },{route,temporary});
    assert.ok(found,'Visible navigation exists for '+route);
    await page.waitForFunction(route=>{const normalize=x=>x.replace(/\/+$/,'')||'/';return normalize(location.pathname)===normalize(new URL(route,location.origin).pathname);},{},route);
  }
  await check('/',true);
  await mkdir(resolve(output,'..'),{recursive:true});
  const capture=async label=>{
    const filename=resolve(output,'..',label+'.png');await page.screenshot({path:filename});evidence.screenshots.push(filename);
  };
  await capture('desktop-home');
  await click('/about');await check('/about/',true);
  await click('/about/?utm_source=seo-acceptance#bio',{temporary:true});await check('/about/?utm_source=seo-acceptance#bio',true);
  await click('/contact');await check('/contact/',true);
  // The real success view requires a recent local relay; simulate only that
  // precondition in this isolated page, without sending a contact message.
  await page.evaluate(()=>sessionStorage.setItem('contact:last_relay_at',new Date().toISOString()));
  await click('/contact/sent/',{temporary:true});await check('/contact/sent/',false);
  await click('/__seo_acceptance_missing__/',{temporary:true});await check('/__seo_acceptance_missing__/',false);
  const missing=await page.goto(origin+'/__seo_acceptance_missing__/',{waitUntil:'domcontentloaded'});assert.equal(missing.status(),404,'Unknown direct URLs keep their HTTP404 status');
  await page.waitForFunction(()=>document.head.querySelector('meta[name="robots"]')?.content.includes('noindex'));
  assert.equal(await page.$$eval('link[rel="canonical"]',tags=>tags.length),0);
  const catalogue=JSON.parse(await readFile(resolve(root,'.prae/works.json'),'utf8')).works;
  const consoleUrl=origin+'/works-console/index.html?nostyle=1&headless=1&embedded=1';
  await page.goto(consoleUrl,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(count=>document.querySelectorAll('#works-console .wc-output > .row[data-work-index]').length===count&&!document.querySelector('.wc-output[data-seo-prerender]'),{},catalogue.length);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const rowIds=await page.$$eval('#works-console .wc-output > .row[data-work-index]',rows=>rows.map(row=>row.dataset.workIndex));
  assert.equal(rowIds.length,catalogue.length);assert.equal(new Set(rowIds).size,catalogue.length,'Client boot does not duplicate the static catalogue');
  const work=catalogue[0];
  const opened=await page.evaluate(id=>{
    const row=document.querySelector('#works-console .wc-output > .row[data-work-index="'+id+'"]');
    const button=row.querySelector('[data-cmd="open '+id+'"]');
    if(!button)return false;button.click();return true;
  },work.id);
  assert.ok(opened,'Snapshot catalogue retains its Open action');
  await page.waitForFunction(title=>[...document.querySelectorAll('.wc-note strong')].some(node=>node.textContent===title),{},work.title);
  assert.equal(await page.$$eval('#works-console .wc-output > .row[data-work-index]',rows=>rows.length),catalogue.length);
  evidence.checks.push({path:'/works-console/',catalogueRows:rowIds.length,uniqueRows:new Set(rowIds).size,openAction:true,pass:true});
  const noJs=await browser.newPage();await noJs.setJavaScriptEnabled(false);await noJs.setRequestInterception(true);
  noJs.on('request',request=>{const url=new URL(request.url());if(url.origin===origin&&['GET','HEAD'].includes(request.method()))void request.continue().catch(()=>{});else void request.abort().catch(()=>{});});
  await noJs.goto(origin+'/works/',{waitUntil:'domcontentloaded'});
  assert.equal(await noJs.$$eval('noscript [aria-label="Works catalogue"] li',nodes=>nodes.length),catalogue.length,'Parent Works exposes all catalogue summaries without JavaScript');
  await noJs.goto(consoleUrl,{waitUntil:'domcontentloaded'});
  assert.equal(await noJs.$$eval('#works-console .wc-output > .row[data-work-index]',nodes=>nodes.length),catalogue.length,'Console exposes all real catalogue rows without JavaScript');
  const noJsIdentity=await noJs.evaluate(()=>Object.fromEntries(['data-site-title','data-list-label','data-site-subtitle','data-updated','data-copyright-name'].map(attribute=>[attribute,document.querySelector('['+attribute+']')?.textContent])));
  assert.deepEqual(noJsIdentity,{'data-site-title':'Seb Suarez','data-list-label':'Works','data-site-subtitle':'','data-updated':'Updated December 2, 2026','data-copyright-name':'Seb Suarez'},'Static catalogue identity uses the real site data');
  evidence.checks.push({path:'/works/',javascript:false,catalogueRows:catalogue.length,pass:true});await noJs.close();
  await page.setViewport({width:390,height:844});
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.body.textContent.includes('SEO acceptance status'));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.evaluate(()=>{window.__seoShell={document,left:document.querySelector('.shell-left-pane'),header:document.querySelector('.shell-header'),footer:document.querySelector('.site-footer')};});
  await check('/',true);await click('/about');await check('/about/',true);
  evidence.checks.at(-1).viewportWidth=390;
  await capture('mobile-390-about');
  const sockets=evidence.requests.filter(request=>request.kind==='blocked-websocket');
  for(const socket of sockets){assert.equal(socket.url,'wss://seb-feed.cbassuarez.workers.dev/api/coroom/socket');assert.equal(socket.frame,'/__seo_acceptance_missing__/');}
  assert.equal(evidence.requests.filter(request=>request.kind==='blocked-write').length,0,'Acceptance flows attempted no state-changing HTTP requests');
  assert.deepEqual(evidence.errors,[]);assert.deepEqual(evidence.violations,[]);evidence.pass=true;
}catch(error){evidence.failure=String(error.stack||error);if(page)try{evidence.failurePage=await page.evaluate(()=>({url:location.href,title:document.title,robots:document.querySelector('meta[name=robots]')?.content,bodyStart:document.body.innerText.slice(0,500)}));}catch{}}
finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
await mkdir(resolve(output,'..'),{recursive:true});await writeFile(output,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({pass:evidence.pass,checks:evidence.checks,errors:evidence.errors,violations:evidence.violations,failure:evidence.failure,evidence:output},null,2));
if(!evidence.pass)process.exitCode=1;
