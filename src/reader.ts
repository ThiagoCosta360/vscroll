import * as vscode from 'vscode';
import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import { Chapter, LibraryProvider, parseChapterUri } from './library';
import { getPlugin } from './plugins';

export const READER_VIEW_TYPE = 'vscroll.reader';

/** Opens a chapter uri in the reader, in the active group (a preview tab, like a file click). */
export function openChapter(uri: vscode.Uri, viewColumn?: vscode.ViewColumn) {
  return vscode.commands.executeCommand('vscode.openWith', uri, READER_VIEW_TYPE, {
    viewColumn: viewColumn ?? vscode.ViewColumn.Active,
    preview: true,
  });
}

/**
 * The reader is a custom editor on chapter uris (`vscroll:/<novel>/<n>/<title>.vscroll`), so a
 * chapter opens wherever the workbench opens a file: drag from the library into a group or a
 * split, Move into New Window, and tabs that come back after a reload.
 */
export class ReaderEditorProvider implements vscode.CustomReadonlyEditorProvider {
  /** `ready` settles once installed plugins are registered; a restored tab waits for it. */
  constructor(
    private library: LibraryProvider,
    private ready: Promise<unknown>,
  ) {}

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => {} };
  }

  async resolveCustomEditor(doc: vscode.CustomDocument, panel: vscode.WebviewPanel) {
    panel.webview.options = { enableScripts: true };
    const ref = parseChapterUri(doc.uri);
    const found = ref && this.library.chapterAt(ref.novelId, ref.position);
    if (!ref || !found) {
      panel.webview.html = renderShell(
        'VScroll',
        renderError(new Error('This chapter is no longer in your library.'), ''),
        false,
      );
      return;
    }
    const { chapter } = found;
    panel.title = chapter.title;

    panel.webview.onDidReceiveMessage(async (msg) => {
      if (msg?.type === 'navigate') {
        const step = msg.direction === 'prev' ? -1 : 1;
        // Moving on to the next chapter means this one is done.
        if (step > 0 && !chapter.read) await this.library.markRead(chapter);
        const target = this.library.chapterAt(ref.novelId, ref.position + step);
        if (!target) {
          vscode.window.showInformationMessage(
            `No ${step < 0 ? 'previous' : 'next'} chapter.`,
          );
          return;
        }
        // Open the neighbour in this tab's group, then close this tab, so the reader
        // stays where the user placed it.
        await openChapter(target.uri, panel.viewColumn);
        panel.dispose();
      } else if (msg?.type === 'markRead') {
        await this.library.markRead(chapter);
      } else if (msg?.type === 'openExternal') {
        vscode.env.openExternal(vscode.Uri.parse(chapter.url));
      }
    });

    await this.ready;
    await loadChapter(panel, chapter);
  }
}

/**
 * Chapter uris need a file system behind them for the workbench to accept them on a drop or
 * restore. Nothing reads the bytes: the custom editor fetches the chapter itself.
 */
export class ChapterFileSystem implements vscode.FileSystemProvider {
  private emitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.emitter.event;

