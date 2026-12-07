const OLM_KINDS = new Map([
  ['TRAC_NGHIEM', 'Trắc nghiệm 1 đáp án', 'word'],
  ['NHIEU_DAP_AN', 'Trắc nghiệm nhiều đáp án', 'word'],
  ['DUNG_SAI', 'Đúng sai', 'word'],
  ['TRA_LOI_NGAN', 'Trả lời ngắn', 'word'],
  ['DIEN_KHUYET', 'Điền khuyết', 'word'],
  ['MENU', 'Menu sổ xuống', 'word'],
  ['MENU_MO_RONG', 'Menu sổ xuống mở rộng', 'guided'],
  ['KEO_THA', 'Kéo thả đơn giản', 'word'],
  ['KEO_THA_MO_RONG', 'Kéo thả mở rộng', 'word'],
  ['GOM_NHOM', 'Gom nhóm', 'word'],
  ['NOI_CHEO', 'Nối chéo', 'form'],
  ['GHEP_NOI_KEO_THA', 'Ghép nối bằng kéo thả', 'form'],
  ['GHEP_CAP', 'Ghép cặp', 'form'],
  ['SAP_XEP', 'Sắp xếp', 'form'],
  ['CHON_TU', 'Chọn từ', 'word'],
  ['GACH_DUOI', 'Gạch dưới chọn từ đúng', 'guided'],
  ['FLASHCARD', 'FlashCard', 'form'],
  ['TIM_LOI_SAI', 'Tìm lỗi sai', 'guided'],
  ['TU_LUAN', 'Câu hỏi tự luận', 'word'],
  ['CAU_CHUM', 'Câu hỏi chùm', 'word'],
  ['DANH_SACH', 'Danh sách câu hỏi', 'guided'],
].map(([key, label, route]) => [key, { label, route }]));

const SOURCE_HEADER = /^(Câu|Ý)\s*(\d+)\s*[.):]\s*\[([A-Z_]+)\]\s*(.*)$/i;
const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const CHOICE_TYPES = ['TRAC_NGHIEM', 'NHIEU_DAP_AN', 'DUNG_SAI'];
const SLOT_TYPES = ['DIEN_KHUYET', 'MENU', 'MENU_MO_RONG', 'KEO_THA', 'KEO_THA_MO_RONG', 'CHON_TU', 'GACH_DUOI'];
const MATCH_TYPES = ['NOI_CHEO', 'GHEP_CAP', 'GHEP_NOI_KEO_THA'];
const PAIR_TYPES = [...MATCH_TYPES, 'GOM_NHOM', 'TIM_LOI_SAI'];
const GROUP_TYPES = ['CAU_CHUM', 'DANH_SACH'];
const splitAnswers = value => value.split('|').map(part => part.trim()).filter(Boolean);
const unique = items => new Set(items).size === items.length;
const letter = index => String.fromCharCode(65 + index);
const slotPattern = () => /\{\{([^{}]+)\}\}/g;

