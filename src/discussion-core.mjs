export const DISCUSSION_FAILURE_MESSAGES=Object.freeze({
 rateLimit:'请求过于频繁，请稍后重试',
 verification:'请先完成原站验证',
 pageData:'分页数据异常，请稍后重试',
 login:'请先登录原站',
 forbidden:'原站拒绝访问，请稍后重试',
 accountChanged:'登录状态已变化，请刷新页面',
 pageChanged:'页面或登录状态已变化，请刷新'
});
export function discussionError(message,code='pageData',restart=false){return Object.assign(Error(message),{discussionCode:code,discussionRestart:restart});}
export function discussionFailureText(error){
 const m=DISCUSSION_FAILURE_MESSAGES;
 if(error?.challenge)return m.verification;
 if(error?.status===429)return m.rateLimit;
 if(error?.status===401)return m.login;
 if(error?.status===403)return m.forbidden;
 if(Object.hasOwn(m,error?.discussionCode))return m[error.discussionCode];
 if(['评论数据不完整','评论身份冲突','评论正文不完整','评论身份无法确认','分页信息不完整'].includes(error?.message))return m.pageData;
 return /回复框/.test(error?.message||'')?'回复框正在使用':/暂时无法继续|网络持续/.test(error?.message||'')?'暂时无法继续':'整理未完成';
}
export function discussionFailureRestart(error){return !!(error?.challenge||error?.discussionRestart||error?.status===401||error?.status===403);}
// document-local data and explicit reply relationships.
export function discussionRoute(url){const u=new URL(url),m=u.pathname.match(/^\/post-(\d+)-(\d+)\/?$/);return m?{postId:Number(m[1]),page:Number(m[2]),explicitPage:true,origin:u.origin,url:u.origin+u.pathname.replace(/\/$/,'')}:null;}
export function discussionData(data){
  if(!data||!Number.isSafeInteger(data.commentId)||!Number.isSafeInteger(data.floorIndex)||data.floorIndex<0||typeof data.markdown!=='string'||data.markdown.length>2097152||!data.poster||typeof data.poster.name!=='string'||!Number.isSafeInteger(data.poster.uid)||!data.time?.createdDate)return null;
  return data;
}
function nativeQuoteHeader(paragraph, refs) {
  // Only the native linked header before its line break can simplify a quote.
  if (!refs.length || refs.some(ref => !ref.mention || !ref.target)) return false;
  const lineBreak = paragraph.querySelector('br');
  if (!lineBreak) return false;
  const header = paragraph.ownerDocument.createRange();
  header.setStartAfter(refs.at(-1).target);
  header.setEndBefore(lineBreak);
  // The date is display text, so accept year-first and year-last locale orders.
  return /^\s*发布于\s*(?:\d{4}([/-])\d{1,2}\1\d{1,2}|\d{1,2}([/-])\d{1,2}\2\d{4})(?:[,，\s]+(?:[上下]午\s*)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?\s*$/i.test(header.toString());
}
function scanDiscussionRefs(body,route,floor){
  const direct=[],quotes=[],quoteBlocks=[];
  function head(p){
    if(!p)return [];
    const tokens=[];function walk(n){for(const c of n.childNodes){if(c.nodeType===3){if(c.textContent.trim())tokens.push({text:c.textContent.trim()});}else if(c.tagName==='A')tokens.push({anchor:c});else if(['EM','STRONG','SPAN','BR'].includes(c.tagName))walk(c);else tokens.push({text:'stop'});}}walk(p);
    const result=[];for(let i=0;i<tokens.length;){let a=null,b=tokens[i++];
      if(b?.anchor?.textContent.trim().startsWith('@')){a=b.anchor;b=tokens[i++];}
      // Plain leading #floor tokens are intentional references; stop at authored prose.
      if(b?.text){const match=b.text.match(/^(#\d+(?:\s+#\d+)*)(?=\s|$)/);if(!match)break;for(const token of match[1].matchAll(/#(\d+)/g)){const n=Number(token[1]);if(n>=floor)break;result.push({floor:n,author:null,url:route.origin+'/post-'+route.postId+'-'+Math.max(1,Math.ceil(n/10))+'#'+n,page:Math.max(1,Math.ceil(n/10))});}break;}
      b=b?.anchor;if(!b)break;
      try{const member=a?new URL(a.getAttribute('href'),route.url):null,u=new URL(b.getAttribute('href'),route.url),m=u.pathname.match(/^\/post-(\d+)-(\d+)\/?$/),n=Number(u.hash.slice(1));
        if((member&&(member.origin!==route.origin||member.pathname!=='/member'||!member.searchParams.has('t')))||u.origin!==route.origin||!m||Number(m[1])!==route.postId||!/^#\d+$/.test(u.hash)||!Number.isSafeInteger(n)||n<0||n>=floor||b.textContent.trim()!=='#'+n)break;
        result.push({floor:n,author:member?.searchParams.get('t')||null,url:u.href,page:Number(m[2]),explicitPage:true,mention:a,target:b});
      }catch{break;}
    }return result;
  }
  const blocks=[...body.children];for(const block of blocks){if(block.tagName!=='P')break;const r=head(block);if(!r.length)break;direct.push(...r);}
  for(const block of blocks){if(block.tagName!=='BLOCKQUOTE'){if(!direct.length)break;continue;}const p=block.querySelector(':scope>p'),refs=head(p);quotes.push(...refs);
    // NS's native quote header; ordinary Markdown quotes keep their content.
    if(nativeQuoteHeader(p,refs))quoteBlocks.push({block,refs});
  }
  const unique=list=>[...new Map(list.map(r=>[r.floor,r])).values()];return {direct:unique(direct),quotes:unique(quotes),quoteBlocks};
}
export function discussionRefs(body,route,floor){const {direct,quotes}=scanDiscussionRefs(body,route,floor);return {direct,quotes};}
export function discussionMentionHeads(body,route,floor){return scanDiscussionRefs(body,route,floor).direct.filter(ref=>ref.floor>0&&ref.mention).map(ref=>ref.mention);}
export function discussionQuoteBlocks(body,route,floor){return scanDiscussionRefs(body,route,floor).quoteBlocks;}
// Return only redundant leading relationship nodes. Never replace authored HTML.
export function discussionRedundantHeads(body,route,floor,target){
  const hidden=new Set(),paragraphs=[];
  for(const p of body.children){
    if(p.tagName!=='P')break;
    const refs=discussionRefs({children:[p]},route,floor).direct;
    if(refs.length!==1||refs[0].floor!==target.floor||refs[0].author!==target.author)break;
    const anchors=[...p.querySelectorAll('a')].slice(0,2);anchors.forEach(n=>hidden.add(n));paragraphs.push(p);
    let prefix=true;const walk=n=>{for(const c of n.childNodes){if(!prefix)break;if(hidden.has(c))continue;if(c.nodeType===3){if(c.textContent.trim())prefix=false;}else if(c.tagName==='BR')hidden.add(c);else if(['EM','STRONG','SPAN'].includes(c.tagName))walk(c);else prefix=false;}};walk(p);
  }
  if(!hidden.size)return [];
  const inside=n=>{for(let p=n.parentElement;p&&p!==body;p=p.parentElement)if(hidden.has(p))return true;return false;};
  const hasContent=node=>{const walker=body.ownerDocument.createTreeWalker(node,4);let text='';while(walker.nextNode())if(!inside(walker.currentNode))text+=walker.currentNode.textContent;return !!text.trim()||[...node.querySelectorAll('img,video,audio,iframe,svg,hr')].some(n=>!inside(n));};
  if(!hasContent(body))return []; // A pure reference must not become a blank reply.
  for(const p of paragraphs)if(!hasContent(p))hidden.add(p);
  return [...hidden];
}
export function discussionRelations(records){
  const floors=new Map(records.map(r=>[r.floor,r])),children=new Map(),roots=[],parents=new Map(),related=new Map(),targets=new Map();
  for(const r of records){const valid=refs=>refs.filter(x=>x.floor>0&&x.floor<r.floor);const d=valid(r.refs.direct),q=valid(r.refs.quotes);
    targets.set(r.floor,[...new Map([...d,...q].map(x=>[x.floor,x])).values()]);
    const highest=Math.max(0,...targets.get(r.floor).map(x=>x.floor)),parent=highest&&floors.has(highest)?highest:null;parents.set(r.floor,parent);
    if(parent!==null){if(!children.has(parent))children.set(parent,[]);children.get(parent).push(r.floor);}else roots.push(r.floor);
  }
  for(const [parent]of children)if(!floors.has(parent))roots.push(parent);
  roots.sort((a,b)=>a-b);for(const a of children.values())a.sort((x,y)=>x-y);
  // Iterative traversal avoids call-stack overflow for a long reply chain.
  const descendants=f=>{const result=[],stack=[...(children.get(f)||[])].reverse();while(stack.length){const n=stack.pop();result.push(n);stack.push(...[...(children.get(n)||[])].reverse());}return result;};
  return {floors,children,roots,parents,related,targets,descendants};
}
export function discussionPage(doc,text,url,expected){
  if(new TextEncoder().encode(text).byteLength>2097152)throw Error('单页内容超过保护上限');
  const parsed=new doc.defaultView.DOMParser().parseFromString(text,'text/html'),encoded=parsed.querySelector('#temp-script')?.textContent.trim();
  if(!encoded||!/^[A-Za-z0-9+/=\s]+$/.test(encoded))throw discussionError('页面不是可读取的帖子，已停止');
  let config;try{config=JSON.parse(decodeURIComponent(Array.from(doc.defaultView.atob(encoded),c=>'%'+c.charCodeAt(0).toString(16).padStart(2,'0')).join('')));}catch{throw discussionError('帖子数据无法解析');}
  const p=config?.postData,route=discussionRoute(url);if(!route||route.postId!==expected.postId||p?.postId!==expected.postId||p.postPage!==route.page||!Number.isSafeInteger(p.postPageCount)||p.postPageCount<1||p.postPageCount>10000)throw discussionError('帖子或分页信息不匹配，已停止','pageData',true);
  if(String(config.user?.member_id||0)!==expected.account)throw discussionError('登录身份已变化，已停止','accountChanged',true);
  const rows=[...parsed.querySelectorAll('ul.comments>li.content-item')],comments=Array.isArray(p.comments)?p.comments.filter(c=>c.floorIndex>0):[];
  if(!Array.isArray(p.comments)||comments.some(c=>!discussionData(c))||rows.some(n=>!comments.some(c=>String(c.commentId)===n.dataset.commentId)))throw discussionError('评论结构不匹配，已停止');
  for(const c of comments)if(!rows.some(n=>String(c.commentId)===n.dataset.commentId))throw discussionError('评论数据与正文不完整');
  // Page one owns the topic; keep it separate from the reply graph and counts.
  let topic=null;
  if(route.page===1){
    const main=p.comments.filter(c=>c.floorIndex===0),items=[...parsed.querySelectorAll('.nsk-post>.content-item')];
    if(main.length||items.length){
      const data=main[0],row=items[0];
      if(main.length!==1||items.length!==1||!discussionData(data)||String(data.commentId)!==row?.dataset.commentId||!row.querySelector(':scope>.post-content'))throw discussionError('主帖数据与正文不完整');
      topic={data,row,blocked:!!data.blocked||!!row.closest('.blocked-post')};
    }
  }
  return {page:p.postPage,pages:p.postPageCount,comments,rows,route,topic};
}
export function discussionClone(doc,row,source){
  return sanitizeDiscussionCopy(doc.importNode(row,true),source);
}
export function discussionCloneBody(doc,row,source,markdown=''){
  // A row can already own an entire reply tree. Import only its direct article.
  const body=Array.from(row.children).find(n=>n.classList.contains('post-content'));
  if(!body)return null;
  const shell=doc.createElement('div');shell.append(doc.importNode(body,true));
  restoreDiscussionAnsi(shell,markdown);
  // Treat the article itself as an untrusted descendant, exactly as in a full-row copy.
  return sanitizeDiscussionCopy(shell,source).firstElementChild;
}
function restoreDiscussionAnsi(copy,markdown){
  const targets=[...copy.querySelectorAll('pre>code.language-ansi,.terminal-container.embedMode')].filter(n=>n.matches('code')||n.querySelector('.xterm-wrapper>.xterm'));
  if(!targets.some(n=>!n.matches('code'))||typeof markdown!=='string'||markdown.length>2097152)return;
  const blocks=[];let fence=null,lines=[];
  const finish=()=>{if(fence?.ansi)blocks.push({text:lines.join('\n'),quotes:fence.quotes});fence=null;lines=[];};
  const unquote=(value,count=Infinity)=>{let quotes=0,match;while(quotes<count&&(match=/^ {0,3}> ?/.exec(value))){value=value.slice(match[0].length);quotes++;}return {value,quotes};};
  for(const original of markdown.split(/\r?\n/)){
    let line=original;
    if(fence){
      const quoted=unquote(line,fence.quotes);line=quoted.value;
      if(quoted.quotes<fence.quotes||(fence.listIndent&&line.trim()&&!line.startsWith(' '.repeat(fence.listIndent))))finish();
      else{
        line=line.slice(Math.min(fence.listIndent,line.match(/^ */)[0].length));
        const end=/^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
        if(end&&end[1][0]===fence.char&&end[1].length>=fence.length)finish();
        else if(fence.ansi)lines.push(line.slice(Math.min(fence.indent,line.match(/^ */)[0].length)));
        continue;
      }
    }
    const quoted=unquote(original);line=quoted.value;
    const list=/^ {0,3}(?:[-+*]|\d{1,9}[.)]) {1,4}(?=\S)/.exec(line),listIndent=list?.[0].length||0;
    if(list)line=line.slice(listIndent);
    const start=/^( {0,3})(`{3,}|~{3,})([^\r\n]*)$/.exec(line);
    if(start&&!(start[2][0]==='`'&&start[3].includes('`')))fence={char:start[2][0],length:start[2].length,ansi:start[3].trim().split(/\s/)[0]==='ansi',quotes:quoted.quotes,listIndent,indent:start[1].length};
  }
  finish();
  const quoteDepth=node=>{let count=0;for(let p=node.parentElement;p&&p!==copy;p=p.parentElement)if(p.tagName==='BLOCKQUOTE')count++;return count;};
  if(blocks.length!==targets.length||targets.some((n,i)=>quoteDepth(n)!==blocks[i].quotes))return;
  // Rebuild native terminal copies from their matching source blocks.
  targets.forEach((target,index)=>{if(target.matches('code'))return;const pre=copy.ownerDocument.createElement('pre'),code=copy.ownerDocument.createElement('code');code.className='language-ansi';code.textContent=blocks[index].text;pre.append(code);target.replaceWith(pre);});
}
function sanitizeDiscussionCopy(copy,source){
  const allowed=new Set('LI DIV SPAN P A ARTICLE SECTION BLOCKQUOTE PRE CODE EM STRONG B I U S DEL BR HR UL OL TABLE THEAD TBODY TR TD TH IMG TIME H1 H2 H3 H4 H5 H6 DETAILS SUMMARY SUP SUB'.split(' '));
  for(const node of [...copy.querySelectorAll('*')]){
    if(!allowed.has(node.tagName)||node.matches('.comment-menu,.comment-menu-mount,.flow-content-toggle,[data-flow-owned]')){node.remove();continue;}
    const presentation=[];if(node.closest('.signature'))for(const key of ['color','background-color','font-weight','font-style','text-decoration','opacity','border-top-color','border-top-style','border-top-width']){const value=node.style.getPropertyValue(key);if(value&&!/url\s*\(|expression|var\s*\(/i.test(value))presentation.push([key,value]);}
    // Native ANSI uses inert decimal markers for control characters, not executable attributes.
    const ansi=node.matches('pre>code.language-ansi>span')&&/^\d{1,3}$/.test(node.dataset.ansicode||'')&&Number(node.dataset.ansicode)<=127;
    for(const attr of [...node.attributes])if(!['class','href','src','alt','title','datetime','width','height','colspan','rowspan','open'].includes(attr.name)&&!(ansi&&attr.name==='data-ansicode'))node.removeAttribute(attr.name);
    for(const [key,value]of presentation)node.style.setProperty(key,value);
    for(const key of ['href','src'])if(node.hasAttribute(key)){try{const u=new URL(node.getAttribute(key),source);if(!['https:','http:'].includes(u.protocol))node.removeAttribute(key);else node.setAttribute(key,u.href);}catch{node.removeAttribute(key);}}
    if(node.tagName==='IMG'){node.loading='lazy';node.decoding='async';node.classList.remove('skeleton');}
    if(node.tagName==='A')node.rel='noopener noreferrer';
  }
  for(const a of [...copy.attributes])if(!['class','data-comment-id','id'].includes(a.name))copy.removeAttribute(a.name);
  // Cloning drops tab listeners; raw ANSI copies must initialize their own tab controls.
  for(const tabs of copy.querySelectorAll('.nsk-magic-tabs'))if(tabs.querySelector('pre>code.language-ansi'))tabs.classList.remove('enabled','flow-nq-tabs');
  copy.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));for(const n of [copy,...copy.querySelectorAll('*')])n.classList.remove('flow-fold-body','flow-content-collapsed','flow-fold-article');return copy;
}
