/* Shared classroom controls. Practice engines supply their own adapters. */
(() => {
 'use strict';
 const asset = name => new URL(name, document.currentScript?.src || scriptURL).href;
 const scriptURL = document.currentScript.src;
 const FORMAT = 1, MAX_TOKEN = 1120, MAX_QUESTIONS = 5;
 const modes = ['fixed', 'conditions'];
 const names = ['', '授業の課題', '復習の課題', '発展の課題'];
 const adapters = new Map();
 const loaders = new Map();
 let ready, task, restore, routeSerial = 0, routing = false, presentation, step;
 const element = (tag, text, parent) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  parent?.append(node);
  return node;
 };
 const button = (parent, text, click, className = 'study-btn') => {
  const node = element('button', text, parent);
  node.type = 'button';
  node.className = className;
  node.addEventListener('click', click);
  return node;
 };
 const invalid = () => { throw new Error('この課題の内容を読み込めません。配布元にURLを確認してください。'); };
 const load = (name, symbol) => {
  if (window[symbol]) return Promise.resolve(window[symbol]);
  if (loaders.has(name)) return loaders.get(name);
  const pending = new Promise((resolve, reject) => {
   const script = element('script', '', document.head);
   script.src = asset(name);
   script.onload = () => window[symbol] ? resolve(window[symbol]) : reject(Error('必要なファイルを利用できません。'));
   script.onerror = () => { script.remove(); reject(Error('必要なファイルを読み込めませんでした。')); };
  }).finally(() => loaders.delete(name));
  loaders.set(name,pending);
  return pending;
 };
 const bytesToToken = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
 const fingerprint = text => {
  let hash = 2166136261;
  for (const unit of text) hash = Math.imul(hash ^ unit.codePointAt(0), 16777619);
  return (hash >>> 0).toString(36).padStart(7, '0').toUpperCase();
 };
 function encode(data) {
  const token = bytesToToken(new TextEncoder().encode(JSON.stringify(data)));
  if (token.length > MAX_TOKEN) throw Error('QRコードに収まるよう、問題数を減らしてください。');
  return token;
 }
 function decode(token) {
  if (!/^[A-Za-z0-9_-]{1,1120}$/.test(token)) invalid();
  try {
   const bytes = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/')), s => s.charCodeAt(0));
   if (bytesToToken(bytes) !== token) invalid();
   return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
  } catch { return invalid(); }
 }
 function check(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) invalid();
  if (data.v !== FORMAT) throw Error('この課題は現在のアプリが対応していない形式です。アプリを更新するか、配布元に確認してください。');
  const adapter = adapters.get(data.f);
  if (!adapter?.capture || !adapter.read || !modes.includes(data.m) ||
      !Number.isInteger(data.n) || data.n < 1 || data.n > (adapter.max ?? MAX_QUESTIONS) ||
      !Number.isInteger(data.t) || data.t < 0 || data.t >= names.length ||
      !Object.keys(data).every(k => ['v','f','m','n','t','s','p','l'].includes(k)) ||
      (data.l !== undefined && !adapter.steps?.some(item => item.id === data.l)) ||
      (data.m === 'conditions' && data.p !== undefined) || (adapter.fixed && data.m !== 'fixed') ||
      (adapter.conditionsOnly && data.m !== 'conditions')) invalid();
  adapter.read(data);
  return adapter;
 }
 function descriptor(data, token) {
  return {data, token, id: 'UT-' + fingerprint(encode(data)), title: names[data.t]};
 }
 const current = id => task?.data.f === id ? task.data : null;
 function buildDialog(title) {
  const dialog = element('dialog', '', document.body);
  dialog.className = 'learning-dialog';
  const head = element('div', '', dialog);
  head.className = 'learning-dialog-head';
  const h = element('h2', title, head);
  h.id = 'learning-dialog-title-' + document.querySelectorAll('.learning-dialog').length;
  dialog.setAttribute('aria-labelledby', h.id);
  button(head, '閉じる', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), {once:true});
  return dialog;
 }
 function alertMessage(title, message) {
  const dialog = buildDialog(title);
  element('p', message, dialog);
  dialog.showModal();
 }
 function choices(parent, label, options) {
  const row = element('label', label, parent);
  const input = element('select', '', row);
  for (const [value, text] of options) element('option', text, input).value = value;
  return input;
 }
 function actionStatus(parent) {
  const output = element('p', '', parent);
  output.setAttribute('role', 'status');
  return output;
 }
 function save(file) {
  const href = URL.createObjectURL(file);
  const link = element('a', '', document.body);
  link.href = href; link.download = file.name; link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
 }
 function canShare(file) {
  return !!navigator.share && !!navigator.canShare?.({files:[file]});
 }
 async function copy(value, field, status) {
  try {
   await navigator.clipboard.writeText(value);
   status.textContent = 'URLをコピーしました。';
  } catch {
   field.focus(); field.select();
   status.textContent = '選択中のURLをコピーしてください。';
  }
 }
 function qrCanvas(url, qr, correction) {
  const code = qr(0, correction);
  code.addData(url, 'Byte'); code.make();
  const size = code.getModuleCount(), scale = Math.max(4, Math.floor(1000 / (size + 8)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = (size + 8) * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
   if (code.isDark(y, x)) ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
  }
  return canvas;
 }
 async function makeQR(url, allowDense = false) {
  const qr = await load('vendor/qrcode.js', 'qrcode');
  try { return qrCanvas(url, qr, 'M'); }
  catch (error) {
   if (!allowDense) throw error;
   return qrCanvas(url, qr, 'L');
  }
 }
 function share(id) {
  const adapter = adapters.get(id);
  if (!adapter?.capture) return;
  const dialog = buildDialog('課題を共有');
  if (presentation) dialog.classList.add('learning-side');
  element('p', adapter.name, dialog);
  const mode = adapter.fixed || adapter.conditionsOnly ? null : choices(dialog, '共有方式', [['fixed','同一問題'],['conditions','同一条件']]);
  const count = (adapter.max ?? MAX_QUESTIONS) > 1 ? choices(dialog, '問題数', [1,3,5].map(n => [n,n+'問'])) : null;
  const title = choices(dialog, '課題名（任意）', names.map((name,i) => [i,name||'名前を付けない']));
  const confirmation = element('div', '', dialog);
  const preview = element('p', '', confirmation);
  const status = actionStatus(dialog);
  function clear() { confirmation.replaceChildren(preview); status.textContent = ''; }
  for (const field of [mode,count,title]) field?.addEventListener('change', clear);
  try { preview.textContent = adapter.describe(adapter.capture('conditions',1).s); }
  catch (error) { preview.textContent = error.message; }
  button(dialog, '共有URLを作る', () => {
   try {
    clear();
    const type = mode?.value ?? (adapter.conditionsOnly ? 'conditions' : 'fixed'), length = Number(count?.value || 1);
    const {s,p} = adapter.capture(type, length);
    const data = {v:FORMAT,f:id,m:type,n:length,t:Number(title.value),s};
    if (type === 'fixed') data.p = p;
    const activeStep = step?.feature === id ? step.id : current(id)?.l;
    if (activeStep) data.l = activeStep;
    check(data);
    const token = encode(data), assignment = descriptor(data, token);
    const url = new URL(ready.canonical); url.hash = 'task=' + token;
    const panel = element('div', '', confirmation); panel.className = 'learning-share-links';
    element('p', (assignment.title ? assignment.title + ' ／ ' : '') + assignment.id, panel);
    const field = element('input', '', panel);
    field.value = url.href; field.readOnly = true; field.setAttribute('aria-label', '課題URL');
    const tools = element('div', '', panel); tools.className = 'learning-tools';
    button(tools, 'URLをコピー', () => copy(url.href, field, status));
    if (navigator.share) button(tools, '端末で共有', () => {
     navigator.share({title:adapter.name+'の課題',url:url.href}).catch(error => {
      if (error.name !== 'AbortError') copy(url.href, field, status);
     });
    });
    const image = element('div', '', panel);
    button(tools, 'QRコードを表示', async event => {
     const control = event.currentTarget;
     if (image.childNodes.length) { image.hidden = !image.hidden; return; }
     control.disabled = true;
     try {
      const canvas = await makeQR(url.href);
      canvas.setAttribute('aria-label', adapter.name+'の課題を開くQRコード');
      image.append(element('p', adapter.name+'の課題を開く'), canvas);
      button(image, 'QRコードを画像で保存', () => canvas.toBlob(blob => {
       if (blob) save(new File([blob], assignment.id + '_QR.png', {type:'image/png'}));
      }));
     } catch (error) { status.textContent = error.message; }
     finally { control.disabled = false; }
    });
    status.textContent = '共有URLを作成しました。';
   } catch (error) { status.textContent = error.message; }
  }, 'study-btn primary');
  if (presentation) dialog.show(); else dialog.showModal();
 }
 function clearHash() {
  if (location.hash.startsWith('#task=')) history.replaceState(history.state, '', location.pathname + location.search);
 }
 function stopSession({removeHash=true} = {}) {
  routeSerial++;
  const reset = restore;
  restore = null; task = null; step = null;
  document.querySelector('.learning-session')?.remove();
  reset?.();
  if (removeHash) clearHash();
 }
 function exit() {
  if (routing) return;
  stopPresentation();
  if (task || step || restore) stopSession();
 }
 function sessionNote(adapter, title, detail, leave) {
  const note = element('aside', '', null);
  note.className = 'learning-session';
  element('strong', title, note);
  element('p', detail, note);
  button(note, '自由練習にもどる', leave);
  adapter.anchor().before(note);
 }
 async function openHash() {
  if (!location.hash.startsWith('#task=')) { if (task) exit(); return false; }
  const token = location.hash.slice(6);
  if (task?.token === token) return true;
  stopPresentation(); stopSession({removeHash:false});
  const serial = ++routeSerial;
  try {
   const data = decode(token), adapter = check(data);
   const pending = descriptor(data, token);
   task = pending;
   routing = true;
   let prepared;
   try { prepared = adapter.prepare(data); }
   finally { routing = false; }
   if (prepared?.then) prepared = await prepared;
   if (serial !== routeSerial) return false;
   restore = prepared.restore;
   await prepared.begin();
   if (serial !== routeSerial) return false;
   const title = pending.title || '共有課題';
   sessionNote(adapter,title,adapter.name+' ／ '+(data.m==='conditions'?'同一条件':'同一問題')+
    ' ／ '+pending.id+'。練習のボタンを押すと始まります。',() => { exit(); adapter.restart?.(); });
   return true;
  } catch (error) {
   if (serial === routeSerial) { stopSession(); alertMessage('課題を開けません', error.message); }
   return true;
  }
 }
 function steps(id) {
  const adapter = adapters.get(id), dialog = buildDialog('ステップ学習');
  const grid = element('div', '', dialog); grid.className = 'learning-steps';
  for (const item of adapter.steps) {
   const card = element('section', '', grid);
   element('h3', item.name, card); element('p', item.goal, card);
   element('p', item.description, card);
   button(card, 'このステップを練習', () => {
    dialog.close(); exit(); step = {...item,feature:id};
    restore = adapter.beginStep(item);
    sessionNote(adapter,item.name,item.goal,() => { exit(); adapter.restart?.(); });
   }, 'study-btn primary');
  }
  dialog.showModal();
 }
 function stopPresentation() {
  if (!presentation) return;
  const {adapter, bar, target} = presentation;
  presentation = null;
  adapter.stop?.(); bar.remove(); target.classList.remove('learning-projection');
  document.body.classList.remove('learning-present');
  document.querySelector('.learning-side[open]')?.close();
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
 }
 function present(id) {
  const adapter = adapters.get(id);
  stopPresentation();
  const target = adapter.anchor();
  const bar = element('div', '', null); bar.className = 'learning-present-tools';
  element('strong', '授業提示 ／ '+adapter.name, bar);
  const actions = element('div', '', bar); actions.className = 'learning-tools';
  presentation = {adapter,bar,target};
  document.body.classList.add('learning-present'); target.classList.add('learning-projection');
  if (adapter.presentationInside) target.prepend(bar);
  else target.before(bar);
  adapter.present?.(actions, button);
  if (adapter.capture) button(actions,'課題を共有',() => share(id));
  if (document.fullscreenEnabled) button(actions,'全画面／解除',() => {
   const request = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
   request.catch(() => actionStatus(bar).textContent = 'この端末では通常の提示画面を使ってください。');
  });
  button(actions,'通常表示にもどる',stopPresentation);
  target.scrollIntoView({block:'nearest'});
 }
 function exportResult(id, result, context=task) {
  if (!result) return;
  const dialog = buildDialog('練習結果を保存');
  if (context) result = {...result, task:{id:context.id,title:context.title,
   specified:adapters.get(context.data.f).describe(context.data.s)}};
  result = {...result, version:ready.version};
  element('p', '画像やPDFにして、端末に保存できます。提出する場合は学校で使っている方法を利用してください。', dialog);
  element('p', '保存した結果は振り返り用です。本人確認や成績証明には使えません。', dialog);
  const tools = element('div', '', dialog); tools.className = 'learning-tools';
  const status = actionStatus(dialog);
  const files = new Map();
  async function prepare(format) {
   const old = files.get(format);
   if (old) return old;
   const renderer = await load('results.js', 'UTLearningResults');
   const created = await renderer.make(result, format);
   files.set(format, created); return created;
  }
  const extras = element('div', '', dialog); extras.className = 'learning-tools';
  for (const [format,label] of [['png','画像で保存'],['pdf','PDFで保存']]) button(tools,label, async event => {
   const control = event.currentTarget; control.disabled = true; status.textContent = '保存するファイルを作っています…';
   try {
    const files = await prepare(format);
    for (const [i,file] of files.entries()) {
     if (i===0) save(file);
     else if (extras.childNodes.length < i) button(extras,'画像 '+(i+1)+'ページ目を保存',() => save(file));
    }
    status.textContent = files.length>1?'画像はページごとに保存できます。':'保存用ファイルを作成しました。';
   } catch (error) { status.textContent = error.message; }
   finally { control.disabled = false; }
  });
  if (navigator.share && navigator.canShare) button(tools,'共有用PDFを作る',async event => {
   const control = event.currentTarget; control.disabled = true;
   try {
    const [file] = await prepare('pdf');
    if (!canShare(file)) { save(file); control.disabled = false; return; }
    button(tools,'端末で共有',() => navigator.share({files:[file],title:result.title}).catch(error => {
     if (error.name !== 'AbortError') save(file);
    }));
    control.remove();
   } catch (error) { status.textContent = error.message; control.disabled = false; }
  });
  dialog.showModal();
 }
 function register(id, adapter) { adapters.set(id,adapter); }
 function controls(id, host, options={}) {
  const tools = element('div', '', host); tools.className = 'learning-tools learning-entry';
  const adapter = adapters.get(id);
  function fill(parent, close=()=>{}) {
   if (adapter.steps && options.steps!==false) button(parent,'ステップ学習',() => { close(); steps(id); });
   if (adapter.capture) button(parent,'課題を共有',() => { close(); share(id); });
   if (adapter.present && options.presentation!==false) button(parent,'授業提示',() => { close(); present(id); });
  }
  if (options.compact) button(tools,'学習メニュー',() => {
   const dialog = buildDialog('学習メニュー');
   const actions = element('div', '', dialog); actions.className = 'learning-tools';
   fill(actions,() => dialog.close()); dialog.showModal();
  });
  else fill(tools);
  return tools;
 }
 function init(config) {
  ready = config;
  addEventListener('hashchange',openHash);
  document.addEventListener('keydown',event => {
   if (event.key === 'Escape' && presentation && !document.querySelector('.learning-dialog[open]') && !document.fullscreenElement) stopPresentation();
  });
  return openHash();
 }
 window.UTLearning = {register,init,controls,share,steps,present,stopPresentation,button,exportResult,exit,current,
  active:() => task,step:() => step,projecting:() => !!presentation,isRouting:() => routing,
  standaloneSave:save,makeQR,fingerprint,invalid};
})();
