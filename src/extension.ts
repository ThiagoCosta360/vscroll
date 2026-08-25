import * as vscode from 'vscode';
import { LibraryProvider } from './library';
import { openReader, openUrlReader } from './reader';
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

  void loadInstalledPlugins(context).then(({ failures }) => {
    pluginsTree.refresh();
    for (const failure of failures) {
      vscode.window.showWarningMessage(`Plugin "${failure.id}" failed to load: ${failure.message}`);
    }
  });

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('vscroll.library', library),
    vscode.window.registerTreeDataProvider('vscroll.plugins', pluginsTree),

    vscode.commands.registerCommand('vscroll.addNovel', () => library.addNovel()),
    vscode.commands.registerCommand('vscroll.addChapter', (item) => library.addChapter(item)),
    vscode.commands.registerCommand('vscroll.removeNovel', (item) => library.removeNovel(item)),
    vscode.commands.registerCommand('vscroll.refresh', () => library.refresh()),
    vscode.commands.registerCommand('vscroll.openChapter', (chapter) =>
      openReader(context, library, chapter),
    ),
    vscode.commands.registerCommand('vscroll.openUrl', () => openUrlReader(context)),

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
