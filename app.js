{
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const LS={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d;}catch(e){return d;}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}};
let units='mi',view='heat';
{const s=LS.get('mr.prefs',{});if(s.units)units=s.units;if(s.thr)thr={...DEF,...s.thr};
  if(thr.L===37&&thr.W===25){thr.L=DEF.L;thr.W=DEF.W;LS.set('mr.prefs',{units,thr});}}   // old default -> Powerleague size
const savePrefs=()=>LS.set('mr.prefs',{units,thr});
for(let i=1;i<=10;i++)$('rpe').insertAdjacentHTML('beforeend',`<option value="${i}">${i}${i===1?' · rest':i===5?' · hard':i===10?' · max':''}</option>`);

const spd=v=>units==='mi'?v*2.23694:v*3.6, spdU=()=>units==='mi'?'mph':'km/h';
const dist=m=>units==='mi'?m/1609.344:m/1000, distU=()=>units==='mi'?'mi':'km';
const f1=x=>x.toFixed(1),f2=x=>x.toFixed(2);
const mmss=s=>{s=Math.round(s);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const dateStr=t=>{const d=new Date(t*1000);return d.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'})+' · '+d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});};

/* ---------- tabs ---------- */
let tab='Home';
function show(t){tab=t;for(const v of['Home','Matches','Report'])$('v'+v).hidden=v!==t;
  for(const b of document.querySelectorAll('nav.tabs button'))b.setAttribute('aria-current',b.dataset.tab===t);
  if(t==='Home')renderHome();if(t==='Matches')renderList();if(t==='Report')renderReport();window.scrollTo(0,0);}
for(const b of document.querySelectorAll('nav.tabs button'))b.addEventListener('click',()=>show(b.dataset.tab));

/* ---------- sessions ---------- */
let sessions=[],current=null,sampleSess=null,sampleHist=null;
// Sessions decoded before 10 Dec 2026 read positions as decimal degrees; they are degrees and minutes. Convert once.
function fixFormat(s){if(s.source!=='bee'||s.fmt==='dm')return false;
  s.points=(s.points||[]).map(p=>({t:p.t,lat:BEE.dm(Math.round(p.lat*1e6)),lon:BEE.dm(Math.round(p.lon*1e6))}));s.fmt='dm';withSummary(s);return true;}
async function reload(){try{sessions=await DB.all();for(const s of sessions){if(fixFormat(s))await DB.put(s);else if(s.points&&s.points.length&&s.v!==15){withSummary(s);s.v=15;await DB.put(s);}}}catch(e){sessions=[];}}
async function saveSession(s){if(s.source==='sample')return;await DB.put(s);await reload();}
function withSummary(s){
  if(!s.points||!s.points.length){s.summary=null;return s;}
  try{const{R,M}=analysePoints(s.points,s.trim);s.summary=summarise(R,M);}catch(e){s.summary=null;s.error=e.message;}return s;}
async function resummariseAll(){for(const s of sessions){if(s.points&&s.points.length){withSummary(s);await DB.put(s);}}await reload();}

function renderList(){
  bkStatus();updSel();
  const L=$('list');
  if(!sessions.length){L.innerHTML=`<div class="empty"><p>No games yet. Tap the sync button on the Home screen after you play, or import a GPX or CSV.</p><button class="btn pri" id="goSample">Open a sample match</button></div>`;
    $('goSample').addEventListener('click',()=>{openSample();});return;}
  L.innerHTML=sessions.map(itemHtml).join('')+
    `<p class="note" style="text-align:center">Version 15 · games are stored on this phone only. <button class="btn" id="goSample" style="min-height:36px;margin-left:6px">Sample</button></p>`;
  bindItems(L);
  $('goSample').addEventListener('click',openSample);
}
function itemHtml(s){
    const sum=s.summary,pill=!s.points||!s.points.length?(s.noFix?'<span class="pill warn">No GPS fix</span>':'<span class="pill">Processing</span>'):'';
    const right=sum?`<span class="k num">${f2(dist(sum.dist))}<small>${distU()}</small></span>`:`<span class="k num">${s.end&&s.start?Math.round((s.end-s.start)/60):'–'}<small>min</small></span>`;
    const typ=sum&&sum.mode==='route'?'Route':sum&&sum.short?'Short session':s.type==='training'?'Training':'Match';
    const pill2=s.exclude?'<span class="pill off">Not counted</span>':'';
    const sel=selecting?`<span class="chk" aria-hidden="true">${picked.has(s.id)?'✓':''}</span>`:right;
    return`<button class="item" data-id="${esc(s.id)}"${selecting?` aria-pressed="${picked.has(s.id)}"`:''}><span><b>${typ}</b>${pill}${pill2}</span>${sel}<span class="m">${esc(dateStr(s.start))}${sum?' · '+Math.round(sum.mins)+' min · top '+f1(spd(sum.top))+' '+spdU():''}</span></button>`;}
function bindItems(L){for(const b of L.querySelectorAll('.item'))b.addEventListener('click',()=>{
  if(selecting&&L.id==='list'){const id=b.dataset.id;picked.has(id)?picked.delete(id):picked.add(id);renderList();return;}
  current=sessions.find(s=>s.id===b.dataset.id);flip=!!current.flip;show('Report');});}
/* select and delete several sessions */
let selecting=false;const picked=new Set();
function setSelecting(on){selecting=on;picked.clear();$('selBtn').textContent=on?'Done':'Select';renderList();}
$('selBtn').addEventListener('click',()=>setSelecting(!selecting));
$('selCancel').addEventListener('click',()=>setSelecting(false));
let selArm=false;
$('selDel').addEventListener('click',async()=>{if(!picked.size)return;
  if(!selArm){selArm=true;$('selDel').textContent='Tap again to delete '+picked.size;setTimeout(()=>{selArm=false;updSel();},3000);return;}
  selArm=false;const n=picked.size;for(const id of picked)await forget(id);await reload();setSelecting(false);toast('Deleted '+n+' session'+(n>1?'s':''));});
function updSel(){$('selBar').hidden=!selecting;$('selN').textContent=picked.size+' selected';$('selDel').disabled=!picked.size;if(!selArm)$('selDel').textContent=picked.size?'Delete '+picked.size:'Delete';}
// deleted sessions are remembered, so the next sync doesn't bring them back from the tracker
async function forget(id){await DB.del(id);const d=new Set(LS.get('fm.deleted',[]));d.add(id);LS.set('fm.deleted',[...d]);if(current&&current.id===id)current=null;}
function openSample(){openSampleData();current=sampleSess;flip=false;show('Report');}

/* ---------- import ---------- */
function parseGpx(txt){const doc=new DOMParser().parseFromString(txt,'application/xml');
  return Array.from(doc.getElementsByTagName('trkpt')).map(p=>({lat:+p.getAttribute('lat'),lon:+p.getAttribute('lon'),t:Date.parse((p.getElementsByTagName('time')[0]||{}).textContent)/1000})).filter(p=>isFinite(p.t));}
function parseCsv(txt){const rows=txt.trim().split(/\r?\n/).map(l=>l.split(/[,;\t]/));const h=rows[0].map(s=>s.trim().toLowerCase());
  const ix=k=>h.findIndex(x=>x.startsWith(k));const it=ix('t'),ila=ix('lat'),ilo=ix('lon');
  if(it<0||ila<0||ilo<0)throw new Error('CSV needs columns named time, lat and lon.');
  return rows.slice(1).map(r=>{const tv=(r[it]||'').trim();return{t:/^\d+(\.\d+)?$/.test(tv)?+tv:Date.parse(tv)/1000,lat:+r[ila],lon:+r[ilo]};});}
$('file').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const txt=await f.text(),gpx=/\.gpx$/i.test(f.name)||txt.includes('<gpx'),pts=(gpx?parseGpx(txt):parseCsv(txt)).filter(p=>isFinite(p.t)&&isFinite(p.lat));
    if(pts.length<20)throw new Error('not enough GPS points');pts.sort((a,b)=>a.t-b.t);
    const s=withSummary({id:'f'+pts[0].t,source:gpx?'gpx':'csv',name:f.name,start:pts[0].t,end:pts[pts.length-1].t,type:'match',rpe:'',points:pts,created:Date.now()});
    if(!s.summary)throw new Error(s.error||'could not analyse it');
    await saveSession(s);current=s;flip=false;show('Report');}
  catch(err){alertBox('Could not import that file: '+err.message);}});
