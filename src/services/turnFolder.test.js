// saveTurnToLocalFolder / loadTurnsFromLocalFolder 的存取往返：
// 输入图去重（inputs/ 一份 + prompt.json 只记 ref）、旧文件夹仍然能读、
// 输出图走 blob: 懒加载。
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INPUTS_DIR, clearInputCache } from "./inputStore";
import { releaseObjectUrls } from "./imageRefs";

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
      for (const [fileName] of files) yield [fileName, await handle.getFileHandle(fileName)];
      for (const [dirName, dirHandle] of dirs) yield [dirName, dirHandle];
    },
  };
  return handle;
}

function stubBrowserBits() {
  class FakeFileReader {
    readAsDataURL(file) {
      const b64 = Buffer.from(file.bytes || new Uint8Array()).toString("base64");
      this.result = `data:image/png;base64,${b64}`;
      queueMicrotask(() => this.onload && this.onload());
    }
  }
  vi.stubGlobal("FileReader", FakeFileReader);
  // blob: URL 在 node 里没有，给个能辨认来源的假实现。
  // 注意要留住 URL 构造函数本身：appCore 里 new URL(...) 在用。
  let seq = 0;
  class FakeURL extends globalThis.URL {}
  FakeURL.createObjectURL = () => `blob:fake/${++seq}`;
  FakeURL.revokeObjectURL = () => {};
  vi.stubGlobal("URL", FakeURL);
}

const png = (payload) => `data:image/png;base64,${Buffer.from(payload).toString("base64")}`;

const readJson = async (dir, name) => {
  const fh = await dir.getFileHandle(name);
  return JSON.parse(await (await fh.getFile()).text());
};

function makeTurn(overrides = {}) {
  return {
    id: 1700000000000,
    seq: 1,
    createdAt: 1700000000000,
    mode: "single",
    prompt: "拆成独立部件",
    promptVariants: [{ key: "single", label: "PROMPT", prompt: "拆成独立部件" }],
    referenceImage: png("input-image"),
    styleReferenceImages: [],
    selectedModelIds: ["wan2.7-image"],
    modelCounts: { "wan2.7-image": 1 },
    status: "done",
    results: [
      {
        modelId: "wan2.7-image",
        modelName: "wan",
        promptKey: "single",
        promptLabel: "PROMPT",
        requestedCount: 1,
        status: "success",
        images: [png("output-image")],
        error: null,
      },
    ],
    ...overrides,
  };
}

