'use strict';

const pairForms = ['NOI_CHEO', 'GHEP_NOI_KEO_THA', 'GHEP_CAP'];
const batchTypes = new Set([...pairForms, 'SAP_XEP', 'FLASHCARD']);
let batchState = null;
let batchNotice;

function batchProgress(text) {
  batchState.message = text;
  if (!batchNotice?.isConnected) {
    batchNotice = document.createElement('div');
    batchNotice.setAttribute('role', 'status');
    Object.assign(batchNotice.style, {
      position: 'fixed', top: '12px', right: '12px', zIndex: '2147483647',
      maxWidth: 'min(380px, 90vw)', padding: '10px 14px', background: '#173653',
      color: 'white', borderRadius: '8px', font: '14px/1.4 system-ui',
      boxShadow: '0 3px 12px #0003', pointerEvents: 'none',
    });
    document.body.append(batchNotice);
  }
  batchNotice.textContent = text;
}

function validateBatchQuestion(q) {
  validateQ(q);
  if (!batchTypes.has(q.type) || q.route !== 'form' || !/^\d+$/.test(q.id)
      || typeof q.solution !== 'string') {
    throw Error('Câu ' + q.id + ' không thuộc nhóm Form tự động.');
  }
  const filled = value => typeof value === 'string' && !!value.trim();
  const valid = pairForms.includes(q.type)
    ? filled(q.prompt) && q.pairs.length >= 2
      && q.pairs.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(filled))
    : q.type === 'SAP_XEP'
      ? filled(q.prompt) && q.options.length >= 3 && q.options.every(filled)
        && ['doc', 'ngang'].includes(q.direction)
      : filled(q.front) && filled(q.back);
  if (!valid) throw Error('Câu ' + q.id + ' thiếu dữ liệu Form bắt buộc.');
}

async function batchKey(q) {
  const source = JSON.stringify([q.id, q.type, q.prompt, q.level, q.pairs, q.options,
    q.direction, q.front, q.back, q.solution]);
  const hashed = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  return Array.from(new Uint8Array(hashed), value => value.toString(16).padStart(2, '0')).join('');
}

const labelsFor = button => [button.innerText, button.title, button.getAttribute('aria-label')].map(normalize);
const enabled = button => !button.disabled && button.getAttribute('aria-disabled') !== 'true';
const questionIds = value => Array.from(value.matchAll(/\bID:\s*(\d{5,})\b/gi), match => match[1]);

function bankSnapshot() {
  const panel = document.querySelector('[role="tabpanel"][id$="-content-this-cate"]');
  if (!visible(panel)) throw Error('Mở thẻ “Học liệu này” để Extension đối chiếu danh sách câu.');
  const text = panel.innerText;
  const count = normalize(text).match(/\((\d+)\)\s*câu hỏi\b/u);
  const empty = text.split('\n').some(line => normalize(line) === 'chưa có câu hỏi nào.');
  if (!count && !empty) throw Error('Chưa đọc được số câu trong thẻ “Học liệu này”. Đợi OLM tải xong.');
  const cards = new Map();
  for (const button of panel.querySelectorAll('button')) {
    if (!visible(button) || !labelsFor(button).includes('sửa câu hỏi')) continue;
    for (let card = button.parentElement; card && card !== panel; card = card.parentElement) {
      const ids = questionIds(card.innerText || '');
      if (ids.length > 1) break;
      if (ids.length === 1 && card.querySelector('input[type="checkbox"],[role="checkbox"]')) {
        if (cards.has(ids[0])) throw Error('Mã câu hỏi xuất hiện ở nhiều thẻ OLM.');
        cards.set(ids[0], card);
        break;
      }
    }
  }
  const total = count ? Number(count[1]) : 0;
  if ((empty && total !== 0) || cards.size > total) throw Error('Số câu OLM hiển thị chưa nhất quán.');
  if (total > 0 && cards.size === 0) throw Error('Không nhận diện được mã câu hỏi trong danh sách OLM.');
  return { total, cards };
}

function confirmSaved(before, q) {
  const after = bankSnapshot();
  if (after.total !== before.total + 1) return null;
  const added = [...after.cards].filter(([id]) => !before.cards.has(id));
  if (added.length !== 1) return null;
  const [id, card] = added[0];
  const expected = new RegExp('^(?:\\d+\\.\\s*)?câu ' + q.id + '$', 'u');
  const titleMatches = Array.from(card.querySelectorAll('*')).some(element =>
    normalize(element.innerText || '').length <= 70 && expected.test(normalize(element.innerText)));
  return titleMatches ? id : null;
}