function alertBox(msg){const L=$('list');L.insertAdjacentHTML('afterbegin',`<div class="card" style="margin-top:0;border-color:var(--hot)">${esc(msg)}</div>`);}

/* ---------- sync with the tracker (one button: connect, then download) ---------- */
let busy=false;
function bset(st,detail){$('bStatus').textContent=st;$('bDetail').textContent=detail||'';}
function batHtml(p){return`<span class="bat${p<=20?' low':''}"><i><b style="width:${Math.max(2,Math.round(p/100*22))}px"></b></i>${p}%</span>`;}
function showBattery(){const b=LS.get('fm.bat',null);if(!b){$('batRow').hidden=true;$('homeBat').innerHTML='';return;}
  const ago=Date.now()-b.t,fresh=ago<5*60*1000,when=fresh?'':(ago<36e5?Math.round(ago/6e4)+' min ago':ago<864e5?Math.round(ago/36e5)+' h ago':Math.round(ago/864e5)+' days ago');
  $('batRow').hidden=false;$('batRow').innerHTML='Tracker '+batHtml(b.pct)+(when?`<span class="note">· ${when}</span>`:'')+(b.pct<=20?'<span class="note" style="color:var(--hot)">· charge before your next game</span>':'');
  $('homeBat').innerHTML=batHtml(b.pct);}
function openSync(){$('syncSheet').hidden=false;showBattery();if(!busy){bset('Sync your tracker','Wake your tracker and keep it next to your phone.');$('bSync').textContent='Connect & download';}}
$('openSync').addEventListener('click',openSync);
$('bClose').addEventListener('click',()=>{$('syncSheet').hidden=true;});
$('syncSheet').addEventListener('click',e=>{if(e.target.id==='syncSheet'&&!busy)$('syncSheet').hidden=true;});
BEE.onDisconnect=()=>{};
$('bSync').addEventListener('click',async()=>{
  if(busy)return;busy=true;$('bSync').disabled=true;$('bClose').disabled=true;
  let wake=null;
  try{
    bset('Connecting…','Choose your tracker from the list.');
    if(!(BEE.dev&&BEE.dev.gatt.connected))await BEE.connect(false);
    try{const st=BEE.status(await BEE.request('firmv',{quietMs:1500,stopAfterFirst:true}));if(st&&st.battery!=null){LS.set('fm.bat',{pct:st.battery,t:Date.now()});showBattery();}}catch(e){}
    try{wake=await navigator.wakeLock.request('screen');}catch(e){}
    $('bProgWrap').hidden=false;$('bProg').style.width='5%';
    bset('Downloading…','Keep your tracker next to the phone.');
    const dl=await BEE.download((g,n)=>{const kb=g.reduce((a,x)=>a+x.h.length/3,0)/1024;bset('Downloading…',kb.toFixed(0)+' KB received');$('bProg').style.width=Math.min(95,5+g.length/6)+'%';});
    const packets=dl.packets;
    $('bProg').style.width='100%';
    const all=BEE.decode(packets),kb=Math.round(packets.reduce((s,x)=>s+x.h.length/3,0)/1024);
    BEE.disconnect();
    const why=dl.entries+' on tracker · '+kb+' KB received · '+all.filter(x=>x.points.length).length+' with GPS';
    if(dl.entries&&!all.length){bset('Download didn\'t start',why+'. Wake your tracker and try again.');$('bSync').textContent='Try again';return;}
    // only add sessions we don't already have with points
    const gone=new Set(LS.get('fm.deleted',[]));
    const found=all.filter(f=>{if(gone.has('b'+f.start))return false;const old=sessions.find(x=>x.id==='b'+f.start);return!old||!(old.points&&old.points.length);});
    if(!found.length){bset('You\'re up to date','No new sessions ('+why+').');$('bSync').textContent='Sync again';}
    else{
      for(const f of found){const s=withSummary({id:'b'+f.start,source:'bee',fmt:'dm',start:f.start,end:f.end,num:f.num,noFix:f.noFix,type:'match',rpe:'',points:f.points,raw:f.packets.map(h=>({t:0,h})),created:Date.now()});
        const old=sessions.find(x=>x.id===s.id);if(old){s.type=old.type;s.rpe=old.rpe;}await saveSession(s);}
      const saved=found.map(f=>sessions.find(x=>x.id==='b'+f.start)).filter(Boolean);
      const bkd=await autoBackup(saved);
      bset(found.length+' new session'+(found.length>1?'s':''),why+(bkd?' · backup saved':'')+'. Opening the latest…');
      if(bkd)setTimeout(()=>toast('Backup saved to Downloads'),1000);
      current=sessions.find(x=>x.id==='b'+found[found.length-1].start);flip=false;
      setTimeout(()=>{$('syncSheet').hidden=true;show('Report');},2500);
    }
  }catch(e){
    const msg=/cancel/i.test(e.message)?'No tracker chosen.':/not available/i.test(e.message)?'Open FootyMate in Chrome to sync.':'Couldn\'t reach your tracker. Wake it and try again.';
    bset('Not synced',msg);$('bSync').textContent='Try again';
  }finally{busy=false;$('bSync').disabled=false;$('bClose').disabled=false;try{wake&&wake.release();}catch(e){}setTimeout(()=>{$('bProgWrap').hidden=true;},1500);}
});

