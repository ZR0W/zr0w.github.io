// Mech Crew: a three-player co-op giant-robot game in 3D (three.js r128, global build from cdnjs).
//
// One shared screen: the arena on top, three seat panels below (P1 treads, P2 torso, P3 arms), multi-touch or
// keyboard. The tank's physics is a lightweight rigid-body model: skid-steer tracks with load transfer, a torque-
// limited torso slew motor whose reaction twists the hull, per-part masses whose motion moves the centre of mass,
// a soft suspension between the treads and the upper body, and tipping about the support edge with ground contact
// (a fallen tank stays down until the crew levers it up with the cannon kick and a punch). Maps: Arena (waves of
// enemies), Sandbox (practice dummies) and Race (hilly circuit with speed bumps and loose blocks, lap timing).
// A two-legged "walker" (inverted-pendulum balance) is in the code but hidden from the menu (on hold).
// Agent guide: .claude/skills/mech-crew/SKILL.md
(function () {
'use strict';
const HEADLESS=!!window.__headless;
const msg=document.getElementById('msg');
if(!HEADLESS&&!window.THREE){msg.textContent='Could not load the 3D engine. Check your connection and reload.';return}
if(msg)msg.remove();
const cv=document.getElementById('ui'),ctx=cv.getContext('2d'),glc=document.getElementById('gl');
const G=9.81,TAU=Math.PI*2,FONT='"Chakra Petch",system-ui,sans-serif';
const COL={drive:'#ffb020',torso:'#2ad4ff',arms:'#ff4fa3',mech:'#ffc21a',bg:'#1b1d21'};
// ---------- physical parameters (SI) ----------
const P={M:30000,mCh:11000,mCan:4000,zCh:1.0,zTorso:4.6,zCan:4.3,mArm:4000,mTorso:11000,w:1.5,l:2.4,h0:2.4,hArm:1.0,vmax:10,Pmax:150000,tiltI:1.5,bumpKick:2,baseLoad:0.3,Fbrake:95000,Kt:120000,Fmot:140000,
  muLong:0.8,muLat:0.55,Iz:90000,tauT:230000,torsoVmax:2.8,shoulder:1.35,armL:3.4,punch:2.2,bodyR:2.4,
  shoulderH:3.1,toppleAng:1.0};
const clamp=(v,a,b)=>v<a?a:v>b?b:v,sat=v=>clamp(v,-1,1);
const wrap=a=>{while(a>Math.PI)a-=TAU;while(a<-Math.PI)a+=TAU;return a};
const rnd=(a,b)=>a+Math.random()*(b-a);
let worldW=48,worldH=40,MAP='arena';
// ---------- racetrack: closed Catmull-Rom loop resampled every metre, gaussian hills, speed bumps, loose concrete blocks
const TRACK={W:16,P:[],N:0,len:0,hills:[],bumps:[],blocks0:[]};
(function buildTrack(){
  const C=[[40,135],[110,147],[170,142],[205,125],[216,95],[202,64],[172,50],[150,70],[128,90],[100,82],[86,56],[96,32],[70,20],[40,28],[24,60],[28,102]],n=C.length,raw=[];
  for(let i=0;i<n;i++){const p0=C[(i-1+n)%n],p1=C[i],p2=C[(i+1)%n],p3=C[(i+2)%n];
    for(let k=0;k<60;k++){const t=k/60,t2=t*t,t3=t2*t,f=j=>0.5*(2*p1[j]+(-p0[j]+p2[j])*t+(2*p0[j]-5*p1[j]+4*p2[j]-p3[j])*t2+(-p0[j]+3*p1[j]-3*p2[j]+p3[j])*t3);raw.push([f(0),f(1)])}}
  const cum=[0];for(let i=1;i<=raw.length;i++){const a=raw[i-1],b=raw[i%raw.length];cum.push(cum[i-1]+Math.hypot(b[0]-a[0],b[1]-a[1]))}
  const L=cum[raw.length],N=Math.floor(L);let j=0;
  for(let i=0;i<N;i++){const sd=i*L/N;while(cum[j+1]<sd)j++;const a=raw[j],b=raw[(j+1)%raw.length],u=(sd-cum[j])/(cum[j+1]-cum[j]);TRACK.P.push({x:a[0]+(b[0]-a[0])*u,y:a[1]+(b[1]-a[1])*u})}
  TRACK.N=N;TRACK.len=L;
  for(let i=0;i<N;i++){const a=TRACK.P[(i-1+N)%N],b=TRACK.P[(i+1)%N],d=Math.hypot(b.x-a.x,b.y-a.y);TRACK.P[i].tx=(b.x-a.x)/d;TRACK.P[i].ty=(b.y-a.y)/d}
  const at=(f,off)=>{const q=TRACK.P[Math.floor(f*N)%N];return {x:q.x-q.ty*off,y:q.y+q.tx*off,tx:q.tx,ty:q.ty}};
  TRACK.at=at;
  for(const [f,off,A,sg] of [[0.11,0,5,18],[0.37,0,-3,13],[0.61,0,4.5,11],[0.84,13,4.5,12],[0.95,-26,3,16]]){const q=at(f,off);TRACK.hills.push({x:q.x,y:q.y,A,s2:sg*sg})}
  for(const f of [0.04,0.06,0.30,0.53,0.72,0.79]){const q=at(f,0);TRACK.bumps.push({x:q.x,y:q.y,tx:q.tx,ty:q.ty,H:0.5,half:0.75})}
  for(const [f,off] of [[0.2,4],[0.45,-4],[0.47,3.5],[0.66,0],[0.9,5],[0.92,-5],[0.93,1]]){const q=at(f,off);TRACK.blocks0.push({x:q.x,y:q.y})}
})();
function groundH(x,y,smooth){
  if(MAP!=='race')return 0;
  let h=0.8*Math.sin(x/23)*Math.cos(y/19);
  for(const k of TRACK.hills){const dx=x-k.x,dy=y-k.y;h+=k.A*Math.exp(-(dx*dx+dy*dy)/k.s2)}
  if(!smooth)for(const b of TRACK.bumps){const dx=x-b.x,dy=y-b.y,a=dx*b.tx+dy*b.ty;if(Math.abs(a)<b.half){const l=-dx*b.ty+dy*b.tx;if(Math.abs(l)<TRACK.W/2+0.5)h+=b.H*0.5*(1+Math.cos(Math.PI*a/b.half))}}
  return h;
}
// nearest centreline sample (windowed search around the last hit)
function trackNear(x,y,hint){
  const N=TRACK.N;let bi=0,bd=1e18;
  const scan=(i0,i1)=>{for(let k=i0;k<=i1;k++){const i=((k%N)+N)%N,q=TRACK.P[i],d=(q.x-x)**2+(q.y-y)**2;if(d<bd){bd=d;bi=i}}};
  if(hint!=null)scan(hint-50,hint+50);if(hint==null||bd>900)scan(0,N-1);
  const q=TRACK.P[bi];return {i:bi,lat:-(x-q.x)*q.ty+(y-q.y)*q.tx,dist:Math.sqrt(bd)};
}
let blocks=[];

// ---------- layout ----------
let W=0,H=0,dpr=1,arena={x:0,y:0,w:1,h:1},panels=[],touchUsed=false,camBtn={x:0,y:0,w:0,h:0},menuBtn={x:6,y:5,w:72,h:30},tuneBtn={x:84,y:5,w:74,h:30};
function layout(){
  dpr=Math.min(2,window.devicePixelRatio||1);W=innerWidth;H=innerHeight;
  cv.width=W*dpr;cv.height=H*dpr;
  const portrait=H>W,ch=Math.round(portrait?clamp(H*0.36,210,330):clamp(H*0.34,190,270)),top=40;
  arena={x:0,y:top,w:W,h:H-ch-top};
  const pw=W/3;panels=['drive','torso','arms'].map((k,i)=>({k,x:i*pw,y:H-ch,w:pw,h:ch}));
  const bw=Math.min(150,W*0.3);camBtn={x:Math.max(W/2-bw/2,166),y:5,w:bw,h:30};
  buildControls();
  if(!HEADLESS){glc.style.left='0px';glc.style.top=arena.y+'px';glc.style.width=arena.w+'px';glc.style.height=arena.h+'px';
    renderer.setPixelRatio(dpr);renderer.setSize(arena.w,arena.h,false);cam.aspect=arena.w/arena.h;cam.updateProjectionMatrix()}
}
const arenaPillars=[[0.22,0.3],[0.78,0.32],[0.5,0.78]].map(([a,b])=>({x:a*48,y:b*40,r:1.6}));
let pillars=arenaPillars;
function setMap(m){
  MAP=m==='race'?'race':'arena';
  if(MAP==='race'){worldW=240;worldH=170;pillars=[];blocks=TRACK.blocks0.map(b=>({x:b.x,y:b.y,vx:0,vy:0,r:0.85,m:1500,a:Math.random()*3,spin:0}))}
  else{worldW=48;worldH=40;pillars=arenaPillars;blocks=[]}
  if(!HEADLESS)buildMap();
}

// ---------- controls ----------
const ctl={};
const input={T:0,S:0,psiT:0,aimT:0,raiseT:0,fire:false,punchQ:[false,false]};
function buildControls(){
  for(const p of panels){
    const top=p.y+50,bh=p.h-50-(touchUsed?8:20);
    if(p.k!=='arms'){const r=Math.max(30,Math.min(p.w*0.36,bh*0.44));ctl[p.k]={cx:p.x+p.w/2,cy:top+bh/2,r,panel:p}}
    else{
      const pad=Math.max(56,Math.min(p.w*0.82,bh*0.5)),px=p.x+(p.w-pad)/2,py=top;
      const rest=top+bh-(py+pad)-6,gap=6,bw=(p.w-24-gap)/2,bhh=Math.max(26,(rest-gap)/2);
      ctl.pad={x:px,y:py,s:pad};
      ctl.pl={x:p.x+12,y:py+pad+6,w:bw,h:bhh,label:'CANNON'};
      ctl.pr={x:p.x+12+bw+gap,y:py+pad+6,w:bw,h:bhh,label:'PUNCH'};
      ctl.fire={x:p.x+12,y:py+pad+6+bhh+gap,w:p.w-24,h:bhh,label:'ARM GUN'};
    }
  }
}
const inRect=(r,x,y)=>x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h;
function hit(x,y){
  if(inRect(camBtn,x,y))return 'cam';
  if(game.mode==='play'&&inRect(menuBtn,x,y))return 'menu';
  if(game.mode==='play'&&game.sandbox&&inRect(tuneBtn,x,y))return 'tune';
  if(game.mode!=='play'){for(const k in ovl)if(inRect(ovl[k],x,y))return 'ovl_'+k}
  if(y<panels[0].y)return 'arena';
  for(const k of ['pl','pr','fire'])if(inRect(ctl[k],x,y))return k;
  const pd=ctl.pad;if(x>=pd.x-14&&x<=pd.x+pd.s+14&&y>=pd.y-14&&y<=pd.y+pd.s+14)return 'pad';
  for(const p of panels)if(inRect(p,x,y))return p.k==='arms'?null:p.k;
  return null;
}
const ptr=new Map(),held={pl:0,pr:0,fire:0};let joy={x:0,y:0},camYaw=-Math.PI/2;
function applyPtr(c,x,y){
  if(c==='drive'){const j=ctl.drive;let dx=(x-j.cx)/j.r,dy=(y-j.cy)/j.r;const m=Math.hypot(dx,dy);if(m>1){dx/=m;dy/=m}joy={x:dx,y:dy}}
  else if(c==='torso'){const d=ctl.torso;if(Math.hypot(x-d.cx,y-d.cy)>6)input.psiT=wrap(Math.atan2(y-d.cy,x-d.cx)+Math.PI/2)}
  else if(c==='pad'){const p=ctl.pad;input.aimT=clamp(((x-p.x)/p.s)*2-1,-1,1);input.raiseT=clamp(1-(y-p.y)/p.s,0,1)}
}
cv.addEventListener('pointerdown',e=>{
  if(e.pointerType==='touch'&&!touchUsed){touchUsed=true;buildControls()}
  audio();const c=hit(e.clientX,e.clientY);if(!c)return;
  if(c==='cam'){camMode=(camMode+1)%CAMS.length;return}
  if(c==='menu'){toMenu();return}
  if(c==='tune'){toggleTune();return}
  if(c.startsWith('ovl_')){const k=c.slice(4);if(k==='arena'||k==='sandbox'||k==='race')pickMode(k);else if(k==='tank'||k==='biped')pickRobot(k);else if(k==='go')startGame();else if(k==='menu')game.mode='title';return}
  if(c==='arena'){if(game.mode==='over')startGame();return}
  ptr.set(e.pointerId,c);try{cv.setPointerCapture(e.pointerId)}catch(_){}
  if(c==='pl'){held.pl++;input.punchQ[0]=true}else if(c==='pr'){held.pr++;input.punchQ[1]=true}else if(c==='fire')held.fire++;
  else applyPtr(c,e.clientX,e.clientY);
  e.preventDefault();
});
cv.addEventListener('pointermove',e=>{const c=ptr.get(e.pointerId);if(c)applyPtr(c,e.clientX,e.clientY)});
function release(e){const c=ptr.get(e.pointerId);if(!c)return;ptr.delete(e.pointerId);if(c==='drive')joy={x:0,y:0};if(c in held)held[c]=Math.max(0,held[c]-1)}
cv.addEventListener('pointerup',release);cv.addEventListener('pointercancel',release);
cv.addEventListener('contextmenu',e=>e.preventDefault());
const keys={};
addEventListener('keydown',e=>{keys[e.code]=true;audio();
  if(e.code==='KeyU')input.punchQ[0]=true;if(e.code==='KeyO')input.punchQ[1]=true;
  if(e.code==='KeyC')camMode=(camMode+1)%CAMS.length;
  if((e.code==='Enter'||e.code==='Space')&&game.mode!=='play')startGame();
  if(game.mode==='title'){if(e.code==='Digit1')pickMode('arena');if(e.code==='Digit2')pickMode('sandbox');if(e.code==='Digit3')pickMode('race');}
  if(e.code==='Escape'){if(game.mode==='play')toMenu();else game.mode='title'}
  if(['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault()});
addEventListener('keyup',e=>{keys[e.code]=false});
function readKeys(dt){
  let T=-joy.y,S=joy.x;
  if(keys.KeyW)T=1;if(keys.KeyS)T=-1;if(keys.KeyA)S=-1;if(keys.KeyD)S=1;
  input.T=T;input.S=S;
  if(keys.ArrowLeft)input.psiT=wrap(input.psiT-2.2*dt);if(keys.ArrowRight)input.psiT=wrap(input.psiT+2.2*dt);
  if(keys.KeyI)input.raiseT=clamp(input.raiseT+1.2*dt,0,1);if(keys.KeyK)input.raiseT=clamp(input.raiseT-1.2*dt,0,1);
  if(keys.KeyJ)input.aimT=clamp(input.aimT-1.5*dt,-1,1);if(keys.KeyL)input.aimT=clamp(input.aimT+1.5*dt,-1,1);
  input.fire=held.fire>0||keys.KeyP||keys.Space;
}

// ---------- audio ----------
let AC=null;
function audio(){if(AC||HEADLESS)return;try{AC=new (window.AudioContext||window.webkitAudioContext)()}catch(_){AC=false}}
function sfx(type){
  if(!AC)return;try{
  const t=AC.currentTime,o=AC.createOscillator(),g=AC.createGain();o.connect(g);g.connect(AC.destination);
  const s={fire:[180,60,0.18,'sawtooth',0.12],punch:[90,40,0.2,'square',0.1],boom:[120,30,0.4,'sawtooth',0.18],
    thud:[70,30,0.3,'triangle',0.25],hurt:[300,120,0.15,'square',0.08],warn:[880,880,0.08,'square',0.04]}[type];
  o.type=s[3];o.frequency.setValueAtTime(s[0],t);o.frequency.exponentialRampToValueAtTime(s[1],t+s[2]);
  g.gain.setValueAtTime(s[4],t);g.gain.exponentialRampToValueAtTime(0.001,t+s[2]);o.start(t);o.stop(t+s[2]+0.02)}catch(_){}
}

// ---------- tuning (sliders): component masses, top speed, engine power, torso motor ----------
const TUNE_DEF={mCh:11,mTorso:11,mCan:4,mArm:4,vmax:36,power:300,tau:230,brake:6.3};
let TUNE=Object.assign({},TUNE_DEF);
try{const t=JSON.parse(localStorage.getItem('mechcrew3d_tune')||'null');if(t)Object.assign(TUNE,t)}catch(_){}
function applyTune(){
  P.mCh=TUNE.mCh*1000;P.mTorso=TUNE.mTorso*1000;P.mCan=TUNE.mCan*1000;P.mArm=TUNE.mArm*1000;
  P.M=P.mCh+P.mTorso+P.mCan+P.mArm;P.Iz=90000*P.M/30000;
  P.vmax=TUNE.vmax/3.6;P.Pmax=TUNE.power*1000/2;P.tauT=TUNE.tau*1000;P.Fbrake=TUNE.brake*P.M/2;P.Fmot=140000*Math.max(1,P.M/30000);
}
applyTune();
// centre-of-mass height from the parts (hull low, torso + reactor high, cannon on the shoulder, arm wherever it is)
function comHeight(A){return (P.mCh*P.zCh+P.mTorso*P.zTorso+P.mCan*A[0].mz+P.mArm*A[1].mz)/P.M}

// ---------- game state ----------
let R=null,enemies=[],shots=[],parts=[],shake=0,banner={t:0,txt:''};
const game={mode:'title',sel:'arena',robot:'tank',sandbox:false,score:0,wave:0,toSpawn:0,spawnT:0,breakT:0,topples:0,saves:0,best:0};
try{game.best=+localStorage.getItem('mechcrew3d_best')||0;game.bestLap=+localStorage.getItem('mechcrew3d_lap')||0;{const m=localStorage.getItem('mechcrew3d_mode');game.sel=m==='sandbox'||m==='race'?m:'arena'}game.robot='tank'}catch(_){} // walker on hold
function pickRobot(m){game.robot=m;R=newRobot(m);try{localStorage.setItem('mechcrew3d_robot',m)}catch(_){}}
function pickMode(m){game.sel=m;if(game.mode!=='play'){setMap(m==='race'?'race':'arena');R=newRobot(game.robot)}try{localStorage.setItem('mechcrew3d_mode',m)}catch(_){}}
const dummySpots=[[0.3,0.62],[0.7,0.62],[0.5,0.22],[0.14,0.82],[0.86,0.82]].map(([a,b])=>({x:a*worldW,y:b*worldH,t:0}));
let ovl={};
function newRobot(type){
  const r={type:type||'tank',hurry:1,vdS:0,risk:0,armA:{x:0,y:0},feet:null,stepping:false,gp:'ds',ph:0,stance:0,lastSwing:1,xi:{x:0,y:0},p:{x:0,y:0},poly:null,xiOut:0,tipping:false,fall:0,fd:{x:1,y:0},pv:{x:0,y:0},zc:3.6,x:worldW/2,y:worldH*0.55,th:-Math.PI/2,vx:0,vy:0,om:0,psi:-Math.PI/2,psiV:0,aim:0,e:0,
    punch:[{t:-1,cd:0,hit:false},{t:-1,cd:0,hit:false}],roll:0,rollV:0,pitch:0,pitchV:0,swR:0,swRv:0,swP:0,swPv:0,
    aL:{x:0,y:0},cOff:{x:0,y:0},hist:null,trk:[0,0],heat:0,lock:false,cd:0,side:0,
    state:'ok',st:0,fallen:false,kickR:0,kickP:0,crec:0,ccd:0,gz:0,slF:0,slS:0,tpC:0,trC:0,tpV:0,trV:0,tpA:0,trA:0,offTrack:false,ti:null,belt:0,cR:{k:0.12},cP:{k:0.065},critR:0.5,critP:0.6,tipFrac:0,cS:0,cF:0,aS:0,aF:0,hC:2.4,hp:100,slip:0,tipWarn:0,stab:{x:0,y:0},FL:0,FR:0,peak:0,rollF:0,pitchF:0};
  if(MAP==='race'){const q=TRACK.P[TRACK.N-10];r.x=q.x;r.y=q.y;r.th=Math.atan2(q.ty,q.tx);r.psi=r.th;r.ti=TRACK.N-10}
  if(r.type==='biped')resetFeet(r);return r;
}
function startGame(){
  for(const e of enemies)killMesh(e);for(const s of shots)killMesh(s);
  setMap(game.sel==='race'?'race':'arena');
  R=newRobot(game.robot);enemies=[];shots=[];parts=[];
  input.psiT=0;input.aimT=0;input.raiseT=0;
  Object.assign(game,{mode:'play',sandbox:game.sel!=='arena',race:game.sel==='race',lap:0,lapT:0,last:0,cp:0,score:0,wave:0,toSpawn:0,breakT:1.2,topples:0,saves:0,rights:0});
  for(const d of dummySpots)d.t=0.5;
}
function toMenu(){toggleTune(false);if(R){R.vx=R.vy=0}for(const e of enemies)killMesh(e);for(const s of shots)killMesh(s);enemies=[];shots=[];game.mode='title'}

// arm geometry (relative to chassis centre, world-oriented), consistent with the 3D model
function arms(r){
  const out=[];
  for(let i=0;i<2;i++){
    const sd=i?1:-1,nx=-Math.sin(r.psi),ny=Math.cos(r.psi);
    const a=r.psi+r.aim*0.6,dx=Math.cos(a),dy=Math.sin(a);
    const t=r.punch[i].t;let pe=0;
    if(t>=0)pe=t<0.1?P.punch*t/0.1:t<0.35?P.punch*(1-(t-0.1)/0.25):0;
    const elev=-0.55*(1-r.e),L=P.armL+pe,reach=0.3+L*Math.cos(elev);
    const sx=nx*sd*P.shoulder,sy=ny*sd*P.shoulder;
    const shH=(r.type==='biped'?BP.shoulderH:P.shoulderH);
    if(i===0&&r.type!=='biped'){ // left: shoulder-mounted cannon, fixed to the torso, recoils back along its slide
      const cdx=Math.cos(r.psi),cdy=Math.sin(r.psi),rb=-0.8*(r.crec||0);
      out.push({sx,sy,fx:sx+cdx*(2.6+rb),fy:sy+cdy*(2.6+rb),cx:sx+cdx*(0.5+rb*0.5),cy:sy+cdy*(0.5+rb*0.5),dx:cdx,dy:cdy,reach:2.6,pe:0,elev:0,fz:P.zCan,sz:P.zCan-0.3,mz:P.zCan,m:P.mCan,cannon:true});continue}
    out.push({sx,sy,fx:sx+dx*reach,fy:sy+dy*reach,cx:sx+dx*reach*0.6,cy:sy+dy*reach*0.6,dx,dy,reach,pe,elev,fz:shH+L*Math.sin(elev),sz:shH,mz:shH+0.6*L*Math.sin(elev),m:P.mArm});
  }
  return out;
}

// one tipping axis: rigid body rotating about its support edge (track edge or track end)
function tilt(ang,vel,a,c,half,h,dt){
  let impact=0;
  if(ang===0){
    if(a*h-G*(half-c)>0){ang=1e-4;vel=0}else if(-a*h-G*(half+c)>0){ang=-1e-4;vel=0}else return [0,0,0];
  }
  const sg=ang>0?1:-1,d=Math.max(0.05,half-sg*c),A=sg*a,aa=Math.abs(ang);
  const sn=Math.sin(aa),cs=Math.cos(aa);
  const tq=A*(d*sn+h*cs)-G*(d*cs-h*sn);
  vel+=sg*tq/((d*d+h*h)*2.0)*dt;vel*=1-0.5*dt;ang+=vel*dt;
  if(ang*sg<=0){impact=Math.abs(vel);if(impact>0.7){vel=-vel*0.3;ang=sg*1e-4}else{ang=0;vel=0}}
  return [ang,vel,impact];
}

// points of the body that can touch the ground, in hull coordinates: [u (forward or lateral), height, radius]
function contactPts(r,A,fwd){
  const fx=Math.cos(r.th),fy=Math.sin(r.th),sx=-fy,sy=fx,rel=r.psi-r.th,pts=[],U=(cf,cs)=>fwd?cf:cs;
  for(const a of[-1,1])for(const b of[-1,1]){pts.push([U(a*P.l,b*(P.w+0.48)),1.1,0.05]);pts.push([U(a*2.0,b*1.15),2.1,0.05])}
  for(let k=0;k<6;k++){const an=rel+k*Math.PI/3+Math.PI/6,cf=Math.cos(an)*1.65,cs=Math.sin(an)*1.65;pts.push([U(cf,cs),3.6,0.05],[U(cf,cs),2.1,0.05])}
  const pr=(X,Y)=>[X*fx+Y*fy,X*sx+Y*sy];
  for(const a of A){const [sf,ss]=pr(a.sx,a.sy),[ff,fs]=pr(a.fx,a.fy);
    pts.push([U(sf,ss),a.sz,0.55],[U(ff,fs),a.fz,a.cannon?0.35:0.45,a.cannon?0:1],[U((sf+ff)/2,(ss+fs)/2),(a.sz+a.fz)/2,0.35])}
  return pts;
}
// largest tip angle (toward side sg) before some part of the body touches the ground
function phiLimit(pts,sg,half,info){let m=Math.PI-0.3,be=0,bz=0,bf=0;
  for(const [u,z,rad,fist] of pts){const e=sg*u-half,rho=Math.hypot(z,e);if(rho<=rad)continue;const ph=Math.acos(Math.min(1,rad/rho))-Math.atan2(e,z);if(ph<m-(fist?-0.01:0)){m=Math.min(m,ph);be=e;bz=z;bf=fist||0}}
  m=Math.max(0,m);if(info){info.X=be*Math.cos(m)+bz*Math.sin(m);info.fist=bf}return m}
// one tipping axis, rigid body pivoting on its support edge; the ground (and anything pressed into it, like a fist) stops it
function tiltC(ang,vel,a,c,half,h,dt,pts,st){
  let impact=0;
  if(ang===0){
    if(a*h-G*(half-c)>0){ang=1e-4;vel=0}else if(-a*h-G*(half+c)>0){ang=-1e-4;vel=0}
    else{st.p=phiLimit(pts,1,half);st.m=phiLimit(pts,-1,half);return [0,0,0]}
  }
  const sg=ang>0?1:-1,bi={},lim=phiLimit(pts,sg,half,bi),prev=sg>0?st.p:st.m;st.fist=bi.fist&&sg*ang>=lim-0.02;
  const d=Math.max(0.05,half-sg*c),aa=Math.abs(ang),A=sg*a*(aa>0.6?0.3:1);
  const sn=Math.sin(aa),cs=Math.cos(aa),tq=A*(d*sn+h*cs)-G*(d*cs-h*sn);
  vel+=sg*tq/((d*d+h*h)*P.tiltI)*dt;vel*=1-0.6*dt;ang+=vel*dt;
  if(sg*ang>lim){
    if(sg*vel>0){impact=Math.abs(vel);vel=-vel*0.1}
    const push=(prev==null?lim:prev)-lim; // a limb being driven into the ground levers the body up
    // a 4 t arm can't fling 30 t: a punch adds ~0.5 rad/s, both arms together ~0.9; slower pushes just prop it
    // punch impulse (4 t arm at ~22 m/s) times its lever about the pivot, over the hull's inertia
    if(push>1e-4){const cap=bi.fist&&st.np?(st.k||0.12)*Math.max(0,bi.X)*(st.np===2?1.6:1):0.08,vp=-sg*Math.min(cap,0.6*push/dt);if(sg*vel>sg*vp)vel=vp}
    ang=sg*lim;
  }
  if(sg>0)st.p=lim;else st.m=lim;
  if(ang*sg<=0){impact=Math.max(impact,Math.abs(vel));if(Math.abs(vel)>0.7){vel=-vel*0.3;ang=sg*1e-4}else{ang=0;vel=0}}
  return [ang,vel,impact];
}

function step(dt){
  readKeys(dt);
  const r=R;if(!r)return;
  updateRace(dt);
  const fx=Math.cos(r.th),fy=Math.sin(r.th),sx=-fy,sy=fx;
  const alive=game.mode==='play'&&r.state==='ok';
  if(alive){
    r.e+=clamp(input.raiseT-r.e,-1.1*dt,1.1*dt);
    r.aim+=clamp(input.aimT-r.aim,-2*dt,2*dt);
    if(r.type!=='biped'){if(input.punchQ[0])input.cannonQ=true;input.punchQ[0]=false}
    for(let i=0;i<2;i++){const p=r.punch[i];if(input.punchQ[i]&&p.t<0&&p.cd<=0){p.t=0;p.hit=false;p.cd=0.5;sfx('punch')}input.punchQ[i]=false}
  }else input.punchQ=[false,false];
  for(const p of r.punch){p.cd-=dt;if(p.t>=0){p.t+=dt;if(p.t>0.35)p.t=-1}}
  const A=arms(r),h=r.type==='biped'?P.h0+P.hArm*r.e:comHeight(A);
  const rc=(A[0].cx*A[0].cx+A[0].cy*A[0].cy+A[1].cx*A[1].cx+A[1].cy*A[1].cy)/2;
  const rc0=A[0].cx*A[0].cx+A[0].cy*A[0].cy,rc1=A[1].cx*A[1].cx+A[1].cy*A[1].cy;
  const It=P.mTorso*1.44+P.mCan*rc0+P.mArm*rc1;
  // torso: time-optimal slew toward target heading, torque-limited; reaction goes into chassis
  let tm=0;
  if(alive){
    // the slew motor holds an angle RELATIVE to the hull: when the hull turns, the torso is dragged with it
    const err=wrap(input.psiT-wrap(r.psi-r.th)),am=P.tauT/It;
    const vdes=Math.sign(err)*Math.min(P.torsoVmax,Math.sqrt(2*0.6*am*Math.abs(err)));
    tm=clamp(It*10*(vdes-(r.psiV-r.om)),-P.tauT,P.tauT);
  }
  const tb=-9000*(r.psiV-r.om);
  r.psi0=r.psi;r.psiV+=(tm+tb)/It*dt;r.psi=wrap(r.psi+r.psiV*dt);
  if(r.type==='biped')stepBiped(dt,r,A,tm,tb,alive,fx,fy,sx,sy);else stepTank(dt,r,A,h,tm,tb,alive,fx,fy,sx,sy);
  // weapons
  r.cd-=dt;r.heat=Math.max(0,r.heat-0.33*dt);if(r.lock&&r.heat<0.35)r.lock=false;
  r.ccd-=dt;r.crec=Math.max(0,r.crec-dt*1.6);
  const isTank=r.type!=='biped';
  if(isTank&&input.cannonQ){input.cannonQ=false;
    if(alive&&r.ccd<=0){const a=A[0],px=r.x+a.fx,py=r.y+a.fy,J=54000; // 120 kg shell at 450 m/s
      r.ccd=1.6;r.crec=1;addShot({x:px,y:py,z:a.fz+(r.gz||0),vx:a.dx*48+r.vx,vy:a.dy*48+r.vy,life:1.8,own:2});
      recoil(r,-a.dx*J,-a.dy*J,a.fz);shake=Math.max(shake,0.6);
      for(let k=0;k<14;k++)parts.push(pt(px,py,a.fz,a.dx*rnd(6,20)+rnd(-4,4),a.dy*rnd(6,20)+rnd(-4,4),rnd(0,4),0.35,k%2?0xffe27a:0xff8a3a,1));
      for(let k=0;k<6;k++)parts.push(pt(px,py,a.fz,rnd(-3,3),rnd(-3,3),rnd(0,2),1.2,0x9c9381,0));sfx('boom')}}
  if(alive&&input.fire&&r.cd<=0&&!r.lock&&r.e>=0.45){
    const a=isTank?A[1]:A[r.side];r.side^=1;r.cd=0.28;r.heat+=0.16;if(r.heat>=1){r.lock=true;banner={t:1,txt:'ARMS OVERHEAT'}}
    const px=r.x+a.fx,py=r.y+a.fy;
    addShot({x:px,y:py,z:a.fz+(r.gz||0),vx:a.dx*42+r.vx,vy:a.dy*42+r.vy,life:1.4,own:1});
    if(isTank)recoil(r,-a.dx*32000,-a.dy*32000,a.fz);else{r.vx-=a.dx*1.05;r.vy-=a.dy*1.05} // ~80 kg shell at ~400 m/s
    for(let k=0;k<6;k++)parts.push(pt(px,py,a.fz,a.dx*rnd(4,14)+rnd(-3,3),a.dy*rnd(4,14)+rnd(-3,3),rnd(0,3),0.25,0xffe27a,1));
    sfx('fire');
  }else if(alive&&input.fire&&r.e<0.45&&r.cd<=0){r.cd=0.6;banner={t:0.9,txt:'RAISE ARMS TO FIRE'}}
  for(let i=(r.type!=='biped'?1:0);i<2;i++){const p=r.punch[i];if(p.t>0.05&&p.t<0.2&&!p.hit){
    const fxw=r.x+A[i].fx,fyw=r.y+A[i].fy;
    for(const en of enemies)if(Math.hypot(en.x-fxw,en.y-fyw)<en.r+1.0){
      p.hit=true;en.hp-=3;en.vx+=A[i].dx*12;en.vy+=A[i].dy*12;shake=Math.max(shake,0.5);
      r.vx-=A[i].dx*0.4;r.vy-=A[i].dy*0.4;sparks(fxw,fyw,1.5,0xffffff);sfx('thud');
    }}}
}
// a horizontal impulse (Jx,Jy in N·s) applied at height z: shoves the whole robot and rocks it about its edge
function recoil(r,Jx,Jy,z){
  r.vx+=Jx/P.M;r.vy+=Jy/P.M;
  const fx=Math.cos(r.th),fy=Math.sin(r.th),Jf=Jx*fx+Jy*fy,Js=-Jx*fy+Jy*fx,h=r.hC||2.7;
  r.kickR+=Js*z/(P.M*(P.w*P.w+h*h)*P.tiltI);r.kickP+=Jf*z/(P.M*(P.l*P.l+h*h)*P.tiltI);
}
function stepTank(dt,r,A,h,tm,tb,alive,fx,fy,sx,sy){
  // terrain under the tracks: each side rests on its highest points (front half / rear half / middle)
  {const hs=(u,v)=>groundH(r.x+fx*u+sx*v,r.y+fy*u+sy*v),side=v=>{const m=hs(0,v),f=Math.max(hs(P.l,v),hs(P.l/2,v),m),b=Math.max(hs(-P.l,v),hs(-P.l/2,v),m);return [f,b]};
   const [fL,bL]=side(-P.w),[fR,bR]=side(P.w);
   r.slF=((fL+fR)-(bL+bR))/(4*P.l);r.slS=((fR+bR)-(fL+bL))/(4*P.w);r.gz=(fL+fR+bL+bR)/4;
   const tpC=-Math.atan(r.slF),trC=-Math.atan(r.slS);
   // a hull that pitches/rolls quickly (bumps, crests) kicks the upper body the other way through the suspension
   const vP=(tpC-r.tpC)/dt,vR=(trC-r.trC)/dt;r.tpA+=(clamp((vP-r.tpV)/dt,-80,80)-r.tpA)*Math.min(1,dt/0.03);r.trA+=(clamp((vR-r.trV)/dt,-80,80)-r.trA)*Math.min(1,dt/0.03);
   r.tpV=vP;r.trV=vR;r.tpC=tpC;r.trC=trC;}
  // tracks with lateral load transfer
  const vf=r.vx*fx+r.vy*fy,vs=r.vx*sx+r.vy*sy;
  const aS=r.aL.x*sx+r.aL.y*sy,cS=r.cOff.x*sx+r.cOff.y*sy,MG=P.M*G;
  let NR=clamp(MG/2+P.M*(aS*h+G*cS)/(2*P.w),0,MG),NL=MG-NR;
  if(r.roll>0){NL=0;NR=MG}else if(r.roll<0){NR=0;NL=MG}
  const down=r.state!=='ok'||Math.abs(r.roll)>0.45||Math.abs(r.pitch)>0.6,pf=1; // a lifted end still leaves the other end's track loaded
  const T=alive?input.T:0,S=alive?input.S:0;
  const tL=clamp(T+S*0.8,-1.3,1.3)*P.vmax,tR=clamp(T-S*0.8,-1.3,1.3)*P.vmax;
  const gL=vf+r.om*P.w,gR=vf-r.om*P.w,kd=down?0:1;
  // engine power limits pulling force at speed (so top speed takes a while); brakes are only limited by grip
  const trackF=(tgt,g,N)=>{let F=P.Kt*(tgt-g);const grip=P.muLong*N*pf*kd;
    const cap=(F*g>0)?Math.min(P.Fmot,P.Pmax/Math.max(1,Math.abs(g)),grip):Math.min(grip,P.Fbrake);return clamp(F,-cap,cap)};
  const FL=trackF(tL,gL,NL),FR=trackF(tR,gR,NR);
  r.FL=FL/P.Fmot;r.FR=FR/P.Fmot;
  const Ntot=MG*pf*(down?3:1);
  const lifted=(r.roll!==0||r.pitch!==0)&&!down;
  const Flat=-sat(vs/0.25)*P.muLat*Ntot,ts=-sat(r.om/0.15)*P.muLat*Ntot*P.l/2*(lifted?0.3:0.6);
  const vx0=r.vx,vy0=r.vy;
  // gravity along the slope, and loose sand when off the racing surface
  const gsx=-G*(r.slF*fx+r.slS*sx),gsy=-G*(r.slF*fy+r.slS*sy);
  let drx=0,dry=0;if(MAP==='race'&&r.offTrack){const v=Math.hypot(r.vx,r.vy);if(v>0.1){drx=-r.vx/v*2.6;dry=-r.vy/v*2.6}}
  r.vx+=((fx*(FL+FR)+sx*Flat)/P.M+gsx+drx)*dt;r.vy+=((fy*(FL+FR)+sy*Flat)/P.M+gsy+dry)*dt;
  r.twist=(-tm-tb);
  r.om+=(P.w*(FL-FR)+ts-tm-tb)/P.Iz*dt;
  if(down){r.vx*=1-3*dt;r.vy*=1-3*dt;r.om=0} // lying on the ground: friction pins the hull
  r.th+=r.om*dt;r.x+=r.vx*dt;r.y+=r.vy*dt;
  r.trk[0]+=gL*dt;r.trk[1]+=gR*dt;r.slip=Math.abs(vs);
  collideRobot();
  // inertial load on the whole robot from measured accelerations of chassis + arm masses
  const ax=(r.vx-vx0)/dt,ay=(r.vy-vy0)/dt;
  const cur=[A[0].cx,A[0].cy,A[1].cx,A[1].cy];
  if(!r.hist)r.hist=[cur,cur];
  const [p1,p2]=r.hist;let rx=0,ry=0;
  for(let k=0;k<4;k+=2){rx+=(cur[k]-2*p1[k]+p2[k])/(dt*dt);ry+=(cur[k+1]-2*p1[k+1]+p2[k+1])/(dt*dt)}
  r.hist=[cur,p1];
  // per-part mass: cannon (left) and arm (right) each pull the centre of mass and react to their own accelerations
  const q0=P.mCan/P.M,q1=P.mArm/P.M,kf=Math.min(1,dt/0.04);
  let rx0=(cur[0]-2*p1[0]+p2[0])/(dt*dt),ry0=(cur[1]-2*p1[1]+p2[1])/(dt*dt),rx1=(cur[2]-2*p1[2]+p2[2])/(dt*dt),ry1=(cur[3]-2*p1[3]+p2[3])/(dt*dt);
  r.aL.x+=(-ax-q0*rx0-q1*rx1-r.aL.x)*kf;r.aL.y+=(-ay-q0*ry0-q1*ry1-r.aL.y)*kf;
  r.cOff.x=q0*cur[0]+q1*cur[2];r.cOff.y=q0*cur[1]+q1*cur[3];
  // suspension sway: underdamped body lean (~1.1 Hz) that shifts the centre of mass
  // suspension between the treads and the upper body: soft and lightly damped (~0.8 Hz), so the top keeps moving
  // after a hard stop or a bump, carrying the centre of mass with it
  const wn=5,zt=0.13;
  r.swR+=r.swRv*dt;r.swRv+=(wn*wn*(0.10*clamp(r.stab.x,-1.5,1.5)-r.swR)-2*zt*wn*r.swRv-r.trA*P.bumpKick)*dt;
  r.swP+=r.swPv*dt;r.swPv+=(wn*wn*(0.11*clamp(r.stab.y,-1.5,1.5)-r.swP)-2*zt*wn*r.swPv-r.tpA*P.bumpKick)*dt;
  r.swR=clamp(r.swR,-0.35,0.35);r.swP=clamp(r.swP,-0.35,0.35);
  // slope: gravity's component along the hull acts like a steady lean
  const aF=r.aL.x*fx+r.aL.y*fy-G*r.slF-P.baseLoad*h*r.tpA,cF=r.cOff.x*fx+r.cOff.y*fy+2.8*r.swP,aS2=r.aL.x*sx+r.aL.y*sy-G*r.slS-P.baseLoad*h*r.trA,cS2=r.cOff.x*sx+r.cOff.y*sy+2.8*r.swR;
  r.stab.x=(aS2*h+G*cS2)/(G*P.w);r.stab.y=(aF*h+G*cF)/(G*P.l);
  if(Math.abs(r.roll)>0.3||Math.abs(r.pitch)>0.3){r.swR*=1-6*dt;r.swP*=1-6*dt}
  r.cS=cS2;r.cF=cF;r.aS=aS2;r.aF=aF;r.hC=h;
  const wasT=r.roll!==0||r.pitch!==0,wasF=r.fallen;let im1,im2;
  // treads as flywheels: when the hull is up on its nose or tail, slamming the throttle rocks it (belt reaction torque)
  if(Math.abs(r.pitch)>0.35){const b0=r.belt;r.belt+=((alive?input.T:0)*P.vmax-r.belt)*Math.min(1,6*dt);r.pitchV-=0.035*(r.belt-b0)}else r.belt=0;
  // the slew motor is far too weak to lift 30 t: if the torso would sweep an arm into the ground, it stalls
  r.cR.np=r.cP.np=r.punch.filter(p=>p.t>=0&&p.t<0.12).length;
  let An=arms(r);
  if(r.roll!==0||r.pitch!==0){
    const jam=(ang,half,fwd)=>{if(ang===0)return false;const sg=ang>0?1:-1,ln=phiLimit(contactPts(r,An,fwd),sg,half);
      if(ln>=Math.abs(ang)-1e-6)return false;const p=r.psi;r.psi=r.psi0;const lo=phiLimit(contactPts(r,arms(r),fwd),sg,half);r.psi=p;return ln<lo-1e-5};
    if(jam(r.roll,P.w,false)||jam(r.pitch,P.l,true)){r.psi=r.psi0;r.psiV=r.om;An=arms(r)}
  }
  // recoil kicks queued by the weapons rock the hull about its edge
  if(r.kickR){if(r.roll===0)r.roll=Math.sign(r.kickR)*1e-4;r.rollV+=r.kickR;r.kickR=0}
  if(r.kickP){if(r.pitch===0)r.pitch=Math.sign(r.kickP)*1e-4;r.pitchV+=r.kickP;r.kickP=0}
  [r.roll,r.rollV,im1]=tiltC(r.roll,r.rollV,aS2,cS2,P.w,h,dt,contactPts(r,An,false),r.cR);
  [r.pitch,r.pitchV,im2]=tiltC(r.pitch,r.pitchV,aF,cF,P.l,h,dt,contactPts(r,An,true),r.cP);
  r.critR=Math.atan(Math.max(0.05,P.w-Math.sign(r.roll||1)*cS2)/h);r.critP=Math.atan(Math.max(0.05,P.l-Math.sign(r.pitch||1)*cF)/h);
  r.tipFrac=Math.max(Math.abs(r.roll)/r.critR,Math.abs(r.pitch)/r.critP);
  r.peak=Math.max(r.peak,r.tipFrac);
  const im=Math.max(im1,im2);if(im>0.3){shake=Math.max(shake,im*0.5);sfx('thud');dust(r.x,r.y,10);if(r.fallen&&im>0.9)damage((im-0.9)*8)}
  if(!r.fallen&&(Math.abs(r.roll)>0.62||Math.abs(r.pitch)>0.7)){
    r.fallen=true;game.topples++;shake=1.2;sfx('boom');dust(r.x,r.y,40);damage(8);banner={t:2.2,txt:'TOPPLED! LEVER IT UP'}}
  if(r.roll===0&&r.pitch===0){
    if(wasF){r.fallen=false;game.rights++;if(game.mode==='play'){game.score+=300;banner={t:1.8,txt:'RIGHTED! +300'}}}
    else if(wasT&&r.peak>0.6&&game.mode==='play'){game.saves++;game.score+=250;banner={t:1.6,txt:'SAVED! +250'}}
    r.peak=0}
  if((r.roll!==0||r.pitch!==0)&&r.state==='ok'){r.tipWarn+=dt;if(r.tipWarn>0.25){r.tipWarn=0;sfx('warn')}}
  if(r.slip>2.2&&Math.random()<0.5)for(const sd of[-1,1])dust(r.x+sx*sd*P.w,r.y+sy*sd*P.w,1);
}

// ================= WALKER: linear inverted pendulum + capture-point stepping =================
// top-heavy walker: heavy torso + reactor pack carried high (CoM ~5.3 m), heavy arms, modest leg reach
const BP={qArm:0.22,hurryLat:0.25,urgentK:1.25,lungeReach:1.8,hurryMax:3.2,placeGain:1.0,hip:0.85,footL:1.8,footW:1.0,Tss:0.55,Tds:0.14,reach:2.2,vmax:2.5,turn:0.8,z0:5.3,zArm:1.6,Iz:60000,leg:2.35,pelvisH:4.15,shoulderH:5.5};
function footCorners(f){const c=Math.cos(f.a),n=Math.sin(f.a),L=BP.footL/2,Wd=BP.footW/2;return [[L,Wd],[L,-Wd],[-L,-Wd],[-L,Wd]].map(([u,v])=>[f.x+c*u-n*v,f.y+n*u+c*v])}
function hull(pts){pts=pts.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const lo=[],up=[];for(const q of pts){while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],q)<=0)lo.pop();lo.push(q)}
  for(let i=pts.length-1;i>=0;i--){const q=pts[i];while(up.length>=2&&cr(up[up.length-2],up[up.length-1],q)<=0)up.pop();up.push(q)}up.pop();lo.pop();return lo.concat(up)}
function polyClamp(poly,x,y){let inside=true;
  for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];if((b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0])<0){inside=false;break}}
  if(inside)return [x,y,0];let best=null,bd=1e9;
  for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],ex=b[0]-a[0],ey=b[1]-a[1];
    const t=clamp(((x-a[0])*ex+(y-a[1])*ey)/(ex*ex+ey*ey),0,1),qx=a[0]+ex*t,qy=a[1]+ey*t,d=Math.hypot(x-qx,y-qy);if(d<bd){bd=d;best=[qx,qy,d]}}
  return best}