function saveButtonFor(q) {
  const root = rootOfForm();
  if (!visible(root)) throw Error('Không còn biểu mẫu của Câu ' + q.id + '.');
  const title = onlyField(root, 'Nhập tiêu đề câu hỏi');
  if (normalize(valueOf(title)) !== 'câu ' + q.id) throw Error('Tiêu đề Câu ' + q.id + ' đã thay đổi.');
  const dialog = title.closest('[role="dialog"],dialog[open],[aria-modal="true"]') || root;
  const heading = [...dialog.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]'),
    ...candidates(dialog, 'Tạo câu hỏi')].some(node => visible(node)
      && !node.closest('button,a,[role="button"]')
      && normalize(node.innerText || node.textContent) === 'tạo câu hỏi');
  if (!heading) throw Error('OLM chưa hiện tiêu đề cửa sổ “Tạo câu hỏi” cho Câu ' + q.id + '.');
  const buttons = Array.from(dialog.querySelectorAll('button')).filter(button =>
    visible(button) && normalize(button.innerText) === 'lưu câu hỏi');
  if (buttons.length === 0 || buttons.length > 2 || !enabled(buttons[0])) {
    throw Error('Không xác nhận được nút “Lưu câu hỏi” của Câu ' + q.id + '.');
  }
  return buttons[0];
}

function questionInContent(id) {
  const editor = document.querySelector('#elmEditorCategory');
  return visible(editor) && questionIds(editor.innerText || '').includes(id);
}

function knownFormLocation(bank, id) {
  if (bank.cards.has(id)) return 'bank';
  if (bank.cards.size !== bank.total) return 'unverified';
  return questionInContent(id) ? 'reference' : 'missing';
}

function formReferencesMessage(questions) {
  const numbers = questions.map(({ q }) => q.id).join(', ');
  return 'Có ' + questions.length + ' câu Form chỉ còn mã trong nội dung đề (câu ' + numbers
    + '). Mở “Xem thử” từng mục. Với mục OLM báo không tìm thấy, bấm “Gỡ” ở đúng mục đó rồi nhập lại nhóm Form.';
}

async function addSavedQuestion(target, id) {
  guard(target);
  if (questionInContent(id)) return true;
  const editor = document.querySelector('#elmEditorCategory');
  const buttons = [...(editor?.querySelectorAll('button') || [])].filter(visible);
  if (buttons.some(button => labelsFor(button).includes('xóa phần mục'))) {
    // Word can leave OLM's caret inside the section title. Use the editor's own
    // command to place the question after the section without changing its title.
    const exitButtons = buttons.filter(button =>
      enabled(button) && labelsFor(button).includes('thoát vùng chọn'));
    if (exitButtons.length !== 1) return false;
    exitButtons[0].click();
    await sleep(100);
    guard(target);
    if (batchState.stop || hasOpenDialog()) return false;
    if (questionInContent(id)) return true;
  }
  const card = bankSnapshot().cards.get(id);
  if (!card) return false;
  const actions = Array.from(card.querySelectorAll('button')).filter(button =>
    visible(button) && enabled(button)
      && labelsFor(button).some(label => [
        'thêm', 'thêm câu hỏi', 'thêm vào đề', 'thêm vào học liệu', 'thêm vào nội dung',
        'thêm câu hỏi vào học liệu', 'thêm câu hỏi vào nội dung',
      ].includes(label)));
  if (actions.length !== 1) return false;
  actions[0].click();
  return waitFor(() => questionInContent(id), 'câu ' + id + ' trong nội dung học liệu', 4500)
    .catch(() => false);
}