/* ---------- pending (no GPS points yet) ---------- */
function rawText(s){return['# FootyMate raw download','# session start '+new Date(s.start*1000).toISOString()+(s.end?', end '+new Date(s.end*1000).toISOString():''),'# time\tdir\thex']
  .concat((s.raw||[]).map(p=>new Date(p.t).toISOString()+'\trx\t'+p.h)).join('\n');}
function rawFileName(s){return'footymate-raw-'+new Date(s.start*1000).toISOString().slice(0,16).replace(/[:T]/g,'-')+'.txt';}
$('pShare').addEventListener('click',async()=>{const s=current;const file=new File([rawText(s)],rawFileName(s),{type:'text/plain'});
  try{if(navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({files:[file],title:'FootyMate raw data'});else saveRaw();}catch(e){}});
$('pSave').addEventListener('click',()=>saveRaw());
function saveRaw(){const s=current,url=URL.createObjectURL(new Blob([rawText(s)],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download=rawFileName(s);document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);}
let delArm=null;
async function delCurrent(btn){if(delArm!==btn){delArm=btn;const t=btn.textContent;btn.textContent='Tap again to delete';setTimeout(()=>{if(delArm===btn){delArm=null;btn.textContent=t;}},3000);return;}
  delArm=null;await forget(current.id);await reload();current=null;show('Matches');toast('Session deleted');}
$('pDel').addEventListener('click',e=>delCurrent(e.currentTarget));
$('bDelete').addEventListener('click',e=>{if(current&&current.source==='sample')return;delCurrent(e.currentTarget);});
$('bDelTop').addEventListener('click',e=>{if(current&&current.source==='sample')return;delCurrent(e.currentTarget);});

/* ---------- report ---------- */
let R=null,M=null;
const AX=[['Volume','wr',x=>Math.round(x)+' m/min'],['Speed','top',x=>f1(spd(x))+' '+spdU()],['High-speed','hsrpm',x=>f1(x)+' m/min'],['Sprints','sprpm',x=>f1(x)+' per 10 min'],['Accel/decel','adpm',x=>f1(x)+' per 10 min']];
const ext=h=>({...h,hsrpm:h.hsr/h.mins,sprpm:h.spr/h.mins*10,adpm:(h.acc+h.dec)/h.mins*10});
function renderReport(){
  $('rNone').hidden=!!current;$('rPending').hidden=true;$('rBody').hidden=true;
  if(!current)return;
  if(!current.points||!current.points.length){
    $('rPending').hidden=false;$('pMeta').textContent=dateStr(current.start)+(current.end?' · '+Math.round((current.end-current.start)/60)+' min recorded':'');
    $('pHead').textContent=current.noFix?'No GPS signal this time':'Downloaded, still processing';
    $('pText').textContent=current.noFix?'The game was recorded, but the tracker never locked on to satellites, so there are no positions to show. Next time, leave it outside under open sky for a few minutes before you start.'
      :'This game is saved on your phone. FootyMate can\'t read the positions in it yet; share the raw data so that part can be finished. The game will then show as a full report.';
    return;}
  $('rBody').hidden=false;$('sampleNote').hidden=current.source!=='sample';
  try{const a=analysePoints(current.points,current.trim);R=a.R;M=a.M;$('err').textContent='';}catch(e){$('err').textContent=e.message;return;}
  current.summary=summarise(R,M);
  $('uMi').setAttribute('aria-pressed',units==='mi');$('uKm').setAttribute('aria-pressed',units==='km');
  $('tyM').setAttribute('aria-pressed',current.type!=='training');$('tyT').setAttribute('aria-pressed',current.type==='training');$('rpe').value=current.rpe||'';
  const route=R.mode==='route';$('title').textContent=route?'Route':(current.type==='training'?'Training':'Match')+' report';
  document.querySelector('.pitchCard .seg').hidden=route;document.querySelector('.score').hidden=route;document.querySelector('.maxbar').hidden=route;document.querySelector('.radarWrap').hidden=route;$('bFlip').hidden=route;document.querySelector('.tagrow .seg').hidden=route;
  const d=new Date(R.start*1000);
  $('meta').textContent=d.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'})+' · '+d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})+' · '+Math.round(M.mins)+(R.mode==='route'?' min recorded':' min on the pitch');
  const pool=current.source==='sample'?sampleHist:sessions.filter(s=>s.summary&&s.summary.mode!=='route'&&!s.summary.short&&!s.exclude&&s.id!==current.id);
  const others=pool.map(s=>ext(s.summary)),me=ext(current.summary),all=others.concat([me]);
  const avg=k=>others.length?others.reduce((a,x)=>a+x[k],0)/others.length:null,best=k=>Math.max(...all.map(x=>x[k]));
  const cmp=(k,v)=>{const a=avg(k);if(a==null||!a)return'';const p=(v/a-1)*100;return`<div class="c ${p>=3?'up':p<=-3?'dn':''}">${p>=0?'+':''}${Math.round(p)}% vs your average</div>`;};
  const S0=current.summary;
  const tiles=[[f2(dist(M.total)),distU(),'Distance',cmp('dist',S0.dist)],[Math.round(M.mins),'min','Play time',''],[f1(spd(M.top)),spdU(),'Top speed',cmp('top',S0.top)],
    [units==='mi'?f2(dist(M.hsr)):Math.round(M.hsr),units==='mi'?'mi':'m','High-speed running',cmp('hsr',S0.hsr)],[M.spr.length,'','Sprints',''],[M.acc+'/'+M.dec,'','Accel / decel','']];
  $('board').innerHTML=tiles.map(t=>`<div class="tile"><div class="v num">${esc(t[0])}<small>${esc(t[1])}</small></div><div class="k">${esc(t[2])}</div>${t[3]}</div>`).join('');
  const bt=best('top');$('mxPct').textContent=Math.round(S0.top/bt*100)+'%';$('mxBar').style.width=(S0.top/bt*100).toFixed(1)+'%';
  $('mxBest').textContent='Your best: '+f1(spd(bt))+' '+spdU()+(S0.top>=bt&&others.length?' — a new personal best':'');
  const share=AX.map(([n,k])=>{const b=best(k);return b>0?me[k]/b:0;}),score=Math.round(share.reduce((a,b)=>a+b,0)/share.length*100);
  $('ringArc').setAttribute('stroke-dasharray',(score/100*314.2).toFixed(1)+' 400');$('ringTxt').textContent=score;
  if(others.length){
    const rel=AX.map(([n,k])=>{const a=avg(k);return{n,r:a?me[k]/a:1};}).sort((a,b)=>b.r-a.r),tp=rel[0],lo=rel[rel.length-1];
    const phr={Volume:'You covered more ground per minute than usual.',Speed:'You hit higher top speeds than usual.','High-speed':'You spent more time running hard than usual.',Sprints:'You sprinted more often than usual.','Accel/decel':'You changed pace quickly and often.'};
    if(tp.r>=1.03){$('hlT').textContent=tp.n+' stood out most';$('hlP').textContent=phr[tp.n]+' '+Math.round((tp.r-1)*100)+'% above your average.';}
    else{$('hlT').textContent='A steady game';$('hlP').textContent='Close to your usual level everywhere. '+lo.n+' was furthest below average.';}
  }else{$('hlT').textContent='Your first full report';$('hlP').textContent='Highlights compare games with your own record, so they start from your second session.';}
  $('radarSub').textContent=others.length?'Each axis is a share of your best across '+all.length+' sessions.':'Comparisons start once you have more than one session.';
  radar(share,AX.map(([n,k])=>{const a=avg(k),b=best(k);return a!=null&&b>0?a/b:null;}),AX.map(([n,k,fm])=>fm(me[k])));
  splits();zones();sprintTable();drawPitch();drawTl();
  const fl={pL:'L',pW:'W',tHsr:'hsr',tSpr:'spr',tSpr2:'spr2',tAcc:'acc'};for(const id in fl)$(id).value=thr[fl[id]];
  $('fitNote').textContent=current.summary.short&&R.mode!=='route'?'Under 10 minutes, so this doesn\'t count towards your card.':R.mode==='route'?'Not on a pitch, so the whole route is shown. Routes don\'t count towards your card.':Math.round(R.share*100)+'% of the track was on the pitch';
  $('bDelete').hidden=current.source==='sample';$('bDelTop').hidden=current.source==='sample';
  $('cntWrap').hidden=current.source==='sample'||R.mode==='route'||current.summary.short;$('cnt').checked=!current.exclude;
  setupTrim();
}
function radar(me,av,labels){
  const C=180,Rr=118,P=(i,f)=>{const a=-Math.PI/2+i*2*Math.PI/5;return[C+Math.cos(a)*Rr*f,C+Math.sin(a)*Rr*f];};
  let o='';for(const f of[.25,.5,.75,1])o+=`<polygon points="${[0,1,2,3,4].map(i=>P(i,f).join(',')).join(' ')}" fill="none" stroke="var(--line)"/>`;
  for(let i=0;i<5;i++)o+=`<line x1="${C}" y1="${C}" x2="${P(i,1)[0]}" y2="${P(i,1)[1]}" stroke="var(--line)"/>`;
  if(av.every(x=>x!=null))o+=`<polygon points="${av.map((f,i)=>P(i,Math.max(.04,f)).join(',')).join(' ')}" fill="none" stroke="var(--avg)" stroke-width="2" stroke-dasharray="5 4"/>`;
  o+=`<polygon points="${me.map((f,i)=>P(i,Math.max(.04,f)).join(',')).join(' ')}" fill="var(--you)" fill-opacity=".22" stroke="var(--you)" stroke-width="2.5"/>`;
  me.forEach((f,i)=>{const[x,y]=P(i,Math.max(.04,f));o+=`<circle cx="${x}" cy="${y}" r="4" fill="var(--you)"/>`;});
  AX.forEach(([nm],i)=>{const[x,y]=P(i,1.22),anc=Math.abs(x-C)<8?'middle':x<C?'end':'start';
    o+=`<text x="${x}" y="${y-4}" text-anchor="${anc}" font-size="14" font-weight="600" fill="var(--ink)">${nm}</text><text x="${x}" y="${y+13}" text-anchor="${anc}" font-size="12" fill="var(--mut)">${esc(labels[i])}</text>`;});
  $('radar').innerHTML=o;
}
function splits(){const out=[];for(const s of R.S){const k=Math.floor(s.m/300);out[k]=(out[k]||0)+s.d;}const mx=Math.max(...out.filter(Boolean));
  $('splitSub').textContent='Average '+Math.round(M.wr*5)+' m per 5 minutes.';
  $('splits').innerHTML=out.map((v,k)=>v==null?'':`<div class="bar"><span class="num">${k*5}–${k*5+5}′</span><span class="t"><i style="width:${(v/mx*100).toFixed(1)}%"></i></span><span class="n num">${Math.round(v)} m</span></div>`).join('');}
const ZC=['var(--line)','var(--jog)','var(--hsr)','var(--hot)'],ZN=['Walking','Jogging','High-speed','Sprinting'];
function zones(){const tot=M.z.reduce((a,b)=>a+b,0)||1,e=[0,2,thr.hsr,thr.spr2];
  $('zoneBar').innerHTML=M.z.map((v,k)=>`<i style="width:${(v/tot*100).toFixed(2)}%;background:${ZC[k]}" title="${ZN[k]}"></i>`).join('');
  const rg=k=>k===0?'under '+f1(spd(2)):k===3?'over '+f1(spd(e[3])):f1(spd(e[k]))+'–'+f1(spd(e[k+1]));
  $('zoneTb').innerHTML=M.z.map((v,k)=>`<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${ZC[k]};margin-right:6px"></span>${ZN[k]}</td><td class="num">${rg(k)} ${spdU()}</td><td class="num">${mmss(M.zt[k])}</td><td class="num">${Math.round(v)} m</td></tr>`).join('');}
function sprintTable(){const L=M.spr;
  $('spSub').textContent=L.length?L.length+' sprints, longest '+Math.round(Math.max(...L.map(s=>s.d)))+' m, fastest '+f1(spd(Math.max(...L.map(s=>s.pk))))+' '+spdU()+'.':'No sprints at the current thresholds.';
  $('spTb').innerHTML=L.map((s,i)=>`<tr><td>${i+1}</td><td class="num">${mmss(R.S[s.a].m)}</td><td class="num">${f1(s.dur)} s</td><td class="num">${f1(spd(s.pk))} ${spdU()}</td><td class="num">${Math.round(s.d)} m</td></tr>`).join('');}
function pitchBase(g,W,H,X,Y){
  const L=thr.L,Wm=thr.W,sc=X(1)-X(0);g.fillStyle='#2f6b34';g.fillRect(0,0,W,H);
  for(let i=0;i<8;i++){g.fillStyle=i%2?'#3a7a3d':'#336f36';g.fillRect(X(i*Wm/8),0,X((i+1)*Wm/8)-X(i*Wm/8)+1,H);}
  const r=rng(3);for(let i=0;i<W*H/22;i++){g.fillStyle=r()<.5?'rgba(0,0,0,.07)':'rgba(255,255,255,.04)';g.fillRect(r()*W,r()*H,1.5,1.5);}
  const sh=g.createLinearGradient(X(Wm*.82),0,X(Wm),0);sh.addColorStop(0,'rgba(0,0,0,0)');sh.addColorStop(1,'rgba(0,0,0,.25)');g.fillStyle=sh;g.fillRect(0,0,W,H);
  g.strokeStyle='rgba(255,255,255,.92)';g.lineWidth=Math.max(1.5,sc*.12);g.strokeRect(X(0),Y(0),X(Wm)-X(0),Y(L)-Y(0));
  const ar=Math.min(6,Wm*.24);g.beginPath();g.arc(X(Wm/2),Y(0),ar*sc,0,Math.PI);g.stroke();g.beginPath();g.arc(X(Wm/2),Y(L),ar*sc,Math.PI,2*Math.PI);g.stroke();
  g.fillStyle='rgba(255,255,255,.92)';for(const yy of[L*.22,L/2,L*.78]){g.beginPath();g.arc(X(Wm/2),Y(yy),Math.max(2,sc*.18),0,7);g.fill();}
  g.fillStyle='rgba(235,240,235,.9)';g.strokeStyle='rgba(60,70,60,.6)';g.lineWidth=1;
  for(const[y0,dir]of[[0,-1],[L,1]]){const x0=X(Wm/2-1.83),x1=X(Wm/2+1.83),ya=Y(y0),yb=Y(y0+dir);g.fillRect(x0,Math.min(ya,yb),x1-x0,Math.abs(yb-ya));g.strokeRect(x0,Math.min(ya,yb),x1-x0,Math.abs(yb-ya));}
}
function drawPitch(){
  const cv=$('pc'),W=cv.clientWidth,H=cv.clientHeight;if(!W||!H||!R)return;
  const dpr=window.devicePixelRatio||1;cv.width=W*dpr;cv.height=H*dpr;const g=cv.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);
  if(R.mode==='route')return drawRoute(g,W,H);
  const L=thr.L,Wm=thr.W,pad=Math.max(10,W*.045),sc=Math.min((W-2*pad)/Wm,(H-2*pad)/L),ox=(W-Wm*sc)/2,oy=(H-L*sc)/2,X=x=>ox+x*sc,Y=y=>oy+y*sc;
  pitchBase(g,W,H,X,Y);const S=R.S;
  if(view==='heat'){
    const cell=Wm/10,gw=10,gh=Math.round(L/cell),ch=L/gh,G=new Float32Array(gw*gh);
    for(let i=1;i<S.length;i++){const s=S[i],gx=Math.min(gw-1,Math.floor(s.px/cell)),gy=Math.min(gh-1,Math.floor(s.py/ch));G[gy*gw+gx]+=Math.min(1,s.t-S[i-1].t);}
    const mx=Math.max(...G);
    for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){const v=G[y*gw+x]/mx;if(v<.02)continue;const c=v<.35?[200,240,90,.18+v]:v<.7?[245,215,60,.35+v*.4]:[255,110,50,.55+v*.35];
      g.fillStyle=`rgba(${c[0]},${c[1]},${c[2]},${Math.min(.92,c[3])})`;g.fillRect(X(x*cell)+1,Y(y*ch)+1,cell*sc-2,ch*sc-2);}
    $('legend').innerHTML='<span><i style="background:rgba(200,240,90,.6)"></i>Some time</span><span><i style="background:#f5d73c"></i>More</span><span><i style="background:#ff6e32"></i>Most time</span>';
  }else if(view==='runs'){
    g.lineCap='round';g.lineJoin='round';
    for(const r of M.runs){const isS=r.pk>=thr.spr2;g.strokeStyle=isS?'#ff5a36':'#ffe14d';g.fillStyle=g.strokeStyle;g.lineWidth=isS?3.5:2.5;
      g.beginPath();for(let i=r.a;i<=r.b;i++){i===r.a?g.moveTo(X(S[i].px),Y(S[i].py)):g.lineTo(X(S[i].px),Y(S[i].py));}g.stroke();
      const e=S[r.b],p=S[Math.max(r.a,r.b-2)],an=Math.atan2(Y(e.py)-Y(p.py),X(e.px)-X(p.px)),k=9;
      g.beginPath();g.moveTo(X(e.px),Y(e.py));g.lineTo(X(e.px)-k*Math.cos(an-.45),Y(e.py)-k*Math.sin(an-.45));g.lineTo(X(e.px)-k*Math.cos(an+.45),Y(e.py)-k*Math.sin(an+.45));g.closePath();g.fill();}
    $('legend').innerHTML=`<span><i style="background:#ffe14d"></i>Fast runs (${M.runs.length})</span><span><i style="background:#ff5a36"></i>Sprints (${M.spr.length})</span>`;
  }else{
    g.lineWidth=1.6;g.lineCap='round';
    for(let i=1;i<S.length;i++){const s=S[i];if(s.seg!==S[i-1].seg)continue;g.strokeStyle=s.v>=thr.spr2?'#ff5a36':s.v>=thr.hsr?'#f5a524':'rgba(255,255,255,.45)';
      g.beginPath();g.moveTo(X(S[i-1].px),Y(S[i-1].py));g.lineTo(X(s.px),Y(s.py));g.stroke();}
    $('legend').innerHTML='<span><i style="background:rgba(255,255,255,.7)"></i>Walking / jogging</span><span><i style="background:#f5a524"></i>High-speed</span><span><i style="background:#ff5a36"></i>Sprint</span>';
  }
}
function drawRoute(g,W,H){
  const S=R.S,b=R.box,pad=22,sc=Math.min((W-2*pad)/b.w,(H-2*pad)/b.h),ox=(W-b.w*sc)/2,oy=(H-b.h*sc)/2,X=x=>ox+x*sc,Y=y=>oy+y*sc;
  g.fillStyle='#16261b';g.fillRect(0,0,W,H);
  g.strokeStyle='rgba(255,255,255,.05)';g.lineWidth=1;const step=Math.pow(10,Math.floor(Math.log10(Math.max(b.w,b.h)/3)));
  for(let x=0;x<=b.w;x+=step){g.beginPath();g.moveTo(X(x),0);g.lineTo(X(x),H);g.stroke();}for(let y=0;y<=b.h;y+=step){g.beginPath();g.moveTo(0,Y(y));g.lineTo(W,Y(y));g.stroke();}
  g.lineWidth=2.2;g.lineCap='round';
  for(let i=1;i<S.length;i++){const s=S[i];if(s.seg!==S[i-1].seg)continue;g.strokeStyle=s.v>=thr.spr2?'#ff5a36':s.v>=thr.hsr?'#f5a524':s.v>=2?'#9be37a':'rgba(255,255,255,.55)';
    g.beginPath();g.moveTo(X(S[i-1].px),Y(S[i-1].py));g.lineTo(X(s.px),Y(s.py));g.stroke();}
  const dot=(p,c)=>{g.beginPath();g.arc(X(p.px),Y(p.py),6,0,7);g.fillStyle=c;g.fill();g.lineWidth=2;g.strokeStyle='#fff';g.stroke();};
  dot(S[0],'#2f9e44');dot(S[S.length-1],'#ff5a36');
  const nice=[10,20,50,100,200,500,1000,2000,5000].find(m=>m*sc>=60)||5000;g.fillStyle='rgba(255,255,255,.85)';g.fillRect(14,H-20,nice*sc,3);
  g.font='12px Barlow, sans-serif';g.fillText(nice>=1000?nice/1000+' km':nice+' m',14,H-26);g.fillText('N ↑',W-34,22);
  $('legend').innerHTML='<span><i style="background:#2f9e44"></i>Start</span><span><i style="background:#ff5a36"></i>Finish</span><span><i style="background:rgba(255,255,255,.7)"></i>Walking</span><span><i style="background:#9be37a"></i>Jogging</span><span><i style="background:#f5a524"></i>Fast</span>';
}
function drawTl(){
  const s=$('tls'),W=s.clientWidth,H=s.clientHeight;if(!W||!H||!R)return;
  const S=R.S,pl=W<520?34:44,pr=10,pt=14,pb=26,iw=W-pl-pr,ih=H-pt-pb,B=5,bins=[];
  for(const p of S){const k=Math.floor(p.m/B);(bins[k]=bins[k]||[0,0]);bins[k][0]+=p.v;bins[k][1]++;}
  const vmax=Math.max(M.top,thr.spr2)*1.08,T=R.play||1,X=m=>pl+m/T*iw,Y=v=>pt+ih-v/vmax*ih;
  let o=`<rect x="${pl}" y="${Y(vmax)}" width="${iw}" height="${Y(thr.spr2)-Y(vmax)}" fill="var(--hot)" opacity=".12"/><rect x="${pl}" y="${Y(thr.spr2)}" width="${iw}" height="${Math.max(0,Y(thr.hsr)-Y(thr.spr2))}" fill="var(--hsr)" opacity=".14"/>`;
  const step=units==='mi'?5:10;for(let u=0;u<=spd(vmax);u+=step){const v=units==='mi'?u/2.23694:u/3.6;o+=`<line x1="${pl}" x2="${pl+iw}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${pl-6}" y="${Y(v)+4}" text-anchor="end" font-size="12" fill="var(--mut)">${u}</text>`;}
  o+=`<text x="${pl-6}" y="10" text-anchor="end" font-size="11" fill="var(--mut)">${spdU()}</text>`;
  const tick=T/60>50?10:5;for(let m=0;m<=T/60;m+=tick)if(W>=520||m%(tick*2)===0)o+=`<text x="${X(m*60)}" y="${H-8}" text-anchor="middle" font-size="12" fill="var(--mut)">${m}′</text>`;
  let d='';bins.forEach((b,k)=>{if(!b)return;d+=(d?'L':'M')+X(k*B+B/2).toFixed(1)+','+Y(b[0]/b[1]).toFixed(1);});
  o+=`<path d="${d}L${X(T)},${Y(0)}L${X(0)},${Y(0)}Z" fill="var(--turf2)" opacity=".18"/><path d="${d}" fill="none" stroke="var(--turf2)" stroke-width="1.6"/>`;
  for(let i=1;i<S.length;i++)if(S[i].seg!==S[i-1].seg)o+=`<line x1="${X(S[i].m)}" x2="${X(S[i].m)}" y1="${pt}" y2="${pt+ih}" stroke="var(--ink)" stroke-dasharray="4 4" opacity=".5"/>`;
  for(const sp of M.spr){const p=S[sp.pi];o+=`<circle cx="${X(p.m)}" cy="${Y(p.v)}" r="4" fill="var(--hot)" stroke="var(--card)" stroke-width="1.5"><title>Sprint at ${mmss(p.m)}: ${f1(spd(p.v))} ${spdU()}</title></circle>`;}
  s.innerHTML=o;
}
/* match period: trim a session by hand */
const hm=t=>new Date(t*1000).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
function setupTrim(){const P=current.points,t0=P[0].t,mx=Math.ceil((P[P.length-1].t-t0)/60);
  $('trS').max=$('trE').max=mx;const tr=current.trim||[0,mx*60];$('trS').value=Math.round(tr[0]/60);$('trE').value=Math.round(tr[1]/60);trLabels();}