function supportPoly(r){const F=r.feet;return r.stepping&&r.gp==='ss'?hull(footCorners(F[r.stance])):hull(footCorners(F[0]).concat(footCorners(F[1])))}
function resetFeet(r){const sx=-Math.sin(r.th),sy=Math.cos(r.th);
  r.feet=[-1,1].map(sd=>({x:r.x+sx*sd*BP.hip,y:r.y+sy*sd*BP.hip,a:r.th,h:0,lx:0,ly:0,la:0,tx:0,ty:0}));r.stepping=false;r.gp='ds';r.ph=0;r.stance=0}
function armLoad(r,A,dt){
  const cur=[A[0].cx,A[0].cy,A[1].cx,A[1].cy];if(!r.hist)r.hist=[cur,cur];
  const [p1,p2]=r.hist;let rx=0,ry=0;
  for(let k=0;k<4;k+=2){rx+=(cur[k]-2*p1[k]+p2[k])/(dt*dt);ry+=(cur[k+1]-2*p1[k+1]+p2[k+1])/(dt*dt)}
  r.hist=[cur,p1];const q=BP.qArm,kf=Math.min(1,dt/0.04);
  r.armA.x+=(-q*rx-r.armA.x)*kf;r.armA.y+=(-q*ry-r.armA.y)*kf;
  r.cOff.x=q*(cur[0]+cur[2]);r.cOff.y=q*(cur[1]+cur[3]);
}
function beginSwing(r,xix,xiy,sx,sy){
  const F=r.feet,mx=(F[0].x+F[1].x)/2,my=(F[0].y+F[1].y)/2,lat=(xix-mx)*sx+(xiy-my)*sy;
  // feet alternate (outer foot steps out, inner foot follows); a first step from standing goes on the push side
  let sw=r.lastSwing===0?1:0;if(!r.stepping&&Math.abs(lat)>0.3)sw=lat>0?1:0;
  r.stance=1-sw;r.lastSwing=sw;r.stepping=true;r.gp='ss';r.ph=0;
  const f=F[sw];f.lx=f.x;f.ly=f.y;f.la=f.a;f.tx=f.x;f.ty=f.y;
}
function stepBiped(dt,r,A,tm,tb,alive,fx,fy,sx,sy){
  const T=alive?input.T:0,S=alive?input.S:0,down=r.state!=='ok',F=r.feet;
  armLoad(r,A,dt);
  // heading: the planted feet resist yaw; torso slew reaction twists the body
  // yaw: hip motors steer toward the turn command, limited by how much twist the planted foot/feet can hold
  const omc=S*BP.turn*(1-0.45*Math.abs(r.vdS)/BP.vmax),tyMax=(r.stepping&&r.gp==='ss')?140000:320000;
  const tf=clamp(BP.Iz*4*(omc-r.om)+(tm+tb),-tyMax,tyMax);
  r.om+=(-tm-tb+tf)/BP.Iz*dt;if(down)r.om=0;
  r.th+=r.om*dt;
  const vc=(T>0?T:T*0.6)*BP.vmax;r.vdS+=clamp(vc-r.vdS,-1.6*dt,1.2*dt);
  const vd=r.lunge?0:r.vdS,vdx=fx*vd,vdy=fy*vd;
  // driver lunge: during a stumble, pushing the stick toward the fall commits to a long, fast catching step
  r.lunge=false;
  if(r.tipping&&alive&&Math.hypot(T,S)>0.5){const jx=fx*T+sx*S,jy=fy*T+sy*S,jm=Math.hypot(jx,jy);
    if((jx*r.fd.x+jy*r.fd.y)/jm>0.5)r.lunge=true}
  const zc=BP.z0+BP.zArm*r.e,w0=Math.sqrt(G/zc);r.zc=zc;
  const xe=r.x+r.cOff.x,ye=r.y+r.cOff.y,xix=xe+r.vx/w0,xiy=ye+r.vy/w0;
  let poly=supportPoly(r);
  // centre of pressure: ankle/hip strategy wants it here, but it can only sit inside the feet on the ground
  const pdx=xix+0.6*(r.vx-vdx)/w0-vdx/w0,pdy=xiy+0.6*(r.vy-vdy)/w0-vdy/w0;
  const [px,py]=polyClamp(poly,pdx,pdy);r.p={x:px,y:py};
  if(!down){r.vx+=(w0*w0*(xe-px)+r.armA.x)*dt;r.vy+=(w0*w0*(ye-py)+r.armA.y)*dt}
  else{r.vx=0;r.vy=0} // lying on the ground: the body pivots about its edge, it doesn't slide
  r.x+=r.vx*dt;r.y+=r.vy*dt;
  collideRobot();
  const xiOut=polyClamp(poly,xix,xiy)[2];
  r.xi={x:xix,y:xiy};r.poly=poly;r.xiOut=xiOut;
  if(!down){
    const want=Math.abs(vd)>0.15||Math.abs(S)>0.15||xiOut>0.05||Math.hypot(r.vx-vdx,r.vy-vdy)>0.7;
    if(!r.stepping){if(want)beginSwing(r,xix,xiy,sx,sy)}
    else if(r.gp==='ss'){
      const swi=1-r.stance,sw=F[swi],sd=swi?1:-1,st=F[r.stance];
      // hurry the swing when the body is already falling out past the stance foot toward the swing side
      const latOut=Math.max(0,sd*((xix-st.x)*sx+(xiy-st.y)*sy)-1.0);
      r.hurry=r.lunge?BP.hurryMax:Math.max(r.risk>0.8?BP.urgentK:1,1+Math.min(BP.hurryLat,latOut*1.5));r.ph+=dt*r.hurry;
      const rem=Math.max(0,BP.Tss-r.ph),ex=Math.exp(w0*rem);
      // capture-point foot placement: where the divergent component will be at touchdown
      // periodic-gait offset: b = L/(e^(w0*Tcyc)-1) keeps the divergent component a steady distance ahead of each new foot
      const Tc=BP.Tss+BP.Tds,bk=Tc/(Math.exp(w0*Tc)-1);
      let tx=px+(xix-px)*ex*BP.placeGain-vdx*bk+sx*sd*BP.hip*0.8,ty=py+(xiy-py)*ex*BP.placeGain-vdy*bk+sy*sd*BP.hip*0.8;
      const lat=(tx-st.x)*sx+(ty-st.y)*sy;if(lat*sd<1.0){const adj=sd*1.0-lat;tx+=sx*adj;ty+=sy*adj}else if(lat*sd>3.6){const adj=sd*3.6-lat;tx+=sx*adj;ty+=sy*adj}
      const ch=Math.cosh(w0*rem),sh=Math.sinh(w0*rem),ppx=px+(r.x-px)*ch+r.vx/w0*sh,ppy=py+(r.y-py)*ch+r.vy/w0*sh,dx=tx-ppx,dy=ty-ppy,dd=Math.hypot(dx,dy);
      const rch=BP.reach+(r.lunge?BP.lungeReach:0);if(dd>rch){tx=ppx+dx/dd*rch;ty=ppy+dy/dd*rch}
      tx=clamp(tx,1,worldW-1);ty=clamp(ty,1,worldH-1);
      if(r.ph<BP.Tss*0.85){sw.tx=tx;sw.ty=ty}
      const k=clamp(r.ph/BP.Tss,0,1),sm=k*k*(3-2*k);
      sw.x=sw.lx+(sw.tx-sw.lx)*sm;sw.y=sw.ly+(sw.ty-sw.ly)*sm;sw.h=Math.sin(Math.PI*k)*0.9;sw.a=sw.la+wrap(r.th-sw.la)*sm;
      if(r.ph>=BP.Tss){sw.h=0;sw.x=sw.tx;sw.y=sw.ty;sw.a=r.th;r.stance=swi;r.gp='ds';r.ph=0;
        shake=Math.max(shake,0.12);dust(sw.x,sw.y,3);if(game.mode==='play')sfx('thud')}
    }else{r.ph+=dt;if(r.ph>=BP.Tds||(r.ph>0.04&&(r.lunge||r.risk>0.8))){if(want)beginSwing(r,xix,xiy,sx,sy);else r.stepping=false}}
  }
  // stability bookkeeping
  const comOut=polyClamp(poly,xe,ye)[2];
  // risk: how far the capture point is beyond what the next step can reach (1 = at the limit)
  // risk: where the capture point will be when the next foot can land, versus how far that foot can reach (1 = at the limit)
  const tn=!r.stepping?BP.Tss*0.6:r.gp==='ss'?Math.max(0,BP.Tss-r.ph)/(r.hurry||1):Math.max(0,BP.Tds-r.ph)+BP.Tss/2.2;
  const exn=Math.exp(w0*tn),chn=Math.cosh(w0*tn),shn=Math.sinh(w0*tn);
  const qx=px+(xix-px)*exn,qy=py+(xiy-py)*exn,hx=px+(xe-px)*chn+r.vx/w0*shn,hy=py+(ye-py)*chn+r.vy/w0*shn;
  let risk=Math.max(0,Math.hypot(qx-hx,qy-hy)-0.6)/(BP.reach+(r.lunge?BP.lungeReach:0));
  if(!r.stepping&&xiOut===0)risk=0;
  r.risk+=(risk-r.risk)*Math.min(1,dt/0.12);risk=r.risk;r.tipping=!down&&risk>0.7;
  r.stab.x=0;r.stab.y=0;
  if(r.state==='ok'){
    if(r.tipping){r.peak=Math.max(r.peak,risk);r.tipWarn+=dt;if(r.tipWarn>0.25){r.tipWarn=0;sfx('warn')}}
    else if(risk<0.45&&r.peak>0){if(r.peak>1.0&&game.mode==='play'){game.saves++;game.score+=250;banner={t:1.6,txt:'SAVED! +250'}}r.peak=0}
    if(risk>1.45||(!r.stepping&&comOut>1.8)){
      const d=Math.hypot(xe-px,ye-py)||1;r.fd={x:(xe-px)/d,y:(ye-py)/d};r.pv={x:px,y:py};
      {const dx=(xe-px)*r.fd.x+(ye-py)*r.fd.y,len=Math.hypot(dx,BP.pelvisH);r.fallF=Math.max(0.3,Math.acos(Math.min(1,1.3/len))-Math.atan2(dx,BP.pelvisH))}
      r.state='down';r.st=3;r.fall=0;if(!game.sandbox)r.hp-=12;game.topples++;shake=1.4;sfx('boom');dust(r.x,r.y,40);r.peak=0;
      banner={t:1.6,txt:'TOPPLED!'};if(r.hp<=0){r.hp=0;gameOver()}
    }
    r.fall=0;
  }else if(r.state==='down'){r.fall+=((r.fallF||1.3)-r.fall)*Math.min(1,dt*4);r.st-=dt;if(r.st<=0){r.state='up';r.st=1.4}}
  else{r.fall*=1-Math.min(1,dt*2.5);r.st-=dt;if(r.st<=0){r.state='ok';r.fall=0;r.vx=r.vy=0;resetFeet(r)}}
  if(r.state==='ok'){const d=Math.hypot(xix-px,xiy-py);if(d>0.05){r.fd={x:(xix-px)/d,y:(xiy-py)/d}}r.pv={x:px,y:py}}
}
function updateRace(dt){
  const r=R;if(MAP!=='race'||!r)return;
  const nr=trackNear(r.x,r.y,r.ti),N=TRACK.N,prev=r.ti==null?nr.i:r.ti;r.ti=nr.i;r.offTrack=Math.abs(nr.lat)>TRACK.W/2+1.2;r.lat=nr.lat;
  // loose concrete blocks: slide with friction until they stop
  for(const b of blocks){const v=Math.hypot(b.vx,b.vy);if(v>0){const dv=Math.min(v,7*dt);b.vx-=b.vx/v*dv;b.vy-=b.vy/v*dv}b.x+=b.vx*dt;b.y+=b.vy*dt;b.a+=b.spin*dt;b.spin*=1-2*dt}
  if(game.mode!=='play')return;
  game.lapT+=dt;
  const q=Math.floor(nr.i/(N/4)),pq=Math.floor(prev/(N/4));
  if(q===pq+1&&q===game.cp+1)game.cp=q;
  if(pq===3&&q===0){
    if(game.cp===3){game.lap++;game.last=game.lapT;const best=!game.bestLap||game.lapT<game.bestLap;if(best){game.bestLap=game.lapT;try{localStorage.setItem('mechcrew3d_lap',game.lapT)}catch(_){}}
      banner={t:2.4,txt:'LAP '+fmtT(game.lapT)+(best?'  BEST!':'')};sfx('punch')}
    if(game.cp===3||game.lap===0&&game.lapT<30){game.lapT=0}
    game.cp=0;
  }
}
function fmtT(t){const m=Math.floor(t/60),s=t-m*60;return m+':'+(s<10?'0':'')+s.toFixed(1)}
function collideRobot(){
  const r=R,rad=P.bodyR;let imp=0;
  // concrete blocks (1.5 t): momentum exchange; a hard hit jolts the whole robot
  for(const b of blocks){const dx=b.x-r.x,dy=b.y-r.y,d=Math.hypot(dx,dy),m=rad+b.r;
    if(d<m&&d>0){const nx=dx/d,ny=dy/d,vn=(r.vx-b.vx)*nx+(r.vy-b.vy)*ny;
      b.x+=nx*(m-d);b.y+=ny*(m-d);
      if(vn>0){const j=(1.3*vn)/(1/P.M+1/b.m);r.vx-=j/P.M*nx;r.vy-=j/P.M*ny;b.vx+=j/b.m*nx;b.vy+=j/b.m*ny;b.spin=rnd(-4,4);
        if(vn>2){shake=Math.max(shake,vn*0.12);sfx('thud');sparks(b.x,b.y,0.8,0xdddddd)}}}}
  for(const [d,nx,ny] of [[r.x-rad,1,0],[worldW-rad-r.x,-1,0],[r.y-rad,0,1],[worldH-rad-r.y,0,-1]])if(d<0){
    r.x+=nx*-d;r.y+=ny*-d;const vn=r.vx*nx+r.vy*ny;if(vn<0){r.vx-=1.25*vn*nx;r.vy-=1.25*vn*ny;imp=Math.max(imp,-vn)}}
  for(const p of pillars){const dx=r.x-p.x,dy=r.y-p.y,d=Math.hypot(dx,dy),m=rad+p.r;
    if(d<m){const nx=dx/d,ny=dy/d;r.x+=nx*(m-d);r.y+=ny*(m-d);const vn=r.vx*nx+r.vy*ny;
      if(vn<0){r.vx-=1.25*vn*nx;r.vy-=1.25*vn*ny;imp=Math.max(imp,-vn)}}}
  if(imp>3){damage((imp-3)*4);shake=Math.max(shake,imp*0.15);sfx('thud');sparks(r.x,r.y,1,0xffc21a)}
}
function damage(d){if(game.mode!=='play'||game.sandbox)return;R.hp-=d;if(R.hp<=0){R.hp=0;gameOver()}}
function gameOver(){if(game.mode!=='play')return;game.mode='over';sfx('boom');shake=1.6;
  for(let i=0;i<50;i++)parts.push(pt(R.x,R.y,2,rnd(-12,12),rnd(-12,12),rnd(2,12),1,i%2?0xff7a1a:0xffc21a,1));
  if(game.score>game.best){game.best=game.score;try{localStorage.setItem('mechcrew3d_best',game.best)}catch(_){}}}