describe("turn 文件夹存取", () => {
  let appCore;

  beforeEach(async () => {
    vi.unstubAllGlobals();
    stubBrowserBits();
    clearInputCache();
    releaseObjectUrls();
    appCore = await import("./appCore");
  });

  it("输入图存到 inputs/，turn 目录里不再有 reference_image", async () => {
    const root = makeDir();
    const turn = makeTurn();
    const saved = await appCore.saveTurnToLocalFolder(root, turn);

    const turnDir = root._dirs.get(saved.dirName);
    const names = [...turnDir._files.keys()];
    expect(names.some((n) => n.startsWith("reference_image"))).toBe(false);

    const inputs = root._dirs.get(INPUTS_DIR);
    expect([...inputs._files.keys()]).toHaveLength(1);

    const meta = await readJson(turnDir, "prompt.json");
    expect(meta.referenceImageRef).toMatch(/^[0-9a-f]{16}\.png$/);
    expect(meta.referenceImageFile).toBeUndefined();
  });

  it("同一张输入图的多个 turn 只落一份文件", async () => {
    const root = makeDir();
    const image = png("repeated-input");
    for (let seq = 1; seq <= 5; seq += 1) {
      await appCore.saveTurnToLocalFolder(root, makeTurn({ id: 1700000000000 + seq, seq, referenceImage: image }));
    }

    const inputs = root._dirs.get(INPUTS_DIR);
    expect([...inputs._files.keys()]).toHaveLength(1);
    // 5 个 turn 目录都在，只是不各存一份输入图。
    expect([...root._dirs.keys()].filter((n) => n.startsWith("turn-"))).toHaveLength(5);
  });

  it("不同输入图各存一份", async () => {
    const root = makeDir();
    await appCore.saveTurnToLocalFolder(root, makeTurn({ id: 1, seq: 1, referenceImage: png("a") }));
    await appCore.saveTurnToLocalFolder(root, makeTurn({ id: 2, seq: 2, referenceImage: png("b") }));

    expect([...root._dirs.get(INPUTS_DIR)._files.keys()]).toHaveLength(2);
  });

  it("存了再读，输入图原样回来", async () => {
    const root = makeDir();
    const image = png("round-trip");
    await appCore.saveTurnToLocalFolder(root, makeTurn({ referenceImage: image }));

    clearInputCache();
    const [loaded] = await appCore.loadTurnsFromLocalFolder(root);
    expect(loaded.referenceImage).toBe(image);
  });

  it("同一张输入图的多个 turn 读回来共用一个字符串", async () => {
    const root = makeDir();
    const image = png("shared-input");
    for (let seq = 1; seq <= 3; seq += 1) {
      await appCore.saveTurnToLocalFolder(root, makeTurn({ id: 1700000000000 + seq, seq, referenceImage: image }));
    }

    clearInputCache();
    const loaded = await appCore.loadTurnsFromLocalFolder(root);
    expect(loaded).toHaveLength(3);
    // 内存里只有一份：三个 turn 指向同一个字符串实例。
    expect(loaded[0].referenceImage === loaded[1].referenceImage).toBe(true);
    expect(loaded[1].referenceImage === loaded[2].referenceImage).toBe(true);
  });

  it("旧文件夹（turn 目录自带 reference_image）仍然读得出来", async () => {
    const root = makeDir();
    const turnDir = await root.getDirectoryHandle("turn-0001-999", { create: true });
    const legacyBytes = new Uint8Array([1, 2, 3, 4]);
    const fh = await turnDir.getFileHandle("reference_image.png", { create: true });
    const w = await fh.createWritable();
    await w.write(legacyBytes);
    await w.close();
    await appCore.writeTextFile(
      turnDir,
      "prompt.json",
      JSON.stringify({
        id: 999,
        seq: 1,
        createdAt: 1,
        mode: "single",
        prompt: "old",
        referenceImageFile: "reference_image.png",
        results: [],
      })
    );

    const [loaded] = await appCore.loadTurnsFromLocalFolder(root);
    expect(loaded.referenceImage).toBe(`data:image/png;base64,${Buffer.from(legacyBytes).toString("base64")}`);
  });

  it("输出图读成 blob: 句柄，不再是 base64", async () => {
    const root = makeDir();
    await appCore.saveTurnToLocalFolder(root, makeTurn());

    const [loaded] = await appCore.loadTurnsFromLocalFolder(root);
    const image = loaded.results[0].images[0];
    expect(image.startsWith("blob:")).toBe(true);
  });

  it("风格参考图按 ref 存读，重复的也只存一份", async () => {
    const root = makeDir();
    const same = png("style-same");
    await appCore.saveTurnToLocalFolder(
      root,
      makeTurn({ referenceImage: null, styleReferenceImages: [same, same, png("style-other")] })
    );

    const inputs = root._dirs.get(INPUTS_DIR);
    expect([...inputs._files.keys()]).toHaveLength(2);

    clearInputCache();
    const [loaded] = await appCore.loadTurnsFromLocalFolder(root);
    expect(loaded.styleReferenceImages).toHaveLength(3);
    expect(loaded.styleReferenceImages[0]).toBe(same);
    expect(loaded.styleReferenceImages[1]).toBe(same);
  });

  it("evalRef 和打分要用的 dirName / resultFiles 照旧带回来", async () => {
    const root = makeDir();
    const evalRef = { runId: "r1", setId: "set-01", caseId: "黄墙客厅" };
    const saved = await appCore.saveTurnToLocalFolder(root, makeTurn({ evalRef }));

    expect(saved.resultFiles[0]).toHaveLength(1);
    const [loaded] = await appCore.loadTurnsFromLocalFolder(root);
    expect(loaded.evalRef).toEqual(evalRef);
    expect(loaded.dirName).toBe(saved.dirName);
    expect(loaded.resultFiles[0]).toEqual(saved.resultFiles[0]);
  });

  it("加载后重存（重试过的 turn）不重写已在盘上的原图", async () => {
    const root = makeDir();
    const saved = await appCore.saveTurnToLocalFolder(root, makeTurn());
    const [loaded] = await appCore.loadTurnsFromLocalFolder(root);
    const fileName = saved.resultFiles[0][0];
    const record = root._dirs.get(saved.dirName)._files.get(fileName);
    const writesBefore = record.writes;

    const again = await appCore.saveTurnToLocalFolder(root, loaded);

    expect(again.resultFiles[0]).toEqual([fileName]);
    expect(record.writes).toBe(writesBefore);
  });

  it("下载文件名按真实类型改扩展名", () => {
    expect(appCore.fixImageFileExt("a_1.png", "image/webp")).toBe("a_1.webp");
    expect(appCore.fixImageFileExt("a_1.png", "image/jpeg")).toBe("a_1.jpg");
    expect(appCore.fixImageFileExt("a_1.png", "image/png")).toBe("a_1.png");
    expect(appCore.fixImageFileExt("a_1.png", "")).toBe("a_1.png");
  });

  it("拆图历史：同一张切图在任务文件夹里只存一份，读回来原样", async () => {
    const root = makeDir();
    const original = png("split-source");
    const piece = png("piece-a");
    const record = (createdAt) => ({
      createdAt,
      fileStem: "qwen",
      originalImage: original,
      processImage: png("process"),
      items: [{ image: piece }, { image: png("piece-b") }],
      // subject 和 cluster 完全一样的切图也应该复用。
      clusterItems: [{ image: piece }],
    });
    await appCore.saveSplitHistoryToLocalFolder(root, record(1));
    await appCore.saveSplitHistoryToLocalFolder(root, record(2));

    const splitRoot = root._dirs.get("split-history");
    const shared = splitRoot._dirs.get(appCore.SPLIT_SHARED_DIR);
    // original + process + piece-a + piece-b，两条记录共 4 个文件。
    expect([...shared._files.keys()]).toHaveLength(4);
    for (const [name, dir] of splitRoot._dirs) {
      if (name === appCore.SPLIT_SHARED_DIR) continue;
      expect([...dir._files.keys()]).toEqual(["manifest.json"]);
    }

    clearInputCache();
    const loaded = await appCore.loadSplitHistoryFromLocalFolder(root);
    expect(loaded).toHaveLength(2);
    expect(loaded[0].originalImage).toBe(original);
    expect(loaded[0].items.map((i) => i.image)).toEqual([piece, png("piece-b")]);
    expect(loaded[0].clusterItems[0].image).toBe(piece);
  });

  it("拆图历史：旧格式（记录目录自带图片）仍然读得出来", async () => {
    const root = makeDir();
    const splitRoot = await root.getDirectoryHandle("split-history", { create: true });
    const dir = await splitRoot.getDirectoryHandle("split-old-1", { create: true });
    const bytes = new Uint8Array([9, 8, 7]);
    const fh = await dir.getFileHandle("subject_001.png", { create: true });
    const w = await fh.createWritable();
    await w.write(bytes);
    await w.close();
    await appCore.writeTextFile(dir, "manifest.json", JSON.stringify({
      version: 1, id: "old", createdAt: 1, source: { file: "" }, items: [{ index: 1, file: "subject_001.png" }],
    }));

    const [loaded] = await appCore.loadSplitHistoryFromLocalFolder(root);
    expect(loaded.items[0].image).toBe(`data:image/png;base64,${Buffer.from(bytes).toString("base64")}`);
  });

  it("normalizeImageValue 认 blob: 句柄", () => {
    expect(appCore.normalizeImageValue("blob:fake/1")).toBe("blob:fake/1");
  });
});