function trLabels(){const t0=current.points[0].t;$('trSv').textContent=hm(t0+$('trS').value*60);$('trEv').textContent=hm(t0+$('trE').value*60);}
$('trS').addEventListener('input',()=>{if(+$('trS').value>+$('trE').value-5)$('trS').value=+$('trE').value-5;trLabels();});
$('trE').addEventListener('input',()=>{if(+$('trE').value<+$('trS').value+5)$('trE').value=+$('trS').value+5;trLabels();});
$('trApply').addEventListener('click',async()=>{current.trim=[$('trS').value*60,$('trE').value*60];withSummary(current);await persistCurrent();renderReport();toast('Match period updated');});
$('trReset').addEventListener('click',async()=>{delete current.trim;withSummary(current);await persistCurrent();renderReport();toast('Using the whole session');});
async function persistCurrent(){if(current&&current.source!=='sample')await saveSession(current);}
$('uMi').addEventListener('click',()=>{units='mi';savePrefs();renderReport();});
$('uKm').addEventListener('click',()=>{units='km';savePrefs();renderReport();});
$('tyM').addEventListener('click',async()=>{current.type='match';await persistCurrent();renderReport();});
$('tyT').addEventListener('click',async()=>{current.type='training';await persistCurrent();renderReport();});
$('cnt').addEventListener('change',async e=>{current.exclude=!e.target.checked;await persistCurrent();toast(current.exclude?'Left out of your stats':'Counted in your stats');renderReport();});
$('rpe').addEventListener('change',async e=>{current.rpe=e.target.value;await persistCurrent();});
$('bFlip').addEventListener('click',async()=>{flip=!flip;current.flip=flip;await persistCurrent();renderReport();});
for(const b of document.querySelectorAll('[data-v]'))b.addEventListener('click',()=>{view=b.dataset.v;for(const x of document.querySelectorAll('[data-v]'))x.setAttribute('aria-pressed',x===b);drawPitch();});
const fl={pL:'L',pW:'W',tHsr:'hsr',tSpr:'spr',tSpr2:'spr2',tAcc:'acc'};
for(const id in fl)$(id).addEventListener('change',async e=>{const v=parseFloat(e.target.value);if(v>0){thr[fl[id]]=v;savePrefs();await resummariseAll();if(sampleHist){for(const h of sampleHist)withSummary(h);}renderReport();}});
$('tReset').addEventListener('click',async()=>{thr={...DEF};savePrefs();await resummariseAll();if(sampleHist)for(const h of sampleHist)withSummary(h);renderReport();});
const roP=new ResizeObserver(()=>tab==='Report'&&R&&drawPitch());roP.observe($('pfig'));
const roT=new ResizeObserver(()=>tab==='Report'&&R&&drawTl());roT.observe($('tl'));

