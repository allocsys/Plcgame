// Storage can be blocked, full or hold corrupt data: fall back to memory / defaults instead of crashing at load.
const mem=new Map(),MEM=new Proxy({getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k)},{get:(t,k)=>k in t?t[k]:mem.get(k),set:(t,k,v)=>(mem.set(k,String(v)),true)});
const $=s=>document.querySelector(s),LS=(()=>{try{localStorage.getItem("pcl");return localStorage}catch{return MEM}})();
const G=["FFHHHC","FRRMHH","WRVRFF","WWRFTH","WFFMFH","WWFFCH"];
const T={V:["🏘","Oakhollow Village"],R:["🛤","the Old Road"],F:["🌲","the Whispering Wood"],H:["⛰","the Windy Hills"],M:["🏚","the Sunken Ruins"],C:["🕳","the Bone Cave"],W:["🌊","the Black Lake"],T:["🗼","the Hollow Tower"]};
const DEF={anthropic:"auto",openai:"auto",gemini:"auto"};
const ROLES={
 narrator:"ROLE: NARRATOR. Vivid, atmospheric second-person prose.",
 director:"ROLE: DIRECTOR. Steer pacing, add twists, complications and foreshadowing; keep stakes rising.",
 companion:"ROLE: COMPANION. Also voice Fen, a witty, loyal ally travelling with the player; Fen reacts and offers opinions in dialogue.",
 advisor:"ROLE: ADVISOR. Keep narration brief, then give out-of-character tactical advice about risks and opportunities."};
