import test from 'node:test';
import assert from 'node:assert/strict';
import { overlayApi } from '../extension/overlay-api.js';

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
