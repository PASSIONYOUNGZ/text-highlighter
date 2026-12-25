// ==UserScript==
// @name         划取高亮
// @name:zh-CN   划取高亮
// @name:en      Text Highlighter
// @namespace    https://github.com/PASSIONYOUNGZ/text-highlighter
// @version      1.0.0
// @description  划选文字高亮、写笔记和星标。按原文位置管理标注，重开页面自动恢复，支持本地备份。
// @description:zh-CN 划选文字高亮、写笔记和星标。按原文位置管理标注，重开页面自动恢复，支持本地备份。
// @description:en Highlight text, annotate and star passages, jump back to them and restore them on your next visit. Local backups included.
// @author       PASSIONYOUNGZ
// @license      MIT
// @match        https://*/*
// @match        http://*/*
// @inject-into  content
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==
// 划取高亮 · Text Highlighter v1.0.0 | MIT | PASSIONYOUNGZ
// Shared runtime for generated reading pages and the userscript.
(() => {
  'use strict';
  const embedded = document.currentScript?.dataset.txhl;
  const user = !embedded;
  if (window.top !== window || !document.body || !(document instanceof HTMLDocument)) return;
  if (user && document.querySelector('script[data-txhl]')) return;
  if (document.querySelector('txhl-reader')) return;
  const host = document.createElement('txhl-reader');
  const shadow = host.attachShadow({mode: user ? 'closed' : 'open'});
  const langKey='txhl:language';
  let lang;
  try { lang=user?GM_getValue(langKey,''):localStorage.getItem(langKey); } catch {}
  let zh=lang?lang==='zh':/^zh/i.test(navigator.language);
  const L=(cn,en)=>zh?cn:en;
  const palette = {sun:'明黄', mint:'薄荷', rose:'樱粉', sky:'天蓝'};
  const ink = {sun:'#ffe578', mint:'#98ebc4', rose:'#ffbbcf', sky:'#abd9ff'};
  const native = !!(globalThis.CSS?.highlights && globalThis.Highlight);
  const rangeNames = Object.keys(ink).concat(['note','focus']);
  const skip = 'input,textarea,select,option,button,script,noscript,style,template,svg,canvas,video,audio,iframe,[contenteditable]:not([contenteditable=false]),[role=textbox],[hidden],[inert],[aria-hidden=true],[data-txhl-ignore],txhl-reader';
  const clean = s => s.replace(/\s/g,'');
  function signature(s) {
    let a=2166136261, b=5381;
    for (let i=0; i<s.length; i++) {
      const c=s.charCodeAt(i);
      a=Math.imul(a^c,16777619);
      b=Math.imul(b,33)^c;
    }
    return (a>>>0).toString(36)+'-'+(b>>>0).toString(36);
  }
  function pageKey() {
    if (embedded) return 'txhl:1:doc:'+embedded;
    const u=new URL(location.href);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_.*|gclid|fbclid|msclkid)$/i.test(k)) u.searchParams.delete(k);
    if (!/^#(!|\/)/.test(u.hash)) u.hash='';
    u.username=u.password='';
    return 'txhl:1:web:'+signature(u.href);
  }
  const id = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2);
  const valid = m => m && typeof m.id==='string' && /^[a-z0-9-]{6,64}$/i.test(m.id) &&
    Object.hasOwn(ink,m.color) && typeof m.color==='string' && typeof m.star==='boolean' &&
    typeof m.note==='string' && m.note.length<=6000 && typeof m.quote==='string' &&
    m.quote.length<=12000 && !!clean(m.quote) && typeof m.left==='string' && m.left.length<=48 &&
    typeof m.right==='string' && m.right.length<=48 && Number.isSafeInteger(m.pos) && m.pos>=0 &&
    typeof m.page==='string' && m.page.length<=64 && Number.isFinite(m.time);
  function decode(s) {
    const data=JSON.parse(s);
    if (data?.version!==1 || !Array.isArray(data.marks) || !data.marks.every(valid) ||
      new Set(data.marks.map(x=>x.id)).size!==data.marks.length) throw Error('Invalid backup');
    return data;
  }
  let key=pageKey(), marks=[], baseline=null, dirty=false, blocked=false;
  let located=new Map(), reconnect=null, draft=null, lastFocus, dragging=false;
  let filter='all', selectionTimer, refreshTimer, messageTimer, flashTimer;
  const get = () => user ? GM_getValue(key,null) : localStorage.getItem(key);
  const json = () => JSON.stringify({version:1,key,marks});
  function read() {
    blocked=false;
    try {
      baseline=get();
      const state=baseline ?? document.querySelector('script#txhl-snapshot')?.textContent;
      marks=state && (!user || baseline!=null) ? decode(state).marks : [];
    } catch {
      blocked=true;
      marks=[];
      if (embedded) {
        try { marks=decode(document.querySelector('script#txhl-snapshot')?.textContent).marks; } catch {}
      }
    }
    dirty=false;
    warning();
  }
  function save() {
    dirty=true;
    try {
      if (blocked || get()!==baseline) throw Error('Storage unavailable or changed');
      const value=json();
      if (user) GM_setValue(key,value);
      else localStorage.setItem(key,value);
      if (get()!==value) throw Error('Storage write failed');
      baseline=value;
      dirty=false;
    } catch { /* Preserve the local copy for export. */ }
    warning();
    paint();
  }
  function warning() {
    warn.hidden=!(dirty || blocked || !native);
    warn.textContent=dirty || blocked ? L('存储受限或其他标签页已修改。请先备份，再刷新。','Storage unavailable or changed in another tab. Back up before refreshing.') : L('浏览器不支持高亮显示，请升级浏览器。','Highlight display requires a newer browser.');
  }
  // Build the text index only on selection or when there are anchors to recover.
  // Offsets ignore layout whitespace. Painting never wraps or replaces page nodes.
  function index() {
    const rows=[], walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    let text='', node;
    while ((node=walker.nextNode())) {
      if (!node.data.trim() || node.parentElement.closest(skip)) continue;
      const start=text.length;
      text+=clean(node.data);
      rows.push({node,start,end:text.length});
    }
    return {rows,text,page:signature(text)};
  }
  function position(rows,node,offset) {
    if (node.nodeType===3) {
      const row=rows.find(x=>x.node===node);
      if (row) return row.start+clean(node.data.slice(0,offset)).length;
    }
    const point=document.createRange();
    point.setStart(node,offset);
    point.collapse(true);
    return rows.find(row=>point.comparePoint(row.node,0)>=0)?.start ?? rows.at(-1)?.end ?? 0;
  }
  function boundary(row,n) {
    const raw=row.node.data;
    for(let j=0; j<raw.length; j++) if (!/\s/.test(raw[j]) && n--===0) return j;
    return raw.length;
  }
  function toRange(rows,pos,end) {
    const first=rows.find(r=>r.end>pos), last=rows.find(r=>r.end>=end);
    const r=document.createRange();
    r.setStart(first.node,boundary(first,pos-first.start));
    r.setEnd(last.node,boundary(last,end-1-last.start)+1);
    return r;
  }
  function anchor(r) {
    const idx=index(), {rows,text,page}=idx;
    const pos=position(rows,r.startContainer,r.startOffset);
    const end=position(rows,r.endContainer,r.endOffset);
    const quote=r.toString().trim();
    if (!quote || pos>=end || clean(quote)!==text.slice(pos,end)) return null;
    const q=text.slice(pos,end);
    const repeated=text.indexOf(q)!==pos || text.indexOf(q,pos+1)!==-1;
    return {quote,pos,page,repeated,left:text.slice(Math.max(0,pos-48),pos),right:text.slice(end,end+48)};
  }
  function locate(m,{rows,text,page}) {
    const q=clean(m.quote);
    if (m.page===page && text.startsWith(q,m.pos)) return toRange(rows,m.pos,m.pos+q.length);
    let best=-1, at=-1, next=-1, count=0;
    for(let i=text.indexOf(q); i>=0; i=text.indexOf(q,i+1)) {
      let l=0, r=0;
      while (l<m.left.length && text[i-1-l]===m.left.at(-1-l)) l++;
      while (r<m.right.length && text[i+q.length+r]===m.right[r]) r++;
      const score=l+r;
      count++;
      if (score>best) { next=best; best=score; at=i; }
      else next=Math.max(next,score);
    }
    if (!count || ((count>1 || m.repeated) && (best<5 || best-next<3)) || (q.length<5 && best<2)) return null;
    return toRange(rows,at,at+q.length);
  }
  function element(tag, parent, cls='', text='') {
    const node=document.createElement(tag);
    node.className=cls;
    if (text) node.textContent=text;
    parent.append(node);
    return node;
  }
  function button(parent,label,fn,cls='',title=label) {
    const b=element('button',parent,cls,label);
    b.type='button';
    b.title=title;
    b.setAttribute('aria-label',title);
    b.addEventListener('click',fn);
    return b;
  }
  const sheet=element('style',document.head || document.documentElement);
  sheet.dataset.txhlStyle='';
  sheet.textContent=Object.entries(ink).map(([c,v])=>'::highlight(txhl-'+c+'){background:'+v+';color:#172923}').join('\n')+
    '::highlight(txhl-note){text-decoration:underline solid #08785f 2px}::highlight(txhl-focus){background:#153f35;color:white}';
  const style=element('style',shadow);
  style.textContent=":host {all:initial!important;position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;z-index:2147483646!important;color-scheme:light!important}\n* {box-sizing:border-box}\n[hidden]{display:none!important}\n.app{font:14px/1.6 system-ui,\"PingFang SC\",\"Microsoft YaHei\",sans-serif;letter-spacing:normal;text-align:left;color:#203931;--green:#10634e;--line:#e2e9e5;--shadow:0 10px 40px #102b2421,0 2px 7px #102b2410}\nbutton,input,textarea {font:inherit;color:inherit;border:0;background:none;padding:0;margin:0}\nbutton {cursor:pointer;min-height:32px;border-radius:8px;padding:4px 9px;white-space:nowrap;font-weight:550;touch-action:manipulation}\nbutton:hover {background:#edf4f0;color:#09593f}\nbutton:focus-visible,input:focus,textarea:focus {outline:2px solid #268c70;outline-offset:1px}\n.trigger,.bar,.panel,.toast,.warn,.tick{position:absolute;pointer-events:auto}\n.trigger,.panel,.bar {background:#fff;border:1px solid #102b2421;box-shadow:var(--shadow)}\n.trigger {right:18px;bottom:max(22px,env(safe-area-inset-bottom));display:flex;align-items:center;gap:9px;height:42px;border-radius:25px;padding:0 16px;line-height:1;color:#164a3d;font-variant-numeric:tabular-nums}\n.emblem {width:16px;height:17px;display:inline-block;border-bottom:4px solid #ffcc39;position:relative}\n.emblem:before {content:\"\";width:7px;height:13px;background:#146850;transform:rotate(36deg);display:block;position:absolute;bottom:1px;left:6px;border-radius:2px 2px 0 0}\n.rail{position:absolute;right:0;top:3%;height:92%;width:14px}\n.tick {right:0;min-height:0;height:13px;width:18px;padding:0;border-radius:0;background:none}\n.tick:before {content:\"\";background:var(--ink);border:1px solid #102b2430;border-radius:4px 0 0 4px;height:5px;width:11px;position:absolute;right:0;top:3px}\n.tick.marked:before{border-left:4px solid #18614c}\n.tick:hover:before{width:18px}\n.toast,.warn {right:18px;bottom:80px;z-index:5;background:#153e34;color:white;max-width:min(350px,92vw);max-height:24vh;overflow:auto;padding:10px 15px;border-radius:12px;overflow-wrap:anywhere;box-shadow:var(--shadow)}\n.toast button{color:#fff2a7;margin-left:12px}\n.toast button:hover{color:#17483c}\n.warn{top:8px;bottom:auto;background:#943815;pointer-events:none;font-size:13px}\n.bar {display:flex;flex-wrap:wrap;align-items:center;gap:1px;padding:5px;border-radius:15px;max-width:calc(100vw - 12px)}\n.swatch{width:30px;min-height:34px;display:grid;place-content:center;padding:0}\n.swatch:after {content:\"\";width:19px;height:19px;background:var(--ink);box-shadow:inset 0 0 0 1px #132e251a;border-radius:50%}\n.swatch[aria-pressed=true]:after {outline:2px solid #244d40;outline-offset:2px}\n.star{font-size:17px;color:#925a05}\n.close{font-size:21px;color:#53645e;line-height:1.2}\n.delete:hover {background:#fff1ef;color:#ae3223}\n.panel {right:16px;top:16px;width:min(378px,calc(100vw - 32px));max-height:calc(100% - 32px);border-radius:22px;display:flex;flex-direction:column;overflow:hidden}\nheader,.row,.actions,.options,.tabs,footer {display:flex;align-items:center}\nheader {padding:16px 16px 12px 22px;justify-content:space-between}\nstrong{font-size:19px;letter-spacing:.02em}\n.browse {display:flex;flex-direction:column;min-height:0}\ninput,textarea {padding:10px 13px;background:#f4f7f5;border-radius:10px;flex-shrink:0}\ninput {margin:2px 20px 12px;min-width:0}\ninput::placeholder,textarea::placeholder{color:#667872}\n.tabs {gap:2px;padding:0 16px 12px;flex-wrap:wrap}\n.tabs button {font-size:13px;color:#506660;min-height:30px;padding:4px 8px}\n.tabs button[aria-pressed=true]{background:#def2e9;color:#105741}\n.list {border-top:1px solid var(--line);overflow:auto;overscroll-behavior:contain;padding:0 20px;scrollbar-width:thin;min-height:90px}\narticle {padding:18px 0 12px}\narticle+article {border-top:1px solid var(--line)}\n.excerpt,blockquote {text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75;border-left:4px solid var(--ink,#ffda53);border-radius:0;padding:0 4px 0 12px;font-weight:500;display:block;max-height:145px;overflow:auto;width:100%}\n.body {white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75;color:#31544a;margin:10px 0 6px;padding:10px 12px;border-radius:10px;background:#f4f8f6}\n.row {margin:6px -6px 0;color:#526860;font-size:13px}\n.jump,.lost {margin-right:auto;color:var(--green)}\n.lost {color:#9d440e}\nfooter {justify-content:space-between;padding:12px;font-size:13px;border-top:1px solid var(--line);flex-wrap:wrap}\n.empty {color:#63756f;margin:28px auto 12px}\n.editor {padding:0 20px 20px;overflow:auto}\nblockquote {margin:6px 0 12px}\n.options {margin-bottom:12px}\n.options .star {margin-left:auto;font-size:14px}\ntextarea {width:100%;min-height:140px;resize:vertical}\n.actions {justify-content:flex-end;margin-top:12px;gap:12px}\n.primary {background:var(--green);color:white;padding:7px 15px}\n.primary:hover{background:#0c4537;color:white}\n@media(max-width:500px){.panel {left:6px;right:6px;top:auto;bottom:8px;width:auto;max-height:85dvh;border-radius:19px}.trigger{right:12px;bottom:18px}.tabs{padding-inline:10px}.tabs button{padding:4px 6px}input,textarea{font-size:16px}.rail{display:none}.bar button{padding-inline:6px}}\n@media print {:host {display:none!important}}\n.language {margin-left:auto;color:#10634e;font-size:13px}\n.app[lang=en] .tabs button,.app[lang=en] footer button {font-size:12px;padding-inline:6px}\n.app[lang=en] .row button{padding-inline:5px}\nheader strong{font-size:18px}\n";
  const app=element('div',shadow,'app');
  app.lang=zh?'zh-CN':'en';
  app.dir='ltr';
  const rail=element('div',app,'rail');
  const trigger=button(app,'',()=>panel.hidden ? overview() : close(),'trigger','打开本页标注 · Alt+Shift+H');
  const emblem=element('span',trigger,'emblem');
  const count=element('span',trigger);
  const toast=element('div',app,'toast');
  toast.role='status';
  toast.hidden=true;
  const warn=element('div',app,'warn');
  const bar=element('div',app,'bar');
  bar.role='group';
  bar.ariaLabel='划词批注';
  bar.hidden=true;
  bar.addEventListener('mousedown',e=>e.preventDefault());
  const panel=element('aside',app,'panel');
  panel.ariaLabel='本页标注';
  panel.hidden=true;
  const head=element('header',panel);
  const title=element('strong',head);
  const switchLang=button(head,zh?'EN':'中文',()=>{
    zh=!zh;
    try {
      if (user) GM_setValue(langKey,zh?'zh':'en');
      else localStorage.setItem(langKey,zh?'zh':'en');
    } catch {say(L('仅本次切换语言','Language changed for this session'));}
    translate();
  },'language');
  button(head,'×',()=>close(),'close','关闭面板');
  const browse=element('div',panel,'browse');
  const search=element('input',browse);
  search.type='search';
  search.placeholder='搜索原文或笔记';
  search.ariaLabel=search.placeholder;
  search.oninput=render;
  const tabs=element('div',browse,'tabs');
  const list=element('div',browse,'list');
  const foot=element('footer',browse);
  button(foot,'导出摘录',()=>download('md'));
  button(foot,'备份',()=>download('json'));
  button(foot,'导入',()=>file.click());
  if (embedded) button(foot,'另存 HTML',()=>download('html'));
  const file=element('input',foot);
  file.type='file';
  file.accept='.json';
  file.hidden=true;
  file.onchange=async()=>{
    const f=file.files[0], at=key;
    file.value='';
    if (!f) return;
    try {
      const data=decode(await f.text());
      if (at!==key || at!==data.key) return say(L('备份属于另一页，未导入','This backup belongs to another page.'));
      const extra=data.marks.filter(x=>!marks.some(m=>m.id===x.id));
      if (!extra.length) return say(L('没有新的标注，同 ID 保留本页版本','No new highlights. Existing entries were kept.'));
      if (!confirm(L('合并 '+extra.length+' 条新标注？已有记录保留。','Import '+extra.length+' new highlights? Existing entries will be kept.'))) return;
      marks.push(...extra);
      save();
      say(L('已合并 '+extra.length+' 条','Imported '+extra.length ));
    } catch { say(L('无法读取该备份，请检查文件','Could not read this backup.')); }
  };
  const editor=element('div',panel,'editor');
  const quote=element('blockquote',editor);
  const options=element('div',editor,'options');
  const note=element('textarea',editor);
  note.maxLength=6000;
  note.placeholder='记下你的想法…';
  note.ariaLabel='笔记内容';
  const actions=element('div',editor,'actions');
  button(actions,'取消',()=>{ if (discard()) overview(); });
  button(actions,'保存笔记',()=>{if (draft) commit({...draft,note:note.value.trim()});},'primary');
  function translate() {
    app.lang=zh?'zh-CN':'en';
    switchLang.textContent=zh?'EN':'中文';
    switchLang.title=switchLang.ariaLabel=L('切换到英文','Switch to Chinese');
    bar.ariaLabel=L('划词批注','Highlight selection');
    panel.ariaLabel=L('本页标注','Page highlights');
    trigger.ariaLabel=L('打开本页标注','Page highlights')+' · Alt+Shift+H';
    head.lastChild.title=head.lastChild.ariaLabel=L('关闭面板','Close panel');
    search.ariaLabel=search.placeholder=L('搜索原文或笔记','Search highlights and notes');
    note.placeholder=L('记下你的想法…','Add your thoughts…');
    note.ariaLabel=L('笔记内容','Note');
    function labels(node,labels) {
      node.querySelectorAll('button').forEach((b,i)=>b.title=b.ariaLabel=b.textContent=labels[i]);
    }
    labels(foot,[L('导出摘录','Export MD'),L('备份','Backup'),L('导入','Import'),L('另存 HTML','Save HTML')]);
    labels(actions,[L('取消','Cancel'),L('保存笔记','Save note')]);
    if (draft) {
      const text=note.value, editing=draft;
      draft=null;
      edit(editing);
      note.value=text;
    }
    warning();
    paint();
  }
  function say(text,action) {
    clearTimeout(messageTimer);
    toast.textContent=text;
    toast.hidden=false;
    if (action) button(toast,L('撤销','Undo'),()=>{toast.hidden=true;action();});
    messageTimer=setTimeout(()=>toast.hidden=true,action?7000:3000);
  }
  function hideBar() { bar.hidden=true; }
  function discard() {
    if (draft && note.value!==draft.note && !confirm(L('放弃未保存的笔记？','Discard your unsaved note?'))) return false;
    draft=null;
    return true;
  }
  function close() {
    if (!discard()) return;
    panel.hidden=true;
    hideBar();
    if (lastFocus?.isConnected) lastFocus.focus({preventScroll:true});
  }
  function openPanel(editing) {
    if (panel.hidden) lastFocus=shadow.activeElement || document.activeElement;
    hideBar();
    panel.hidden=false;
    editor.hidden=!editing;
    browse.hidden=editing;
    getSelection()?.removeAllRanges();
  }
  function overview() {
    if (!discard()) return;
    reconnect=null;
    openPanel(false);
    render();
    search.focus({preventScroll:true});
  }
  function colors(parent,m,fn) {
    for (const [c,name] of Object.entries(palette)) {
      const b=button(parent,'',()=>fn(c),'swatch',L(name+'高亮',({sun:'Yellow',mint:'Mint',rose:'Pink',sky:'Blue'})[c]+' highlight'));
      b.style.setProperty('--ink',ink[c]);
      b.setAttribute('aria-pressed',m.color===c);
    }
  }
  function edit(m) {
    if (!discard()) return;
    draft={...m};
    openPanel(true);
    title.textContent=m.note?L('编辑笔记','Edit note'):L('写笔记','Add note');
    quote.textContent=m.quote;
    note.value=m.note;
    function choices() {
      options.replaceChildren();
      colors(options,draft,c=>{ draft.color=c; choices(); });
      button(options,draft.star?L('★ 已加星','★ Starred'):L('☆ 加星','☆ Star'),()=>{draft.star=!draft.star;choices();},'star');
    }
    choices();
    note.focus();
  }
  function commit(m) {
    if (user && pageKey()!==key) { route(); return; }
    if (!valid(m)) return say(L('无法保存该选区','Could not save this selection.'));
    const idx=marks.findIndex(x=>x.id===m.id);
    if (idx<0) marks.push(m);
    else marks[idx]=m;
    draft=null;
    hideBar();
    getSelection()?.removeAllRanges();
    if (!panel.hidden) { editor.hidden=true; browse.hidden=false; }
    save();
    if (!dirty) say(L('已保存到本机','Saved locally'));
  }
  function remove(m) {
    if (user && pageKey()!==key) { route(); return; }
    marks=marks.filter(x=>x.id!==m.id);
    hideBar();
    save();
    const source=key;
    say(L('已删除标注','Highlight deleted'),()=>{
      if (key===source && !marks.some(x=>x.id===m.id)) { marks.push(m); save(); }
    });
  }
  function render() {
    if (panel.hidden || !editor.hidden) return;
    title.textContent=L('本页标注 · ','Highlights · ')+marks.length;
    const checks={all:()=>true,notes:m=>!!m.note,star:m=>m.star,lost:m=>!located.has(m.id)};
    tabs.replaceChildren();
    for (const [k,v] of Object.entries({all:L('全部','All'),notes:L('笔记','Notes'),star:L('星标','Stars'),lost:L('待定位','Unplaced')})) {
      const n=marks.filter(checks[k]).length;
      const b=button(tabs,v+' '+n,()=>{filter=k;render();tabs.querySelector('[aria-pressed=true]').focus();});
      b.setAttribute('aria-pressed',k===filter);
    }
    const q=search.value.trim().toLowerCase();
    list.replaceChildren();
    const result=marks.filter(m=>checks[filter](m) && (m.quote+'\n'+m.note).toLowerCase().includes(q));
    result.sort((a,b)=>(located.get(a.id)?.pos ?? Infinity)-(located.get(b.id)?.pos ?? Infinity) || a.time-b.time);
    if (!result.length) {
      element('p',list,'empty',marks.length?L('没有符合条件的标注','No matching highlights'):L('选中一段文字，选择颜色或写笔记。','Select text to highlight it or add a note.'));
      if (marks.length) button(list,L('显示全部','Show all'),()=>{search.value='';filter='all';render();});
    }
    for (const m of result) {
      const item=element('article',list);
      const found=located.has(m.id);
      const link=button(item,m.quote,()=>found?jump(m):rebind(m),'excerpt',found?L('定位原文','Go to text'):L('重新选择原文','Select new text'));
      link.style.setProperty('--ink',ink[m.color]);
      if (m.note) element('p',item,'body',m.note);
      const row=element('div',item,'row');
      button(row,found?L('定位原文','Go to text'):L('重新定位','Reattach'),()=>found?jump(m):rebind(m),found?'jump':'lost');
      button(row,m.star?'★':'☆',()=>commit({...m,star:!m.star}),'star',m.star?L('取消星标','Unstar'):L('加星','Star'));
      button(row,m.note?L('编辑','Edit'):L('写笔记','Add note'),()=>edit(m));
      button(row,L('删除','Delete'),()=>remove(m),'delete');
    }
  }
  function rebind(m) {
    close();
    reconnect=m;
    say(L('请划选新原文，再点「关联此处」。Esc 取消','Select new text and choose Attach here. Esc cancels.'));
  }
  function jump(m) {
    if (!discard()) return;
    const hit=located.get(m.id);
    if (!hit) return;
    panel.hidden=true;
    hideBar();
    const r=hit.range;
    let el=r.startContainer.parentElement;
    for (let a=el; a; a=a.parentElement) if (a.tagName==='DETAILS') a.open=true;
    el.scrollIntoView({block:'center',behavior:'instant'});
    const rect=r.getBoundingClientRect();
    if (!rect.height) return say(L('原文暂不可见，请先展开正文','Expand the text to see this highlight.'));
    if (rect.top<70 || rect.bottom>innerHeight-40) window.scrollBy({top:rect.top-innerHeight*.35,behavior:'instant'});
    if (native) {
      CSS.highlights.set('txhl-focus',new Highlight(r));
      clearTimeout(flashTimer);
      flashTimer=setTimeout(()=>CSS.highlights.delete('txhl-focus'),1400);
    }
    say(m.note || L('已定位到原文','Highlight located'));
  }
  function show(m,rect,exists) {
    if (!panel.hidden && !editor.hidden) return;
    panel.hidden=true;
    bar.replaceChildren();
    if (reconnect && !exists) {
      button(bar,L('关联此处','Attach here'),()=>{
        const old=reconnect;
        reconnect=null;
        commit({...old,quote:m.quote,page:m.page,repeated:m.repeated,pos:m.pos,left:m.left,right:m.right});
      },'primary');
    } else {
      colors(bar,exists?m:{},c=>commit({...m,color:c}));
      button(bar,m.note?L('编辑','Edit'):L('写笔记','Add note'),()=>edit(m));
      button(bar,m.star?'★':'☆',()=>commit({...m,star:!m.star}),'star',m.star?L('取消星标','Unstar'):L('加星','Star'));
      if (exists) button(bar,L('删除','Delete'),()=>remove(m),'delete');
    }
    button(bar,'×',()=>{reconnect=null;hideBar();},'close',L('关闭划词工具','Close toolbar'));
    bar.hidden=false;
    const {width,height}=bar.getBoundingClientRect();
    bar.style.left=Math.max(6,Math.min(innerWidth-width-6,rect.left+rect.width/2-width/2))+'px';
    bar.style.top=Math.max(6,Math.min(innerHeight-height-6,rect.top>=height+12?rect.top-height-9:rect.bottom+9))+'px';
  }
  function selected() {
    if (dragging || document.activeElement?.matches('input,textarea,[contenteditable=true]')) return;
    if (document.activeElement===host && !panel.hidden && !editor.hidden) return;
    const s=getSelection();
    if (!s?.rangeCount || s.isCollapsed) return hideBar();
    const r=s.getRangeAt(0);
    if (![r.startContainer,r.endContainer].every(n=>document.body.contains(n) && !(n.nodeType===1?n:n.parentElement).closest(skip))) return hideBar();
    if (r.toString().length>12000) { hideBar(); return say(L('请分段标注，每段最多 12000 字','Please select up to 12,000 characters.')); }
    const a=anchor(r);
    if (!a) return hideBar();
    const old=!reconnect && marks.find(m=> {
      const previous=located.get(m.id)?.range;
      return previous && r.compareBoundaryPoints(0,previous)===0 && r.compareBoundaryPoints(2,previous)===0;
    });
    show(old || {...a,id:id(),color:'sun',note:'',star:false,time:Date.now()},r.getClientRects()[0] || r.getBoundingClientRect(),!!old);
  }
  function ticks() {
    rail.replaceChildren();
    const height=Math.max(1,document.documentElement.scrollHeight);
    for (const m of marks) {
      const r=located.get(m.id)?.range;
      if (!r) continue;
      const rect=r.getClientRects()[0];
      if (!rect) continue;
      const b=button(rail,'',()=>jump(m),m.note?'tick marked':'tick',L('定位 · ','Go to · ')+m.quote.slice(0,32));
      b.style.setProperty('--ink',ink[m.color]);
      b.style.top=Math.min(98,Math.max(0,(rect.top+scrollY)/height*100))+'%';
    }
  }
  let lastList='';
  function paint(automatic=false) {
    const groups=Object.fromEntries(rangeNames.map(k=>[k,[]]));
    const idx=marks.length?index():null;
    located.clear();
    for (const m of marks) {
      const range=locate(m,idx);
      if (!range) continue;
      const pos=position(idx.rows,range.startContainer,range.startOffset);
      located.set(m.id,{range,pos});
      groups[m.color].push(range);
      if (m.note) groups.note.push(range);
    }
    if (native) for(const c of rangeNames) {
      const name='txhl-'+c;
      CSS.highlights.delete(name);
      if (groups[c].length) CSS.highlights.set(name,new Highlight(...groups[c]));
    }
    count.textContent=marks.length || L('划取高亮','Highlights');
    trigger.title=L('本页 '+marks.length+' 条标注，'+marks.filter(m=>m.note).length+' 条笔记',marks.length+' highlights · '+marks.filter(m=>m.note).length+' notes');
    const order=Array.from(located.keys()).sort((a,b)=>located.get(a).pos-located.get(b).pos).join(',');
    if (!automatic || order!==lastList) render();
    lastList=order;
    ticks();
  }
  function download(type) {
    let body=json(), mime='application/json';
    if (type==='md') {
      mime='text/markdown';
      const literal=s=>s.replace(/([\\\x60*_[\]<>#|!~])/g,'\\$1');
      const sorted=[...marks].sort((a,b)=>(located.get(a.id)?.pos??Infinity)-(located.get(b.id)?.pos??Infinity));
      body='# '+literal(document.title)+'\n\n'+sorted.map(m=>'> '+literal(m.quote).replace(/\n/g,'\n> ')+'\n\n'+(m.star?'★ ':'')+literal(m.note)).join('\n\n---\n\n');
    } else if (type==='html' && embedded) {
      mime='text/html';
      const copy=document.documentElement.cloneNode(true);
      copy.querySelectorAll('txhl-reader,[data-txhl-style],#txhl-snapshot').forEach(e=>e.remove());
      const data=document.createElement('script');
      data.type='application/json';
      data.id='txhl-snapshot';
      const runtime=copy.querySelector('script[data-txhl]');
      runtime.dataset.txhl=embedded.split('~')[0]+'~'+id();
      data.textContent=body.replace(/</g,'\\u003c');
      runtime.before(data);
      body='<!doctype html>\n'+copy.outerHTML;
    }
    const url=URL.createObjectURL(new Blob([body],{type:mime+';charset=utf-8'}));
    const a=element('a',app);
    a.href=url;
    a.download='text-highlighter-'+new Date().toISOString().slice(0,10)+'.'+type;
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  let href=location.href;
  const unsaved=new Map();
  function route() {
    if (!user || href===location.href) return;
    href=location.href;
    const next=pageKey();
    if (next===key) return;
    if (dirty) unsaved.set(key,marks);
    key=next;
    draft=reconnect=null;
    panel.hidden=toast.hidden=true;
    hideBar();
    search.value=note.value='';
    filter='all';
    read();
    if (unsaved.has(key)) {
      marks=unsaved.get(key);
      dirty=blocked=true;
      warning();
    }
    paint();
  }
  function refresh() {
    if (marks.length && !document.hidden && !refreshTimer) refreshTimer=setTimeout(()=>{refreshTimer=0;route();paint(true);},350);
  }
  function mount() {
    if (!host.isConnected) document.documentElement.append(host);
    if (!sheet.isConnected) (document.head || document.documentElement).append(sheet);
  }
  mount();
  read();
  translate();
  document.addEventListener('selectionchange',()=>{
    clearTimeout(selectionTimer);
    if (!dragging) selectionTimer=setTimeout(selected,160);
  });
  document.addEventListener('pointerdown',e=>{
    if (e.target!==host) {
      dragging=true;
      clearTimeout(selectionTimer);
      hideBar();
    }
  },true);
  window.addEventListener('pointerup',()=>{
    if (!dragging) return;
    dragging=false;
    clearTimeout(selectionTimer);
    if (!getSelection()?.isCollapsed) selectionTimer=setTimeout(selected,90);
  },true);
  window.addEventListener('pointercancel',()=>{dragging=false;});
  window.addEventListener('blur',()=>{dragging=false;});
  document.addEventListener('click',e=>{
    if (e.target===host || e.target.closest?.('a,'+skip) || !getSelection()?.isCollapsed || !located.size) return;
    for (const m of [...marks].reverse()) {
      const r=located.get(m.id)?.range;
      if (!r) continue;
      const hit=[...r.getClientRects()].find(b=>e.clientX>=b.left && e.clientX<=b.right && e.clientY>=b.top && e.clientY<=b.bottom);
      if (hit) return show(m,hit,true);
    }
  });
  document.addEventListener('keydown',e=>{
    if (e.altKey && e.shiftKey && e.code==='KeyH') {
      e.preventDefault();
      panel.hidden?overview():close();
    } else if (e.key==='Escape' && (!panel.hidden || !bar.hidden || reconnect)) {
      reconnect=null;
      close();
    }
  });
  note.onkeydown=e=>{
    if((e.ctrlKey || e.metaKey) && e.key==='Enter') actions.lastChild.click();
  };
  shadow.addEventListener('keydown',e=>{if(e.key!=='Escape') e.stopPropagation();});
  window.addEventListener('scroll',()=>{if (!bar.hidden) hideBar();},{passive:true});
  window.addEventListener('resize',()=>{hideBar();refresh();});
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) refresh();});
  document.addEventListener('load',e=>{if (e.target?.tagName==='IMG') refresh();},true);
  new MutationObserver(()=>{
    mount();
    if (user) route();
    refresh();
  }).observe(document.documentElement,{subtree:true,childList:true,characterData:true});
  if (user) {
    window.addEventListener('hashchange',route);
    window.addEventListener('popstate',route);
    setInterval(route,800);
    if (typeof GM_registerMenuCommand==='function') GM_registerMenuCommand('划取高亮 · Text Highlighter',overview);
  }
  window.addEventListener('focus',()=>{
    route();
    try { if (!dirty && !draft && get()!==baseline) { read();paint(); } } catch { blocked=true;warning(); }
  });
})();
