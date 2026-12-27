"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.inflateZip = inflateZip;
exports.readZipEntry = readZipEntry;
exports.extractExtPackage = extractExtPackage;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const zlib_1 = require("zlib");
function inflateZip(buf, dest) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0 && eocd < 0; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50)
            eocd = i;
    }
    if (eocd < 0)
        throw new Error("bad zip");
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let k = 0; k < count; k++) {
        if (buf.readUInt32LE(p) !== 0x02014b50)
            break;
        const method = buf.readUInt16LE(p + 10);
        const comp = buf.readUInt32LE(p + 20);
        const nameLen = buf.readUInt16LE(p + 28);
        const extraLen = buf.readUInt16LE(p + 30);
        const commentLen = buf.readUInt16LE(p + 32);
        const localOff = buf.readUInt32LE(p + 42);
        const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
        if (name.indexOf("..") >= 0 || name.startsWith("/") || /^[a-zA-Z]:/.test(name)) {
            p += 46 + nameLen + extraLen + commentLen;
            continue;
        }
        const dataOff = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
        let out;
        if (method === 0)
            out = buf.slice(dataOff, dataOff + comp);
        else if (method === 8)
            out = (0, zlib_1.inflateRawSync)(buf.slice(dataOff, dataOff + comp));
        else {
            p += 46 + nameLen + extraLen + commentLen;
            continue;
        }
        if (!name.endsWith("/")) {
            const target = path.join(dest, name);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, out);
        }
        p += 46 + nameLen + extraLen + commentLen;
    }
}
function readZipEntry(buf, want) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0 && eocd < 0; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50)
            eocd = i;
    }
    if (eocd < 0)
        return null;
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let k = 0; k < count; k++) {
        if (buf.readUInt32LE(p) !== 0x02014b50)
            return null;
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
            const out = method === 0 ? raw : (0, zlib_1.inflateRawSync)(raw);
            return out.toString("utf8");
        }
        p += 46 + nameLen + extraLen + commentLen;
    }
    return null;
}
function extractExtPackage(file, tmpRoot) {
    try {
        const tmp = path.join(tmpRoot, "dgb-ext-" + Date.now());
        let data = fs.readFileSync(file);
        if (file.toLowerCase().endsWith(".crx")) {
            if (data.length < 16 || data.toString("latin1", 0, 4) !== "Cr24")
                return null;
            const ver = data.readUInt32LE(4);
            let zipStart = 16;
            if (ver === 2) {
                const plen = data.readUInt32LE(8), slen = data.readUInt32LE(12);
                zipStart = 16 + plen + slen;
            }
            else if (ver === 3) {
                const hlen = data.readUInt32LE(8);
                zipStart = 16 + hlen;
            }
            else
                return null;
            data = data.slice(zipStart);
        }
        fs.mkdirSync(tmp, { recursive: true });
        inflateZip(data, tmp);
        return tmp;
    }
    catch (e) {
        return null;
    }
}
