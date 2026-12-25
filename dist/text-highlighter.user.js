// ==UserScript==
// @name         划词高亮
// @name:zh-CN   划词高亮
// @name:en      Text Highlighter
// @namespace    https://github.com/PASSIONYOUNGZ/text-highlighter
// @version      1.0.6
// @description  选中文字即可高亮、写笔记或设为星标。点击标注跳回原文，重开网页自动恢复，支持本地备份。
// @description:zh-CN 选中文字即可高亮、写笔记或设为星标。点击标注跳回原文，重开网页自动恢复，支持本地备份。
// @description:en Highlight text, take notes, and jump back to any passage. Restore highlights when you revisit a page and back them up locally.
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
// 划词高亮 · Text Highlighter v1.0.6 | MIT | PASSIONYOUNGZ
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
  const palette = {sun:'纯黄', mint:'浅绿', rose:'浅粉'};
  // sky remains readable for 1.0.0 highlights and backups.
  const ink = {sun:'#ffff00', mint:'#ccebd5', rose:'#f9d4df', sky:'#abd9ff'};
  const isHex=c=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c);
  const colorValue=c=>isHex(c)?c:ink[c];
  const colorId=c=>isHex(c)?'rgb-'+c.slice(1).toLowerCase():c;
  const savedKey='txhl:palette:v1';
  const preference=(key)=>user?GM_getValue(key,''):localStorage.getItem(key);
  const preset=c=>Object.keys(palette).find(key=>ink[key]===c);
  let favorites=[], paletteLocal=false;
  function readColors() {
    if(paletteLocal) return;
    try {
      const saved=preference(savedKey);
      // Migrate the last color from 1.0.1 only when no list exists yet.
      const values=saved?JSON.parse(saved):[preference('txhl:custom')];
      if(Array.isArray(values)) favorites=[...new Set(values.filter(isHex)
        .map(c=>c.toLowerCase()).filter(c=>!preset(c)))];
    } catch { /* Retain the current palette if storage is unavailable. */ }
  }
  function storeColors(values) {
    favorites=[...new Set(values.filter(isHex).map(c=>c.toLowerCase()).filter(c=>!preset(c)))];
    try {
      const data=JSON.stringify(favorites);
      if(user) GM_setValue(savedKey,data);
      else localStorage.setItem(savedKey,data);
      if(preference(savedKey)!==data) throw Error();
      paletteLocal=false;
    } catch {
      paletteLocal=true;
      say(L('常用色仅在本次打开期间有效','Colors saved for this session only'));
    }
  }
  function foreground(hex) {
    const [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255)
      .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
    return r*.2126+g*.7152+b*.0722>.179?'#000':'#fff';
  }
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
    typeof m.color==='string' && (Object.hasOwn(ink,m.color) || isHex(m.color)) && typeof m.star==='boolean' &&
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
  function button(parent,label,fn,cls='',name=label) {
    const b=element('button',parent,cls,label);
    b.type='button';
    b.setAttribute('aria-label',name);
    b.addEventListener('click',fn);
    return b;
  }
  const sheet=element('style',document.head || document.documentElement);
  sheet.dataset.txhlStyle='';
  let customNames=[];
  function syncColors() {
    const colors={...ink};
    for(const m of marks) if (isHex(m.color)) colors[colorId(m.color)]=m.color;
    if (noteAnchor && draft) colors.preview=colorValue(draft.color);
    const rules=Object.entries(colors).map(([c,v])=>'::highlight(txhl-'+c+'){background:'+v+';color:'+foreground(v)+'}').join('\n')+
      // Scale with the text and leave less room below the baseline on tightly set pages.
      '::highlight(txhl-note){text-decoration:underline solid #f27218 2px;'+
      'text-underline-offset:.26em;text-underline-offset:clamp(.15em,calc(.42lh - .27em),min(.36em,9px));'+
      'text-decoration-thickness:clamp(1px,calc(.24lh - .21em),2px);text-decoration-skip-ink:auto}'+
      '::highlight(txhl-focus){background:#153f35;color:white}';
    if (sheet.textContent!==rules) sheet.textContent=rules;
    const next=Object.keys(colors).filter(c=>c.startsWith('rgb-'));
    if (native) for(const c of customNames) if(!colors[c]) CSS.highlights.delete('txhl-'+c);
    customNames=next;
  }
  const style=element('style',shadow);
  style.textContent=":host {all:initial!important;position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;z-index:2147483646!important;color-scheme:light!important}\n* {box-sizing:border-box}\n[hidden]{display:none!important}\n.app{font:14px/1.6 system-ui,\"PingFang SC\",\"Microsoft YaHei\",sans-serif;letter-spacing:normal;text-align:left;color:#203931;--green:#10634e;--line:#e2e9e5;--shadow:0 10px 40px #102b2421,0 2px 7px #102b2410}\nbutton,input,textarea {font:inherit;color:inherit;border:0;background:none;padding:0;margin:0}\nbutton {cursor:pointer;min-height:32px;border-radius:8px;padding:4px 9px;white-space:nowrap;font-weight:550;touch-action:manipulation}\nbutton:hover {background:#edf4f0;color:#09593f}\nbutton:focus-visible,input:focus,textarea:focus {outline:2px solid #268c70;outline-offset:1px}\n.trigger,.bar,.panel,.toast,.warn,.tick{position:absolute;pointer-events:auto}\n.trigger,.panel,.bar {background:#fff;border:1px solid #102b2421;box-shadow:var(--shadow)}\n.trigger {right:16px;bottom:max(18px,env(safe-area-inset-bottom));display:grid;place-items:center;width:36px;height:36px;padding:0;border-radius:11px;color:#15634f;box-shadow:0 2px 8px #102b241a,0 1px 2px #102b2410}\n.trigger svg{width:24px;height:24px}\n.trigger:hover{color:#084f3e;background:#f4fbf7;border-color:#15634f50}\n@media(pointer:coarse){.trigger:after{content:'';position:absolute;inset:-4px}}\n.rail{position:absolute;right:0;top:3%;height:92%;width:14px}\n.tick {right:0;min-height:0;height:13px;width:18px;padding:0;border-radius:0;background:none}\n.tick:before {content:\"\";background:var(--ink);border:1px solid #102b2430;border-radius:4px 0 0 4px;height:5px;width:11px;position:absolute;right:0;top:3px}\n.tick.marked:before{border-left:4px solid #18614c}\n.tick:hover:before{width:18px}\n.toast,.warn {right:18px;bottom:80px;z-index:5;background:#153e34;color:white;max-width:min(350px,92vw);max-height:24vh;overflow:auto;padding:10px 15px;border-radius:12px;overflow-wrap:anywhere;box-shadow:var(--shadow)}\n.toast button{color:#fff2a7;margin-left:12px}\n.toast button:hover{color:#17483c}\n.warn{top:8px;bottom:auto;background:#943815;pointer-events:none;font-size:13px}\n.bar {display:flex;flex-wrap:wrap;align-items:center;gap:3px;padding:6px 8px;border-radius:17px;max-width:calc(100vw - 12px)}\n.swatch{width:30px;min-height:34px;display:grid;place-content:center;padding:0}\n.swatch:after {content:\"\";width:19px;height:19px;background:var(--ink);box-shadow:inset 0 0 0 1px #132e251a;border-radius:50%}\n.swatch[aria-pressed=true]:after {outline:2px solid #244d40;outline-offset:2px}\n.star{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;min-width:36px;color:#765515;border-radius:11px;padding:6px}\n.star svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linejoin:round;stroke-linecap:round}\n.bar .star{margin-inline:3px;background:#fff7e4;color:#9e6508}\n.star:hover,.bar .star:hover,.star[aria-pressed=true]{background:#ffefc8;color:#865009}\n.star[aria-pressed=true] svg{fill:#f9bd37;stroke:#b67408}\n.row .star svg{width:18px;height:18px}\n.divider{height:21px;background:#d6e1dc;width:1px;margin:0 4px}\n.custom{width:30px;min-height:34px;display:grid;place-content:center;position:relative;padding:0}\n.custom:before,.custom:after{content:'';grid-area:1/1;place-self:center;border-radius:50%}\n.custom:before{width:21px;height:21px;background:conic-gradient(#ed98a2,#ffce61,#9ee69e,#6ad3ce,#92b6fb,#c9a1fe,#ed98a2)}\n.custom:after{width:15px;height:15px;background:linear-gradient(#374e46,#374e46) center/9px 1.5px no-repeat,linear-gradient(#374e46,#374e46) center/1.5px 9px no-repeat,white}\n.custom[aria-pressed=true]:after{background:var(--custom);border:2px solid white}\n.custom[aria-pressed=true]:before{outline:2px solid #244d40;outline-offset:2px}\n.favorites{position:relative;display:flex;align-items:center;gap:2px;max-width:126px;overflow:auto hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#c9d9d0 transparent}\n.favorites .swatch{flex:none}\n.options .favorites{max-width:94px}\n.picker{order:3;flex:1 0 100%;min-width:0;contain:inline-size;padding:10px 6px 4px;border-top:1px solid var(--line);margin-top:5px}\n.mix,.color-row,.use-color{display:flex;align-items:center}\n.mix{justify-content:center;gap:8px}\n.color-heading{font-size:12px;color:#50665f;font-weight:600;letter-spacing:.02em;margin:12px 4px 4px}\n.color-list{max-height:min(178px,30vh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}\n.color-row{gap:3px;padding:3px 0;border-radius:8px}\n.color-row.editing{background:#f0f6f2}\n.color-row button,.mix button{font-size:13px;padding:4px 8px}\n.color-row .use-color{margin-right:auto;gap:8px;font:13px ui-monospace,monospace}\n.use-color:before{content:\"\";width:17px;height:17px;box-shadow:inset 0 0 0 1px #152b231a;background:var(--ink);border-radius:50%}\n.color-row .change-color{color:var(--green)}\n.color-row .remove-color{color:#975045}\n.bar:has(.picker){max-height:calc(100dvh - 16px);overflow-y:auto;overscroll-behavior:contain}\n@media(max-width:520px){.bar .favorites{max-width:94px}.picker .color-row button,.picker .mix button{padding-inline:4px;font-size:12px}.color-row .use-color{gap:5px}.mix{gap:5px}}\n@media(max-width:390px){.bar .favorites,.options .favorites{max-width:54px}.picker{padding-inline:2px}.options .swatch,.options .custom{width:26px}.options .star{padding-inline:3px}.options .star span{font-size:12px}}\n@media(max-width:350px){.bar .favorites,.options .favorites{max-width:27px}.bar .star{margin:0}.picker .color-row{gap:1px}}\n.picker input{margin:0;height:34px;padding:2px 6px}\n.picker .color-input{width:38px;cursor:pointer;padding:2px}\n.picker .hex{width:92px;font:14px ui-monospace,monospace;text-align:center}\n.hex[aria-invalid=true]{outline:2px solid #ae3223}\n.bar{width:max-content}\n.bar:has(.picker){min-width:min(292px,calc(100vw - 12px))}\n.options{flex-wrap:wrap}\nbutton:disabled{opacity:.42;cursor:default}\n.multi-toggle{margin-left:auto;color:var(--green);font-size:13px}\n.multi-toggle[aria-pressed=true]{background:#e4f3ee}\n.bulk,.select-all,.pick-row{display:flex;align-items:center;gap:7px}\n.bulk{flex-wrap:wrap;padding:8px 16px;border-top:1px solid var(--line);background:#f7faf8;font-size:13px;gap:4px}\n.select-all{margin-right:auto;min-height:32px;cursor:pointer}\n.bulk button{padding:4px 6px;font-size:13px}\n.danger{color:#ac3623}\ninput[type=checkbox]{accent-color:var(--green);margin:0;width:17px;height:17px;cursor:pointer}\n.pick-row{align-items:flex-start;gap:11px;cursor:pointer}\n.pick-row input{margin-top:4px}\n.pick-content{flex:1;min-width:0}\n.pick-content .body{display:block}\n.pick-row:has(:checked) .body{background:#e5f4ed}\n@media(max-width:390px){.bar{gap:1px;padding:5px}.bar .star{margin-inline:1px;min-width:33px}.bar .swatch,.bar .custom{width:26px}.bar .divider{margin-inline:1px}.bulk{padding:6px 10px}.bulk button{font-size:12px;padding-inline:4px}.panel header{padding:12px 10px 10px 16px}.panel header strong{font-size:16px}}\n.close{font-size:21px;color:#53645e;line-height:1.2}\n.delete:hover {background:#fff1ef;color:#ae3223}\n.panel {right:16px;top:16px;width:min(378px,calc(100vw - 32px));max-height:calc(100% - 32px);border-radius:22px;display:flex;flex-direction:column;overflow:hidden}\nheader,.row,.actions,.options,.tabs,footer {display:flex;align-items:center}\nheader {padding:16px 16px 12px 22px;justify-content:space-between}\nstrong{font-size:19px;letter-spacing:.02em}\n.browse {display:flex;flex-direction:column;min-height:0}\ninput,textarea {padding:10px 13px;background:#f4f7f5;border-radius:10px;flex-shrink:0}\ninput {margin:2px 20px 12px;min-width:0}\ninput::placeholder,textarea::placeholder{color:#667872}\n.tabs {gap:2px;padding:0 16px 12px;flex-wrap:wrap}\n.tabs button {font-size:13px;color:#506660;min-height:30px;padding:4px 8px}\n.tabs button[aria-pressed=true]{background:#def2e9;color:#105741}\n.list {border-top:1px solid var(--line);overflow:auto;overscroll-behavior:contain;padding:0 20px;scrollbar-width:thin;min-height:90px}\narticle {padding:18px 0 12px}\narticle+article {border-top:1px solid var(--line)}\n.excerpt,blockquote {text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75;border-left:4px solid var(--ink,#ffda53);border-radius:0;padding:0 4px 0 12px;font-weight:500;display:block;max-height:145px;overflow:auto;width:100%}\n.body {white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75;color:#31544a;margin:10px 0 6px;padding:10px 12px;border-radius:10px;background:#f4f8f6}\n.row {margin:6px -6px 0;color:#526860;font-size:13px}\n.jump,.lost {margin-right:auto;color:var(--green)}\n.lost {color:#9d440e}\nfooter {justify-content:space-between;padding:12px;font-size:13px;border-top:1px solid var(--line);flex-wrap:wrap}\n.empty {color:#63756f;margin:28px auto 12px}\n.editor {padding:0 20px 20px;overflow:auto}\nblockquote {margin:6px 0 12px}\n.options {margin-bottom:12px}\n.options .star {margin-left:auto;font-size:14px}\ntextarea {width:100%;min-height:140px;resize:vertical}\n.actions {justify-content:flex-end;margin-top:12px;gap:12px}\n.primary {background:var(--green);color:white;padding:7px 15px}\n.primary:hover{background:#0c4537;color:white}\n@media(max-width:500px){.panel {left:6px;right:6px;top:auto;bottom:8px;width:auto;max-height:85dvh;border-radius:19px}.trigger{right:12px;bottom:max(16px,env(safe-area-inset-bottom))}.tabs{padding-inline:10px}.tabs button{padding:4px 6px}input,textarea{font-size:16px}.rail{display:none}.bar button{padding-inline:6px}}\n@media print {:host {display:none!important}}\n.language {margin-left:3px;color:#10634e;font-size:13px}\n.app[lang=en] .tabs button,.app[lang=en] footer button {font-size:12px;padding-inline:6px}\n.app[lang=en] .row button{padding-inline:5px}\nheader strong{font-size:18px;margin-right:auto}\n.panel.near {left:var(--near-x);top:var(--near-y);right:auto;bottom:auto;width:min(356px,var(--room-x));max-height:var(--room-y);border-radius:17px}\n.near header {padding:9px 9px 4px 16px;flex-shrink:0}\n.near header strong {font-size:16px}\n.near .editor {padding:0 16px 14px;overscroll-behavior:contain;scrollbar-width:thin}\n.near blockquote {margin:3px 0 6px;line-height:1.55;max-height:3.1em;padding-left:9px;scrollbar-width:thin}\n.near .options {margin:0 0 8px}\n.near textarea {display:block;min-height:64px;height:clamp(70px,13vh,108px);max-height:45vh}\n.near .actions {margin-top:10px;gap:8px}\n.near .actions button {padding-block:5px}\n@media(max-height:420px){.near blockquote{max-height:1.55em}.near .editor{padding-bottom:8px}.near header{padding-top:5px}}\n";
  const app=element('div',shadow,'app');
  app.lang=zh?'zh-CN':'en';
  app.dir='ltr';
  const rail=element('div',app,'rail');
  const trigger=button(app,'',()=>panel.hidden ? overview() : close(),'trigger','打开本页标注 · Alt+Shift+H');
  trigger.hidden=true;
  trigger.setAttribute('aria-keyshortcuts','Alt+Shift+H');
  const notebook=document.createElementNS('http://www.w3.org/2000/svg','svg');
  notebook.setAttribute('viewBox','0 0 24 24');
  notebook.setAttribute('aria-hidden','true');
  for (const [fill,d] of [
    ['currentColor','M6 1.5h12A3 3 0 0 1 21 4.5v16a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3v-15a3 3 0 0 1 3-3Z'],
    ['#fffaf0','M6 18h13.3v2.8H6a1.4 1.4 0 0 1 0-2.8Z'],
    ['#ffffff66','M6.5 2h1v14.4h-1Z'],
    ['#ffd060','M14 1.5h4v8l-2-1.6-2 1.6Z'],
    ['white','M10 11h8v1.4h-8Zm0 3h5v1.4h-5Z']
  ]) {
    const path=document.createElementNS(notebook.namespaceURI,'path');
    path.setAttribute('fill',fill);
    path.setAttribute('d',d);
    notebook.append(path);
  }
  trigger.append(notebook);
  const toast=element('div',app,'toast');
  toast.role='status';
  toast.hidden=true;
  const warn=element('div',app,'warn');
  const bar=element('div',app,'bar');
  bar.role='group';
  bar.ariaLabel='划词批注';
  bar.hidden=true;
  bar.addEventListener('mousedown',e=>{if(e.target.tagName!=='INPUT') e.preventDefault();});
  const panel=element('aside',app,'panel');
  panel.ariaLabel='本页标注';
  panel.hidden=true;
  const head=element('header',panel);
  const title=element('strong',head);
  let multi=false;
  const chosen=new Set();
  const multiButton=button(head,'',()=>{
    multi=!multi;
    chosen.clear();
    render();
  },'multi-toggle');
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
  const bulk=element('div',browse,'bulk');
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
  button(actions,'取消',close);
  button(actions,'保存笔记',()=>{if (draft) commit({...draft,note:note.value.trim()});},'primary');
  function translate() {
    app.lang=zh?'zh-CN':'en';
    switchLang.textContent=zh?'EN':'中文';
    switchLang.ariaLabel=L('切换到英文','Switch to Chinese');
    bar.ariaLabel=L('划词批注','Highlight selection');
    panel.ariaLabel=L('本页标注','Page highlights');
    trigger.ariaLabel=L('打开本页标注','Page highlights')+' · Alt+Shift+H';
    head.lastChild.ariaLabel=L('关闭面板','Close panel');
    search.ariaLabel=search.placeholder=L('搜索原文或笔记','Search highlights and notes');
    note.placeholder=L('记下你的想法…','Add your thoughts…');
    note.ariaLabel=L('笔记内容','Note');
    function labels(node,labels) {
      node.querySelectorAll('button').forEach((b,i)=>b.ariaLabel=b.textContent=labels[i]);
    }
    labels(foot,[L('导出摘录','Export MD'),L('备份','Backup'),L('导入','Import'),L('另存 HTML','Save HTML')]);
    labels(actions,[L('取消','Cancel'),L('保存笔记','Save note')]);
    if (draft) {
      const text=note.value, editing=draft;
      draft=null;
      edit(editing,noteAnchor);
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
    clearAnchor();
    return true;
  }
  function close() {
    if (!discard()) return;
    panel.hidden=true;
    multi=false;
    chosen.clear();
    hideBar();
    if (lastFocus?.isConnected) lastFocus.focus({preventScroll:true});
  }
  function openPanel(editing) {
    if (panel.hidden) lastFocus=shadow.activeElement || document.activeElement;
    hideBar();
    panel.hidden=false;
    multiButton.hidden=editing;
    editor.hidden=!editing;
    browse.hidden=editing;
    getSelection()?.removeAllRanges();
  }
  function overview() {
    if (!discard()) return;
    reconnect=null;
    multi=false;
    chosen.clear();
    openPanel(false);
    render();
    search.focus({preventScroll:true});
  }
  function starButton(parent,m,toggle) {
    const label=m.star?L('取消星标','Unstar'):L('设为星标','Star');
    const b=button(parent,'',toggle,'star',label);
    if(parent!==options) b.title=label;
    b.setAttribute('aria-pressed',String(m.star));
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d','M11.1 3.2a1 1 0 0 1 1.8 0l2.52 5.11 5.64.82a1 1 0 0 1 .55 1.71l-4.08 3.98.96 5.62a1 1 0 0 1-1.45 1.05L12 18.84l-5.04 2.65a1 1 0 0 1-1.45-1.05l.96-5.62-4.08-3.98a1 1 0 0 1 .55-1.71l5.64-.82z');
    svg.append(path);
    b.append(svg);
    if(parent===options) element('span',b,'',m.star?L('已设星标','Starred'):label);
    return b;
  }
  function colors(parent,m,fn) {
    readColors();
    const current=m.color?colorValue(m.color):null;
    function swatch(container,color,name) {
      const b=button(container,'',()=>fn(color),'swatch',name);
      b.style.setProperty('--ink',colorValue(color));
      b.setAttribute('aria-pressed',current===colorValue(color));
    }
    for (const [c,name] of Object.entries(palette)) {
      swatch(parent,c,L(name+'高亮',({sun:'Yellow',mint:'Green',rose:'Pink'})[c]+' highlight'));
    }
    const strip=element('div',parent,'favorites');
    strip.role='group';
    strip.ariaLabel=L('常用颜色','Saved colors');
    const label=L('自定义颜色','Custom color');
    const pick=button(parent,'',togglePicker,'custom',label);
    pick.title=label;
    pick.setAttribute('aria-expanded','false');
    function redrawStrip() {
      strip.replaceChildren();
      strip.hidden=!favorites.length;
      for(const c of favorites) swatch(strip,c,L('高亮 ','Highlight ')+c.toUpperCase());
      strip.scrollLeft=0;
      const other=current && !preset(current) && !favorites.includes(current);
      pick.setAttribute('aria-pressed',!!other);
      pick.style.setProperty('--custom',current || ink.sky);
      const selected=strip.querySelector('[aria-pressed=true]');
      if(selected && selected.offsetLeft>=strip.clientWidth) strip.scrollLeft=selected.offsetLeft;
    }
    redrawStrip();
    function fit() {
      if(parent!==bar) return;
      bar.style.top=Math.max(6,Math.min(parseFloat(bar.style.top),innerHeight-bar.offsetHeight-8))+'px';
      bar.style.left=Math.max(6,Math.min(parseFloat(bar.style.left),innerWidth-bar.offsetWidth-8))+'px';
    }
    function togglePicker() {
      const open=parent.querySelector('.picker');
      pick.setAttribute('aria-expanded',String(!open));
      if(open) { open.remove(); pick.focus({preventScroll:true}); return; }
      const box=element('div',parent,'picker');
      const controls=element('div',box,'mix');
      const nativeInput=element('input',controls,'color-input');
      nativeInput.type='color';
      nativeInput.ariaLabel=label;
      const field=element('input',controls,'hex');
      field.ariaLabel=L('十六进制色值','Hex color');
      field.maxLength=7;
      field.spellcheck=false;
      let editing=null;
      const apply=button(controls,'',()=>{
        if(!isHex(nativeInput.value) || apply.disabled) return;
        const color=nativeInput.value.toLowerCase();
        readColors();
        if(editing) {
          if(!favorites.includes(editing)) { reset(); drawList(); return; }
          storeColors(favorites.map(c=>c===editing?color:c));
          reset();
          drawList();
        } else {
          if(!preset(color) && !favorites.includes(color)) storeColors([color,...favorites]);
          fn(preset(color)||color);
        }
      },'primary');
      const cancel=button(controls,L('取消','Cancel'),()=>{reset();drawList();},'cancel');
      const heading=element('div',box,'color-heading',L('常用颜色','Saved colors'));
      const rows=element('div',box,'color-list');
      function reset(target=null) {
        editing=target;
        field.value=nativeInput.value=target || (current && !preset(current)?current:favorites[0] || ink.sky);
        apply.textContent=apply.ariaLabel=target?L('保存','Save'):L('应用','Apply');
        cancel.hidden=!target;
        field.oninput();
      }
      field.oninput=()=>{
        const value='#'+field.value.replace(/^#/,'');
        const valid=isHex(value);
        const duplicate=editing && valid && (preset(value.toLowerCase()) ||
          (value.toLowerCase()!==editing && favorites.includes(value.toLowerCase())));
        apply.disabled=!valid || !!duplicate;
        field.setAttribute('aria-invalid',apply.disabled);
        if(valid) nativeInput.value=value;
      };
      nativeInput.oninput=()=>{
        field.value=nativeInput.value;
        field.oninput();
      };
      field.onkeydown=e=>{if(e.key==='Enter') apply.click();};
      function drawList() {
        redrawStrip();
        rows.replaceChildren();
        heading.hidden=rows.hidden=!favorites.length;
        for(const c of favorites) {
          const row=element('div',rows,'color-row');
          row.classList.toggle('editing',editing===c);
          const use=button(row,c.toUpperCase(),()=>fn(c),'use-color');
          use.style.setProperty('--ink',c);
          const pin=button(row,L('置顶','Pin first'),()=>{
            readColors();
            if(favorites.includes(c)) storeColors([c,...favorites]);
            drawList();
            rows.scrollTop=0;
          },'to-front');
          pin.disabled=favorites[0]===c;
          button(row,L('编辑','Edit'),()=>{
            reset(c);
            drawList();
            field.focus({preventScroll:true});
            field.select();
          },'change-color');
          button(row,L('移除','Remove'),()=>{
            readColors();
            storeColors(favorites.filter(v=>v!==c));
            if(editing===c || !editing) reset();
            drawList();
          },'delete remove-color');
        }
        fit();
      }
      reset();
      drawList();
      field.focus({preventScroll:true});
      field.select();
    }
  }
  // Only the selection toolbar opens a floating editor. Never store DOM ranges in marks.
  let noteAnchor=null, positionFrame=0;
  const viewport=window.visualViewport;
  function clearAnchor() {
    if (noteAnchor && native) CSS.highlights.delete('txhl-preview');
    noteAnchor=null;
    panel.classList.remove('near');
  }
  // Inline links and emphasis can split a single line into many small rectangles.
  function lineCenter(rects,hit) {
    let left=hit.left, right=hit.right;
    const mid=hit.top+hit.height/2;
    for (const r of rects) if (r.width && r.top<=mid && r.bottom>=mid && r.height<=hit.height*2) {
      left=Math.min(left,r.left);
      right=Math.max(right,r.right);
    }
    return (left+right)/2;
  }
  function placeEditor() {
    if (!noteAnchor || panel.hidden) return;
    const {range,line}=noteAnchor;
    const left=(viewport?.offsetLeft || 0)+8, top=(viewport?.offsetTop || 0)+8;
    const right=left+Math.min(document.documentElement.clientWidth,viewport?.width || innerWidth)-16;
    const bottom=top+(viewport?.height || innerHeight)-16;
    panel.style.setProperty('--room-x',Math.max(1,right-left)+'px');
    panel.style.setProperty('--room-y',Math.max(1,bottom-top)+'px');
    const {width,height}=panel.getBoundingClientRect();
    const rects=range.getClientRects();
    const visible=Array.from(rects).filter(r=>r.width && r.height && r.bottom>top && r.top<bottom && r.left<right && r.right>left);
    if (visible.length) {
      const hit=visible.includes(rects[line])?rects[line]:visible[0];
      const box=range.getBoundingClientRect();
      const gap=10, below=bottom-box.bottom-gap, above=box.top-top-gap;
      let x=(noteAnchor.fromSelection?lineCenter(visible,hit):hit.left+hit.width/2)-width/2, y;
      const canRight=right-box.right>=width+gap, canLeft=box.left-left>=width+gap;
      const closerAbove=hit.top-box.top+80<box.bottom-hit.bottom;
      if (below>=height && !(closerAbove && above>=height)) y=box.bottom+gap;
      else if (above>=height) y=box.top-gap-height;
      else if (canRight || canLeft) {
        x=canRight && (!canLeft || box.right-hit.right<=hit.left-box.left)?box.right+gap:box.left-gap-width;
        y=hit.top-height/2;
      } else {
        // A long passage may fill the screen. Keep the clicked line visible where possible.
        y=below>=above?box.bottom+gap:box.top-gap-height;
        if (Math.max(above,below)<0 || box.height>height)
          y=bottom-hit.bottom>=hit.top-top?hit.bottom+gap:hit.top-gap-height;
      }
      noteAnchor.x=x;
      noteAnchor.y=y;
    }
    panel.style.setProperty('--near-x',Math.max(left,Math.min(right-width,noteAnchor.x))+'px');
    panel.style.setProperty('--near-y',Math.max(top,Math.min(bottom-height,noteAnchor.y))+'px');
  }
  function queuePosition() {
    if (!noteAnchor || positionFrame) return;
    positionFrame=requestAnimationFrame(()=>{positionFrame=0;placeEditor();});
  }
  new ResizeObserver(queuePosition).observe(panel);
  viewport?.addEventListener('resize',queuePosition);
  viewport?.addEventListener('scroll',queuePosition);
  window.addEventListener('scroll',queuePosition,{capture:true,passive:true});
  function edit(m,at=null) {
    if (!discard()) return;
    draft={...m};
    openPanel(true);
    noteAnchor=at;
    panel.classList.toggle('near',!!at);
    editor.scrollTop=quote.scrollTop=0;
    title.textContent=m.note?L('编辑笔记','Edit note'):L('写笔记','Add note');
    quote.textContent=m.quote;
    note.value=m.note;
    function choices() {
      options.replaceChildren();
      colors(options,draft,c=>{ draft.color=c; choices(); });
      starButton(options,draft,()=>{draft.star=!draft.star;choices();});
      quote.style.setProperty('--ink',colorValue(draft.color));
      if (at && native) {
        syncColors();
        const preview=new Highlight(at.range);
        preview.priority=1;
        CSS.highlights.set('txhl-preview',preview);
      }
    }
    choices();
    placeEditor();
    note.focus({preventScroll:true});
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
    if (!panel.hidden && !editor.hidden) close();
    save();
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
  function batchChange(mode) {
    if (user && pageKey()!==key) { route(); return; }
    const selected=marks.filter(m=>chosen.has(m.id));
    if(!selected.length) return;
    const notesOnly=mode==='notes';
    const affected=notesOnly?selected.filter(m=>m.note):selected;
    const n=affected.length;
    if(!n) return;
    const source=key;
    const before=new Map(affected.map(m=>[m.id,m]));
    const stamp=JSON.stringify(marks);
    if(mode!=='star') {
      const prompt=notesOnly?L('删除 '+n+' 条笔记？保留高亮和星标。','Remove '+n+' notes? Highlights and stars will stay.'):
        L('删除 '+n+' 条标注及其笔记？','Delete '+n+' highlights and their notes?');
      if(!confirm(prompt) || pageKey()!==source || JSON.stringify(marks)!==stamp) return;
    }
    const star=!selected.every(m=>m.star);
    const changed=new Map();
    marks=marks.flatMap(m=>{
      if(!before.has(m.id)) return [m];
      if(mode==='delete') return [];
      const next=notesOnly?{...m,note:''}:{...m,star};
      changed.set(m.id,next);
      return [next];
    });
    chosen.clear();
    multi=false;
    save();
    say(mode==='star'?L('已更新星标','Stars updated'):notesOnly?L('已删除笔记','Notes removed'):L('已删除标注','Highlights deleted'),()=>{
      if(pageKey()!==source || key!==source) return;
      if(mode==='delete') {
        for(const m of affected) if(!marks.some(x=>x.id===m.id)) marks.push(m);
      } else {
        marks=marks.map(m=>changed.get(m.id)===m?before.get(m.id):m);
      }
      save();
    });
  }
  function batchControls(result) {
    multiButton.hidden=!marks.length && !multi;
    multiButton.textContent=multi?L('完成','Done'):L('多选','Select');
    multiButton.ariaLabel=multiButton.textContent;
    multiButton.setAttribute('aria-pressed',multi);
    bulk.hidden=!multi;
    foot.hidden=multi;
    bulk.replaceChildren();
    if(!multi) return;
    const visible=new Set(result.map(m=>m.id));
    for(const key of chosen) if(!visible.has(key)) chosen.delete(key);
    const selected=result.filter(m=>chosen.has(m.id));
    const label=element('label',bulk,'select-all');
    const all=element('input',label);
    all.type='checkbox';
    all.checked=chosen.size>0 && chosen.size===result.length;
    all.indeterminate=chosen.size>0 && !all.checked;
    all.disabled=!result.length;
    element('span',label,'',L('全选','Select all')+'  '+chosen.size+' / '+result.length);
    all.onchange=()=>{
      chosen.clear();
      if(all.checked) result.forEach(m=>chosen.add(m.id));
      render();
      bulk.querySelector('input').focus({preventScroll:true});
    };
    const star=selected.length && selected.every(m=>m.star);
    button(bulk,star?L('取消星标','Unstar'):L('设为星标','Star'),()=>batchChange('star')).disabled=!chosen.size;
    button(bulk,L('仅删笔记','Clear notes'),()=>batchChange('notes'),'delete').disabled=!selected.some(m=>m.note);
    button(bulk,L('删除标注','Delete'),()=>batchChange('delete'),'delete danger').disabled=!chosen.size;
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
    batchControls(result);
    if (!result.length) {
      element('p',list,'empty',marks.length?L('没有符合条件的标注','No matching highlights'):L('选中一段文字，选择颜色或写笔记。','Select text to highlight it or add a note.'));
      if (marks.length) button(list,L('显示全部','Show all'),()=>{search.value='';filter='all';render();});
    }
    for (const m of result) {
      const item=element('article',list);
      if(multi) {
        const choice=element('label',item,'pick-row');
        const checkbox=element('input',choice);
        checkbox.type='checkbox';
        checkbox.checked=chosen.has(m.id);
        checkbox.ariaLabel=L('选择 ','Select ')+m.quote.slice(0,60);
        checkbox.onchange=()=>{
          if(checkbox.checked) chosen.add(m.id);
          else chosen.delete(m.id);
          batchControls(result);
        };
        const content=element('span',choice,'pick-content');
        const snippet=element('span',content,'excerpt',m.quote);
        snippet.style.setProperty('--ink',colorValue(m.color));
        if(m.note) element('span',content,'body',m.note);
        continue;
      }
      const found=located.has(m.id);
      const link=button(item,m.quote,()=>found?jump(m):rebind(m),'excerpt',found?L('定位原文','Go to text'):L('重新选择原文','Select new text'));
      link.style.setProperty('--ink',colorValue(m.color));
      if (m.note) element('p',item,'body',m.note);
      const row=element('div',item,'row');
      button(row,found?L('定位原文','Go to text'):L('重新定位','Reattach'),()=>found?jump(m):rebind(m),found?'jump':'lost');
      starButton(row,m,()=>commit({...m,star:!m.star}));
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
  function show(m,range,exists,line=0) {
    const rects=range.getClientRects();
    const rect=rects[line] || range.getBoundingClientRect();
    const center=exists?rect.left+rect.width/2:lineCenter(rects,rect);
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
      element('span',bar,'divider');
      button(bar,m.note?L('编辑','Edit'):L('写笔记','Add note'),()=>edit(m,{
        range:range.cloneRange(),line,fromSelection:!exists,x:rect.left,y:rect.bottom+10
      }));
      starButton(bar,m,()=>commit({...m,star:!m.star}));
      if (exists) button(bar,L('删除','Delete'),()=>remove(m),'delete');
    }
    button(bar,'×',()=>{reconnect=null;hideBar();},'close',L('关闭划词工具','Close toolbar'));
    bar.hidden=false;
    const {width,height}=bar.getBoundingClientRect();
    bar.style.left=Math.max(6,Math.min(innerWidth-width-6,center-width/2))+'px';
    bar.style.top=Math.max(6,Math.min(innerHeight-height-6,rect.top>=height+12?rect.top-height-9:rect.bottom+9))+'px';
  }
  function selected() {
    if (!bar.hidden && bar.querySelector('.picker')) return;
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
    const line=Array.from(r.getClientRects()).findIndex(b=>b.width && b.bottom>0 && b.top<innerHeight);
    show(old || {...a,id:id(),color:'sun',note:'',star:false,time:Date.now()},r,!!old,Math.max(0,line));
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
      b.style.setProperty('--ink',colorValue(m.color));
      b.style.top=Math.min(98,Math.max(0,(rect.top+scrollY)/height*100))+'%';
    }
  }
  let lastList='';
  function paint(automatic=false) {
    syncColors();
    const names=rangeNames.concat(customNames);
    const groups=Object.fromEntries(names.map(k=>[k,[]]));
    const idx=marks.length?index():null;
    located.clear();
    for (const m of marks) {
      const range=locate(m,idx);
      if (!range) continue;
      const pos=position(idx.rows,range.startContainer,range.startOffset);
      located.set(m.id,{range,pos});
      groups[colorId(m.color)].push(range);
      if (m.note) groups.note.push(range);
    }
    if (native) for(const c of names) {
      const name='txhl-'+c;
      CSS.highlights.delete(name);
      if (groups[c].length) CSS.highlights.set(name,new Highlight(...groups[c]));
    }
    const notes=marks.filter(m=>m.note.trim()).length;
    trigger.hidden=notes===0;
    trigger.ariaDescription=L('本页 '+marks.length+' 条标注，'+notes+' 条笔记',marks.length+' highlights · '+notes+' notes');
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
    clearAnchor();
    chosen.clear();
    multi=false;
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
      const hit=[...r.getClientRects()].findIndex(b=>e.clientX>=b.left && e.clientX<=b.right && e.clientY>=b.top && e.clientY<=b.bottom);
      if (hit>=0) return show(m,r,true,hit);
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
  window.addEventListener('resize',()=>{hideBar();queuePosition();refresh();});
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
    if (typeof GM_registerMenuCommand==='function') GM_registerMenuCommand('划词高亮 · Text Highlighter',overview);
  }
  window.addEventListener('focus',()=>{
    route();
    try { if (!dirty && !draft && get()!==baseline) { read();paint(); } } catch { blocked=true;warning(); }
  });
})();
