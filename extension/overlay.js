(async () => {
  if (!/^\/(ja\/)?\d{1,12}\.html$/.test(location.pathname)) return;
  let code, prefs=await call('prefs'), busy=false, blocked=false, folded=false, timer, temporary=false;
  async function call(op, args={}) {
    const response = await browser.runtime.sendMessage({type:'supjav-overlay',op,code,...args});
    if (!response || response.error) throw new Error(response?.error || '서버 연결을 확인하세요.');
    return response.data;
  }
  const host=document.createElement('div');
  host.style.cssText='all:initial!important;position:fixed!important;width:max-content!important;z-index:2147483647!important';
  const root=host.attachShadow({mode:'closed'});
  function el(parent,tag,text='',cls='') {
    const node=document.createElement(tag);
    node.textContent=text; node.className=cls; parent.append(node);
    return node;
  }
  el(root,'style',`
    section{color:#eee;background:#18181bf7;border:1px solid #45454d;border-radius:1em;padding:.65em;box-shadow:0 5px 25px #0007;font:var(--size,14px)/1.45 system-ui,sans-serif;max-height:40vh;color-scheme:dark}
    header,nav{display:flex;align-items:center;gap:.45em;flex-wrap:wrap}header{justify-content:space-between}
    section.sized nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8em),1fr));align-items:stretch}
    section.sized nav button{padding-block:.55em}
    section{box-sizing:border-box;display:flex;flex-direction:column;max-width:min(640px,96vw);overflow:hidden}
    section>div{overflow:auto}header{flex-wrap:nowrap;touch-action:none;user-select:none}
    strong{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .grip{position:absolute;bottom:0;right:0;width:18px;height:18px;cursor:nwse-resize;touch-action:none;background:linear-gradient(135deg,transparent 45%,#bbb 46% 52%,transparent 53% 64%,#bbb 65% 71%,transparent 72%)}
    nav:not(:empty),aside:not(:empty){margin-top:.5em}
    button{font:inherit;color:#fafafa;background:#35353a;border:0;border-radius:.5em;padding:.4em .75em;cursor:pointer;overflow-wrap:anywhere}
    button:hover,button:focus-visible{background:#46464e}nav button{background:#064e40;color:#69fbd1}button:disabled{opacity:.55;cursor:default}
    main button{display:block;text-align:left;width:100%;margin-top:.4em;font-size:clamp(12px,.85em,15px)}
    small{display:block;font-size:clamp(11px,.9em,13px);color:#cad2e1}.trusted{color:#63e6ae}.remake,.error{color:#ff9292}
    [hidden]{display:none!important}`);
  const panel=el(root,'section'), header=el(panel,'header'), title=el(header,'strong');
  const button=(parent,label,handler,cls)=>{
    const b=el(parent,'button',label,cls);
    b.onclick=e=>{if(e.isTrusted) handler()};
    return b;
  };
  const fold=button(header,'접기',()=>{
    if(prefs.visible===false) { temporary=false; visibility() }
    else collapse(!folded);
  });
  const pin=button(header,'',()=>{
    const box=panel.getBoundingClientRect();
    persist(prefs.layout?.locked ? {...prefs.layout,locked:false} :
      {x:box.left/innerWidth,y:box.top/innerHeight,w:box.width,h:box.height,locked:true});
  });
  const grip=el(panel,'span','','grip');
  grip.title='크기 조절';
  const body=el(panel,'div'), nav=el(body,'nav'), note=el(body,'aside'), list=el(body,'main');
  function collapse(value) {
    folded=value; body.hidden=value; title.hidden=value; layout();
  }
  const fullscreen=()=>document.fullscreenElement || document.webkitFullscreenElement;
  function visibility() { panel.hidden=!!fullscreen() || (prefs.visible===false && !temporary) }
  function position() {
    if(panel.hidden) return;
    const {x,y}=prefs.layout || {};
    const left=x==null?(innerWidth-panel.offsetWidth)/2:x*innerWidth;
    const top=y==null?innerHeight*.75-panel.offsetHeight/2:y*innerHeight;
    host.style.setProperty('left',Math.max(0,Math.min(left,innerWidth-panel.offsetWidth))+'px','important');
    host.style.setProperty('top',Math.max(0,Math.min(top,innerHeight-panel.offsetHeight))+'px','important');
  }
  function scale() {
    const {w,h}=prefs.layout || {};
    const sized=!!(w && h && !folded);
    panel.classList.toggle('sized',sized);
    const height=Math.min(h || innerHeight,innerHeight);
    const size=sized ? Math.max(12,Math.min(22,height/7,8+Math.min(w,innerWidth)/90+height/75)) : 14;
    panel.style.setProperty('--size',size+'px');
  }
  function layout() {
    scale();
    panel.style.opacity=String(1-(prefs.transparency ?? 0)/100);
    const {w,h,locked}=prefs.layout || {};
    if(prefs.visible===false && temporary) nav.hidden=true;
    else nav.hidden=blocked;
    pin.textContent=locked?'🔒':'🔓';
    pin.title=locked?'잠금 해제':'위치·크기 잠금';
    pin.hidden=folded;
    grip.hidden=folded||!!locked;
    header.style.cursor=locked?'default':'move';
    fold.textContent=prefs.visible===false?'닫기':folded?'↓ Nyaa':'접기';
    panel.style.width=!folded && w?w+'px':'';
    panel.style.height=!folded && h?h+'px':'';
    panel.style.maxWidth=w?'100vw':'';
    panel.style.maxHeight=h?'100vh':'';
    visibility(); position();
  }
  function persist(value) {
    prefs.layout=value; layout();
    void call('layout',{layout:value}).catch(fail);
  }
  function drag(e) {
    if(!e.isTrusted || e.button!==0 || prefs.layout?.locked || e.target.closest('button')) return;
    const handle=e.currentTarget, box=panel.getBoundingClientRect(), start=prefs.layout;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove=ev=>{
      const dx=ev.clientX-e.clientX, dy=ev.clientY-e.clientY;
      const resize=handle===grip;
      const x=Math.max(0,Math.min(box.left+(resize?0:dx),innerWidth-box.width));
      const y=Math.max(0,Math.min(box.top+(resize?0:dy),innerHeight-box.height));
      prefs.layout={...start,x:x/innerWidth,y:y/innerHeight};
      if(resize) {
        prefs.layout.w=Math.min(innerWidth-x,Math.max(220,box.width+dx));
        prefs.layout.h=Math.min(innerHeight-y,Math.max(120,box.height+dy));
      }
      layout();
    };
    handle.onlostpointercapture=()=>{
      handle.onpointermove=null;
      if(prefs.layout!==start) persist(prefs.layout);
    };
  }
  header.onpointerdown=grip.onpointerdown=drag;
  new ResizeObserver(position).observe(panel);
  window.addEventListener('resize',()=>{scale(); position()});
  document.addEventListener('fullscreenchange',visibility);
  document.addEventListener('webkitfullscreenchange',visibility);
  visibility();
  function say(text,error=false) { note.textContent=text; note.className=error?'error':'' }
  function lock(value) {
    busy=value;
    for (const b of body.querySelectorAll('button')) b.disabled=busy||blocked;
  }
  function fail(e) { say(e.message,true); lock(false) }
  function status(row) {
    clearTimeout(timer);
    blocked=!!(row.done||row.history||row.state);
    nav.hidden=blocked;
    lock(false);
    if(row.done || row.history) return say(row.done?'✓ 다운로드 완료':'이미 받은 작품입니다.');
    if(!row.state) return;
    say(!row.confirmed?'전송 완료 · 등록 확인 중':'다운로드 중 · '+Math.round((row.progress||0)*100)+'%');
    timer=setTimeout(async()=>{
      try {
        const next=await call('status');
        status(next);
        if(!blocked) say('등록을 확인하지 못했습니다. qBit을 확인하세요.',true);
      } catch(e) { fail(e) }
    },3000);
  }
  async function add(slot,hit) {
    if(busy||blocked) return;
    lock(true); say('등록 확인 중…');
    try {
      const result=await call('add',{slot:slot.id,hash:hit.hash});
      list.replaceChildren();
      if(result.status==='unknown') return fail(new Error('전송 확인 불가 · qBit 목록을 확인하세요.'));
      status({state:'sent',confirmed:result.status==='registered'});
      temporary=false; visibility();
    } catch(e) { fail(e) }
  }
  async function choose(slot) {
    if(busy||blocked) return;
    temporary=prefs.visible===false;
    collapse(false); lock(true); list.replaceChildren(); say(slot.name+' · 검색 중…');
    try {
      const hits=await call('search');
      say(slot.name+' · 검색 결과 '+hits.length+'건');
      for(const hit of hits) {
        const b=button(list,hit.title,()=>add(slot,hit),hit.kind);
        el(b,'small',hit.size+' · 시드 '+hit.seeds+' · 리치 '+hit.peers+' · ↓ '+slot.name);
      }
    } catch(e) { fail(e) }
    finally { lock(false) }
  }
  function configure(next) {
    if('visible' in next) temporary=false;
    prefs={...prefs,...next}; layout();
    if(!prefs.slots || !('slots' in next || 'keys' in next)) return;
    nav.replaceChildren();
    for(const s of prefs.slots) {
      const key=prefs.enabled && prefs.keys[s.id];
      button(nav,'↓ '+s.name+(key?' · '+key:''),()=>choose(s)).disabled=busy||blocked;
    }
  }
  function keydown(e) {
    if(!prefs.enabled || !prefs.slots || busy || blocked || fullscreen() || !e.isTrusted || e.defaultPrevented || !document.hasFocus() ||
      e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing ||
      e.target.isContentEditable || e.target.closest?.('input,textarea,select,[role=textbox]')) return;
    const slot=prefs.slots.find(s=>prefs.keys[s.id]===e.key);
    if(!slot) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if(!e.repeat) void choose(slot);
  }
  let loading=false;
  async function init() {
    if(loading || code || (prefs.visible===false && !prefs.enabled)) return;
    loading=true;
    try {
      const data=await call('init');
      if(!data) return;
      code=data.code; title.textContent=code;
      configure(data); status(data.status);
      if(!blocked) say(data.slots.length?'':'설정 › Nyaa에서 저장 경로를 추가하세요.');
    } catch(e) {
      title.textContent='Nyaa'; layout();
      say(e.message,true); nav.replaceChildren();
      button(nav,'다시 시도',init);
    } finally { loading=false }
    document.documentElement.append(host);
    position();
  }
  browser.runtime.onMessage.addListener(m=>{if(m.overlayPrefs) { configure(m.overlayPrefs); void init() }});
  window.addEventListener('keydown',keydown,true);
  await init();
})();
