'use strict';

const get = id => document.getElementById(id);
const publicCatalog = new URL(document.querySelector('link[rel=canonical]').href);
const catalog = new URL('./', location.href);
const app = new URL('../', catalog);
const validId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const practiceNames = Object.freeze({
  tone: '単音・和音／音色切替', tuner: 'チューナー・音程判定',
  band: '吹奏楽チューニング', recording: '録音・振り返り',
  keyboard: '88鍵盤／音色切替', harmony: '平均律・純正律の長三和音',
  song: '授業・楽曲', metro: 'メトロノーム', rhythm: 'リズムトレーニング',
  staff: '五線譜・音階', solfege: 'ソルフェージュ', basics: 'ULTRA BASICS',
});
const cache = new Map();
let ids, material, page = 1, request = 0;
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

function asset(id, path, revision) {
  if (!validId.test(id) || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.[a-zA-Z0-9]+$/.test(path)) {
    throw Error('教材ファイルのパスが無効です。');
  }
  const url = new URL(id + '/' + path, catalog);
  if (revision) url.searchParams.set('v', revision);
  return url;
}

async function json(url) {
  const response = await fetch(url, {cache:'no-cache'});
  if (!response.ok) throw Error('教材データを取得できません。');
  return response.json();
}

async function load(id) {
  if (!cache.has(id)) {
    const data = await json(asset(id, 'material.json'));
    if (!(data.pages?.length && data.title && data.pages[data.coverPage - 1]?.illustrations?.length)) {
      throw Error('教材データが揃っていません。');
    }
    cache.set(id, {...data, id});
  }
  return cache.get(id);
}

function readerUrl(id, selection, base = catalog) {
  const url = new URL(base);
  url.searchParams.set('id', id);
  if (selection) url.searchParams.set(typeof selection === 'number' ? 'page' : 'edition', selection);
  return url;
}

function storage(id, type, value) {
  const key = 'ultra-tune:material-' + type + ':' + id;
  try {
    if (value !== undefined) localStorage.setItem(key, String(value));
    else return localStorage.getItem(key);
  } catch {}
}

function materialAsset(book, path) {
  return asset(book.id, path, book.revision || book.updated);
}

function picture(book, art, lazy = false) {
  const image = el('img');
  image.src = materialAsset(book, art.src).href;
  image.alt = art.alt;
  image.width = art.width;
  image.height = art.height;
  image.decoding = 'async';
  if (lazy) image.loading = 'lazy';
  return image;
}

const artDialog = get('art-view');
const viewport = get('art-viewport');
const zoomImage = viewport.querySelector('img');
const pointers = new Map();
let zoom = 1, artwork;

function openArtwork(image, art) {
  const diagram = !!material.defaultEdition;
  artwork = diagram ? art : undefined;
  zoom = 1;
  artDialog.classList.toggle('zoom-enabled', diagram);
  get('zoom-tools').hidden = !diagram;
  get('art-title').textContent = diagram ? material.title : 'イラスト';
  viewport.tabIndex = diagram ? 0 : -1;
  if (diagram) {
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', '拡大した教材');
  } else {
    viewport.removeAttribute('role');
    viewport.removeAttribute('aria-label');
  }
  zoomImage.src = image.src;
  zoomImage.alt = image.alt;
  artDialog.showModal();
  if (diagram) setZoom(1);
}

function setZoom(value, anchor = {x:viewport.clientWidth / 2,y:viewport.clientHeight / 2}, destination = anchor) {
  const x = (viewport.scrollLeft + anchor.x - zoomImage.offsetLeft) / (zoomImage.offsetWidth || 1);
  const y = (viewport.scrollTop + anchor.y - zoomImage.offsetTop) / (zoomImage.offsetHeight || 1);
  zoom = Math.max(1, Math.min(5, value));
  const width = Math.min(viewport.offsetWidth, viewport.offsetHeight * artwork.width / artwork.height) * zoom;
  zoomImage.style.width = `${width}px`;
  zoomImage.style.height = `${width * artwork.height / artwork.width}px`;
  viewport.scrollLeft = x * zoomImage.offsetWidth + zoomImage.offsetLeft - destination.x;
  viewport.scrollTop = y * zoomImage.offsetHeight + zoomImage.offsetTop - destination.y;
  get('zoom-out').disabled = zoom === 1;
  get('zoom-in').disabled = zoom === 5;
}

