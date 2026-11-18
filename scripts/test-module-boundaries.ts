import assert from 'node:assert/strict';
import { checkModuleBoundaries } from './check-module-boundaries.mjs';
assert.deepEqual(checkModuleBoundaries(), []);
assert.ok(checkModuleBoundaries({'nsh/lib/resume-template.ts': "import { useResumeStore } from '../stores/resume-store';"}).some(s => s.includes('不得依赖')));
assert.ok(checkModuleBoundaries({'nsh/lib/resume-template.ts': "import { invoke } from './native';"}).some(s => s.includes('不得依赖')));
assert.deepEqual(checkModuleBoundaries({'nsh/lib/resume-template.ts': "import type { Resume } from '../types/resume';"}), []);
console.log('PASS 新模块规则依赖守卫与负例');
