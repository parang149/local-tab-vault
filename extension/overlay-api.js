import { extractCode } from './code.js';
import { postId } from './collector.js';

const pref = 'supjav-overlay';
const settings = () => JSON.parse(localStorage.getItem(pref) || '{"enabled":false,"keys":{}}');

export function overlayApi(sync, service, api) {
  async function request(action, args = {}) {
    if (!sync.state?.enabled) throw new Error('보관함 서버 동기화를 켜세요.');
    return sync.request('POST', '/nyaa', { action, ...args });
  }
  async function configure(opts) {
    if (opts) {
      localStorage.setItem(pref, JSON.stringify({...settings(), ...opts}));
      for (const tab of await api.tabs.query({url:'https://supjav.com/*'}))
        void api.tabs.sendMessage(tab.id, {overlayPrefs:opts}).catch(()=>{});
      return;
    }
    return { ...settings(), slots:await request('slots').catch(()=>[]) };
  }
  async function run(msg, {tab, url}) {
    if (msg.op === 'prefs') return settings();
    if (msg.op === 'layout') return configure({layout:msg.layout});
    const code = extractCode(tab.title, {general:true});
    if (msg.op === 'init') {
      if (!sync.state?.enabled) return null;
      if (!code) throw new Error('제목에서 품번을 찾지 못했습니다.');
      const [slots, status] = await Promise.all([request('slots'), request('status',{code})]);
      return {code, slots, status};
    }
    if (!code || msg.code !== code) throw new Error('게시물이 변경되었습니다. 새로고침하세요.');
    if (msg.op === 'status' || msg.op === 'search') return request(msg.op,{code});
    if (msg.op !== 'add') throw new Error('잘못된 요청입니다.');
    const server = sync.state?.url;
    const working = service.syncEnabled && service.workMode;
    const result = await request('add',{code,hash:msg.hash,slot:msg.slot});
    if (!working || result.status === 'unknown') return result;
    // 전송만 확인된 경우 서버가 실제 등록을 확인할 때까지 기다린다.
    let confirmed = result.status === 'registered';
    for (let i=0; !confirmed && i<16; i++) {
      await new Promise(resolve=>setTimeout(resolve,2000));
      if (sync.state?.url !== server || !service.syncEnabled) return result;
      const row = await request('status',{code});
      confirmed = row.done || row.confirmed;
      if (!confirmed && !row.state) return result;
    }
    if (confirmed) await service.run(async()=>{
      const current = await api.tabs.get(tab.id).catch(()=>null);
      if (current?.url !== url || sync.state?.url !== server || !service.syncEnabled || service.workMode !== working) return;
      if (working === 'vault') await service.downloaded(tab.id);
      else if (working === 'tab') await service.closeDone(tab.id);
    });
    return result;
  }
  api.runtime.onMessage.addListener((msg,sender)=>{
    if (sender.id !== api.runtime.id || sender.frameId !== 0 || !sender.tab ||
        sender.tab.url !== sender.url || !postId(sender.url) || msg?.type !== 'supjav-overlay') return;
    return run(msg,sender).then(data=>({data}), e=>({error:e.message}));
  });
  return configure;
}
