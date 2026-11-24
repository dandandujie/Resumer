import type { BundledFamily } from '../export-fonts';

/** 送进纸面页的一份内置字体：woff2 文件的 base64。 */
export interface PaperFont {
  family: BundledFamily;
  weight: number;
  data: string;
}

/**
 * 纸面页里装入一份字体的脚本片段：定义 installPaperFont(font, done)。
 * 纸面页是一段 HTML 字符串，没有可供引用的字体文件地址，所以字体由界面读出后送进来。
 * 装好后浏览器自己重排；done 在装好（参数为 null）或失败（参数为原因）时调用一次。
 */
export const INSTALL_PAPER_FONT = String.raw`
function installPaperFont(font, done) {
  var face = new FontFace(font.family, 'url(data:font/woff2;base64,' + font.data + ')', { weight: String(font.weight) });
  face.load().then(function () { document.fonts.add(face); done(null); }, function (error) { done(String((error && error.message) || error)); });
}`;
