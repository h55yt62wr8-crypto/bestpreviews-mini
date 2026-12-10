// HTML for the board. Client JS talks to /api/* with the session cookie.
import { escapeHtml as e } from './lib.js';

const BASE_CSS = `
:root{--bg:#070d1a;--panel:#0e1729;--panel2:#13203a;--line:#1f2d4a;--text:#e8eefc;--mute:#8a9bbd;--lime:#c6f432;--red:#ff4d5e;--green:#22d37a;--amber:#ffb020;--r:16px}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;-webkit-font-smoothing:antialiased}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer;border:0;border-radius:12px;padding:10px 14px;background:var(--panel2);font-weight:600}
button:disabled{opacity:.5;cursor:default}
.btn-lime{background:var(--lime);color:#0a1200}.btn-ghost{background:transparent;border:1px solid var(--line)}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:18px}
.mute{color:var(--mute)}.small{font-size:13px}.tiny{font-size:12px}
`;

export function loginHtml(msg) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>BestPreviews board · sign in</title><style>${BASE_CSS}
body{min-height:100vh;display:grid;place-items:center;padding:20px}
form{width:min(380px,100%);display:grid;gap:14px}.logo{font-weight:900;font-size:22px;letter-spacing:-.02em}.logo span{color:var(--lime)}
input{width:100%;padding:14px;border-radius:12px;border:1px solid var(--line);background:var(--panel2)}
.err{color:var(--red);font-size:14px}</style></head><body>
<form class="card" method="post" action="/login"><div class="logo">BestPreviews<span>.</span> board</div>
<label class="small mute" for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
${msg ? `<div class="err" role="alert">${e(msg)}</div>` : ''}<button class="btn-lime" type="submit">Sign in</button></form></body></html>`;
}

export function markHtml(o) {
  const where = o.c === 'potd' ? 'r/sportsbook POTD' : 'r/SoccerBetting';
  const body = o.error ? `<h1>⚠️ ${e(o.error)}</h1>`
    : o.done ? `<h1>${o.just ? '✅ Marked as posted' : '✅ Already marked'}</h1><p>${e(o.pick.h)} vs ${e(o.pick.a)} · ${e(o.side)} @ ${Number(o.pick.o).toFixed(2)}</p><p class="mute">${where} · ${e(o.d)}</p><a href="/">Open board</a>`
    : `<h1>Mark as posted?</h1><p><b>${where}</b> · ${e(o.d)}</p><p>${e(o.pick.h)} vs ${e(o.pick.a)}<br>${e(o.side)} @ ${Number(o.pick.o).toFixed(2)}</p>
