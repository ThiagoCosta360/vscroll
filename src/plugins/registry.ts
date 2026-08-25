import * as vscode from 'vscode';

export interface AvailablePlugin {
  id: string;
  name: string;
  site: string;
  lang: string;
  version: string;
  /** Compiled CommonJS bundle, ready to run. */
  url: string;
  iconUrl?: string;
}

const DEFAULT_BRANCH = 'plugins/v3.0.0';
const CACHE_KEY = 'vscroll.availablePlugins.cache.v2';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1h

interface CacheShape {
  fetchedAt: number;
  branch: string;
  plugins: AvailablePlugin[];
}

function manifestUrl(): string {
  const branch =
    vscode.workspace.getConfiguration('vscroll').get<string>('pluginsBranch') || DEFAULT_BRANCH;
  return `https://raw.githubusercontent.com/lnreader/lnreader-plugins/${branch}/.dist/plugins.json`;
}

export async function listAvailablePlugins(
  context: vscode.ExtensionContext,
  forceRefresh = false,
): Promise<AvailablePlugin[]> {
  const url = manifestUrl();
  if (!forceRefresh) {
    const cached = context.globalState.get<CacheShape>(CACHE_KEY);
    if (cached && cached.branch === url && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return cached.plugins;
    }
  }

  const res = await fetch(url, { headers: { 'User-Agent': 'vscroll-vscode-extension' } });
  if (!res.ok) {
    throw new Error(`Could not fetch the plugin list (HTTP ${res.status}).`);
  }
  const raw = (await res.json()) as Partial<AvailablePlugin>[];
  const plugins = raw
    .filter((p): p is AvailablePlugin => Boolean(p.id && p.url))
    .map((p) => ({
      id: p.id,
      name: p.name || p.id,
      site: p.site || '',
      lang: p.lang || 'Unknown',
      version: p.version || '',
      url: p.url,
      iconUrl: p.iconUrl,
    }));

  await context.globalState.update(CACHE_KEY, {
    fetchedAt: Date.now(),
    branch: url,
    plugins,
  } satisfies CacheShape);
  return plugins;
}

export async function fetchPluginCode(plugin: AvailablePlugin): Promise<string> {
  const res = await fetch(plugin.url, {
    headers: { 'User-Agent': 'vscroll-vscode-extension' },
  });
  if (!res.ok) throw new Error(`Failed to download ${plugin.id}: HTTP ${res.status}`);
  return res.text();
}