function pt(x,y,z,vx,vy,vz,life,col,add){z+=groundH(x,y);return {x,y,z,vx,vy,vz,life,max:life,col,add}}
function dust(x,y,n){for(let i=0;i<n;i++)parts.push(pt(x+rnd(-1.5,1.5),y+rnd(-1.5,1.5),0.3,rnd(-2,2),rnd(-2,2),rnd(0.5,2),0.9,0x9c9381,0))}
function sparks(x,y,z,c){for(let i=0;i<10;i++)parts.push(pt(x,y,z,rnd(-9,9),rnd(-9,9),rnd(0,8),0.35,c,1))}
function boom(x,y,big){for(let i=0;i<(big?30:18);i++)parts.push(pt(x,y,1,rnd(-8,8),rnd(-8,8),rnd(2,10),0.7,[0xff7a1a,0xffc21a,0xfff1b0][i%3],1));sfx('boom')}

// ---------- enemies ----------
function spawnEnemy(){
  let x,y,k=0;do{const s=Math.floor(Math.random()*4);x=s<2?rnd(2,worldW-2):s===2?1.5:worldW-1.5;y=s===0?1.5:s===1?worldH-1.5:rnd(2,worldH-2);k++}
  while(R&&Math.hypot(x-R.x,y-R.y)<14&&k<20);
  const crush=Math.random()<Math.min(0.55,0.15+game.wave*0.08);
  const e=crush?{t:'c',x,y,vx:0,vy:0,hp:2,r:1.3,cd:rnd(0.5,1.5),ang:0,fl:0}:{t:'s',x,y,vx:0,vy:0,hp:1,r:0.9,cd:rnd(1.5,3),ang:0,fl:0,str:Math.random()<0.5?-1:1};
  e.bob=rnd(0,6);e.mesh=makeEnemyMesh(e.t);enemies.push(e);
}
function updateEnemies(dt){
  if(game.mode==='play'&&game.race){}
  else if(game.mode==='play'&&game.sandbox){
    for(const d of dummySpots)if(d.t>0){d.t-=dt;if(d.t<=0){const e={t:'d',x:d.x,y:d.y,vx:0,vy:0,hp:3,r:1.1,cd:0,ang:Math.PI/2,fl:0,bob:0,spot:d};e.mesh=makeEnemyMesh('d');enemies.push(e)}}
  }else if(game.mode==='play'){
    if(game.toSpawn>0){game.spawnT-=dt;if(game.spawnT<=0){spawnEnemy();game.toSpawn--;game.spawnT=rnd(0.7,1.4)}}
    else if(enemies.length===0){game.breakT-=dt;if(game.breakT<=0){game.wave++;game.toSpawn=2+game.wave*2;game.spawnT=0.3;game.breakT=2.5;banner={t:1.8,txt:'WAVE '+game.wave}}}
  }
  const r=R,play=game.mode==='play';
  for(const e of enemies){
    const dx=r.x-e.x,dy=r.y-e.y,d=Math.hypot(dx,dy)||1,ux=dx/d,uy=dy/d;let tx=0,ty=0;
    if(e.t==='d'){e.fl-=dt;e.x+=e.vx*dt;e.y+=e.vy*dt;e.vx*=1-4*dt;e.vy*=1-4*dt;e.x+=(e.spot.x-e.x)*Math.min(1,dt*1.5);e.y+=(e.spot.y-e.y)*Math.min(1,dt*1.5);
      e.ang=Math.atan2(dy,dx);const m=P.bodyR+e.r;if(d<m){e.x-=ux*(m-d);e.y-=uy*(m-d)}continue}
    if(e.t==='s'){
      const sp=3.4,rad=d>15?1:d<11?-1:0;
      tx=(ux*rad-uy*e.str*0.7)*sp;ty=(uy*rad+ux*e.str*0.7)*sp;
      e.cd-=dt;if(play&&e.cd<=0&&d<24){e.cd=rnd(2.8,4)-Math.min(1.3,game.wave*0.12);
        const s=10,a=Math.atan2(dy+r.vy*d/s*0.5,dx+r.vx*d/s*0.5)+rnd(-0.08,0.08);
        addShot({x:e.x+ux*1.1,y:e.y+uy*1.1,z:1.6,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:3,own:0})}
      if(Math.random()<dt*0.3)e.str*=-1;
    }else{e.cd-=dt;const sp=e.cd>0?-2:4.4+game.wave*0.1;tx=ux*sp;ty=uy*sp}
    if(!play){tx=-ux*2;ty=-uy*2}
    for(const o of enemies)if(o!==e){const ox=e.x-o.x,oy=e.y-o.y,od=Math.hypot(ox,oy);if(od<3&&od>0){tx+=ox/od*3;ty+=oy/od*3}}
    e.vx+=(tx-e.vx)*Math.min(1,2.5*dt);e.vy+=(ty-e.vy)*Math.min(1,2.5*dt);
    e.x+=e.vx*dt;e.y+=e.vy*dt;e.ang=e.t==='s'?Math.atan2(dy,dx):Math.atan2(e.vy,e.vx);e.fl-=dt;e.bob+=dt;
    e.x=clamp(e.x,e.r,worldW-e.r);e.y=clamp(e.y,e.r,worldH-e.r);
    for(const p of pillars){const px=e.x-p.x,py=e.y-p.y,pd=Math.hypot(px,py),m=e.r+p.r;if(pd<m){e.x+=px/pd*(m-pd);e.y+=py/pd*(m-pd)}}
    const m=P.bodyR+e.r;
    if(d<m){
      const rel=(e.vx-r.vx)*ux+(e.vy-r.vy)*uy;
      if(e.t==='c'&&e.cd<=0&&play){r.vx+=ux*1.6;r.vy+=uy*1.6;damage(10);shake=Math.max(shake,0.8);sparks(e.x+ux*e.r,e.y+uy*e.r,1,0xff4f4f);sfx('hurt');e.vx=-ux*6;e.vy=-uy*6;e.cd=1.8}
      else if(e.t==='s'&&rel>3&&play){e.hp=0;game.score+=5}
      e.x-=ux*(m-d);e.y-=uy*(m-d);
    }
  }
  for(const e of enemies)if(e.hp<=0){boom(e.x,e.y,e.t==='c');killMesh(e);if(e.spot)e.spot.t=3;if(play)game.score+=e.t==='c'?150:e.t==='d'?50:100}
  enemies=enemies.filter(e=>e.hp>0);
}
function updateShots(dt){
  for(const s of shots){
    s.x+=s.vx*dt;s.y+=s.vy*dt;s.life-=dt;
    if(s.x<0||s.y<0||s.x>worldW||s.y>worldH){s.life=0;sparks(s.x,s.y,s.z,0xaaaaaa)}
    if(s.own===2&&s.life<=0.02&&s.life>-1){s.life=0;boom(s.x,s.y,true)}
    for(const p of pillars)if(Math.hypot(s.x-p.x,s.y-p.y)<p.r){s.life=0;sparks(s.x,s.y,s.z,0xdddddd)}
    if(s.life<=0)continue;
    if(s.own===2){let hitB=null;for(const b of blocks)if(Math.hypot(s.x-b.x,s.y-b.y)<b.r+0.5)hitB=b;
      let hitE=enemies.some(e=>Math.hypot(s.x-e.x,s.y-e.y)<e.r+0.5);
      if(hitE||hitB||s.life<0.05){s.life=0;boom(s.x,s.y,true);shake=Math.max(shake,0.3);
        for(const e of enemies){const d=Math.hypot(s.x-e.x,s.y-e.y);if(d<3.5){e.hp-=d<1.5?3:2;e.fl=0.15;e.vx+=(e.x-s.x)/(d+0.1)*8;e.vy+=(e.y-s.y)/(d+0.1)*8}}
        for(const b of blocks){const d=Math.hypot(s.x-b.x,s.y-b.y);if(d<3.5){b.vx+=(b.x-s.x)/(d+0.1)*9+s.vx*0.12;b.vy+=(b.y-s.y)/(d+0.1)*9+s.vy*0.12;b.spin=rnd(-6,6)}}}}
    else if(s.own){for(const e of enemies)if(Math.hypot(s.x-e.x,s.y-e.y)<e.r+0.4){e.hp-=1;e.fl=0.12;s.life=0;sparks(s.x,s.y,s.z,0xffe27a);break}}
    else if(R&&Math.hypot(s.x-R.x,s.y-R.y)<P.bodyR){s.life=0;damage(4);R.vx+=s.vx*0.02;R.vy+=s.vy*0.02;sparks(s.x,s.y,s.z,0xff4f4f);sfx('hurt');shake=Math.max(shake,0.3)}
  }
  for(const s of shots)if(s.life<=0)killMesh(s);
  shots=shots.filter(s=>s.life>0);
  for(const p of parts){p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vz-=(p.add?14:1)*dt;{const g=MAP==='race'?groundH(p.x,p.y):0;if(p.z<g+0.05){p.z=g+0.05;p.vz*=-0.3}}p.vx*=1-2*dt;p.vy*=1-2*dt;p.life-=dt}
  parts=parts.filter(p=>p.life>0);if(parts.length>600)parts.splice(0,parts.length-600);
}

