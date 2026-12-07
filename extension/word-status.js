'use strict';

const wordWaitSeconds = 75;
const wordLoading = /đang xử lý file word|file đang được tải lên olm để xử lý|đang phân tích (?:tệp|file) word/;
const wordFailure = /không (?:có|tìm thấy|đọc được|phân tích được|trích xuất được|lấy được) (?:dữ liệu |nội dung |thông tin )?câu hỏi|(?:không thể|lỗi khi) (?:đọc|xử lý|tải) (?:lên )?(?:file|tệp) word|không (?:đọc|xử lý) được (?:file|tệp) word|(?:file|tệp) word không hợp lệ|lỗi (?:khi )?import (?:file |tệp )?word/;
let wordObservation;
let wordNotice;

function wordPreviewCount(modal) {
  const list = modal.querySelector('#quizlist');
  if (visible(list)) {
    return Array.from(list.querySelectorAll('[id^="q_item"]')).filter(visible).length;
  }
  const counts = new Set();
  for (const node of modal.querySelectorAll('h2,h3,h4,h5,th,td,[role="heading"],label,span,p,div')) {
    const heading = normalize(node.innerText || node.textContent).match(/^(?:\d+\.\s*)?câu (\d+)(?:[.:)]\s*[^\n]{0,80})?$/u);
    if (!heading || !visible(node)) continue;
    const row = node.closest('tr,[role="row"],li,[data-question-id]');
    const action = row && Array.from(row.querySelectorAll('button,a')).some(button =>
      visible(button) && [button.innerText, button.title, button.getAttribute('aria-label')].map(normalize)
        .some(label => ['xem thử', 'xem thử câu hỏi', 'sửa', 'sửa câu hỏi'].includes(label)));
    if (action) counts.add(heading[1]);
  }
  return counts.size;
}

function wordChange(run, phase, message, finished = false) {
  if (!finished && run.phase === phase && run.message === message) return;
  run.phase = phase;
  run.message = message;
  if (finished) {
    run.active = false;
    run.observer.disconnect();
    clearInterval(run.timer);
    window.removeEventListener('error', run.onError);
  }
  if (!wordNotice?.isConnected) {
    wordNotice = document.createElement('div');
    wordNotice.setAttribute('role', 'status');
    Object.assign(wordNotice.style, {
      position: 'fixed', top: '12px', left: '12px', zIndex: '2147483647',
      maxWidth: 'min(450px, 90vw)', padding: '10px 14px', color: 'white',
      borderRadius: '8px', font: '14px/1.4 system-ui', pointerEvents: 'none',
    });
    document.body.append(wordNotice);
  }
  wordNotice.style.background = ['reset', 'timeout', 'olm-error'].includes(phase) ? '#803730' : '#173653';
  wordNotice.textContent = 'Kiểm thử Word · ' + message;
  if (finished) {
    const notice = wordNotice;
    setTimeout(() => notice.remove(), 18000);
    wordNotice = null;
  }
}

