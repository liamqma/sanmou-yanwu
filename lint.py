#!/usr/bin/env python3
from __future__ import annotations

import ast
import io
import json
import re
import subprocess
import sys
import tokenize
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parent

MARKDOWN_BYTE_BUDGETS = {
    "AGENTS.md": 1600,
    "CLAUDE.md": 16,
    "DOMAIN.md": 4400,
    "README.md": 700,
    "sim/STATUS.md": 36000,
    "web/public/game-assets/README.md": 400,
}
WHOLE_FLOW_TESTS = (
    r"data/test_[a-z_]+\.py",
    r"sim/[a-z]+\.test\.mjs",
    r"mcp/[a-z]+\.test\.mjs",
    r"web/tests/[A-Za-z]+\.spec\.js",
    r"web/tests-production/[A-Za-z]+\.spec\.js",
    r"web/functions/api/[a-z/]+\.test\.js",
)
AGREEMENT_TESTS = {
    "web/src/gameAssetsManifest.test.ts",
    "web/src/services/__tests__/lineupParity.test.ts",
    "web/src/services/__tests__/publishedTelemetry.test.ts",
}
ALLOWED_FAKES = {
    "data/test_telemetry_incremental_state.py": {
        "telemetry_incremental_state.ADDITIVE_CATALOG_VERSION_MIGRATIONS",
    },
    "data/test_telemetry_retention.py": {
        "telemetry_retention.subprocess.run",
        "telemetry_retention.execute_retention_query",
    },
    "data/test_yanwu_corpus.py": {
        "data.yanwu_corpus.urllib.request.urlopen",
    },
}
REGISTRY_FILES = ("web/pnpm-lock.yaml", "web/.npmrc", "web/pnpm-workspace.yaml", "uv.lock", "uv.toml", "pyproject.toml")
REGISTRY_HOSTS = {"registry.npmjs.org", "pypi.org", "files.pythonhosted.org"}
REGISTRY_PINS = {
    "web/.npmrc": "registry=https://registry.npmjs.org/",
    "uv.toml": 'url = "https://pypi.org/simple"',
    "pyproject.toml": 'url = "https://pypi.org/simple"',
}
DATABASE = "web/public/game-data/database.json"
MAKEFILE = "Makefile"
PULL_REQUEST_WORKFLOW = ".github/workflows/pull-request-checks.yml"
CHECK_TARGETS = ("lint", "check-web", "check-data", "check-sim", "check-mcp")
PACKAGE = "web/package.json"
PNPM_BUILTINS = {"install", "exec", "dlx"}
PATH_BASES = ("", "web", "data", "sim")

HASH_COMMENT_SUFFIXES = {".yml", ".yaml", ".toml"}
HASH_COMMENT_NAMES = {"Makefile", ".gitignore", ".npmrc", "_headers", "_redirects", "robots.txt"}
MARKUP_SUFFIXES = {".html", ".svg", ".md"}
TEST_NAME = re.compile(r"(^|/)(test_[^/]*\.py|[^/]*_test\.py|[^/]*\.(test|spec)\.[cm]?[jt]sx?)$|(^|/)__tests__/[^/]*\.[cm]?[jt]sx?$")
TOOL_COMMENT = re.compile(r"#\s*(noqa|pragma)\b")
LOCAL_PATH = re.compile(r"(?:/Users/|/home/|[A-Za-z]:\\Users\\)[A-Za-z0-9._-]+[/\\]")
URL_HOST = re.compile(r"https?://([^/\s\"'<>]+)")
WRANGLER_PIN = re.compile(r"wrangler@([0-9][0-9A-Za-z.-]*)")
MARKDOWN_LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)\)")
CODE_SPAN = re.compile(r"`([^`\n]+)`")
PATH_WORD = re.compile(r"^\.{0,2}/?[A-Za-z0-9_.@-]+(?:/[A-Za-z0-9_.@*-]+)*/?$")
MAKE_COMMAND = re.compile(r"(?:^|\s)make ([a-z][a-z0-9-]*)")
PNPM_COMMAND = re.compile(r"(?:^|\s)pnpm ([a-z][a-z0-9:-]*)")
MAKE_TARGET = re.compile(r"^([a-z][a-z0-9-]*):", re.MULTILINE)
FAKING = re.compile(r"(^|\.)patch(\.(object|dict|multiple))?$|^monkeypatch\.|(^|\.)(Mock|MagicMock|AsyncMock|PropertyMock|create_autospec|mock_open)$")
SKIPPING = {"skip", "skipif", "skipIf", "skipUnless", "skipTest", "xfail", "expectedFailure", "importorskip"}