function pointerCenter() {
  const [first, second] = pointers.values();
  return second ? {x:(first.x + second.x) / 2,y:(first.y + second.y) / 2,
    distance:Math.hypot(first.x - second.x, first.y - second.y)} : first;
}

function pointerLocation(event) {
  const box = viewport.getBoundingClientRect();
  return {x:event.clientX - box.left,y:event.clientY - box.top};
}

viewport.addEventListener('pointerdown', event => {
  if (!artwork || event.button !== 0 || pointers.size === 2) return;
  pointers.set(event.pointerId, pointerLocation(event));
  viewport.setPointerCapture(event.pointerId);
});
viewport.addEventListener('pointermove', event => {
  if (!pointers.has(event.pointerId)) return;
  const before = pointerCenter();
  pointers.set(event.pointerId, pointerLocation(event));
  const after = pointerCenter();
  if (before.distance > 0) setZoom(zoom * after.distance / before.distance, before, after);
  else viewport.scrollBy(before.x - after.x, before.y - after.y);
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  viewport.addEventListener(name, event => pointers.delete(event.pointerId));
}
get('zoom-out').onclick = () => setZoom(zoom / 1.5);
get('zoom-in').onclick = () => setZoom(zoom * 1.5);
get('zoom-reset').onclick = () => setZoom(1);
window.addEventListener('resize', () => { if (artDialog.open && artwork) setZoom(zoom); });
artDialog.addEventListener('close', () => {
  pointers.clear();
  artwork = undefined;
  zoomImage.removeAttribute('src');
  zoomImage.removeAttribute('style');
});

function makeCard(book) {
  const card = el('article', '', 'material-card');
  const cover = picture(book, book.thumbnail || book.pages[book.coverPage - 1].illustrations[0], true);
  cover.className = 'cover-img';
  const body = el('div', '', 'material-card-body');
  const meta = [book.englishTitle, book.defaultEdition ? book.pages.map(p => p.title).join('・') : book.pages.length + 'ページ'].filter(Boolean).join(' ｜ ');
  body.append(el('p', meta, 'catalog-meta'), el('h2', book.title), el('p', book.summary));
  const resume = Number(storage(book.id, 'page'));
  const button = el('a', resume > 1 && resume <= book.pages.length ? resume + 'ページから読む' : '教材を読む', 'open-material');
  button.href = readerUrl(book.id).href;
  body.append(button);
  if (book.updated) {
    const stamp = el('p', '更新 ' + book.updated, 'catalog-meta');
    body.append(stamp);
  }
  card.append(cover, body);
  return card;
}

function renderIllustrations(current) {
  get('illustrations').replaceChildren(...(current.illustrations || []).map(art => {
    const button = el('button', '', 'art-button');
    button.type = 'button';
    const image = picture(material, art);
    button.append(image, el('span', '拡大'));
    button.setAttribute('aria-label', art.alt + 'を拡大');
    button.onclick = () => openArtwork(image, art);
    return button;
  }));
}

function renderBlock(block) {
  if (block.kind === 'section') {
    const section = el('section', '', 'lesson-section');
    section.append(el('h2', block.heading), ...block.paragraphs.map(p => el('p', p)));
    return section;
  }
  return block.kind === 'quote' ? el('blockquote', block.text, 'lesson-quote') : el('p', block.text);
}

function renderPractice(current) {
  const links = (current.practice || []).filter(id => Object.hasOwn(practiceNames, id)).map(id => {
    const link = el('a', practiceNames[id]);
    const url = new URL(app);
    url.searchParams.set('practice', id);
    url.searchParams.set('material', material.id);
    url.searchParams.set('page', String(page));
    link.href = url.href;
    return link;
  });
  get('practice-links').replaceChildren(...links);
  get('related').hidden = !links.length;
}

function display(number, push = false) {
  if (!material || !Number.isInteger(number) || number < 1 || number > material.pages.length) return;
  page = number;
  const current = material.pages[page - 1];
  const url = readerUrl(material.id, current.edition || page);
  if (url.href !== location.href) history[push ? 'pushState' : 'replaceState'](null, '', url);
  if (current.edition) {
    if (push) storage(material.id, 'edition', current.edition);
    for (const [i, button] of [...get('edition-switch').children].entries()) {
      button.setAttribute('aria-pressed', String(i + 1 === page));
    }
  } else storage(material.id, 'page', page);
  document.title = current.title + ' | ULTRA TUNE 音楽教材';
  get('page-kicker').textContent = material.kicker || material.title;
  const count = String(page).padStart(2, '0') + ' / ' + material.pages.length;
  get('page-number').textContent = count;
  get('toc-bottom').textContent = count;
  get('page-title').textContent = current.edition ? material.title : current.title;
  get('page-subtitle').textContent = current.subtitle || '';
  get('source-note').textContent = material.footer || '';
  get('previous').disabled = page === 1;
  get('next').disabled = page === material.pages.length;
  renderIllustrations(current);
  const blocks = current.blocks || [];
  get('lesson-text').replaceChildren(...blocks.filter(b=>b.kind!=='quote').map(renderBlock));
  get('lesson-quotes').replaceChildren(...blocks.filter(b=>b.kind==='quote').map(renderBlock));
  renderPractice(current);
  const pdf = material.pdf && !current.edition ? materialAsset(material, material.pdf).href : '';
  for (const id of ['pdf-view', 'pdf-save']) {
    get(id).hidden = !pdf;
    if (pdf) get(id).href = pdf;
  }
  if (push && !current.edition) {
    get('page-title').focus({preventScroll:true});
    window.scrollTo(0, 0);
  }
}

function configureReader(book) {
  const editions = !!book?.defaultEdition;
  document.body.classList.toggle('edition-view', editions);
  get('toc-open').hidden = editions;
  get('pdf-open').hidden = !editions || !(book.pdf || book.pages.some(p => p.pdf));
  const switcher = get('edition-switch');
  switcher.hidden = !editions;
  switcher.replaceChildren(...(editions ? book.pages.map((p,i) => {
    const button = el('button', p.title);
    button.type = 'button';
    button.onclick = () => display(i + 1, true);
    return button;
  }) : []));
}

function navigate(offset) {
  display(page + offset, true);
}

function openToc() {
  get('chapter-list').replaceChildren(...material.pages.map((p, i) => {
    const row = el('li');
    const button = el('button', p.title);
    if (i + 1 === page) button.setAttribute('aria-current', 'page');
    button.onclick = () => {
      get('toc').close();
      display(i + 1, true);
    };
    row.append(button);
    return row;
  }));
  get('toc').showModal();
  get('chapter-list').querySelector('[aria-current="page"]').focus();
}

async function openRoute() {
  const ticket = ++request;
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  const requestedPage = params.get('page');
  try {
    ids ??= await json(new URL('index.json', catalog));
    if (id && ids.includes(id)) {
      const next = await load(id);
      if (ticket !== request) return;
      if (material?.id !== next.id) configureReader(next);
      material = next;
      let number = Number(requestedPage ?? storage(id, 'page'));
      if (next.defaultEdition) {
        const choices = [params.get('edition'), next.pages[number - 1]?.edition, storage(id, 'edition'), next.defaultEdition];
        const edition = choices.find(value => next.pages.some(p => p.edition === value));
        number = next.pages.findIndex(p => p.edition === edition) + 1;
      }
      get('reader').hidden = false;
      get('catalog').hidden = true;
      get('catalog-link').hidden = false;
      display(Number.isInteger(number) && number > 0 && number <= next.pages.length ? number : 1);
    } else {
      const books = await Promise.all(ids.map(load));
      if (ticket !== request) return;
      material = null;
      configureReader(null);
      get('catalog').hidden = false;
      get('reader').hidden = true;
      get('catalog-link').hidden = true;
      document.body.classList.remove('presentation');
      get('present').setAttribute('aria-pressed','false');
      get('present').textContent = '授業提示';
      document.title = '音楽教材 | ULTRA TUNE';
      get('material-list').replaceChildren(...books.map(makeCard));
      get('catalog-status').textContent = id ? '指定された教材が見つかりませんでした。' : '';
    }
  } catch (error) {
    if (ticket !== request) return;
    get('catalog').hidden = false;
    get('reader').hidden = true;
    get('catalog-status').textContent = error.message;
  }
}

get('previous').onclick = () => navigate(-1);
get('next').onclick = () => navigate(1);
get('toc-open').onclick = get('toc-bottom').onclick = openToc;
get('present').onclick = () => {
  const on = document.body.classList.toggle('presentation');
  get('present').setAttribute('aria-pressed', String(on));
  get('present').textContent = on ? '授業提示を終了' : '授業提示';
};
function showShareTarget(selection) {
  get('share-url').value = readerUrl(material.id, selection, publicCatalog).href;
  const qr = get('qr-image');
  const save = get('qr-save');
  qr.hidden = save.hidden = false;
  get('qr-error').hidden = true;
  qr.onerror = () => { qr.hidden = save.hidden = true; get('qr-error').hidden = false; };
  qr.src = save.href = materialAsset(material, 'qr/' + (selection || 'material') + '.svg').href;
  save.download = `${material.id}-${selection || 'material'}-qr.svg`;
  get('copy-status').textContent = '';
}
get('share-open').onclick = () => {
  const edition = material.pages[page - 1].edition;
  const target = get('share-target');
  get('share-title').textContent = edition ? '教材を共有' : 'このページを共有';
  get('share-target-label').hidden = target.hidden = !edition;
  if (edition) {
    target.replaceChildren(new Option('教材URL', ''), ...material.pages.map(p => new Option(p.title, p.edition)));
    target.value = edition;
  }
  showShareTarget(edition || page);
  get('share').showModal();
};
get('share-target').onchange = event => showShareTarget(event.target.value);
get('share').addEventListener('close', () => {
  const qr = get('qr-image');
  qr.onerror = null;
  qr.removeAttribute('src');
});
get('copy').onclick = async () => {
  const input = get('share-url');
  try {
    await navigator.clipboard.writeText(input.value);
    get('copy-status').textContent = 'URLをコピーしました。';
  } catch {
    input.focus();
    input.select();
    get('copy-status').textContent = '選択中のURLをコピーしてください。';
  }
};
get('pdf-open').onclick = () => {
  const options = material.pages.map(p => [p.title, p.pdf]);
  options.push([material.duplex?.label || '原本', material.pdf]);
  get('pdf-options').replaceChildren(...options.filter(([,file]) => file).map(([label,file]) => {
    const row = el('li'), actions = el('div', '', 'pdf-actions');
    const open = el('a', '開く・印刷', 'dialog-link'), save = el('a', '保存', 'dialog-link');
    open.href = save.href = materialAsset(material, file).href;
    open.target = '_blank'; open.rel = 'noopener';
    open.setAttribute('aria-label', label + ' PDFを開く・印刷');
    save.setAttribute('aria-label', label + ' PDFを保存');
    save.download = `${material.title}_${label}.pdf`;
    actions.append(open, save);
    row.append(el('strong', label + '（PDF）'), actions);
    return row;
  }));
  get('print-settings').textContent = material.duplex?.instructions || '';
  get('print').showModal();
};
document.addEventListener('keydown', event => {
  if (!material || material.defaultEdition || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
      event.target.closest('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open]')) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    navigate(event.key === 'ArrowRight' ? 1 : -1);
  }
});
let gesture;
const lesson = get('lesson');
lesson.addEventListener('touchstart', event => {
  gesture = undefined;
  if (material?.defaultEdition || event.touches.length !== 1 || event.target.closest('button,a')) return;
  const {clientX,clientY} = event.touches[0];
  gesture = {clientX,clientY};
}, {passive:true});
lesson.addEventListener('touchcancel', () => { gesture = undefined; });
lesson.addEventListener('touchend', event => {
  if (!gesture || event.touches.length || event.changedTouches.length !== 1) return;
  const {clientX,clientY} = event.changedTouches[0];
  const x = clientX - gesture.clientX, y = clientY - gesture.clientY;
  gesture = undefined;
  if (Math.abs(x) >= 62 && Math.abs(x) > Math.abs(y) * 1.6) navigate(x < 0 ? 1 : -1);
}, {passive:true});
window.addEventListener('popstate', openRoute);
openRoute();
