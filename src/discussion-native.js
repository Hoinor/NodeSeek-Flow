// MAIN: stable native indexes, native Vue menus and the sole NS editor.
// No fetch, submission, draft access, or arbitrary method bridge.
(()=>{'use strict';if(window.__flowDiscussionNative)return;window.__flowDiscussionNative=true;
 const COMMAND='flow-discussion-command-v1',RESULT='flow-discussion-result-v1';let current=null,active=false,template=null,syncing=false;
 const registry=new Map(),mounted=new Map(),watched=new Map();
 const stateKeys=['liked','likeCount','disliked','dislikeCount','upvoted','upvoteCount','pined'];
 const identity=()=>{const p=window.__config__?.postData,m=location.pathname.match(/^\/post-(\d+)-(\d+)\/?$/);if(!p||!m||p.postId!==Number(m[1])||!Array.isArray(p.comments))return null;return {p,key:location.pathname+':'+String(window.__config__.user?.member_id||0),account:String(window.__config__.user?.member_id||0)};};
 function clean(){for(const [vm,stops]of watched)stops.forEach(stop=>stop());watched.clear();for(const [el,vm]of mounted){vm.$destroy?.();el.remove();}mounted.clear();registry.clear();active=false;current=null;}
 function check(){const id=identity();if(!id)throw Error('不在可用帖子中');if(current&&(current.key!==id.key||current.array!==id.p.comments))clean();return id;}
 function fields(c){if(!Number.isSafeInteger(c?.commentId)||!Number.isSafeInteger(c.floorIndex)||c.floorIndex<0||typeof c.markdown!=='string'||c.markdown.length>2097152||!Number.isSafeInteger(c.poster?.uid)||typeof c.poster.name!=='string'||!c.time?.createdDate)throw Error('评论数据不完整');
  const result={commentId:c.commentId,floorIndex:c.floorIndex,hot:!!c.hot,pined:!!c.pined,markdown:c.markdown,poster:{name:c.poster.name,uid:c.poster.uid,isMe:!!c.poster.isMe},time:{createdDate:c.time.createdDate,editedDate:c.time.editedDate||null},blocked:!!c.blocked};
  for(const k of stateKeys)if(typeof c[k]==='boolean'||(Number.isSafeInteger(c[k])&&c[k]>=0))result[k]=c[k];return result;
 }
 function index(c,id){let i=id.p.comments.findIndex(x=>x.commentId===c.commentId);if(i<0){i=id.p.comments.length;id.p.comments.push(c);}else{const old=id.p.comments[i];if(old.floorIndex!==c.floorIndex||old.poster.uid!==c.poster.uid)throw Error('评论身份冲突');old.markdown=c.markdown;old.time=c.time;}
  registry.set(String(c.commentId),{index:i,floor:c.floorIndex,uid:c.poster.uid});return i;}
 function watch(vm){if(watched.has(vm)||typeof vm.$watch!=='function')return;const stops=stateKeys.map(k=>vm.$watch(k,value=>{if(syncing||!active)return;const id=check(),record=registry.get(String(vm.commentId));if(!record||id.p.comments[record.index]?.commentId!==vm.commentId)return;syncing=true;try{id.p.comments[record.index][k]=value;for(const other of watched.keys())if(other!==vm&&other.commentId===vm.commentId)other[k]=value;}finally{syncing=false;}} ,{sync:true}));watched.set(vm,stops);}
 function prune(){for(const [el,vm]of mounted)if(!el.isConnected){watched.get(vm)?.forEach(stop=>stop());watched.delete(vm);vm.$destroy?.();const point=document.createElement('div');point.className='comment-menu-mount';point.dataset.flowNativeMount='';el.replaceWith(point);mounted.delete(el);}}
 document.addEventListener(COMMAND,event=>{let msg;try{msg=JSON.parse(event.detail);if(typeof msg.id!=='string'||msg.id.length>100||msg.path!==location.pathname)return;const id=check();let data;
  if(msg.op==='author'){
   const uid=id.p.op?.uid || id.p.comments.find(c=>c.floorIndex===0)?.poster?.uid;
   data={uid,pages:id.p.postPageCount};
  }else if(msg.op==='snapshot'){
   const rows=[...document.querySelectorAll('ul.comments>li.content-item')];
   if(rows.some(row=>{const vm=row.querySelector('.comment-menu')?.__vue__;return !vm||id.p.comments[vm.commentArrayIndex]?.commentId!==Number(row.dataset.commentId);}))throw Error('原站菜单尚未就绪');
   template=rows[0]?.querySelector('.comment-menu')?.__vue__;current={key:id.key,array:id.p.comments};active=true;
   for(const c of id.p.comments)index(fields(c),id);for(const row of rows)watch(row.querySelector('.comment-menu').__vue__);
   data={postId:id.p.postId,page:id.p.postPage,pages:id.p.postPageCount,account:id.account,key:id.key,comments:id.p.comments.map(fields),canReply:!!window.__config__.user};
  }else if(msg.op==='register'){
   if(!active||current?.key!==msg.key||!Array.isArray(msg.records)||msg.records.length>5000)throw Error('评论会话已失效');
   for(const input of msg.records){const c=fields(input);if(c.floorIndex===0)throw Error('不能追加主题');index(c,id);}data={registered:msg.records.length};
  }else if(msg.op==='topic'){
   if(!active||current?.key!==msg.key||id.p.postPage<=1)throw Error('评论会话已失效');
   const c=fields(msg.record),existing=id.p.comments.find(c=>c.floorIndex===0);
   if(c.floorIndex!==0||c.poster.uid!==id.p.op?.uid||(existing&&existing.commentId!==c.commentId))throw Error('主帖身份冲突');
   index(c,id);data={registered:1};
  }else if(msg.op==='mount'){
   if(!active||current?.key!==msg.key)throw Error('评论会话已失效');prune();let count=0;
   for(const point of document.querySelectorAll('[data-flow-native-mount]')){const row=point.closest('li.content-item,.nsk-post>.content-item[data-flow-discussion-topic]'),r=registry.get(row?.dataset.commentId),c=r&&id.p.comments[r.index];if(!r||c?.floorIndex!==r.floor||c.poster.uid!==r.uid)throw Error('评论身份冲突');
    if(!template?.$root?.constructor||typeof template.setIndex!=='function')throw Error('原站操作菜单暂不可用');
    const vm=new template.$root.constructor({...template.$options,el:undefined,parent:undefined});vm.setIndex(r.index);vm.$mount(point);const el=vm.$el;el.dataset.flowNativeMenu=String(c.commentId);mounted.set(el,vm);watch(vm);count++;
   }data={mounted:count};
  }else if(msg.op==='prune'){prune();data={ok:true};}
  else if(msg.op==='reset'){clean();data={reset:true};}else return;
  document.dispatchEvent(new CustomEvent(RESULT,{detail:JSON.stringify({id:msg.id,ok:true,data})}));
 }catch(e){if(msg?.id)document.dispatchEvent(new CustomEvent(RESULT,{detail:JSON.stringify({id:msg.id,ok:false,error:e.message})}));}});
 // Capture before NS handlers: a stale/mutated array must never act on another floor.
 document.addEventListener('click',event=>{const menu=event.target.closest?.('[data-flow-native-menu]');if(!menu)return;try{const id=check(),r=registry.get(menu.dataset.flowNativeMenu),c=r&&id.p.comments[r.index];if(!active||!r||c?.commentId!==Number(menu.dataset.flowNativeMenu)||c.floorIndex!==r.floor||c.poster.uid!==r.uid)throw Error('评论已变化，请刷新后操作');}catch(e){event.preventDefault();event.stopImmediatePropagation();menu.setAttribute('title',e.message);document.dispatchEvent(new CustomEvent('flow-discussion-undock'));}},true);
})();
