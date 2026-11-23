// 原文档（DOCX）编辑页与界面之间的消息约定。编辑页是一张装在 WebView 里的网页
// （web/docx-editor），两边只通过 JSON 字符串往来；文档与字体字节以 base64 传递。

/** 编辑页用到的应用语义色（随浅深色切换）。 */
export interface DocxColors {
  bg: string;
  surface: string;
  hover: string;
  border: string;
  text: string;
  textMuted: string;
  control: string;
  accent: string;
}

/** 间距栏的文案，取自 originalDocument.*。 */
export const DOCX_STRING_KEYS = ['loading', 'spacing', 'before', 'after', 'line', 'letter', 'applySpacing', 'spacingApplied', 'invalidSpacing', 'invalidLine', 'selectText'] as const;
export type DocxStrings = Record<(typeof DOCX_STRING_KEYS)[number], string>;

/** 界面 → 编辑页。成批发送（JSON 数组），编辑页处理完一批回一个 ack。 */
export type DocxCommand =
  | { type: 'open'; document: string; readOnly: boolean; locale: 'zh' | 'en'; strings: DocxStrings; colors: DocxColors; dark: boolean }
  | { type: 'colors'; colors: DocxColors; dark: boolean }
  | { type: 'serialize'; id: number }
  | { type: 'asset'; id: number; data: string | null };

/** 编辑页 → 界面。 */
export type DocxEvent =
  | { type: 'ready' }
  | { type: 'ack' }
  /** 文档已排版完成，可以编辑。 */
  | { type: 'opened' }
  | { type: 'changed' }
  | { type: 'serialized'; id: number; data?: string; error?: string }
  /** 请求随应用分发的字体：name 为 assets/docx-editor 下的文件名。 */
  | { type: 'asset'; id: number; name: string }
  /** engine 为真是编辑引擎出错（文档状态转为出错），否则只是提示（缺字体等）。 */
  | { type: 'error'; message: string; engine: boolean }
  | { type: 'toast'; kind: 'success' | 'error'; message: string }
  /** 在编辑页里按了保存快捷键。 */
  | { type: 'save' };

const CHUNK = 0x8000;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK) binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK));
  return btoa(binary);
}

export function base64ToBytes(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