/* ---------- backups: gzip JSON files in Downloads ---------- */
function toast(msg){const t=$('toast');t.textContent=msg;t.hidden=false;clearTimeout(toast.h);toast.h=setTimeout(()=>{t.hidden=true;},4000);}
const packPts=pts=>{const t0=pts[0].t;return{t0,p:pts.map(p=>[Math.round((p.t-t0)*1000),Math.round(p.lat*1e6),Math.round(p.lon*1e6)])};};
const unpackPts=o=>o.p.map(([d,la,lo])=>({t:o.t0+d/1000,lat:la/1e6,lon:lo/1e6}));
async function gz(text){if(!window.CompressionStream)return new Blob([text],{type:'application/json'});
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();}
async function ungz(file){const head=new Uint8Array(await file.slice(0,2).arrayBuffer());
  if(head[0]===0x1f&&head[1]===0x8b)return new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();return file.text();}
async function makeBackup(list,withCard){
  const data={app:'FootyMate',version:1,saved:new Date().toISOString(),
    card:withCard?card:undefined,
    sessions:list.filter(s=>s.source!=='sample').map(s=>({id:s.id,source:s.source,fmt:s.fmt,trim:s.trim,exclude:s.exclude,name:s.name,start:s.start,end:s.end,num:s.num,noFix:s.noFix,type:s.type,rpe:s.rpe,flip:s.flip,created:s.created,
      pts:s.points&&s.points.length?packPts(s.points):null}))};
  return gz(JSON.stringify(data));
}
function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
const stamp=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes());};
async function autoBackup(list){if(!LS.get('fm.autoBk',true)||!list.length)return false;
  try{saveBlob(await makeBackup(list,true),'footymate-'+stamp()+'.footymate');LS.set('fm.lastBk',Date.now());return true;}catch(e){return false;}}
