import * as vscode from 'vscode';
import { getPlugin, plugins } from './plugins';

export interface Chapter {
  url: string;
  title: string;
  novelId: string;
  read?: boolean;
  pluginId?: string;
  path?: string;
}

export interface Novel {
  id: string;
  url: string;
  title: string;
  chapters: Chapter[];
  pluginId?: string;
  path?: string;
  cover?: string;
  author?: string;
  summary?: string;
}

const STORAGE_KEY = 'vscroll.library.v1';
const SHOW_READ_KEY = 'vscroll.showRead';

type TreeItem = NovelNode | ChapterNode;

export class NovelNode {
  readonly kind = 'novel' as const;
  constructor(public novel: Novel) {}
}

export class ChapterNode {
  readonly kind = 'chapter' as const;
  /** `position` is 1-based, the chapter's place in the novel's list. */
  constructor(
    public chapter: Chapter,
    public position: number,
  ) {}
}

// Titles that already open with their number ("Chapter 12", "Ch. 3", "Capítulo 7", "12 -")
// keep their own label; the rest get the list position in front.
const NUMBERED_TITLE = /^\s*(chapter|ch\.?|cap[ií]tulo|cap\.?)?\s*\d/i;

function chapterLabel(title: string, position: number): string {
  return NUMBERED_TITLE.test(title) ? title : `${position}. ${title}`;
}

// A chapter as a resource, so the workbench can open it like a file: dragged into
// any editor group or split, it opens in the reader (a custom editor on *.vscroll).
// The file name is only the tab label; novel id and position identify the chapter.
export const CHAPTER_SCHEME = 'vscroll';

export function chapterUri(novelId: string, position: number, title: string): vscode.Uri {
  const name = chapterLabel(title, position)
    .replace(/[\\/:*?"<>|#%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return vscode.Uri.from({
    scheme: CHAPTER_SCHEME,
    path: `/${encodeURIComponent(novelId)}/${position}/${name || 'chapter'}.vscroll`,
  });
}

export function parseChapterUri(uri: vscode.Uri): { novelId: string; position: number } | undefined {
  const [, novelId, position] = uri.path.split('/');
  const n = Number(position);
  if (uri.scheme !== CHAPTER_SCHEME || !novelId || !Number.isInteger(n) || n < 1) return undefined;
  return { novelId: decodeURIComponent(novelId), position: n };
}

