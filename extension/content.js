'use strict';
// Single-question and Word actions prepare teacher-side previews through OLM's UI.
const normalize=s=>String(s??'').normalize('NFC').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const visible=e=>{if(!(e instanceof Element))return false;const s=getComputedStyle(e);const r=e.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&r.width>0&&r.height>0};
function targetPath(url){const u=new URL(url);if(u.protocol!=='https:'||u.hostname!=='olm.vn'||u.port||u.username||u.password||!/^\/chu-de\/[^/]+\/quan-ly\/?$/.test(u.pathname))throw Error('Không phải trang quản lý OLM.');return u.origin+u.pathname.replace(/\/$/,'')}
function candidates(root,label){const t=normalize(label);return Array.from(root.querySelectorAll('button,a,[role="button"],label,li,div,span')).filter(e=>visible(e)&&normalize(e.innerText||e.textContent)===t&&!Array.from(e.children).some(c=>visible(c)&&normalize(c.innerText||c.textContent)===t))}
function clickText(root,label,filter=()=>true){let nodes=candidates(root,label).filter(filter);let targets=[...new Set(nodes.map(n=>{const b=n.closest('button,a,[role="button"],li');return b&&root.contains(b)?b:n}))];if(targets.length!==1)throw Error('Không nhận diện duy nhất nút “'+label+'” ('+targets.length+').');let e=targets[0];if(e.disabled||e.getAttribute('aria-disabled')==='true')throw Error('Nút bị vô hiệu hóa: '+label);e.scrollIntoView({block:'nearest'});e.click();return e}
async function waitFor(fn,desc,ms=7500){let last;for(let elapsed=0;elapsed<ms;elapsed+=100){try{const v=fn();if(v)return v;}catch(e){last=e}await sleep(100)}throw Error('Không xác nhận được '+desc+(last?' ('+last.message+')':'')+'. Dừng để tránh nhập sai.')}
function interfaceVersion() {
  const url = new URL(location.href);
  if (url.searchParams.get('v') === 'v2') return 'v2';
  const hasOldInterfaceLink = Array.from(document.querySelectorAll('a[href]')).some(link => {
    if (!visible(link)) return false;
    const linkUrl = new URL(link.href);
    const label = link.title || link.getAttribute('aria-label') || link.querySelector('img')?.alt || link.textContent;
    return linkUrl.origin === url.origin && linkUrl.pathname === url.pathname
      && linkUrl.searchParams.get('v') === 'v1' && normalize(label) === 'quay lại giao diện cũ';
  });
  return hasOldInterfaceLink ? 'v2' : 'v1';
}
function guard(target) {
  if (targetPath(location.href) !== targetPath(target)) throw Error('Sai học liệu đích.');
  const version = interfaceVersion();
  if (version === 'v2') {
    const header = document.querySelector('#update-categories-exam-hierarchy');
    const publish = header?.querySelector('button#publish') ?? document.querySelector('button#publish');
    const draftNote = '*xuất bản để có thể bắt đầu giao bài cho học sinh';
    if (!visible(publish) || normalize(publish.innerText) !== 'xuất bản'
        || !normalize(header?.innerText || publish.parentElement.parentElement?.innerText).includes(draftNote)
        || candidates(document, 'Quay lại bản nháp').length) {
      throw Error('Giao diện mới: chỉ nhập trên học liệu còn ở bản nháp, có nút “Xuất bản” và lời nhắc xuất bản để giao bài.');
    }
  } else {
    if (!candidates(document, 'Chưa duyệt').length) throw Error('Không xác nhận được nhãn “Chưa duyệt” trên giao diện cũ.');
    const status = Array.from(document.querySelectorAll('input[type=checkbox][id^="status-"]')).filter(visible);
    if (status.some(e => e.checked)) throw Error('Học liệu đang bật trạng thái hiển thị.');
  }
  return version;
}
function wordDialog(version) {
  if (version === 'v1') {
    const modal = document.querySelector('#modalImportQuestionV2');
    return visible(modal) ? modal : null;
  }
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"],dialog[open]')).filter(dialog =>
    visible(dialog) && normalize(dialog.innerText).includes('import câu hỏi từ file word'));
  return dialogs.length === 1 ? dialogs[0] : null;
}
const finishWordFirst = 'Trên OLM, đợi Word hiện bản xem trước, bấm “Lưu bộ câu hỏi” rồi chờ hộp nhập tự đóng.';
function hasOpenDialog() {
  return [rootOfForm(), wordDialog('v1'), ...document.querySelectorAll('[role="dialog"],dialog[open]')].some(visible);
}
function editors(root){return [...root.querySelectorAll('textarea,input:not([type]),input[type=text],[contenteditable]:not([contenteditable=false]),[role=textbox]')].filter(visible).filter(e=>e.isContentEditable||e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement).filter(e=>!e.parentElement?.closest('[contenteditable]:not([contenteditable=false])'));}
function fields(root,label){const t=normalize(label);const matchAttr=e=>[...e.attributes].some(a=>normalize(a.value)===t);
  return editors(root).filter(e=>{
    if(matchAttr(e)||normalize(e.innerText)===t||normalize(e.value)===t)return true;
    if(Array.from(e.querySelectorAll('*')).some(n=>matchAttr(n)||normalize(n.innerText)===t))return true;
    let p=e.parentElement;
    for(let i=0;p&&p!==root&&i<3;i++,p=p.parentElement){if(editors(p).length!==1)break;if(matchAttr(p)||normalize(p.innerText)===t||Array.from(p.querySelectorAll('*')).some(matchAttr))return true;}
    return false;
  })}
