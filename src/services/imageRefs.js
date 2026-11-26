// ─── 输出图懒加载（blob: URL）───
// 以前 loadTurnsFromLocalFolder 会把每个 turn 的每张输出图都读成 base64 data URL
// 塞进 React state：一个 381 个 turn 的文件夹光输出图就有几百 MB，base64 还要再
// 涨 1.33 倍，开文件夹就是上 GB 常驻内存。
//
// 现在改成存 blob: URL：
//   fileHandle.getFile()      只拿到一个指向磁盘文件的 File 引用，不读内容
//   URL.createObjectURL(file) 只登记一条映射，也不读内容
// 浏览器只在 <img> 真正要画这张图时才去磁盘取字节，滚过去的图自己回收。
// 内存里留下的只有一串 URL 字符串。
//
// 代价是这些 URL 有生命周期：文件夹换掉时要 revoke，不然映射表一直攒着。
// 另外 blob: 不是 data URL，要把图发给模型或打进 zip 时得先 toDataUrl 取回字节。

// key(dirName/fileName) → blob URL，同一个文件重复引用时共用一条。
const urlByKey = new Map();
// 当前这批（一个任务文件夹）发出去的所有 URL，换文件夹时整批回收。
let issued = new Set();
// blob URL → 它指向的 { dirName, fileName }。重存 turn 时用来判断
// 「这张图已经在盘上、就是这个文件」，不用再写一遍。
// 必须跳过：浏览器发现 File 背后的磁盘文件被改过，就会让这条 URL 失效。
const sourceByUrl = new Map();

export function sourceOfObjectUrl(url) {
  return sourceByUrl.get(url) || null;
}

const makeKey = (dirName, fileName) => `${dirName}/${fileName}`;

export function isObjectUrl(value) {
  return typeof value === "string" && value.startsWith("blob:");
}

// 给一个磁盘文件发一条 blob URL。同一个 dirName/fileName 只发一条。
export function objectUrlForFile(dirName, fileName, file) {
  const key = makeKey(dirName, fileName);
  const existing = urlByKey.get(key);
  if (existing) return existing;
  const url = URL.createObjectURL(file);
  urlByKey.set(key, url);
  issued.add(url);
  sourceByUrl.set(url, { dirName, fileName });
  return url;
}

// 换任务文件夹 / 重新加载时调用：把上一批 URL 全部回收。
// 新的一批在这之后发，不会被这次清掉。
export function releaseObjectUrls() {
  for (const url of issued) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // 已经失效就算了。
    }
  }
  issued = new Set();
  urlByKey.clear();
  sourceByUrl.clear();
}

// 把一张图取成 data URL：发给模型打分、打进 zip、量尺寸这些要真字节的地方用。
// 已经是 data URL 就原样返回；blob: 则现在才去读磁盘。
export async function toDataUrl(value) {
  if (typeof value !== "string" || !value) return "";
  if (value.startsWith("data:")) return value;
  if (!isObjectUrl(value)) return value;
  try {
    const resp = await fetch(value);
    const blob = await resp.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

// 取原始字节，zip 打包用（比绕一圈 data URL 再解回来省一次拷贝）。
export async function toBytes(value) {
  if (!isObjectUrl(value)) return null;
  try {
    const resp = await fetch(value);
    const buf = await resp.arrayBuffer();
    const type = resp.headers.get("content-type") || "";
    const ext = type.includes("jpeg") ? "jpg" : type.includes("webp") ? "webp" : type.includes("gif") ? "gif" : "png";
    return { bytes: new Uint8Array(buf), ext };
  } catch {
    return null;
  }
}