$('autoBk').checked=LS.get('fm.autoBk',true);
$('autoBk').addEventListener('change',e=>LS.set('fm.autoBk',e.target.checked));
$('bkAll').addEventListener('click',async()=>{const real=sessions.filter(s=>s.source!=='sample');
  if(!real.length){$('bkNote').textContent='Nothing to back up yet.';return;}
  saveBlob(await makeBackup(real,true),'footymate-full-'+stamp()+'.footymate');LS.set('fm.lastBk',Date.now());
  $('bkNote').textContent='Saved a full backup of '+real.length+' session'+(real.length>1?'s':'')+' to Downloads.';});
$('bkIn').addEventListener('change',async e=>{const files=[...e.target.files];e.target.value='';let added=0,cardBack=false,bad=0;
  for(const f of files){try{const d=JSON.parse(await ungz(f));if(d.app!=='FootyMate'||!Array.isArray(d.sessions))throw 0;
    for(const x of d.sessions){const old=sessions.find(s=>s.id===x.id);if(old&&old.points&&old.points.length)continue;
      const s={...x,points:x.pts?unpackPts(x.pts):[],raw:[]};delete s.pts;{const d=LS.get('fm.deleted',[]).filter(i=>i!==s.id);LS.set('fm.deleted',d);}if(!fixFormat(s))withSummary(s);await DB.put(s);added++;}
    if(d.card&&!card.name&&!card.photo){card={...card,...d.card};LS.set('fm.card',card);cardBack=true;}}
  catch(err){bad++;}}
  await reload();renderList();
  $('bkNote').textContent=(added?'Restored '+added+' session'+(added>1?'s':''):'No new sessions in '+(files.length>1?'those files':'that file'))+(cardBack?' and your player card':'')+'.'+(bad?' '+bad+' file'+(bad>1?'s were':' was')+' not a FootyMate backup.':'');});