// recovery coaching: what each seat can do to push the centre of gravity back over the tracks
function hints(){
  const r=R;if(!r||r.state!=='ok')return null;
  if(r.type==='biped'){
    if(!r.tipping)return null;
    const fx=Math.cos(r.th),fy=Math.sin(r.th),up=Math.atan2(-r.fd.y,-r.fd.x);
    const jf=r.fd.x*fx+r.fd.y*fy,js=-r.fd.x*fy+r.fd.y*fx;
    const drive=r.lunge?'LUNGING!':'STEP INTO FALL';
    const armDir=r.psi+r.aim*0.6,good=Math.cos(armDir-up)>0.3;
    return {drive,up,relUp:wrap(up-r.th),torso:'FACE ARROW',arms:good?'ARMS OUT!':'ARMS IN!',sev:r.risk/1.45,stick:{x:js,y:-jf}};
  }
  if(r.fallen){
    // which way is it lying, and where must the arms point to push against the ground?
    const onSide=Math.abs(r.roll)/0.62>=Math.abs(r.pitch)/0.7,sg=Math.sign(onSide?r.roll:r.pitch)||1;
    const relUp=onSide?sg*Math.PI/2:(sg>0?0:Math.PI),armRel=wrap(r.psi-r.th),aligned=Math.cos(armRel-relUp)>0.8;
    return {fallen:true,onSide,relUp,up:r.th+relUp,drive:onSide?'HOLD':'ROCK  W ⇄ S',torso:'ARMS TO GROUND',
      arms:(r.cR.fist||r.cP.fist)?'PUNCH + CANNON!':r.e<0.8?'RAISE ARM':aligned?'CANNON + PUNCH!':'WAIT FOR TORSO',sev:1};
  }
  if(r.roll===0&&r.pitch===0)return null;
  const fx=Math.cos(r.th),fy=Math.sin(r.th),sx=-fy,sy=fx;
  const sr=Math.sign(r.roll),sp=Math.sign(r.pitch);
  const tx=sx*sr+fx*sp,ty=sy*sr+fy*sp,tm=Math.hypot(tx,ty)||1;
  const up=Math.atan2(-ty/tm,-tx/tm);
  let drive;
  if(r.roll!==0){const vf=r.vx*fx+r.vy*fy,dir=sr*(vf<-0.5?-1:1);drive=(dir>0?'TURN RIGHT':'TURN LEFT')+(Math.abs(vf)<1.5?' + GAS':'')}
  else drive=sp>0?'FULL GAS':'FULL REVERSE';
  const armDir=r.psi+r.aim*0.6,good=Math.cos(armDir-up)>0.3;
  return {drive,up,relUp:wrap(up-r.th),torso:'FACE ARROW',arms:good?'ARMS OUT!':'ARMS IN!',sev:r.tipFrac};
}

