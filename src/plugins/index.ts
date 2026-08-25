import * as vscode from 'vscode';
import novelfire from './novelfire';
import { VScrollPlugin } from './types';
import { loadInstalledPlugin, readInstalled } from './installer';

const builtins: VScrollPlugin[] = [novelfire];

/** Live list: built-ins first, then whatever is installed. Mutated in place so
 *  the views that read it keep seeing the current set without a reload. */
export const plugins: VScrollPlugin[] = [...builtins];

export function getPlugin(id: string): VScrollPlugin | undefined {
  return plugins.find((p) => p.id === id);
}

export function isBuiltin(id: string): boolean {
  return builtins.some((p) => p.id === id);
}

export function registerPlugin(plugin: VScrollPlugin): void {
  const at = plugins.findIndex((p) => p.id === plugin.id);
  if (at >= 0) plugins[at] = plugin;
  else plugins.push(plugin);
}

export function unregisterPlugin(id: string): void {
  const at = plugins.findIndex((p) => p.id === id);
  if (at >= 0) plugins.splice(at, 1);
}

export interface LoadResult {
  loaded: number;
  failures: { id: string; message: string }[];
}

export async function loadInstalledPlugins(
  context: vscode.ExtensionContext,
): Promise<LoadResult> {
  const result: LoadResult = { loaded: 0, failures: [] };
  for (const record of await readInstalled(context)) {
    try {
      registerPlugin(await loadInstalledPlugin(context, record));
      result.loaded++;
    } catch (err) {
      result.failures.push({
        id: record.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return result;
}

export { setRuntimeContext } from './runtime';
export type { NovelItem, ChapterItem, SourceNovel, VScrollPlugin } from './types';
