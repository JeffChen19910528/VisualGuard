// Fails when a Chinese user-facing string has no English translation. Run after `npm ci` in src/frontend (it borrows its TypeScript).
// Usage: node tests/i18n/check.mjs [--missing]   (--missing prints the untranslated keys as JSON)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '..');
const ts = createRequire(path.join(root, 'src', 'frontend', 'package.json'))('typescript');
const CJK = /[\u3400-\u9fff]/;
const read = file => readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const files = (dir, pattern) => readdirSync(path.join(root, dir), { recursive: true }).map(String)
  .filter(f => pattern.test(f) && !/(^|[\\/])(bin|obj|Migrations|Localization|i18n)([\\/]|$)|\.test\.|(^|[\\/])(i18n|en)\.ts$/.test(f)).map(f => path.join(root, dir, f));

const problems = [];

/** Chinese strings of a TypeScript file, with interpolations written as {0}, {1}…; `inT` marks t() keys. */
function typescript(file) {
  const found = [];
  const visit = node => {
    let key;
    if (ts.isStringLiteralLike(node)) key = node.text;
    else if (ts.isTemplateExpression(node)) key = node.templateSpans.reduce((text, span, i) => `${text}{${i}}${span.literal.text}`, node.head.text);
    else if (ts.isJsxText(node)) key = node.text.trim();
    const inT = !!node.parent && ts.isCallExpression(node.parent) && node.parent.expression.getText() === 't' && node.parent.arguments[0] === node;
    if (key !== undefined && (CJK.test(key) || inT)) found.push({ key, inT, file });
    if ((ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node)) && node.name.getText() === 't' && file.includes('frontend'))
      problems.push(`frontend: a variable named "t" hides the translate function (${path.relative(root, file)})`);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return found;
}

/** Chinese strings of a C# file; interpolations become {0}, {1}… and their own strings are collected too. */
function csharp(file) {
  const source = read(file), found = [];
  let i = 0;
  const string = (interpolated, verbatim) => {
    let text = '', holes = 0;
    for (i++; i < source.length; i++) {
      const c = source[i];
      if (c === '"') { if (verbatim && source[i + 1] === '"') { text += '"'; i++; continue; } break; }
      if (c === '\\' && !verbatim) { const next = source[++i]; text += next === 'n' ? '\n' : next === 't' ? '\t' : next; continue; }
      if (interpolated && (c === '{' || c === '}') && source[i + 1] === c) { text += c; i++; continue; }
      if (interpolated && c === '{') { i++; code(true); text += `{${holes++}}`; continue; }
      text += c;
    }
    if (CJK.test(text)) found.push({ key: text, file });
  };
  // Scans code; inside an interpolation hole it stops at the closing brace.
  const code = hole => {
    for (let depth = 0; i < source.length; i++) {
      const c = source[i];
      if (c === '/' && source[i + 1] === '/') { while (i < source.length && source[i] !== '\n') i++; }
      else if (c === '/' && source[i + 1] === '*') i = source.indexOf('*/', i) + 1;
      else if (c === "'") { for (i++; source[i] !== "'"; i++) if (source[i] === '\\') i++; }
      else if (source.startsWith('"""', i)) i = source.indexOf('"""', i + 3) + 2; // raw strings here are regular expressions
      else if (c === '"') { const before = source.slice(Math.max(0, i - 2), i); string(before.includes('$'), before.includes('@')); }
      else if (c === '{') depth++;
      else if (c === '}') { if (hole && depth === 0) return; depth--; }
    }
  };
  code(false);
  return found;
}

const holes = text => [...new Set(text.match(/\{\d+\}/g) ?? [])].sort().join();
const missing = new Set();
function check(name, strings, catalog) {
  for (const { key, file } of strings) {
    if (!(key in catalog)) { missing.add(key); problems.push(`${name}: no English for ${JSON.stringify(key)} (${path.relative(root, file)})`); }
  }
  for (const [key, value] of Object.entries(catalog)) {
    if (CJK.test(value)) problems.push(`${name}: Chinese left in the English for ${JSON.stringify(key)}`);
    if (holes(key) !== holes(value)) problems.push(`${name}: placeholders differ for ${JSON.stringify(key)}`);
  }
}
const json = file => existsSync(file) ? JSON.parse(read(file)) : {};

// The language picker shows each language's own name in both languages.
const frontend = files('src/frontend/src', /\.tsx?$/).flatMap(typescript).filter(s => !['繁體中文', 'Language / 語言'].includes(s.key));
for (const s of frontend.filter(s => !s.inT)) problems.push(`frontend: not wrapped in t(): ${JSON.stringify(s.key)} (${path.relative(root, s.file)})`);
check('frontend', frontend.filter(s => s.inT && CJK.test(s.key)), json(path.join(root, 'src/frontend/src/i18n/en.json')));

const backend = [
  ...files('src/backend/VisualGuard.Api', /\.cs$/).flatMap(csharp),
  ...files('src/worker/src', /\.ts$/).flatMap(typescript),
  ...JSON.parse(read(path.join(root, 'src/backend/VisualGuard.Api/Rules/rules.json')))
    .flatMap(rule => Object.values(rule).filter(v => typeof v === 'string' && CJK.test(v)).map(key => ({ key, file: path.join(root, 'src/backend/VisualGuard.Api/Rules/rules.json') }))),
];
check('backend', backend, json(path.join(root, 'src/backend/VisualGuard.Api/Localization/en.json')));

if (process.argv.includes('--missing')) console.log(JSON.stringify([...missing], null, 0));
else console.log(problems.length ? `${problems.join('\n')}\n${problems.length} problem(s)` : 'All user-facing strings have English translations.');
process.exit(problems.length ? 1 : 0);