// ================= 3D =================
let renderer,scene,cam,sun,robotM={},bipedM={},partsAdd,partsDust,camMode=0;
const CAMS=['CHASE','GUNNER','ARENA','TOP'];
const camPos=HEADLESS?null:new THREE.Vector3(worldW/2,30,worldH+10),camLook=HEADLESS?null:new THREE.Vector3(worldW/2,0,worldH/2);
function canvasTex(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.anisotropy=4;return t}
function lam(c,o){return new THREE.MeshLambertMaterial(Object.assign({color:c},o||{}))}
function mesh(geo,mat,x,y,z,sh=true){const m=new THREE.Mesh(geo,mat);m.position.set(x||0,y||0,z||0);m.castShadow=sh;m.receiveShadow=true;return m}
function init3D(){
  renderer=new THREE.WebGLRenderer({canvas:glc,antialias:(window.devicePixelRatio||1)<1.5,powerPreference:'high-performance'});
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  scene=new THREE.Scene();scene.background=new THREE.Color(0x1b1d21);scene.fog=new THREE.Fog(0x1b1d21,70,150);
  cam=new THREE.PerspectiveCamera(55,1,0.5,700);
  scene.add(new THREE.HemisphereLight(0xdfe8ff,0x3a3020,0.75));
  sun=new THREE.DirectionalLight(0xfff2d8,0.85);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-14,right:14,top:14,bottom:-14,near:1,far:80});scene.add(sun,sun.target);
  buildRobot();buildBiped();robotM.root.rotation.order='YXZ';
  const dot=canvasTex(32,32,(g)=>{const gr=g.createRadialGradient(16,16,0,16,16,16);gr.addColorStop(0,'#fff');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,32,32)});
  const mk=(add,size,op)=>{const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(600*3),3));
    geo.setAttribute('color',new THREE.BufferAttribute(new Float32Array(600*3),3));
    const pts=new THREE.Points(geo,new THREE.PointsMaterial({size,map:dot,vertexColors:true,transparent:true,opacity:op,depthWrite:false,blending:add?THREE.AdditiveBlending:THREE.NormalBlending}));
    pts.frustumCulled=false;scene.add(pts);return pts};
  partsAdd=mk(true,0.9,1);partsDust=mk(false,1.6,0.5);
}

let mapG=null,builtMap=null,blockG=null;
function hazardTex(){const t=canvasTex(128,32,(g,w,h)=>{g.fillStyle='#ffc21a';g.fillRect(0,0,w,h);g.fillStyle='#16171a';for(let x=-h;x<w;x+=32){g.beginPath();g.moveTo(x,h);g.lineTo(x+16,h);g.lineTo(x+16+h,0);g.lineTo(x+h,0);g.fill()}});t.wrapS=THREE.RepeatWrapping;return t}
function buildArenaMap(g){
  scene.background.setHex(0x1b1d21);scene.fog.color.setHex(0x1b1d21);scene.fog.near=70;scene.fog.far=150;
  // ground
  const gt=canvasTex(256,256,(g,w,h)=>{g.fillStyle='#3a3c40';g.fillRect(0,0,w,h);
    for(let i=0;i<1400;i++){g.fillStyle=`rgba(${Math.random()<0.5?0:255},${Math.random()<0.5?0:255},255,${Math.random()*0.04})`;g.fillRect(Math.random()*w,Math.random()*h,3,3)}
    g.strokeStyle='rgba(255,255,255,0.09)';g.lineWidth=3;g.strokeRect(0,0,w,h)});
  gt.wrapS=gt.wrapT=THREE.RepeatWrapping;gt.repeat.set(worldW/4,worldH/4);
  const ground=mesh(new THREE.PlaneGeometry(worldW+60,worldH+60),lam(0x2a2c30),worldW/2,0,worldH/2,false);ground.rotation.x=-Math.PI/2;g.add(ground);
  const floor=mesh(new THREE.PlaneGeometry(worldW,worldH),lam(0xffffff,{map:gt}),worldW/2,0.01,worldH/2,false);floor.rotation.x=-Math.PI/2;g.add(floor);
  // hazard walls
  const ht=canvasTex(128,32,(g,w,h)=>{g.fillStyle='#ffc21a';g.fillRect(0,0,w,h);g.fillStyle='#16171a';for(let x=-h;x<w;x+=32){g.beginPath();g.moveTo(x,h);g.lineTo(x+16,h);g.lineTo(x+16+h,0);g.lineTo(x+h,0);g.fill()}});
  ht.wrapS=THREE.RepeatWrapping;
  for(const [x,z,len,rot] of [[worldW/2,-0.4,worldW+1.6,0],[worldW/2,worldH+0.4,worldW+1.6,0],[-0.4,worldH/2,worldH,1],[worldW+0.4,worldH/2,worldH,1]]){
    const t=ht.clone();t.needsUpdate=true;t.repeat.set(len/3,1);
    const m=mesh(new THREE.BoxGeometry(len,1.2,0.8),lam(0xffffff,{map:t}),x,0.6,z);if(rot)m.rotation.y=Math.PI/2;g.add(m)}
  const G0=g;for(const p of arenaPillars){
    const g=new THREE.Group();g.position.set(p.x,0,p.y);
    g.add(mesh(new THREE.CylinderGeometry(p.r,p.r*1.08,6,16),lam(0x6d7078),0,3,0));
    g.add(mesh(new THREE.CylinderGeometry(p.r+0.05,p.r+0.05,0.6,16),lam(0xffc21a),0,1.2,0));
    g.add(mesh(new THREE.CylinderGeometry(p.r*0.7,p.r,0.4,16),lam(0x8a8e96),0,6.2,0));G0.add(g)}
}
function ribbon(g,i0,i1,off0,off1,lift,mat,vScale){
  // subdivided across its width so it hugs curved ground instead of cutting through hills
  const N=TRACK.N,pos=[],uv=[],idx=[],M=Math.max(1,Math.round(Math.abs(off1-off0)/1.5)),C=M+1;
  for(let k=0;k<=N;k++){const q=TRACK.P[k%N],nx=-q.ty,ny=q.tx;
    for(let j=0;j<=M;j++){const u=j/M,o=off0+(off1-off0)*u,x=q.x+nx*o,y=q.y+ny*o;pos.push(x,groundH(x,y,1)+lift,y);uv.push(u,k/vScale)}
    if(k<N)for(let j=0;j<M;j++){const a=k*C+j;idx.push(a,a+C,a+1,a+1,a+C,a+C+1)}}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();
  const m=new THREE.Mesh(geo,mat);m.receiveShadow=true;g.add(m);return m;
}
function buildRaceMap(g){
  scene.background.setHex(0x8fb3cf);scene.fog.color.setHex(0x8fb3cf);scene.fog.near=160;scene.fog.far=480;
  // terrain with vertex colours: grass, darker in hollows, sandy near the circuit
  const Wd=worldW+160,Hd=worldH+160,geo=new THREE.PlaneGeometry(Wd,Hd,200,150);geo.rotateX(-Math.PI/2);
  const pa=geo.attributes.position,col=[],c=new THREE.Color();let hint=null;
  for(let i=0;i<pa.count;i++){const x=pa.getX(i)+worldW/2,z=pa.getZ(i)+worldH/2,h=groundH(x,z,1);pa.setXYZ(i,x,h,z);
    const nr=trackNear(x,z,hint);hint=nr.i;const near=Math.abs(nr.lat)<TRACK.W/2+4&&nr.dist<TRACK.W;
    if(near)c.setRGB(0.62,0.55,0.4);else{const n=0.5+0.5*Math.sin(x*0.37+z*0.21)*Math.cos(z*0.29-x*0.13);c.setRGB(0.24+0.06*n+h*0.02,0.42+0.08*n+h*0.025,0.2+0.03*n)}col.push(c.r,c.g,c.b)}
  geo.setAttribute('color',new THREE.Float32BufferAttribute(col,3));geo.computeVertexNormals();
  const ter=new THREE.Mesh(geo,new THREE.MeshLambertMaterial({vertexColors:true}));ter.receiveShadow=true;g.add(ter);
  // asphalt with a dashed centre line
  const at=canvasTex(128,128,(x,w,h)=>{x.fillStyle='#3d3f44';x.fillRect(0,0,w,h);for(let i=0;i<500;i++){x.fillStyle=`rgba(255,255,255,${Math.random()*0.05})`;x.fillRect(Math.random()*w,Math.random()*h,2,2)}
    x.fillStyle='#e8e8e8';x.fillRect(w/2-2,0,4,h/2);x.fillStyle='rgba(255,255,255,0.7)';x.fillRect(4,0,3,h);x.fillRect(w-7,0,3,h)});
  at.wrapT=THREE.RepeatWrapping;at.anisotropy=8;
  ribbon(g,0,0,-TRACK.W/2,TRACK.W/2,0.1,new THREE.MeshLambertMaterial({map:at,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2}),6);
  const kt=canvasTex(16,64,(x,w,h)=>{x.fillStyle='#d8262b';x.fillRect(0,0,w,h/2);x.fillStyle='#f2f2f2';x.fillRect(0,h/2,w,h/2)});kt.wrapT=THREE.RepeatWrapping;
  const km=new THREE.MeshLambertMaterial({map:kt,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-3});ribbon(g,0,0,TRACK.W/2,TRACK.W/2+1.3,0.12,km,4);ribbon(g,0,0,-TRACK.W/2-1.3,-TRACK.W/2,0.12,km,4);
  // start / finish line
  const ck=canvasTex(64,16,(x,w,h)=>{for(let i=0;i<16;i++)for(let j=0;j<4;j++){x.fillStyle=(i+j)%2?'#111':'#fff';x.fillRect(i*4,j*4,4,4)}});
  {const q=TRACK.P[0],m=new THREE.Mesh(new THREE.PlaneGeometry(TRACK.W,2.2),new THREE.MeshLambertMaterial({map:ck}));m.rotation.order='YXZ';m.rotation.set(-Math.PI/2,-Math.atan2(q.ty,q.tx)+Math.PI/2,0);m.material.side=THREE.DoubleSide;m.position.set(q.x,groundH(q.x,q.y)+0.13,q.y);g.add(m);
   for(const sd of[-1,1]){const x=q.x-q.ty*sd*(TRACK.W/2+2),y=q.y+q.tx*sd*(TRACK.W/2+2),h=groundH(x,y);g.add(mesh(new THREE.BoxGeometry(0.5,7,0.5),lam(0xeeeeee),x,h+3.5,y))}
   const x0=q.x-q.ty*(TRACK.W/2+2),y0=q.y+q.tx*(TRACK.W/2+2),ban=mesh(new THREE.BoxGeometry(TRACK.W+4,1.4,0.3),new THREE.MeshLambertMaterial({map:ck}),q.x,groundH(q.x,q.y)+7,q.y);ban.rotation.y=-Math.atan2(q.ty,q.tx)+Math.PI/2;g.add(ban)}
  // speed bumps: striped half-cylinders across the track
  const bt=hazardTex();bt.repeat.set(4,1);
  for(const b of TRACK.bumps){const gg=new THREE.Group(),base=groundH(b.x,b.y,1);gg.position.set(b.x,base,b.y);gg.rotation.y=-Math.atan2(b.ty,b.tx);
    const geo2=new THREE.CylinderGeometry(b.half,b.half,TRACK.W,16);geo2.rotateX(Math.PI/2);
    const hb=new THREE.Mesh(geo2,new THREE.MeshLambertMaterial({map:bt}));hb.scale.set(1,b.H/b.half,1);hb.position.y=0.02;hb.receiveShadow=true;gg.add(hb);g.add(gg)}
  // perimeter fence and scenery
  const ht=hazardTex();
  for(const [x,z,len,rot] of [[worldW/2,-0.4,worldW+1.6,0],[worldW/2,worldH+0.4,worldW+1.6,0],[-0.4,worldH/2,worldH,1],[worldW+0.4,worldH/2,worldH,1]]){
    const t=ht.clone();t.needsUpdate=true;t.repeat.set(len/3,1);const m=mesh(new THREE.BoxGeometry(len,1.2,0.8),lam(0xffffff,{map:t}),x,groundH(x,z)+0.6,z,false);if(rot)m.rotation.y=Math.PI/2;g.add(m)}
  const trunk=lam(0x6b4a2b),leaf=lam(0x2f6b34,{flatShading:true});let sd=7;const rr=()=>{sd=(sd*16807)%2147483647;return sd/2147483647};
  for(let k=0;k<90;k++){const x=rr()*worldW,y=rr()*worldH,nr=trackNear(x,y,null);if(nr.dist<TRACK.W+6)continue;const h=groundH(x,y),sc=0.8+rr()*0.9;
    g.add(mesh(new THREE.CylinderGeometry(0.3*sc,0.4*sc,2*sc,6),trunk,x,h+sc,y));g.add(mesh(new THREE.ConeGeometry(2*sc,5*sc,7),leaf,x,h+2*sc+2.4*sc,y))}
}
function buildMap(){
  if(builtMap!==MAP){if(mapG)scene.remove(mapG);mapG=new THREE.Group();scene.add(mapG);if(MAP==='race')buildRaceMap(mapG);else buildArenaMap(mapG);builtMap=MAP}
  if(blockG)scene.remove(blockG);blockG=new THREE.Group();scene.add(blockG);
  const bm=lam(0xb9b6ad,{flatShading:true}),st=lam(0xff6a00);
  for(const b of blocks){const m=new THREE.Group();m.add(mesh(new THREE.BoxGeometry(1.5,1.1,1.5),bm,0,0.55,0));m.add(mesh(new THREE.BoxGeometry(1.52,0.2,1.52),st,0,0.75,0));blockG.add(m);b.mesh=m}
}
function buildRobot(){
  const Y=lam(0xffc21a,{flatShading:true}),Yd=lam(0xd99a00,{flatShading:true}),Dk=lam(0x2b2d33),Mt=lam(0x55585f);
  const root=new THREE.Group(),rollP=new THREE.Group(),rollI=new THREE.Group(),pitP=new THREE.Group(),pitI=new THREE.Group(),sway=new THREE.Group();
  root.add(rollP);rollP.add(rollI);rollI.add(pitP);pitP.add(pitI);scene.add(root);
  const tt=canvasTex(64,32,(g,w,h)=>{g.fillStyle='#1f2024';g.fillRect(0,0,w,h);g.fillStyle='#4a4c52';g.fillRect(0,0,14,h);g.fillStyle='#101114';g.fillRect(40,0,6,h)});
  tt.wrapS=THREE.RepeatWrapping;
  const tracks=[];
  for(const sd of[-1,1]){const t=tt.clone();t.needsUpdate=true;t.wrapS=THREE.RepeatWrapping;t.repeat.set(8,1);
    const m=mesh(new THREE.BoxGeometry(2*P.l,1.1,0.95),lam(0xffffff,{map:t}),0,0.55,sd*P.w);pitI.add(m);
    for(const x of[-1.6,0,1.6])pitI.add(mesh(new THREE.CylinderGeometry(0.42,0.42,1.0,10).rotateX(Math.PI/2),Mt,x,0.55,sd*(P.w+0.03),false));
    tracks.push(t)}
  sway.position.y=1.1;pitI.add(sway);
  sway.add(mesh(new THREE.BoxGeometry(4.0,1.0,2.3),Yd,0,0.5,0));
  sway.add(mesh(new THREE.BoxGeometry(0.6,0.5,1.6),Dk,2.1,0.4,0));
  sway.add(mesh(new THREE.CylinderGeometry(1.1,1.2,0.3,12),Dk,0,1.1,0));
  const {torso,armG}=buildUpper(sway,1.0);
  armG[0].arm.visible=false;
  const can=new THREE.Group();can.position.set(0,P.zCan-2.1,-P.shoulder);torso.add(can);
  can.add(mesh(new THREE.BoxGeometry(1.6,0.7,1.1),lam(0x2b2d33),-0.1,-0.15,0));
  const slide=new THREE.Group();can.add(slide);
  slide.add(mesh(new THREE.CylinderGeometry(0.3,0.34,3.0,12).rotateZ(-Math.PI/2),lam(0x55585f),1.2,0,0));
  slide.add(mesh(new THREE.CylinderGeometry(0.42,0.42,0.6,10).rotateZ(-Math.PI/2),lam(0x2b2d33),2.6,0,0));
  slide.add(mesh(new THREE.BoxGeometry(0.9,0.55,0.75),lam(0xffc21a,{flatShading:true}),-0.2,0.05,0));
  const flash=new THREE.Mesh(new THREE.SphereGeometry(0.8,10,8),new THREE.MeshBasicMaterial({color:0xffd27a,transparent:true,opacity:0}));flash.position.x=3.3;can.add(flash);
  robotM={root,rollP,rollI,pitP,pitI,sway,torso,armG,tracks,slide,flash};
}
function buildUpper(parent,y0){
  const Y=lam(0xffc21a,{flatShading:true}),Yd=lam(0xd99a00,{flatShading:true}),Dk=lam(0x2b2d33),Mt=lam(0x55585f);
  const torso=new THREE.Group();torso.position.y=y0;parent.add(torso);
  const tb=mesh(new THREE.CylinderGeometry(1.45,1.7,1.5,6),Y,0,0.75,0);tb.rotation.y=Math.PI/6;torso.add(tb);
  torso.add(mesh(new THREE.BoxGeometry(0.5,0.55,1.3),lam(0x2ad4ff,{emissive:0x0b5a70}),1.35,1.05,0));
  torso.add(mesh(new THREE.BoxGeometry(1.4,0.35,1.0),Dk,-0.6,1.65,0));
  const ant=mesh(new THREE.CylinderGeometry(0.05,0.05,1.4,4),Dk,-0.9,2.4,0.4);torso.add(ant);
  const armG=[];
  for(const sd of[-1,1]){
    const sh=new THREE.Group();sh.position.set(0,2.1-1.0,sd*P.shoulder);torso.add(sh);
    sh.add(mesh(new THREE.SphereGeometry(0.55,10,8),Dk,0,0,sd*0.05));
    const arm=new THREE.Group();arm.rotation.order='YZX';sh.add(arm);
    arm.add(mesh(new THREE.BoxGeometry(2.0,0.6,0.6),Y,1.0,0,0));
    const fore=new THREE.Group();arm.add(fore);
    fore.add(mesh(new THREE.BoxGeometry(1.6,0.5,0.5),Yd,2.6,0,0));
    fore.add(mesh(new THREE.BoxGeometry(0.75,0.85,0.85),Dk,3.35,0,0));
    fore.add(mesh(new THREE.CylinderGeometry(0.14,0.14,0.8,8).rotateZ(Math.PI/2),Mt,3.8,0.2,0));
    const glow=mesh(new THREE.SphereGeometry(0.16,8,6),new THREE.MeshBasicMaterial({color:0xff4fa3}),4.2,0.2,0,false);fore.add(glow);
    armG.push({arm,fore,glow});
  }
  return {torso,armG};
}

