'use strict';

const $ = id => document.getElementById(id);
const routeLabels = { word: 'Word', form: 'Form', guided: 'Hướng dẫn' };
let job;
let checked = {};
let sourceBusy = false;
let wordStarting = false;
let wordOpen = false;
let wordProcessing = false;
let batchPolling = false;
let batchStarting = false;
let checkingState = false;
let sessionAvailable = true;

function targetPath(url) {
  let parsed;
  try { parsed = new URL(url); } catch { /* The tab has no accessible URL. */ }
  if (parsed?.origin !== 'https://olm.vn' || parsed.username || parsed.password
      || !/^\/chu-de\/[^/]+\/quan-ly\/?$/.test(parsed.pathname)) {
    throw Error('Hãy mở trang Quản lý của học liệu nháp trên OLM, rồi mở lại tiện ích tại tab đó.');
  }
  return parsed.origin + parsed.pathname.replace(/\/$/, '');
}

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return { id: tab?.id, target: targetPath(tab?.url) };
}

function message(text, isError = false) {
  $('message').textContent = text;
  $('message').classList.toggle('bad', isError);
}

async function act(action) {
  try { await action(); }
  catch (error) { message(error.message || String(error), true); }
}

function validateJob(value) {
  const validQuestion = (q, top) => q && typeof q.id === 'string' && /^\d+(?:\.\d+)?$/.test(q.id)
    && OLM_KINDS.has(q.type) && OLM_KINDS.get(q.type).route === q.route
    && typeof q.label === 'string' && typeof q.prompt === 'string'
    && ['front', 'back', 'level', 'direction', 'solution'].every(key => typeof q[key] === 'string')
    && ['options', 'answers'].every(key => Array.isArray(q[key]) && q[key].every(text => typeof text === 'string'))
    && Array.isArray(q.pairs) && q.pairs.every(pair => Array.isArray(pair) && pair.length === 2
      && pair.every(text => typeof text === 'string'))
    && Array.isArray(q.errors) && !q.errors.length && Array.isArray(q.children)
    && (top ? q.children.every(child => validQuestion(child, false)) : !q.children.length);
  if (value?.schema !== 'olm-local-v1' || typeof value.id !== 'string' || !/^[a-f0-9-]{20,64}$/i.test(value.id)
      || !Array.isArray(value.questions) || !value.questions.length || value.questions.length > 500
      || !value.questions.every(q => validQuestion(q, true))
      || !unique(value.questions.map(q => q.id))
      || value.wordCount !== value.questions.filter(q => q.route === 'word').length
      || typeof value.wordBase64 !== 'string' || value.wordBase64.length > 16_000_000
      || (value.wordCount > 0 ? !value.wordBase64.startsWith('UEsDB') : !!value.wordBase64)) {
    throw Error('Gói .olmjob hoặc dữ liệu đề không hợp lệ.');
  }
  targetPath(value.target);
  return value;
}

function questionText(q) {
  const lines = [q.prompt];
  if (q.options.length) lines.push(...q.options.map((option, i) => letter(i) + '. ' + option));
  if (q.answers.length) lines.push('Đáp án: ' + q.answers.join(', '));
  if (q.pairs.length) lines.push(...q.pairs.map(pair => pair.join(' => ')));
  if (q.front || q.back) lines.push('Mặt trước: ' + q.front, 'Mặt sau: ' + q.back);
  if (q.type === 'SAP_XEP') lines.push('Chiều: ' + (q.direction === 'doc' ? 'dọc' : q.direction));
  if (q.solution) lines.push('Lời giải: ' + q.solution);
  for (const child of q.children) lines.push('', 'Ý ' + child.id + ' · ' + child.label, questionText(child));
  return lines.join('\n').trim();
}

function syncButtons() {
  const current = job?.questions.find(q => q.id === $('question').value);
  const running = sourceBusy || wordStarting || batchPolling || batchStarting;
  $('choose').disabled = running;
  $('word').disabled = running || wordOpen || wordProcessing || !job?.wordCount;
  $('wordDl').disabled = sourceBusy || !job?.wordCount;
  $('batchStart').disabled = running || wordOpen;
  $('fill').disabled = running || wordOpen || !current || current.route === 'word';
}

