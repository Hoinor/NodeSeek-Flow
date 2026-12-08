import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {appearanceDiscussion} from '../src/appearance-discussion.mjs';
import {discussionPage} from '../src/discussion-core.mjs';

const nativeSource=await readFile(new URL('../src/discussion-native.js',import.meta.url),'utf8');
const origin='https://www.nodeseek.com';
const comment=(floor,extra={})=>({commentId:100+floor,floorIndex:floor,markdown:floor?'Reply '+floor:'Topic body',poster:{uid:floor?8:7,name:floor?'Reader':'Author',isMe:false},time:{createdDate:'2026-01-01T00:00:00Z'},...extra});
const topicBody='<p>Topic body</p><img src="/topic.png" onerror="alert(1)"><a href="javascript:alert(1)">Unsafe link</a><script>window.untrusted=true</script><pre><code class="language-ansi">report</code></pre>';
function row(c,body=c.floorIndex?'Reply '+c.floorIndex:topicBody){
 const tag=c.floorIndex?'li':'div';
 return `<${tag} class="content-item${c.blocked?' blocked-post':''}" id="${c.floorIndex}" data-comment-id="${c.commentId}"><div class="nsk-content-meta-info"><div class="author-info"><a class="author-name" href="/space/${c.poster.uid}">${c.poster.name}</a></div><a class="floor-link" href="/post-42-${c.floorIndex>10?2:1}#${c.floorIndex}">#${c.floorIndex}</a></div><div class="post-content">${body}</div><div class="comment-menu"></div></${tag}>`;
}
function page(pageNumber,{pages=2,main=comment(0),account=9,postId=42}={}){
 const reply=comment(pageNumber===1?1:11),comments=pageNumber===1&&main?[main,reply]:[reply];
 const config={user:{member_id:account},postData:{postId,postPage:pageNumber,postPageCount:pages,op:{uid:7},comments}};
 const html=`<!doctype html><html data-flow-style="light"><body><div class="user-card"><a href="/space/${account}">User</a></div><div class="nsk-post-wrapper"><div class="nsk-post${pageNumber>1?' flow-title-only':''}"><div class="post-title"><h1><a href="/post-42-1">Topic</a></h1></div>${pageNumber===1&&main?row(main):''}</div><div class="comment-container"><div class="flow-replies-pager"><div class="nsk-pager"><a href="/post-42-1">1</a></div></div><ul class="comments">${row(reply)}</ul><div class="nsk-pager"><a href="/post-42-1">1</a></div></div></div><script id="temp-script" type="text/plain">${Buffer.from(JSON.stringify(config)).toString('base64')}</script></body></html>`;
 return {html,config};
}
const preferences=enabled=>({version:2,settings:{enabled,autoPagination:false,collapseLong:true,showMentions:false}});
async function until(predicate){
 for(let i=0;i<200;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,5));}
 assert.fail('Timed out waiting for discussion state');
}
function fixture(t,{pageNumber=2,pages=2,read,main=comment(0),enabled=true}={}){
 const initial=page(pageNumber,{pages,main}),dom=new JSDOM(initial.html,{url:origin+'/post-42-'+pageNumber+'#11',runScripts:'outside-only',pretendToBeVisual:true});
 const win=dom.window,doc=win.document,requests=[],replyTargets=[],menus=[];
 win.__config__=initial.config;win.scrollBy=()=>{};
 // The real bridge owns registration/lifecycle; only the site's Vue constructor is stubbed.
 class NativeMenu{
  constructor(){this.$root={constructor:NativeMenu};this.$options={};menus.push(this);}
  setIndex(index){this.commentArrayIndex=index;const c=win.__config__.postData.comments[index];this.commentId=c.commentId;this.floorIndex=c.floorIndex;}
  $watch(){return ()=>{};}
  $mount(point){const el=doc.createElement('div');el.className='comment-menu';const button=doc.createElement('button');button.textContent='回复';button.addEventListener('click',()=>replyTargets.push(win.__config__.postData.comments[this.commentArrayIndex].floorIndex));el.append(button);point.replaceWith(el);this.$el=el;el.__vue__=this;}
  $destroy(){this.destroyed=true;}
 }
 for(const item of doc.querySelectorAll('.content-item')){
  const vm=new NativeMenu();vm.setIndex(initial.config.postData.comments.findIndex(c=>String(c.commentId)===item.dataset.commentId));vm.$el=item.querySelector('.comment-menu');vm.$el.__vue__=vm;
 }
 win.eval(nativeSource);
 const queue={read:async(url,options)=>{requests.push(url);return read?read(url,options):page(Number(url.match(/-(\d+)$/)[1]),{pages,main}).html;},wait:async()=>{},inspect:()=>({active:0,strikes:0})};
 const controller=appearanceDiscussion(doc,{queue,storage:{get:async()=>({flowDiscussionSettingsV1:preferences(enabled)})}});
 t.after(()=>{controller.dispose();dom.window.close();});
 function command(op,payload={}){
  let result;const id='test',receive=e=>{const r=JSON.parse(e.detail);if(r.id===id)result=r;};
  doc.addEventListener('flow-discussion-result-v1',receive);
  doc.dispatchEvent(new win.CustomEvent('flow-discussion-command-v1',{detail:JSON.stringify({id,op,path:win.location.pathname,...payload})}));
  doc.removeEventListener('flow-discussion-result-v1',receive);return result;
 }
 return {win,doc,controller,requests,replyTargets,menus,command};
}