function buildBiped(){
  const Y=lam(0xffc21a,{flatShading:true}),Yd=lam(0xd99a00,{flatShading:true}),Dk=lam(0x2b2d33),Mt=lam(0x55585f);
  const fallP=new THREE.Group(),fallI=new THREE.Group(),pelvis=new THREE.Group();
  fallP.add(fallI);fallI.add(pelvis);scene.add(fallP);
  pelvis.add(mesh(new THREE.BoxGeometry(1.5,0.9,2.0),Yd,0,0,0));
  pelvis.add(mesh(new THREE.BoxGeometry(1.1,0.5,0.8),Dk,0.75,-0.1,0));
  for(const sd of[-1,1])pelvis.add(mesh(new THREE.SphereGeometry(0.5,10,8),Dk,0,-0.35,sd*0.78));
  pelvis.add(mesh(new THREE.CylinderGeometry(1.0,1.1,0.3,12),Dk,0,0.55,0));
  const {torso,armG}=buildUpper(pelvis,BP.shoulderH-1.1-BP.pelvisH);
  // reactor pack: the mass that makes this walker top-heavy
  torso.add(mesh(new THREE.BoxGeometry(1.6,2.2,2.4),Dk,-1.5,1.4,0));
  torso.add(mesh(new THREE.BoxGeometry(0.3,1.6,1.8),lam(0xff7a1a,{emissive:0x7a2a00}),-2.35,1.4,0));
  for(const sd of[-1,1])torso.add(mesh(new THREE.CylinderGeometry(0.35,0.35,2.6,8),Mt,-1.5,2.9,sd*0.8));
  const legs=[];
  for(let i=0;i<2;i++){
    const thigh=mesh(new THREE.BoxGeometry(0.8,BP.leg,0.8),Y),shin=mesh(new THREE.BoxGeometry(0.65,BP.leg,0.65),Yd);
    const knee=mesh(new THREE.SphereGeometry(0.52,10,8),Dk),ankle=mesh(new THREE.SphereGeometry(0.4,8,6),Dk);
    const foot=new THREE.Group();foot.add(mesh(new THREE.BoxGeometry(BP.footL,0.45,BP.footW),Dk,0,0.22,0));
    foot.add(mesh(new THREE.BoxGeometry(0.7,0.35,BP.footW*0.9),Mt,BP.footL/2+0.2,0.17,0));
    foot.add(mesh(new THREE.BoxGeometry(BP.footL*0.6,0.12,BP.footW*1.02),lam(0xffc21a),-0.1,0.47,0));
    fallI.add(thigh,shin,knee,ankle,foot);legs.push({thigh,shin,knee,ankle,foot});
  }
  bipedM={fallP,fallI,pelvis,torso,armG,legs};
}
const _up=HEADLESS?null:new THREE.Vector3(0,1,0),_v1=HEADLESS?null:new THREE.Vector3(),_v2=HEADLESS?null:new THREE.Vector3(),_v3=HEADLESS?null:new THREE.Vector3();
function seg(m,a,b){_v1.subVectors(b,a);const L=_v1.length()||1;m.position.addVectors(a,b).multiplyScalar(0.5);m.quaternion.setFromUnitVectors(_up,_v1.multiplyScalar(1/L))}
function renderBiped(r,A){
  const m=bipedM,fx=Math.cos(r.th),fy=Math.sin(r.th),sx=-fy,sy=fx;
  // whole-body fall: rotate everything about the support edge, toward the fall direction
  const n=new THREE.Vector3(r.fd.y,0,-r.fd.x).normalize();
  m.fallP.position.set(r.pv.x,0,r.pv.y);m.fallI.position.set(-r.pv.x,0,-r.pv.y);m.fallP.quaternion.setFromAxisAngle(n,Math.min(1.6,r.fall));
  const lift=Math.max(r.feet[0].h,r.feet[1].h),zP=BP.pelvisH-0.22+0.22*Math.min(1,lift/0.9);
  m.pelvis.position.set(r.x,zP,r.y);m.pelvis.rotation.y=-r.th;
  m.torso.rotation.y=-(r.psi-r.th);
  for(let i=0;i<2;i++){const g=m.armG[i];g.arm.rotation.y=-r.aim*0.6;g.arm.rotation.z=A[i].elev;g.fore.position.x=A[i].pe;g.glow.material.color.setHex(r.lock?0xff3030:0xff4fa3)}
  for(let i=0;i<2;i++){
    const f=r.feet[i],sd=i?1:-1,L=m.legs[i];
    const hip=_v2.set(r.x+sx*sd*0.78,zP-0.35,r.y+sy*sd*0.78).clone(),ank=new THREE.Vector3(f.x,f.h+0.6,f.y);
    const d=Math.min(hip.distanceTo(ank),2*BP.leg-0.01),u=_v1.subVectors(ank,hip).normalize().clone();
    const fw=new THREE.Vector3(fx,0,fy);fw.addScaledVector(u,-fw.dot(u));if(fw.lengthSq()<1e-4)fw.set(fx,0.01,fy);fw.normalize();
    const kk=Math.sqrt(Math.max(0,BP.leg*BP.leg-d*d/4)),knee=hip.clone().addScaledVector(u,d/2).addScaledVector(fw,kk);
    const ankR=hip.clone().addScaledVector(u,d);
    seg(L.thigh,hip,knee);seg(L.shin,knee,ankR);L.knee.position.copy(knee);L.ankle.position.copy(ankR);
    L.foot.position.set(f.x,f.h,f.y);L.foot.rotation.y=-f.a;
  }
}
function makeEnemyMesh(t){
  if(HEADLESS)return null;const g=new THREE.Group();
  if(t==='d'){const b=mesh(new THREE.CylinderGeometry(0.9,1.1,2.4,12),lam(0xf2f2ee,{flatShading:true}),0,1.2,0);g.add(b);
    for(const y of[0.6,1.5])g.add(mesh(new THREE.CylinderGeometry(1.0-y*0.05,1.02-y*0.05,0.35,12),lam(0xff6a00),0,y,0));
    g.add(mesh(new THREE.SphereGeometry(0.6,10,8),lam(0xff6a00),0,2.7,0));g.add(mesh(new THREE.CylinderGeometry(1.4,1.4,0.2,12),lam(0x444444),0,0.1,0));g.userData.body=b}
  else if(t==='s'){const b=mesh(new THREE.BoxGeometry(1.7,0.6,1.3),lam(0xc43b55,{flatShading:true}),0,1.3,0);g.add(b);
    g.add(mesh(new THREE.CylinderGeometry(0.15,0.15,1.2,6).rotateZ(Math.PI/2),lam(0x2a0d14),0.9,1.3,0));
    g.add(mesh(new THREE.SphereGeometry(0.3,8,6),new THREE.MeshBasicMaterial({color:0xff8aa0}),-0.2,1.7,0));
    g.add(mesh(new THREE.CylinderGeometry(0.9,0.9,0.08,12),lam(0x666666),0,0.8,0));g.userData.body=b}
  else{const b=mesh(new THREE.BoxGeometry(2.4,1.3,2.1),lam(0x7b3fc4,{flatShading:true}),0,0.65,0);g.add(b);
    g.add(mesh(new THREE.ConeGeometry(1.0,1.1,4).rotateZ(-Math.PI/2).rotateX(Math.PI/4),lam(0xd9c9ff,{flatShading:true}),1.65,0.65,0));
    const eye=mesh(new THREE.SphereGeometry(0.35,8,6),new THREE.MeshBasicMaterial({color:0xff3b3b}),0.6,1.35,0);g.add(eye);g.userData.eye=eye;g.userData.body=b}
  scene.add(g);return g;
}
const shellMat=HEADLESS?null:new THREE.MeshBasicMaterial({color:0xff8a3a}),shotGeo=HEADLESS?null:new THREE.SphereGeometry(0.32,8,6),shotMat=HEADLESS?null:[new THREE.MeshBasicMaterial({color:0xff4f6a}),new THREE.MeshBasicMaterial({color:0xfff1b0})];
function addShot(s){if(!HEADLESS){s.mesh=new THREE.Mesh(shotGeo,shotMat[Math.min(1,s.own)]);if(s.own===2){s.mesh.scale.setScalar(1.8);s.mesh.material=shellMat}scene.add(s.mesh)}shots.push(s)}
function killMesh(o){if(o.mesh){scene.remove(o.mesh);o.mesh=null}}

function updateCamera(dt){
  const r=R,k=1-Math.exp(-4*dt),rx=r.x,rz=r.y;
  const fx=Math.cos(r.th),fz=Math.sin(r.th),ux=Math.cos(r.psi),uz=Math.sin(r.psi);
  let pos,look;const tanH=Math.tan(cam.fov*Math.PI/360),asp=cam.aspect;
  const fit=Math.max(worldH/2/tanH,worldW/2/(tanH*asp))*1.05;
  const mode=CAMS[camMode];
  const lh=(r.type==='biped'?4:2),gz=r.gz||0;
  if(mode==='CHASE'){pos=[rx-fx*18,12+lh+gz,rz-fz*18];look=[rx+fx*5,lh+gz,rz+fz*5]}
  else if(mode==='GUNNER'){pos=[rx-ux*8,7+lh+gz,rz-uz*8];look=[rx+ux*14,lh+0.5+gz,rz+uz*14]}
  else if(mode==='ARENA'){pos=[worldW/2,fit*0.78,worldH/2+fit*0.62];look=[worldW/2,0,worldH/2+1]}
  else{pos=[worldW/2,fit,worldH/2+0.01];look=[worldW/2,0,worldH/2]}
  const fixed=mode==='ARENA'||mode==='TOP';
  camPos.lerp(new THREE.Vector3(...pos),fixed?Math.min(1,k*2):k);camLook.lerp(new THREE.Vector3(...look),fixed?Math.min(1,k*2):k*1.5);
  {const gh=groundH(camPos.x,camPos.z)+2.5;if(camPos.y<gh)camPos.y=gh}
  cam.position.copy(camPos);
  if(shake>0)cam.position.add(new THREE.Vector3(rnd(-shake,shake),rnd(-shake,shake),rnd(-shake,shake)));
  cam.lookAt(camLook);
  const dx=camLook.x-camPos.x,dz=camLook.z-camPos.z;
  camYaw=Math.hypot(dx,dz)<0.5?-Math.PI/2:Math.atan2(dz,dx);
  sun.position.set(rx-12,30+(r.gz||0),rz+10);sun.target.position.set(rx,r.gz||0,rz);
}
function render3D(dt){
  const r=R,m=robotM,A=arms(r),isB=r.type==='biped';
  m.root.visible=!isB&&game.mode!=='over';bipedM.fallP.visible=isB&&game.mode!=='over';
  if(isB)renderBiped(r,A);else{
  m.root.position.set(r.x,r.gz||0,r.y);m.root.rotation.set(r.trC||0,-r.th,-(r.tpC||0));
  const sr=r.roll>=0?1:-1,sp=r.pitch>=0?1:-1;
  m.rollP.position.set(0,0,sr*P.w);m.rollI.position.set(0,0,-sr*P.w);m.rollP.rotation.x=r.roll;
  m.pitP.position.set(sp*P.l,0,0);m.pitI.position.set(-sp*P.l,0,0);m.pitP.rotation.z=-r.pitch;
  m.sway.rotation.x=r.swR;m.sway.rotation.z=-r.swP;
  m.torso.rotation.y=-(r.psi-r.th);
  if(m.slide){m.slide.position.x=-0.8*(r.crec||0);m.flash.material.opacity=Math.max(0,(r.crec||0)-0.75)*4;m.flash.scale.setScalar(0.6+(r.crec||0))}
  for(let i=0;i<2;i++){const g=m.armG[i];g.arm.rotation.y=-r.aim*0.6;g.arm.rotation.z=A[i].elev;g.fore.position.x=A[i].pe;
    g.glow.material.color.setHex(r.lock?0xff3030:0xff4fa3)}
  m.tracks[0].offset.x=-r.trk[0]/0.6;m.tracks[1].offset.x=-r.trk[1]/0.6;}
  for(const e of enemies){const g=e.mesh;if(!g)continue;if(e.t==='d')g.rotation.z=e.fl>0?0.15:0;g.position.set(e.x,e.t==='s'?Math.sin(e.bob*3)*0.2:0,e.y);g.rotation.y=-e.ang;
    g.userData.body.material.emissive.setHex(e.fl>0?0x888888:0);if(g.userData.eye)g.userData.eye.material.color.setHex(e.cd>0?0x555555:0xff3b3b);
    if(e.t==='c'&&e.hp<2)g.userData.body.material.color.setHex(0x5a2d92)}
  for(const s of shots)if(s.mesh)s.mesh.position.set(s.x,s.z,s.y);
  for(const b of blocks)if(b.mesh){b.mesh.position.set(b.x,groundH(b.x,b.y),b.y);b.mesh.rotation.y=-b.a}
  for(const [sys,add] of [[partsAdd,1],[partsDust,0]]){
    const pa=sys.geometry.attributes.position.array,ca=sys.geometry.attributes.color.array;let n=0;const c=new THREE.Color();
    for(const p of parts){if(p.add!==add||n>=600)continue;const f=p.life/p.max;c.setHex(p.col).multiplyScalar(add?f:1);
      pa[n*3]=p.x;pa[n*3+1]=p.z;pa[n*3+2]=p.y;ca[n*3]=c.r;ca[n*3+1]=c.g;ca[n*3+2]=c.b;n++}
    sys.geometry.setDrawRange(0,n);sys.geometry.attributes.position.needsUpdate=true;sys.geometry.attributes.color.needsUpdate=true}
  updateCamera(dt);
  renderer.render(scene,cam);
}

