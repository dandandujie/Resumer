import { Qr } from 'resumer/native';
import { buildThemeCss, resolveTheme } from '../theme-config';
import type { QrCodeItem, Resume, ResumeSection } from '../../types/resume';
import { classicTemplate } from './classic';
import { INSTALL_PAPER_FONT } from './font-receiver';
import { modernTemplate } from './modern';
import { isValidQrUrl, normalizeUrl } from './links';
import { el, esc, type PaperOptions } from './parts';
import { EXPORT_TAILWIND_CSS } from './tailwind-css';

/** 纸张内容的样式作用域；一页里只有一份简历，固定值即可。 */
const SCOPE_ID = 'resume';
/** 纸面二维码的边长（px）。 */
const QR_SIZE = 80;
/** 写入 DOCX 的二维码位图边长（px）。 */
const QR_IMAGE_SIZE = 320;

const qrItems = (sections: ResumeSection[]) =>
  sections
    .filter((section) => section.type === 'qr_codes' && section.visible !== false)
    .flatMap((section) => (section.content as { items?: QrCodeItem[] }).items || [])
    .filter((item) => isValidQrUrl(item.url));

/** 纸面用的二维码 SVG，按条目 id 索引。 */
export const qrSvgs = (sections: ResumeSection[]): Record<string, string> =>
  Object.fromEntries(qrItems(sections).map((item) => [item.id, Qr.svg(item.url, QR_SIZE)]));

/** DOCX 里嵌入的二维码 PNG（data URL），按条目 id 索引。 */
export const qrImages = (sections: ResumeSection[]): Record<string, string> =>
  Object.fromEntries(qrItems(sections).map((item) => [item.id, Qr.png(normalizeUrl(item.url), QR_IMAGE_SIZE)]));

/**
 * 一份简历的纸面 HTML：主题 CSS 加模板内容。编辑器预览与 HTML / PDF 导出都由它生成，
 * 区别只在 interactive（预览里可点选、可拖动）与 exportMode（导出用可嵌入字体栈）。
 */
export function renderPaper(resume: Resume, options: PaperOptions & { exportMode?: boolean } = {}): string {
  const theme = resolveTheme(resume.themeConfig);
  const themed = { ...resume, sections: resume.sections ?? [], themeConfig: theme } as Resume;
  const paper: PaperOptions = { interactive: options.interactive, qrSvgs: options.qrSvgs ?? qrSvgs(themed.sections) };
  const template = themed.template === 'modern' ? modernTemplate(themed, paper) : classicTemplate(themed, paper);
  return el(
    'div',
    {
      'data-theme-scope': SCOPE_ID,
      'data-avatar-style': theme.avatarStyle,
      // 文档是独立的浅色画布，不继承应用深色外观的文字与控件颜色。
      style: `color-scheme:only light;color:${theme.bodyColor};background-color:#fff`,
    },
    `<style>${buildThemeCss(`[data-theme-scope="${SCOPE_ID}"]`, theme, { export: options.exportMode })}</style>`,
    template,
  );
}

// A4 与零页边距：页边距由主题 CSS 画在纸内，纸张尺寸不声明时 Chrome 会按 Letter 打印。
const PDF_PAGE_CSS =
  '@page { size: A4; margin: 0; } html,body { background:white!important; padding:0!important; ' +
  'margin:0!important; display:block!important; } .resume-export { width:100%; } ' +
  '[data-section] { break-inside:auto!important; overflow:visible!important; } ' +
  '[data-section] .item { break-inside:avoid!important; } h2,h3 { break-after:avoid!important; } ' +
  'p { orphans:3; widows:3; }';

/** 头像形状的兜底规则：打印引擎偶尔丢掉内联的 border-radius。 */
export const AVATAR_CSS =
  '.resume-export .rounded-full { border-radius:9999px!important; }\n' +
  '.resume-export[data-avatar-style="oneInch"] img[class*="object-cover"] { border-radius:4px!important; aspect-ratio:5/7!important; height:auto!important; }\n' +
  '.resume-export[data-avatar-style="circle"] img[class*="object-cover"] { border-radius:9999px!important; aspect-ratio:1/1!important; }\n';

/** 可独立打开的完整 HTML 文档；forPdf 时附加分页规则。 */
export function generateHtml(resume: Resume, forPdf = false): string {
  const theme = resolveTheme(resume.themeConfig);
  return (
    `<!DOCTYPE html><html lang="${esc(resume.language || 'zh')}"><head><meta charset="UTF-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1.0">` +
    `<title>${esc(resume.title)}</title><style>${EXPORT_TAILWIND_CSS}</style><style>` +
    `body { margin:0; display:flex; justify-content:center; padding:40px 20px; background:#f4f4f5; min-height:100vh; }\n` +
    `@media print { body { padding:0!important; background:white!important; } }\n` +
    `.resume-export { width:210mm; max-width:100%; }\n` +
    `${forPdf ? PDF_PAGE_CSS : ''}\n${AVATAR_CSS}` +
    `</style></head><body><div class="resume-export" data-avatar-style="${esc(theme.avatarStyle)}">` +
    `${renderPaper(resume, { exportMode: true })}</div></body></html>`
  );
}

/**
 * 只读预览用的完整页面：纸张居中，窄于纸宽时整体缩小到可见宽度（版本历史等处）。
 * 页面就绪后报 ready；此后界面每次送来一份内置字体（PaperFont），装好或失败都回报一次，界面再送下一份。
 */
export function previewHtml(resume: Resume, background: string): string {
  const style = `body { padding:16px!important; background:${background}!important; } .resume-export { width:794px!important; max-width:none!important; flex-shrink:0; background:#fff; box-shadow:0 4px 6px -1px rgb(0 0 0 / .1); }`;
  const script = String.raw`(function () {
    var paper = document.querySelector('.resume-export');
    function fit() { paper.style.zoom = Math.min(1, Math.max(.1, (window.innerWidth - 32) / 794)); }
    window.addEventListener('resize', fit);
    fit();
    function send(message) { window.nsh.postMessage(JSON.stringify(message)); }
    ${INSTALL_PAPER_FONT}
    window.addEventListener('message', function (event) {
      var font = JSON.parse(event.data);
      installPaperFont(font, function (error) { send({ type: 'font', family: font.family, error: error }); });
    });
    send({ type: 'ready' });
  })();`;
  return generateHtml(resume).replace('</body>', `<style>${style}</style><script>${script}</script></body>`);
}