COMMENT = "write no comments: keep only a shebang, a noqa or a pragma marker"
DOCSTRING = "write no docstrings: keep only a module docstring that argparse prints (description=__doc__)"
FAKE = "tests do not mock modules: {target} is not a fake this file may use (ALLOWED_FAKES in lint.py)"
SKIP = "tests are not skipped: fix the cause"
LOCAL = "the repository is public: no path from a local machine"
REGISTRY = "packages resolve from the public registries only, not {host}"
PIN = "this file must pin the public registry with: {pin}"
UNLISTED_MARKDOWN = (
    "Markdown holds rules (AGENTS.md) and facts the code cannot express (DOMAIN.md): "
    "a new file needs a budget in MARKDOWN_BYTE_BUDGETS in lint.py"
)
MISSING_MARKDOWN = "MARKDOWN_BYTE_BUDGETS in lint.py lists a file that is gone: remove its entry"
BUDGET = "{size} bytes is over this file's {budget}-byte budget: cut what the code or a check already states"
DEAD_PATH = "{word} does not exist"
DEAD_TARGET = "make {target} is not a Makefile target"
DEAD_SCRIPT = "pnpm {script} is not a script in web/package.json"
TEST_PLACE = (
    "tests are whole-flow only: browser flows go in web/tests, Function requests in web/functions, "
    "commands in data/test_*.py and sim/*.test.mjs, MCP requests in mcp/*.test.mjs; a check that two real halves agree "
    "is listed in "
    "AGREEMENT_TESTS in lint.py"
)
SECOND_DATABASE = f"{DATABASE} is the one database: no second copy"
STRAY_SQL = "raw telemetry rows are never committed: SQL files live in web/migrations only"
WRANGLER = "wrangler is pinned to one version everywhere: found {versions}"
MISSING_TARGET = "the Makefile needs a {target} target"
UNCHECKED = "make check must depend on {target}"
NOT_IN_CI = "the pull-request workflow must run make {target}"


def git_files(*flags: str) -> set[str]:
    listed = subprocess.run(["git", "ls-files", "-z", *flags], cwd=ROOT, check=True, capture_output=True)
    return {name for name in listed.stdout.decode("utf-8").split("\0") if name}


def repository_files() -> list[str]:
    return sorted(git_files("--cached", "--others", "--exclude-standard") - git_files("--deleted"))


def read_text(name: str) -> str | None:
    try:
        data = (ROOT / name).read_bytes()
    except OSError:
        print(f"{name}: unreadable, not checked", file=sys.stderr)
        return None
    if b"\0" in data[:8192]:
        return None
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return None


def dotted(node: ast.AST) -> str:
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return f"{dotted(node.value)}.{node.attr}"
    return ""


def python_findings(name: str, text: str) -> Iterator[tuple[int, str]]:
    for token in tokenize.generate_tokens(io.StringIO(text).readline):
        if token.type != tokenize.COMMENT:
            continue
        shebang = token.start == (1, 0) and token.string.startswith("#!")
        if not shebang and not TOOL_COMMENT.match(token.string):
            yield token.start[0], COMMENT
    tree = ast.parse(text)
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            printed = isinstance(node, ast.Module) and "description=__doc__" in text
            if ast.get_docstring(node, clean=False) is not None and not printed:
                yield node.body[0].lineno, DOCSTRING
        if isinstance(node, ast.Attribute) and node.attr in SKIPPING:
            yield node.lineno, SKIP
        if isinstance(node, ast.Call) and FAKING.search(dotted(node.func)):
            first = node.args[0] if node.args else None
            if isinstance(first, ast.Constant) and isinstance(first.value, str):
                target = first.value
            else:
                target = ast.get_source_segment(text, first) if first else dotted(node.func)
            if target not in ALLOWED_FAKES.get(name, set()):
                yield node.lineno, FAKE.format(target=target)


def line_comment_findings(name: str, text: str) -> Iterator[tuple[int, str]]:
    path = Path(name)
    if path.suffix in HASH_COMMENT_SUFFIXES or path.name in HASH_COMMENT_NAMES:
        marker = "#"
    elif path.suffix == ".sql":
        marker = "--"
    elif path.suffix in MARKUP_SUFFIXES:
        marker = None
    else:
        return
    for number, line in enumerate(text.splitlines(), 1):
        if marker and line.lstrip().startswith(marker) or not marker and "<!--" in line:
            yield number, COMMENT


def resolves(word: str, directory: Path) -> bool:
    prefix = word.split("*", 1)[0]
    if "*" in word:
        prefix = prefix.rsplit("/", 1)[0]
    candidates = [directory / prefix, *(ROOT / base / prefix for base in PATH_BASES)]
    return any(candidate.exists() for candidate in candidates)