async function processFormBatch(target, questions, storageKey, records) {
  const entries = await Promise.all(questions.map(async q => ({ q, key: await batchKey(q) })));
  const ready = entries.filter(({ q }) => !q.solution?.trim());
  const manual = entries.length - ready.length;
  if (!ready.length) throw Error('Các câu Form trong gói đều có lời giải cần bổ sung thủ công.');
  for (const { q, key } of ready) {
    const record = records[key];
    if (record?.state !== 'saving') continue;
    const before = { total: record.total, cards: new Map(record.ids.map(id => [id, null])) };
    const id = confirmSaved(before, q);
    if (!id) throw Error('Câu ' + q.id + ' từng được gửi lưu nhưng chưa xác nhận. Hãy đối chiếu câu này trên OLM và dùng Form từng câu nếu cần.');
    records[key] = { state: 'saved', olmId: id };
    await chrome.storage.local.set({ [storageKey]: records });
  }

  const initialBank = bankSnapshot();
  const references = ready.filter(({ key }) => records[key]?.olmId
    && knownFormLocation(initialBank, records[key].olmId) === 'reference');
  if (references.length) throw Error(formReferencesMessage(references));

  let unverified = 0;
  for (const [index, { q, key }] of ready.entries()) {
    if (batchState.stop) break;
    guard(target);
    const before = bankSnapshot();
    const rememberedId = records[key]?.olmId;
    if (rememberedId) {
      const location = knownFormLocation(before, rememberedId);
      if (location === 'bank') {
        batchState.saved++;
        continue;
      }
      if (location === 'reference') throw Error(formReferencesMessage([{ q }]));
      if (location === 'unverified') {
        unverified++;
        continue;
      }
    }
    batchProgress('Đang điền Câu ' + q.id + ' (' + (index + 1) + '/' + ready.length + ').');
    await form(q, target);
    if (batchState.stop) break;
    guard(target);
    const button = saveButtonFor(q);
    records[key] = { state: 'saving', total: before.total, ids: [...before.cards.keys()] };
    await chrome.storage.local.set({ [storageKey]: records });
    if (batchState.stop || !visible(button) || !enabled(button)) {
      if (rememberedId) records[key] = { state: 'saved', olmId: rememberedId };
      else delete records[key];
      await chrome.storage.local.set({ [storageKey]: records });
      if (batchState.stop) break;
      throw Error('Nút lưu đã thay đổi khi đang chuẩn bị Câu ' + q.id + '.');
    }
    // Re-check after storage resolves since the current page can change during an await.
    try {
      guard(target);
      if (saveButtonFor(q) !== button) throw Error('Cửa sổ câu hỏi đã thay đổi.');
    } catch (error) {
      if (rememberedId) records[key] = { state: 'saved', olmId: rememberedId };
      else delete records[key];
      await chrome.storage.local.set({ [storageKey]: records });
      throw error;
    }
    button.click();
    let id;
    try {
      id = await waitFor(() => confirmSaved(before, q), 'mã mới của Câu ' + q.id, 12000);
    } catch {
      throw Error('Đã gửi lưu Câu ' + q.id + ' nhưng OLM chưa hiện mã câu mới. Kiểm tra danh sách trước khi thao tác tiếp.');
    }
    records[key] = { state: 'saved', olmId: id };
    await chrome.storage.local.set({ [storageKey]: records });
    batchState.saved++;
    await waitFor(() => !hasOpenDialog(), 'cửa sổ lưu tự đóng');
  }

  let addedWithButton = 0, savedOutsideContent = 0;
  const bank = bankSnapshot();
  batchState.saved = 0;
  for (const { key } of ready) {
    const id = records[key]?.olmId;
    if (!id) continue;
    const inBank = bank.cards.has(id);
    if (!inBank) continue;
    batchState.saved++;
    if (questionInContent(id)) {
      batchState.added++;
    } else {
      if (!batchState.stop && !hasOpenDialog()) {
        batchProgress('Đang thêm các câu còn thiếu vào nội dung đề.');
        if (await addSavedQuestion(target, id)) {
          batchState.added++;
          addedWithButton++;
          continue;
        }
      }
      savedOutsideContent++;
    }
  }
  const result = (batchState.added === ready.length ? 'Đủ ' : 'Đã xác nhận ')
    + batchState.added + '/' + ready.length + ' câu Form trong nội dung đề.'
    + (manual ? ' ' + manual + ' câu có lời giải cần nhập thủ công.' : '');
  const incomplete = savedOutsideContent > 0
    ? ' Còn ' + savedOutsideContent + ' câu đã lưu cần thêm ở thẻ “Học liệu này”.' : '';
  const unknown = unverified > 0
    ? ' Chưa đối chiếu được ' + unverified + ' mã cũ vì OLM chỉ hiện một phần danh sách câu.' : '';
  const next = addedWithButton > 0 ? ' Xem lại đề rồi bấm “Lưu thay đổi”.'
    : batchState.added > 0 ? ' Xem lại nội dung đề trên OLM.' : '';
  return (batchState.stop ? 'Đã dừng. ' : '') + result + incomplete + unknown + next;
}

