"""把 turn 输出图 PNG 转成近无损 WebP，并同步改写引用。

每张 prompt.json 里列出的输出 PNG：
  1. cwebp -near_lossless 60 编码成同名 .webp
  2. 解码回来逐像素核对：尺寸一致、透明通道一致、不透明像素每通道最多差 MAX_DIFF
     核对不过 → 退回无损 WebP 并要求像素完全一致；还不过或没变小 → 保留 PNG
  3. 改写 prompt.json 的 results[].files，和 eval/scores.json 里「turn/文件名」的键

默认不删 PNG。浏览器里确认没问题后，加 --prune 删掉已经被 .webp 替代的 PNG。
改写前会把 prompt.json / scores.json 备份成 .pre-webp.bak（已存在就不覆盖）。

依赖：cwebp（homebrew webp），Python 包 pillow、numpy。
用法：
  python scripts/compress-outputs.py --dry-run ~/Desktop/polyimage   # 只抽样估算
  python scripts/compress-outputs.py ~/Desktop/polyimage             # 转换（保留 PNG）
  python scripts/compress-outputs.py --prune ~/Desktop/polyimage     # 确认后删 PNG
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

NEAR_LOSSLESS = "60"
MAX_DIFF = 4  # 不透明像素每通道允许的最大差值（0-255），实测一般是 2
BACKUP_SUFFIX = ".pre-webp.bak"


def rgba(path):
    with Image.open(path) as im:
        im.load()
        return np.asarray(im.convert("RGBA")).astype(np.int16)


def matches(src, out, max_diff):
    a, b = rgba(src), rgba(out)
    if a.shape != b.shape:
        return False
    if not np.array_equal(a[..., 3], b[..., 3]):
        return False
    # 完全透明的像素颜色看不见，编码器可以随便改，不计入。
    visible = a[..., 3] > 0
    if not visible.any():
        return True
    diff = np.abs(a[..., :3] - b[..., :3])[visible]
    return int(diff.max()) <= max_diff


def encode(src, out, mode):
    args = ["cwebp", "-quiet", "-z", "6", "-metadata", "icc"]
    if mode == "near":
        args += ["-near_lossless", NEAR_LOSSLESS]
    else:
        args += ["-lossless", "-exact"]
    subprocess.run(args + [src, "-o", out], check=True, capture_output=True)


def convert_one(src):
    """返回 (src, webp路径或None, 模式, 原大小, 新大小)。"""
    dst = src[:-4] + ".webp"
    size = os.path.getsize(src)
    if os.path.exists(dst):
        # 之前跑过：只要还能对上就直接用。
        try:
            if matches(src, dst, MAX_DIFF):
                return src, dst, "existing", size, os.path.getsize(dst)
        except Exception:
            pass
    fd, tmp = tempfile.mkstemp(suffix=".webp", dir=os.path.dirname(src))
    os.close(fd)
    try:
        for mode, tol in (("near", MAX_DIFF), ("lossless", 0)):
            try:
                encode(src, tmp, mode)
                new = os.path.getsize(tmp)
                if new < size and matches(src, tmp, tol):
                    os.replace(tmp, dst)
                    return src, dst, mode, size, new
            except Exception:
                continue
        return src, None, "kept", size, size
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def backup(path):
    bak = path + BACKUP_SUFFIX
    if not os.path.exists(bak):
        shutil.copy2(path, bak)


def write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def task_folders(root):
    found = set()
    for p in glob.glob(os.path.join(root, "**", "turn-*", "prompt.json"), recursive=True):
        found.add(os.path.dirname(os.path.dirname(p)))
    return sorted(found)


def collect(task):
    """这个任务文件夹里 prompt.json 列出、且还是 PNG 的输出图。"""
    pngs = []
    for p in sorted(glob.glob(os.path.join(task, "turn-*", "prompt.json"))):
        try:
            meta = json.load(open(p, encoding="utf-8"))
        except Exception:
            continue
        for r in meta.get("results") or []:
            for f in r.get("files") or []:
                if isinstance(f, str) and f.lower().endswith(".png"):
                    fp = os.path.join(os.path.dirname(p), f)
                    if os.path.exists(fp):
                        pngs.append(fp)
    return pngs


def rewrite_refs(task, renamed):
    """renamed: {turn目录名/旧文件名: 新文件名}。改 prompt.json 和 scores.json。"""
    by_turn = {}
    for key, new in renamed.items():
        turn, old = key.split("/", 1)
        by_turn.setdefault(turn, {})[old] = new
    for turn, mapping in by_turn.items():
        p = os.path.join(task, turn, "prompt.json")
        meta = json.load(open(p, encoding="utf-8"))
        changed = False
        for r in meta.get("results") or []:
            files = r.get("files") or []
            for i, f in enumerate(files):
                if f in mapping:
                    files[i] = mapping[f]
                    changed = True
        if changed:
            backup(p)
            write_json(p, meta)
    scores_path = os.path.join(task, "eval", "scores.json")
    moved = 0
    if os.path.exists(scores_path):
        data = json.load(open(scores_path, encoding="utf-8"))
        entries = data.get("entries") or {}
        nxt = {}
        for k, v in entries.items():
            nk = renamed.get(k)
            if nk:
                nk = k.rsplit("/", 1)[0] + "/" + nk
                moved += 1
            nxt[nk or k] = v
        if moved:
            backup(scores_path)
            data["entries"] = nxt
            write_json(scores_path, data)
    return moved


def prune(task):
    """删已被 .webp 替代的 PNG：prompt.json 已指向 .webp 且 .webp 存在。"""
    removed = freed = 0
    for p in glob.glob(os.path.join(task, "turn-*", "prompt.json")):
        t = os.path.dirname(p)
        meta = json.load(open(p, encoding="utf-8"))
        listed = {f for r in meta.get("results") or [] for f in r.get("files") or []}
        for f in listed:
            if not f.lower().endswith(".webp"):
                continue
            png = os.path.join(t, f[:-5] + ".png")
            if os.path.exists(png) and os.path.exists(os.path.join(t, f)) and (f[:-5] + ".png") not in listed:
                freed += os.path.getsize(png)
                os.remove(png)
                removed += 1
    return removed, freed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("roots", nargs="+")
    ap.add_argument("--dry-run", action="store_true", help="每个任务文件夹抽样 3 张估算，不改任何文件")
    ap.add_argument("--prune", action="store_true", help="删除已被 WebP 替代的 PNG")
    ap.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 4) - 1))
    args = ap.parse_args()
    if not shutil.which("cwebp"):
        sys.exit("找不到 cwebp（brew install webp）")

    gb = lambda n: f"{n / 1073741824:.2f} GB"
    tot_src = tot_new = 0
    tot_modes = {}
    for root in args.roots:
        root = os.path.abspath(os.path.expanduser(root))
        for task in task_folders(root):
            label = os.path.relpath(task, os.path.dirname(root))
            if args.prune:
                n, freed = prune(task)
                tot_src += freed
                print(f"{label}: 删 PNG {n} 张，释放 {gb(freed)}", flush=True)
                continue
            pngs = collect(task)
            if not pngs:
                continue
            if args.dry_run:
                pngs = pngs[:: max(1, len(pngs) // 3)][:3]
            renamed = {}
            src_b = new_b = 0
            modes = {}
            with ProcessPoolExecutor(max_workers=args.jobs) as pool:
                for src, dst, mode, a, b in pool.map(convert_one, pngs, chunksize=4):
                    modes[mode] = modes.get(mode, 0) + 1
                    src_b += a
                    new_b += b
                    if dst and not args.dry_run:
                        key = os.path.relpath(src, task).replace(os.sep, "/")
                        renamed[key] = os.path.basename(dst)
                    if dst and args.dry_run:
                        os.remove(dst)
            moved = 0 if args.dry_run else rewrite_refs(task, renamed)
            tot_src += src_b
            tot_new += new_b
            for k, v in modes.items():
                tot_modes[k] = tot_modes.get(k, 0) + v
            print(
                f"{label}: {len(pngs)} 张  {gb(src_b)} → {gb(new_b)} ({new_b / max(src_b, 1):.0%})"
                f"  {modes}  分数键改写 {moved}",
                flush=True,
            )
    if args.prune:
        print(f"\n合计释放 {gb(tot_src)}")
        return
    print(f"\n{'[dry-run 抽样] ' if args.dry_run else ''}合计 {gb(tot_src)} → {gb(tot_new)}"
          f" ({tot_new / max(tot_src, 1):.0%})  {tot_modes}")
    if not args.dry_run:
        print("PNG 原图都还在。浏览器里确认后，加 --prune 删除。")


if __name__ == "__main__":
    main()