const load=k=>{try{return JSON.parse(LS[k])}catch{return null}};
const okSave=s=>s&&typeof s=="object"&&Number.isFinite(s.hp)&&Number.isFinite(s.max)&&s.max>0&&s.st&&typeof s.st=="object"&&[s.inv,s.seen,s.h,s.log].every(Array.isArray)&&G[s.y]?.[s.x]!==undefined;
const tidy=s=>{s.log=s.log.filter(e=>Array.isArray(e)&&typeof e[0]=="string"&&typeof e[1]=="string");s.choices=Array.isArray(s.choices)?s.choices:[];if(!ROLES[s.role])s.role="narrator";s.mem=Engine.cleanMemory(s.mem);s.time=Number.isInteger(s.time)&&s.time>=0?s.time:0;s.camps=[...new Set(Array.isArray(s.camps)?s.camps:[])].filter(k=>/^\d,\d$/.test(k)&&G[+k[2]]?.[+k[0]]&&G[+k[2]][+k[0]]!="V").slice(0,Engine.MAX_CAMPS);s.won=!!s.won;s.over=!!s.over||s.won;s.fight=s.over?null:Engine.cleanFight(s.fight);Engine.cleanGear(s);Engine.cleanProgress(s);Engine.cleanFen(s);Engine.cleanScenario(s);Engine.cleanHero(s);Engine.cleanRep(s);return s};
let cfg=load("pclCfg"),busy=false,S=load("pclSave");
if(!cfg||typeof cfg!="object"||!DEF[cfg.prov])cfg={prov:"anthropic"};
S=okSave(S)?tidy(S):fresh();
let pend=false; // a travel move is in flight: do not persist it until the AI has answered
const persist=()=>{if(pend)return;try{LS.pclSave=JSON.stringify(S)}catch{}};
function fresh(scn,cls,name){const h=Engine.makeHero(cls,name),s={scn:Engine.scenario(scn).id,cls:h.cls,name:h.name,hp:h.hp,max:h.max,st:h.st,inv:h.inv,x:2,y:2,seen:[],h:[],role:"narrator",log:[],choices:[],over:false,won:false,mem:Engine.emptyMem(),time:0,camps:[],fight:null,xp:0,lvl:1,pts:0,eq:h.eq,lit:0,fen:Engine.freshFen(),rep:Engine.freshRep(),repAt:{}};reveal(s);return s}
function reveal(s){for(let i=-1;i<2;i++)for(let j=-1;j<2;j++){const k=(s.x+i)+","+(s.y+j);if(!s.seen.includes(k))s.seen.push(k)}}
const stateLine=()=>`[STATE hero ${Engine.heroText(S)}; hp ${S.hp}/${S.max}; level ${S.lvl}; ${Object.keys(S.st).map(k=>k+" +"+Engine.statBonus(S,k)).join(", ")}; items: ${S.inv.join(", ")||"none"}${Object.values(S.eq).filter(Boolean).length?" (equipped: "+Object.values(S.eq).filter(Boolean).join(", ")+")":""}; companion Fen: ${Engine.fenStatus(S)}; ${Engine.repText(S)}; location: ${T[G[S.y][S.x]][1]}; time: day ${Engine.dayNum(S.time)}, ${Engine.isNight(S.time)?"night":"daylight"}${Engine.lit(S)?", torch lit":""}${S.fight?"; in combat with "+S.fight.name:""}]`;
const SYS=()=>`You run "The Hollow Crown", a dark-fantasy RPG. The player must cross the land and reach the Hollow Tower to recover the lost crown. The game ENGINE owns all numbers, the map and the dice: never invent rolls, never move the player, never contradict the STATE line. For risky actions, request a check instead of deciding the result.
Reply with ONLY JSON: {"narration":"2-3 short paragraphs, max 110 words","check":null or {"stat":"STR|DEX|WIS|CHA","tier":"trivial|easy|moderate|hard|deadly","stakes":"harm|loot|heal|none","success":"1 sentence","fail":"1 sentence","item":"optional short item name when stakes is loot"},"choices":["3 short next actions"],"encounter":null or {"name":"enemy, max 3 words","tier":"trivial|easy|moderate|hard|deadly"}}
Optional memory fields, to keep the story consistent over a long game: "bible" (ONLY when no STORY BIBLE is given below: 2-3 sentences setting this playthrough's scenario (follow the SCENARIO line), tone, a hook and 3 named NPCs with goals; the Hollow Tower and the crown stay the goal), "memory": {"npcs":[{"name","note"}],"facts":["short fact"]} (ONLY new or changed NPCs and plot facts worth remembering, max 3 each). Obey the memory below and never contradict it. If the user message contains [SUMMARIZE], also add "summary": at most 110 words that replace EARLIER EVENTS and fold in the 2 oldest exchanges of the history shown.
Optional "standing": {"faction":"folk|wardens|court","shift":1 or -1} ONLY when the player's deed this turn clearly helps (1) or harms (-1) that faction (folk = Oakhollow villagers and road travellers, wardens = the Crown Wardens, court = the Hollow Court around the tower). The engine decides whether it counts, so never write standing numbers or promise changes. The STATE line shows each faction's standing: let members of that faction treat the player accordingly.
Use "encounter" only when a hostile creature or person forces a fight: the engine then runs the combat itself (HP, attacks, defence, fleeing). Narrate only the confrontation, keep "check" null and never write combat results. When the message has [ENGINE: event: ...], narrate that event happening as part of the arrival, keep "check" and "encounter" null and never write its result: the engine applies it. Later turns may show [ENGINE: combat ...] with the outcome: continue the story from it. The STATE line names the player's hero: address the player by that name and keep the class in mind. The STATE line gives companion Fen's status: with you he speaks and acts as the player's ally, down means wounded and silent, lost means dead and gone. Keep him consistent with it and never write his HP, wounds or death yourself: the engine decides.
Use "check" whenever the outcome is uncertain or risky: the engine then sets the DC, rolls the dice and applies any damage, healing or loot itself. Night makes checks harder: when the STATE line says night, describe darkness and danger. Never write numbers for DC, damage, healing or HP, and never say in "narration" that the player gained or lost HP or items: narrate the attempt only. The "success" and "fail" sentences describe the result and are shown after the roll.
${Engine.scenarioText(S.scn)}
${ROLES[S.role]}
${Engine.memoryText(S.mem)||"(no memory yet)"}`;

// AI calls go through the shared router (router.js): model choice, rotation and cooldowns live there.
const R=Router.create({store:LS});
const ai=(sys,msgs)=>R.route(cfg.prov,sys,msgs,cfg.model,cfg.key);

