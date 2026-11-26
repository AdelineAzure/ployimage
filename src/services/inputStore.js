// ─── 输入图去重存储（任务文件夹 / inputs/）───
// 同一张输入图在上百个 turn 里反复发送时，以前每个 turn 目录都存一份
// reference_image.jpg（实测 3364 份里只有 1370 张不重复，约 524MB 是副本）。
// 现在按内容哈希存一份：
//   inputs/<hash>.jpg          唯一一份输入图，文件名就是内容指纹
//   turn-XXXX/prompt.json      referenceImageRef: "<hash>.jpg"，只记引用
// 读的时候按 ref 缓存：同一张图的多个 turn 共用同一个 data URL 字符串，
// 内存里也只有一份。
//
// 为什么放在任务文件夹里而不是 polyimage/ 根下：浏览器只拿到用户选的那一个
// 目录句柄，File System Access API 没有往上走的能力，跨任务文件夹共享做不到。
// 一个任务文件夹一个 inputs/ 也让文件夹仍然可以整个搬走。
// appCore 要反过来调这里的 put/read，所以这个文件不从 appCore 引任何东西
// （会变成循环引用）。用到的几个小工具就地写一份。
export const INPUTS_DIR = "inputs";

function dataUrlToBytes(dataUrl) {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  const mime = match[1];
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "png";
  return { bytes, ext, mime };
}

async function writeBinaryFile(dirHandle, fileName, content) {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

async function writeTextFile(dirHandle, fileName, text) {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(text);
  await writable.close();
}

function fileToDataUrlFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// 哈希取 SHA-256 前 16 位十六进制（64 bit）。几千到几万张图下碰撞概率可以忽略，
// 文件名又比整串短得多。
const HASH_CHARS = 16;

// ref → data URL。重复输入图在内存里共用同一个字符串。
const dataUrlCache = new Map();
// ref → Promise，并发读同一张图只落一次磁盘。
const inflight = new Map();

export function clearInputCache() {
  dataUrlCache.clear();
  inflight.clear();
}

// 纯 JS 兜底哈希：crypto.subtle 只在安全上下文（https / localhost）有，
// 万一拿不到也要能算出一个稳定指纹，不能让保存直接失败。
function fallbackHashHex(bytes) {
  let h1 = 0x811c9dc5;
  let h2 = 0xc2b2ae35;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 = ((h1 ^ bytes[i]) * 0x01000193) >>> 0;
    h2 = ((h2 + bytes[i]) * 0x85ebca6b) >>> 0;
    h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  }
  const len = bytes.length >>> 0;
  return (
    h1.toString(16).padStart(8, "0") +
    h2.toString(16).padStart(8, "0") +
    len.toString(16).padStart(8, "0")
  ).slice(0, HASH_CHARS);
}

export async function hashBytes(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const subtle = globalThis.crypto?.subtle;
  if (subtle?.digest) {
    try {
      // 传一个独立的 ArrayBuffer：view 可能是别人缓冲区上的一段视图。
      const copy = view.slice();
      const digest = await subtle.digest("SHA-256", copy.buffer);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      return hex.slice(0, HASH_CHARS);
    } catch {
      // 落到兜底实现。
    }
  }
  return fallbackHashHex(view);
}

async function getInputsDir(rootHandle, create) {
  if (!rootHandle) return null;
  try {
    return await rootHandle.getDirectoryHandle(INPUTS_DIR, { create });
  } catch {
    return null;
  }
}

