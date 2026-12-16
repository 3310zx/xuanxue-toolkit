#!/usr/bin/env python3
"""L0 公共层完整性校验（vendored 分发方式的防漂移闸门）。

背景：design-system.css 以「副本 + 哈希校验」方式分发到各站，不走 CDN、不走 submodule。
本脚本守住三件事，任何一项不通过都以非 0 退出，便于后续接入 CI 或本地 hooks。

  1. 哈希一致：assets/css/design-system.css 的 sha256 必须等于
     tests/design-system.sha256 中记录的基准值。公共层升级时应同步更新基准值，
     不允许「先改了文件忘了改基准」。
  2. 引入完整：站内每个 HTML 页都必须引用 design-system.css，且必须排在
     本站 L1 品牌层 tokens.css 之前（公共层先、品牌层后是硬约束）。
  3. 分层不越界：tokens.css 不得重新定义 L0 专属变量（公共层独有的变量名），
     避免同一变量出现两个来源。

用法：
    python3 tests/verify_design_system.py            # 校验
    python3 tests/verify_design_system.py --update   # 升级公共层后刷新基准哈希
"""

import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSS_DIR = ROOT / "assets" / "css"
DS_FILE = CSS_DIR / "design-system.css"
TOKENS_FILE = CSS_DIR / "tokens.css"
BASE_HASH_FILE = ROOT / "tests" / "design-system.sha256"

# 与 L1 品牌层职责无关、必须由公共层唯一提供的变量（分层越界检查用）
L0_ONLY = [
    "--font-sans", "--font-serif", "--font-mono",
    "--text-scale", "--text-md",
    "--space-1", "--space-2", "--space-3", "--space-4",
    "--space-5", "--space-6", "--space-7",
    "--wrap", "--gutter", "--hit-min", "--bar-h",
    "--dur-fast", "--dur-base", "--dur-slow",
    "--ease-standard", "--ease-decel", "--ease-accel",
    "--shadow-3", "--shadow-4",
    "--color-press", "--color-divider",
    "--color-text", "--color-text-secondary", "--color-text-faint",
    "--leading-base",
]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def declared_vars(path: Path):
    text = re.sub(r"/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S)
    return set(re.findall(r"(--[A-Za-z0-9_-]+)\s*:", text))


def check_hash(update: bool):
    if not DS_FILE.exists():
        return False, f"缺少公共层文件 {DS_FILE.relative_to(ROOT)}"
    actual = sha256(DS_FILE)

    if update:
        BASE_HASH_FILE.write_text(f"{actual}  design-system.css\n", encoding="utf-8")
        return True, f"基准哈希已刷新: {actual}"

    if not BASE_HASH_FILE.exists():
        return False, "缺少基准哈希文件 tests/design-system.sha256（首次使用请加 --update）"

    expected = BASE_HASH_FILE.read_text(encoding="utf-8").split()[0].strip()
    if actual != expected:
        return False, (
            "公共层哈希不匹配，副本已漂移\n"
            f"    基准: {expected}\n"
            f"    实际: {actual}\n"
            "    确认是有意升级后，执行 --update 刷新基准并同步其余各站副本。"
        )
    return True, f"哈希一致: {actual[:16]}…"


def check_links():
    link_re = re.compile(r"<link[^>]*href=\"([^\"]+\.css[^\"]*)\"", re.I)
    problems, pages = [], 0

    for page in sorted(ROOT.rglob("*.html")):
        if "assets" in page.relative_to(ROOT).parts:
            continue
        pages += 1
        html = page.read_text(encoding="utf-8")
        hrefs = link_re.findall(html)

        ds_idx = next((i for i, h in enumerate(hrefs) if "design-system.css" in h), None)
        tk_idx = next((i for i, h in enumerate(hrefs) if re.search(r"(^|/)tokens\.css", h)
                       and "wuxing" not in h), None)

        if ds_idx is None:
            problems.append(f"{page.relative_to(ROOT)} 未引用 design-system.css")
            continue
        if tk_idx is not None and ds_idx > tk_idx:
            problems.append(f"{page.relative_to(ROOT)} 引入顺序错误：design-system.css 必须在 tokens.css 之前")
        if "[object Object]" in html:
            problems.append(f"{page.relative_to(ROOT)} 存在占位串 [object Object]")

    if problems:
        return False, "\n    ".join(["引入检查未通过:"] + problems)
    return True, f"{pages} 个页面引入完整、顺序正确"


def check_layering():
    if not TOKENS_FILE.exists():
        return False, "缺少 L1 品牌层 assets/css/tokens.css"
    leaked = sorted(declared_vars(TOKENS_FILE) & set(L0_ONLY))
    if leaked:
        return False, "tokens.css 重新定义了 L0 专属变量（应删除，由公共层提供）: " + ", ".join(leaked)
    return True, "L1 未越界声明 L0 专属变量"


def main():
    update = "--update" in sys.argv
    checks = [
        ("哈希一致", lambda: check_hash(update)),
        ("引入完整", check_links),
        ("分层不越界", check_layering),
    ]
    ok_all = True
    print("L0 公共层校验  " + str(ROOT))
    print("-" * 68)
    for name, fn in checks:
        ok, msg = fn()
        ok_all = ok_all and ok
        print(f"[{'PASS' if ok else 'FAIL'}] {name}: {msg}")
    print("-" * 68)
    print("结论:", "全部通过" if ok_all else "存在未通过项")
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