// 3D scene (scene.js, a module that loads after this file). If WebGL or the module fails, the 2D emoji map stays.
let sc=null;
function initScene(){
 if(sc)return;const box=$("#scene");box.hidden=false;
 try{sc=window.HollowScene?.create(box,{grid:G,state:{seen:S.seen,x:S.x,y:S.y,camps:S.camps,night:Engine.dark(S)},onLost:dropScene})||null}catch{sc=null}
 if(sc)$("#map").hidden=true;else box.hidden=true;
 if(sc&&document.body.classList.contains("mapoff"))sc.setActive?.(false)}
function dropScene(){if(sc){sc.dispose();sc=null}$("#scene").hidden=true;$("#map").hidden=false;ui()}
addEventListener("hollowscene-ready",initScene);if(window.HollowScene)initScene();
const REDUCE=matchMedia("(prefers-reduced-motion: reduce)");
function roll(e,final){ // d20 tumble; the live region already announced the final text, so hide the animation from screen readers
 if(!e||REDUCE.matches)return;e.setAttribute("aria-hidden","true");e.classList.add("rolling");let n=0;
 const id=setInterval(()=>{e.textContent="d20 ... "+(1+Math.floor(Math.random()*20));
  if(++n>=10){clearInterval(id);e.textContent=final;e.classList.remove("rolling");e.classList.add("land");e.removeAttribute("aria-hidden")}},60)}

const toEnd=()=>{const s=$("#story");s.scrollTop=s.scrollHeight};
function mk([c,t]){const e=document.createElement(c.startsWith("dice")?"div":"p");e.className=c;e.textContent=t;return e}
function add(c,t){if(!t)return;S.log.push([c,t]);Sfx.play(Sfx.kindFor(c,t));const e=mk([c,t]);e.classList.add("fresh");$("#log").append(e);toEnd();persist();return e}
function apply(r){
 add("n",r.text);const fx=Engine.apply(S,r);
 if(fx.added)add("dice ok","+ "+fx.added);else if(fx.blocked)add("dice",fx.blocked);
 if(fx.hp)add("dice "+(fx.hp<0?"no":"ok"),(fx.hp>0?"+":"")+fx.hp+" HP");
 if(S.hp<=0){S.over=true;add("err","You have fallen. Open settings to start a new game.")}
 return fx}