function checkWordObservation(run, now = Date.now()) {
  if (!run.active) return;
  const modal = wordDialog(run.version);
  if (!modal) {
    wordChange(run, 'closed', 'Hộp nhập đã đóng khi chưa xác nhận kết quả.', true);
    return;
  }
  const elapsed = Math.floor((now - run.start) / 1000);
  const modalText = normalize(modal.innerText);
  const previewed = wordPreviewCount(modal);
  if (previewed > 0) {
    const total = run.expected ? ' / ' + run.expected + ' câu/nhóm theo gói' : ' câu/nhóm';
    const warnings = Array.from(modal.querySelectorAll('#quizlist [id^="q_item"]')).filter(item =>
      visible(item) && normalize(item.innerText).includes('chưa có đáp án')).length;
    const review = warnings ? ' OLM gắn nhãn “Chưa có đáp án” ở ' + warnings + ' mục. Mở Xem thử để đối chiếu.' : ' Kiểm tra nội dung và đáp án.';
    const note = review + (run.version === 'v2' ? ' Sau đó bấm “Lưu bộ câu hỏi” trên OLM.' : '');
    wordChange(run, 'preview', 'OLM đã hiện ' + previewed + total + ' trong danh sách xem trước.' + note, true);
    return;
  }
  if (wordFailure.test(modalText)) {
    wordChange(run, 'olm-error', 'OLM báo lỗi khi đọc tệp. Chưa có kết quả xem trước được xác nhận.', true);
    return;
  }
  if (wordLoading.test(modalText)) {
    run.processingSeen = true;
  } else {
    const chooser = modal.querySelector('input[type="file"]');
    const returnsToPicker = chooser && !chooser.files?.length;
    if (run.processingSeen && returnsToPicker) {
      wordChange(run, 'reset', 'OLM đã quay về màn hình chọn tệp mà chưa hiện câu hỏi xem trước.', true);
      return;
    }
  }
  if (elapsed >= wordWaitSeconds) {
    wordChange(run, 'slow', 'Đã chờ ' + elapsed + ' giây và chưa có bản xem trước. Tiện ích vẫn theo dõi khi hộp nhập còn mở.');
  } else if (run.processingSeen) {
    wordChange(run, 'processing', 'OLM đang xử lý tệp (' + elapsed + ' giây).');
  }
}

function beginWordObservation(modal, version, name, count) {
  if (wordObservation?.active) {
    wordObservation.observer.disconnect();
    clearInterval(wordObservation.timer);
    window.removeEventListener('error', wordObservation.onError);
  }
  const run = { active: true, version, name, start: Date.now(), processingSeen: false,
    expected: Number.isInteger(count) ? count : null };
  wordObservation = run;
  run.onError = event => {
    if (run.active && /manage-import-question-v2(?:\.min)?\.js/i.test(event.filename || '')
        && /cannot read properties of null.*length/i.test(event.message || '')) {
      wordChange(run, 'olm-error', 'Trình nhập Word của OLM gặp lỗi JavaScript khi đọc kết quả. Chưa có bản xem trước.', true);
    }
  };
  window.addEventListener('error', run.onError);
  run.observer = new MutationObserver(records => {
    if (!run.active) return;
    for (const record of records) {
      const nodes = record.type === 'characterData' ? [record.target] : record.addedNodes;
      for (const node of nodes) {
        if (wordNotice?.contains(node)) continue;
        const feedback = normalize(node.textContent || '');
        if (feedback.length < 300 && wordFailure.test(feedback)) {
          if (wordPreviewCount(modal)) break;
          wordChange(run, 'olm-error', 'OLM báo: “' + (node.textContent || '').trim().slice(0, 180) + '”. Chưa xác nhận bản xem trước.', true);
          return;
        }
      }
    }
  });
  run.observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  run.timer = setInterval(() => checkWordObservation(run), 500);
  run.processingSeen = wordLoading.test(normalize(modal.innerText));
  const sourceCount = Number.isInteger(count) ? ' (' + count + ' câu/nhóm theo gói)' : '';
  wordChange(run, 'selected', 'Đã chọn ' + name + sourceCount + '. Đang chờ OLM.');
}

document.addEventListener('change', event => {
  const input = event.target;
  if (!event.isTrusted || !input?.matches?.('input[type="file"]') || !input.files?.[0]) return;
  let version;
  try {
    version = guard(location.href);
  } catch {
    return;
  }
  const modal = wordDialog(version);
  if (modal?.contains(input)) beginWordObservation(modal, version, input.files[0].name);
}, true);

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || request?.action !== 'word-status') return false;
  const run = wordObservation;
  const version = run?.version ?? interfaceVersion();
  const open = !!wordDialog(version);
  const message = run?.phase === 'preview' && !open
    ? 'Hộp xem trước Word đã đóng. Kiểm tra câu Word ở thẻ “Học liệu này” rồi nhập Form.'
    : run?.message;
  reply({ ok: true, active: !!run?.active, open, phase: run?.phase, message, name: run?.name });
  return false;
});
