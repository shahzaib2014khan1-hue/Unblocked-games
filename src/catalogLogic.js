/**
 * Validates that an iframe URL is a safe relative path or https/http URL.
 * Rejects javascript:, data:, vbscript:, or malformed schemes.
 * @param {string} rawUrl
 * @returns {boolean}
 */
export function isSafeIframeUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;

  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }

  if (trimmed.startsWith('./')) {
    return trimmed.length > 2;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Extracts iframe src, title, and attributes from an HTML <iframe> string
 * stored in games.json, or from a direct URL input.
 * @param {string} input
 * @param {string} [fallbackTitle]
 */
export function parseIframeDefinition(input, fallbackTitle = 'Unblocked Game') {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;

  if (!trimmed.toLowerCase().includes('<iframe')) {
    if (!isSafeIframeUrl(trimmed)) return null;
    return {
      src: trimmed,
      title: fallbackTitle,
      allowFullscreen: true,
      allow: 'fullscreen',
    };
  }

  const srcMatch = trimmed.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const rawSrc = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? '').trim();

  if (!isSafeIframeUrl(rawSrc)) {
    return null;
  }

  const titleMatch = trimmed.match(/\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const allowMatch = trimmed.match(/\ballow\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const hasAllowFullscreen = /\ballowfullscreen\b/i.test(trimmed);

  return {
    src: rawSrc,
    title: (titleMatch?.[1] ?? titleMatch?.[2] ?? fallbackTitle).trim() || fallbackTitle,
    allowFullscreen: hasAllowFullscreen,
    allow: (allowMatch?.[1] ?? allowMatch?.[2] ?? 'fullscreen').trim() || 'fullscreen',
  };
}

/**
 * Builds a canonical <iframe> tag string for storing in games.json.
 * @param {string} src
 * @param {string} title
 * @returns {string}
 */
export function buildIframeTag(src, title) {
  const cleanSrc = src.trim().replace(/"/g, '&quot;');
  const cleanTitle = title.trim().replace(/"/g, '&quot;');
  return `<iframe src="${cleanSrc}" title="${cleanTitle}" loading="lazy" allow="fullscreen" allowfullscreen></iframe>`;
}

/**
 * Filters and sorts games by active category/saved tab, search query, and sort mode.
 * @param {Array<object>} games
 * @param {{ category: string, query: string, favoriteIds: Set<string>|Array<string>, sort: string }} options
 */
export function filterGames(games, options) {
  const favSet =
    options.favoriteIds instanceof Set
      ? options.favoriteIds
      : new Set(options.favoriteIds);
  const needle = options.query.trim().toLowerCase();

  const filtered = games.filter((game) => {
    if (options.category === 'Saved') {
      if (!favSet.has(game.id)) return false;
    } else if (options.category !== 'All') {
      if (game.category.toLowerCase() !== options.category.toLowerCase()) {
        return false;
      }
    }

    if (!needle) return true;
    return (
      game.title.toLowerCase().includes(needle) ||
      game.category.toLowerCase().includes(needle) ||
      game.description.toLowerCase().includes(needle)
    );
  });

  const sorted = [...filtered];
  if (options.sort === 'title') {
    sorted.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    sorted.sort((a, b) => {
      if (Boolean(a.featured) !== Boolean(b.featured)) {
        return a.featured ? -1 : 1;
      }
      return 0;
    });
  }

  return sorted;
}

/**
 * Validates user-submitted game form inputs before creating a game entry.
 * @param {{ title: string, category: string, iframeInput: string, description: string, controls: string }} input
 */
export function validateCustomGameInput(input) {
  const title = input.title.trim();
  if (title.length < 2) {
    return { valid: false, error: 'Enter a game title (at least 2 characters).' };
  }

  const parsed = parseIframeDefinition(input.iframeInput, title);
  if (!parsed) {
    return {
      valid: false,
      error: 'Enter a valid https:// URL, /games/ path, or <iframe> embed code.',
    };
  }

  const slugBase = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const id = `${slugBase || 'custom-game'}-${Date.now().toString(36)}`;

  const category = ['Arcade', 'Puzzle', 'Action'].includes(input.category)
    ? input.category
    : 'Arcade';

  return {
    valid: true,
    entry: {
      id,
      title,
      category,
      description:
        input.description.trim() ||
        'Custom unblocked iframe game added to your local JSON catalog.',
      controls: input.controls.trim() || 'Keyboard or Mouse inside game frame',
      thumbnail: 'svg:custom-arcade',
      featured: false,
      iframe: buildIframeTag(parsed.src, title),
      isCustom: true,
    },
  };
}

/**
 * Resolves root-relative catalog URLs (such as /games/... and /src/assets/...)
 * so they work at domain root, on GitHub Pages subpaths (/repo/), and raw branch roots.
 * @param {string | null | undefined} rawUrl
 * @param {{ assetBase?: string, gamesBase?: string }} [options]
 * @returns {string}
 */
export function resolveAppAssetUrl(rawUrl, { assetBase = './', gamesBase = './' } = {}) {
  const value = String(rawUrl || '').trim();
  if (!value || value.startsWith('svg:') || /^https?:\/\//i.test(value)) {
    return value;
  }
  if (value.startsWith('/games/')) {
    return `${gamesBase}games/${value.slice('/games/'.length)}`;
  }
  if (value.startsWith('/src/')) {
    return `${assetBase}src/${value.slice('/src/'.length)}`;
  }
  if (value.startsWith('/')) {
    return `${assetBase}${value.slice(1)}`;
  }
  return value;
}