// ================= 2D HUD + panels =================
function rrect(x,y,w,h,r){ctx.beginPath();ctx.roundRect?ctx.roundRect(x,y,w,h,r):ctx.rect(x,y,w,h)}
function text(t,x,y,size,col,align='left',weight=700){ctx.font=`${weight} ${size}px ${FONT}`;ctx.fillStyle=col;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(t,x,y)}
function drawHUD(){
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle='#121316';ctx.fillRect(0,0,W,arena.y);
  const r=R,narrow=W<480;
  if(game.mode==='play'){ctx.fillStyle='#2a2c33';rrect(menuBtn.x,menuBtn.y,menuBtn.w,menuBtn.h,15);ctx.fill();text('☰ MENU',menuBtn.x+menuBtn.w/2,menuBtn.y+15,12,'#ddd','center');
    if(game.sandbox){const on=!tuneEl.hidden;ctx.fillStyle=on?'#ffc21a':'#2a2c33';rrect(tuneBtn.x,tuneBtn.y,tuneBtn.w,tuneBtn.h,15);ctx.fill();text('⚙ TUNE',tuneBtn.x+tuneBtn.w/2,tuneBtn.y+15,12,on?'#16171a':'#ddd','center')}}
  else text(narrow?'MECH':'MECH CREW 3D',84,20,narrow?13:15,COL.mech); // left of it: the page's ← Back link
  // camera toggle
  ctx.fillStyle='#2a2c33';rrect(camBtn.x,camBtn.y,camBtn.w,camBtn.h,15);ctx.fill();
  ctx.strokeStyle='#ffc21a';ctx.lineWidth=1.5;ctx.stroke();
  text('CAM · '+CAMS[camMode]+' ▸',camBtn.x+camBtn.w/2,camBtn.y+camBtn.h/2,13,'#fff','center');
  const hb=Math.min(120,W*0.18),hx=W-hb-10;
  if(!(game.sandbox&&game.mode==='play')){ctx.fillStyle='#33353b';rrect(hx,13,hb,14,7);ctx.fill();
  if(r){ctx.fillStyle=r.hp>35?'#5fd36a':'#ff4f4f';rrect(hx,13,Math.max(0,hb*r.hp/100),14,7);ctx.fill()}}
  if(game.race&&game.mode==='play'){text((narrow?'L':'LAP ')+(game.lap+1)+'  '+fmtT(game.lapT)+(narrow?'':'   BEST '+(game.bestLap?fmtT(game.bestLap):'--')),W-10,20,narrow?12:13,'#ffd560','right',700)}
  else if(game.sandbox&&game.mode==='play'){text(narrow?'SANDBOX':'SANDBOX · topples '+game.topples+' · righted '+(game.rights||0)+' · saves '+game.saves,W-10,20,12,'#5fd36a','right',700)}
  else{text(narrow?'W'+game.wave:'WAVE '+game.wave,camBtn.x-10,20,12,'#bbb','right',500);text(String(game.score),hx-8,20,13,'#fff','right',700);}
  if(!r)return;
  // balance gauge (support footprint seen from above, oriented to the camera)
  let gw=Math.min(78,arena.w*0.18),gh=gw*1.25,gx=arena.x+arena.w-gw-12,gy=arena.y+arena.h-gh-12;
  if(r.type!=='biped'){gw=Math.round(Math.min(180,arena.w*0.4));const vh=Math.round(gw*0.58);gh=vh*2+30;gx=arena.x+arena.w-gw-10;gy=arena.y+12;drawMassPanel(gx,gy,gw,vh,r)}
  else{
  ctx.fillStyle='rgba(18,19,22,0.82)';rrect(gx-6,gy-22,gw+12,gh+28,8);ctx.fill();
  text('BALANCE',gx+gw/2,gy-11,11,'#bbb','center',500);
  ctx.save();ctx.translate(gx+gw/2,gy+gh/2);ctx.rotate(r.th-camYaw);
  if(r.type==='biped'&&r.poly){
    const sc=gw*0.5/3.2,fx=Math.cos(r.th),fy=Math.sin(r.th),T=(X,Y)=>[((X-r.x)*fx+(Y-r.y)*fy)*sc,((X-r.x)*-fy+(Y-r.y)*fx)*sc];
    ctx.save();ctx.beginPath();ctx.rect(-gw/2-4,-gh/2-4,gw+8,gh+8);ctx.restore();
    ctx.strokeStyle='rgba(255,255,255,0.12)';ctx.lineWidth=1;ctx.beginPath();ctx.arc(0,0,BP.reach*sc,0,TAU);ctx.stroke();
    ctx.fillStyle='rgba(95,211,106,0.16)';ctx.beginPath();r.poly.forEach((q,i)=>{const [a,b]=T(q[0],q[1]);i?ctx.lineTo(a,b):ctx.moveTo(a,b)});ctx.closePath();ctx.fill();
    r.feet.forEach(f=>{const c=footCorners(f).map(q=>T(q[0],q[1]));ctx.strokeStyle=f.h>0.02?'#777':'#5fd36a';ctx.lineWidth=1.5;ctx.setLineDash(f.h>0.02?[3,3]:[]);
      ctx.beginPath();c.forEach(([a,b],i)=>i?ctx.lineTo(a,b):ctx.moveTo(a,b));ctx.closePath();ctx.stroke();ctx.setLineDash([])});
    const [pa,pb]=T(r.p.x,r.p.y),[xa,xb]=T(r.xi.x,r.xi.y);
    ctx.fillStyle='#ffc21a';ctx.beginPath();ctx.arc(pa,pb,3,0,TAU);ctx.fill();
    ctx.fillStyle=r.risk>0.7?'#ff4f4f':r.risk>0.45?'#ffb020':'#5fd36a';ctx.beginPath();ctx.arc(clamp(xa,-gw*0.7,gw*0.7),clamp(xb,-gh*0.7,gh*0.7),4.5,0,TAU);ctx.fill();
    ctx.fillStyle='#ffc21a';ctx.beginPath();ctx.moveTo(gw*0.45,0);ctx.lineTo(gw*0.45-7,-4);ctx.lineTo(gw*0.45-7,4);ctx.closePath();ctx.fill();
    ctx.restore();
  }else{
  const bw=gw*0.3,bl=gh*0.34;
  ctx.fillStyle='rgba(255,79,79,0.2)';ctx.fillRect(-bl*1.3,-bw*1.4,bl*2.6,bw*2.8);
  ctx.fillStyle='#2e3036';ctx.fillRect(-bl,-bw,bl*2,bw*2);ctx.strokeStyle='#5fd36a';ctx.lineWidth=1.5;ctx.strokeRect(-bl,-bw,bl*2,bw*2);
  const danger=Math.max(Math.abs(r.stab.x),Math.abs(r.stab.y));
  ctx.fillStyle=danger>1?'#ff4f4f':danger>0.7?'#ffb020':'#5fd36a';
  ctx.beginPath();ctx.arc(clamp(r.stab.y,-1.3,1.3)*bl,clamp(r.stab.x,-1.4,1.4)*bw,4.5,0,TAU);ctx.fill();
  ctx.fillStyle='#ffc21a';ctx.beginPath();ctx.moveTo(bl+2,0);ctx.lineTo(bl-5,-4);ctx.lineTo(bl-5,4);ctx.closePath();ctx.fill();
  ctx.restore();}
  // tilt meter
  }
  const ta=Math.max(Math.abs(r.roll),Math.abs(r.pitch)),tw=gw+12;
  if(r.type==='biped'&&r.state==='ok'&&r.risk>0.3){const tx=gx-6,ty=gy-40,f=Math.min(1,r.risk/1.45);ctx.fillStyle='#2e3036';rrect(tx,ty,tw,10,5);ctx.fill();
    ctx.fillStyle=f>0.5?'#ff4f4f':'#ffb020';rrect(tx,ty,tw*f,10,5);ctx.fill();text(Math.round(f*100)+'%',tx-6,ty+5,12,'#fff','right')}
  else if(r.type!=='biped'&&ta>0&&!r.fallen){const tx=gx,ty=gy+gh+14,f=Math.min(1,r.tipFrac),tw2=gw;ctx.fillStyle='#2e3036';rrect(tx,ty,tw2,10,5);ctx.fill();
    ctx.fillStyle=f>0.7?'#ff4f4f':'#ffb020';rrect(tx,ty,tw2*f,10,5);ctx.fill();
    text(Math.round(ta*57.3)+'° / '+Math.round((Math.abs(r.roll)>=Math.abs(r.pitch)?r.critR:r.critP)*57.3)+'°',tx-6,ty+5,12,'#fff','right')}
  // speedometer
  {const v=Math.hypot(r.vx,r.vy)*3.6,sx0=arena.x+12,sy0=arena.y+arena.h-14,bw=Math.min(140,arena.w*0.3);
   ctx.fillStyle='rgba(18,19,22,0.8)';rrect(sx0-6,sy0-44,bw+12,52,8);ctx.fill();
   text(Math.round(v)+'',sx0,sy0-24,26,'#fff','left',700);text('km/h',sx0+(v>=10?40:26),sy0-20,11,'#aaa','left',500);
   ctx.fillStyle='#33353b';rrect(sx0,sy0-4,bw,6,3);ctx.fill();ctx.fillStyle=v>P.vmax*3.6*0.9?'#ff8a3a':'#ffc21a';rrect(sx0,sy0-4,bw*Math.min(1,v/(P.vmax*3.6*1.05)),6,3);ctx.fill();
   if(game.race&&game.mode==='play'){for(let k=0;k<3;k++){ctx.fillStyle=game.cp>k?'#5fd36a':'#44464d';ctx.beginPath();ctx.arc(sx0+bw-28+k*12,sy0-30,4,0,TAU);ctx.fill()}
     if(r.offTrack&&Math.floor(performance.now()/200)%2)text('OFF TRACK — sand slows you',arena.x+arena.w/2,arena.y+arena.h*0.33,Math.min(18,W*0.04),'#ffb020','center')}}
  const hn=hints();
  if(hn&&hn.fallen)text(hn.onSide?'ON ITS SIDE: turn torso to the ground, then CANNON (kick) + PUNCH':'ON ITS END: arms to the ground + rock the treads',arena.x+arena.w/2,arena.y+arena.h-24,Math.min(16,W*0.036),'#ffb020','center');
  else if(hn&&Math.floor(performance.now()/150)%2)text('⚠ TIPPING — RECOVER!',arena.x+arena.w/2,arena.y+arena.h-24,Math.min(22,W*0.05),'#ff4f4f','center');
  if(r.state==='down'||r.state==='up')text(r.state==='down'?'SELF-RIGHTING IN '+Math.ceil(r.st):'RIGHTING…',arena.x+arena.w/2,arena.y+arena.h-24,16,'#ffb020','center');
  if(banner.t>0){ctx.globalAlpha=Math.min(1,banner.t*2);text(banner.txt,arena.x+arena.w/2,arena.y+arena.h*0.2,Math.min(36,W*0.08),'#fff','center');ctx.globalAlpha=1}
}
// cut-away of the robot: where the mass sits, where the centre of mass is, and where its load line meets the ground
function drawMassView(x0,y0,w,h,r,side){
  const half=side?P.l:P.w,ang=side?r.pitch:r.roll,sg=ang>=0?1:-1,piv=sg*half,A=arms(r);
  const fx=Math.cos(r.th),fy=Math.sin(r.th),sx=-fy,sy=fx,pr=(X,Y)=>side?X*fx+Y*fy:X*sx+Y*sy;
  const sc=Math.min(w/8.4,(h-12)/5.4),ox=x0+w/2,oy=y0+h-5,c=Math.cos(ang),sn=Math.sin(ang);
  const T=(u,z)=>[ox+(piv+(u-piv)*c+z*sn)*sc,oy-(-(u-piv)*sn+z*c)*sc];
  const poly=(pts,fill)=>{ctx.beginPath();pts.forEach(([u,z],i)=>{const [X,Y]=T(u,z);i?ctx.lineTo(X,Y):ctx.moveTo(X,Y)});ctx.closePath();ctx.fillStyle=fill;ctx.fill()};
  const box=(u0,u1,z0,z1,fill)=>poly([[u0,z0],[u1,z0],[u1,z1],[u0,z1]],fill);
  ctx.save();ctx.beginPath();ctx.rect(x0,y0,w,h);ctx.clip();
  ctx.strokeStyle='#5a5c63';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x0,oy);ctx.lineTo(x0+w,oy);ctx.stroke();
  if(side)box(-P.l,P.l,0,1.1,'#3b3d44');else for(const b of[-1,1])box(b*P.w-0.48,b*P.w+0.48,0,1.1,'#3b3d44');
  box(side?-2:-1.15,side?2:1.15,1.1,2.1,'#8a6a12');
  let tmin=9,tmax=-9;for(let k=0;k<6;k++){const an=r.psi+k*Math.PI/3+Math.PI/6,v=pr(Math.cos(an)*1.65,Math.sin(an)*1.65);tmin=Math.min(tmin,v);tmax=Math.max(tmax,v)}
  box(tmin,tmax,2.1,3.6,'#b88a10');
  for(const a of A){const [X1,Y1]=T(pr(a.sx,a.sy),a.sz||P.shoulderH),[X2,Y2]=T(pr(a.fx,a.fy),a.fz);
    ctx.strokeStyle='#d99a00';ctx.lineWidth=Math.max(2,0.55*sc);ctx.lineCap='round';ctx.beginPath();ctx.moveTo(X1,Y1);ctx.lineTo(X2,Y2);ctx.stroke();
    ctx.fillStyle='#2b2d33';ctx.beginPath();ctx.arc(X2,Y2,0.6*sc,0,TAU);ctx.fill()}
  // masses: disc area proportional to tonnes
  const ms=[[0,P.zCh,P.mCh/1000],[0,P.zTorso,P.mTorso/1000]];for(const a of A)ms.push([pr(a.cx,a.cy),a.mz,(a.m||4000)/1000]);
  for(const [u,z,t] of ms){const [X,Y]=T(u,z),rad=Math.sqrt(t)*0.17*sc;ctx.fillStyle='rgba(255,255,255,0.22)';ctx.beginPath();ctx.arc(X,Y,rad,0,TAU);ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.55)';ctx.lineWidth=1;ctx.stroke();if(rad>6)text((Math.round(t*10)/10)+'t',X,Y,Math.min(10,rad*0.9),'#fff','center',700)}
  // support base and the load line through the centre of mass
  const [b0x]=T(-half,0),[b1x]=T(half,0);const cu=side?r.cF:r.cS,av=side?r.aF:r.aS,[CX,CY]=T(cu,r.hC);
  const hitX=CX+av*((oy-CY)/sc)/G*sc,inside=ang===0&&hitX>=Math.min(b0x,b1x)&&hitX<=Math.max(b0x,b1x);
  const margin=ang===0?Math.min(Math.abs(hitX-b0x),Math.abs(hitX-b1x))/Math.abs(b1x-b0x):0;
  const col=!inside?'#ff4f4f':margin<0.18?'#ffb020':'#5fd36a';
  ctx.strokeStyle=ang===0?'#5fd36a':'#ff4f4f';ctx.lineWidth=3;ctx.beginPath();if(ang===0){ctx.moveTo(b0x,oy);ctx.lineTo(b1x,oy)}else{const [px]=T(piv,0);ctx.arc(px,oy,3,0,TAU)}ctx.stroke();
  ctx.setLineDash([4,3]);ctx.strokeStyle=col;ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(CX,CY);ctx.lineTo(hitX,oy);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle=col;ctx.beginPath();ctx.arc(hitX,oy,3.5,0,TAU);ctx.fill();
  ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(CX,CY,5,0,TAU);ctx.moveTo(CX-8,CY);ctx.lineTo(CX+8,CY);ctx.moveTo(CX,CY-8);ctx.lineTo(CX,CY+8);ctx.stroke();
  ctx.restore();
  text(side?'SIDE':'REAR',x0+4,y0+8,10,'#999','left',700);
}
function drawMassPanel(x,y,w,vh,r){
  ctx.fillStyle='rgba(18,19,22,0.85)';rrect(x-6,y-4,w+12,vh*2+38,8);ctx.fill();
  text('MASS · '+(Math.round(P.M/100)/10)+' t · CoM '+r.hC.toFixed(2)+' m up',x+w/2,y+8,10,'#ccc','center',700);
  drawMassView(x,y+16,w,vh,r,false);drawMassView(x,y+20+vh,w,vh,r,true);
}
function drawPanels(){
  ctx.setTransform(dpr,0,0,dpr,0,0);
  const names={drive:[R&&R.type==='biped'?'P1 · LEGS':'P1 · TREADS','WASD'],torso:['P2 · TORSO','← →'],arms:['P3 · ARMS','IJKL · U cannon · O punch · P gun']};
  const hn=hints(),blink=Math.floor(performance.now()/180)%2;
  const hintTxt=hn?{drive:hn.drive,torso:hn.torso,arms:hn.arms}:null;
  for(const p of panels){
    const c=COL[p.k];
    ctx.fillStyle=hn&&blink?'#2a1618':'#17181c';ctx.fillRect(p.x,p.y,p.w,p.h);
    ctx.fillStyle=c;ctx.fillRect(p.x,p.y,p.w,3);if(p.x>0){ctx.fillStyle='#000';ctx.fillRect(p.x,p.y,2,p.h)}
    text(names[p.k][0],p.x+p.w/2,p.y+16,Math.min(14,p.w*0.1),c,'center');
    if(hintTxt)text(hintTxt[p.k],p.x+p.w/2,p.y+34,Math.min(13,p.w*0.085),'#ff6b6b','center');
    if(!touchUsed)text(names[p.k][1],p.x+p.w/2,p.y+p.h-9,Math.min(11,p.w*0.06),'#777','center',500);
  }
  const r=R;
  const j=ctl.drive;
  ctx.fillStyle='#22242a';ctx.beginPath();ctx.arc(j.cx,j.cy,j.r,0,TAU);ctx.fill();
  ctx.strokeStyle='#3a3c44';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(j.cx,j.cy-j.r);ctx.lineTo(j.cx,j.cy+j.r);ctx.moveTo(j.cx-j.r,j.cy);ctx.lineTo(j.cx+j.r,j.cy);ctx.stroke();
  if(hn&&hn.stick){const a=Math.atan2(hn.stick.y,hn.stick.x),c=Math.cos(a),n=Math.sin(a);ctx.fillStyle='rgba(255,79,79,0.6)';ctx.beginPath();ctx.moveTo(j.cx+c*j.r,j.cy+n*j.r);ctx.lineTo(j.cx+c*j.r*0.68-n*j.r*0.25,j.cy+n*j.r*0.68+c*j.r*0.25);ctx.lineTo(j.cx+c*j.r*0.68+n*j.r*0.25,j.cy+n*j.r*0.68-c*j.r*0.25);ctx.fill()}
  else if(hn&&hn.drive.includes('TURN')){const d=hn.drive.includes('RIGHT')?1:-1;ctx.fillStyle='rgba(255,79,79,0.5)';ctx.beginPath();ctx.moveTo(j.cx+d*j.r*1.0,j.cy);ctx.lineTo(j.cx+d*j.r*0.7,j.cy-j.r*0.25);ctx.lineTo(j.cx+d*j.r*0.7,j.cy+j.r*0.25);ctx.fill()}
  ctx.fillStyle=COL.drive;ctx.beginPath();ctx.arc(j.cx+input.S*j.r*0.8,j.cy-input.T*j.r*0.8,j.r*0.32,0,TAU);ctx.fill();
  if(r&&r.type!=='biped'){for(const [i,v] of [[0,r.FL],[1,r.FR]]){const bx=i?j.cx+j.r+8:j.cx-j.r-14,bh=j.r*1.6;
      if(bx<j.panel.x+2||bx+6>j.panel.x+j.panel.w-2)continue;
      ctx.fillStyle='#2a2c32';ctx.fillRect(bx,j.cy-bh/2,6,bh);ctx.fillStyle=COL.drive;const hh=clamp(v,-1,1)*bh/2;ctx.fillRect(bx,j.cy-Math.max(0,hh),6,Math.abs(hh))}
    if(r.slip>1.5)text('SLIDING',j.cx,j.cy+j.r+9,11,'#ff4f4f','center');
    // torso twist: the slew motor's reaction torque on the hull (green = helping your steer, red = fighting it)
    {const tw=clamp((r.twist||0)/P.tauT,-1,1),bw=Math.min(j.r*1.6,j.panel.w-70),bx=j.cx-bw/2+14,by=j.panel.y+j.panel.h-(touchUsed?16:28);
      const steer=input.S,col=Math.abs(steer)<0.1||Math.abs(tw)<0.05?'#8aa':(tw*steer>0?'#5fd36a':'#ff6b6b');
      text('TWIST',bx-6,by+3,9,'#888','right',700);ctx.fillStyle='#2a2c32';rrect(bx,by,bw,6,3);ctx.fill();ctx.fillStyle='#555';ctx.fillRect(bx+bw/2-1,by-2,2,10);
      ctx.fillStyle=col;const w2=bw/2*Math.abs(tw);ctx.fillRect(tw>0?bx+bw/2:bx+bw/2-w2,by,w2,6)}}
  // torso dial: hull-relative, up = front of the tank. The hull turning drags the torso with it.
  const d=ctl.torso,da=a=>a-Math.PI/2;
  ctx.fillStyle='#22242a';ctx.beginPath();ctx.arc(d.cx,d.cy,d.r,0,TAU);ctx.fill();
  ctx.strokeStyle='#3a3c44';ctx.lineWidth=2;for(let k=0;k<12;k++){const a=k/12*TAU;ctx.beginPath();ctx.moveTo(d.cx+Math.cos(a)*d.r*0.85,d.cy+Math.sin(a)*d.r*0.85);ctx.lineTo(d.cx+Math.cos(a)*d.r,d.cy+Math.sin(a)*d.r);ctx.stroke()}
  ctx.fillStyle='rgba(255,194,26,0.28)';rrect(d.cx-d.r*0.26,d.cy-d.r*0.36,d.r*0.52,d.r*0.72,4);ctx.fill();
  ctx.fillStyle='rgba(255,194,26,0.7)';ctx.beginPath();ctx.moveTo(d.cx,d.cy-d.r*0.5);ctx.lineTo(d.cx-d.r*0.12,d.cy-d.r*0.36);ctx.lineTo(d.cx+d.r*0.12,d.cy-d.r*0.36);ctx.fill();
  if(r){
    if(hn&&hn.relUp!=null){const a=da(hn.relUp);ctx.fillStyle='rgba(255,79,79,0.6)';ctx.beginPath();ctx.arc(d.cx,d.cy,d.r,a-0.35,a+0.35);ctx.lineTo(d.cx,d.cy);ctx.fill()}
    const rel=wrap(r.psi-r.th);
    ctx.strokeStyle=COL.torso;ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(d.cx,d.cy);ctx.lineTo(d.cx+Math.cos(da(rel))*d.r*0.8,d.cy+Math.sin(da(rel))*d.r*0.8);ctx.stroke();
    const ar=da(rel+r.aim*0.6);ctx.strokeStyle=COL.arms;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(d.cx+Math.cos(ar)*d.r*0.55,d.cy+Math.sin(ar)*d.r*0.55);ctx.lineTo(d.cx+Math.cos(ar)*d.r*0.98,d.cy+Math.sin(ar)*d.r*0.98);ctx.stroke()}
  ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.arc(d.cx+Math.cos(da(input.psiT))*d.r*0.92,d.cy+Math.sin(da(input.psiT))*d.r*0.92,5,0,TAU);ctx.stroke();
  // arms pad
  const pd=ctl.pad;
  ctx.fillStyle='#22242a';rrect(pd.x,pd.y,pd.s,pd.s,8);ctx.fill();
  ctx.fillStyle='rgba(255,79,163,0.1)';ctx.fillRect(pd.x,pd.y,pd.s,pd.s*0.55);
  text('RAISED',pd.x+pd.s/2,pd.y+9,Math.min(10,pd.s*0.1),'#996','center',500);
  text('LOWERED',pd.x+pd.s/2,pd.y+pd.s-9,Math.min(10,pd.s*0.1),'#666','center',500);
  if(r){ctx.fillStyle='rgba(255,79,163,0.4)';ctx.beginPath();ctx.arc(pd.x+(r.aim+1)/2*pd.s,pd.y+(1-r.e)*pd.s,7,0,TAU);ctx.fill()}
  ctx.strokeStyle=COL.arms;ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(pd.x+(input.aimT+1)/2*pd.s,pd.y+(1-input.raiseT)*pd.s,9,0,TAU);ctx.stroke();
  for(const k of ['pl','pr','fire']){const b=ctl[k],on=held[k]>0||(k==='fire'&&input.fire);
    let dis=false;if(r&&k==='fire')dis=r.lock||r.e<0.45;if(r&&k==='pr')dis=r.punch[1].cd>0;if(r&&k==='pl')dis=r.ccd>0;
    ctx.fillStyle=on?COL.arms:dis?'#2a2b30':'#3a2232';rrect(b.x,b.y,b.w,b.h,8);ctx.fill();
    if(k==='fire'&&r){ctx.fillStyle=r.lock?'rgba(255,79,79,0.5)':'rgba(255,176,32,0.35)';rrect(b.x,b.y,b.w*Math.min(1,r.heat),b.h,8);ctx.fill()}
    text(b.label,b.x+b.w/2,b.y+b.h/2,Math.min(14,b.w*0.13,b.h*0.42),dis?'#777':'#fff','center')}
}
function pill(r,label,on,col){ctx.fillStyle=on?col:'#24262c';rrect(r.x,r.y,r.w,r.h,r.h/2);ctx.fill();ctx.strokeStyle=on?col:'#4a4c55';ctx.lineWidth=2;ctx.stroke();
  text(label,r.x+r.w/2,r.y+r.h/2,Math.min(16,r.h*0.4),on?'#16171a':'#ddd','center')}