function award(n){const g=Engine.gainXp(S,n);if(!g.xp)return g;add("dice ok","+"+g.xp+" XP");if(g.levels)add("dice ok","\u2B06 Level "+S.lvl+"! +"+g.levels+" stat point"+(g.levels>1?"s":"")+", max HP +"+g.levels*Engine.LVL_HP);return g}
function useIt(n){if(busy||S.over||S.fight)return;const m=Engine.useItem(S,n);if(m.msg)add(m.ok?"dice ok":"err",m.msg);ui()}
function raise(k){if(busy||!Engine.spend(S,k))return;add("dice ok",k+" is now +"+S.st[k]);ui()}
async function send(t,mv){
 if(busy||S.over||S.fight)return;
 if(!cfg.key)return openCfg();
 const prev=mv&&{x:S.x,y:S.y,seen:[...S.seen],time:S.time},mark=S.log.length;
 if(mv){S.x=mv.x;S.y=mv.y;S.time++;reveal(S);pend=true}
 const win=!!mv&&G[mv.y][mv.x]=="T",ev=mv&&!win?Engine.rollEvent(G[mv.y][mv.x],Engine.dark(S)):null;
 busy=true;ui();add("you","> "+t);
 const sumReq=S.h.length>=20,user=stateLine()+"\nPLAYER: "+t+(sumReq?"\n[SUMMARIZE]":"")+(ev?"\n[ENGINE: event: "+Engine.eventHint(ev)+"]":"")+(win?"\n[ENGINE: the player reaches the Hollow Tower and recovers the lost crown. The game ends here: narrate the ending, with check null and choices [].]":"");
 try{
  const raw=await ai(SYS(),[...S.h.slice(-10),{role:"user",content:user}]);
  const a=Engine.sanitize(JSON.parse(raw.slice(raw.indexOf("{"),raw.lastIndexOf("}")+1)));
  add("n",a.narration);let r=null,note="";
  if(a.check&&!win&&!ev){
   const rm=Engine.repMod(S,G[S.y][S.x]);r=Engine.resolve(a.check,S,{code:G[S.y][S.x],night:Engine.dark(S),rep:rm});
   const line=`${r.stat} check (${r.tier}${Engine.dark(S)?", night":""}${rm?", "+(rm<0?"favoured":"disfavoured"):""}): d20 ${r.d} + ${r.bonus}${r.fen?" (with Fen)":""} = ${r.total} vs DC ${r.dc} (${Math.round(r.odds*100)}%) - ${r.crit?"critical ":""}${r.ok?"success":"failure"}`;
   roll(add("dice "+(r.ok?"ok":"no"),line),line);
   const fx=apply(r);award(Engine.checkXp(r));note=" [ENGINE: "+(r.ok?"success":"failure")+(r.crit?" (critical)":"")+"; HP change "+fx.hp+(fx.added?"; gained "+fx.added:"")+"]"}
  if(ev){const e=Engine.applyEvent(S,ev,{code:G[S.y][S.x]});if(e){add(e.cls,e.text);note=e.note}}
  else if(a.encounter&&!win&&!r&&Engine.startFight(S,a.encounter)){const f=S.fight;add("dice no","\u2694 "+f.name+" ("+f.tier+") attacks! "+f.hp+" HP");note=" [ENGINE: combat with "+f.name+" begins]"}
  const sd=a.standing&&!win?Engine.shiftRep(S,a.standing):null;if(sd){add("dice "+(sd.up?"ok":"no"),"Standing: "+sd.name+" - "+sd.label);note+=" [ENGINE: standing with "+sd.name+" is now "+sd.label+"]"}
  Engine.mergeMemory(S.mem,{bible:a.bible,...a.memory,summary:sumReq?a.summary:""});
  S.h.push({role:"user",content:user.replace("\n[SUMMARIZE]","")},{role:"assistant",content:a.narration+(r?" "+r.text:"")+note});
  if(sumReq&&a.summary)S.h=S.h.slice(-8);else if(S.h.length>60)S.h=S.h.slice(-40);
  S.choices=win?[]:a.choices;
  if(win&&Engine.arrive(S,"T")){add("dice ok","You recovered the Hollow Crown. You have won.");Sfx.play("win");$("#win").showModal()}
 }catch(e){
  if(prev){S.x=prev.x;S.y=prev.y;S.seen=prev.seen;S.time=prev.time;S.log.length=mark;paint()}else S.choices=[t];
  S.fight=null;pend=false;add("err","Error: "+e.message+". Check your key, model and connection, then try again.")}
 pend=false;busy=false;ui()}
const FOEC={attack:"Attack",defend:"Defend",flee:"Flee",heal:"Heal"};
function fightAct(a){
 if(busy||S.over||!S.fight)return;
 const f=S.fight,night=Engine.dark(S),r=Engine.fightRound(S,a,{code:G[S.y][S.x],night});
 if(!r)return;
 r.lines.forEach((l,i)=>add(i==r.lines.length-1&&r.end=="won"?"dice ok":"dice",l));
 if(r.hp)add("dice "+(r.hp<0?"no":"ok"),(r.hp>0?"+":"")+r.hp+" HP");
 if(r.item){const fx=Engine.apply(S,{hp:0,item:r.item});add("dice ok",fx.added?"+ "+fx.added:fx.blocked)}
 if(r.end){
  const out={won:"you defeated "+f.name,fled:"you escaped from "+f.name,lost:"you were killed by "+f.name}[r.end];
  const last=S.h[S.h.length-1];if(last?.role=="assistant")last.content+=" [ENGINE: combat over, "+out+"; HP now "+S.hp+"/"+S.max+"]";
  if(r.end=="lost"){S.over=true;add("err","You have fallen. Open settings to start a new game.")}
  else add("n",r.end=="won"?"The fight is over. "+f.name+" is defeated.":"You break away from "+f.name+" and catch your breath.");if(r.end=="won")award(Engine.fightXp(f))}
 ui()}
