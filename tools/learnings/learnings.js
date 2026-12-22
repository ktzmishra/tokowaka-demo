/*
 * Learnings panel for Experience Workspace (a library plugin).
 * Shows the learnings that fit the page being edited, marks the ones already on the page, and asks the
 * assistant to apply one, or to roll back one already applied. The learnings themselves are read, as the
 * signed-in author, from the site's
 * DA content (/asianpaints/learnings.json), so no learning data lives in this code repository.
 */
import DA_SDK from 'https://da.live/nx/utils/sdk.js';

const DATA_PATH = '/asianpaints/learnings.json';
const SOURCE_CHIP = { 'A/B test': 'ab', 'Your publishing': 'pub' }; // any other source is an AI-answers learning
const root = document.getElementById('learnings');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showStatus(message) {
  root.replaceChildren(el('p', 'status', message));
}

/* Outside Experience Workspace (local testing only): ?mock&path=/blogs/x uses a fixed context and local data. */
async function connect() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('mock')) return DA_SDK;
  const path = params.get('path') || '/blogs/painting-cost-per-sq-ft-india';
  return {
    context: { org: 'ktzmishra', repo: 'tokowaka-demo', path },
    actions: {
      daFetch: (url) => fetch(url.replace(/^https:\/\/admin\.da\.live\/source\/[^/]+\/[^/]+/, '')),
      setPrompt: (text) => { document.body.dataset.lastPrompt = text; },
      subscribeLiveDocument: (callback) => {
        window.mockDocument = callback; // lets a local test change the page
        callback({ html: params.get('html') || '' });
        return () => {};
      },
    },
  };
}

function learningsFrom(data) {
  if (Array.isArray(data?.learnings)) return data.learnings;
  if (Array.isArray(data?.data)) { // the same rows authored as a DA sheet
    return data.data.map((row) => ({ ...row, match: String(row.match || '').split('\n').filter(Boolean) }));
  }
  return [];
}

/* Sends a prompt to the assistant; outside the assistant, copies it for the author to paste. */
async function send(actions, prompt, button) {
  if (typeof actions.setPrompt === 'function') {
    actions.setPrompt(prompt, { autoSend: true });
    button.textContent = 'Sent to the assistant';
  } else {
    await navigator.clipboard.writeText(prompt);
    button.textContent = 'Prompt copied: paste it in the assistant';
  }
}

function actionButton(className, label, onClick) {
  const node = el('button', className, label);
  node.type = 'button';
  node.dataset.label = label;
  node.addEventListener('click', () => onClick(node));
  return node;
}

function fits(learning, path) {
  return (learning.match || []).some((pattern) => {
    try {
      return new RegExp(pattern, 'i').test(path);
    } catch {
      return false;
    }
  });
}

function card(learning, actions) {
  const item = el('article', 'card');
  item.dataset.id = learning.id;

  const chips = el('div', 'chips');
  chips.append(el('span', `chip source ${SOURCE_CHIP[learning.source] || 'ai'}`, learning.source));
  chips.append(el('span', 'chip label', learning.label));
  item.append(chips, el('h2', 'title', learning.title));

  const result = el('p', 'result');
  result.append(el('strong', 'metric', learning.metric), document.createTextNode(` ${learning.metricLabel}`));
  item.append(result);
  if (learning.image) {
    const img = el('img', 'thumb');
    img.src = learning.image;
    img.alt = '';
    img.loading = 'lazy';
    item.append(img);
  }
  item.append(el('p', 'detail', learning.detail));

  const todo = el('p', 'todo');
  todo.append(el('span', 'todo-label', 'What to do: '), document.createTextNode(learning.whatToDo));
  item.append(todo);

  const footer = el('div', 'actions');
  const applied = el('p', 'applied', '✓ Applied on this page');
  const rollbackPrompt = learning.rollbackPrompt || `Roll back the "${learning.title}" learning on this page.`;
  const apply = actionButton('apply', 'Apply with assistant', (node) => send(actions, learning.applyPrompt, node));
  const rollback = actionButton('rollback', 'Roll back', (node) => send(actions, rollbackPrompt, node));
  footer.append(applied, rollback, apply);
  item.append(footer);
  return item;
}

function markApplied(html) {
  const text = (html || '').replace(/<[^>]+>/g, ' ').toLowerCase();
  root.querySelectorAll('.card').forEach((item) => {
    const marker = item.dataset.marker || '';
    const isApplied = Boolean(marker) && text.includes(marker);
    if (item.classList.contains('is-applied') !== isApplied) { // the page changed: offer the next action afresh
      item.querySelectorAll('button').forEach((node) => { node.textContent = node.dataset.label; });
    }
    item.classList.toggle('is-applied', isApplied);
  });
}

async function init() {
  const { context, actions } = await connect();
  const path = (context.path || '/').replace(/\.html$/, '');
  const url = `https://admin.da.live/source/${context.org}/${context.repo}${DATA_PATH}`;
  let data;
  try {
    const response = await actions.daFetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
  } catch (error) {
    showStatus(`Learnings are not available for this site yet (${DATA_PATH}: ${error.message}).`);
    return;
  }

  const fitting = learningsFrom(data).filter((learning) => fits(learning, path));
  const header = el('header', 'header');
  header.append(el('h1', 'heading', 'Learnings for this page'));
  const types = [...new Set(fitting.map((learning) => learning.pageType))];
  const kinds = el('p', 'page-types', types.length ? types.join(' · ') : 'No matching page type');
  header.append(kinds);

  const list = el('div', 'cards');
  fitting.forEach((learning) => {
    const item = card(learning, actions);
    item.dataset.marker = (learning.marker || '').toLowerCase();
    list.append(item);
  });

  const note = el('p', 'note', data.note || '');
  root.replaceChildren(header, fitting.length ? list : el('p', 'status', 'No learnings for this kind of page yet.'), note);

  if (typeof actions.subscribeLiveDocument === 'function') {
    try {
      actions.subscribeLiveDocument(({ html }) => markApplied(html));
    } catch {
      // live updates are an extra: the cards still work without them
    }
  }
}

init();