  watch(): vscode.Disposable {
    return new vscode.Disposable(() => {});
  }
  stat(uri: vscode.Uri): vscode.FileStat {
    if (!parseChapterUri(uri)) throw vscode.FileSystemError.FileNotFound(uri);
    return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: 0, permissions: vscode.FilePermission.Readonly };
  }
  readFile(): Uint8Array {
    return new Uint8Array();
  }
  readDirectory(): [string, vscode.FileType][] {
    return [];
  }
  createDirectory(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
  writeFile(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
  delete(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
  rename(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
}

export async function openUrlReader(_context: vscode.ExtensionContext) {
  const url = await vscode.window.showInputBox({
    prompt: 'URL to read',
    placeHolder: 'https://...',
    ignoreFocusOut: true,
  });
  if (!url) return;
  const panel = vscode.window.createWebviewPanel(
    'vscroll.urlReader',
    'VScroll',
    vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true, enableFindWidget: true },
  );
  await loadFromUrl(panel, 'Loading…', url);
}

async function loadChapter(panel: vscode.WebviewPanel, chapter: Chapter) {
  panel.webview.html = renderShell(chapter.title, '<p style="opacity:.6">Loading…</p>', false);
  try {
    const html =
      chapter.pluginId && chapter.path
        ? await fetchWithPlugin(chapter.pluginId, chapter.path)
        : (await fetchAndExtract(chapter.url)).content;
    panel.webview.html = renderShell(chapter.title, html, true);
  } catch (err) {
    panel.webview.html = renderShell(chapter.title, renderError(err, chapter.url), true);
  }
}

async function loadFromUrl(panel: vscode.WebviewPanel, title: string, url: string) {
  panel.webview.html = renderShell(title, '<p style="opacity:.6">Loading…</p>', false);
  try {
    const { content, articleTitle } = await fetchAndExtract(url);
    panel.title = articleTitle ?? title;
    panel.webview.html = renderShell(articleTitle ?? title, content, false);
  } catch (err) {
    panel.webview.html = renderShell(title, renderError(err, url), false);
  }
}

async function fetchWithPlugin(pluginId: string, path: string): Promise<string> {
  const plugin = getPlugin(pluginId);
  if (!plugin) throw new Error(`Plugin "${pluginId}" not found`);
  return plugin.parseChapter(path);
}

async function fetchAndExtract(url: string): Promise<{ content: string; articleTitle?: string }> {
  const cfg = vscode.workspace.getConfiguration('vscroll');
  const ua = cfg.get<string>('userAgent') ?? 'Mozilla/5.0 VScroll';
  const res = await fetch(url, { headers: { 'User-Agent': ua } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  const html = await res.text();
  const dom = new JSDOM(html, { url });
  const article = new Readability(dom.window.document).parse();
  if (!article?.content) throw new Error('Could not extract readable content from this page.');
  return { content: article.content, articleTitle: article.title ?? undefined };
}

function renderShell(title: string, body: string, withControls: boolean): string {
  const cfg = vscode.workspace.getConfiguration('vscroll');
  // Unset font settings fall back to what the Claude Code chat renders with:
  // its webview sets `font-family: var(--vscode-chat-font-family)` and
  // `font-size: var(--vscode-chat-font-size, 13px)` on <body>. Those two
  // variables only exist inside a chat webview, so outside one we land on the
  // VS Code UI font — which is what the chat resolves to anyway.
  const fontSizeNum = cfg.get<number>('fontSize') ?? 0;
  const fontSizeCss =
    fontSizeNum > 0
      ? `${fontSizeNum}px`
      : 'var(--vscode-chat-font-size, var(--vscode-font-size, 13px))';
  const fontFamilyCfg = cfg.get<string>('fontFamily') ?? '';
  const fontFamilyCss =
    fontFamilyCfg ||
    'var(--vscode-chat-font-family, var(--vscode-font-family, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", Ubuntu, Cantarell, "Helvetica Neue", sans-serif))';
  const maxWidth = cfg.get<number>('maxWidth') ?? 800;
  const scrollSpeed = Math.max(0.05, cfg.get<number>('scrollSpeed') ?? 0.4);

  const controls = withControls
    ? `<nav class="vscroll-nav">
         <button data-action="prev">← Prev</button>
         <button data-action="markRead">Mark read</button>
         <button data-action="openExternal">Open in browser</button>
         <button data-action="next">Next →</button>
       </nav>`
    : '';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: var(--vscode-editor-background);
    color: var(--vscode-foreground);
    font-family: ${fontFamilyCss};
    font-size: ${fontSizeCss};
  }
  /* Force the editor font on all rendered text — chapter HTML often
     contains inline font-family rules from the source site. */
  body, body *, .vscroll-page, .vscroll-page * {
    font-family: ${fontFamilyCss} !important;
  }
  .vscroll-page {
    max-width: ${maxWidth}px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    line-height: 1.6;
  }
  h1, h2, h3 { line-height: 1.3; }
  h1 { font-size: 1.5em; margin-bottom: 1.5rem; }
  p { margin: 0 0 1em; }
  img { max-width: 100%; height: auto; }
  a { color: var(--vscode-textLink-foreground); }
  blockquote { border-left: 3px solid var(--vscode-textBlockQuote-border); padding-left: 1em; opacity: .85; }
  .vscroll-nav {
    position: sticky;
    top: 0;
    display: flex;
    gap: .5rem;
    padding: .5rem 0 1rem;
    background: var(--vscode-editor-background);
    border-bottom: 1px solid var(--vscode-editorWidget-border);
    margin-bottom: 1.5rem;
    z-index: 2;
  }
  .vscroll-nav button {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: 1px solid var(--vscode-button-border, transparent);
    padding: .35rem .7rem;
    cursor: pointer;
    border-radius: 3px;
    font: inherit;
  }
  .vscroll-nav button:hover { background: var(--vscode-button-secondaryHoverBackground); }

</style>
</head>
<body>
  <div class="vscroll-page">
    ${controls}
    <h1>${escapeHtml(title)}</h1>
    <article>${body}</article>
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    document.querySelectorAll('.vscroll-nav button').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if (action === 'prev' || action === 'next') {
          vscode.postMessage({ type: 'navigate', direction: action });
        } else if (action === 'markRead') {
          vscode.postMessage({ type: 'markRead' });
          btn.textContent = 'Marked ✓';
        } else if (action === 'openExternal') {
          vscode.postMessage({ type: 'openExternal' });
        }
      });
    });
    // Wheel speed is ours, not the OS's: scale each notch by vscroll.scrollSpeed and glide to it.
    const SCROLL_SPEED = ${scrollSpeed};
    let scrollTarget = null;
    let scrollFrame = 0;
    const glide = () => {
      const diff = scrollTarget - window.scrollY;
      if (Math.abs(diff) < 0.5) { window.scrollTo(0, scrollTarget); scrollTarget = null; scrollFrame = 0; return; }
      const before = window.scrollY;
      window.scrollTo(0, before + diff * 0.25);
      if (window.scrollY === before) { scrollTarget = null; scrollFrame = 0; return; } // hit an edge
      scrollFrame = requestAnimationFrame(glide);
    };
    window.addEventListener('wheel', (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const from = scrollTarget ?? window.scrollY;
      scrollTarget = Math.min(max, Math.max(0, from + e.deltaY * unit * SCROLL_SPEED));
      if (!scrollFrame) scrollFrame = requestAnimationFrame(glide);
    }, { passive: false });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'j' || e.key === 'ArrowRight') vscode.postMessage({ type: 'navigate', direction: 'next' });
      else if (e.key === 'k' || e.key === 'ArrowLeft') vscode.postMessage({ type: 'navigate', direction: 'prev' });
    });
  </script>
</body>
</html>`;
}

function renderError(err: unknown, url: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  return `<p style="color:var(--vscode-errorForeground)">Failed to load: ${escapeHtml(msg)}</p>
          <p><a href="${escapeHtml(url)}">Open in browser</a></p>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
