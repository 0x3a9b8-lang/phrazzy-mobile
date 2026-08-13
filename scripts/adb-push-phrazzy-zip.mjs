#!/usr/bin/env node
/**
 * Push a deck ZIP from your machine to Android .../Download/PhrazzyImports/
 * (folder the app uses when linked via SAF).
 *
 * Usage:
 *   yarn push -- "наречия 165.zip"
 *   PHRAZZY_PUSH_SOURCE_DIR=/other/dir yarn push -- my.zip
 *
 * Env:
 *   PHRAZZY_PUSH_SOURCE_DIR — folder with ZIPs (default: ~/Documents/private/greekTatiana)
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEVICE_DIR = '/sdcard/Download/PhrazzyImports/';
const defaultSourceDir = path.join(os.homedir(), 'Documents', 'private', 'greekTatiana');
const sourceDir = process.env.PHRAZZY_PUSH_SOURCE_DIR
  ? path.resolve(process.env.PHRAZZY_PUSH_SOURCE_DIR)
  : defaultSourceDir;

const names = process.argv.slice(2);
if (names.length === 0) {
  console.error('Usage: yarn push -- <zip-file> [more.zip ...]');
  console.error('Example: yarn push -- "наречия 165.zip"');
  console.error(`Default source dir: ${sourceDir}`);
  console.error('Override: PHRAZZY_PUSH_SOURCE_DIR=/path/to/folder');
  process.exit(1);
}

function resolveSource(name) {
  const abs = path.isAbsolute(name) ? name : path.resolve(process.cwd(), name);
  if (fs.existsSync(abs)) {
    return abs;
  }
  const underDefault = path.join(sourceDir, name);
  if (fs.existsSync(underDefault)) {
    return underDefault;
  }
  console.error(`Not found: ${name}`);
  console.error(`  tried: ${abs}`);
  console.error(`  tried: ${underDefault}`);
  process.exit(1);
}

for (const name of names) {
  const src = resolveSource(name);
  console.log(`adb push "${src}" ${DEVICE_DIR}`);
  const r = spawnSync('adb', ['push', src, DEVICE_DIR], { stdio: 'inherit' });
  if (r.status !== 0) {
    process.exit(r.status ?? 1);
  }
}