function camp(){
 if(busy||S.over||S.fight)return;
 const c=G[S.y][S.x],was=Engine.isNight(S.time),m=Engine.restPlace(S,c)?Engine.rest(S,c):Engine.makeCamp(S,c);
 if(m.msg)add(m.ok?"dice ok":"err",m.msg+(m.ok&&!was&&Engine.isNight(S.time)?" Night falls.":""));
 ui()}
function move(dx,dy){
 if(busy||S.over||S.fight)return;
 const x=S.x+dx,y=S.y+dy,c=G[y]?.[x];
 if(!c)return add("err","The map ends there.");
 if(c=="W")return add("err","The Black Lake blocks the way.");
 send("I travel to "+T[c][1]+".",{x,y})}
const STICON={STR:"⚔",DEX:"🏹",WIS:"👁",CHA:"🗣"};
function ui(){
 document.body.classList.toggle("busy",busy);
 $("#loc").textContent=T[G[S.y][S.x]][1].replace(/^the /,"");
 $("#hpt").textContent="♥ "+S.hp+"/"+S.max;
 const bar=$("#hpb");bar.style.width=S.hp/S.max*100+"%";bar.classList.toggle("low",S.hp/S.max<=.3);
 const nt=Engine.isNight(S.time),ck=document.createElement("span");ck.className="chip"+(nt?" night":"");ck.textContent=(nt?"\u263E Night ":"\u2600 Day ")+Engine.dayNum(S.time)+(Engine.lit(S)?" \uD83D\uDD25":"");
 const rp=Engine.restPlace(S,G[S.y][S.x]);$("#camp").textContent="⛺";$("#camp").title=rp?"Rest":"Make camp";$("#camp").setAttribute("aria-label",rp?"Rest":"Make camp");
 const lv=document.createElement("span");lv.className="chip"+(S.pts?" up":"");lv.textContent="Lv "+S.lvl+(S.lvl<Engine.MAX_LVL?" \u00b7 "+S.xp+"/"+Engine.xpAt(S.lvl+1)+" XP":" \u00b7 max")+(S.pts?" \u00b7 "+S.pts+" pt":"");
 const fn=S.fen,fc=document.createElement("span");fc.className="chip"+(fn&&(fn.gone||fn.hp<=0)?" night":"");fc.textContent=!fn?"":fn.gone?"\u2620 Fen lost":"\uD83E\uDD1D Fen "+(fn.hp>0?"\u2665 "+fn.hp+"/"+fn.max:"down");
 $("#stats").replaceChildren(ck,lv,fc,...Object.entries(S.st).map(([k,v])=>{const up=S.pts>0&&v<Engine.MAX_STAT&&!S.over,e=document.createElement(up?"button":"span");e.className="chip"+(up?" up":"");e.append((STICON[k]||"")+" "+k+" ");const b=document.createElement("b");b.textContent="+"+v;e.append(b);if(up){e.append(" \u25B2");e.setAttribute("aria-label","Raise "+k+" ("+S.pts+" point"+(S.pts>1?"s":"")+" to spend)");e.disabled=busy;e.onclick=()=>raise(k)}return e}));
 $("#inv").replaceChildren(...(S.inv.length?S.inv:["empty pack"]).map(i=>{const it=Engine.itemInfo(i),eq=Object.values(S.eq).includes(i),e=document.createElement(it?"button":"span");e.className="chip item"+(eq?" eq":"");e.textContent=(eq?"\u2713 ":"\u2726 ")+i;if(it){const tip=Engine.itemTip(i,eq);e.title=tip;e.setAttribute("aria-label",i+(eq?" (equipped)":"")+": "+tip);e.disabled=busy||S.over||!!S.fight;e.onclick=()=>useIt(i)}return e}));
 $("#role").value=S.role;
 if(!sc)$("#map").replaceChildren(...[...Array(36)].map((_,i)=>{
  const x=i%6,y=i/6|0,d=document.createElement("div"),c=G[y][x];
  if(S.seen.includes(x+","+y)){d.textContent=T[c][0];d.title=T[c][1]}else{d.className="fog";d.textContent="·"}
  if(S.camps.includes(x+","+y))d.textContent="⛺";
  if(x==S.x&&y==S.y){d.className="me";d.textContent="🧙"}
  return d}));
 if(sc)sc.update({seen:S.seen,x:S.x,y:S.y,camps:S.camps,night:Engine.dark(S)});
 const foe=$("#foe"),f=S.fight;foe.hidden=!f;
 if(f){foe.replaceChildren();const n=document.createElement("b");n.textContent="\u2694 "+f.name;const h=document.createElement("div");h.className="hp foe";const i=document.createElement("i");i.style.width=f.hp/f.max*100+"%";h.append(i);const t=document.createElement("span");t.textContent=f.hp+"/"+f.max+" HP \u00b7 round "+(f.round+1);foe.append(n,h,t)}
 $("#choices").replaceChildren(...(f&&!S.over?[...Engine.ACTIONS,...(Engine.canHeal(S)?["heal"]:[])].map(a=>{const b=document.createElement("button");b.textContent=FOEC[a];b.disabled=busy;b.onclick=()=>fightAct(a);return b}):(busy||S.over)?[]:S.choices||[]).map(c=>{if(c instanceof Node)return c;const b=document.createElement("button");b.textContent=c;b.onclick=()=>send(c);return b}));
 toEnd();
 document.querySelectorAll(".pad button,#f button,#camp").forEach(b=>b.disabled=busy||S.over||!!S.fight);
 $("#st").textContent=busy?"✦ The story stirs":(R.via?"via "+R.via:"");
 persist()}
