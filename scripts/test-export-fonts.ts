import assert from 'node:assert/strict';
import { bundledFamiliesFor, resolveAvailableFont } from '../nsh/lib/export-fonts';

async function main() {
  const stack = "'Microsoft YaHei', 'PingFang SC', 'Reseumer Hei'";
  assert.equal(await resolveAvailableFont(stack, '微软雅黑', async name => name === 'PingFang SC'), 'PingFang SC');
  assert.equal(await resolveAvailableFont(stack, '微软雅黑', async () => false), 'Noto Sans SC');
  assert.equal(await resolveAvailableFont(stack, '微软雅黑', async () => true), 'Microsoft YaHei');
  assert.equal(await resolveAvailableFont("'Reseumer Song', 'SimSun'", '宋体', async () => true), 'Noto Serif CJK SC');

  // 纸面要装入的内置字体：主题选了内置字体，或它前面的系统字体都没装；内联指定的字体同样算。
  const resume = (fontScheme: string, text = '') => ({ themeConfig: { fontScheme }, sections: [{ content: { text } }] }) as never;
  const none = async () => false;
  const all = async () => true;
  assert.deepEqual(await bundledFamiliesFor(resume('sourcehan-sans'), all), ['Reseumer Hei']);
  assert.deepEqual(await bundledFamiliesFor(resume('yahei'), all), []);
  assert.deepEqual(await bundledFamiliesFor(resume('yahei'), none), ['Reseumer Hei']);
  assert.deepEqual(await bundledFamiliesFor(resume('yahei', '{{font=sourcehan-serif}}标题{{/font}} {{font=kaiti}}正文{{/font}}'), all), ['Reseumer Song']);
  assert.deepEqual(await bundledFamiliesFor(resume('songti', '{{font=kaiti}}正文{{/font}}'), none), ['Reseumer Song', 'Reseumer Kai']);
  assert.deepEqual(await bundledFamiliesFor(resume('yahei', '{{font=arial}}Latin{{/font}}'), all), []);
  console.log('导出字体：保留已安装的首选字体，并匹配预览的实际回退字体；纸面按需装入内置字体');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
