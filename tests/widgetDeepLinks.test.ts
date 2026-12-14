import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join, relative} from 'node:path';

/**
 * Where the widgets send you.
 *
 * A widget's URL is handled by Expo Router's own linking config, so there is no
 * redirect layer in the app to keep in step — the path in the Swift has to be a
 * real route. When it isn't, nothing errors: the app opens on whatever screen
 * it was last on, and the engineer concludes the widget is broken.
 *
 * So these are checked against the route tree on disk.
 */
const root = join(__dirname, '..');
const appDir = join(root, 'app');

function routeFiles(dir: string): string[] {
  return readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(full);
    return entry.name.endsWith('.tsx') ? [relative(appDir, full)] : [];
  });
}

/** `(app)/(tabs)/jobs/[id]/index.tsx` → `jobs/[id]` */
function routePath(file: string): string {
  return file
    .replace(/\.tsx$/, '')
    .split('/')
    .filter(seg => !seg.startsWith('(') && seg !== '_layout')
    .filter((seg, i, all) => !(seg === 'index' && i === all.length - 1))
    .join('/');
}

const ROUTES = routeFiles(appDir)
  .filter(f => !f.endsWith('_layout.tsx'))
  .map(routePath);

function routeExists(path: string): boolean {
  const wanted = path.split('/').filter(Boolean);
  return ROUTES.some(route => {
    const segments = route.split('/').filter(Boolean);
    if (segments.length !== wanted.length) return false;
    return segments.every((seg, i) =>
      // A dynamic segment matches anything, including Swift interpolation.
      (seg.startsWith('[') && seg.endsWith(']')) || seg === wanted[i]);
  });
}

/** Every gaspilot:// link in the widget sources, as router paths. */
function widgetLinks(): {file: string; url: string; path: string}[] {
  const files = readdirSync(join(root, 'targets/widgets'))
    .filter(name => name.endsWith('.swift'));
  return files.flatMap(file => {
    const source = readFileSync(join(root, 'targets/widgets', file), 'utf8');
    return [...source.matchAll(/gaspilot:\/\/([^"]*)/g)].map(m => ({
      file,
      url: `gaspilot://${m[1]}`,
      // Swift interpolation stands in for whatever id is being opened.
      path: m[1].replace(/\\\([^)]*\)/g, ':id'),
    }));
  });
}

test('the widgets link somewhere', () => {
  const links = widgetLinks();
  assert.ok(links.length >= 5, `only found ${links.length} links`);
  assert.ok(ROUTES.includes('invoice'), 'route scan found nothing — has app/ moved?');
});

test('every widget link resolves to a real route', () => {
  for (const {file, url, path} of widgetLinks()) {
    assert.ok(
      routeExists(path),
      `${file} links to ${url}, which is not a route. ` +
      'Expo Router will silently open the app on its last screen instead.',
    );
  }
});

test('the links use the app scheme declared in app.json', () => {
  const {expo} = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
  assert.equal(expo.scheme, 'gaspilot');
});

test('no widget link points at a route behind a paywall-only flow', () => {
  // Not a correctness guard so much as a note to the next person: the home
  // screen is the one place a tap must always land somewhere usable, so the
  // links stay on hubs and detail screens rather than deep inside a form.
  for (const {file, path} of widgetLinks()) {
    assert.ok(
      !/review-sign|final-checks/.test(path),
      `${file} links into the middle of a form flow (${path})`,
    );
  }
});