function render() {
  const current = job.questions.find(q => q.id === $('question').value);
  const list = $('list');
  list.replaceChildren();
  for (const q of job.questions) {
    const row = document.createElement('div');
    const title = document.createElement('strong');
    const route = document.createElement('span');
    title.textContent = q.id + '. ' + q.label;
    route.textContent = checked[q.id] ? 'Đã kiểm tra' : routeLabels[q.route];
    row.append(title, route);
    list.append(row);
  }
  $('detail').textContent = questionText(current);
  $('done').textContent = checked[current.id] ? 'Bỏ dấu đã kiểm tra' : 'Đánh dấu đã kiểm tra';
  $('fill').textContent = current.route === 'guided' ? 'Mở phần hướng dẫn' : 'Mở và điền Form';
  $('fillHelp').textContent = {
    word: 'Câu này thuộc nhóm Word.',
    form: 'Bạn có thể điền và xem riêng câu này trước khi lưu.',
    guided: 'Tiện ích mở dạng câu và điền phần hỗ trợ. Bạn hoàn thiện tương tác và đáp án trên OLM.',
  }[current.route];
  syncButtons();
}

async function load(value, selectedId) {
  const next = validateJob(value);
  const checkKey = 'checked:' + next.id;
  checked = (await chrome.storage.local.get(checkKey))[checkKey] || {};
  job = next;
  const list = $('question');
  list.replaceChildren();
  for (const q of job.questions) {
    const option = document.createElement('option');
    option.value = q.id;
    option.textContent = q.id + ' · ' + q.label + ' (' + routeLabels[q.route] + ')';
    list.append(option);
  }
  if (job.questions.some(q => q.id === selectedId)) list.value = selectedId;
  const formCount = job.questions.filter(q => q.route === 'form').length;
  $('batch').hidden = !formCount;
  $('batchStop').hidden = true;
  $('batchStatus').hidden = true;
  $('batchStart').textContent = 'Nhập tất cả ' + formCount + ' câu Form';
  $('target').textContent = 'Học liệu đích · ' + job.target;
  $('sourceName').textContent = job.sourceName || 'Gói đề .olmjob';
  $('wordHelp').hidden = !job.wordCount;
  $('job').hidden = false;
  render();
  message('Đã kiểm tra ' + job.questions.length + ' câu/nhóm · ' + job.wordCount + ' Word · '
    + formCount + ' Form · ' + (job.questions.length - job.wordCount - formCount) + ' Hướng dẫn'
    + (sessionAvailable ? '.' : '. Nếu đóng bảng tiện ích, hãy chọn lại tệp.'));
}

async function sendToPage(payload) {
  const tab = await currentTab();
  if (job && tab.target !== targetPath(job.target)) {
    throw Error('Tab hiện tại khác học liệu đích. Chọn lại đề Word trên trang quản lý của học liệu muốn nhập.');
  }
  let result;
  try { result = await chrome.tabs.sendMessage(tab.id, { ...payload, target: tab.target }); }
  catch { throw Error('Chưa kết nối được trang OLM. Tải lại tab học liệu sau khi cài tiện ích.'); }
  if (!result?.ok) throw Error(result?.error || 'Không xác nhận được kết quả trên OLM.');
  return result;
}