def markdown_findings(name: str, text: str, targets: set[str], scripts: set[str]) -> Iterator[tuple[int, str]]:
    directory = (ROOT / name).parent
    for number, line in enumerate(text.splitlines(), 1):
        for link in MARKDOWN_LINK.findall(line):
            destination = link.split("#", 1)[0]
            if destination and "://" not in destination and not destination.startswith("mailto:"):
                if not (directory / destination).exists():
                    yield number, DEAD_PATH.format(word=destination)
        for span in CODE_SPAN.findall(line):
            for target in MAKE_COMMAND.findall(span):
                if target not in targets:
                    yield number, DEAD_TARGET.format(target=target)
            for script in PNPM_COMMAND.findall(span):
                if script not in scripts and script not in PNPM_BUILTINS:
                    yield number, DEAD_SCRIPT.format(script=script)
            for word in span.split():
                word = word.rstrip(":,;")
                if "/" in word.strip("/") and PATH_WORD.match(word) and not word.startswith("/"):
                    if not resolves(word, directory):
                        yield number, DEAD_PATH.format(word=word)


def repository_findings(files: list[str], texts: dict[str, str]) -> Iterator[tuple[str, int, str]]:
    markdown = {name for name in files if name.endswith(".md")}
    for name in sorted(markdown - MARKDOWN_BYTE_BUDGETS.keys()):
        yield name, 1, UNLISTED_MARKDOWN
    for name in sorted(MARKDOWN_BYTE_BUDGETS.keys() - markdown):
        yield name, 1, MISSING_MARKDOWN
    for name in sorted(markdown & MARKDOWN_BYTE_BUDGETS.keys()):
        size = (ROOT / name).stat().st_size
        if size > MARKDOWN_BYTE_BUDGETS[name]:
            yield name, 1, BUDGET.format(size=size, budget=MARKDOWN_BYTE_BUDGETS[name])

    for name in files:
        if TEST_NAME.search(name) and name not in AGREEMENT_TESTS:
            if not any(re.fullmatch(pattern, name) for pattern in WHOLE_FLOW_TESTS):
                yield name, 1, TEST_PLACE
        if name.endswith("/database.json") and name != DATABASE:
            yield name, 1, SECOND_DATABASE
        if name.endswith(".sql") and not name.startswith("web/migrations/"):
            yield name, 1, STRAY_SQL

    for name in REGISTRY_FILES:
        for number, line in enumerate(texts.get(name, "").splitlines(), 1):
            for host in URL_HOST.findall(line):
                if host not in REGISTRY_HOSTS:
                    yield name, number, REGISTRY.format(host=host)
    for name, pin in REGISTRY_PINS.items():
        if pin not in texts.get(name, ""):
            yield name, 1, PIN.format(pin=pin)

    versions = sorted({version for text in texts.values() for version in WRANGLER_PIN.findall(text)})
    if len(versions) > 1:
        yield PULL_REQUEST_WORKFLOW.replace("pull-request-checks", "update-telemetry-data"), 1, WRANGLER.format(
            versions=", ".join(versions)
        )

    makefile = texts.get(MAKEFILE, "")
    workflow = texts.get(PULL_REQUEST_WORKFLOW, "")
    targets = set(MAKE_TARGET.findall(makefile))
    check = re.search(r"^check:(.*)$", makefile, re.MULTILINE)
    for target in CHECK_TARGETS:
        if target not in targets:
            yield MAKEFILE, 1, MISSING_TARGET.format(target=target)
        if not check or target not in check.group(1).split():
            yield MAKEFILE, 1, UNCHECKED.format(target=target)
        if not re.search(rf"\bmake {re.escape(target)}\b", workflow):
            yield PULL_REQUEST_WORKFLOW, 1, NOT_IN_CI.format(target=target)


def main() -> int:
    files = repository_files()
    texts = {name: text for name in files if (text := read_text(name)) is not None}
    targets = set(MAKE_TARGET.findall(texts.get(MAKEFILE, "")))
    scripts = set(json.loads(texts.get(PACKAGE, "{}")).get("scripts", {}))
    findings: list[tuple[str, int, str]] = []
    for name, text in texts.items():
        if name.endswith(".py"):
            findings += ((name, *finding) for finding in python_findings(name, text))
        if name.endswith(".md"):
            findings += ((name, *finding) for finding in markdown_findings(name, text, targets, scripts))
        findings += ((name, *finding) for finding in line_comment_findings(name, text))
        findings += ((name, number, LOCAL) for number, line in enumerate(text.splitlines(), 1) if LOCAL_PATH.search(line))
    findings += repository_findings(files, texts)
    for name, number, message in sorted(findings):
        print(f"{name}:{number}: {message}", file=sys.stderr)
    if findings:
        print(f"\n{len(findings)} finding(s) against the repository rules", file=sys.stderr)
        return 1
    print(f"{len(files)} files follow the repository rules")
    return 0


if __name__ == "__main__":
    sys.exit(main())
