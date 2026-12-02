# VScroll

Read light novels and web articles inside VS Code.

VScroll adds an activity-bar panel with two views:

- **Library** — a tree of novels and chapters you've added. Click a chapter to open the reader in a regular editor tab.
- **Plugins** — list of available content sources from the [lnreader-plugins](https://github.com/lnreader/lnreader-plugins) GitHub repo, installable with one click.

A **NovelFire** plugin ships built-in. Anything else is fetched from GitHub on demand and
installed into the extension's global storage — no source checkout, no recompile, no reload.

## Features

- Reader webview rendered in the editor area, themed to your VS Code colors. No toolbar: right-click the text for Previous/Next, Mark as Read and Open in Browser. Keyboard shortcuts: `J` / `→` next, `K` / `←` prev, `Ctrl+F` find in chapter.
- Per-source chapter extraction via plugins (clean HTML, no ads).
- Fallback to Mozilla Readability for arbitrary URLs (`VScroll: Read URL`).
- Persistent library across sessions (stored in `globalState`).
- Mark-read tracking per chapter: mark read/unread from the Library (one, a multi-selection, or a whole novel), or mark every chapter before one as read.
- Configurable reader font, size, and max width.
- One-click install of any of the 275 plugins published by `lnreader/lnreader-plugins`
  (English and 14 other languages), in a packaged install as well as from source.

## Quick start

```bash
git clone <this-repo> vscroll
cd vscroll
npm install
code .
```

Then press **F5** to launch the Extension Development Host. In the new window:

1. Click the book icon in the activity bar.
2. **Plugins** → "Available" → expand a language → click a plugin row to install it.
3. **Plugins** → "Installed" → click a plugin to browse / search it.
4. Pick a result → it's saved to your library with all chapters.
5. **Library** → click a chapter to read.

To use it as a normal extension instead: `npx @vscode/vsce package` then
`code --install-extension vscroll-<version>.vsix`.

## Commands

| Command | What it does |
|---|---|
| `VScroll: Add Novel` | Add manually by URL or via a plugin search |
| `VScroll: Read URL` | Open any web article via Readability |
| `VScroll: Browse Plugin` | Search & add novels from an installed plugin |
| `VScroll: Install Plugin` | Fetch a plugin from GitHub and install it |
| `VScroll: Refresh Available Plugins` | Re-fetch the GitHub plugin list (cache: 1h) |

## Settings

| Key | Default | Notes |
|---|---|---|
| `vscroll.userAgent` | `Mozilla/5.0 (compatible; VScroll/0.1)` | Used for all outbound fetches |
| `vscroll.fontSize` | `0` | Reader font size (px). `0` matches the Claude Code chat font size |
| `vscroll.fontFamily` | `""` | Reader font. Empty matches the Claude Code chat font |
| `vscroll.maxWidth` | `800` | Reader max content width (px) |
| `vscroll.pluginsBranch` | `plugins/v3.0.0` | Branch of `lnreader/lnreader-plugins` to install from |

## How plugin install works

lnreader publishes its plugins already compiled: the `plugins/v<version>` branch of
`lnreader/lnreader-plugins` holds a `.dist/plugins.json` manifest plus one self-contained
CommonJS bundle per plugin. VScroll consumes exactly that, the same way the lnreader app does.

1. The Plugins view fetches `.dist/plugins.json` (one request, cached 1h) and groups it by language.
2. Clicking install:
   - Downloads the compiled `.js` bundle named in the manifest.
   - Runs it in `sandbox.ts`, which supplies a `require` that maps every `@libs/*` and `@/*`
     alias to VScroll's runtime (`fetchApi`, `storage`, `NovelStatus`, `FilterTypes`,
     `defaultCover`, `isUrlAbsolute`) and lets real packages — `cheerio`, `htmlparser2`,
     `dayjs`, `@noble/ciphers` — resolve from the extension's own `node_modules`.
   - Only once it evaluates to a usable plugin does the bundle get written to
     `<globalStorage>/plugins/<id>.js` and recorded in `installed.json`.
   - The adapted plugin is pushed onto the live plugin list, so it is usable immediately.
3. On the next activation, `loadInstalledPlugins()` replays `installed.json` from disk.

Installed plugins live outside the extension folder, so they survive extension updates, and
uninstall is a file delete. **Plugin code is third-party JavaScript that runs in the extension
host with full Node privileges** — the same trust model as lnreader itself.

## Project layout

```
src/
├── extension.ts             ← activation + command registration
├── library.ts               ← TreeDataProvider for novels/chapters, storage
├── reader.ts                ← WebviewPanel + chapter rendering, single-instance
├── pluginsTree.ts           ← TreeDataProvider for installed/available plugins
└── plugins/
    ├── types.ts             ← VScrollPlugin interface (search/parseNovel/parseChapter)
    ├── runtime.ts           ← the @libs/* surface plugins see: fetchApi, storage, constants
    ├── sandbox.ts           ← runs a compiled lnreader bundle with a mapped `require`
    ├── adapter.ts           ← Adapts an lnreader plugin to VScrollPlugin
    ├── registry.ts          ← Lists available plugins from the published manifest (cached 1h)
    ├── installer.ts         ← Download → verify → write to <globalStorage>/plugins/
    ├── index.ts             ← Live plugin list: built-ins + installed
    └── novelfire.ts         ← Built-in plugin (manually ported)
```

Installed plugins are *not* in the source tree:

```
<globalStorage>/plugins/
├── installed.json          ← what is installed (id, name, site, version, source url)
└── <id>.js                 ← the compiled bundle, as published by lnreader
```

## Writing a built-in plugin

Implement `VScrollPlugin` from `src/plugins/types.ts`:

```ts
export interface VScrollPlugin {
  id: string;
  name: string;
  site: string;
  searchNovels(term: string, page?: number): Promise<NovelItem[]>;
  parseNovel(path: string): Promise<SourceNovel>;
  parseChapter(path: string): Promise<string>;
}
```

`path` is whatever opaque identifier your plugin uses internally — usually a site-relative URL fragment. The chapter `path` round-trips back through `parseChapter()`.

Add the export to `src/plugins/index.ts`'s `builtins` array.

## Roadmap

- "Popular" browse mode that calls `popularNovels()` with default filters when supported.
- Cover thumbnails in the library tree.
- Reading progress (scroll position per chapter).
- EPUB export of saved chapters.
- Plugin settings UI (`pluginSettings` / filters are ignored beyond their defaults).
- Bundle with esbuild before publishing (current `node_modules` ship is huge — `jsdom` alone is ~5 MB).

## License

MIT.
