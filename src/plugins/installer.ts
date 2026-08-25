import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import { AvailablePlugin, fetchPluginCode } from './registry';
import { evaluatePlugin } from './sandbox';
import { adaptLnreaderPlugin } from './adapter';
import { VScrollPlugin } from './types';

const MANIFEST_FILE = 'installed.json';

export interface InstalledRecord {
  id: string;
  name: string;
  site: string;
  lang: string;
  version: string;
  url: string;
  file: string;
  installedAt: string;
}

/** Where installed plugins live: writable, and survives extension updates. */
export function pluginsDir(context: vscode.ExtensionContext): string {
  return path.join(context.globalStorageUri.fsPath, 'plugins');
}

export async function readInstalled(context: vscode.ExtensionContext): Promise<InstalledRecord[]> {
  try {
    const raw = await fs.readFile(path.join(pluginsDir(context), MANIFEST_FILE), 'utf8');
    const parsed = JSON.parse(raw) as InstalledRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeInstalled(
  context: vscode.ExtensionContext,
  records: InstalledRecord[],
): Promise<void> {
  const dir = pluginsDir(context);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, MANIFEST_FILE),
    JSON.stringify(records, null, 2),
    'utf8',
  );
}

export async function loadInstalledPlugin(
  context: vscode.ExtensionContext,
  record: InstalledRecord,
): Promise<VScrollPlugin> {
  const code = await fs.readFile(path.join(pluginsDir(context), record.file), 'utf8');
  return adaptLnreaderPlugin(evaluatePlugin(code, record.name || record.id));
}

export async function installPlugin(
  context: vscode.ExtensionContext,
  available: AvailablePlugin,
): Promise<VScrollPlugin> {
  const code = await fetchPluginCode(available);

  // Run it before writing anything, so a broken download never gets installed.
  const instance = evaluatePlugin(code, available.name);

  const file = `${available.id}.js`;
  const dir = pluginsDir(context);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, file), code, 'utf8');

  const record: InstalledRecord = {
    id: available.id,
    name: instance.name || available.name,
    site: instance.site || available.site,
    lang: available.lang,
    version: instance.version || available.version,
    url: available.url,
    file,
    installedAt: new Date().toISOString(),
  };
  const records = (await readInstalled(context)).filter((r) => r.id !== record.id);
  records.push(record);
  await writeInstalled(context, records);

  return adaptLnreaderPlugin(instance);
}

export async function uninstallPlugin(
  context: vscode.ExtensionContext,
  pluginId: string,
): Promise<void> {
  const records = await readInstalled(context);
  const record = records.find((r) => r.id === pluginId);
  await writeInstalled(
    context,
    records.filter((r) => r.id !== pluginId),
  );
  if (!record) return;
  try {
    await fs.unlink(path.join(pluginsDir(context), record.file));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}
