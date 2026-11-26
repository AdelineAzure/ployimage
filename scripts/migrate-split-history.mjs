// ─── 拆图历史迁到 split-history/_files/ 去重布局 ───
// 每条拆图记录（split-history/<记录>/manifest.json）里的所有图片：
//   source.file / processFile / clusterProcessFile / absorbedProcessFile
//   items[].file / splitItems[].file / clusterItems[].file
//   upscaledItems[].beforeFile / afterFile
// 按内容哈希收进同一任务文件夹的 split-history/_files/，同一张切图只留一份，
// manifest.json 改成 version 2，文件名换成 _files/ 下的 ref。
//
// 默认不删：记录目录里的原图都留着，改写前 manifest 备份成 manifest.json.v1.bak。
// 浏览器里确认后，加 --prune 删记录目录里已被 _files/ 收录的原图。
//
// 用法：
//   node scripts/migrate-split-history.mjs --dry-run ~/Desktop/polyimage
//   node scripts/migrate-split-history.mjs ~/Desktop/polyimage
//   node scripts/migrate-split-history.mjs --prune ~/Desktop/polyimage
import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const HASH_CHARS = 16;
const SHARED = "_files";
const BACKUP = "manifest.json.v1.bak";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const prune = args.includes("--prune");
const targets = args.filter((a) => !a.startsWith("--"));
if (!targets.length) {
  console.error("用法: node scripts/migrate-split-history.mjs [--dry-run] [--prune] <文件夹>...");
  process.exit(1);
}

const exists = async (p) => stat(p).then(() => true, () => false);
const normExt = (name) => {
  const e = path.extname(name).slice(1).toLowerCase() || "png";
  return e === "jpeg" ? "jpg" : e;
};

async function findSplitRoots(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.name === "split-history") out.push(p);
    else if (!e.name.startsWith("turn-")) await findSplitRoots(p, out);
  }
  return out;
}

// 把 manifest 里所有图片字段列成 [读取器, 写入器]，方便统一改写。
function imageSlots(meta) {
  const slots = [];
  const field = (obj, key) => {
    if (obj && typeof obj[key] === "string" && obj[key]) {
      slots.push({ get: () => obj[key], set: (v) => { obj[key] = v; } });
    }
  };
  field(meta.source, "file");
  field(meta, "processFile");
  field(meta, "clusterProcessFile");
  field(meta, "absorbedProcessFile");
  for (const group of ["items", "splitItems", "clusterItems"]) {
    for (const item of Array.isArray(meta[group]) ? meta[group] : []) field(item, "file");
  }
  for (const item of Array.isArray(meta.upscaledItems) ? meta.upscaledItems : []) {
    field(item, "beforeFile");
    field(item, "afterFile");
  }
  return slots;
}

async function migrateRoot(splitRoot) {
  const sharedDir = path.join(splitRoot, SHARED);
  const s = { records: 0, migrated: 0, copied: 0, reused: 0, missing: 0, pruned: 0, before: 0, freed: 0 };
  const records = (await readdir(splitRoot, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && e.name !== SHARED)
    .map((e) => path.join(splitRoot, e.name));
  const known = new Set(await exists(sharedDir) ? await readdir(sharedDir) : []);

  for (const rec of records) {
    const manifestPath = path.join(rec, "manifest.json");
    if (!(await exists(manifestPath))) continue;
    let meta;
    try {
      meta = JSON.parse(await readFile(manifestPath, "utf8"));
    } catch {
      continue;
    }
    s.records += 1;

    if (prune) {
      // 只删已迁成 version 2、且内容确实在 _files/ 里的原图。
      if (Number(meta.version) < 2) continue;
      for (const name of await readdir(rec)) {
        if (name === "manifest.json" || name === BACKUP) continue;
        const p = path.join(rec, name);
        const bytes = await readFile(p);
        const ref = `${createHash("sha256").update(bytes).digest("hex").slice(0, HASH_CHARS)}.${normExt(name)}`;
        if (!known.has(ref)) continue;
        s.freed += bytes.length;
        s.pruned += 1;
        if (!dryRun) await unlink(p);
      }
      continue;
    }

    if (Number(meta.version) >= 2) continue;
    const cache = new Map();
    let ok = true;
    for (const slot of imageSlots(meta)) {
      const name = slot.get();
      if (cache.has(name)) {
        slot.set(cache.get(name));
        continue;
      }
      const src = path.join(rec, name);
      if (!(await exists(src))) {
        // 原 manifest 就指向不存在的文件：保持原样，读取时本来就是空图。
        s.missing += 1;
        ok = false;
        continue;
      }
      const bytes = await readFile(src);
      s.before += bytes.length;
      const ref = `${createHash("sha256").update(bytes).digest("hex").slice(0, HASH_CHARS)}.${normExt(name)}`;
      if (known.has(ref)) {
        s.reused += 1;
      } else {
        if (!dryRun) {
          await mkdir(sharedDir, { recursive: true });
          await copyFile(src, path.join(sharedDir, ref));
        }
        known.add(ref);
        s.copied += 1;
      }
      cache.set(name, ref);
      slot.set(ref);
    }
    if (!ok) {
      // 有缺图的记录不升级：version 2 会去 _files/ 找，缺的那张在哪都找不到也一样，
      // 但其余图片在原目录里还能按旧方式读，保守起见整条保持 version 1。
      continue;
    }
    meta.version = 2;
    s.migrated += 1;
    if (!dryRun) {
      const backupPath = path.join(rec, BACKUP);
      if (!(await exists(backupPath))) await copyFile(manifestPath, backupPath);
      await writeFile(manifestPath, JSON.stringify(meta, null, 2));
    }
  }

  // 记录目录里 manifest 没引用到的散文件不动。
  return s;
}

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const total = { records: 0, migrated: 0, copied: 0, reused: 0, missing: 0, pruned: 0, freed: 0 };
for (const target of targets) {
  const base = path.resolve(target);
  for (const splitRoot of await findSplitRoots(base)) {
    const s = await migrateRoot(splitRoot);
    for (const k of Object.keys(total)) total[k] += s[k];
    const label = path.relative(path.dirname(base), splitRoot);
    console.log(prune
      ? `${label}: ${s.records} 条记录 | 删原图 ${s.pruned} 张 | 释放 ${mb(s.freed)}`
      : `${label}: ${s.records} 条记录 | 迁移 ${s.migrated} | _files/ 收 ${s.copied} 张, 复用 ${s.reused} 次 | 缺图 ${s.missing}`);
  }
}
console.log(`\n${dryRun ? "[dry-run] " : ""}合计 ${total.records} 条记录：` + (prune
  ? `删原图 ${total.pruned} 张，释放 ${mb(total.freed)}`
  : `迁移 ${total.migrated}，_files/ 收 ${total.copied} 张，复用 ${total.reused} 次，缺图 ${total.missing}`));
if (!prune && !dryRun) console.log("记录目录里的原图都还在。浏览器里确认后，加 --prune 删除。");
