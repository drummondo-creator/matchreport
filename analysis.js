/* Analysis: GPS points -> pitch-fitted samples -> match metrics. Shared by the app. */
const DEF={hsr:3.8,spr:3.5,spr2:5.0,acc:2.7,L:36.6,W:27.4};   // Powerleague 5-a-side: 40 x 30 yards
let thr={...DEF},flip=false;
function rng(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function sample(seed=11,mins=40,eff=1){
  const r=rng(seed),gauss=()=>Math.sqrt(-2*Math.log(r()+1e-9))*Math.cos(2*Math.PI*r());
  const dt=0.5,pts=[],lat0=52.41,lon0=-1.52,ang=(seed*37%180)*Math.PI/180,mLat=111320,mLon=111320*Math.cos(lat0*Math.PI/180);
  const start=Date.UTC(2026,11,7,19,55,0)/1000-seed*7*86400;
  let x=12.5,y=-60,vx=0,vy=0,t=0;
  const push=()=>{const gx=x+gauss()*.4-12.5,gy=y+gauss()*.4-18.5,ex=gx*Math.cos(ang)-gy*Math.sin(ang),ey=gx*Math.sin(ang)+gy*Math.cos(ang);pts.push({t:start+t,lat:lat0+ey/mLat,lon:lon0+ex/mLon});};
  const walk=(tx,ty)=>{while(Math.hypot(tx-x,ty-y)>1){const d=Math.hypot(tx-x,ty-y);x+=(tx-x)/d*1.3*dt;y+=(ty-y)/d*1.3*dt;t+=dt;push();}};
  walk(12.5,2);
  let tx=12,ty=18,want=1.5;
  for(let k=0;k<mins*60/dt;k++){
    const d=Math.hypot(tx-x,ty-y);
    if(d<1.2||r()<0.03){const p=r()/eff;
      want=p<.62?.5+r()*.9:p<.88?1.8+r()*1.2:p<.97?3.4+r()*.8:4.5+r()*1.2;
      const reach=want>4?10:6;tx=Math.min(24,Math.max(1,x+(r()-.5)*2*reach*.9+(12.5-x)*.06));ty=Math.min(36,Math.max(1,y+(r()-.5)*2*reach*1.2+(18.5-y)*.05));}
    const dd=Math.hypot(tx-x,ty-y)||1,ax=Math.max(-7,Math.min(7,((tx-x)/dd*want-vx)/dt)),ay=Math.max(-7,Math.min(7,((ty-y)/dd*want-vy)/dt));
    vx+=ax*dt;vy+=ay*dt;x+=vx*dt;y+=vy*dt;t+=dt;push();
  }
  walk(12.5,-60);
  pts[900]={...pts[900],lat:pts[900].lat+0.0003};  // a GPS glitch
  return pts;
}

/* ---------- analysis ---------- */
function smooth(pts){
  pts=pts.filter(p=>isFinite(p.t)&&isFinite(p.lat)&&isFinite(p.lon)&&Math.abs(p.lat)<89.9).sort((a,b)=>a.t-b.t);
  if(pts.length<20)throw new Error('Not enough GPS points to build a report.');
  const lat0=pts[0].lat,lon0=pts[0].lon,mLon=111320*Math.cos(lat0*Math.PI/180);
  let P=pts.map(p=>({t:p.t,x:(p.lon-lon0)*mLon,y:(p.lat-lat0)*111320}));
  const g=[];for(let i=1;i<P.length;i++)g.push(P[i].t-P[i-1].t);
  const dt=g.slice().sort((a,b)=>a-b)[g.length>>1]||1,h=Math.max(1,Math.round(.5/dt));
  // GPS jumps: a step faster than a human can run (over 9 m/s between samples) is a glitch, not movement.
  // Remove the step from everything after it, so the track stays continuous and no false speed appears.
  {let ox=0,oy=0;for(let i=1;i<P.length;i++){const a=P[i-1],p=P[i],tt=p.t-a.t;p.x-=ox;p.y-=oy;
    if(tt>0&&tt<=1.5){const dx=p.x-a.x,dy=p.y-a.y,v=Math.hypot(dx,dy)/tt;if(v>9){const k=1-(9*.5*tt)/Math.hypot(dx,dy);ox+=dx*k;oy+=dy*k;p.x-=dx*k;p.y-=dy*k;}}}}
  const n=P.length,O=[];
  for(let i=0;i<n;i++){let ax=0,ay=0,c=0;for(let j=Math.max(0,i-h);j<=Math.min(n-1,i+h);j++){if(Math.abs(P[j].t-P[i].t)>2)continue;ax+=P[j].x;ay+=P[j].y;c++;}O.push({t:P[i].t,x:ax/c,y:ay/c});}
  for(let i=0;i<n;i++){const a=O[i-1];O[i].v=a&&O[i].t-a.t<5?Math.min(11,Math.hypot(O[i].x-a.x,O[i].y-a.y)/Math.max(1e-3,O[i].t-a.t)):0;}
  for(let i=0;i<n;i++){let s=0,c=0;for(let j=Math.max(0,i-h);j<=Math.min(n-1,i+h);j++){s+=O[j].v;c++;}O[i].vs=s/c;}
  for(let i=0;i<n;i++){const k=Math.min(n-1,i+h),j=Math.max(0,i-h),tt=O[k].t-O[j].t;O[i].a=tt>0&&tt<5?(O[k].vs-O[j].vs)/tt:0;}
  return{O,dt,start:pts[0].t};
}
// "moving" = really getting somewhere: over 0.6 m/s across 3 seconds (GPS jitter while standing still goes nowhere), and slower than a car
function markMoving(O){if(O.mvDone)return;let j=0;
  for(let i=0;i<O.length;i++){if(j<i)j=i;while(j<O.length-1&&O[j].t-O[i].t<3)j++;const tt=O[j].t-O[i].t;
    const v=tt>=2&&tt<=5?Math.hypot(O[j].x-O[i].x,O[j].y-O[i].y)/tt:0;O[i].mv=v>0.6&&v<9;}O.mvDone=true;}
// find the pitch: the L x W rectangle, at any angle, that holds the most points
function fitPitch(O,L,W){
  // Look for the pitch using only the time spent moving: sitting at home or in a car park for an hour shouldn't win.
  markMoving(O);const mov=O.filter(p=>p.mv),base=mov.length>200?mov:O;
  const mx=base.map(p=>p.x).sort((a,b)=>a-b)[base.length>>1],my=base.map(p=>p.y).sort((a,b)=>a-b)[base.length>>1];
  const near=base.filter(p=>Math.hypot(p.x-mx,p.y-my)<200);
  const pts=near.length>50?near:base;
  const tryAng=a=>{
    const c=Math.cos(a),s=Math.sin(a);let u0=1e9,v0=1e9,u1=-1e9,v1=-1e9;const U=new Float64Array(pts.length),V=new Float64Array(pts.length);
    pts.forEach((p,i)=>{const u=p.x*c+p.y*s,v=-p.x*s+p.y*c;U[i]=u;V[i]=v;if(u<u0)u0=u;if(u>u1)u1=u;if(v<v0)v0=v;if(v>v1)v1=v;});
    const gw=Math.ceil(u1-u0)+2,gh=Math.ceil(v1-v0)+2,G=new Float64Array((gw+1)*(gh+1));
    for(let i=0;i<U.length;i++)G[(Math.floor(V[i]-v0)+1)*(gw+1)+Math.floor(U[i]-u0)+1]++;
    for(let y=1;y<=gh;y++)for(let x=1;x<=gw;x++)G[y*(gw+1)+x]+=G[(y-1)*(gw+1)+x]+G[y*(gw+1)+x-1]-G[(y-1)*(gw+1)+x-1];
    const ww=Math.min(gw,Math.round(W)),hh=Math.min(gh,Math.round(L));let best=-1,bx=0,by=0;
    for(let y=hh;y<=gh;y++)for(let x=ww;x<=gw;x++){const v=G[y*(gw+1)+x]-G[(y-hh)*(gw+1)+x]-G[y*(gw+1)+x-ww]+G[(y-hh)*(gw+1)+x-ww];if(v>best){best=v;bx=x;by=y;}}
    return{n:best,a,cu:u0+bx-ww/2-1,cv:v0+by-hh/2-1};
  };
  // angles that hold (almost) the most points; of those, pick the one where play fits the tightest box
  const tight=r=>{const c=Math.cos(r.a),s=Math.sin(r.a),U=[],V=[];for(const p of pts){const u=p.x*c+p.y*s-r.cu,v=-p.x*s+p.y*c-r.cv;if(Math.abs(u)<W/2+2&&Math.abs(v)<L/2+2){U.push(u);V.push(v);}}
    U.sort((a,b)=>a-b);V.sort((a,b)=>a-b);const q=(z,f)=>z[Math.floor(f*(z.length-1))]||0;return(q(U,.99)-q(U,.01))*(q(V,.99)-q(V,.01));};
  const all=[];for(let d=0;d<180;d+=1)all.push(tryAng(d*Math.PI/180));
  const top=Math.max(...all.map(r=>r.n)),B0=all.find(r=>r.n===top);
  // the long axis of play (from points inside the best window) tells us which way the pitch runs
  let sxx=0,syy=0,sxy=0,mx2=0,my2=0,k=0;{const c=Math.cos(B0.a),s=Math.sin(B0.a);
    const ins=pts.filter(p=>Math.abs(p.x*c+p.y*s-B0.cu)<W/2+2&&Math.abs(-p.x*s+p.y*c-B0.cv)<L/2+2);
    for(const p of ins){mx2+=p.x;my2+=p.y;k++;}mx2/=k;my2/=k;for(const p of ins){const a=p.x-mx2,b=p.y-my2;sxx+=a*a;syy+=b*b;sxy+=a*b;}}
  const pca=.5*Math.atan2(2*sxy,sxx-syy)-Math.PI/2;   // direction of the pitch's length, as a fit angle
  const dAng=(a,b)=>{let d=Math.abs(a-b)%Math.PI;return Math.min(d,Math.PI-d);};
  let B=null,ba=1e18;
  for(const r of all)if(r.n>=top*.985&&dAng(r.a,pca)<25*Math.PI/180){const ar=tight(r)*(1+dAng(r.a,pca));if(ar<ba){ba=ar;B=r;}}
  if(!B)B=B0;
  // centre on where play actually happened, in any direction where play didn't fill the pitch
  const c=Math.cos(B.a),s=Math.sin(B.a),inU=[],inV=[];
  for(const p of pts){const u=p.x*c+p.y*s-B.cu,v=-p.x*s+p.y*c-B.cv;if(Math.abs(u)<W/2+3&&Math.abs(v)<L/2+3){inU.push(u);inV.push(v);}}
  const q=(z,f)=>z[Math.floor(f*(z.length-1))];inU.sort((a,b)=>a-b);inV.sort((a,b)=>a-b);
  if(inU.length>20){const su=q(inU,.995)-q(inU,.005),sv=q(inV,.995)-q(inV,.005);
    if(su<W-1)B.cu+=(q(inU,.995)+q(inU,.005))/2;if(sv<L-1)B.cv+=(q(inV,.995)+q(inV,.005))/2;}
  return{a:B.a,cu:B.cu,cv:B.cv,share:inU.length/O.length};
}
function build(sm,fit,L,W){
  const c=Math.cos(fit.a),s=Math.sin(fit.a);
  const Q=sm.O.map(p=>{let px=p.x*c+p.y*s-fit.cu+W/2,py=-p.x*s+p.y*c-fit.cv+L/2;if(flip){px=W-px;py=L-py;}return{p,px,py};});
  driftFix(Q,L,W);
  const S=[];let play=0,seg=-1,last=null;
  for(const{p,px,py}of Q){
    if(px<-2||px>W+2||py<-2||py>L+2)continue;
    if(!last||p.t-last.t>30)seg++;else play+=p.t-last.t;
    S.push({t:p.t,m:play,px:Math.max(0,Math.min(W,px)),py:Math.max(0,Math.min(L,py)),v:p.vs,a:p.a,mv:p.mv,seg,d:last&&p.t-last.t<=30?Math.hypot(p.x-last.x,p.y-last.y):0});last=p;}
  if(S.length<20)throw new Error('Hardly any of the track falls on a pitch of this size. Check the pitch size in settings.');
  return{S,play,start:S[0].t,segs:seg+1,share:S.length/sm.O.length,fitShare:fit.share};
}
// GPS drift: the whole track slowly wanders by 10-15 m over a game. Every few minutes, if play spills over a touchline,
// nudge that stretch back just enough to fit; never move it when it already fits, so real changes of position stay.
function driftFix(Q,L,W){
  if(Q.length<50)return;const t0=Q[0].p.t,t1=Q[Q.length-1].p.t,step=240,half=180,K=[];
  const q=(z,f)=>z[Math.floor(f*(z.length-1))];
  for(let tc=t0;tc<=t1;tc+=step){const B=Q.filter(o=>o.p.mv&&Math.abs(o.p.t-tc)<=half&&o.px>-12&&o.px<W+12&&o.py>-12&&o.py<L+12);
    if(B.length<150){K.push({t:tc,dx:null,dy:null});continue;}
    const X=B.map(o=>o.px).sort((a,b)=>a-b),Y=B.map(o=>o.py).sort((a,b)=>a-b),fix=(lo,hi,size)=>hi-lo>size?((size-hi-lo)/2):lo<0?-lo:hi>size?size-hi:0;
    K.push({t:tc,dx:fix(q(X,.03),q(X,.97),W),dy:fix(q(Y,.03),q(Y,.97),L)});}
  // fill gaps from neighbours, then interpolate smoothly in time
  let lastK=null;for(const k of K){if(k.dx==null&&lastK){k.dx=lastK.dx;k.dy=lastK.dy;}if(k.dx!=null)lastK=k;}
  let nextK=null;for(let i=K.length-1;i>=0;i--){if(K[i].dx==null&&nextK){K[i].dx=nextK.dx;K[i].dy=nextK.dy;}if(K[i].dx!=null)nextK=K[i];}
  if(!K.length||K[0].dx==null)return;
  let j=0;for(const o of Q){const t=o.p.t;while(j<K.length-2&&K[j+1].t<t)j++;const A=K[j],B=K[Math.min(j+1,K.length-1)];
    const u=B.t>A.t?Math.max(0,Math.min(1,(t-A.t)/(B.t-A.t))):0;o.px+=A.dx+(B.dx-A.dx)*u;o.py+=A.dy+(B.dy-A.dy)*u;}
}
function events(S,test,minDur){
  const out=[];let i0=-1;
  for(let i=0;i<=S.length;i++){const ok=i<S.length&&test(S[i])&&(i0<0||S[i].seg===S[i0].seg);
    if(ok&&i0<0)i0=i;if(!ok&&i0>=0){if(S[i-1].t-S[i0].t>=minDur)out.push([i0,i-1]);i0=ok?i:-1;}}
  return out;
}
function metrics(R){
  const{S}=R;let total=0,hsr=0,top=0;const z=[0,0,0,0],zt=[0,0,0,0];
  for(let i=1;i<S.length;i++){const s=S[i];if(s.seg!==S[i-1].seg)continue;const tt=s.t-S[i-1].t;
    total+=s.d;if(s.v>=thr.hsr)hsr+=s.d;top=Math.max(top,s.v);
    const k=s.v>=thr.spr2?3:s.v>=thr.hsr?2:s.v>=2?1:0;z[k]+=s.d;zt[k]+=tt;}
  const runOf=([a,b])=>{let d=0,pk=0,pi=a;for(let i=a;i<=b;i++){d+=i>a?S[i].d:0;if(S[i].v>pk){pk=S[i].v;pi=i;}}return{a,b,d,pk,pi,dur:S[b].t-S[a].t};};
  const spr=events(S,s=>s.v>=thr.spr,1).map(runOf).filter(r=>r.pk>=thr.spr2);
  const runs=events(S,s=>s.v>=Math.min(thr.spr,thr.hsr),1).map(runOf).filter(r=>r.d>=4);
  const acc=events(S,s=>s.a>=thr.acc,0).length,dec=events(S,s=>s.a<=-thr.acc,0).length;
  const mins=R.play/60||1;
  return{total,hsr,top,z,zt,spr,runs,acc,dec,wr:total/mins,mins};
}
function summarise(R,M){return{mode:R.mode,short:M.mins<10,mins:M.mins,dist:M.total,top:M.top,hsr:M.hsr,spr:M.spr.length,acc:M.acc,dec:M.dec,wr:M.wr,start:R.start};}
// Not every session is a game on a pitch (a walk, a run). If most of the track doesn't fit the pitch, show the whole route instead.
function buildRoute(sm){
  const O=sm.O;let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(const p of O){x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);y0=Math.min(y0,p.y);y1=Math.max(y1,p.y);}
  const S=[];let play=0,seg=-1,last=null;
  for(const p of O){if(!last||p.t-last.t>30)seg++;else play+=p.t-last.t;
    S.push({t:p.t,m:play,px:p.x-x0,py:y1-p.y,v:p.vs,a:p.a,seg,d:last&&p.t-last.t<=30?Math.hypot(p.x-last.x,p.y-last.y):0});last=p;}
  return{S,play,start:S[0].t,segs:seg+1,share:1,mode:'route',box:{w:Math.max(20,x1-x0),h:Math.max(20,y1-y0)}};
}
// trim: optional [from, to] in seconds since the first point, to keep only part of a session
function analysePoints(points,trim){
  if(trim&&points.length){const t0=points[0].t,k=points.filter(p=>p.t-t0>=trim[0]&&p.t-t0<=trim[1]);if(k.length>=20)points=k;}
  const sm=smooth(points);const fit=fitPitch(sm.O,thr.L,thr.W);
  let R=null;try{R=build(sm,fit,thr.L,thr.W);}catch(e){}
  // a match if most of the session fits the pitch, or if at least 10 minutes of active movement does
  // (so a tracker left running on the way home still gives a match report)
  let movOn=0,movAll=0;
  if(R){for(const p of sm.O)if(p.mv)movAll++;for(const s of R.S)if(s.mv)movOn++;}
  const activeMins=movOn*(sm.dt||0.2)/60;
  if(R&&(R.share>=0.5||(activeMins>=10&&movOn>=movAll*0.35)))R.mode='pitch';else R=buildRoute(sm);
  return{sm,R,M:metrics(R)};}