test('later-page tree restores the topic outside replies, with a native menu and sanitized body',async t=>{
 const f=fixture(t);f.controller.sync();await until(()=>f.controller.inspect().rendered&&!f.controller.inspect().running);
 const main=f.doc.querySelector('.nsk-post>[data-flow-discussion-topic]');
 assert(main);assert.equal(main.id,'0');assert.match(main.querySelector('.post-content').textContent,/Topic body/);
 assert.equal(main.querySelector('img').src,origin+'/topic.png');assert.equal(main.querySelector('[onerror],script,[href^="javascript:"]'),null);
 assert(main.querySelector('code.language-ansi'));assert.equal(f.doc.querySelector('.nsk-post').classList.contains('flow-title-only'),false);
 assert.equal(f.controller.inspect().records,2);assert.equal(f.doc.querySelector('ul.comments [id="0"]'),null);assert.equal(f.doc.querySelector('.flow-discussion-topic-link'),null);
 assert.equal(f.requests.filter(url=>url.endsWith('-1')).length,1);
 const menu=main.querySelector('.comment-menu').__vue__;
 assert.equal(menu.floorIndex,0);assert.notEqual(menu.commentArrayIndex,0,'Do not replace the existing reply at index zero');
 main.querySelector('button').click();assert.deepEqual(f.replyTargets,[0]);
 for(const pager of f.doc.querySelectorAll('.nsk-pager'))assert(pager.hidden||pager.parentElement.hidden);
 // Re-rendering and ordinary fallback do not remove or duplicate the topic.
 f.controller.settingsChanged({...preferences(true),settings:{...preferences(true).settings,showMentions:true}});
 await until(()=>f.controller.inspect().rendered);f.controller.restore();
 assert.equal(f.doc.querySelectorAll('[data-flow-discussion-topic]').length,1);
 f.controller.settingsChanged(preferences(false));
 assert.equal(f.doc.querySelector('[data-flow-discussion-topic]'),null);assert(menu.destroyed);
 assert(f.doc.querySelector('.nsk-post').classList.contains('flow-title-only'));
 for(const pager of f.doc.querySelectorAll('.nsk-pager'))assert(!pager.hidden&&!pager.parentElement.hidden);
 f.controller.settingsChanged(preferences(true));await until(()=>f.controller.inspect().rendered&&!f.controller.inspect().running);
 assert.equal(f.doc.querySelectorAll('[data-flow-discussion-topic]').length,1);
 assert.equal(f.win.__config__.postData.comments.filter(c=>c.floorIndex===0).length,1);
});

test('the existing first-page topic remains native',async t=>{
 const f=fixture(t,{pageNumber:1}),main=f.doc.querySelector('.nsk-post>.content-item');
 f.controller.sync();await until(()=>f.controller.inspect().rendered&&!f.controller.inspect().running);
 assert.equal(f.doc.querySelector('.nsk-post>.content-item'),main);assert(!f.doc.querySelector('[data-flow-discussion-topic]'));
 assert.equal(f.requests.filter(url=>url.endsWith('-1')).length,0);f.controller.reset();assert(main.isConnected);
});

