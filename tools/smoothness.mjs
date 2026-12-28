// Measures how smooth the real Kairo window is while the chart is dragged, zoomed and hovered.
// Start Kairo.exe with --remote-debugging-port=9333 and keep it in front, then: node tools/smoothness.mjs
const list = await (await fetch('http://127.0.0.1:9333/json/list')).json(), t = list.find(x => x.type === 'page' && /4380/.test(x.url));
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); }; await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
const wait = ms => new Promise(r => setTimeout(r, ms));
const box = await js(`(()=>{const r=document.querySelector('#chart').getBoundingClientRect();return {x:r.x+r.width*.6,y:r.y+r.height*.55,vis:document.visibilityState}})()`);
await js(`window.__f=null;window.__rec=()=>{const o={d:[],long:[],m:[],lm:0,last:performance.now(),on:true};window.__f=o;o.mv=()=>{const n=performance.now();if(o.lm)o.m.push(n-o.lm);o.lm=n};addEventListener('pointermove',o.mv,true);const po=new PerformanceObserver(l=>l.getEntries().forEach(e=>o.long.push(Math.round(e.duration))));po.observe({entryTypes:['longtask']});o.po=po;const s=t=>{if(!o.on)return;const n=performance.now();o.d.push(n-o.last);o.last=n;requestAnimationFrame(s)};requestAnimationFrame(s)};window.__stop=()=>{const o=window.__f;o.on=false;o.po.disconnect();removeEventListener('pointermove',o.mv,true);const m=o.m.sort((a,b)=>b-a);const d=o.d.slice(2).sort((a,b)=>a-b),q=p=>+(d[Math.floor(p*(d.length-1))]||0).toFixed(1);return {mouseStuck:Math.round(m[0]||0),stuckOver80:m.filter(x=>x>80).length,frames:d.length,typical:q(.5),p95:q(.95),p99:q(.99),worst:q(1),over50ms:d.filter(x=>x>50).length,long:o.long.length,longSum:o.long.reduce((a,b)=>a+b,0)}}`);
const mouse = (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: o.b ? 'left' : 'none', buttons: o.b ? 1 : 0, clickCount: o.c || 0, ...(o.dy ? { deltaX: 0, deltaY: o.dy } : {}) });
const run = async (name, f) => { await js('__rec()'); await f(); console.log(name.padEnd(8), JSON.stringify(await js('__stop()'))); };
if (box.vis !== 'visible') console.log('window not visible: results are not valid');
await run('still', () => wait(3000));
await run('drag', async () => { await mouse('mouseMoved', box.x, box.y); await mouse('mousePressed', box.x, box.y, { b: 1, c: 1 }); for (let i = 0; i < 420; i++) { mouse('mouseMoved', box.x + Math.sin(i / 28) * 330, box.y + Math.sin(i / 45) * 20, { b: 1 }); await wait(8); } await mouse('mouseReleased', box.x, box.y, { b: 1, c: 1 }); });
await run('zoom', async () => { for (let i = 0; i < 60; i++) { mouse('mouseWheel', box.x, box.y, { dy: i % 30 < 15 ? -60 : 60 }); await wait(40); } });
await run('hover', async () => { for (let i = 0; i < 300; i++) { mouse('mouseMoved', box.x + Math.sin(i / 20) * 400, box.y + Math.cos(i / 14) * 200); await wait(8); } });
// the two moments that used to stick: an analysis running, and older candles loading
const drag = async (n, amp) => { await mouse('mouseMoved', box.x, box.y); await mouse('mousePressed', box.x, box.y, { b: 1, c: 1 }); for (let i = 0; i < n; i++) { mouse('mouseMoved', box.x + Math.sin(i / 28) * amp, box.y, { b: 1 }); await wait(8); } await mouse('mouseReleased', box.x, box.y, { b: 1, c: 1 }); };
await run('busy', async () => { const s = ['SOLUSDT', 'ETHUSDT', 'XAGUSDT', 'BNBUSDT'][Math.floor(Date.now() / 1000) % 4]; const r = fetch('http://localhost:4380/api/read?symbol=' + s).then(x => x.text()).catch(() => {}); await drag(500, 300); await r; });
await run('history', async () => { for (let k = 0; k < 9; k++) { await mouse('mousePressed', box.x - 300, box.y, { b: 1, c: 1 }); for (let i = 0; i < 28; i++) { mouse('mouseMoved', box.x - 300 + i * 26, box.y, { b: 1 }); await wait(8); } await mouse('mouseReleased', box.x + 430, box.y, { b: 1, c: 1 }); if (k < 3) for (let z = 0; z < 6; z++) { mouse('mouseWheel', box.x, box.y, { dy: 90 }); await wait(20); } } await wait(600); });
console.log('candles loaded', await js('window.kairo.S.candles.length'));
await js("window.kairo.cmds.zoom({bars:140})");
ws.close();
