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

function readerUrl(id, number, base = catalog) {
  const url = new URL(base);
  url.searchParams.set('id', id);
  if (number) url.searchParams.set('page', String(number));
  return url;
}

function storage(id, value) {
  const key = 'ultra-tune:material-page:' + id;
  try {
    if (value !== undefined) localStorage.setItem(key, String(value));
    else return Number(localStorage.getItem(key));
  } catch {}
  return 0;
}

function picture(book, art, lazy = false) {
  const image = el('img');
  image.src = asset(book.id, art.src, book.updated).href;
  image.alt = art.alt;
  image.width = art.width;
  image.height = art.height;
  image.decoding = 'async';
  if (lazy) image.loading = 'lazy';
  return image;
}

function makeCard(book) {
  const card = el('article', '', 'material-card');
  const cover = picture(book, book.pages[book.coverPage - 1].illustrations[0], true);
  cover.className = 'cover-img';
  const body = el('div', '', 'material-card-body');
  const meta = [book.englishTitle, book.pages.length + 'ページ'].filter(Boolean).join(' ｜ ');
  body.append(el('p', meta, 'catalog-meta'), el('h2', book.title), el('p', book.summary));
  const resume = storage(book.id);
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
    button.onclick = () => {
      const dialog = get('art-view');
      const large = dialog.querySelector('img');
      large.src = image.src;
      large.alt = image.alt;
      dialog.showModal();
    };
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
  const url = readerUrl(material.id, page);
  if (url.href !== location.href) history[push ? 'pushState' : 'replaceState'](null, '', url);
  storage(material.id, page);
  document.title = current.title + ' | ULTRA TUNE 音楽教材';
  get('page-kicker').textContent = material.kicker || material.title;
  const count = String(page).padStart(2, '0') + ' / ' + material.pages.length;
  get('page-number').textContent = count;
  get('toc-bottom').textContent = count;
  get('page-title').textContent = current.title;
  get('page-subtitle').textContent = current.subtitle || '';
  get('source-note').textContent = material.footer || '';
  get('previous').disabled = page === 1;
  get('next').disabled = page === material.pages.length;
  renderIllustrations(current);
  get('lesson-text').replaceChildren(...current.blocks.filter(b=>b.kind!=='quote').map(renderBlock));
  get('lesson-quotes').replaceChildren(...current.blocks.filter(b=>b.kind==='quote').map(renderBlock));
  renderPractice(current);
  const pdf = material.pdf ? asset(material.id, material.pdf, material.updated).href : '';
  for (const id of ['pdf-view', 'pdf-save']) {
    get(id).hidden = !pdf;
    if (pdf) get(id).href = pdf;
  }
  if (push) {
    get('page-title').focus({preventScroll:true});
    window.scrollTo(0, 0);
  }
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
      material = next;
      const number = requestedPage === null ? storage(id) : Number(requestedPage);
      get('reader').hidden = false;
      get('catalog').hidden = true;
      get('catalog-link').hidden = false;
      display(Number.isInteger(number) && number > 0 && number <= next.pages.length ? number : 1);
    } else {
      const books = await Promise.all(ids.map(load));
      if (ticket !== request) return;
      material = null;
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
get('share-open').onclick = () => {
  get('share-url').value = readerUrl(material.id, page, publicCatalog).href;
  const qr = get('qr-image');
  qr.hidden = false;
  get('qr-error').hidden = true;
  qr.onerror = () => { qr.hidden = true; get('qr-error').hidden = false; };
  qr.src = asset(material.id, 'qr/' + page + '.svg', material.updated).href;
  get('copy-status').textContent = '';
  get('share').showModal();
};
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
get('art-view').addEventListener('close', () => get('art-view').querySelector('img').removeAttribute('src'));
document.addEventListener('keydown', event => {
  if (!material || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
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
  if (event.touches.length !== 1 || event.target.closest('button,a')) return;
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
