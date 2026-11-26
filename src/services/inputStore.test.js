import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  INPUTS_DIR,
  clearInputCache,
  hashBytes,
  listInputRefs,
  putInputImage,
  putInputText,
  readInputImage,
} from "./inputStore";

// 内存里的假目录句柄，形状按 File System Access API 来：
// getDirectoryHandle / getFileHandle / createWritable / entries。
function makeDir(name = "root") {
  const files = new Map();
  const dirs = new Map();
  const handle = {
    kind: "directory",
    name,
    _files: files,
    _dirs: dirs,
    async getDirectoryHandle(child, opts = {}) {
      if (!dirs.has(child)) {
        if (!opts.create) throw new Error("NotFoundError");
        dirs.set(child, makeDir(child));
      }
      return dirs.get(child);
    },
    async getFileHandle(fileName, opts = {}) {
      if (!files.has(fileName)) {
        if (!opts.create) throw new Error("NotFoundError");
        files.set(fileName, { name: fileName, bytes: new Uint8Array(), writes: 0 });
      }
      const record = files.get(fileName);
      return {
        kind: "file",
        name: fileName,
        async createWritable() {
          return {
            async write(content) {
              record.writes += 1;
              if (typeof content === "string") {
                record.text = content;
                record.bytes = new TextEncoder().encode(content);
              } else {
                record.bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
              }
            },
            async close() {},
          };
        },
        async getFile() {
          return {
            name: fileName,
            bytes: record.bytes,
            async text() {
              return record.text ?? new TextDecoder().decode(record.bytes);
            },
          };
        },
      };
    },
    async *entries() {
      for (const [fileName] of files) yield [fileName, { kind: "file", name: fileName }];
      for (const [dirName, dirHandle] of dirs) yield [dirName, dirHandle];
    },
  };
  return handle;
}

// readInputImage 走 FileReader，用假的把它变成同步可控的。
function stubFileReader() {
  class FakeFileReader {
    readAsDataURL(file) {
      const b64 = Buffer.from(file.bytes).toString("base64");
      this.result = `data:image/png;base64,${b64}`;
      queueMicrotask(() => this.onload && this.onload());
    }
  }
  vi.stubGlobal("FileReader", FakeFileReader);
}

// 1x1 png 的 data URL，字节内容不重要，只要能被 dataUrlToBytes 解开。
const pngDataUrl = (payload) => `data:image/png;base64,${Buffer.from(payload).toString("base64")}`;

describe("inputStore", () => {
  beforeEach(() => {
    clearInputCache();
    vi.unstubAllGlobals();
  });

  it("同一张图存两次只写一个文件", async () => {
    const root = makeDir();
    const image = pngDataUrl("same-bytes");

    const first = await putInputImage(root, image);
    const second = await putInputImage(root, image);

    expect(first).toBe(second);
    const inputs = root._dirs.get(INPUTS_DIR);
    expect([...inputs._files.keys()]).toEqual([first]);
    // 第二次不该再落盘。
    expect(inputs._files.get(first).writes).toBe(1);
  });

  it("不同内容给不同 ref", async () => {
    const root = makeDir();
    const a = await putInputImage(root, pngDataUrl("image-a"));
    const b = await putInputImage(root, pngDataUrl("image-b"));

    expect(a).not.toBe(b);
    expect(await listInputRefs(root)).toEqual([a, b].sort());
  });

  it("ref 带内容哈希和扩展名", async () => {
    const root = makeDir();
    const ref = await putInputImage(root, pngDataUrl("fingerprint"));
    expect(ref).toMatch(/^[0-9a-f]{16}\.png$/);
  });

  it("jpg / webp 保留各自扩展名", async () => {
    const root = makeDir();
    const jpg = await putInputImage(root, `data:image/jpeg;base64,${Buffer.from("j").toString("base64")}`);
    const webp = await putInputImage(root, `data:image/webp;base64,${Buffer.from("w").toString("base64")}`);
    expect(jpg.endsWith(".jpg")).toBe(true);
    expect(webp.endsWith(".webp")).toBe(true);
  });

  it("不是图片的输入返回 null，调用方好走兜底", async () => {
    const root = makeDir();
    expect(await putInputImage(root, "https://example.com/a.png")).toBeNull();
    expect(await putInputImage(root, "")).toBeNull();
    expect(await putInputImage(root, null)).toBeNull();
  });

  it("读回同一个 ref 时两次拿到同一个字符串（内存里只有一份）", async () => {
    stubFileReader();
    const root = makeDir();
    const ref = await putInputImage(root, pngDataUrl("shared"));
    clearInputCache();

    const first = await readInputImage(root, ref);
    const second = await readInputImage(root, ref);

    expect(first).toBeTruthy();
    // 同一个字符串实例，不是两份内容相同的拷贝。
    expect(first === second).toBe(true);
  });

  it("并发读同一个 ref 只落一次盘", async () => {
    stubFileReader();
    const root = makeDir();
    const ref = await putInputImage(root, pngDataUrl("concurrent"));
    clearInputCache();

    const inputs = root._dirs.get(INPUTS_DIR);
    let reads = 0;
    const origGetFileHandle = inputs.getFileHandle.bind(inputs);
    inputs.getFileHandle = async (...args) => {
      reads += 1;
      return origGetFileHandle(...args);
    };

    const [a, b, c] = await Promise.all([
      readInputImage(root, ref),
      readInputImage(root, ref),
      readInputImage(root, ref),
    ]);

    expect(a === b && b === c).toBe(true);
    expect(reads).toBe(1);
  });

  it("读不到的 ref 返回空字符串，不抛", async () => {
    const root = makeDir();
    expect(await readInputImage(root, "deadbeef0000.png")).toBe("");
    expect(await readInputImage(root, "")).toBe("");
  });

  it("文本输入按内容去重", async () => {
    const root = makeDir();
    const url = "https://example.com/blocked.png";
    const first = await putInputText(root, url);
    const second = await putInputText(root, url);
    expect(first).toBe(second);
    expect(first.endsWith(".txt")).toBe(true);
  });

  it("crypto.subtle 不可用时兜底哈希仍然稳定且可区分", async () => {
    vi.stubGlobal("crypto", {});
    const a = await hashBytes(new TextEncoder().encode("alpha"));
    const again = await hashBytes(new TextEncoder().encode("alpha"));
    const b = await hashBytes(new TextEncoder().encode("beta"));

    expect(a).toBe(again);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });
});