function paint(){$("#log").replaceChildren(...S.log.map(mk));toEnd()}
function start(){if(!S.log.length)send("Begin the adventure with the opening scene in Oakhollow Village.")}
function openCfg(){$("#prov").value=cfg.prov;$("#model").value=cfg.model||DEF[cfg.prov];$("#key").value=cfg.key||"";$("#dlg").showModal()}

// Quest log: goal plus the story memory (tale, people, leads, summary). Text only (textContent), no extra LLM call.
function openQuest(){
 const q=Engine.questLog(S),out=[],el=(t,x,c)=>{const e=document.createElement(t);e.textContent=x;if(c)e.className=c;return e},
  ul=a=>{const e=document.createElement("ul");e.append(...a.map(t=>el("li",t)));return e};
 {const pt=el("div","","qpt");pt.innerHTML=Portrait.svg(S.cls);out.push(pt)}out.push(el("h3","Hero"),el("p",q.hero),el("h3","Scenario"),el("p",Engine.scenario(S.scn).name),el("h3","Goal"),el("p",(q.done?"\u2713 ":"")+q.goal,q.done?"qdone":""));
 if(q.failed)out.push(el("p","You have fallen. The crown is still out there.","qfail"));
 out.push(el("h3","Standing"),ul(q.standing.map(f=>f.name+": "+f.label)));
 if(q.bible)out.push(el("h3","The tale"),el("p",q.bible));
 if(q.npcs.length)out.push(el("h3","People"),ul(q.npcs.map(n=>n.name+(n.note?": "+n.note:""))));
 if(q.facts.length)out.push(el("h3","Leads"),ul(q.facts));
 if(q.summary)out.push(el("h3","So far"),el("p",q.summary));
 if(!q.bible&&!q.npcs.length&&!q.facts.length&&!q.summary)out.push(el("p","Nothing noted yet. Play on and the story will fill this in.","qempty"));
 $("#qbody").replaceChildren(...out);$("#qlog").showModal()}
$("#qbtn").onclick=openQuest;
$("#qx").onclick=()=>$("#qlog").close();
$("#qlog").addEventListener("click",e=>{if(e.target===e.currentTarget)e.currentTarget.close()});

// Map toggle: hiding the map also stops the 3D render loop. The choice is remembered.
function showMap(on){document.body.classList.toggle("mapoff",!on);$("#mapt").setAttribute("aria-expanded",String(on));sc?.setActive?.(on);try{LS.pclMap=on?"1":"0"}catch{}}
$("#mapt").onclick=()=>showMap(document.body.classList.contains("mapoff"));

