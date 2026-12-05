import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SOURCE_GLOBS = ['*.js', '*.jsx', '*.mjs', '*.cjs', '*.ts', '*.tsx'];
const CONDITIONAL_SKIPS = {
  'sim/smoke.test.mjs': 2,
};
const TEST_FUNCTIONS = new Set(['test', 'it', 'describe', 'suite']);
const SKIPPING = new Set(['skip', 'only', 'fixme', 'todo', 'fails', 'skipIf', 'runIf']);
const MODULE_MOCKS = /^(vi|jest|vitest)\.(mock|doMock|importMock|hoisted)$|^mock\.module$/;
const RULES = {
  comment: 'write no comments: keep only a shebang or a triple-slash type reference',
  mock: 'tests do not mock modules: drive the real flow',
  skip: 'tests are not skipped or focused: fix the cause',
  allowance: 'CONDITIONAL_SKIPS in web/scripts/lint.mjs allows more skips than this file has: lower it',
  parse: 'the file does not parse',
};

const sources = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...SOURCE_GLOBS],
  { cwd: ROOT, encoding: 'utf8' }
)
  .split('\0')
  .filter((file) => file && existsSync(path.join(ROOT, file)));

const dotted = (node) => {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'MemberExpression' && !node.computed) {
    const object = dotted(node.object);
    return object && `${object}.${node.property.name}`;
  }
  return null;
};

const walk = (node, visit) => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (typeof node.type === 'string') visit(node);
  for (const [key, child] of Object.entries(node)) {
    if (key !== 'type') walk(child, visit);
  }
};

const findings = [];

for (const file of sources) {
  const source = readFileSync(path.join(ROOT, file), 'utf8');
  const lineOf = (offset) => source.slice(0, offset).split('\n').length;
  const report = (offset, rule) => findings.push(`${file}:${lineOf(offset)}: ${RULES[rule]}`);
  const { program, comments, errors } = parseSync(file, source);

  if (errors.length > 0) {
    report(0, 'parse');
    continue;
  }

  for (const comment of comments) {
    const shebang = comment.start === 0 && program.hashbang;
    const typeReference = comment.type === 'Line' && /^\/\s*<reference\s/.test(comment.value);
    if (!shebang && !typeReference) report(comment.start, 'comment');
  }

  const skips = [];
  walk(program, (node) => {
    if (node.type !== 'CallExpression') return;
    const name = dotted(node.callee);
    if (!name) return;
    const [head, ...rest] = name.split('.');
    if (MODULE_MOCKS.test(name)) report(node.start, 'mock');
    if (!TEST_FUNCTIONS.has(head)) return;
    if (rest.some((part) => SKIPPING.has(part))) skips.push(node.start);
    for (const argument of node.arguments) {
      if (argument.type !== 'ObjectExpression') continue;
      for (const property of argument.properties) {
        if (SKIPPING.has(property.key?.name)) skips.push(property.start);
      }
    }
  });
  const allowed = CONDITIONAL_SKIPS[file] ?? 0;
  if (skips.length > allowed) {
    for (const offset of skips) report(offset, 'skip');
  }
  if (skips.length < allowed) report(0, 'allowance');
}

if (findings.length > 0) {
  console.error(findings.join('\n'));
  console.error(`\n${findings.length} finding(s) in JavaScript and TypeScript sources`);
  process.exit(1);
}
console.log(`${sources.length} JavaScript and TypeScript sources follow the repository rules`);