function rootOfForm(){const t=fields(document,'Nhập tiêu đề câu hỏi');if(t.length!==1)return null;let p=t[0];while(p&&p!==document.body){const visual=candidates(p,'Nối chéo').length&&candidates(p,'FlashCard').length;const quick=candidates(p,'Soạn nhanh').length&&candidates(p,'Loại câu hỏi').length;if((visual||quick)&&candidates(p,'Lưu câu hỏi').length)return p;p=p.parentElement;}return null}
function onlyField(root,label){const f=fields(root,label);if(f.length!==1){const info=editors(root).slice(0,12).map(e=>e.tagName+':'+[...e.attributes].filter(a=>/placeholder|aria-label|contenteditable|role|class|title/i.test(a.name)).map(a=>a.name+'='+a.value.slice(0,100)).join(',')).join(' ; ');throw Error('Trường “'+label+'” có '+f.length+' vị trí, không thể điền an toàn. Trường nhận diện: '+info);}return f[0]}
function valueOf(e){return e.isContentEditable?e.innerText:e.value}
async function writeField(e,value){if(!visible(e)||e.disabled||e.readOnly)throw Error('Trường không ghi được.');const form=rootOfForm();const before=form?editors(form):[];const index=before.indexOf(e);e.scrollIntoView({block:'nearest'});e.click();e.focus();await sleep(130);
  const active=form?editors(form):[];if(!e.isConnected&&active.length===before.length&&index>=0)e=active[index];if(!e||!e.isConnected)throw Error('Trường đã thay đổi sau khi mở.');
  if(e.isContentEditable){e.focus();let sel=getSelection(),range=document.createRange();range.selectNodeContents(e);sel.removeAllRanges();sel.addRange(range);document.execCommand('insertText',false,value);await sleep(120);
      if(normalize(e.innerText)!==normalize(value)&&normalize(e.textContent)!==normalize(value)){
          if(!e.isConnected)throw Error('Editor đã thay đổi khi điền.');e.textContent=value;e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));e.dispatchEvent(new Event('change',{bubbles:true}));await sleep(100);
      }sel.removeAllRanges();}
  else{const proto=e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));}
  await sleep(80);const after=form?editors(form):[];const current=e.isConnected?e:(after.length===before.length?after[index]:null);
  const actual=current?valueOf(current):'';const direct=current?.isContentEditable?current.textContent:actual;
  if(normalize(actual)!==normalize(value)&&normalize(direct)!==normalize(value))throw Error('Không xác nhận được nội dung đã điền (trường '+e.tagName+', đọc được '+String(actual).slice(0,100)+', text '+String(direct).slice(0,100)+').');}
