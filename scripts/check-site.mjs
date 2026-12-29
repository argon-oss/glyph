// Enforce the shared argon-cdn v3 design bundle invariant on every published page.
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const siteDir = join(fileURLToPath(new URL('..', import.meta.url)), 'site');
const stylesheet = 'https://cdn.jsdelivr.net/gh/argon-oss/argon-cdn@v3/design/argon.css';
const pinnedLink = `<link rel="stylesheet" href="${stylesheet}">`;
const favicons = [
  'https://cdn.jsdelivr.net/gh/argon-oss/argon-cdn@v3/favicon/favicon.ico',
  'https://cdn.jsdelivr.net/gh/argon-oss/argon-cdn@v3/favicon/favicon-32.png',
  'https://cdn.jsdelivr.net/gh/argon-oss/argon-cdn@v3/favicon/favicon-16.png',
  'https://cdn.jsdelivr.net/gh/argon-oss/argon-cdn@v3/favicon/apple-touch-icon.png',
];
const faviconLinks = [
  `<link rel="icon" href="${favicons[0]}" sizes="any">`,
  `<link rel="icon" type="image/png" sizes="32x32" href="${favicons[1]}">`,
  `<link rel="icon" type="image/png" sizes="16x16" href="${favicons[2]}">`,
  `<link rel="apple-touch-icon" href="${favicons[3]}">`,
];

function walk(dir, suffix) {
  return readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path, suffix);
    return entry.isFile() && entry.name.endsWith(suffix) ? [path] : [];
  });
}

const violations = [];
for (const css of walk(siteDir, '.css')) {
  violations.push(`local CSS file in site/: ${css}`);
}

const pages = walk(siteDir, '.html').sort();
if (pages.length === 0) violations.push('no HTML pages found in site/');

for (const page of pages) {
  const text = readFileSync(page, 'utf8');
  const stylesheetLinks = text.match(/<link\s+rel="stylesheet"/g) ?? [];
  const pinnedLinks = text.split(pinnedLink).length - 1;
  if (stylesheetLinks.length !== 1 || pinnedLinks !== 1) {
    violations.push(`${page}: expected exactly one stylesheet link (${pinnedLink}), found ${stylesheetLinks.length} total and ${pinnedLinks} pinned`);
  }
  const localCss = text.match(/<link[^>]*href="(?:\.\/|\.\.\/|\/)[^"]*\.css/g) ?? [];
  for (const match of localCss) {
    violations.push(`${page}: local stylesheet href: ${match}`);
  }
  for (const link of faviconLinks) {
    if (!text.includes(link)) violations.push(`${page}: missing favicon link: ${link}`);
  }
}

if (violations.length > 0) {
  for (const violation of violations) console.error(`violation: ${violation}`);
  console.error(`site guard failed: ${violations.length} violation(s)`);
  process.exit(1);
}

console.log(`site guard passed: ${pages.length} pages`);
