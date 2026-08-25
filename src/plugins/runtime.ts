import * as vscode from 'vscode';

// The API surface installed lnreader plugins see. Compiled plugins `require`
// these under their `@libs/*` specifiers; the sandbox maps them there.

let runtimeContext: vscode.ExtensionContext | undefined;

export function setRuntimeContext(ctx: vscode.ExtensionContext) {
  runtimeContext = ctx;
}

export type FetchInit = RequestInit & { headers?: Record<string, string> | Headers };

export async function fetchApi(url: string, init?: FetchInit): Promise<Response> {
  const ua =
    vscode.workspace.getConfiguration('vscroll').get<string>('userAgent') ??
    'Mozilla/5.0 (compatible; VScroll/0.1)';
  const headers = new Headers(init?.headers as HeadersInit | undefined);
  if (!headers.has('User-Agent')) headers.set('User-Agent', ua);
  if (!headers.has('Accept')) headers.set('Accept', '*/*');
  return fetch(url, { ...init, headers });
}

export async function fetchText(url: string, init?: FetchInit): Promise<string> {
  try {
    const res = await fetchApi(url, init);
    return await res.text();
  } catch {
    return '';
  }
}

export async function fetchFile(url: string, init?: FetchInit): Promise<string> {
  try {
    const res = await fetchApi(url, init);
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.toString('base64');
  } catch {
    return '';
  }
}

export async function fetchProto(): Promise<never> {
  throw new Error('fetchProto is not supported by VScroll.');
}

interface StorageItem {
  created: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  value: any;
  expires?: number;
}

const STORAGE_KEY = 'vscroll.plugins.kv';

// Mirrors lnreader's `storage`, but persisted in globalState so plugin settings
// and cached tokens survive a window reload.
class PluginStorage {
  private db: Record<string, StorageItem> = {};
  private hydrated = false;

  private load(): Record<string, StorageItem> {
    if (!this.hydrated && runtimeContext) {
      this.db = runtimeContext.globalState.get<Record<string, StorageItem>>(STORAGE_KEY, {}) ?? {};
      this.hydrated = true;
    }
    return this.db;
  }

  private flush(): void {
    void runtimeContext?.globalState.update(STORAGE_KEY, this.db);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  set(key: string, value: any, expires?: Date | number): void {
    this.load();
    this.db[key] = {
      created: new Date().toISOString(),
      value,
      expires: expires instanceof Date ? expires.getTime() : expires,
    };
    this.flush();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(key: string, raw?: boolean): any {
    const item = this.load()[key];
    if (item?.expires && Date.now() > item.expires) {
      this.delete(key);
      return undefined;
    }
    return raw ? item : item?.value;
  }

  getAllKeys(): string[] {
    return Object.keys(this.load());
  }

  delete(key: string): void {
    this.load();
    delete this.db[key];
    this.flush();
  }

  clearAll(): void {
    this.db = {};
    this.hydrated = true;
    this.flush();
  }
}

export const storage = new PluginStorage();

// lnreader exposes these as browser-only stubs; plugins only ever read them.
class EmptyStorage {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(): Record<string, any> {
    return {};
  }
}
export const localStorage = new EmptyStorage();
export const sessionStorage = new EmptyStorage();

export const NovelStatus = {
  Ongoing: 'Ongoing',
  Completed: 'Completed',
  OnHiatus: 'On Hiatus',
  Cancelled: 'Cancelled',
  Unknown: 'Unknown',
  Licensed: 'Licensed',
  PublishingFinished: 'Publishing Finished',
} as const;

export const FilterTypes = {
  Picker: 'Picker',
  CheckboxGroup: 'CheckboxGroup',
  Switch: 'Switch',
  TextInput: 'TextInput',
  ExcludableCheckboxGroup: 'ExcludableCheckboxGroup',
  XCheckboxGroup: 'ExcludableCheckboxGroup',
} as const;

export const defaultCover =
  'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ac/No_image_available.svg/600px-No_image_available.svg.png';

export function isUrlAbsolute(url: string): boolean {
  return /^(https?:)?\/\//i.test(url);
}
