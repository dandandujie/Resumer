// 原文档（DOCX）编辑页：装在 nsh WebView 里的网页，与界面的往来见 lib/docx-bridge.ts。
// 保存、自动保存与版本由界面一侧负责；这里只负责显示、编辑与按需交出当前字节。
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DocxEditor, LocaleProvider, useFonts } from '@docx-editor.dev/react';
import type { Editor, EditorCommand } from '@docx-editor.dev/core';
import { packagedFonts } from '@docx-editor.dev/fonts';
import { en, zhCN } from '@docx-editor.dev/i18n';
import '@docx-editor.dev/react/styles.css';
import './page.css';
import { base64ToBytes, bytesToBase64, type DocxColors, type DocxCommand, type DocxEvent, type DocxStrings } from '../../lib/docx-bridge';

declare global {
  interface Window {
    nsh: { postMessage(data: string): void };
  }
}

type Open = Extract<DocxCommand, { type: 'open' }>;
const post = (event: DocxEvent) => window.nsh.postMessage(JSON.stringify(event));
/** 错误文字；编辑引擎的错误另带一段诊断说明，一并给出。 */
function message(error: unknown) {
  if (!(error instanceof Error)) return String(error);
  const diagnostic = (error as { diagnostic?: unknown }).diagnostic;
  return typeof diagnostic === 'string' && diagnostic !== error.message ? `${error.message}：${diagnostic}` : error.message;
}

// 字体随应用分发，由界面按文件名交过来；不向任何远程服务请求。
const assets = new Map<number, (bytes: Uint8Array<ArrayBuffer> | null) => void>();
let assetId = 0;
function asset(name: string) {
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const id = ++assetId;
    assets.set(id, (bytes) => (bytes ? resolve(bytes) : reject(new Error(`缺少随应用分发的文件：${name}`))));
    post({ type: 'asset', id, name });
  });
}
type DocumentCommand = Exclude<DocxCommand, { type: 'asset' }>;
/** 页面内容接手之前到达的指令先存着。 */
const backlog: DocumentCommand[] = [];
let deliver: ((command: DocumentCommand) => void) | null = null;
window.addEventListener('message', (event) => {
  if (typeof event.data !== 'string') return;
  for (const command of JSON.parse(event.data) as DocxCommand[]) {
    if (command.type === 'asset') {
      assets.get(command.id)?.(command.data === null ? null : base64ToBytes(command.data));
      assets.delete(command.id);
    } else if (deliver) deliver(command);
    else backlog.push(command);
  }
  post({ type: 'ack' });
});
const fileName = (input: Parameters<typeof fetch>[0]) => new URL(input instanceof Request ? input.url : String(input), location.href).pathname.split('/').pop()!;
const assetFetch: typeof fetch = async (input) => new Response(await asset(fileName(input)));

const fontOrigin = packagedFonts({ fetcher: assetFetch });
const zoomMode = { type: 'fit' as const, fit: 'pageWidth' as const, minZoom: 0.7, maxZoom: 1 };

function applyColors(colors: DocxColors, dark: boolean) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries({ bg: colors.bg, surface: colors.surface, hover: colors.hover, border: colors.border, text: colors.text, 'text-muted': colors.textMuted, control: colors.control, accent: colors.accent }))
    root.style.setProperty(`--app-${name}`, value);
  root.toggleAttribute('data-dark', dark);
}

