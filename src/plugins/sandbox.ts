import {
  FilterTypes,
  NovelStatus,
  defaultCover,
  fetchApi,
  fetchFile,
  fetchProto,
  fetchText,
  isUrlAbsolute,
  localStorage,
  sessionStorage,
  storage,
} from './runtime';
import { LnreaderLikePlugin } from './adapter';

// lnreader publishes plugins as CommonJS modules compiled against `@libs/*` and
// `@/*` aliases that only exist inside its own app. Those aliases are just
// re-export shuffles over one small library, so we hand the whole surface to
// any of them and let real packages fall through to our own node_modules.
const LNREADER_LIB = {
  fetchApi,
  fetchText,
  fetchFile,
  fetchProto,
  NovelStatus,
  FilterTypes,
  defaultCover,
  isUrlAbsolute,
  storage,
  localStorage,
  sessionStorage,
};

function pluginRequire(specifier: string): unknown {
  if (specifier === '@libs/aes') {
    return { gcm: requireOrThrow('@noble/ciphers/aes.js', specifier).gcm };
  }
  if (specifier.startsWith('@libs/') || specifier.startsWith('@/')) {
    return LNREADER_LIB;
  }
  return requireOrThrow(specifier, specifier);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function requireOrThrow(specifier: string, shownAs: string): any {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(specifier);
  } catch {
    throw new Error(`This plugin needs the "${shownAs}" module, which VScroll does not bundle.`);
  }
}

/**
 * Runs a compiled lnreader plugin and returns the instance it default-exports.
 * Throws if the code does not evaluate to something we can drive.
 */
export function evaluatePlugin(code: string, shownAs: string): LnreaderLikePlugin {
  const module = { exports: {} as Record<string, unknown> };
  try {
    const factory = new Function('require', 'module', 'exports', code);
    factory.call(module.exports, pluginRequire, module, module.exports);
  } catch (err) {
    throw new Error(`${shownAs} failed to load: ${err instanceof Error ? err.message : String(err)}`);
  }

  const instance = (module.exports.default ?? module.exports) as LnreaderLikePlugin;
  if (!instance?.id || typeof instance.parseChapter !== 'function') {
    throw new Error(`${shownAs} is not a valid lnreader plugin.`);
  }
  return instance;
}