function drawOverlay(){
  ovl={};if(game.mode==='play')return;
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle='rgba(12,13,16,0.8)';ctx.fillRect(arena.x,arena.y,arena.w,arena.h);
  const cx=arena.x+arena.w/2,s=Math.min(1,arena.w/560),v=Math.min(1,arena.h/480),fs=Math.max(11,13*s);
  const bw=Math.min(170,(arena.w-48)/2),bh=Math.max(38,44*v);
  let y=arena.y+Math.max(26,arena.h*0.09);
  if(game.mode==='title'){
    text('MECH CREW 3D',cx,y,40*s+8,COL.mech,'center');y+=30*v+10;
    text('Three pilots. One giant robot. Real physics.',cx,y,14*s+3,'#ddd','center',500);y+=26*v+8;
    {const b3=Math.min(150,(arena.w-40)/3);ovl.arena={x:cx-b3*1.5-6,y,w:b3,h:bh};ovl.sandbox={x:cx-b3/2,y,w:b3,h:bh};ovl.race={x:cx+b3/2+6,y,w:b3,h:bh};
    pill(ovl.arena,'ARENA',game.sel==='arena','#ffc21a');pill(ovl.sandbox,'SANDBOX',game.sel==='sandbox','#5fd36a');pill(ovl.race,'RACE',game.sel==='race','#ff8a3a')}
    y+=bh+16*v+4;
    text(arena.w<520?'Torso rides the hull: turning swings the aim.':'The torso rides on the hull: when the driver turns, the gunner\'s aim turns too.',cx,y,fs,'#8fdcff','center',500);y+=18*v+6;
    text(game.sel==='arena'?'Arena: survive waves of randomised drones and rammers.':game.sel==='race'?(arena.w<520?'Race: hills, bumps, loose blocks. Lap times.':'Race: hilly circuit with bumps and loose blocks. Set a lap time.'):'Sandbox: no enemies, no damage. Practice dummies respawn.',cx,y,fs,game.sel==='arena'?'#ffd560':game.sel==='race'?'#ffb07a':'#8fe39a','center',500);
    y+=22*v+8;
    text(arena.w<520?'Fallen? Aim arms at the ground and punch.':'Fallen? It won\'t get up alone: aim the arms at the ground and punch.',cx,y,fs,'#ff8a8a','center',500);y+=22*v+12;
    const gw=Math.min(240,arena.w-48);ovl.go={x:cx-gw/2,y,w:gw,h:bh+4};
    pill(ovl.go,'DEPLOY ▸',true,'#ffffff');
    if(!touchUsed&&!matchMedia('(pointer:coarse)').matches)text('1 / 2 / 3 map · Enter deploy · Esc menu',cx,y+bh+20,11,'#888','center',500);
  }else{
    text('MECH DOWN',cx,y+10,40*s+8,'#ff4f4f','center');y+=50*v+16;
    text('Score '+game.score+'   ·   Wave '+game.wave,cx,y,18*s+4,'#fff','center',500);y+=28*v+8;
    text('Topples '+game.topples+'  ·  Righted '+(game.rights||0)+'  ·  Best '+game.best,cx,y,14*s+3,'#bbb','center',500);y+=40*v+12;
    ovl.go={x:cx-bw-6,y,w:bw,h:bh};ovl.menu={x:cx+6,y,w:bw,h:bh};
    pill(ovl.go,'REDEPLOY',true,'#ffc21a');pill(ovl.menu,'MENU',false,'#fff');
  }
}


// ---------- tuning panel ----------
const tuneEl=(!HEADLESS&&document.getElementById("tune"))||{hidden:true,style:{}};
const SLIDERS=[['Weights',null],
  ['mCh','Hull + treads',3,25,0.5,'t'],['mTorso','Torso + reactor',2,24,0.5,'t'],['mCan','Shoulder cannon (left)',0.5,10,0.5,'t'],['mArm','Right arm',0.5,10,0.5,'t'],
  ['Drive',null],['vmax','Top speed',10,90,1,'km/h'],['power','Acceleration (engine power)',80,2000,20,'kW'],['brake','Brakes',2,9,0.1,'m/s²'],
  ['Torso',null],['tau','Torso twist motor',40,700,10,'kN·m']];
function tuneInfo(){
  const el=document.getElementById('tInfo');if(!el||tuneEl.hidden||!R)return;
  const r=R,save={e:r.e,psi:r.psi,aim:r.aim};r.psi=r.th;r.aim=0;
  const calc=e=>{r.e=e;const A=arms(r),h=comHeight(A),fx=Math.cos(r.th),fy=Math.sin(r.th),cF=(P.mCan*(A[0].cx*fx+A[0].cy*fy)+P.mArm*(A[1].cx*fx+A[1].cy*fy))/P.M;
    return {h,brake:G*(P.l-cF)/h,side:G*P.w/h}};
  const lo=calc(0),hi=calc(1);Object.assign(r,save);
  // 0 → 90% top speed with the power limit (quick numeric estimate on flat ground)
  let v=0,t=0;const vt=P.vmax*0.9;while(v<vt&&t<120){const F=Math.min(2*P.Fmot,2*P.Pmax/Math.max(1,v),P.muLong*P.M*G);v+=F/P.M*0.02;t+=0.02}
  const flag=x=>x<TUNE.brake?' <b style="color:#ff6b6b">tips when braking hard</b>':x<TUNE.brake*1.15?' <b style="color:#ffb020">at risk</b>':'';
  el.innerHTML=`Total <b>${(P.M/1000).toFixed(1)} t</b> · CoM <b>${lo.h.toFixed(2)}–${hi.h.toFixed(2)} m</b> up (arm down–raised)<br>
  0→${Math.round(vt*3.6)} km/h: <b>${t>=120?'never':t.toFixed(1)+' s'}</b> · braking at <b>${TUNE.brake.toFixed(1)} m/s²</b><br>
  Nose-over limit: arm down <b>${lo.brake.toFixed(1)}</b>, raised <b>${hi.brake.toFixed(1)} m/s²</b>${flag(hi.brake)}<br>
  Sideways limit (cornering): <b>${hi.side.toFixed(1)}–${lo.side.toFixed(1)} m/s²</b> · grip ${(P.muLat*G).toFixed(1)} m/s²<br>
  <span style="color:#888">Limits are static; the wobbling top and bumps eat into them.</span>`;
}
function buildTune(){
  const rows=document.getElementById('tRows');if(!rows)return;rows.innerHTML='';
  for(const [k,label,mn,mx,st,u] of SLIDERS){
    if(label===null){const h=document.createElement('h4');h.textContent=k;rows.appendChild(h);continue}
    const d=document.createElement('label');d.className='row';
    const sp=document.createElement('span');sp.textContent=label;const o=document.createElement('output');
    const inp=document.createElement('input');Object.assign(inp,{type:'range',min:mn,max:mx,step:st,value:TUNE[k]});inp.id='t_'+k;
    const show=()=>{o.textContent=(+TUNE[k]).toFixed(st<1?1:0)+' '+u};show();
    inp.addEventListener('input',()=>{TUNE[k]=+inp.value;show();applyTune();try{localStorage.setItem('mechcrew3d_tune',JSON.stringify(TUNE))}catch(_){}tuneInfo()});
    d.append(sp,o,inp);rows.appendChild(d)}
  tuneInfo();
}
function placeTune(){if(!tuneEl.style)return;const w=Math.min(330,W-16);Object.assign(tuneEl.style,{left:'8px',top:(arena.y+8)+'px',width:w+'px',maxHeight:(arena.h-16)+'px'})}
function toggleTune(force){tuneEl.hidden=force!=null?!force:!tuneEl.hidden;if(!tuneEl.hidden){placeTune();buildTune()}}
if(!HEADLESS){document.getElementById('tClose').onclick=()=>toggleTune(false);
  document.getElementById('tReset').onclick=()=>{TUNE=Object.assign({},TUNE_DEF);applyTune();try{localStorage.removeItem('mechcrew3d_tune')}catch(_){}buildTune()};
  addEventListener('keydown',e=>{if(e.code==='KeyT'&&game.mode==='play'&&game.sandbox)toggleTune()})}
if(!HEADLESS)setInterval(tuneInfo,500);
// ---------- loop ----------
let last=performance.now(),acc=0;const DT=1/120;
function frame(now){
  const ft=Math.min(0.05,(now-last)/1000);last=now;acc+=ft;
  while(acc>=DT){step(DT);updateEnemies(DT);updateShots(DT);acc-=DT}
  shake=Math.max(0,shake-ft*3);banner.t-=ft;
  document.body.classList.toggle('playing',game.mode==='play'); // ← Back link only on the menu / game-over screens
  render3D(ft);
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
  drawHUD();drawPanels();drawOverlay();
  requestAnimationFrame(frame);
}
if(!HEADLESS)init3D();
addEventListener('resize',()=>{layout();if(!tuneEl.hidden)placeTune()});
setMap(game.sel==='race'?'race':'arena');layout();R=newRobot(game.robot);game.mode='title';
if(!HEADLESS)requestAnimationFrame(frame);
})();
