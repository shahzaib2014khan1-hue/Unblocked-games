import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIframeTag,
  filterGames,
  isSafeIframeUrl,
  parseIframeDefinition,
  resolveAppAssetUrl,
  validateCustomGameInput,
} from './catalogLogic.js';

const SAMPLE_GAMES = [
  {
    id: 'brick-breaker',
    title: 'Brick Breaker',
    category: 'Arcade',
    description: 'Paddle and ball action',
    controls: 'Arrows',
    thumbnail: '/cover.jpg',
    featured: true,
    iframe: '<iframe src="/games/brick-breaker.html" title="Brick Breaker" allowfullscreen></iframe>',
  },
  {
    id: 'tile-merge',
    title: 'Tile Merge 2048',
    category: 'Puzzle',
    description: 'Slide and combine tiles',
    controls: 'WASD',
    thumbnail: '/cover2.jpg',
    featured: false,
    iframe: '<iframe src="/games/tile-merge.html" title="Tile Merge 2048" allowfullscreen></iframe>',
  },
  {
    id: 'asteroid-drift',
    title: 'Asteroid Drift',
    category: 'Action',
    description: 'Space shooter',
    controls: 'Space',
    thumbnail: '/cover3.jpg',
    featured: false,
    iframe: '<iframe src="/games/asteroid-drift.html" title="Asteroid Drift" allowfullscreen></iframe>',
  },
];

test('isSafeIframeUrl accepts relative paths and https/http URLs while blocking dangerous schemes', () => {
  assert.equal(isSafeIframeUrl('/games/brick-breaker.html'), true);
  assert.equal(isSafeIframeUrl('./games/brick-breaker.html'), true);
  assert.equal(isSafeIframeUrl('https://example.com/embed/game'), true);
  assert.equal(isSafeIframeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeIframeUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeIframeUrl('//evil.com/embed'), false);
  assert.equal(isSafeIframeUrl('   '), false);
});

test('parseIframeDefinition extracts src and attributes from JSON iframe string or raw URL', () => {
  const fromHtml = parseIframeDefinition(
    '<iframe src="/games/brick-breaker.html" title="Brick Breaker" allow="fullscreen" allowfullscreen></iframe>'
  );
  assert.deepEqual(fromHtml, {
    src: '/games/brick-breaker.html',
    title: 'Brick Breaker',
    allowFullscreen: true,
    allow: 'fullscreen',
  });

  const fromUrl = parseIframeDefinition('https://arcade.example.org/play', 'Fallback');
  assert.deepEqual(fromUrl, {
    src: 'https://arcade.example.org/play',
    title: 'Fallback',
    allowFullscreen: true,
    allow: 'fullscreen',
  });

  assert.equal(
    parseIframeDefinition('<iframe src="javascript:alert(1)"></iframe>'),
    null
  );
});

test('filterGames filters by category, search query, saved favorites, and sort order', () => {
  const all = filterGames(SAMPLE_GAMES, {
    category: 'All',
    query: '',
    favoriteIds: [],
    sort: 'featured',
  });
  assert.equal(all.length, 3);
  assert.equal(all[0].id, 'brick-breaker');

  const puzzles = filterGames(SAMPLE_GAMES, {
    category: 'Puzzle',
    query: '',
    favoriteIds: [],
    sort: 'featured',
  });
  assert.deepEqual(puzzles.map((g) => g.id), ['tile-merge']);

  const saved = filterGames(SAMPLE_GAMES, {
    category: 'Saved',
    query: '',
    favoriteIds: ['asteroid-drift'],
    sort: 'featured',
  });
  assert.deepEqual(saved.map((g) => g.id), ['asteroid-drift']);

  const byTitle = filterGames(SAMPLE_GAMES, {
    category: 'All',
    query: '',
    favoriteIds: [],
    sort: 'title',
  });
  assert.deepEqual(byTitle.map((g) => g.id), ['asteroid-drift', 'brick-breaker', 'tile-merge']);
});

test('validateCustomGameInput validates required title and safe iframe embed/URL', () => {
  const invalidTitle = validateCustomGameInput({
    title: ' ',
    category: 'Arcade',
    iframeInput: '/games/test.html',
    description: '',
    controls: '',
  });
  assert.equal(invalidTitle.valid, false);

  const invalidUrl = validateCustomGameInput({
    title: 'Bad Game',
    category: 'Arcade',
    iframeInput: 'javascript:void(0)',
    description: '',
    controls: '',
  });
  assert.equal(invalidUrl.valid, false);

  const valid = validateCustomGameInput({
    title: 'Galaxy Pong',
    category: 'Arcade',
    iframeInput: '<iframe src="https://games.example.com/pong" allowfullscreen></iframe>',
    description: 'Two-paddle rally',
    controls: 'W/S Keys',
  });
  assert.equal(valid.valid, true);
  if (valid.valid) {
    assert.equal(valid.entry.title, 'Galaxy Pong');
    assert.equal(
      valid.entry.iframe,
      buildIframeTag('https://games.example.com/pong', 'Galaxy Pong')
    );
  }
});

test('resolveAppAssetUrl resolves root-relative paths for dist and raw GitHub Pages subpaths', () => {
  assert.equal(resolveAppAssetUrl('/games/ghost-ops.html'), './games/ghost-ops.html');
  assert.equal(
    resolveAppAssetUrl('/games/ghost-ops.html', { assetBase: './', gamesBase: './public/' }),
    './public/games/ghost-ops.html'
  );
  assert.equal(
    resolveAppAssetUrl('/src/assets/images/hero.jpg', { assetBase: './', gamesBase: './public/' }),
    './src/assets/images/hero.jpg'
  );
  assert.equal(resolveAppAssetUrl('svg:block-stacker'), 'svg:block-stacker');
  assert.equal(resolveAppAssetUrl('https://example.com/game'), 'https://example.com/game');
});
