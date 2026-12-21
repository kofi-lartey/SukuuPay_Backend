#!/usr/bin/env node
/**
 * Guard: no controller/route/middleware may answer a request with a raw
 * `message: <err>.message`. A 5xx message is whatever the driver, SDK or
 * service threw and can carry connection strings, query text and file paths.
 * Use `resolveErrorMessage(err)` (from middleware/errorHandler.js) instead,
 * which passes a 4xx message through and substitutes a generic sentence for a
 * 5xx while logging the full error server-side.
 *
 * Only `controllers/`, `routes/` and `middleware/` are scanned — service-layer
 * objects legitimately carry a `message` field (e.g. `data.message`), and a
 * caught domain error is named `error`/`err`/`e`/`ex`/`caught`, not `result`.
 *
 * A small allowlist covers the deliberate exceptions:
 *   - middleware/errorHandler.js — the rule itself (4xx pass-through).
 *   - utils/ApiError.js — a comment describing the old pattern.
 *   - controllers/googleAuth.controller.js — the `instanceof ApiError` branch,
 *     whose message is user-facing by construction.
 *   - controllers/payment.controller.js — the Moolre webhook 502, a
 *     machine-facing response, not a user surface.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(fileURLToPath(import.meta.url), '..', '..', 'src');
const SCAN_DIRS = ['controllers', 'routes', 'middleware'];
const ALLOWLIST = new Set([
  'middleware/errorHandler.js',
  'utils/ApiError.js',
  'controllers/googleAuth.controller.js',
  'controllers/payment.controller.js',
]);

const PATTERN = /message:\s*(?:error|err|e|ex|caught|exception)\.message\b/;

const walk = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

const violations = [];
for (const sub of SCAN_DIRS) {
  const base = join(SRC, sub);
  let files;
  try {
    files = walk(base);
  } catch {
    continue;
  }
  for (const file of files) {
    if (!file.endsWith('.js')) continue;
    const rel = relative(SRC, file).replace(/\\/g, '/');
    if (ALLOWLIST.has(rel)) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (PATTERN.test(line)) violations.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
}

if (violations.length) {
  console.error(
    'Raw error-message leak detected. Use resolveErrorMessage(err) instead of `message: err.message`:'
  );
  for (const v of violations) console.error('  ' + v);
  process.exit(1);
}

console.log('No raw error-message leaks found.');