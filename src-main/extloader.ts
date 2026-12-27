import * as fs from "fs";
import * as path from "path";
import { inflateRawSync } from "zlib";

export function inflateZip(buf: Buffer, dest: string): void {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && eocd < 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) eocd = i;
  }
  if (eocd < 0) throw new Error("bad zip");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const comp = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (name.indexOf("..") >= 0 || name.startsWith("/") || /^[a-zA-Z]:/.test(name)) { p += 46 + nameLen + extraLen + commentLen; continue; }
    const dataOff = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
    let out: Buffer;
    if (method === 0) out = buf.slice(dataOff, dataOff + comp);
    else if (method === 8) out = inflateRawSync(buf.slice(dataOff, dataOff + comp));
    else { p += 46 + nameLen + extraLen + commentLen; continue; }
    if (!name.endsWith("/")) {
      const target = path.join(dest, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, out);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
}

export function readZipEntry(buf: Buffer, want: string): string | null {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && eocd < 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) eocd = i;
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const comp = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (name === want || name.endsWith("/" + want)) {
      const dataOff = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
      const raw = buf.slice(dataOff, dataOff + comp);
      const out = method === 0 ? raw : inflateRawSync(raw);
      return out.toString("utf8");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

export function extractExtPackage(file: string, tmpRoot: string): string | null {
  try {
    const tmp = path.join(tmpRoot, "dgb-ext-" + Date.now());
    let data = fs.readFileSync(file);
    if (file.toLowerCase().endsWith(".crx")) {
      if (data.length < 16 || data.toString("latin1", 0, 4) !== "Cr24") return null;
      const ver = data.readUInt32LE(4);
      let zipStart = 16;
      if (ver === 2) {
        const plen = data.readUInt32LE(8), slen = data.readUInt32LE(12);
        zipStart = 16 + plen + slen;
      } else if (ver === 3) {
        const hlen = data.readUInt32LE(8);
        zipStart = 16 + hlen;
      } else return null;
      data = data.slice(zipStart);
    }
    fs.mkdirSync(tmp, { recursive: true });
    inflateZip(data, tmp);
    return tmp;
  } catch (e) { return null; }
}