<p class="mute small">Only tap this once the comment is live on Reddit.</p>
<form method="post" action="/m"><input type="hidden" name="c" value="${e(o.c)}"><input type="hidden" name="d" value="${e(o.d)}"><input type="hidden" name="p" value="${e(o.p)}"><input type="hidden" name="s" value="${e(o.s)}"><button class="btn-lime" type="submit">Yes, it's posted</button></form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Mark posted</title>
<style>${BASE_CSS}body{min-height:100vh;display:grid;place-items:center;padding:20px}main{width:min(420px,100%)}h1{font-size:22px;margin:0 0 10px}a{color:var(--lime)}button{width:100%;padding:14px}</style></head>
<body><main class="card">${body}</main></body></html>`;
}

export function appHtml() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#070d1a">
<title>BestPreviews board</title><style>${BASE_CSS}
.wrap{max-width:1180px;margin:0 auto;padding:16px 16px 80px}
header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.logo{font-weight:900;font-size:20px;letter-spacing:-.02em;margin-right:auto}.logo span{color:var(--lime)}
.sync{font-size:12px;color:var(--mute);display:flex;align-items:center;gap:6px}.dot{width:8px;height:8px;border-radius:50%;background:var(--green)}.dot.old{background:var(--amber)}
.days{display:flex;gap:6px;overflow-x:auto;padding:4px 0 12px;scrollbar-width:none}.days::-webkit-scrollbar{display:none}
.day{flex:0 0 auto;padding:8px 12px;border-radius:999px;background:var(--panel);border:1px solid var(--line);font-size:13px;font-weight:600}
.day[aria-pressed=true]{background:var(--lime);color:#0a1200;border-color:var(--lime)}.day .t{display:block;font-size:10px;opacity:.7;font-weight:500}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 14px}.kpi b{display:block;font-size:22px;letter-spacing:-.02em}.kpi span{font-size:12px;color:var(--mute)}
.pos{color:var(--green)}.neg{color:var(--red)}
.grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}.grid>*{min-width:0}
.col h2{margin:0;font-size:16px;display:flex;align-items:center;gap:8px}
.badge{font-size:11px;font-weight:800;padding:3px 8px;border-radius:999px;letter-spacing:.02em}
.b-todo{background:#3a2a07;color:var(--amber)}.b-done{background:#0b3320;color:var(--green)}.b-none{background:#2a1520;color:var(--red)}
.thread{margin:12px 0 8px;display:flex;gap:8px;align-items:center;background:var(--panel2);border-radius:10px;padding:8px 10px;font-size:13px}
.thread code{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:inherit}
.match{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:12px 0}
.teams{font-weight:800;font-size:17px;letter-spacing:-.01em}.meta{font-size:12px;color:var(--mute)}
.tip{display:inline-flex;gap:8px;align-items:center;margin-top:6px;background:var(--panel2);padding:6px 10px;border-radius:10px;font-weight:700;font-size:14px}
.conf{font-size:12px}.res{font-weight:900;font-size:12px;padding:4px 10px;border-radius:8px;white-space:nowrap}.res.w{background:#0b3320;color:var(--green)}.res.l{background:#3a1018;color:var(--red)}.res.p{background:var(--panel2);color:var(--mute)}
textarea{width:100%;min-height:150px;resize:vertical;background:#050a14;border:1px solid var(--line);border-radius:12px;padding:12px;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;color:#cfe0ff}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.row>*{flex:1}
.warn{font-size:12px;color:var(--amber);margin-top:8px}
select{width:100%;margin-top:10px;padding:9px;border-radius:10px;background:var(--panel2);border:1px solid var(--line);font-size:13px}
.rec{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:14px}.rec div{background:var(--panel2);border-radius:10px;padding:8px;text-align:center}.rec b{display:block;font-size:15px}.rec span{font-size:11px;color:var(--mute)}
svg.curve{width:100%;height:70px;margin-top:10px;display:block}
details{margin-top:12px}summary{cursor:pointer;font-size:13px;color:var(--mute);font-weight:600}
table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:8px}td,th{padding:7px 4px;border-bottom:1px solid var(--line);text-align:left}th{color:var(--mute);font-weight:600}
.x{background:none;padding:2px 6px;color:var(--mute)}
.section{margin-top:14px}
.picks{display:grid;gap:6px;margin-top:10px}
.pk{display:grid;grid-template-columns:48px 1fr auto auto;gap:10px;align-items:center;padding:10px;background:var(--panel2);border-radius:10px;font-size:13px}
.pk .lg{font-size:11px;color:var(--mute)}.pk .od{font-weight:800}
.notes{display:grid;gap:8px;margin-top:10px}.note{background:var(--panel2);border-radius:10px;padding:10px 34px 10px 10px;white-space:pre-wrap;font-size:13px;position:relative}.note .x{position:absolute;top:6px;right:6px}
.toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--lime);color:#0a1200;font-weight:700;padding:10px 16px;border-radius:12px;opacity:0;transition:.2s;pointer-events:none;z-index:9}.toast.on{opacity:1}.toast.bad{background:var(--red);color:#fff}
@media(max-width:820px){.grid{grid-template-columns:minmax(0,1fr)}.tip{flex-wrap:wrap}.kpis{grid-template-columns:repeat(2,1fr)}.rec{grid-template-columns:repeat(2,1fr)}}
</style></head><body><div class="wrap">
<header><div class="logo">BestPreviews<span>.</span> board</div>
<div class="sync" id="sync"><span class="dot"></span><span>Loading…</span></div>
<button class="btn-ghost small" id="syncBtn" title="Fetch the latest picks and results now">↻ Sync</button>
<form method="post" action="/logout"><button class="btn-ghost small" type="submit">Sign out</button></form></header>
<nav class="days" id="days" aria-label="Days"></nav>
<section class="kpis" id="kpis" aria-label="Model stats"></section>
<div class="grid"><article class="card col" id="c-reddit"></article><article class="card col" id="c-potd"></article></div>
<div class="grid section">
<article class="card"><h2 style="margin:0;font-size:16px">All picks <span class="mute small" id="pcount"></span></h2><div class="picks" id="picks"></div></article>
<article class="card"><h2 style="margin:0;font-size:16px">Notes</h2>
<textarea id="noteText" style="min-height:80px;margin-top:10px" maxlength="1000" placeholder="Reply drafts, ideas, anything…"></textarea>
<div class="row"><button class="btn-lime" id="noteAdd">Add note</button><button class="btn-ghost" id="tgTest" title="Send this day's comments to Telegram now">📨 Send to Telegram</button></div>
<div class="notes" id="notes"></div></article></div>
</div><div class="toast" id="toast" role="status"></div>
<script>
'use strict';
const $=id=>document.getElementById(id);const MINUS='\\u2212';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CONF={3:'Extreme',2:'Highest',1:'High'},DOTS={3:'🟢🟢🟢',2:'🟢🟢',1:'🟢'};
const LABEL={reddit:['r/SoccerBetting','Daily Picks Thread'],potd:['r/sportsbook','Pick of the Day · odds 1.5–3.0']};
let state={day:null,override:{},data:null};
async function api(path,opt={}){const r=await fetch(path,{cache:'no-store',...opt,headers:{'Content-Type':'application/json',...(opt.headers||{})}});if(r.status===401){location.reload();throw Error('signed out');}const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(j.error||'HTTP '+r.status),{status:r.status,body:j});return j;}
async function write(op){return api('/api/write',{method:'POST',body:JSON.stringify(op)});}
window.bpApi={api,write,rows:async col=>(await api('/api/state')).cols[col]};
function toast(t,bad){const el=$('toast');el.textContent=t;el.className='toast on'+(bad?' bad':'');clearTimeout(toast.t);toast.t=setTimeout(()=>el.className='toast',2200);}
async function copy(text,what){try{await navigator.clipboard.writeText(text);}catch{const t=document.createElement('textarea');t.value=text;document.body.append(t);t.select();document.execCommand('copy');t.remove();}toast('Copied '+what);}
const cls=n=>n>0?'pos':n<0?'neg':'';
const side=p=>p.s==='H'?p.h+' to win':p.s==='A'?p.a+' to win':p.s==='D'?'Draw':'?';
const fmtDay=d=>new Date(d+'T12:00:00Z').toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
function curve(points){if(points.length<2)return '';const w=300,h=70,ys=points.map(p=>p.units),min=Math.min(0,...ys),max=Math.max(0,...ys),span=(max-min)||1;
const X=i=>i/(points.length-1)*w,Y=v=>h-4-(v-min)/span*(h-8);const d=points.map((p,i)=>(i?'L':'M')+X(i).toFixed(1)+' '+Y(p.units).toFixed(1)).join(' ');const last=ys[ys.length-1];
return '<svg class="curve" viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none" role="img" aria-label="Units over time"><line x1="0" x2="'+w+'" y1="'+Y(0)+'" y2="'+Y(0)+'" stroke="#2a3a5c" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/><path d="'+d+'" fill="none" stroke="'+(last>=0?'#22d37a':'#ff4d5e')+'" stroke-width="2.2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>';}
function resBadge(r){return r==='w'?'<span class="res w">WON</span>':r==='l'?'<span class="res l">LOST</span>':r==='v'?'<span class="res p">VOID</span>':'<span class="res p">PENDING</span>';}
function renderCol(col){const c=state.data.cols[col],[name,sub]=LABEL[col],el=$('c-'+col),d=state.data;
const status=c.posted?'<span class="badge b-done">POSTED</span>':c.pick?'<span class="badge b-todo">TO POST</span>':'<span class="badge b-none">NO PICK</span>';
let h='<h2>'+name+' '+status+'</h2><div class="mute tiny">'+sub+'</div>';
h+='<div class="thread"><span>🧵</span><code title="'+esc(d.threads[col])+'">'+esc(d.threads[col])+'</code><button class="x" data-copy-thread="'+col+'" aria-label="Copy thread title">⧉</button></div>';
if(c.pick){const p=c.pick,r=(c.posted&&c.posted.r)||p.r||'';
h+='<div class="match"><div><div class="teams">'+esc(p.h)+' <span class="mute">vs</span> '+esc(p.a)+'</div><div class="meta">'+esc(p.l)+' · '+esc(p.c)+' · '+esc(p.t)+' UTC'+(p.sc?' · <b>'+esc(p.sc)+'</b>':'')+'</div>'+
'<div class="tip">🎯 '+esc(side(p))+' @ '+Number(p.o).toFixed(2)+' <span class="conf">'+(DOTS[p.k]||'')+' '+(CONF[p.k]||'')+'</span></div></div>'+(c.posted?resBadge(r):'')+'</div>';
if(!c.posted){h+='<textarea readonly aria-label="Comment to paste">'+esc(c.comment)+'</textarea>';
if(c.pendingBefore)h+='<div class="warn">⏳ An earlier pick is still unsettled — the record line will change when it finishes.</div>';
if(col==='potd')h+='<div class="tiny mute" style="margin-top:6px">Tip: add one sentence of your own about how the model works.</div>';
h+='<div class="row"><button class="btn-lime" data-copy="'+col+'">⧉ Copy comment</button><button data-mark="'+col+'">✅ I posted it</button></div>';
if(c.options.length>1)h+='<select data-switch="'+col+'" aria-label="Choose a different pick">'+c.options.map(o=>'<option value="'+esc(o.i)+'"'+(o.i===p.i?' selected':'')+'>'+esc(o.t)+' · '+esc(o.h)+' – '+esc(o.a)+' · '+esc(side(o))+' @ '+Number(o.o).toFixed(2)+' · '+(CONF[o.k]||'')+'</option>').join('')+'</select>';
}else h+='<div class="tiny mute">Posted '+new Date(c.posted.posted).toLocaleString(undefined,{hour:'2-digit',minute:'2-digit',day:'numeric',month:'short'})+' · <button class="x" data-unmark="'+col+'">undo</button></div>';
}else h+='<p class="mute small">'+(col==='potd'?'No pick with odds 1.5–3.0 is left for this day.':'No pick is left for this day (all started, settled or not published yet).')+'</p>';
const R=c.recordAll;h+='<div class="rec"><div><b>'+R.w+'–'+R.l+'</b><span>Won–lost</span></div><div><b class="'+cls(R.units)+'">'+(R.priced?R.unitsText:'—')+'</b><span>Units</span></div><div><b class="'+cls(R.roi)+'">'+(R.priced?R.roiText:'—')+'</b><span>ROI</span></div><div><b>'+(R.avgText||'—')+'</b><span>Avg odds</span></div></div>';
h+=curve([{units:0},...R.curve]);
if(R.streak>1)h+='<div class="tiny mute" style="margin-top:4px">'+(R.streakType==='w'?'🔥 '+R.streak+' wins in a row':'❄️ '+R.streak+' losses in a row')+'</div>';
if(c.history.length)h+='<details><summary>History ('+c.history.length+')</summary><table><thead><tr><th>Day</th><th>Pick</th><th>Odds</th><th></th></tr></thead><tbody>'+c.history.map(x=>'<tr><td>'+esc(x.day.slice(5))+'</td><td>'+esc(x.h)+' – '+esc(x.a)+'<br><span class="mute">'+esc(side(x))+(x.sc?' · '+esc(x.sc):'')+'</span></td><td>'+Number(x.o).toFixed(2)+'</td><td>'+resBadge(x.r)+'</td></tr>').join('')+'</tbody></table></details>';
el.innerHTML=h;}
function render(){const d=state.data,age=d.sync.at?Math.round((Date.now()-d.sync.at)/60000):null;
$('sync').innerHTML='<span class="dot'+(age===null||age>30?' old':'')+'"></span><span>'+(age===null?'Never synced':'Synced '+(age<1?'just now':age+' min ago'))+' · '+d.sync.count+' picks · Telegram '+(d.telegram?'on':'off')+'</span>';
$('days').innerHTML=d.days.map(x=>'<button class="day" aria-pressed="'+(x===d.day)+'" data-day="'+x+'">'+(x===d.today?'Today':fmtDay(x))+'<span class="t">'+x.slice(5)+'</span></button>').join('');
const a=$('days').querySelector('[aria-pressed=true]');if(a)a.scrollIntoView({inline:'center',block:'nearest'});
const m=d.model,k=(label,v,c)=>'<div class="kpi"><b class="'+(c||'')+'">'+v+'</b><span>'+label+'</span></div>';
$('kpis').innerHTML=k('Model record (all tracked)',m.all.priced?m.all.w+'–'+m.all.l:'—')+k('Model units at 1u',m.all.priced?m.all.unitsText:'—',cls(m.all.units))+k('Model ROI · last 30 days',m.last30.priced?m.last30.roiText:'—',cls(m.last30.roi))+k('Extreme-only ROI',m.extreme.priced?m.extreme.roiText+' <span class="tiny mute">('+m.extreme.priced+')</span>':'—',cls(m.extreme.roi));
renderCol('reddit');renderCol('potd');
$('pcount').textContent='· '+d.picks.length+' on '+(d.day===d.today?'today':fmtDay(d.day));
$('picks').innerHTML=d.picks.length?d.picks.map(p=>'<div class="pk"><span class="mute">'+esc(p.t)+'</span><div><div>'+esc(p.h)+' – '+esc(p.a)+'</div><div class="lg">'+esc(p.l)+' · '+esc(side(p))+' · '+(DOTS[p.k]||'')+'</div></div><span class="od">'+(p.o?Number(p.o).toFixed(2):'')+'</span>'+(p.r?resBadge(p.r):p.sc?'<span class="res p">'+esc(p.sc)+'</span>':'<span></span>')+'</div>').join(''):'<p class="mute small">No picks stored for this day yet.</p>';
$('notes').innerHTML=d.notes.length?d.notes.map(n=>'<div class="note">'+esc(n.text)+'<button class="x" data-del-note="'+esc(n.id)+'" aria-label="Delete note">✕</button></div>').join(''):'<p class="mute small">No notes yet.</p>';}
async function load(day){if(day)state.day=day;const q=new URLSearchParams({day:state.day||''});if(state.override.reddit)q.set('r',state.override.reddit);if(state.override.potd)q.set('p',state.override.potd);
try{state.data=await api('/api/board?'+q);state.day=state.data.day;render();}catch(e){toast(e.message,true);}}
document.addEventListener('click',async ev=>{const t=ev.target.closest('button');if(!t||t.type==='submit')return;const d=state.data;
try{
if(t.dataset.day){state.override={};await load(t.dataset.day);}
else if(t.dataset.copy)copy(d.cols[t.dataset.copy].comment,'comment');
else if(t.dataset.copyThread)copy(d.threads[t.dataset.copyThread],'thread title');
else if(t.dataset.mark){const col=t.dataset.mark,p=d.cols[col].pick;if(!confirm('Is the comment live on Reddit?\\n\\n'+p.h+' vs '+p.a+' · '+side(p)+' @ '+Number(p.o).toFixed(2)))return;t.disabled=true;await api('/api/mark',{method:'POST',body:JSON.stringify({col,day:d.day,pid:p.i})});toast('Marked as posted');await load();}
else if(t.dataset.unmark){const col=t.dataset.unmark;if(!confirm('Remove this posted row from the record? Only do this if the comment went to the wrong thread or was removed.'))return;await write({op:'delete',col,id:d.cols[col].posted.id});toast('Removed');await load();}
else if(t.dataset.delNote){if(!confirm('Delete this note?'))return;await write({op:'delete',col:'notes',id:t.dataset.delNote});await load();}
else if(t.id==='noteAdd'){const text=$('noteText').value.trim();if(!text)return;await write({op:'add',col:'notes',data:{text,kind:'note',at:new Date().toISOString()}});$('noteText').value='';toast('Note saved');await load();}
else if(t.id==='syncBtn'){t.disabled=true;const r=await api('/api/sync',{method:'POST',body:'{}'});toast('Synced '+r.picks+' picks'+(r.settled?' · '+r.settled+' settled':''));await load();}
else if(t.id==='tgTest'){t.disabled=true;const r=await api('/api/telegram/test',{method:'POST',body:JSON.stringify({day:d.day})});toast(r.ok?'Sent to Telegram':(r.error||r.skipped),!r.ok);}
}catch(e){toast(e.message,true);}finally{if(t.isConnected)t.disabled=false;}});
document.addEventListener('change',ev=>{const s=ev.target.closest('[data-switch]');if(s){state.override[s.dataset.switch]=s.value;load();}});
load();setInterval(()=>{if(!document.hidden)load();},120000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
</script></body></html>`;
}
