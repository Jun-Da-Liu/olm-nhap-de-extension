const zipText = new TextEncoder();
const zipDecoder = new TextDecoder('utf-8', { fatal: true });
const checksumTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0);
  return byte;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ checksumTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function readZip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);
  const invalid = () => { throw Error('Tệp DOCX bị hỏng hoặc dùng kiểu nén không được hỗ trợ.'); };
  let end = bytes.length - 22;
  const earliest = Math.max(0, end - 65535);
  while (end >= earliest && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < earliest || u16(end + 4) || u16(end + 6)) invalid();
  const count = u16(end + 10);
  const central = u32(end + 16);
  if (count !== u16(end + 8) || !count || count > 2048 || central + u32(end + 12) !== end) invalid();

  const entries = new Map();
  let cursor = central;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50) invalid();
    const flags = u16(cursor + 8);
    const method = u16(cursor + 10);
    const checksum = u32(cursor + 16);
    const compressedSize = u32(cursor + 20);
    const size = u32(cursor + 24);
    const nameLength = u16(cursor + 28);
    const local = u32(cursor + 42);
    const next = cursor + 46 + nameLength + u16(cursor + 30) + u16(cursor + 32);
    if (!nameLength || next > end || flags & 1 || u16(cursor + 34) || local + 30 > central
        || u32(local) !== 0x04034b50) invalid();
    const name = zipDecoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (entries.has(name) || start + compressedSize > central
        || u16(local + 8) !== method || ![0, 8].includes(method)) invalid();
    entries.set(name, { name, method, size, checksum, compressed: bytes.subarray(start, start + compressedSize) });
    cursor = next;
  }
  if (cursor !== end) invalid();
  return entries;
}

async function readZipEntry(entries, name, limit) {
  const entry = entries.get(name);
  if (!entry || entry.size > limit) throw Error('Thiếu hoặc vượt giới hạn dữ liệu Word: ' + name);
  let bytes = entry.compressed;
  if (entry.method === 8) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    bytes = new Uint8Array(entry.size);
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > bytes.length) throw Error('Dữ liệu Word sau giải nén vượt kích thước khai báo.');
        bytes.set(value, offset);
        offset += value.length;
      }
      if (offset !== bytes.length) throw Error('Dữ liệu Word giải nén bị thiếu.');
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  if (bytes.length !== entry.size || crc32(bytes) !== entry.checksum) throw Error('Dữ liệu Word bị hỏng: ' + name);
  return bytes;
}

function writeZip(entries) {
  const localParts = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, method, size, checksum, compressed } of entries) {
    const fileName = zipText.encode(name);
    const local = new DataView(new ArrayBuffer(30 + fileName.length));
    const entry = new DataView(new ArrayBuffer(46 + fileName.length));
    local.setUint32(0, 0x04034b50, true);
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    for (const [header, base] of [[local, 4], [entry, 6]]) {
      header.setUint16(base, 20, true);
      header.setUint16(base + 2, 0x0800, true);
      header.setUint16(base + 4, method, true);
      header.setUint16(base + 8, 0x0021, true);
      header.setUint32(base + 10, checksum, true);
      header.setUint32(base + 14, compressed.length, true);
      header.setUint32(base + 18, size, true);
      header.setUint16(base + 22, fileName.length, true);
    }
    entry.setUint32(42, offset, true);
    new Uint8Array(local.buffer).set(fileName, 30);
    new Uint8Array(entry.buffer).set(fileName, 46);
    localParts.push(local.buffer, compressed);
    directory.push(entry.buffer);
    offset += local.byteLength + compressed.length;
    directorySize += entry.byteLength;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...localParts, ...directory, end.buffer]);
}
