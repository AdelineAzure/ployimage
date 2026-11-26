// ─── 把已有任务文件夹迁到 inputs/ 去重布局 ───
// 每个任务文件夹做两件事：
//   1. 把各 turn 目录里的 reference_image.* / style_reference_*.* 按内容哈希
//      收进 <任务文件夹>/inputs/，同一张图只留一份
//   2. 改 prompt.json：referenceImageFile → referenceImageRef
//                      styleReferenceImageFiles → styleReferenceImageRefs
//
// 默认不删任何东西：turn 目录里的原图照旧留着，prompt.json 里也保留
// 旧字段（referenceImageFile）。跑完、在浏览器里确认链路没问题之后，
// 再用 --prune 删掉 turn 目录里的副本。
//
// 用法：
//   node scripts/migrate-inputs.mjs --dry-run ~/Desktop/polyimage        # 只看会怎么改
//   node scripts/migrate-inputs.mjs ~/Desktop/polyimage                  # 真的改（留副本）
//   node scripts/migrate-inputs.mjs --prune ~/Desktop/polyimage          # 确认后再删副本
//   node scripts/migrate-inputs.mjs ~/Desktop/polyimage/模版重新测试      # 只迁一个任务文件夹
import { createHash } from "node:crypto";
import { readFile, writeFile, readdir, mkdir, stat, copyFile, unlink } from "node:fs/promises";
import path from "node:path";

const HASH_CHARS = 16;
const INPUTS_DIR = "inputs";
const REF_RE = /^reference_image\.(png|jpe?g|webp|gif|txt)$/i;
const STYLE_RE = /^style_reference_\d+\.(png|jpe?g|webp|gif|txt)$/i;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const prune = args.includes("--prune");
const targets = args.filter((a) => !a.startsWith("--"));

if (!targets.length) {
  console.error("用法: node scripts/migrate-inputs.mjs [--dry-run] [--prune] <文件夹>...");
  process.exit(1);
}

const normExt = (ext) => {
  const e = ext.toLowerCase();
  return e === "jpeg" ? "jpg" : e;
};

async function hashFile(filePath) {
  const bytes = await readFile(filePath);
  const hex = createHash("sha256").update(bytes).digest("hex").slice(0, HASH_CHARS);
  return { hash: hex, size: bytes.length };
}

