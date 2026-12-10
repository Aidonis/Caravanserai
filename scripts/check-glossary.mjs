#!/usr/bin/env node
/**
 * Guard the UI vocabulary against GLOSSARY.md: read every _Avoid_ phrase that
 * is high-signal enough to be unambiguous (multi-word phrases, plus a short
 * list of distinctive single words), then scan rendered copy for it.
 *
 * String literals are parsed with the TypeScript AST so comments and import
 * paths never trigger false positives. A trailing `// glossary-ok` on a line
 * (or `<!-- glossary-ok -->` in HTML) opts that line out.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const ROOT = process.cwd();
const GLOSSARY_PATH = join(ROOT, "GLOSSARY.md");
const COPY_ROOTS = [join(ROOT, "src", "client"), join(ROOT, "src", "shared")];
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".html"]);

/** Distinctive single words safe to match without drowning in false positives. */
const HIGH_SIGNAL_SINGLE_WORDS = new Set(["pomodoro", "upvote", "afk", "dnd"]);

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function loadBannedPhrases() {
  const glossary = readFileSync(GLOSSARY_PATH, "utf8");
  const phrases = new Set();

  for (const line of glossary.split(/\r?\n/)) {
    const match = line.match(/^_Avoid_:\s*(.+)$/i);
    if (!match) continue;
    for (const raw of match[1].split(",")) {
      const phrase = raw.trim();
      if (!phrase) continue;
      const isMultiWord = /\s/.test(phrase);
      if (isMultiWord || HIGH_SIGNAL_SINGLE_WORDS.has(phrase.toLowerCase())) {
        phrases.add(phrase);
      }
    }
  }

  if (phrases.size === 0) {
    throw new Error('No _Avoid_ phrases found in GLOSSARY.md. Expected lines like "_Avoid_: word, phrase".');
  }

  return [...phrases].map((phrase) => ({
    phrase,
    pattern: new RegExp(`\\b${escapeRegExp(phrase).replace(/\s+/g, "\\s+")}\\b`, "i"),
  }));
}

function collectFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath));
    } else if (SOURCE_EXTENSIONS.has(entry.name.slice(entry.name.lastIndexOf(".")))) {
      files.push(fullPath);
    }
  }
  return files;
}

function lineAt(source, index) {
  let line = 1;
  for (let cursor = 0; cursor < index && cursor < source.length; cursor += 1) {
    if (source[cursor] === "\n") line += 1;
  }
  return line;
}

function isSuppressed(source, index) {
  const lineStart = source.lastIndexOf("\n", index) + 1;
  const lineEnd = source.indexOf("\n", index);
  const line = source.slice(lineStart, lineEnd === -1 ? source.length : lineEnd);
  return /\/\/\s*glossary-ok|<!--\s*glossary-ok\s*-->/.test(line);
}

function checkCopy(displayPath, source, start, text, bannedPhrases, violations) {
  if (isSuppressed(source, start)) return;
  for (const { phrase, pattern } of bannedPhrases) {
    if (pattern.test(text)) {
      violations.push({
        file: displayPath,
        line: lineAt(source, start),
        phrase,
        text: text.replace(/\s+/g, " ").trim(),
      });
    }
  }
}

function checkTypeScript(file, source, bannedPhrases, violations) {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const displayPath = relative(ROOT, file).replaceAll("\\", "/");

  function visit(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      checkCopy(displayPath, source, node.getStart(sourceFile), node.text, bannedPhrases, violations);
    } else if (ts.isTemplateExpression(node)) {
      checkCopy(displayPath, source, node.head.getStart(sourceFile), node.head.text, bannedPhrases, violations);
      for (const span of node.templateSpans) {
        checkCopy(displayPath, source, span.literal.getStart(sourceFile), span.literal.text, bannedPhrases, violations);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

function checkHtml(file, source, bannedPhrases, violations) {
  const displayPath = relative(ROOT, file).replaceAll("\\", "/");
  const lines = source.split(/\r?\n/);
  // Blank comments without moving line 1, so reported line numbers stay true.
  const withoutComments = source.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, " "));
  const copyLines = withoutComments.split(/\r?\n/);

  lines.forEach((line, index) => {
    if (/\/\/\s*glossary-ok|<!--\s*glossary-ok\s*-->/.test(line)) {
      return;
    }
    const copyLine = copyLines[index] ?? "";
    for (const { phrase, pattern } of bannedPhrases) {
      if (pattern.test(copyLine)) {
        violations.push({ file: displayPath, line: index + 1, phrase, text: copyLine.trim() });
      }
    }
  });
}

function main() {
  const bannedPhrases = loadBannedPhrases();
  const violations = [];
  const files = COPY_ROOTS.flatMap((root) => collectFiles(root));

  for (const file of files) {
    const source = readFileSync(file, "utf8");
    if (file.endsWith(".html")) {
      checkHtml(file, source, bannedPhrases, violations);
    } else {
      checkTypeScript(file, source, bannedPhrases, violations);
    }
  }

  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(
        `${violation.file}:${violation.line} banned "${violation.phrase}" in UI copy: "${violation.text}"`,
      );
    }
    console.error(`\ncheck-glossary: ${violations.length} violation(s) across ${files.length} file(s).`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `check-glossary: ${files.length} file(s) checked against ${bannedPhrases.length} GLOSSARY.md _Avoid_ phrases.`,
  );
}

main();