async function refreshState(check = false) {
  if (checkingState) return;
  checkingState = true;
  try {
    const word = await sendToPage({ action: 'word-status' });
    const wordChanged = wordOpen !== word.open;
    wordOpen = word.open;
    wordProcessing = word.active;
    $('wordCheck').hidden = !word.message;
    $('wordCheckStatus').textContent = word.message ? [word.name, word.message].filter(Boolean).join(' · ') : '';
    if (!job || $('batch').hidden || !(check || wordChanged || batchPolling || batchStarting)) return;
    const inspect = (check || wordChanged) && !wordOpen && !batchPolling;
    const state = await sendToPage({ action: 'batch-status', check: inspect,
      questions: inspect ? job.questions.filter(q => q.route === 'form') : undefined });
    batchPolling = state.active;
    $('batchStop').hidden = !state.active;
    $('batchStop').disabled = state.stopping;
    const status = wordOpen ? 'Hoàn tất bước lưu Word trên OLM trước khi nhập Form.'
      : (inspect && state.readiness) || state.message || '';
    $('batchStatus').hidden = !status;
    $('batchStatus').textContent = status;
  } finally {
    checkingState = false;
    syncButtons();
  }
}

$('choose').onclick = () => $('file').click();
$('file').onchange = () => act(async () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (!file) return;
  const { target } = await currentTab();
  const type = file.name.split('.').at(-1).toLowerCase();
  if (!['docx', 'txt', 'olmjob'].includes(type)) throw Error('Chọn một tệp .docx, .txt hoặc .olmjob.');
  if (file.size > 20_000_000) throw Error('Tệp không được vượt quá 20 MB.');
  sourceBusy = true;
  syncButtons();
  try {
    message('Đang đọc và kiểm tra đề…');
    $('job').hidden = true;
    job = undefined;
    await chrome.storage.session.remove(['activeJob', 'currentId']);
    const next = validateJob(type === 'olmjob' ? JSON.parse(await file.text()) : await makeSourceJob(file, target));
    if (targetPath(next.target) !== target || (await currentTab()).target !== target) {
      throw Error('Đề đang trỏ tới học liệu khác. Hãy mở đúng tab hoặc chọn lại tệp Word nguồn tại học liệu mới.');
    }
    next.sourceName = file.name;
    try {
      await chrome.storage.session.set({ activeJob: next, currentId: null });
      sessionAvailable = true;
    } catch {
      sessionAvailable = false;
      await chrome.storage.session.remove(['activeJob', 'currentId']);
    }
    await load(next);
  } finally {
    sourceBusy = false;
    syncButtons();
  }
  refreshState(true).catch(() => {});
});

$('question').onchange = () => {
  render();
  if (sessionAvailable) chrome.storage.session.set({ currentId: $('question').value }).catch(() => {});
};
$('word').onclick = () => act(async () => {
  wordStarting = true;
  syncButtons();
  try {
    const result = await sendToPage({ action: 'word', base64: job.wordBase64, count: job.wordCount });
    message(result.message);
    await refreshState();
  } finally {
    wordStarting = false;
    syncButtons();
  }
});
$('wordDl').onclick = () => act(async () => {
  const bytes = Uint8Array.from(atob(job.wordBase64), char => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: DOCX_TYPE }));
  const download = document.createElement('a');
  download.href = url;
  download.download = 'De_import_OLM.docx';
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('fill').onclick = () => act(async () => {
  const question = job.questions.find(q => q.id === $('question').value);
  message((await sendToPage({ action: 'form', question })).message);
});
$('batchStart').onclick = () => act(async () => {
  batchStarting = true;
  syncButtons();
  try {
    message((await sendToPage({ action: 'batch-form', questions: job.questions.filter(q => q.route === 'form') })).message);
    batchPolling = true;
    await refreshState();
  } finally {
    batchStarting = false;
    syncButtons();
  }
});
$('batchStop').onclick = () => act(async () => {
  await sendToPage({ action: 'batch-stop' });
  await refreshState();
});
$('done').onclick = () => act(async () => {
  const id = $('question').value;
  const next = { ...checked, [id]: !checked[id] };
  await chrome.storage.local.set({ ['checked:' + job.id]: next });
  checked = next;
  render();
});

act(async () => {
  const { target } = await currentTab();
  const { activeJob, currentId } = await chrome.storage.session.get(['activeJob', 'currentId']);
  if (activeJob && targetPath(activeJob.target) === target) await load(activeJob, currentId);
  await refreshState(true);
});
setInterval(() => refreshState().catch(() => {}), 1200);