async function isDir(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function hasFile(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

// 一个任务文件夹 = 直接含有 turn-* 子目录的文件夹。
async function findTaskFolders(root) {
  if (!(await isDir(root))) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const hasTurns = entries.some((e) => e.isDirectory() && e.name.startsWith("turn-"));
  if (hasTurns) return [root];
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    out.push(...(await findTaskFolders(path.join(root, e.name))));
  }
  return out;
}

async function migrateTaskFolder(taskDir) {
  const turnDirs = (await readdir(taskDir, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && e.name.startsWith("turn-"))
    .map((e) => e.name)
    .sort();

  const inputsDir = path.join(taskDir, INPUTS_DIR);
  const stats = { turns: 0, copied: 0, reused: 0, rewritten: 0, pruned: 0, bytesSaved: 0, skipped: 0 };
  // hash+ext → ref 文件名，这个任务文件夹内去重。
  const seen = new Map();

  for (const turnName of turnDirs) {
    const turnPath = path.join(taskDir, turnName);
    const promptPath = path.join(turnPath, "prompt.json");
    if (!(await hasFile(promptPath))) {
      stats.skipped += 1;
      continue;
    }

    let meta;
    try {
      meta = JSON.parse(await readFile(promptPath, "utf8"));
    } catch {
      stats.skipped += 1;
      continue;
    }
    stats.turns += 1;

    // 这个 turn 目录里所有输入图文件，连同它在 prompt.json 里的角色。
    const files = (await readdir(turnPath, { withFileTypes: true }))
      .filter((e) => e.isFile())
      .map((e) => e.name);
    const refFiles = files.filter((n) => REF_RE.test(n));
    const styleFiles = files.filter((n) => STYLE_RE.test(n)).sort();

    // 把一个文件收进 inputs/，返回 ref 名。
    const intake = async (fileName) => {
      const src = path.join(turnPath, fileName);
      const { hash, size } = await hashFile(src);
      const ext = normExt(path.extname(fileName).slice(1) || "png");
      const key = `${hash}.${ext}`;
      if (seen.has(key)) {
        stats.reused += 1;
        stats.bytesSaved += size;
        return { ref: seen.get(key), size };
      }
      const dest = path.join(inputsDir, key);
      if (await hasFile(dest)) {
        // 之前跑过一次，inputs/ 里已经有了。
        seen.set(key, key);
        stats.reused += 1;
        stats.bytesSaved += size;
        return { ref: key, size };
      }
      if (!dryRun) {
        await mkdir(inputsDir, { recursive: true });
        await copyFile(src, dest);
      }
      seen.set(key, key);
      stats.copied += 1;
      return { ref: key, size };
    };

    let changed = false;
    const pruneList = [];

    // 参考图：优先按 prompt.json 里写的名字，没写就用目录里找到的。
    const refName =
      typeof meta.referenceImageFile === "string" && meta.referenceImageFile
        ? meta.referenceImageFile
        : refFiles[0] || null;
    if (!meta.referenceImageRef && refName && (await hasFile(path.join(turnPath, refName)))) {
      const { ref } = await intake(refName);
      meta.referenceImageRef = ref;
      changed = true;
      pruneList.push(refName);
    } else if (meta.referenceImageRef && refName && (await hasFile(path.join(turnPath, refName)))) {
      // 已经迁过，只是副本还留着（没 --prune 的那次）。
      pruneList.push(refName);
    }

    // 风格参考图。
    const styleNames =
      Array.isArray(meta.styleReferenceImageFiles) && meta.styleReferenceImageFiles.length
        ? meta.styleReferenceImageFiles.filter((n) => typeof n === "string" && n)
        : styleFiles;
    if (!Array.isArray(meta.styleReferenceImageRefs) && styleNames.length) {
      const refs = [];
      for (const name of styleNames) {
        if (!(await hasFile(path.join(turnPath, name)))) continue;
        const { ref } = await intake(name);
        refs.push(ref);
        pruneList.push(name);
      }
      if (refs.length) {
        meta.styleReferenceImageRefs = refs;
        changed = true;
      }
    } else if (Array.isArray(meta.styleReferenceImageRefs)) {
      for (const name of styleNames) {
        if (await hasFile(path.join(turnPath, name))) pruneList.push(name);
      }
    }

    if (changed) {
      stats.rewritten += 1;
      // 旧字段故意留着：这一轮先不动，万一要回退还能按旧路径读。
      if (!dryRun) await writeFile(promptPath, JSON.stringify(meta, null, 2));
    }

    // --prune：确认链路没问题后，删 turn 目录里的副本。
    // 只删确实已经收进 inputs/ 的那些。
    if (prune) {
      for (const name of pruneList) {
        const src = path.join(turnPath, name);
        const { hash } = await hashFile(src);
        const ext = normExt(path.extname(name).slice(1) || "png");
        if (!(await hasFile(path.join(inputsDir, `${hash}.${ext}`)))) continue;
        if (!dryRun) await unlink(src);
        stats.pruned += 1;
      }
    }
  }

  return stats;
}

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

const totals = { folders: 0, turns: 0, copied: 0, reused: 0, rewritten: 0, pruned: 0, bytesSaved: 0 };

for (const target of targets) {
  const resolved = path.resolve(target);
  const taskFolders = await findTaskFolders(resolved);
  if (!taskFolders.length) {
    console.log(`(跳过，没找到 turn-* 子目录) ${resolved}`);
    continue;
  }
  for (const taskDir of taskFolders) {
    const s = await migrateTaskFolder(taskDir);
    totals.folders += 1;
    for (const k of ["turns", "copied", "reused", "rewritten", "pruned", "bytesSaved"]) totals[k] += s[k];
    const label = path.relative(path.dirname(resolved), taskDir) || path.basename(taskDir);
    console.log(
      `${label}: ${s.turns} turn | inputs/ 收 ${s.copied} 张, 复用 ${s.reused} 次` +
        ` | 改写 ${s.rewritten} 个 prompt.json` +
        (prune ? ` | 删副本 ${s.pruned}` : "") +
        ` | 可省 ${mb(s.bytesSaved)}`
    );
  }
}

console.log(
  `\n${dryRun ? "[dry-run] " : ""}合计 ${totals.folders} 个任务文件夹 / ${totals.turns} 个 turn：` +
    `inputs/ 收 ${totals.copied} 张，复用 ${totals.reused} 次，改写 ${totals.rewritten} 个 prompt.json` +
    (prune ? `，删副本 ${totals.pruned} 个` : "") +
    `，省下 ${mb(totals.bytesSaved)}`
);
if (!prune) {
  console.log("turn 目录里的原图都还在。浏览器里确认链路没问题后，再跑一次加 --prune 删副本。");
}