function bkStatus(){const t=LS.get('fm.lastBk',null);$('bkNote').textContent=t?'Last backup: '+new Date(t).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+'.':'No backups saved yet.';}

/* ---------- home: player card ---------- */
let card=LS.get('fm.card',{name:'',pos:'CM',photo:''});if({DEF:1,MID:1,FWD:1}[card.pos])card.pos={DEF:'CB',MID:'CM',FWD:'CF'}[card.pos];
const SIL='<svg class="ph" viewBox="0 0 100 110" fill="currentColor"><circle cx="50" cy="34" r="22"/><path d="M8 110c2-28 20-44 42-44s40 16 42 44z"/></svg>';
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const lin=(v,a,b,lo,hi)=>Math.round(clamp(lo+(v-a)/(b-a)*(hi-lo),30,99));
const POS_W={ // weights for PAC, SPR, STA, AGI, PWR, EXP
  GK:[.15,.1,.1,.35,.1,.2],CB:[.15,.1,.2,.2,.15,.2],LB:[.2,.15,.25,.15,.15,.1],RB:[.2,.15,.25,.15,.15,.1],
  DM:[.1,.1,.3,.2,.15,.15],CM:[.1,.1,.3,.15,.2,.15],AM:[.15,.15,.2,.25,.15,.1],LM:[.2,.2,.25,.1,.2,.05],RM:[.2,.2,.25,.1,.2,.05],
  LW:[.3,.25,.1,.2,.1,.05],RW:[.3,.25,.1,.2,.1,.05],SS:[.2,.2,.1,.25,.15,.1],CF:[.25,.25,.05,.2,.15,.1]};
const POS_LAYOUT=[['','CF',''],['LW','SS','RW'],['LM','AM','RM'],['','CM',''],['','DM',''],['LB','CB','RB'],['','GK','']];
function posRating(st,p){const w=POS_W[p]||POS_W.CM,k=['PAC','SPR','STA','AGI','PWR','EXP'];return Math.round(k.reduce((a,x,i)=>a+st[x]*w[i],0));}
function ratings(list){
  const r=list.filter(s=>s.summary&&s.summary.mode!=='route'&&!s.summary.short&&!s.exclude).sort((a,b)=>b.start-a.start),rec=r.slice(0,5).map(s=>s.summary);
  if(!rec.length)return null;
  const avg=f=>rec.reduce((a,x)=>a+f(x),0)/rec.length;
  const st={PAC:lin(Math.max(...rec.map(x=>x.top)),3.5,7.5,45,95),SPR:lin(avg(x=>x.spr/x.mins*10),0,3,40,95),STA:lin(avg(x=>x.wr),40,110,45,95),
    AGI:lin(avg(x=>(x.acc+x.dec)/x.mins*10),0,10,40,95),PWR:lin(avg(x=>x.hsr/x.mins),0,12,40,95),EXP:Math.round(clamp(50+45*Math.log(r.length)/Math.log(40),50,99))};
  const ovr=posRating(st,card.pos);
  return{st,ovr,games:r.length,list:r};
}
function sampleSet(){if(!sampleHist)openSampleData();return sampleHist.concat([sampleSess]).map((s,i)=>({...s,start:s.summary.start||i}));}
function openSampleData(){if(sampleSess)return;const pts=sample(11,40,1);
  sampleSess=withSummary({id:'sample',source:'sample',start:pts[0].t,type:'match',rpe:'6',points:pts});
  sampleHist=[[21,38,.9],[22,42,1],[23,40,.95],[24,45,1.05],[25,36,.85]].map(([sd,mn,ef],i)=>withSummary({id:'s'+sd,source:'sample',rpe:String([5,6,5,7,4][i]),type:'match',points:sample(sd,mn,ef)}));}
