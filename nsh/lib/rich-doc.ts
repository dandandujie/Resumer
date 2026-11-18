import type { RichMarkJSON, RichNodeJSON } from "nsh/base";
import { type InlineRun, type InlineStyle, normalizeRuns } from "./resume-text";

/**
 * 简历文本（样式片段）与富文本编辑器文档之间的换算。一行是一个段落；
 * 开关样式是同名 mark，带值的样式是带 `value` 属性的 mark（值一律为字符串）。
 */

const TOGGLE_MARKS = ["bold", "italic", "underline", "code"] as const;
export const VALUE_MARKS = ["color", "size", "font", "spacing"] as const;
export type ValueMark = (typeof VALUE_MARKS)[number];

function marksOf(run: InlineStyle): RichMarkJSON[] {
  return [
    ...TOGGLE_MARKS.filter((key) => run[key]).map((type) => ({ type })),
    ...VALUE_MARKS.filter((key) => run[key] !== undefined).map((type) => ({ type, attrs: { value: String(run[type]) } })),
  ];
}

export function styleOfMarks(marks: RichMarkJSON[] = []): InlineStyle {
  const style: InlineStyle = {};
  for (const mark of marks) {
    const value = (mark.attrs as { value?: string } | undefined)?.value;
    if (mark.type === "bold" || mark.type === "italic" || mark.type === "underline" || mark.type === "code") style[mark.type] = true;
    else if (mark.type === "color" || mark.type === "font") style[mark.type] = value;
    else if (mark.type === "size" || mark.type === "spacing") style[mark.type] = Number(value);
  }
  return style;
}

export function toDoc(runs: InlineRun[]): RichNodeJSON {
  const lines: RichNodeJSON[][] = [[]];
  for (const run of runs) {
    const marks = marksOf(run);
    run.text.split("\n").forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1].push(marks.length ? { type: "text", text: part, marks } : { type: "text", text: part });
    });
  }
  return { type: "doc", content: lines.map((content) => (content.length ? { type: "paragraph", content } : { type: "paragraph" })) };
}

/** 文档 → 样式片段；段落之间以 separator 相连，paragraph 是整个字段的段落设置。 */
export function fromDoc(doc: RichNodeJSON, paragraph: string | undefined, separator = "\n"): InlineRun[] {
  const runs: InlineRun[] = [];
  (doc.content ?? []).forEach((block, index) => {
    if (index > 0) runs.push({ text: separator });
    for (const node of block.content ?? []) if (node.text) runs.push({ ...styleOfMarks(node.marks), text: node.text });
  });
  return normalizeRuns(paragraph ? runs.map((run) => ({ ...run, paragraph })) : runs);
}

/** 每个段落的字符数。 */
export const lineLengths = (doc: RichNodeJSON) => (doc.content ?? []).map((block) => (block.content ?? []).reduce((sum, node) => sum + (node.text?.length ?? 0), 0));

/** 文档位置 → 纯文本偏移（换行计一个字符）。 */
export function posToOffset(lengths: number[], pos: number): number {
  let start = 1;
  let offset = 0;
  for (const length of lengths) {
    if (pos <= start + length) return offset + Math.max(0, pos - start);
    start += length + 2;
    offset += length + 1;
  }
  return Math.max(0, offset - 1);
}

/** 纯文本偏移 → 文档位置。 */
export function offsetToPos(lengths: number[], offset: number): number {
  let start = 1;
  let position = 0;
  for (const length of lengths) {
    if (offset <= position + length) return start + Math.max(0, offset - position);
    start += length + 2;
    position += length + 1;
  }
  return Math.max(1, start - 2);
}

/** 文档里出现过的带值样式，如 `color` → `#c0392b`；用于给这些值登记显示样式。 */
export function valueMarksIn(doc: RichNodeJSON): Map<string, { type: ValueMark; value: string }> {
  const found = new Map<string, { type: ValueMark; value: string }>();
  for (const block of doc.content ?? []) {
    for (const node of block.content ?? []) {
      for (const mark of node.marks ?? []) {
        const type = VALUE_MARKS.find((name) => name === mark.type);
        const value = (mark.attrs as { value?: string } | undefined)?.value;
        if (type && value !== undefined) found.set(`${type}[value=${value}]`, { type, value });
      }
    }
  }
  return found;
}