test('large threads restore only the first-page topic before manual organization',async t=>{
 const f=fixture(t,{pages:21});f.controller.sync();await until(()=>f.doc.querySelector('[data-flow-discussion-topic]'));
 assert.deepEqual(f.requests,[origin+'/post-42-1']);assert.equal(f.controller.inspect().rendered,false);
 assert.match(f.doc.querySelector('.nsk-post .post-content').textContent,/Topic body/);
});

test('failed first-page loading leaves a direct link and the original pagination',async t=>{
 const f=fixture(t,{read:async()=>{throw Error('offline');}});f.controller.sync();await until(()=>f.requests.length&&!f.controller.inspect().running);
 assert.equal(f.doc.querySelector('.flow-discussion-topic-link')?.href,origin+'/post-42-1');
 assert.equal(f.doc.querySelector('[data-flow-discussion-topic]'),null);
 for(const pager of f.doc.querySelectorAll('.nsk-pager'))assert(!pager.hidden&&!pager.parentElement.hidden);
});

test('disabling or changing route/account during loading cannot insert a stale topic',async t=>{
 for(const change of ['disable','route','account'])await t.test(change,async t=>{
  let finish;const f=fixture(t,{read:()=>new Promise(resolve=>{finish=resolve;})});f.controller.sync();await until(()=>finish);
  if(change==='disable')f.controller.settingsChanged(preferences(false));
  else if(change==='route')f.win.history.replaceState(null,'','/post-99-2');
  else f.doc.querySelector('.user-card a').href='/space/10';
  finish(page(1).html);await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(f.doc.querySelector('[data-flow-discussion-topic]'),null);assert.equal(f.win.__config__.postData.comments.some(c=>c.floorIndex===0),false);
 });
});

test('an unavailable first-page topic keeps its fallback link after replies are merged',async t=>{
 const f=fixture(t,{main:null});f.controller.sync();await until(()=>f.controller.inspect().rendered&&!f.controller.inspect().running);
 assert.equal(f.doc.querySelector('[data-flow-discussion-topic]'),null);
 assert.equal(f.doc.querySelector('.flow-discussion-topic-link')?.href,origin+'/post-42-1');
 assert.equal(f.controller.inspect().records,2);
});

test('blocked topics remain blocked',async t=>{
 const f=fixture(t,{main:comment(0,{blocked:true})});f.controller.sync();await until(()=>f.controller.inspect().rendered&&!f.controller.inspect().running);
 assert(f.doc.querySelector('[data-flow-discussion-topic]').classList.contains('blocked-post'));
});

test('page parsing rejects mismatched topic identity and account',t=>{
 const f=fixture(t),expected={postId:42,account:'9'};
 const parsed=discussionPage(f.doc,page(1).html,origin+'/post-42-1',expected);
 assert.equal(parsed.topic.data.floorIndex,0);assert(parsed.comments.every(c=>c.floorIndex>0));
 assert.throws(()=>discussionPage(f.doc,page(1).html.replace('data-comment-id="100"','data-comment-id="999"'),origin+'/post-42-1',expected));
 assert.throws(()=>discussionPage(f.doc,page(1,{account:10}).html,origin+'/post-42-1',expected));
 assert.throws(()=>discussionPage(f.doc,page(1,{postId:99}).html,origin+'/post-42-1',expected));
});

test('native bridge rejects wrong authors, non-topic records, stale sessions and mismatched menu indexes',async t=>{
 const f=fixture(t);f.controller.sync();await until(()=>f.controller.inspect().rendered&&!f.controller.inspect().running);
 const key='/post-42-2:9';
 for(const record of [comment(1),comment(0,{poster:{uid:88,name:'Other'}}),comment(0,{commentId:999})])assert.equal(f.command('topic',{key,record}).ok,false);
 assert.equal(f.command('topic',{key:'stale',record:comment(0)}).ok,false);
 const menu=f.doc.querySelector('[data-flow-discussion-topic] .comment-menu').__vue__;
 f.win.__config__.postData.comments[menu.commentArrayIndex]=comment(55);
 menu.$el.querySelector('button').click();assert.deepEqual(f.replyTargets,[]);
});

test('disabled discussion does not fetch or restore a topic',async t=>{
 const f=fixture(t,{enabled:false});f.controller.sync();await new Promise(resolve=>setTimeout(resolve,25));
 assert.deepEqual(f.requests,[]);assert.equal(f.doc.querySelector('.flow-discussion-topic-link,[data-flow-discussion-topic]'),null);
});
