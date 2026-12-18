import test from 'node:test';
import assert from 'node:assert/strict';
import { overlayApi } from '../extension/overlay-api.js';

test('overlay layout and visibility survive independent shortcut edits and reset', async t=>{
  const old=globalThis.localStorage;
  const data=new Map();
  globalThis.localStorage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  t.after(()=>{if(old) globalThis.localStorage=old; else delete globalThis.localStorage});
  const open=()=>overlayApi({}, {}, {runtime:{onMessage:{addListener(){}}},tabs:{query:async()=>[]}});
  const save=open(), layout={x:.25,y:.5,w:360,h:220,locked:true};
  await save({layout});
  await save({visible:false,enabled:true,keys:{cc:'F13'}});
  const prefs=await open()();
  assert.deepEqual(prefs.layout,layout);
  assert.equal(prefs.visible,false);
  await save({layout:null});
  assert.deepEqual(await open()(),{...prefs,layout:null});
});

test('supjav overlay only closes the original working tab after registration', async()=>{
  const tab={id:7,title:'FC2-PPV-1234567',url:'https://supjav.com/ja/123.html'};
  const sender={id:'ext',url:tab.url,tab,frameId:0};
  const message={type:'supjav-overlay',op:'add',code:'1234567',slot:'a',hash:'x',path:'/other'};
  let handler, result='registered', current=tab, closed=0;
  const service={syncEnabled:false,workMode:'vault',run:fn=>fn(),downloaded:id=>{assert.equal(id,7);closed++},closeDone:()=>closed++};
  const sync={state:{enabled:true,url:'mock'},request:async(method,path,body)=>{
    assert.equal(path,'/nyaa');
    assert.deepEqual(body,{action:'add',code:'1234567',hash:'x',slot:'a'});
    if(result==='fail') throw Error('failed');
    return {status:result};
  }};
  overlayApi(sync,service,{runtime:{id:'ext',onMessage:{addListener:fn=>handler=fn}},tabs:{get:async()=>current}});
  assert.equal(handler(message,{...sender,frameId:1}),undefined);
  assert.equal(handler(message,{...sender,url:'https://example.org'}),undefined);
  assert.ok((await handler({...message,code:'456'},sender)).error);
  await handler(message,sender);
  service.syncEnabled=true;
  result='unknown'; await handler(message,sender);
  result='fail'; assert.equal((await handler(message,sender)).error,'failed');
  result='registered'; current={...tab,url:'https://supjav.com/ja/124.html'};
  await handler(message,sender);
  assert.equal(closed,0);
  current=tab; await handler(message,sender);
  service.workMode='tab'; await handler(message,sender);
  assert.equal(closed,2);
});
