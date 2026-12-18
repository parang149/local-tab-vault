(async () => {
  if (!/^\/(ja\/)?\d{1,12}\.html$/.test(location.pathname)) return;
  let code, prefs, busy=false, blocked=false, folded=false, timer;
  async function call(op, args={}) {
    const response = await browser.runtime.sendMessage({type:'supjav-overlay',op,code,...args});
    if (!response || response.error) throw new Error(response?.error || '서버 연결을 확인하세요.');
    return response.data;
  }
  const host=document.createElement('div');
  host.style.cssText='all:initial!important;position:fixed!important;left:50%!important;top:75%!important;transform:translate(-50%,-50%)!important;z-index:2147483647!important';
  const root=host.attachShadow({mode:'closed'});
  function el(parent,tag,text='',cls='') {
    const node=document.createElement(tag);
    node.textContent=text; node.className=cls; parent.append(node);
    return node;
  }
  el(root,'style',`
    section{color:#eee;background:#18181bf7;border:1px solid #45454d;border-radius:14px;padding:10px;box-shadow:0 5px 25px #0007;font:14px/1.5 system-ui,sans-serif;max-width:min(620px,88vw);max-height:40vh;overflow:auto;color-scheme:dark}
    header,nav{display:flex;align-items:center;gap:7px;flex-wrap:wrap}header{justify-content:space-between}
    nav:not(:empty),aside:not(:empty){margin-top:8px}
    button{font:inherit;color:#fafafa;background:#35353a;border:0;border-radius:7px;padding:6px 11px;cursor:pointer}
    button:hover,button:focus-visible{background:#46464e}nav button{background:#064e40;color:#69fbd1}button:disabled{opacity:.55;cursor:default}
    main button{display:block;text-align:left;width:100%;overflow-wrap:anywhere;margin-top:6px}
    small{display:block;color:#cad2e1}.trusted{color:#63e6ae}.remake,.error{color:#ff9292}
    [hidden]{display:none!important}`);
  const panel=el(root,'section'), header=el(panel,'header'), title=el(header,'strong');
  const button=(parent,label,handler,cls)=>{
    const b=el(parent,'button',label,cls);
    b.onclick=e=>{if(e.isTrusted) handler()};
    return b;
  };
  const fold=button(header,'접기',()=>collapse(!folded));
  const body=el(panel,'div'), nav=el(body,'nav'), note=el(body,'aside'), list=el(body,'main');
  function collapse(value) {
    folded=value; body.hidden=value; title.hidden=value; fold.textContent=value?'↓ Nyaa':'접기';
  }
  const fullscreen=()=>document.fullscreenElement || document.webkitFullscreenElement;
  function visibility() { panel.hidden=!!fullscreen() }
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
    } catch(e) { fail(e) }
  }
  async function choose(slot) {
    if(busy||blocked) return;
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
    prefs={...prefs,...next}; nav.replaceChildren();
    for(const s of prefs.slots) {
      const key=prefs.enabled && prefs.keys[s.id];
      button(nav,'↓ '+s.name+(key?' · '+key:''),()=>choose(s));
    }
  }
  function keydown(e) {
    if(!prefs.enabled || busy || blocked || fullscreen() || !e.isTrusted || e.defaultPrevented || !document.hasFocus() ||
      e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing ||
      e.target.isContentEditable || e.target.closest?.('input,textarea,select,[role=textbox]')) return;
    const slot=prefs.slots.find(s=>prefs.keys[s.id]===e.key);
    if(!slot) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if(!e.repeat) void choose(slot);
  }
  try {
    const data=await call('init');
    if(!data) return;
    code=data.code; title.textContent=code;
    configure(data); status(data.status);
    if(!data.slots.length && !blocked) say('설정 › Nyaa에서 저장 경로를 추가하세요.');
    browser.runtime.onMessage.addListener(m=>{if(m.overlayPrefs) configure(m.overlayPrefs)});
    window.addEventListener('keydown',keydown,true);
  } catch(e) {
    title.textContent='Nyaa';
    say(e.message,true);
    button(nav,'다시 시도',()=>location.reload());
  }
  document.documentElement.append(host);
})();