function batchReadiness(target) {
  if (guard(target) !== 'v2') throw Error('Nhập tất cả Form dùng giao diện OLM mới.');
  if (wordDialog('v2')) throw Error(finishWordFirst);
  if (hasOpenDialog()) throw Error('Đóng cửa sổ câu hỏi đang mở trước khi nhập cả nhóm.');
  return bankSnapshot();
}

async function formReadiness(request) {
  const questions = (Array.isArray(request.questions) ? request.questions : [])
    .filter(q => !q.solution?.trim());
  const storageKey = 'formBatch:' + targetPath(request.target);
  const records = (await chrome.storage.local.get(storageKey))[storageKey] || {};
  const entries = await Promise.all(questions.map(async q => ({ q, key: await batchKey(q) })));
  const bank = batchReadiness(request.target);
  const base = 'Học liệu nháp sẵn sàng. Danh sách hiện có ' + bank.total + ' câu.';
  let missing = 0, added = 0, unverified = 0;
  const references = [];
  for (const { q, key } of entries) {
    const record = records[key];
    const id = record?.olmId;
    if (!record) {
      missing++;
    } else if (id) {
      const location = knownFormLocation(bank, id);
      if (location === 'missing') missing++;
      if (location === 'reference') references.push({ q });
      if (location === 'unverified') unverified++;
      if (location === 'bank' && questionInContent(id)) added++;
    }
  }
  if (references.length) return formReferencesMessage(references);
  if (unverified) return 'Chưa đối chiếu được ' + unverified
    + ' mã Form vì OLM chỉ hiện một phần danh sách câu.';
  if (added && added === entries.length) return 'Đủ ' + added + '/' + entries.length + ' câu Form trong nội dung đề.';
  return missing ? base + ' Có ' + missing + ' câu Form cần tạo.' : base;
}

async function startFormBatch(request, reply) {
  if (busy) throw Error('Đang thao tác trong tab này.');
  batchReadiness(request.target);
  if (!Array.isArray(request.questions) || request.questions.length < 1 || request.questions.length > 500) {
    throw Error('Số câu Form trong gói không hợp lệ.');
  }
  request.questions.forEach(validateBatchQuestion);
  if (new Set(request.questions.map(q => q.id)).size !== request.questions.length) throw Error('Trùng số câu Form.');

  const storageKey = 'formBatch:' + targetPath(request.target);
  busy = true;
  let started = false;
  try {
    await navigator.locks.request(storageKey, { ifAvailable: true }, async lock => {
      if (!lock) throw Error('Học liệu này đang được nhập Form ở tab khác.');
      const data = await chrome.storage.local.get(storageKey);
      batchState = { active: true, stop: false, saved: 0, added: 0 };
      batchProgress('Đang chuẩn bị ' + request.questions.length + ' câu Form.');
      reply({ ok: true, message: batchState.message });
      started = true;
      try {
        batchProgress(await processFormBatch(request.target, request.questions, storageKey, data[storageKey] || {}));
      } catch (error) {
        batchProgress('Đã dừng. ' + error.message + ' Số câu xác nhận đã lưu trong lượt: ' + batchState.saved + '.');
      } finally {
        batchState.active = false;
        const notice = batchNotice;
        setTimeout(() => notice?.remove(), 18000);
        batchNotice = null;
      }
    });
  } catch (error) {
    if (!started) throw error;
  } finally {
    busy = false;
  }
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (request?.action === 'batch-status' || request?.action === 'batch-stop') {
    if (request.action === 'batch-stop' && batchState?.active) batchState.stop = true;
    const status = () => ({ ok: true, active: !!batchState?.active,
      stopping: !!batchState?.stop, message: batchState?.message });
    if (request.check && !batchState?.active) {
      formReadiness(request)
        .then(readiness => reply({ ...status(), readiness }))
        .catch(error => reply({ ...status(), readiness: error.message }));
      return true;
    }
    reply(status());
    return false;
  }
  if (request?.action !== 'batch-form') return false;
  startFormBatch(request, reply).catch(error => reply({ ok: false, error: error.message }));
  return true;
});
