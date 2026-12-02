# Changelog

All notable changes to VScroll will be documented in this file.

## [0.1.3] - 2026-12-02

### Added
- **Mark read from the Library.** Chapters get an inline check button (and a
  right-click entry) to mark them read, or unread when read chapters are shown.
- **Bulk marking.** Select several chapters (Ctrl/Shift+click) and mark them all
  read or unread at once; on a novel, the same entries mark all its chapters.
- **Mark Previous as Read** on a chapter's right-click menu marks every chapter
  before it as read.

### Changed
- **Reader actions moved to the right-click menu.** The button bar (Prev, Mark
  read, Open in browser, Next) and the chapter heading are gone: the breadcrumbs
  already name the chapter. Right-click the text for Previous/Next Chapter, Mark
  Chapter as Read and Open Chapter in Browser; they are also in the Command
  Palette while a chapter tab is active. `J`/`K` and the arrows still navigate.

## [0.1.2] - 2026-11-30

### Added
- **Next marks the chapter read.** Moving on with Next (button, `j` or `→`)
  marks the current chapter as read before opening the next one.
- **Read chapters are hidden in the library by default.** An eye button in the
  Library title bar toggles them back on (and off); the choice is remembered.
  Chapters keep their list numbers when others are hidden, and each novel shows
  `unread/total`.
- `vscroll.scrollSpeed` setting for the reader's mouse-wheel speed.

### Changed
- Chapters open as editor tabs (custom editor on `*.vscroll`), so they can be
  dragged into any group or split and come back after a reload.
- Reader font defaults follow the Claude Code chat font.

## [0.1.1] - 2026-08-25

### Removed
- Right-side minimap in the reader. The chapter now uses the full editor
  width, with the editor's own scrollbar for position.

## [0.1.0] - 2026-08-25

### Changed
- **Plugin install now works in a packaged extension.** Installing no longer
  writes TypeScript into the source tree and no longer needs the vscroll
  workspace open, a recompile, or a window reload — it downloads the compiled
  bundle lnreader already publishes, runs it in a sandboxed `require`, and
  stores it under the extension's global storage. Installed plugins survive
  extension updates and become usable the moment they install.
- The available-plugin list comes from lnreader's published
  `.dist/plugins.json` manifest (one request, 275 plugins) instead of walking
  the GitHub Contents API per language, which was slow and rate-limited.

### Added
- `vscroll.pluginsBranch` setting to pick which `lnreader/lnreader-plugins`
  publish branch to install from.
- Plugin runtime surface widened to what real plugins actually import:
  `fetchText`, `fetchFile`, `NovelStatus`, `FilterTypes`, `defaultCover`,
  `isUrlAbsolute`, `localStorage`/`sessionStorage`, and `storage` with
  lnreader's `set(key, value, expires)` / `get(key, raw)` semantics.

### Removed
- Dev-mode-only installer: `src/plugins/installed/` and `lnreader-shims.ts`.
  Plugins that were installed that way need reinstalling from the Plugins view.

## [0.0.1] - 2026-04-30

### Added
- Library tree view (Activity Bar) with persistent novels and chapters.
- Reader webview that opens chapters in a regular editor tab, themed with
  the editor's font, foreground, and background colors.
- Right-side minimap that mirrors the chapter, with a draggable viewport
  indicator (click or drag to scroll).
- Built-in **Novel Fire** plugin with search, full ToC, and chapter parsing.
- Plugins tree view with `Installed` and `Available` sections.
- One-click install of any plugin from `lnreader/lnreader-plugins`
  (108 plugins across 15 languages). Installer downloads the source,
  rewrites lnreader-specific imports to vscroll shims, and registers the
  plugin via an adapter.
- `VScroll: Read URL` command for arbitrary web articles, using Mozilla
  Readability for content extraction.
- Mark-read tracking, prev/next navigation, keyboard shortcuts
  (`J`/`→` next, `K`/`←` prev).
- Settings: `vscroll.userAgent`, `vscroll.fontSize`, `vscroll.fontFamily`,
  `vscroll.maxWidth`.