/** 控件保留编辑器选区，避免数字输入框取得焦点后把格式施加到别处。 */
function Spacing({ engine, t }: { engine: Editor | null; t: DocxStrings }) {
  const pin = useRef<ReturnType<Editor['retainSelection']>>(null);
  const [enabled, setEnabled] = useState(false);
  const [values, setValues] = useState({ before: '', after: '', line: '', letter: '' });
  useEffect(() => {
    if (!engine) return;
    const stop = engine.on('selectionChange', (snapshot) => setEnabled(!!snapshot.selection));
    return () => {
      stop();
      if (pin.current) engine.releaseSelection(pin.current);
      pin.current = null;
    };
  }, [engine]);
  const capture = () => {
    if (engine && !pin.current) pin.current = engine.retainSelection();
  };
  const apply = () => {
    if (!engine) return;
    let group: ReturnType<Editor['beginHistoryGroup']> | undefined;
    try {
      const commands: EditorCommand[] = [];
      const spacing: { beforePt?: number; afterPt?: number } = {};
      for (const key of ['before', 'after'] as const) {
        if (!values[key]) continue;
        const value = Number(values[key]);
        if (!Number.isFinite(value) || value < 0 || value > 200) throw new Error(t.invalidSpacing);
        spacing[key === 'before' ? 'beforePt' : 'afterPt'] = value;
      }
      if (Object.keys(spacing).length) commands.push({ type: 'setParagraphSpacing', ...spacing });
      if (values.line) {
        const line = Number(values.line);
        if (!Number.isFinite(line) || line < 0.5 || line > 5) throw new Error(t.invalidLine);
        commands.push({ type: 'setLineSpacing', rule: 'multiple', value: line });
      }
      if (values.letter) {
        const value = Number(values.letter);
        if (!Number.isFinite(value) || value < -2 || value > 10) throw new Error(t.invalidSpacing);
        if (engine.snapshot().selectionCollapsed) throw new Error(t.selectText);
        commands.push({ type: 'setMarkAttr', mark: 'characterSpacing', attr: 'val', value: Math.round(value * 20) });
      }
      for (const command of commands) {
        const result = engine.can(command);
        if (!result.ok) throw new Error(result.reason);
      }
      group = engine.beginHistoryGroup();
      for (const command of commands) {
        const result = engine.exec(command, { historyGroup: group });
        if (!result.ok) throw new Error(result.reason);
      }
      if (pin.current) {
        engine.releaseSelection(pin.current);
        pin.current = null;
      }
      engine.focus();
      post({ type: 'toast', kind: 'success', message: t.spacingApplied });
    } catch (error) {
      post({ type: 'toast', kind: 'error', message: message(error) });
    } finally {
      group?.end();
    }
  };
  return (
    <div
      className="page-spacing"
      onPointerDownCapture={capture}
      onFocusCapture={capture}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null) && pin.current && engine) {
          engine.releaseSelection(pin.current);
          pin.current = null;
        }
      }}
    >
      <span>{t.spacing}</span>
      {(['before', 'after', 'line', 'letter'] as const).map((key) => (
        <label key={key}>
          {t[key]}
          <input
            type="number"
            aria-label={t[key]}
            placeholder="—"
            min={key === 'letter' ? -2 : key === 'line' ? 0.5 : 0}
            max={key === 'letter' ? 10 : key === 'line' ? 5 : 200}
            step={key === 'line' ? 0.1 : 0.5}
            disabled={!engine}
            value={values[key]}
            onChange={(event) => setValues((old) => ({ ...old, [key]: event.target.value }))}
          />
          {key === 'line' ? '×' : 'pt'}
        </label>
      ))}
      <button type="button" className="page-button" disabled={!enabled || !Object.values(values).some(Boolean)} onMouseDown={(event) => event.preventDefault()} onClick={apply}>
        {t.applySpacing}
      </button>
    </div>
  );
}