async function fileExists(dirHandle, name) {
  try {
    await dirHandle.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

// 存一张输入图，返回 inputs/ 下的文件名（ref）。内容已经存在就不重复写。
// dataUrl 不是图片（比如存的是一个 URL 文本）时返回 null，调用方走原来的 .txt 路径。
export async function putInputImage(rootHandle, dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl) return null;
  const parsed = dataUrlToBytes(dataUrl);
  if (!parsed) return null;
  const dir = await getInputsDir(rootHandle, true);
  if (!dir) return null;
  const hash = await hashBytes(parsed.bytes);
  const ref = `${hash}.${parsed.ext}`;
  // 文件名就是内容指纹：已经在了就一定是同一张图，不用再写一遍。
  if (!(await fileExists(dir, ref))) {
    await writeBinaryFile(dir, ref, parsed.bytes);
  }
  dataUrlCache.set(ref, dataUrl);
  return ref;
}

// 存一个非图片的输入（远端 URL 取不回来时的兜底），按文本内容哈希。
export async function putInputText(rootHandle, text) {
  if (typeof text !== "string" || !text) return null;
  const dir = await getInputsDir(rootHandle, true);
  if (!dir) return null;
  const bytes = new TextEncoder().encode(text);
  const hash = await hashBytes(bytes);
  const ref = `${hash}.txt`;
  if (!(await fileExists(dir, ref))) {
    await writeTextFile(dir, ref, text);
  }
  dataUrlCache.set(ref, text);
  return ref;
}

// 存一段已经拿到字节的输入图（远端下载回来的情况），省掉再转一次 data URL。
export async function putInputBytes(rootHandle, bytes, ext = "png") {
  if (!bytes) return null;
  const dir = await getInputsDir(rootHandle, true);
  if (!dir) return null;
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const hash = await hashBytes(view);
  const ref = `${hash}.${ext}`;
  if (!(await fileExists(dir, ref))) {
    await writeBinaryFile(dir, ref, view);
  }
  return ref;
}

// 按 ref 读回输入图。重复 ref 共用同一个 data URL 字符串（内存里只有一份），
// 并发读同一个 ref 也只落一次盘。
export async function readInputImage(rootHandle, ref) {
  if (typeof ref !== "string" || !ref) return "";
  if (dataUrlCache.has(ref)) return dataUrlCache.get(ref);
  if (inflight.has(ref)) return inflight.get(ref);

  const task = (async () => {
    try {
      const dir = await getInputsDir(rootHandle, false);
      if (!dir) return "";
      const handle = await dir.getFileHandle(ref);
      const file = await handle.getFile();
      const value = /\.txt$/i.test(ref)
        ? (await file.text()).trim()
        : await fileToDataUrlFromFile(file);
      const out = typeof value === "string" ? value : "";
      if (out) dataUrlCache.set(ref, out);
      return out;
    } catch {
      return "";
    } finally {
      inflight.delete(ref);
    }
  })();

  inflight.set(ref, task);
  return task;
}

// ─── 通用：任意目录里按内容哈希存 / 读 ───
// 拆图历史的切图共用 split-history/_files/，和 inputs/ 是同一套规则。
// ref 就是内容指纹，所以缓存可以全局共用：同一个 ref 不管在哪个目录，内容都一样。

export async function putHashedDataUrl(dirHandle, dataUrl) {
  if (!dirHandle || typeof dataUrl !== "string" || !dataUrl) return "";
  const parsed = dataUrlToBytes(dataUrl);
  if (!parsed) return "";
  const ref = `${await hashBytes(parsed.bytes)}.${parsed.ext}`;
  if (!(await fileExists(dirHandle, ref))) {
    await writeBinaryFile(dirHandle, ref, parsed.bytes);
  }
  dataUrlCache.set(ref, dataUrl);
  return ref;
}

export async function readHashedFile(dirHandle, ref) {
  if (!dirHandle || typeof ref !== "string" || !ref) return "";
  if (dataUrlCache.has(ref)) return dataUrlCache.get(ref);
  if (inflight.has(ref)) return inflight.get(ref);
  const task = (async () => {
    try {
      const handle = await dirHandle.getFileHandle(ref);
      const value = await fileToDataUrlFromFile(await handle.getFile());
      const out = typeof value === "string" ? value : "";
      if (out) dataUrlCache.set(ref, out);
      return out;
    } catch {
      return "";
    } finally {
      inflight.delete(ref);
    }
  })();
  inflight.set(ref, task);
  return task;
}

// 列出 inputs/ 里现有的 ref，迁移脚本和「哪些图还在用」的清理用得上。
export async function listInputRefs(rootHandle) {
  const dir = await getInputsDir(rootHandle, false);
  if (!dir) return [];
  const refs = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === "file") refs.push(name);
  }
  return refs.sort();
}