function photoColour(g,S,cut){
  const d=g.getImageData(0,0,S,S).data,rs=[],gs=[],bs=[];
  for(let y=0;y<S;y+=4)for(let x=0;x<S;x+=4){const i=(y*S+x)*4,edge=x<S*.08||x>S*.92||y<S*.08;
    if(cut?d[i+3]>200:edge&&y<S*.75){rs.push(d[i]);gs.push(d[i+1]);bs.push(d[i+2]);}}
  if(!rs.length)return null;const med=a=>a.sort((p,q)=>p-q)[a.length>>1],c=[med(rs),med(gs),med(bs)];return cut?c.map(v=>Math.round(v*.5)):c;}
function cardColours(c){
  if(!c)return null;const mix=(k)=>c.map(v=>Math.round(k>0?v+(255-v)*k:v*(1+k)));
  const hex=a=>'#'+a.map(v=>Math.max(0,Math.min(255,v)).toString(16).padStart(2,'0')).join('');
  const lum=(0.2126*c[0]+0.7152*c[1]+0.0722*c[2])/255;
  return{b1:hex(mix(.18)),b2:hex(c),b3:hex(mix(-.45)),ink:lum>0.55?'#15130f':'#ffffff'};}
function applyCardColours(){const el=$('pcard'),cc=cardColours(card.photo?card.bg:null);
  for(const k of['b1','b2','b3'])el.style.setProperty('--'+k,cc?cc[k]:'');el.style.setProperty('--ink2',cc?cc.ink:'');}
function ensureCardColour(){if(!card.photo||card.bg)return;const img=new Image();img.onload=()=>{const S=200,cv=document.createElement('canvas');cv.width=cv.height=S;const g=cv.getContext('2d');g.drawImage(img,0,0,S,S);card.bg=photoColour(g,S,card.cutout);LS.set('fm.card',card);applyCardColours();};img.src=card.photo;}
function renderHome(){showBattery();
  const real=sessions.filter(s=>s.summary&&s.summary.mode!=='route'&&!s.summary.short&&!s.exclude),isSamp=!real.length,R0=ratings(isSamp?sampleSet():real);
  const c=$('pcard');c.className='pcard '+(!R0?'none':R0.ovr>=75?'gold':R0.ovr>=65?'silver':'bronze');
  applyCardColours();ensureCardColour();$('pcOvr').textContent=R0?R0.ovr:'–';$('pcPos').textContent=card.pos||'CM';
  $('pcName').textContent=card.name||'Your name';
  $('pcPhoto').classList.toggle('cut',!!(card.photo&&card.cutout));$('pcPhoto').innerHTML=card.photo?`<img alt="" src="${esc(card.photo)}">`:SIL;
  $('pcStats').innerHTML=['PAC','SPR','STA','AGI','PWR','EXP'].map(k=>`<div><b>${R0?R0.st[k]:'–'}</b><span>${k}</span></div>`).join('');
  $('pcHint').textContent=(isSamp?'Sample ratings until your first game':'Ratings use your last 5 games')+(!card.name||!card.photo?' · tap the card to add your name and photo':'');
  const L=R0?R0.list:[];const tot=L.reduce((a,s)=>a+s.summary.dist,0),best=L.length?Math.max(...L.map(s=>s.summary.top)):0,spr=L.reduce((a,s)=>a+s.summary.spr,0);
  $('season').innerHTML=[[L.length,'','Games'],[dist(tot).toFixed(1),distU(),'Distance'],[L.length?f1(spd(best)):'–',spdU(),'Top speed'],[spr,'','Sprints']]
    .map(([v,u,k])=>`<div><b class="num">${esc(v)}<small>${esc(u)}</small></b><span>${k}${isSamp?' (sample)':''}</span></div>`).join('');
  const LL=$('lastList');
  if(sessions.length){LL.innerHTML=itemHtml(sessions[0]);bindItems(LL);}
  else{LL.innerHTML=`<div class="card" style="margin-top:0"><p class="sub" style="margin:0 0 10px">After a game, tap the sync button at the top to bring it in.</p><div class="rowb"><button class="btn pri" id="hSync">Sync now</button><button class="btn" id="hSample">See a sample report</button></div></div>`;
    $('hSync').addEventListener('click',openSync);$('hSample').addEventListener('click',openSample);}
}
$('seeAll').addEventListener('click',()=>show('Matches'));
let edPos='CM',edStats=null;
function drawPosGrid(){$('edPos').innerHTML=POS_LAYOUT.flat().map(p=>p?`<button type="button" role="radio" aria-checked="${p===edPos}" data-p="${p}">${p}${edStats?`<small>· ${posRating(edStats,p)}</small>`:''}</button>`:'<span></span>').join('');
  for(const b of $('edPos').querySelectorAll('button'))b.addEventListener('click',()=>{edPos=b.dataset.p;drawPosGrid();});}
$('pcard').addEventListener('click',()=>{$('edName').value=card.name||'';edPos=card.pos||'CM';
  const real=sessions.filter(s=>s.summary&&s.summary.mode!=='route'&&!s.summary.short&&!s.exclude),R0=ratings(real.length?real:sampleSet());edStats=R0?R0.st:null;drawPosGrid();$('editSheet').hidden=false;});
$('editSheet').addEventListener('click',e=>{if(e.target.id==='editSheet')closeEdit();});
function closeEdit(){card.name=$('edName').value.trim();card.pos=edPos;LS.set('fm.card',card);$('editSheet').hidden=true;renderHome();}
$('edDone').addEventListener('click',closeEdit);
$('edNoPhoto').addEventListener('click',()=>{card.photo='';card.cutout=false;card.bg=null;LS.set('fm.card',card);renderHome();});
$('edPhoto').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  const img=new Image();img.onload=()=>{const S=600,cv=document.createElement('canvas');cv.width=cv.height=S;const g=cv.getContext('2d'),m=Math.min(img.width,img.height);
    g.drawImage(img,(img.width-m)/2,Math.max(0,(img.height-m)*0.25),m,m,0,0,S,S);
    const px=g.getImageData(0,0,S,S).data;let clear=0;for(let i=3;i<px.length;i+=16)if(px[i]<200)clear++;
    card.cutout=clear/(px.length/16)>0.08;card.bg=photoColour(g,S,card.cutout);card.photo=card.cutout?cv.toDataURL('image/png'):cv.toDataURL('image/jpeg',.85);URL.revokeObjectURL(img.src);LS.set('fm.card',card);renderHome();};
  img.src=URL.createObjectURL(f);});

/* ---------- start ---------- */
try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist();}catch(e){}
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
reload().then(()=>show('Home'));
}