$("#camp").onclick=camp;
$("#cfg").onclick=openCfg;
$("#x").onclick=()=>$("#dlg").close();
$("#dlg").addEventListener("click",e=>{if(e.target===e.currentTarget)e.currentTarget.close()});
$("#prov").onchange=e=>$("#model").value=DEF[e.target.value];
$("#save").onclick=()=>{cfg={prov:$("#prov").value,model:$("#model").value.trim()||DEF[$("#prov").value],key:$("#key").value.trim()};try{LS.pclCfg=JSON.stringify(cfg)}catch{}R.reset();$("#dlg").close();start()};
function newGame(id,cls,name){S=fresh(id,cls,name);$("#dlg").close();$("#win").close();$("#scn").close();$("#hero").close();paint();ui();start()}
// Scenario picker: shown before every new game. Buttons are built with textContent, no extra LLM call.
function openScn(){
 const box=$("#scnlist");
 box.replaceChildren(...Engine.SCENARIOS.map(c=>{const b=document.createElement("button"),n=document.createElement("b"),d=document.createElement("span");b.type="button";b.className="scn";n.textContent=c.name;d.textContent=c.blurb;b.append(n,d);b.onclick=()=>openHero(c.id);return b}));
 $("#scn").showModal()}
$("#new").onclick=()=>{if(confirm("Start a new game? Current progress will be lost."))openScn()};
$("#again").onclick=openScn;
$("#scnx").onclick=()=>$("#scn").close();
$("#scn").addEventListener("click",e=>{if(e.target===e.currentTarget)e.currentTarget.close()});
// Character creation: shown after the scenario. Pick a class and name the hero. Built with textContent, no extra LLM call.
let heroScn=Engine.DEFAULT_SCN,heroCls=Engine.DEFAULT_CLS;
function openHero(scn){
 heroScn=scn;heroCls=Engine.DEFAULT_CLS;
 const box=$("#herolist"),mark=()=>box.querySelectorAll(".cls").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.id==heroCls)));
 box.replaceChildren(...Engine.CLASSES.map(c=>{const b=document.createElement("button"),n=document.createElement("b"),d=document.createElement("span"),k=document.createElement("em");b.type="button";b.className="cls";b.dataset.id=c.id;n.textContent=c.name;d.textContent=c.blurb;k.textContent="HP "+c.hp+" \u00b7 "+Object.entries(c.st).filter(([,v])=>v).map(([s,v])=>s+" +"+v).join(", ");const pt=document.createElement("i");pt.className="pt";pt.innerHTML=Portrait.svg(c.id);b.append(pt,n,d,k);b.onclick=()=>{heroCls=c.id;mark()};return b}));
 mark();$("#hname").value="";$("#hero").showModal()}
$("#hgo").onclick=()=>newGame(heroScn,heroCls,$("#hname").value);
$("#herox").onclick=()=>$("#hero").close();
$("#hero").addEventListener("click",e=>{if(e.target===e.currentTarget)e.currentTarget.close()});
$("#winx").onclick=()=>$("#win").close();
$("#role").onchange=e=>{S.role=e.target.value;add("dice","AI role: "+S.role)};
$("#f").onsubmit=e=>{e.preventDefault();const v=$("#in").value.trim();if(v&&S.fight)return add("err","You are in a fight: attack, defend or flee.");if(v){$("#in").value="";send(v)}};
document.querySelectorAll(".pad button").forEach(b=>b.onclick=()=>move(...b.dataset.d.split(",").map(Number)));
Sfx.setEnabled(LS.pclSnd!=="0");
paint();ui();showMap(LS.pclMap!=="0");cfg.key?start():openCfg();
{const b=$("#snd"),sync=()=>{b.setAttribute("aria-pressed",String(Sfx.enabled()));b.classList.toggle("off",!Sfx.enabled())};sync();b.onclick=()=>{Sfx.setEnabled(!Sfx.enabled());try{LS.pclSnd=Sfx.enabled()?"1":"0"}catch{}sync();Sfx.play("good")}}