async function put(root,label,value){await writeField(onlyField(root,label),value)}
const typeNames={NOI_CHEO:'Nối chéo',GHEP_NOI_KEO_THA:'Ghép nối bằng kéo thả',GHEP_CAP:'Ghép cặp',SAP_XEP:'Sắp xếp',FLASHCARD:'FlashCard',MENU_MO_RONG:'Menu sổ xuống mở rộng',GACH_DUOI:'Gạch dưới chọn từ đúng',TIM_LOI_SAI:'Tìm lỗi sai',DANH_SACH:'Danh sách câu hỏi'};
const levels={NB:'Nhận biết',TH:'Thông hiểu',VD:'Vận dụng',VDC:'Vận dụng cao'};
function plainPrompt(q){return q.prompt.replace(/\{\{([^{}]+)\}\}/g,(_,s)=>q.type==='GACH_DUOI'?s.slice(1):'[vùng chọn]').trim()}
function validateQ(q){if(!q||!typeNames[q.type]||typeof q.id!=='string'||typeof q.prompt!=='string'||!levels[q.level]||!Array.isArray(q.pairs)||!Array.isArray(q.options)||!Array.isArray(q.errors)||q.errors.length)throw Error('Dữ liệu câu không hợp lệ.');if(q.id.length>50||q.prompt.length>40000||q.pairs.length>30||q.options.length>30)throw Error('Câu vượt giới hạn Form.');}
async function form(q,target){validateQ(q);const version=guard(target);if(version==='v2'&&wordDialog(version))throw Error(finishWordFirst);if(hasOpenDialog())throw Error('Đóng cửa sổ hiện tại trước khi tạo câu mới.');
  clickText(document,'Tạo câu hỏi');let root=await waitFor(rootOfForm,'cửa sổ Tạo câu hỏi');clickText(root,typeNames[q.type]);await sleep(400);root=await waitFor(rootOfForm,'form dạng '+typeNames[q.type]);guard(target);
  await put(root,'Nhập tiêu đề câu hỏi','Câu '+q.id);if(q.level!=='NB')clickText(root,levels[q.level]);
  if(q.type==='FLASHCARD'){await put(root,'Nhập nội dung mặt trước',q.front);await put(root,'Nhập nội dung mặt sau',q.back);return 'Đã điền 2 mặt FlashCard. Kiểm tra Xem thử rồi bạn tự bấm Lưu câu hỏi.';}
  if(['NOI_CHEO','GHEP_NOI_KEO_THA','GHEP_CAP'].includes(q.type)){
    await put(root,'Nhập nội dung câu hỏi',q.prompt);let items=fields(root,'Nhập nội dung');if(items.length!==2)throw Error('Không nhận diện 1 cặp ban đầu; không điền đáp án tự động.');
    for(let i=1;i<q.pairs.length;i++){const count=items.length;clickText(root,'Thêm đáp án');items=await waitFor(()=>{const list=fields(root,'Nhập nội dung');return list.length===count+2?list:null},'cặp mới');}
    if(items.length!==q.pairs.length*2)throw Error('Số trường không khớp số cặp.');const all=editors(root),positions=items.map(e=>all.indexOf(e));if(positions.some(i=>i<0))throw Error('Không xác định được thứ tự các ô.');for(let i=0;i<q.pairs.length;i++){if(q.pairs[i].length!==2)throw Error('Cặp không hợp lệ.');for(let j=0;j<2;j++){const current=editors(root);if(current.length!==all.length)throw Error('Số trường đã thay đổi.');await writeField(current[positions[i*2+j]],q.pairs[i][j]);}}
    if(q.solution) return 'Đã điền '+q.pairs.length+' cặp (theo thứ tự trái/phải). Cần bổ sung lời giải; xem thử trước khi lưu.';
    return 'Đã điền '+q.pairs.length+' cặp theo thứ tự các trường. Kiểm tra trực quan từng cột và đáp án trong Xem thử trước khi tự lưu.';
  }
  if(q.type==='SAP_XEP'){await put(root,'Nhập nội dung câu hỏi',q.prompt);if(q.direction==='ngang')clickText(root,'Chiều ngang');let items=fields(root,'Nhập nội dung đáp án');if(items.length!==3)throw Error('Không nhận diện 3 ô đáp án ban đầu.');for(let i=items.length;i<q.options.length;i++){const count=items.length;clickText(root,'Thêm đáp án');items=await waitFor(()=>{let list=fields(root,'Nhập nội dung đáp án');return list.length===count+1?list:null},'ô đáp án mới');}if(items.length!==q.options.length)throw Error('Số mục không khớp.');for(let i=0;i<items.length;i++)await writeField(items[i],q.options[i]);return 'Đã điền thứ tự '+items.length+' mục. Kiểm tra chiều và kết quả Xem thử, bổ sung lời giải nếu có; bạn tự lưu.';}
  if(q.type==='DANH_SACH'){if(q.prompt)await put(root,'Nhập nội dung câu hỏi',q.prompt);return 'Đã mở Soạn nhanh và điền tiêu đề/ngữ cảnh. Dùng các nút dạng câu và Chèn đường phân cách ngang để tạo từng câu con. Không dán nguyên mã [[...]] vào Soạn nhanh vì có thể hiện đáp án. Chưa tạo câu con/đáp án, chưa lưu.';}
  await put(root,'Nhập nội dung câu hỏi',plainPrompt(q));
  if(q.type==='MENU_MO_RONG')return 'Đã điền đề với [vùng chọn]. Dùng Thêm ô menu sổ xuống mở rộng, Nhập tiêu đề, Thêm đáp án đúng/nhiễu. Đúng là phần đầu trong {{...}}. Kiểm tra đã thay hết [vùng chọn]. Chưa tạo widget hoặc đáp án.';
  if(q.type==='GACH_DUOI')return 'Đã điền nội dung chữ. Dùng Tạo vùng nhập phương án, Phương án đúng/sai cho các từ theo dấu + và - trong chi tiết. Chưa tạo vùng đáp án.';
  if(q.type==='TIM_LOI_SAI')return 'Đã điền đề. Bôi đen từ sai, dùng Tạo vùng chọn rồi Tạo phương án lựa chọn; nhập phương án sửa đúng và nhiễu theo chi tiết. Chưa tạo đáp án.';
  throw Error('Chưa có bộ điền cho loại này.');
}
async function word(data, target) {
  const version = guard(target);
  if (hasOpenDialog()) throw Error('Đóng cửa sổ hiện tại trước khi nạp Word.');
  if (typeof data.base64 !== 'string' || !data.base64 || data.base64.length > 16000000
      || !Number.isInteger(data.count) || data.count < 1) throw Error('Word không hợp lệ.');
  const raw = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0));
  if (raw.length < 4 || raw[0] !== 80 || raw[1] !== 75) throw Error('Dữ liệu không phải DOCX.');

  const label = version === 'v2' ? 'Import từ file' : 'Import từ file word';
  clickText(document, label);
  const modal = await waitFor(() => wordDialog(version), 'cửa sổ nhập câu hỏi từ Word');
  guard(target);
  const inputs = modal.querySelectorAll('input[type="file"]:not([disabled])');
  if (inputs.length !== 1) throw Error('Không nhận diện duy nhất ô chọn Word. Dùng Tải Word và chọn file bằng tay.');
  const file = new File([raw], 'De_import_OLM.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const transfer = new DataTransfer();
  transfer.items.add(file);
  const input = inputs[0];
  input.files = transfer.files;
  if (input.files?.[0]?.name !== file.name) throw Error('Không xác nhận file đã được chọn.');
  beginWordObservation(modal, version, file.name, data.count);
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return 'Đã chọn tệp Word. Theo dõi kết quả xử lý ở mục “Kiểm thử Word”.';
}
let busy=false;
chrome.runtime.onMessage.addListener((request,sender,reply)=>{
  if(sender.id!==chrome.runtime.id)return false;
  if(!['word','form'].includes(request?.action))return false;
  if(busy){reply({ok:false,error:'Đang thao tác, hãy đợi.'});return false}
  busy=true;(async()=>{try{const message=await(request.action==='word'?word(request,request.target):form(request.question,request.target));reply({ok:true,message});}catch(e){reply({ok:false,error:e.message+' Không tự lưu thay đổi. Kiểm tra và đóng cửa sổ nếu cần.'});}finally{busy=false}})();return true;
});
