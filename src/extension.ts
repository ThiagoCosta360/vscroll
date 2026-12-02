import * as vscode from 'vscode';
import { CHAPTER_SCHEME, LibraryProvider } from './library';
import {
  ChapterFileSystem,
  READER_VIEW_TYPE,
  ReaderEditorProvider,
  openChapter,
  openUrlReader,
  runReaderAction,
} from './reader';
import {
  isBuiltin,
  loadInstalledPlugins,
  registerPlugin,
  setRuntimeContext,
  unregisterPlugin,
} from './plugins';
import { PluginsTreeProvider } from './pluginsTree';
import { installPlugin, uninstallPlugin } from './plugins/installer';
import { AvailablePlugin } from './plugins/registry';

export function activate(context: vscode.ExtensionContext) {
  setRuntimeContext(context);
  const library = new LibraryProvider(context);
  const pluginsTree = new PluginsTreeProvider(context);

  const pluginsReady = loadInstalledPlugins(context).then(({ failures }) => {
    pluginsTree.refresh();
    for (const failure of failures) {
      vscode.window.showWarningMessage(`Plugin "${failure.id}" failed to load: ${failure.message}`);
    }
  });

  context.subscriptions.push(
    vscode.window.createTreeView('vscroll.library', {
      treeDataProvider: library,
      dragAndDropController: library,
      canSelectMany: true,
    }),
    vscode.workspace.registerFileSystemProvider(CHAPTER_SCHEME, new ChapterFileSystem(), {
      isReadonly: true,
    }),
    vscode.window.registerCustomEditorProvider(
      READER_VIEW_TYPE,
      new ReaderEditorProvider(library, pluginsReady),
      {
        webviewOptions: { retainContextWhenHidden: true, enableFindWidget: true },
        supportsMultipleEditorsPerDocument: true,
      },
    ),
    vscode.window.registerTreeDataProvider('vscroll.plugins', pluginsTree),

    vscode.commands.registerCommand('vscroll.addNovel', () => library.addNovel()),
    vscode.commands.registerCommand('vscroll.addChapter', (item) => library.addChapter(item)),
    vscode.commands.registerCommand('vscroll.removeNovel', (item) => library.removeNovel(item)),
    vscode.commands.registerCommand('vscroll.refresh', () => library.refresh()),
    vscode.commands.registerCommand('vscroll.showRead', () => library.setShowRead(true)),
    vscode.commands.registerCommand('vscroll.hideRead', () => library.setShowRead(false)),
    vscode.commands.registerCommand('vscroll.markRead', (item, selected) =>
      library.setRead(item, selected, true),
    ),
    vscode.commands.registerCommand('vscroll.markUnread', (item, selected) =>
      library.setRead(item, selected, false),
    ),
    vscode.commands.registerCommand('vscroll.markPreviousRead', (item, selected) =>
      library.markPreviousRead(item, selected),
    ),
    vscode.commands.registerCommand('vscroll.openChapter', (uri: vscode.Uri) => openChapter(uri)),
    vscode.commands.registerCommand('vscroll.openUrl', () => openUrlReader(context)),
    vscode.commands.registerCommand('vscroll.reader.prev', () => runReaderAction('prev')),
    vscode.commands.registerCommand('vscroll.reader.next', () => runReaderAction('next')),
    vscode.commands.registerCommand('vscroll.reader.markRead', () => runReaderAction('markRead')),
    vscode.commands.registerCommand('vscroll.reader.openExternal', () =>
      runReaderAction('openExternal'),
    ),

    vscode.commands.registerCommand('vscroll.refreshPlugins', () =>
      pluginsTree.refreshAvailable(true),
    ),
    vscode.commands.registerCommand('vscroll.browsePlugin', (pluginIdOrNode) => {
      const id = typeof pluginIdOrNode === 'string' ? pluginIdOrNode : pluginIdOrNode?.pluginId;
      if (id) return library.addNovelFromPlugin(id);
    }),
    vscode.commands.registerCommand(
      'vscroll.installPlugin',
      async (arg: AvailablePlugin | { plugin: AvailablePlugin }) => {
        const plugin = 'plugin' in arg ? arg.plugin : arg;
        if (!plugin) return;
        await runInstall(context, plugin, pluginsTree);
      },
    ),
    vscode.commands.registerCommand(
      'vscroll.uninstallPlugin',
      async (arg: { pluginId: string } | string) => {
        const id = typeof arg === 'string' ? arg : arg?.pluginId;
        if (!id) return;
        if (isBuiltin(id)) {
          vscode.window.showWarningMessage(`"${id}" is built in and cannot be uninstalled.`);
          return;
        }
        try {
          await uninstallPlugin(context, id);
          unregisterPlugin(id);
          pluginsTree.refresh();
          vscode.window.showInformationMessage(`Uninstalled "${id}".`);
        } catch (err) {
          vscode.window.showErrorMessage(
            `Uninstall failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
    ),
  );
}

async function runInstall(
  context: vscode.ExtensionContext,
  available: AvailablePlugin,
  pluginsTree: PluginsTreeProvider,
) {
  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Installing plugin "${available.id}"…`,
      },
      async () => {
        registerPlugin(await installPlugin(context, available));
      },
    );
    pluginsTree.refresh();
    vscode.window.showInformationMessage(`Installed "${available.name}". Ready to use.`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    vscode.window.showErrorMessage(`Install failed: ${msg}`);
  }
}

export function deactivate() {}