async function readWordSource(file) {
  const entries = readZip(await file.arrayBuffer());
  const xmlEntry = async (name, limit) => {
    const content = zipDecoder.decode(await readZipEntry(entries, name, limit));
    if (/<\!DOCTYPE/i.test(content)) throw Error('Không đọc DOCX chứa khai báo DOCTYPE.');
    const doc = new DOMParser().parseFromString(content, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('Cấu trúc XML trong DOCX không hợp lệ.');
    return doc;
  };
  const types = await xmlEntry('[Content_Types].xml', 256000);
  const accepted = Array.from(types.getElementsByTagNameNS('*', 'Override')).some(node =>
    node.getAttribute('PartName') === '/word/document.xml'
    && node.getAttribute('ContentType') === DOCX_TYPE + '.main+xml');
  if (!accepted) throw Error('Hãy chọn tệp Word .docx theo mẫu OLM Nhập đề.');
  const doc = await xmlEntry('word/document.xml', 8_000_000);
  const body = doc.getElementsByTagNameNS(WORD_NS, 'body')[0];
  if (!body) throw Error('Không tìm thấy nội dung trong tệp Word.');
  const unsupported = new Set(['drawing', 'pict', 'oMath', 'oMathPara', 'object', 'tbl',
    'footnoteReference', 'endnoteReference', 'ins', 'del', 'altChunk', 'sym', 'instrText',
    'fldSimple', 'numPr']);
  if (Array.from(body.getElementsByTagName('*')).some(node => unsupported.has(node.localName))) {
    throw Error('Tệp có bảng, hình, công thức Word, đánh số tự động hoặc đối tượng đặc biệt. Hãy dùng văn bản thường và gõ rõ “Câu n.” theo mẫu để tránh mất nội dung.');
  }
  const lines = Array.from(body.getElementsByTagNameNS(WORD_NS, 'p'), paragraph =>
    Array.from(paragraph.getElementsByTagNameNS(WORD_NS, '*'), node => {
      if (node.localName === 't') return node.textContent;
      if (node.localName === 'tab') return '\t';
      if (node.localName === 'br' || node.localName === 'cr') return '\n';
      return '';
    }).join(''));
  return lines.join('\n');
}

function parseQuestions(text) {
  const questions = [];
  const errors = [];
  let parent;
  let question;
  let field;
  for (const [index, raw] of text.normalize('NFC').split(/\r\n?|\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    const header = line.match(SOURCE_HEADER);
    if (header) {
      const [, group, number, code, prompt] = header;
      const type = code.toUpperCase();
      const child = group.toUpperCase() === 'Ý';
      if (child && !GROUP_TYPES.includes(parent?.type)) {
        errors.push('Dòng ' + (index + 1) + ': Ý phải nằm trong một câu chùm hoặc danh sách.');
        question = undefined;
        continue;
      }
      const id = child ? parent.id + '.' + number : number;
      const kind = OLM_KINDS.get(type) ?? { label: type, route: 'invalid' };
      question = {
        id, type, prompt, level: 'NB', options: [], answers: [], pairs: [], solution: '',
        front: '', back: '', direction: 'doc', children: [], errors: [], ...kind,
      };
      field = 'prompt';
      if (child) parent.children.push(question);
      else {
        questions.push(question);
        parent = question;
      }
      continue;
    }
    if (!question) {
      errors.push('Dòng ' + (index + 1) + ': cần tiêu đề “Câu n. [MA_DANG]”.');
      continue;
    }

    const option = line.match(/^([A-H])[.)]\s+(.+)$/i);
    if (option) {
      if (option[1].toUpperCase() !== letter(question.options.length)) {
        question.errors.push('Các phương án phải đi liên tiếp từ A.');
      }
      question.options.push(option[2]);
      field = 'option';
      continue;
    }
    const separator = line.indexOf(':');
    const key = separator < 0 ? '' : line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    switch (key) {
      case 'đáp án':
        question.answers.push(...(CHOICE_TYPES.includes(question.type)
          ? value.split(/[,|]/).map(item => item.trim()).filter(Boolean) : splitAnswers(value)));
        field = 'answer';
        break;
      case 'mức độ': question.level = value.toUpperCase(); break;
      case 'lời giải': question.solution = value; field = 'solution'; break;
      case 'mặt trước': question.front = value; field = 'front'; break;
      case 'mặt sau': question.back = value; field = 'back'; break;
      case 'cặp':
      case 'nhóm':
      case 'lỗi': {
        const arrow = value.indexOf('=>');
        question.pairs.push(arrow < 0 ? [value] : [value.slice(0, arrow).trim(), value.slice(arrow + 2).trim()]);
        field = 'pair';
        break;
      }
      case 'thứ tự': question.options.push(...splitAnswers(value)); field = 'order'; break;
      case 'chiều':
        question.direction = /ngang/i.test(value) ? 'ngang' : /dọc|^doc$/i.test(value) ? 'doc' : '?';
        break;
      default:
        if (['prompt', 'solution', 'front', 'back'].includes(field)) {
          question[field] = [question[field], line].filter(Boolean).join('\n');
        } else {
          question.errors.push('Dòng ' + (index + 1) + ': không nhận dạng được “' + line + '”.');
        }
    }
  }

  if (!questions.length) errors.push('Không tìm thấy câu hỏi theo mẫu.');
  if (questions.length > 500) errors.push('Mỗi đề chỉ hỗ trợ tối đa 500 câu/nhóm.');
  const ids = new Set();
  for (const question of questions) {
    if (ids.has(question.id)) errors.push('Trùng số câu ' + question.id + '.');
    ids.add(question.id);
    validateQuestion(question);
    errors.push(...question.errors.map(error => 'Câu ' + question.id + ': ' + error));
  }
  return { questions, errors };
}

function validateQuestion(q) {
  const require = (condition, message) => { if (!condition) q.errors.push(message); };
  const { type, options, pairs, prompt, children } = q;
  require(OLM_KINDS.has(type), 'Mã dạng chưa hỗ trợ: ' + type);
  require(['NB', 'TH', 'VD', 'VDC'].includes(q.level), 'Mức độ phải là NB, TH, VD hoặc VDC.');
  require(prompt || ['FLASHCARD', 'DANH_SACH'].includes(type), 'Thiếu nội dung câu hỏi.');
  require(![prompt, q.solution, q.front, q.back, ...options, ...q.answers, ...pairs.flat()]
    .some(value => /\[(?:ONE|DIV|FIX|HDG|TF|GN|TL|NB|TH|VD|VDC)\]/i.test(value)),
  'Nội dung có mã điều khiển OLM. Hãy dùng cú pháp của mẫu nguồn.');
  if (q.route === 'form' || q.route === 'guided') {
    require(q.id.length <= 50 && prompt.length <= 40000 && pairs.length <= 30 && options.length <= 30,
      'Câu vượt giới hạn của biểu mẫu OLM.');
  }

  const slots = slotPattern();
  if (SLOT_TYPES.includes(type)) {
    const values = Array.from(prompt.matchAll(slots), match => match[1]);
    require(values.length > 0, 'Cần ít nhất một vùng {{...}}.');
    require(!/\{\{|\}\}/.test(prompt.replace(slots, '')), 'Dấu ngoặc vùng bị thiếu hoặc lồng nhau.');
    for (const value of values) {
      const parts = value.split('|').map(text => text.trim());
      require(parts.every(Boolean) && unique(parts), 'Ô đáp án trống hoặc có lựa chọn trùng.');
      if (['MENU', 'MENU_MO_RONG'].includes(type)) require(parts.length >= 2, 'Menu cần ít nhất 2 lựa chọn.');
      if (['CHON_TU', 'GACH_DUOI'].includes(type)) {
        require(parts.length === 1 && /^[+-]\S/.test(value), 'Dùng {{+từ đúng}} hoặc {{-từ sai}}.');
      }
    }
    if (['CHON_TU', 'GACH_DUOI'].includes(type)) {
      require(values.some(value => value.startsWith('+')) && values.some(value => value.startsWith('-')),
        'Cần ít nhất một từ đúng và một từ sai.');
    }
  } else {
    require(!/\{\{|\}\}/.test(prompt), 'Dạng câu này không dùng vùng {{...}}.');
  }

  if (CHOICE_TYPES.includes(type)) {
    require(options.length >= 2 && options.length <= 8, 'Cần 2–8 phương án.');
    require(unique(options), 'Phương án bị trùng.');
    q.answers = q.answers.map(answer => answer.toUpperCase());
    if (type === 'DUNG_SAI') {
      q.answers = q.answers.map(answer => answer.replace(/\s/g, ''));
      require(q.answers.length === options.length, 'Đúng/Sai cần đáp án cho từng ý.');
      for (const [i] of options.entries()) {
        require(q.answers.filter(answer => [letter(i) + '=Đ', letter(i) + '=S'].includes(answer)).length === 1,
          'Thiếu hoặc trùng kết quả ' + letter(i) + '=Đ/S.');
      }
    } else {
      require(type === 'TRAC_NGHIEM' ? q.answers.length === 1 : q.answers.length >= 2,
        'Số lượng đáp án đúng không phù hợp.');
      require(unique(q.answers) && q.answers.every(answer => options.some((_, i) => letter(i) === answer)),
        'Đáp án phải là ký hiệu phương án có trong câu và không trùng.');
    }
  }
  if (type === 'TRA_LOI_NGAN') require(q.answers.length > 0, 'Thiếu đáp án trả lời ngắn.');

  if (PAIR_TYPES.includes(type)) {
    require(pairs.length >= (type === 'TIM_LOI_SAI' ? 1 : 2), 'Thiếu cặp, nhóm hoặc lỗi.');
    const complete = pairs.every(pair => pair.length === 2 && pair.every(Boolean));
    require(complete, 'Dùng cú pháp trái => phải với đủ hai vế.');
    if (complete) {
      require(unique(pairs.map(([left]) => left)), 'Vế trái bị trùng.');
      if (MATCH_TYPES.includes(type)) require(unique(pairs.map(([, right]) => right)), 'Vế phải bị trùng.');
      if (type === 'GOM_NHOM') {
        const groups = pairs.map(([, right]) => splitAnswers(right));
        require(groups.length <= 26 && groups.every(group => group.length) && unique(groups.flat()),
          'Gom nhóm cần tối đa 26 nhóm, mỗi nhóm có mục riêng và không trùng.');
      }
      if (type === 'TIM_LOI_SAI') require(pairs.every(([left, right]) => prompt.includes(left) && splitAnswers(right).length),
        'Mỗi lỗi phải xuất hiện trong đề và có phương án sửa.');
    }
  }
  if (type === 'SAP_XEP') require(options.length >= 3 && unique(options) && q.direction !== '?',
    'Sắp xếp cần ít nhất 3 mục khác nhau và chiều hợp lệ.');
  if (type === 'FLASHCARD') require(q.front && q.back, 'Thiếu nội dung mặt trước hoặc mặt sau.');
  if (type === 'TU_LUAN') require(q.solution, 'Cần lời giải hoặc hướng dẫn chấm.');
  if (GROUP_TYPES.includes(type)) {
    require(children.length >= 2, 'Cần ít nhất hai ý.');
    require(unique(children.map(child => child.id)), 'Trùng số ý.');
    for (const child of children) {
      validateQuestion(child);
      require(child.route === 'word' && child.type !== 'CAU_CHUM', 'Ý ' + child.id + ' phải thuộc dạng Word và không lồng nhóm.');
      for (const error of child.errors) q.errors.push('Ý ' + child.id + ': ' + error);
    }
  }
  require(!options.length || [...CHOICE_TYPES, 'SAP_XEP'].includes(type), 'Phương án không thuộc dạng câu này.');
  require(!q.answers.length || [...CHOICE_TYPES, 'TRA_LOI_NGAN'].includes(type), 'Trường Đáp án không thuộc dạng câu này.');
  require(!pairs.length || PAIR_TYPES.includes(type), 'Trường Cặp/Nhóm/Lỗi không thuộc dạng câu này.');
  require((!q.front && !q.back) || type === 'FLASHCARD', 'Trường Mặt trước/Mặt sau chỉ dành cho FlashCard.');
}

function makeWordXml(questions) {
  const encode = text => text.replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
  const run = (text, underline = false) => '<w:r>' + (underline ? '<w:rPr><w:u w:val="single"/></w:rPr>' : '')
    + '<w:t xml:space="preserve">' + encode(text) + '</w:t></w:r>';
  const wrap = content => '<w:p>' + content + '</w:p>';
  const paragraphs = [];
  const write = text => paragraphs.push(wrap(run(text)));
  const lines = text => text.split('\n').forEach(write);
  let number = 0;
  const markers = { DIEN_KHUYET: ['[[', ']]'], MENU: ['[!', '!]'],
    KEO_THA: ['[)', '(]'], KEO_THA_MO_RONG: ['[]', '[]'] };
  function emit(q) {
    if (q.type === 'CAU_CHUM') {
      write('[DIV][FIX]');
      lines(q.prompt);
      q.children.forEach(emit);
      write('[ONE]');
      return;
    }
    const tag = { DUNG_SAI: '[TF]', GOM_NHOM: '[GN]', TU_LUAN: '[' + q.level + '] [TL]' }[q.type] ?? '[' + q.level + ']';
    const prompt = q.prompt.replace(slotPattern(), (_, text) => {
      const value = text.trim();
      if (q.type === 'CHON_TU') return '[:' + (value.startsWith('+') ? '!' : '') + value.slice(1) + ':]';
      const [open, close] = markers[q.type];
      return open + splitAnswers(value).join('||') + close;
    });
    lines('Câu ' + (++number) + '. ' + tag + ' ' + prompt);
    if (CHOICE_TYPES.includes(q.type)) {
      for (const [i, option] of q.options.entries()) {
        const mark = letter(i);
        const trueFalse = q.type === 'DUNG_SAI';
        paragraphs.push(wrap(run(trueFalse ? mark.toLowerCase() + ')' : mark + '.',
          q.answers.includes(trueFalse ? mark + '=Đ' : mark)) + run(' ' + option)));
      }
    }
    if (q.type === 'TRA_LOI_NGAN') write('[[' + q.answers.join('||') + ']]');
    if (q.type === 'GOM_NHOM') {
      for (const [i, [left, right]] of q.pairs.entries()) write(letter(i) + '. ' + left + '||' + splitAnswers(right).join('||'));
    }
    if (q.solution) {
      write('[HDG]');
      lines(q.solution);
    }
  }
  write('[ONE]');
  questions.forEach(emit);
  return '<w:document xmlns:w="' + WORD_NS + '"><w:body>' + paragraphs.join('')
    + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>';
}

async function makeOlmWord(questions) {
  const response = await fetch(chrome.runtime.getURL('word-template.docx'));
  if (!response.ok) throw Error('Bộ cài thiếu tệp mẫu tạo Word.');
  const archive = readZip(await response.arrayBuffer());
  const compressed = zipText.encode(makeWordXml(questions));
  const name = 'word/document.xml';
  archive.set(name, { name, method: 0, size: compressed.length, checksum: crc32(compressed), compressed });
  return new Uint8Array(await writeZip([...archive.values()]).arrayBuffer());
}

async function makeSourceJob(file, target) {
  if (file.size > 20_000_000) throw Error('Tệp không được vượt quá 20 MB.');
  const isWord = /\.docx$/i.test(file.name);
  const source = isWord ? await readWordSource(file) : await file.text();
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(source)) {
    throw Error('Tệp chứa ký tự điều khiển. Hãy lưu lại dưới dạng Word .docx hoặc TXT UTF-8.');
  }
  const parsed = parseQuestions(source);
  if (parsed.errors.length) {
    const preview = parsed.errors.slice(0, 25).join('\n');
    const more = parsed.errors.length - 25;
    throw Error(preview + (more > 0 ? '\n… và ' + more + ' lỗi khác.' : ''));
  }
  const questions = parsed.questions;
  const wordQuestions = questions.filter(question => question.route === 'word');
  const digest = await crypto.subtle.digest('SHA-256', zipText.encode(JSON.stringify([target, questions])));
  const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  let wordBase64 = '';
  if (wordQuestions.length) {
    const bytes = await makeOlmWord(wordQuestions);
    for (let i = 0; i < bytes.length; i += 24000) wordBase64 += btoa(String.fromCharCode(...bytes.subarray(i, i + 24000)));
  }
  return {
    schema: 'olm-local-v1', id, target, created: new Date().toISOString(),
    questions, wordCount: wordQuestions.length, wordBase64,
  };
}
