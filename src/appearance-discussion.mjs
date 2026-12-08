import {discussionAuthorFilter,discussionLayoutState} from './discussion-author.mjs';
import {DISCUSSION_KEY,DISCUSSION_DEFAULTS,discussionSettings} from './discussion-settings.mjs';
import {discussionError,discussionFailureText,discussionFailureRestart,discussionRoute,discussionData,discussionRefs,discussionMentionHeads,discussionQuoteBlocks,discussionRelations,discussionPage,discussionClone,discussionCloneBody} from './discussion-core.mjs';
import {readingRequests} from './reading-requests.mjs';
import {appearanceNqPreview} from './nq-preview.mjs';
export const DISCUSSION_AUTO_PAGES=20;
export const DISCUSSION_AUTO_TIMEOUT=10000;
const DISCUSSION_MEDIUM_MAX=30;
const DISCUSSION_PARALLEL_HEAD=6;
const DISCUSSION_SERIAL_PAUSE=100;
// Data and relationships are complete. Only the number of mounted rows is bounded.
const DISCUSSION_VIEW_BATCH=32;
export function appearanceDiscussion(doc,{afterChange=()=>{},storage=doc.defaultView.chrome?.storage?.local,interval=200,concurrency=3,serialPause=DISCUSSION_SERIAL_PAUSE,timeout=15000,autoTimeout=DISCUSSION_AUTO_TIMEOUT,queue:providedQueue}={}){
 let treeWindow=null,progressive=null,topic=null,topicLink=null;
 const author=discussionAuthorFilter(doc,()=>revealThrough(Infinity));
 const win=doc.defaultView,queue=providedQueue||readingRequests(win,{interval,concurrency,timeout}),root=doc.documentElement;
 let disposed=false,prefs={...DISCUSSION_DEFAULTS},loaded=false,loading=false,list=null,bar=null,footer=null,heading=null,headingRow=null,loadingIndicator=null,progressIndicator=null,session=null,path='',account='',generation=0,initializing=false,task=null,rendered=false,paused=false,error='',appendFailed=false,attempted=false,next=0,totalBytes=0,requests=0,maxInFlight=0,elapsedMs=0,pagesReadyAt=null,guard=0,contextController=null;
 const records=new Map(),ids=new Map(),pages=new Map(),originals=[],shownPages=new Set(),views=[],owned=new Set(),pagers=new Map(),changes=[];let blockObserver=null;
 const route=()=>discussionRoute(win.location.href),accountMarker=()=>doc.querySelector('.user-card a[href^="/space/"]')?.getAttribute('href')||'';
 const node=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const button=(text,fn)=>{const b=node('button','',text);b.type='button';b.addEventListener('click',fn);return b;};
 function action(text,fn){const b=button(text,fn);b.className='flow-discussion-cta';b.dataset.flowDiscussionAction=text;const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg'),path=doc.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 20 20');svg.setAttribute('aria-hidden','true');path.setAttribute('d','M4 3v10c0 2 1 3 3 3h2M4 7h5M12 5h5M12 10h5M12 15h5');svg.append(path);b.prepend(svg);return b;}
 const own=n=>{n.dataset.flowOwned='';owned.add(n);return n;};
 // Remote copies arrive after the native one-time ANSI scan. Original rows remain native.
 const reports=appearanceNqPreview(doc,{rootSelector:'.comments [data-flow-discussion-remote]>.post-content,.comments .flow-discussion-context-body,.nsk-post>[data-flow-discussion-topic]>.post-content',observe:false,maxReports:100,batchSize:1});
 function contentChanged(){if(doc.readyState!=='loading')reports.sync(!disposed&&!!list&&root.hasAttribute('data-flow-style'));afterChange();discussionLayoutState(list?.parentElement);}
 doc.addEventListener('DOMContentLoaded',contentChanged,{once:true});
 const editing=()=>!!doc.activeElement?.closest?.('#editor,.md-editor')||!!doc.querySelector('.flow-reply-dock');
 function bridge(op,payload={}){return new Promise((resolve,reject)=>{const id='d-'+Date.now()+'-'+Math.random().toString(36).slice(2),timer=win.setTimeout(()=>{doc.removeEventListener('flow-discussion-result-v1',receive);reject(Error('原站菜单尚未就绪'));},2500);function receive(e){let r;try{r=JSON.parse(e.detail);}catch{return;}if(r.id!==id)return;win.clearTimeout(timer);doc.removeEventListener('flow-discussion-result-v1',receive);r.ok?resolve(r.data):reject(Error(r.error));}doc.addEventListener('flow-discussion-result-v1',receive);doc.dispatchEvent(new win.CustomEvent('flow-discussion-command-v1',{detail:JSON.stringify({id,op,path:win.location.pathname,...payload})}));});}
 function busy(on){root.toggleAttribute('data-flow-discussion-loading',on);if(loadingIndicator)loadingIndicator.hidden=!on||task?.kind==='manual';if(list)list.setAttribute('aria-busy',String(on));}
 function mark(){const row=list&&[...list.querySelectorAll('li.content-item')].find(n=>{const r=n.getBoundingClientRect(),body=n.querySelector(':scope>.post-content')?.getBoundingClientRect();return Math.min(r.bottom,body?.bottom??r.bottom)>70&&r.top<win.innerHeight;});return row?{node:row,floor:Number(row.dataset.flowFloor||row.id),top:row.getBoundingClientRect().top}:null;}
 function scrollRestore(m){const row=m&&(m.node?.isConnected?m.node:doc.getElementById(String(m.floor)));if(row)win.scrollBy?.({top:row.getBoundingClientRect().top-m.top,behavior:'instant'});}
 function valid(token){if(disposed||token!==generation)throw new win.DOMException('已取消','AbortError');if(path!==win.location.pathname||account!==accountMarker())throw discussionError('页面或账号已变化，请刷新','pageChanged');}
 function menuPoint(row){const mount=node('div','comment-menu-mount');mount.dataset.flowNativeMount='';row.append(mount);}
 function topicEntry(){
  const host=doc.querySelector('.nsk-post');
  if(!prefs.enabled||route()?.page<=1||!host||host.querySelector(':scope>.content-item')){topicLink?.remove();topicLink=null;return;}
  // Keep a way back even if first-page loading fails or requires verification.
  if(!topicLink){topicLink=node('a','flow-discussion-topic-link','查看主帖');topicLink.dataset.flowOwned='';topicLink.href=route().origin+'/post-'+route().postId+'-1';}
  if(topicLink.parentNode!==host)host.append(topicLink);
 }
 async function restoreTopic(parsed,source,token,signal){
  const host=doc.querySelector('.nsk-post');
  if(!prefs.enabled||session.page===1||!parsed.topic||!host||host.querySelector(':scope>.content-item'))return;
  const {data,row,blocked}=parsed.topic,copy=discussionClone(doc,row,source);
  copy.id='0';copy.dataset.flowDiscussionTopic='';if(blocked)copy.classList.add('blocked-post');menuPoint(copy);
  await bridge('topic',{key:session.key,record:data});valid(token);if(signal.aborted)throw new win.DOMException('已取消','AbortError');
  if(!host.isConnected||host!==doc.querySelector('.nsk-post')||host.querySelector(':scope>.content-item'))return;
  const anchor=mark();topic={node:copy,host,titleOnly:host.classList.contains('flow-title-only')};host.append(copy);host.classList.remove('flow-title-only');
  try{await mountMenus();valid(token);}catch(error){copy.remove();if(topic?.node===copy){if(topic.titleOnly)host.classList.add('flow-title-only');topic=null;}throw error;}
  topicEntry();scrollRestore(anchor);
 }
 function resetTopic(){topicLink?.remove();topicLink=null;if(topic){topic.node.remove();if(topic.titleOnly&&!topic.host.querySelector(':scope>.content-item'))topic.host.classList.add('flow-title-only');topic=null;}}
 function stripPromotedBadge(row,r){for(const badge of row.querySelectorAll(':scope>.nsk-content-meta-info .floor-link-wrapper :is(.hot-badge,.pined-comment-badge)'))badge.remove();const floor=row.querySelector(':scope>.nsk-content-meta-info .floor-link');if(!floor)return;const stack=node('span','flow-discussion-floor'),tag=node('span','flow-discussion-origin-tag',r.data.pined?(r.data.hot?'已置顶 · 已列热门':'已置顶'):'已列热门');floor.before(stack);stack.append(floor,tag);}
 function record(data,row,source,original=false){
  if(!discussionData(data)||!data.floorIndex)return null;
  const old=records.get(data.floorIndex);if(old){if(old.data.commentId!==data.commentId||old.data.poster.uid!==data.poster.uid)throw Error('评论身份冲突');
   if(old.data.markdown!==data.markdown){const fresh=discussionCloneBody(doc,row,source,data.markdown);if(!fresh)throw Error('评论正文不完整');old.node.querySelector(':scope>.post-content').replaceWith(fresh);old.contextRow=null;old.data=data;old.refs=discussionRefs(fresh,route(),old.floor);}return old;}
  if(ids.has(data.commentId))throw Error('评论身份冲突');const body=row.querySelector(':scope>.post-content');if(!body)throw Error('评论正文不完整');
  const r={floor:data.floorIndex,data,node:row,source,original,promoted:original&&(data.hot||data.pined),refs:discussionRefs(body,route(),data.floorIndex)};
  row.dataset.flowFloor=String(r.floor);if(!original){row.dataset.flowDiscussionRemote='';row.id=String(r.floor);menuPoint(row);const a=row.querySelector('.floor-link');if(a)a.href=source;}
  records.set(r.floor,r);ids.set(data.commentId,r);return r;
 }
 function cleanView(){
  treeWindow?.observer?.disconnect();treeWindow=null;author.restoreRows();
  doc.dispatchEvent(new win.CustomEvent('flow-discussion-undock'));for(const undo of changes.splice(0).reverse())undo();
  for(const {node:n}of originals)n.remove();for(const r of records.values()){r.node.remove();r.contextRow=null;}for(const n of owned)n.remove();owned.clear();views.length=0;
  list?.classList.remove('flow-discussion-list');for(const [n,hidden]of pagers)n.hidden=hidden;pagers.clear();rendered=false;
 }
 async function mountMenus(){await bridge('mount',{key:session.key});contentChanged();}
 function ordinary(){progressive=null;if(!session||!list)return;const m=mark();cleanView();for(const {node:n,anchor,id}of originals){n.id=id;anchor.after(n);}const visible=new Set(originals.map(x=>x.node.dataset.commentId));for(const p of [...shownPages].sort((a,b)=>a-b))for(const f of pages.get(p)||[]){const r=records.get(f);if(!r||visible.has(String(r.data.commentId)))continue;visible.add(String(r.data.commentId));list.append(r.node);}busy(false);contentChanged();bridge('prune').catch(()=>{});ordinaryContexts();scrollRestore(m);syncAuthor();}
 function simplify(row,r,graph){const body=row.querySelector(':scope>.post-content'),parent=graph.parents.get(r.floor);if(!body)return;r.contextRow=null;
  if(parent){for(const {block,refs}of discussionQuoteBlocks(body,route(),r.floor)){
   // Keep a pure quote and unresolved context; there must be authored content left.
   const ownText=[...body.childNodes].filter(n=>n!==block&&n.nodeName!=='BLOCKQUOTE').some(n=>n.textContent.trim()||n.querySelector?.('img,video,audio'));
   if(!ownText||refs.some(ref=>ref.floor>0&&!records.has(ref.floor)))continue;
   if(!r.contextRow){r.contextRow=row.cloneNode(false);r.contextRow.append(body.cloneNode(true));}
   const p=node('p','flow-discussion-quote-reply');for(const ref of refs){if(p.childNodes.length)p.append(' ');if(prefs.showMentions&&ref.author){const a=node('a','', '@'+ref.author);a.href=route().origin+'/member?t='+encodeURIComponent(ref.author);p.append(a,' ');}const a=node('a','','#'+ref.floor);a.href=ref.url;p.append(a);}block.replaceWith(p);changes.push(()=>p.replaceWith(block));
  }}
  if(!prefs.showMentions){for(const a of discussionMentionHeads(body,route(),r.floor)){const previous=a.getAttribute('data-flow-discussion-redundant');a.setAttribute('data-flow-discussion-redundant','');changes.push(()=>previous===null?a.removeAttribute('data-flow-discussion-redundant'):a.setAttribute('data-flow-discussion-redundant',previous));}}
 }
 // Keep blocked placeholders while showing unblocked descendants.
 function blockNotice(text,floor,href,cls){const box=own(node('div',cls)),label=node('span','flow-discussion-block-label',text),icon=doc.createElementNS('http://www.w3.org/2000/svg','svg'),path=doc.createElementNS(icon.namespaceURI,'path');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');path.setAttribute('d','M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0M6 6l12 12');icon.append(path);label.prepend(icon);const link=node('a','flow-discussion-block-floor','#'+floor);link.href=href;box.append(label,link);return box;}
 function syncBlocks(){if(!session)return;const graph=treeWindow?.graph||discussionRelations([...records.values()]);let changed=false;
  for(const v of views){const blocked=v.r.node.classList.contains('blocked-comment');if(v.node!==v.r.node&&v.node.classList.contains('blocked-comment')!==blocked)v.node.classList.toggle('blocked-comment',blocked);
   const keepParent=blocked&&!!v.node.querySelector(':scope>.flow-discussion-children .content-item:not(.blocked-comment)'),notice=v.node.querySelector(':scope>.flow-discussion-block-notice');if(keepParent&&!notice){v.node.prepend(blockNotice('你已屏蔽该用户',v.r.floor,v.r.source,'flow-discussion-block-notice'));v.node.setAttribute('data-flow-block-placeholder','');changes.push(()=>v.node.removeAttribute('data-flow-block-placeholder'));changed=true;}else if(!keepParent&&notice){notice.remove();owned.delete(notice);v.node.removeAttribute('data-flow-block-placeholder');changed=true;}}
  const targets=views.filter(v=>v.featured);if(!rendered)for(const r of records.values())if(r.promoted&&r.node.isConnected&&!targets.some(v=>v.node===r.node))targets.push({r,node:r.node});
  for(const v of targets){const parent=records.get(graph.parents.get(v.r.floor)),box=v.node.querySelector(':scope>.flow-discussion-context');if(parent&&box&&box.classList.contains('flow-discussion-context-blocked')!==parent.node.classList.contains('blocked-comment')){box.remove();owned.delete(box);context(v.node,v.r,graph);changed=true;}}
  if(changed)contentChanged();
 }
 function context(row,r,graph){const parent=records.get(graph.parents.get(r.floor));if(!parent)return;if(parent.node.classList.contains('blocked-comment')){row.querySelector(':scope>.post-content')?.before(blockNotice('上文来自你已屏蔽的用户',parent.floor,parent.source,'flow-discussion-context flow-discussion-context-blocked'));return;}const body=discussionCloneBody(doc,parent.contextRow||parent.node,parent.source,parent.data.markdown);if(!body)return;
  // Only the parent's own content, never recursively copy its ancestry or signature.
  for(const {block}of discussionQuoteBlocks(body,route(),parent.floor))block.remove();
  // Remove only the copied structured header, leaving the parent's authored prose.
  for(const p of [...body.children]){if(p.tagName!=='P')break;const refs=discussionRefs({children:[p]},route(),parent.floor).direct;if(!refs.length)break;for(const ref of refs){ref.mention?.remove();ref.target?.remove();}const first=p.firstChild;if(first?.nodeType===3)first.textContent=first.textContent.replace(/^\s*(?:#\d+\s*)+/, '');if(!p.textContent.trim()&&!p.querySelector('img,video,audio'))p.remove();}
  if(!body.textContent.trim()&&!body.querySelector('img,video,audio'))return;
  body.className='flow-discussion-context-body';body.removeAttribute('id');body.removeAttribute('inert');const box=own(node('div','flow-discussion-context'));box.append(body);row.querySelector(':scope>.post-content').before(box);
 }
 function ordinaryContexts(){if(!prefs.enabled||rendered||!session)return;const graph=discussionRelations([...records.values()]);for(const r of records.values())if(r.promoted&&r.node.isConnected&&!r.node.querySelector(':scope>.flow-discussion-context'))context(r.node,r,graph);contentChanged();}
 async function fetchContexts(){if(!prefs.enabled||!session||task||contextController)return;const token=generation,controller=new win.AbortController();contextController=controller;try{
  const needed=new Set();if(session.page>1&&!doc.querySelector('.nsk-post>.content-item'))needed.add(1);for(const r of records.values())if(r.promoted){const target=[...r.refs.direct,...r.refs.quotes].filter(x=>x.floor>0&&x.floor<r.floor).sort((a,b)=>b.floor-a.floor)[0];if(target&&!records.has(target.floor)&&target.explicitPage&&target.page<=session.pages)needed.add(target.page);}
  for(const page of needed){if(controller.signal.aborted||task)break;if(!pages.has(page))await readPage(page,token,controller.signal);valid(token);ordinaryContexts();}
 }catch{/* Native fallback skips optional context, extra requests and warnings. */}finally{if(contextController===controller)contextController=null;}}
 function contextPages(){const needed=new Set();for(const r of records.values())if(r.promoted){const target=[...r.refs.direct,...r.refs.quotes].filter(x=>x.floor>0&&x.floor<r.floor).sort((a,b)=>b.floor-a.floor)[0];if(target&&!records.has(target.floor)&&target.explicitPage&&target.page<=session.pages&&!pages.has(target.page))needed.add(target.page);}return [...needed];}
 function readingSelection(){const selection=win.getSelection?.();return selection&&!selection.isCollapsed&&(list?.contains(selection.anchorNode)||list?.contains(selection.focusNode));}
 async function mergeProgressive(initial=false){
  const p=progressive;if(!p||p.token!==generation)return;p.dirty=true;if(p.work)return p.work;
  p.work=(async()=>{
   do{
    await new Promise(resolve=>win.requestAnimationFrame(resolve));valid(p.token);if(progressive!==p)return;
    if(editing()||readingSelection())return;p.dirty=false;
    if(p.ready&&!initial)while(pages.has(p.through+1))p.through++;
    const admitted=new Set();for(let page=1;page<=p.through;page++)for(const floor of pages.get(page)||[])admitted.add(floor);
    const upper=Math.max(0,...[...admitted].filter(f=>!records.get(f)?.promoted));
    const visible=[...records.values()].filter(r=>admitted.has(r.floor)&&(!r.promoted||r.floor<=upper||p.through===session.pages));
    const graph=discussionRelations([...records.values()]),selected=new Set(visible.map(r=>r.floor)),order=[],levels=new Map();
    const roots=visible.filter(r=>!selected.has(graph.parents.get(r.floor))).map(r=>r.floor).sort((a,b)=>a-b),stack=roots.map(f=>[f,f,0]).reverse();
    while(stack.length){const [floor,root,depth]=stack.pop();order.push(floor);levels.set(root,Math.max(levels.get(root)||0,depth));for(const child of [...(graph.children.get(floor)||[])].filter(f=>selected.has(f)).reverse())stack.push([child,root,depth+1]);}
    const anchor=mark();author.restoreRows();
    if(!p.ready){
     cleanView();list.classList.add('flow-discussion-list');p.nodes=new Map();p.children=new Map();
     const featured=[...records.values()].filter(r=>r.promoted).sort((a,b)=>Number(b.data.pined)-Number(a.data.pined));
     if(featured.length){const wrap=own(node('li','flow-discussion-featured')),title=node('div','flow-discussion-featured-title'),featuredList=node('ul','flow-discussion-featured-list');title.append(node('span','flow-discussion-featured-label',featured.some(r=>r.data.pined)?(featured.some(r=>r.data.hot)?'置顶 · 热门':'置顶'):'热门'));wrap.append(title,featuredList);list.append(wrap);
      for(const r of featured){r.node.id='flow-featured-'+r.floor;featuredList.append(r.node);views.push({r,node:r.node,featured:true});simplify(r.node,r,graph);context(r.node,r,graph);}
     }
     for(const pager of doc.querySelectorAll('.comment-container .nsk-pager')){const n=pager.closest('.flow-replies-pager')||pager;pagers.set(n,n.hidden);n.hidden=true;}
    }
    for(const floor of order){
     const r=records.get(floor),parent=selected.has(graph.parents.get(floor))?graph.parents.get(floor):null;let row=p.nodes.get(floor);
     if(!row){row=r.promoted?own(discussionClone(doc,r.node,r.source)):r.node;row.id=String(floor);row.dataset.flowFloor=String(floor);if(r.promoted){row.dataset.flowDiscussionRemote='';stripPromotedBadge(row,r);menuPoint(row);}p.nodes.set(floor,row);views.push({r,node:row,featured:false});simplify(row,r,graph);}
     let container=list;if(parent!==null){container=p.children.get(parent);if(!container){container=own(node('ul','flow-discussion-children'));p.nodes.get(parent).append(container);p.children.set(parent,container);}if(levels.has(parent))container.style.setProperty('--flow-discussion-nested-levels',String(Math.max(1,levels.get(parent)-1)));}
     const following=[...container.children].find(n=>n!==row&&n.matches('li.content-item')&&Number(n.dataset.flowFloor)>floor)||null;
     if(row.parentElement!==container||row.nextElementSibling!==following)container.insertBefore(row,following);
    }
    for(const [floor,container]of p.children)if(!container.children.length){container.remove();owned.delete(container);p.children.delete(floor);}
    treeWindow={graph,positions:new Map(order.map((f,i)=>[f,i+1])),count:order.length,total:order.length,attach(){}};
    syncBlocks();await mountMenus();valid(p.token);if(progressive!==p)return;
    p.ready=true;p.dirty ||= pages.has(p.through+1);p.firstReadyAt??=win.performance.now();rendered=true;busy(false);surface();scrollRestore(anchor);
    if(!p.jumped){p.jumped=jump(hashFloor());}
    initial=false;
   }while(p.dirty);
  })();
  try{await p.work;}finally{p.work=null;}
 }
 async function render(){
  if(!session||task?.controller.signal.aborted||editing())throw Error('回复框正在使用，稍后可继续整理');const m=mark();cleanView();const graph=discussionRelations([...records.values()]);list.classList.add('flow-discussion-list');
  const featured=[...records.values()].filter(r=>r.promoted).sort((a,b)=>Number(b.data.pined)-Number(a.data.pined));let featuredList;
  if(featured.length){const wrap=own(node('li','flow-discussion-featured')),title=node('div','flow-discussion-featured-title');title.append(node('span','flow-discussion-featured-label',featured.some(r=>r.data.pined)?(featured.some(r=>r.data.hot)?'置顶 · 热门':'置顶'):'热门'));featuredList=node('ul','flow-discussion-featured-list');wrap.append(title,featuredList);list.append(wrap);}
  const canonical=new Map(),children=new Map(),order=[],levels=new Map(),stack=graph.roots.map(floor=>[floor,floor,0]).reverse();
  while(stack.length){const [floor,root,depth]=stack.pop();order.push(floor);levels.set(root,Math.max(levels.get(root)||0,depth));const kids=graph.children.get(floor);if(kids)for(let i=kids.length-1;i>=0;i--)stack.push([kids[i],root,depth+1]);}
  for(const r of featured){
   r.node.id='flow-featured-'+r.floor;featuredList.append(r.node);views.push({r,node:r.node,featured:true});
   const row=discussionClone(doc,r.node,r.source);row.id=String(r.floor);row.dataset.flowFloor=String(r.floor);row.dataset.flowDiscussionRemote='';stripPromotedBadge(row,r);menuPoint(row);canonical.set(r.floor,own(row));
   simplify(r.node,r,graph);context(r.node,r,graph);
  }
  let count=0;
  const tree={graph,positions:new Map(order.map((f,i)=>[f,i+1])),get count(){return count;},total:order.length,attach(limit){
   for(const end=Math.min(limit,order.length);count<end;count++){
    const floor=order[count],r=records.get(floor),row=canonical.get(floor)||r.node,parent=graph.parents.get(floor);
    row.id=String(floor);canonical.set(floor,row);views.push({r,node:row,featured:false});
    if(parent){let ul=children.get(parent);if(!ul){ul=own(node('ul','flow-discussion-children'));if(levels.has(parent))ul.style.setProperty('--flow-discussion-nested-levels',String(Math.max(1,levels.get(parent)-1)));canonical.get(parent).append(ul);children.set(parent,ul);}ul.append(row);}else list.append(row);
    simplify(row,r,graph);
   }
   syncBlocks();
  }};
  treeWindow=tree;
  const batched=session.pages>DISCUSSION_MEDIUM_MAX&&tree.total>DISCUSSION_VIEW_BATCH;
  const target=hashFloor();tree.attach(batched&&!author.isEnabled()?Math.max(DISCUSSION_VIEW_BATCH,tree.positions.get(target)||0):Infinity);
  for(const p of doc.querySelectorAll('.comment-container .nsk-pager')){const n=p.closest('.flow-replies-pager')||p;pagers.set(n,n.hidden);n.hidden=true;}
  await mountMenus();if(treeWindow!==tree)return;rendered=true;busy(false);scrollRestore(m);if(target)jump(target);surface();
  if(tree.count<tree.total&&win.IntersectionObserver){
   tree.observer=new win.IntersectionObserver(entries=>{if(treeWindow===tree&&entries.some(e=>e.isIntersecting))moreTree();},{rootMargin:'400px 0px'});
   tree.observer.observe(footer);
  }
 }
 function hashFloor(){const hash=win.location.hash.slice(1),saved=hash.match(/^flow-comment-(\d+)$/);return saved?ids.get(Number(saved[1]))?.floor:Number(hash);}
 function revealThrough(limit){
  const tree=treeWindow;if(!rendered||!tree||tree.count>=Math.min(tree.total,limit))return;
  try{tree.attach(limit);if(tree.count>=tree.total){tree.observer?.disconnect();footer.hidden=true;}
   // Keep the synchronous acknowledgment; restore native reading on failure.
   mountMenus().then(()=>{if(treeWindow!==tree)return;if(bar)bar.dataset.flowDiscussionMetrics=JSON.stringify(inspect());
    if(tree.count<tree.total&&tree.observer){tree.observer.unobserve(footer);tree.observer.observe(footer);}
   }).catch(()=>treeFallback(tree));
  }catch{treeFallback(tree);}
 }
 function treeFallback(tree){if(treeWindow!==tree)return;error='整理未完成';paused=false;ordinary();surface();}
 function moreTree(){if(!editing()&&treeWindow)revealThrough(treeWindow.count+DISCUSSION_VIEW_BATCH);}
 function jump(floor){const limit=treeWindow?.positions.get(floor);if(limit)revealThrough(limit);const n=doc.getElementById(String(floor));if(!n||!list?.contains(n))return false;for(const b of n.classList.contains('blocked-comment')?[]:n.querySelectorAll(':scope>.flow-content-toggle[aria-expanded="false"]'))b.click();n.scrollIntoView?.({block:'start',behavior:'instant'});return true;}
 function syncAuthor(){if(list && root.hasAttribute('data-flow-style'))author.sync(list,headingRow,!!(rendered&&session&&!session.partial&&(!progressive||progressive.through===session.pages&&!progressive.dirty)),path+'|'+account);}
 function surface(){if(!bar)return;syncAuthor();const focused=doc.activeElement?.dataset?.flowDiscussionAction,appending=task?.kind==='append'||!!(progressive?.ready&&task?.kind==='auto');bar.replaceChildren();bar.hidden=true;if(!appending){footer.replaceChildren();footer.hidden=true;}if(heading){heading.hidden=!rendered;heading.textContent='· '+(progressive?.ready?new Set(views.map(v=>v.r.floor)).size:records.size);}
  if(progressIndicator){progressIndicator.hidden=task?.kind!=='manual'||!session;progressIndicator.max=session?.pages||1;progressIndicator.value=pages.size;progressIndicator.setAttribute('aria-label',`已读取${pages.size}页，共${session?.pages||0}页`);}
  if(task?.kind==='manual'){
   bar.hidden=false;
   const progress=node('span','flow-discussion-status',session?`${pages.size} / ${session.pages} 页`:'');
   const pauseButton=button('暂停',pause);
   pauseButton.dataset.flowDiscussionAction='暂停';
   bar.append(progress,pauseButton);
  }
  else if(prefs.enabled&&(!rendered||session?.partial)&&!task&&!initializing&&(attempted||session?.pages>DISCUSSION_AUTO_PAGES)){bar.hidden=false;if(error){const status=node('span','flow-discussion-status flow-discussion-error',error);status.title=error;bar.append(status);}bar.append(action(paused?'继续整理':attempted?'重新整理':'整理评论',()=>start()));}
  if(rendered&&treeWindow&&treeWindow.count<treeWindow.total)footer.hidden=false;
  if(rendered&&!records.size){footer.hidden=false;footer.textContent='暂无回复';}
  if(appending){
   footer.hidden=false;
   if(!footer.firstElementChild){
    const status=node('span','flow-discussion-next-loading'),ring=node('span','flow-discussion-next-ring');
    status.setAttribute('role','status');ring.setAttribute('aria-hidden','true');
    status.append(ring,'正在加载下一页评论');footer.replaceChildren(status);
   }
  }
  if(!rendered&&next&&next<=session?.pages&&!task&&!initializing&&(prefs.autoPagination||prefs.enabled)){footer.hidden=false;if(appendFailed){bar.hidden=false;bar.append(action('重试加载',()=>loadNext()));}}
  if(focused)bar.querySelector(`[data-flow-discussion-action="${focused}"]`)?.focus({preventScroll:true});
 }
 async function initialize(){if(session)return;if(initializing)return;initializing=true;const token=generation;try{
  let base;for(let attempt=0;attempt<12;attempt++){try{base=await bridge('snapshot');break;}catch(e){if(attempt===11)throw e;await queue.wait(80);valid(token);}}
  valid(token);const r=route();if(base.postId!==r?.postId||base.page!==r.page||!Number.isSafeInteger(base.pages)||base.pages<1||base.pages>10000)throw Error('分页信息不完整');session={...base,partial:true};
  const pageFloors=[];for(const n of [...list.children].filter(n=>n.matches('li.content-item'))){const data=base.comments.find(c=>String(c.commentId)===n.dataset.commentId);if(!data)throw Error('评论身份无法确认');const anchor=doc.createComment('Flow original comment');n.before(anchor);originals.push({node:n,anchor,id:n.id});const r=record(data,n,win.location.origin+path+'#'+data.floorIndex,true);if(r)pageFloors.push(r.floor);}
  pages.set(base.page,pageFloors);shownPages.add(base.page);next=base.page+1;
 }finally{initializing=false;}}
 async function readPage(page,token,signal,options={}){valid(token);const url=route().origin+'/post-'+session.postId+'-'+page;requests++;maxInFlight=Math.max(maxInFlight,queue.inspect().active+1);const text=await queue.read(url,{signal,perLane:true,...options});valid(token);if(signal.aborted)throw new win.DOMException('已取消','AbortError');const parsed=discussionPage(doc,text,url,session);
  if(totalBytes+text.length*2>26214400)throw Error('已达到本页内存保护上限');
  const rows=new Map(parsed.rows.map(n=>[n.dataset.commentId,n]));await bridge('register',{key:session.key,records:parsed.comments});valid(token);if(signal.aborted)throw new win.DOMException('已取消','AbortError');
  for(const data of parsed.comments)record(data,discussionClone(doc,rows.get(String(data.commentId)),url),url+'#'+data.floorIndex);
  await restoreTopic(parsed,url,token,signal);valid(token);
  if(!pages.has(page))totalBytes+=text.length*2;pages.set(page,[...new Set(parsed.comments.map(c=>c.floorIndex))]);session.pages=Math.max(session.pages,parsed.pages);surface();if(progressive?.ready&&session.pages<=DISCUSSION_AUTO_PAGES)await mergeProgressive();
 }
 function cancel(){generation++;contextController?.abort();contextController=null;task?.controller.abort();task=null;win.clearTimeout(guard);guard=0;busy(false);}
 function pause(){cancel();paused=true;error='';ordinary();surface();}
 async function start(automatic=false,remaining=autoTimeout){if(disposed||task||initializing)return;contextController?.abort();contextController=null;pagesReadyAt=null;attempted=true;paused=false;error='';const token=generation,t={kind:automatic?'auto':'manual',controller:new win.AbortController(),start:Date.now()};task=t;busy(true);surface();
  if(!automatic)progressive=null;
  if(automatic)guard=win.setTimeout(()=>{if(task!==t)return;const keep=progressive?.ready&&rendered;cancel();error='整理未完成';paused=false;if(!keep)ordinary();surface();},remaining);
  try{await initialize();valid(token);if(t.controller.signal.aborted)return;
   if(automatic&&session.pages>DISCUSSION_AUTO_PAGES)throw Error('');
   if(automatic&&session.page===1){progressive={token,through:1,ready:false,dirty:false,work:null};await Promise.all(contextPages().map(page=>readPage(page,token,t.controller.signal)));valid(token);await mergeProgressive(true);valid(token);if(pages.has(2))await mergeProgressive();}
   const maxParallel=Math.max(1,concurrency);
   let nextSerialStart=Date.now()+serialPause;
   const pending=new Map(),failures=new Map(),running=new Map();let fatal=null;
   const addMissing=()=>{for(let p=1;p<=session.pages;p++)if(!pages.has(p)&&!pending.has(p)&&!running.has(p))pending.set(p,0);};addMissing();
   while(true){valid(token);if(t.controller.signal.aborted)throw new win.DOMException('已取消','AbortError');if(fatal)throw fatal;
    if(automatic&&session.pages>DISCUSSION_AUTO_PAGES)throw Error('');
    addMissing();if(!pending.size&&!running.size)break;
    // Drain the first six pages (including parsing and registration) before reading the tail.
    // A manual retry of a short post, growth past 30 pages or a rate limit switches to serial.
    const mediumHead=!automatic && session.pages>DISCUSSION_AUTO_PAGES && session.pages<=DISCUSSION_MEDIUM_MAX
      && !queue.inspect().strikes && [...pending.keys(),...running.keys()].some(page=>page<=DISCUSSION_PARALLEL_HEAD);
    const serial=!automatic && !mediumHead;
    const eligible=mediumHead?[...pending].filter(([page])=>page<=DISCUSSION_PARALLEL_HEAD):[...pending];
    const slots=serial?1:maxParallel;
    for(const [page,at] of eligible){
     if(running.size>=slots)break;
     if(at>Date.now())continue;
     pending.delete(page);
     const work=(async()=>{
       if(serial && nextSerialStart>Date.now())await queue.wait(nextSerialStart-Date.now(),t.controller.signal);
       await readPage(page,token,t.controller.signal,{rateLimitGap:automatic?1000:3000});
     })()
      .then(()=>failures.delete(page))
      .catch(error=>{
       if(t.controller.signal.aborted)return;
       if(automatic||!error.retryable){fatal=error;return;}
       const count=(failures.get(page)||0)+1;
       failures.set(page,count);
       const backoff=count<=3?[2000,5000,15000][count-1]:Math.min(300000,30000*2**Math.min(count-4,4));
       const retryAt=Math.max(error.retryAt||0,Date.now()+(error.status===429?0:backoff));
       pending.set(page,retryAt);
      }).finally(()=>{nextSerialStart=Date.now()+serialPause;running.delete(page);});
     running.set(page,work);
    }
    if(running.size)await Promise.race(running.values());else await queue.wait(Math.min(300000,Math.max(1,Math.min(...eligible.map(([,at])=>at))-Date.now())),t.controller.signal);
   }
   if(fatal)throw fatal;valid(token);pagesReadyAt=win.performance.now();session.partial=false;if(progressive)await mergeProgressive();else await render();valid(token);
  }catch(e){if(token!==generation)return;t.controller.abort();if(session)session.partial=true;error=e.message?discussionFailureText(e):'';paused=!automatic&&!discussionFailureRestart(e);if(!(automatic&&progressive?.ready&&rendered))ordinary();}
  finally{if(task===t){elapsedMs+=Date.now()-t.start;task=null;win.clearTimeout(guard);guard=0;busy(false);surface();if(bar)bar.dataset.flowDiscussionMetrics=JSON.stringify(inspect());}}
 }
 async function loadNext(){if(disposed||task||initializing||rendered||!(prefs.autoPagination||prefs.enabled)||!next||next>session?.pages)return;const token=generation,t={kind:'append',controller:new win.AbortController()};task=t;appendFailed=false;error='';surface();try{if(!pages.has(next))await readPage(next,token,t.controller.signal);valid(token);shownPages.add(next++);ordinary();await mountMenus();}catch(e){if(token===generation){appendFailed=true;}}finally{if(task===t){task=null;surface();}}}
 function settingsRoot(){if(root.dataset.flowCollapseLong!==String(prefs.collapseLong))root.dataset.flowCollapseLong=String(prefs.collapseLong);try{win.localStorage.setItem('flowDiscussionEnabledHintV2',String(prefs.enabled));}catch{}contentChanged();}
 function mount(){blockObserver=new win.MutationObserver(events=>{if(events.some(e=>e.target.matches('.content-item')&&/(?:^|\s)blocked-comment(?:\s|$)/.test(e.oldValue||'')!==e.target.classList.contains('blocked-comment')))syncBlocks();});blockObserver.observe(list,{subtree:true,attributes:true,attributeFilter:['class'],attributeOldValue:true});loadingIndicator=node('div','flow-discussion-loading-state','加载中…');loadingIndicator.dataset.flowOwned='';loadingIndicator.setAttribute('role','status');loadingIndicator.hidden=true;list.before(loadingIndicator);progressIndicator=node('progress','flow-discussion-progress');progressIndicator.dataset.flowOwned='';progressIndicator.hidden=true;list.before(progressIndicator);bar=node('div','flow-discussion-toolbar');bar.dataset.flowOwned='';bar.hidden=true;bar.setAttribute('aria-live','polite');footer=node('div','flow-discussion-more');footer.dataset.flowOwned='';footer.hidden=true;list.after(footer);heading=node('span','flow-discussion-count');heading.hidden=true;headingRow=node('div','flow-discussion-heading-tools');headingRow.dataset.flowOwned='';headingRow.append(heading,bar);list.parentElement.append(headingRow);discussionLayoutState(list.parentElement);}
 function sync(){if(disposed||!root.hasAttribute('data-flow-style'))return;if(!loaded){if(!loading){loading=true;Promise.resolve(storage?.get(DISCUSSION_KEY)).then(s=>{if(disposed)return;prefs=discussionSettings(s?.[DISCUSSION_KEY]);loaded=true;settingsRoot();sync();}).catch(()=>{loaded=true;busy(false);});}return;}if(!route()){author.reset();busy(false);return;}
  topicEntry();
  if(!(prefs.enabled||prefs.autoPagination)){author.sync(doc.querySelector('ul.comments'),null,false,win.location.pathname+'|'+accountMarker());busy(false);return;}
  const found=doc.querySelector('ul.comments');if(!found)return;if(list===found&&bar?.isConnected){if(path!==win.location.pathname||account!==accountMarker())reset();else if(!initializing)syncAuthor();return;}
  if(list)reset();list=found;path=win.location.pathname;account=accountMarker();mount();if(prefs.enabled)busy(true);
  const initToken=generation,initStart=Date.now();if(prefs.enabled)guard=win.setTimeout(()=>{if(initToken!==generation||!initializing)return;cancel();attempted=true;error='整理未完成';surface();},autoTimeout);
  initialize().then(()=>{if(initToken!==generation||!session)return;win.clearTimeout(guard);if(prefs.enabled&&session.pages<=DISCUSSION_AUTO_PAGES){start(true,Math.max(1,autoTimeout-(Date.now()-initStart)));}else{busy(false);surface();ordinaryContexts();fetchContexts();}}).catch(e=>{if(initToken!==generation)return;busy(false);attempted=true;error=discussionFailureText(e);surface();});
 }
 function restore(){cancel();ordinary();}
 function reset(){reports.sync(false);author.reset();blockObserver?.disconnect();blockObserver=null;cancel();ordinary();resetTopic();for(const n of owned)n.remove();owned.clear();for(const {node:n,anchor,id}of originals){n.id=id;anchor.replaceWith(n);delete n.dataset.flowFloor;}for(const r of records.values())if(!r.original)r.node.remove();originals.length=0;records.clear();ids.clear();pages.clear();shownPages.clear();bar?.remove();footer?.remove();headingRow?.remove();loadingIndicator?.remove();progressIndicator?.remove();discussionLayoutState(list?.parentElement);list?.removeAttribute('aria-busy');list=bar=footer=heading=headingRow=loadingIndicator=progressIndicator=null;author.reset();session=null;attempted=paused=rendered=initializing=false;error='';appendFailed=false;totalBytes=0;next=0;pagesReadyAt=null;bridge('reset').catch(()=>{});contentChanged();}
 function dispose(){if(disposed)return;disposed=true;doc.removeEventListener('DOMContentLoaded',contentChanged);reset();}
 function settingsChanged(value){if(disposed)return;const before=prefs;prefs=discussionSettings(value);loaded=true;settingsRoot();if(before.enabled!==prefs.enabled){reset();sync();}else if(rendered){if(progressive){progressive.ready=false;mergeProgressive().catch(()=>{ordinary();surface();});}else render().catch(()=>{ordinary();surface();});}else if(!prefs.enabled&&!prefs.autoPagination)reset();else sync();}
 function inspect(){return {pages:pages.size,total:session?.pages,records:records.size,rendered,view:rendered?'tree':'native',running:!!task,displayed:rendered?treeWindow?.count:undefined,displayedPages:progressive?.ready?progressive.through:undefined,firstReadyAt:progressive?.firstReadyAt,partial:session?.partial??true,requests,maxInFlight,elapsedMs,pagesReadyAt,mode:task?.kind||null,next,cooldown:queue.inspect()};}
 win.addEventListener('scroll',()=>{if(appendFailed||editing()||!footer||footer.hidden||footer.getBoundingClientRect().top>=win.innerHeight+200)return;if(rendered)moreTree();else loadNext();},{passive:true});
 // Native Find/Print and the author filter must see the entire collected thread.
 win.addEventListener('beforeprint',()=>revealThrough(Infinity),true);
 doc.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f')revealThrough(Infinity);},true);
 doc.addEventListener('focusout',()=>{const t=treeWindow;if(t?.observer&&t.count<t.total){t.observer.unobserve(footer);t.observer.observe(footer);}});
 const resumeMerge=()=>{if(progressive?.dirty&&progressive.token===generation)mergeProgressive().catch(()=>{if(progressive?.token===generation)treeFallback(treeWindow);});};
 doc.addEventListener('focusout',resumeMerge);doc.addEventListener('selectionchange',resumeMerge);doc.addEventListener('click',resumeMerge);
 doc.addEventListener('click',e=>{if(session&&e.target.closest?.('[title="临时显示Block内容"]')){win.queueMicrotask(()=>{if(!session||doc.querySelector('.blocked-comment,.blocked-post'))return;for(const r of records.values())r.node.classList.remove('blocked-comment');syncBlocks();});}if(!rendered||e.button>0||e.ctrlKey||e.metaKey||e.shiftKey)return;const a=e.target.closest?.('a[href]');if(!a||!list.contains(a))return;try{const u=new URL(a.href),r=discussionRoute(u);if(r?.postId===session.postId&&u.origin===win.location.origin&&/^#\d+$/.test(u.hash)&&jump(Number(u.hash.slice(1)))){e.preventDefault();win.history.replaceState(null,'',win.location.pathname+win.location.search+u.hash);}}catch{}});
 win.addEventListener('hashchange',()=>{if(rendered)jump(hashFloor());});
 return {sync,reset,dispose,restore,start,loadNext,settingsChanged,inspect,queue};
}
