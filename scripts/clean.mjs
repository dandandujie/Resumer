import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--dry-run')) {
  throw new Error('用法：pnpm run clean [--dry-run]');
}
const dryRun = args.includes('--dry-run');
const candidates = [
  'target',
  'nsh/target',
  'crates/resumer-core/target',
  'dist',
  'nsh/.nsh/rust',
  'nsh/.nsh/out',
  'nsh/.nsh/test',
  '.playwright-cli',
  'tsconfig.tsbuildinfo',
  '.DS_Store',
  'docs/.DS_Store',
];
const tracked = execFileSync('git', ['ls-files', '--cached', '-z'], { cwd: root })
  .toString().split('\0').filter(Boolean);
const targets = candidates.filter((path) => existsSync(join(root, path)));

// 先核对全部目标，避免发现不安全路径前已经清理了一部分。
for (const path of targets) {
  if (tracked.some((file) => file === path || file.startsWith(`${path}/`))) {
    throw new Error(`拒绝清理受 Git 管理的路径：${path}`);
  }
  execFileSync('git', ['check-ignore', '-q', '--', path], { cwd: root });
  let current = root;
  for (const part of path.split('/')) {
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) {
      throw new Error(`拒绝清理符号链接路径：${path}`);
    }
  }
}

for (const path of targets) {
  console.log(`${dryRun ? '将清理' : '清理'} ${path}`);
  if (!dryRun) rmSync(join(root, path), { recursive: true, force: true });
}
console.log(targets.length ? `共 ${targets.length} 项。` : '没有需要清理的构建产物。');