function Canvas({ open, engineRef }: { open: Open; engineRef: React.RefObject<Editor | null> }) {
  const fonts = useFonts(fontOrigin);
  const [source] = useState(() => base64ToBytes(open.document));
  const [activeEngine, setActiveEngine] = useState<Editor | null>(null);
  const readOnly = open.readOnly;
  const fail = useCallback((cause: unknown) => post({ type: 'error', message: message(cause), engine: true }), []);
  const ready = useCallback(
    (value: Editor) => {
      engineRef.current = value;
      setActiveEngine(value);
      post({ type: 'opened' });
    },
    [engineRef],
  );
  useEffect(() => activeEngine?.on('error', fail), [activeEngine, fail]);
  useEffect(() => () => void (engineRef.current = null), [engineRef]);

  return (
    <div
      className="original-document docx-editor"
      data-original-document
      onBeforeInputCapture={(event) => {
        if (!readOnly && (event.target as HTMLElement).closest('[contenteditable="true"]')) post({ type: 'changed' });
      }}
    >
      <LocaleProvider i18n={open.locale === 'zh' ? zhCN : en}>
        <DocxEditor.Root
          document={source}
          fonts={fonts}
          locale={open.locale === 'zh' ? 'zh-CN' : 'en-US'}
          mode={readOnly ? 'view' : 'edit'}
          zoomMode={zoomMode}
          onReady={ready}
          onChange={(change) => {
            if (!readOnly && !change.source) post({ type: 'changed' });
          }}
          onFontError={(cause) => post({ type: 'error', message: message(cause), engine: false })}
        >
          {!readOnly && (
            <>
              <DocxEditor.Toolbar preset={false} overflow={false}>
                <DocxEditor.Toolbar.Undo />
                <DocxEditor.Toolbar.Redo />
                <DocxEditor.Toolbar.FontFamily />
                <DocxEditor.Toolbar.FontSize />
                <DocxEditor.Toolbar.Bold />
                <DocxEditor.Toolbar.Italic />
                <DocxEditor.Toolbar.Underline />
                <DocxEditor.Toolbar.FontColor />
                <DocxEditor.Toolbar.Highlight />
                <DocxEditor.Toolbar.ClearFormatting />
                <DocxEditor.Toolbar.AlignLeft />
                <DocxEditor.Toolbar.AlignCenter />
                <DocxEditor.Toolbar.AlignRight />
                <DocxEditor.Toolbar.BulletList />
                <DocxEditor.Toolbar.NumberedList />
                <DocxEditor.Toolbar.ImageInsert />
                <DocxEditor.Toolbar.TableInsert />
                <DocxEditor.Toolbar.Zoom />
              </DocxEditor.Toolbar>
              <Spacing engine={activeEngine} t={open.strings} />
            </>
          )}
          <DocxEditor.FontNotice />
          <DocxEditor.Viewport className="page-viewport">
            <DocxEditor.Content />
            <DocxEditor.HeaderFooterChrome />
          </DocxEditor.Viewport>
          <DocxEditor.Loading />
        </DocxEditor.Root>
      </LocaleProvider>
    </div>
  );
}

function App() {
  const [open, setOpen] = useState<Open | null>(null);
  // 每次 open 都是一份新文档：换 key 重建编辑器。
  const [generation, setGeneration] = useState(0);
  const engine = useRef<Editor | null>(null);

  useEffect(() => {
    const serialize = async (id: number) => {
      try {
        if (!engine.current) throw new Error('文档尚未打开');
        post({ type: 'serialized', id, data: bytesToBase64(new Uint8Array(await engine.current.save())) });
      } catch (error) {
        post({ type: 'serialized', id, error: message(error) });
      }
    };
    deliver = (command) => {
      if (command.type === 'open') {
        applyColors(command.colors, command.dark);
        setOpen(command);
        setGeneration((value) => value + 1);
      } else if (command.type === 'colors') applyColors(command.colors, command.dark);
      else void serialize(command.id);
    };
    for (const command of backlog.splice(0)) deliver(command);
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        post({ type: 'save' });
      }
    };
    window.addEventListener('keydown', keydown);
    return () => {
      deliver = null;
      window.removeEventListener('keydown', keydown);
    };
  }, []);

  return open ? <Canvas key={generation} open={open} engineRef={engine} /> : null;
}

post({ type: 'ready' });
createRoot(document.getElementById('root')!).render(<App />);