export class LibraryProvider
  implements vscode.TreeDataProvider<TreeItem>, vscode.TreeDragAndDropController<TreeItem>
{
  readonly dragMimeTypes = ['text/uri-list'];
  readonly dropMimeTypes: string[] = [];

  private _onDidChange = new vscode.EventEmitter<TreeItem | undefined>();
  readonly onDidChangeTreeData = this._onDidChange.event;

  constructor(private context: vscode.ExtensionContext) {
    this.syncShowReadContext();
  }

  /** Read chapters are hidden from the tree unless this is on. */
  get showRead(): boolean {
    return this.context.globalState.get<boolean>(SHOW_READ_KEY, false);
  }

  async setShowRead(value: boolean) {
    await this.context.globalState.update(SHOW_READ_KEY, value);
    this.syncShowReadContext();
    this.refresh();
  }

  private syncShowReadContext() {
    vscode.commands.executeCommand('setContext', SHOW_READ_KEY, this.showRead);
  }

  private get novels(): Novel[] {
    return this.context.globalState.get<Novel[]>(STORAGE_KEY, []);
  }

  private async saveNovels(novels: Novel[]) {
    await this.context.globalState.update(STORAGE_KEY, novels);
    this.refresh();
  }

  refresh() {
    this._onDidChange.fire(undefined);
  }

  getTreeItem(node: TreeItem): vscode.TreeItem {
    if (node.kind === 'novel') {
      const item = new vscode.TreeItem(
        node.novel.title,
        vscode.TreeItemCollapsibleState.Collapsed,
      );
      item.iconPath = new vscode.ThemeIcon('book');
      item.contextValue = 'novel';
      item.id = `novel:${node.novel.id}`;
      item.tooltip = node.novel.url;
      const tag = node.novel.pluginId ? ` · ${node.novel.pluginId}` : '';
      const total = node.novel.chapters.length;
      const unread = node.novel.chapters.filter((c) => !c.read).length;
      item.description = `${unread}/${total} unread${tag}`;
      return item;
    }
    const item = new vscode.TreeItem(
      chapterLabel(node.chapter.title, node.position),
      vscode.TreeItemCollapsibleState.None,
    );
    item.iconPath = new vscode.ThemeIcon(node.chapter.read ? 'check' : 'circle-outline');
    item.contextValue = node.chapter.read ? 'chapter.read' : 'chapter.unread';
    item.tooltip = node.chapter.url;
    item.command = {
      command: 'vscroll.openChapter',
      title: 'Read',
      arguments: [chapterUri(node.chapter.novelId, node.position, node.chapter.title)],
    };
    return item;
  }

  handleDrag(nodes: readonly TreeItem[], data: vscode.DataTransfer): void {
    const uris = nodes
      .filter((n): n is ChapterNode => n.kind === 'chapter')
      .map((n) => chapterUri(n.chapter.novelId, n.position, n.chapter.title).toString());
    if (uris.length) data.set('text/uri-list', new vscode.DataTransferItem(uris.join('\r\n')));
  }

  /** The chapter at a 1-based position, with its uri, or undefined if gone. */
  chapterAt(novelId: string, position: number): { chapter: Chapter; uri: vscode.Uri } | undefined {
    const chapter = this.novels.find((n) => n.id === novelId)?.chapters[position - 1];
    return chapter && { chapter, uri: chapterUri(novelId, position, chapter.title) };
  }

  getChildren(node?: TreeItem): TreeItem[] {
    if (!node) return this.novels.map((n) => new NovelNode(n));
    if (node.kind === 'novel') {
      // Positions stay those of the full list, so hidden read chapters don't renumber the rest.
      const showRead = this.showRead;
      return node.novel.chapters
        .map((c, i) => new ChapterNode(c, i + 1))
        .filter((n) => showRead || !n.chapter.read);
    }
    return [];
  }

  async addNovel() {
    type Choice = vscode.QuickPickItem &
      ({ source: 'url' } | { source: 'plugin'; pluginId: string });
    const urlChoice: Choice = {
      source: 'url',
      label: '$(link) Add by URL',
      description: 'Manual — paste chapter URLs yourself',
    };
    const pluginChoices: Choice[] = plugins.map((p) => ({
      source: 'plugin',
      pluginId: p.id,
      label: `$(search) Search ${p.name}`,
      description: p.site,
    }));
    const pick = await vscode.window.showQuickPick<Choice>(
      [urlChoice, ...pluginChoices],
      { placeHolder: 'Add novel from…' },
    );
    if (!pick) return;
    if (pick.source === 'url') return this.addNovelFromUrl();
    return this.addNovelFromPlugin(pick.pluginId);
  }

  async addNovelFromUrl() {
    const url = await vscode.window.showInputBox({
      prompt: 'Novel reference URL',
      placeHolder: 'https://...',
      ignoreFocusOut: true,
    });
    if (!url) return;
    const title = await vscode.window.showInputBox({
      prompt: 'Title',
      ignoreFocusOut: true,
    });
    if (!title) return;
    const novel: Novel = { id: cryptoId(), url, title, chapters: [] };
    await this.saveNovels([...this.novels, novel]);
  }

  async addNovelFromPlugin(pluginId: string) {
    const plugin = getPlugin(pluginId);
    if (!plugin) {
      vscode.window.showErrorMessage(`Unknown plugin: ${pluginId}`);
      return;
    }
    const term = await vscode.window.showInputBox({
      prompt: `Search ${plugin.name}`,
      placeHolder: 'Title or keywords…',
      ignoreFocusOut: true,
    });
    if (!term) return;

    const results = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Searching ${plugin.name}…` },
      () => plugin.searchNovels(term, 1),
    );

    if (results.length === 0) {
      vscode.window.showInformationMessage('No results.');
      return;
    }

    const pick = await vscode.window.showQuickPick(
      results.map((r) => ({
        label: r.name,
        description: r.path,
        item: r,
      })),
      { placeHolder: `Pick a novel (${results.length} results)`, matchOnDescription: true },
    );
    if (!pick) return;

    const sourceNovel = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Loading "${pick.item.name}" from ${plugin.name}…`,
      },
      () => plugin.parseNovel(pick.item.path),
    );

    const novelId = cryptoId();
    const chapters = (sourceNovel.chapters ?? []).map<Chapter>((c) => ({
      novelId,
      title: c.name,
      path: c.path,
      pluginId: plugin.id,
      url: plugin.site + c.path,
    }));

    const novel: Novel = {
      id: novelId,
      pluginId: plugin.id,
      path: sourceNovel.path,
      title: sourceNovel.name ?? pick.item.name,
      url: plugin.site + sourceNovel.path,
      cover: sourceNovel.cover,
      author: sourceNovel.author,
      summary: sourceNovel.summary,
      chapters,
    };

    await this.saveNovels([...this.novels, novel]);
    vscode.window.showInformationMessage(
      `Added "${novel.title}" with ${chapters.length} chapters.`,
    );
  }

  async addChapter(node: NovelNode | undefined) {
    const novel = node?.novel ?? (await this.pickNovel());
    if (!novel) return;
    const url = await vscode.window.showInputBox({
      prompt: 'Chapter URL',
      placeHolder: 'https://...',
      ignoreFocusOut: true,
    });
    if (!url) return;
    const title = await vscode.window.showInputBox({
      prompt: 'Chapter title',
      value: `Chapter ${novel.chapters.length + 1}`,
      ignoreFocusOut: true,
    });
    if (!title) return;
    const chapters = [...novel.chapters, { url, title, novelId: novel.id }];
    await this.saveNovels(
      this.novels.map((n) => (n.id === novel.id ? { ...n, chapters } : n)),
    );
  }

  async removeNovel(node: NovelNode | undefined) {
    const novel = node?.novel ?? (await this.pickNovel());
    if (!novel) return;
    const ok = await vscode.window.showWarningMessage(
      `Remove "${novel.title}" from your library?`,
      { modal: true },
      'Remove',
    );
    if (ok !== 'Remove') return;
    await this.saveNovels(this.novels.filter((n) => n.id !== novel.id));
  }

  async markRead(chapter: Chapter) {
    await this.saveNovels(
      this.novels.map((n) => {
        if (n.id !== chapter.novelId) return n;
        return {
          ...n,
          chapters: n.chapters.map((c) =>
            c.url === chapter.url ? { ...c, read: true } : c,
          ),
        };
      }),
    );
  }

  /**
   * Sets the read flag on the nodes a tree command was run on. VS Code passes the
   * clicked node plus the whole selection when several are selected; a novel node
   * stands for all of its chapters.
   */
  async setRead(clicked: TreeItem | undefined, selected: readonly TreeItem[] | undefined, read: boolean) {
    const targets = new Map<string, Set<number> | 'all'>();
    for (const node of nodesOf(clicked, selected)) {
      if (node.kind === 'novel') {
        targets.set(node.novel.id, 'all');
        continue;
      }
      const current = targets.get(node.chapter.novelId) ?? new Set<number>();
      if (current !== 'all') targets.set(node.chapter.novelId, current.add(node.position));
    }
    await this.applyRead(targets, read);
  }

  /**
   * Marks every chapter before the clicked one as read. With several chapters
   * selected, the cut-off is the last selected chapter of each novel.
   */
  async markPreviousRead(clicked: TreeItem | undefined, selected: readonly TreeItem[] | undefined) {
    const cutoff = new Map<string, number>();
    for (const node of nodesOf(clicked, selected)) {
      if (node.kind !== 'chapter') continue;
      const id = node.chapter.novelId;
      cutoff.set(id, Math.max(cutoff.get(id) ?? 0, node.position));
    }
    const targets = new Map<string, Set<number>>();
    for (const [id, last] of cutoff) {
      targets.set(id, new Set(Array.from({ length: last - 1 }, (_, i) => i + 1)));
    }
    await this.applyRead(targets, true);
  }

  private async applyRead(targets: Map<string, Set<number> | 'all'>, read: boolean) {
    if (targets.size === 0) return;
    await this.saveNovels(
      this.novels.map((n) => {
        const positions = targets.get(n.id);
        if (!positions) return n;
        return {
          ...n,
          chapters: n.chapters.map((c, i) =>
            positions === 'all' || positions.has(i + 1) ? { ...c, read } : c,
          ),
        };
      }),
    );
  }

  private async pickNovel(): Promise<Novel | undefined> {
    const novels = this.novels;
    if (novels.length === 0) {
      vscode.window.showInformationMessage('No novels yet — add one first.');
      return;
    }
    const pick = await vscode.window.showQuickPick(
      novels.map((n) => ({ label: n.title, novel: n })),
      { placeHolder: 'Pick a novel' },
    );
    return pick?.novel;
  }
}

function nodesOf(clicked: TreeItem | undefined, selected: readonly TreeItem[] | undefined): TreeItem[] {
  if (selected?.length) return [...selected];
  return clicked ? [clicked] : [];
}

function cryptoId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
