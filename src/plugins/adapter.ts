import { NovelItem, SourceNovel, VScrollPlugin } from './types';

export interface LnreaderLikePlugin {
  id: string;
  name: string;
  site: string;
  version?: string;
  searchNovels?: (term: string, page: number) => Promise<NovelItem[]>;
  popularNovels?: (
    page: number,
    options: { showLatestNovels?: boolean; filters: Record<string, unknown> },
  ) => Promise<NovelItem[]>;
  parseNovel: (path: string) => Promise<SourceNovel>;
  parseChapter: (path: string) => Promise<string>;
  filters?: Record<string, { value: unknown }>;
}

export function adaptLnreaderPlugin(p: LnreaderLikePlugin): VScrollPlugin {
  return {
    id: p.id,
    name: p.name,
    site: p.site,
    async searchNovels(term: string, page = 1) {
      if (typeof p.searchNovels === 'function') {
        const hits = await p.searchNovels(term, page);
        if (hits.length > 0) return hits;
        // Some sites keep a working catalogue endpoint long after their search
        // endpoint has gone quietly dead (WuxiaWorld returns an empty result set
        // for every term). Browsing and filtering locally still finds the novel.
        if (typeof p.popularNovels === 'function') {
          return filterByTerm(await runPopular(p, page), term);
        }
        return hits;
      }
      if (typeof p.popularNovels === 'function') {
        return filterByTerm(await runPopular(p, page), term);
      }
      throw new Error(`${p.name} does not support browse/search.`);
    },
    parseNovel: (path) => p.parseNovel(path),
    parseChapter: (path) => p.parseChapter(path),
  };
}

async function runPopular(p: LnreaderLikePlugin, page: number): Promise<NovelItem[]> {
  const filters = p.filters ? synthesizeDefaultFilters(p.filters) : {};
  return p.popularNovels!(page, { showLatestNovels: false, filters });
}

function synthesizeDefaultFilters(
  filterDef: Record<string, { value: unknown }>,
): Record<string, { value: unknown }> {
  const out: Record<string, { value: unknown }> = {};
  for (const [key, def] of Object.entries(filterDef)) {
    out[key] = { value: def.value };
  }
  return out;
}

function filterByTerm(novels: NovelItem[], term: string): NovelItem[] {
  const needle = normalize(term);
  if (!needle) return novels;
  return novels.filter((n) => normalize(n.name).includes(needle));
}

// Titles differ from what people type by apostrophe style and punctuation
// ("A Record of a Mortal’s Journey" vs "mortal's journey"), so compare on
// letters and digits only.
function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
