import { readFile, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SITE_DIR = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(SITE_DIR, 'index.html');
const CONFIG_PATH = path.join(SITE_DIR, 'site-config.json');

function normalizeHttpsUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(String(value).trim());
    if (url.protocol !== 'https:') return '';
    url.hash = '';
    url.search = '';
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
    return url.href;
  } catch {
    return '';
  }
}

export function resolveSiteUrl(env = {}) {
  const explicit = normalizeHttpsUrl(env.SITE_URL || env.URL || env.CF_PAGES_URL || '');
  if (explicit) return explicit;

  const repository = String(env.GITHUB_REPOSITORY || '');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) return '';
  const [owner, repo] = repository.split('/');
  const ownerSite = `${owner}.github.io`.toLowerCase() === repo.toLowerCase();
  return normalizeHttpsUrl(`https://${owner}.github.io/${ownerSite ? '' : `${repo}/`}`);
}

export function buildSiteConfig(env = {}) {
  const repository = String(env.GITHUB_REPOSITORY || '').trim();
  const validRepository = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ? repository : '';
  const siteUrl = resolveSiteUrl(env);
  return {
    repository: validRepository,
    repositoryUrl: validRepository ? `https://github.com/${validRepository}` : '',
    releasesUrl: validRepository ? `https://github.com/${validRepository}/releases` : '',
    changelogUrl: validRepository ? `https://github.com/${validRepository}/blob/main/CHANGELOG.md` : '',
    siteUrl,
  };
}

function validDateOnly(value){
  const text=String(value||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return '';
  const parsed=new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==text?'':text;
}

export function resolveLastModified(env = {}, existingSitemap = ''){
  const explicit=validDateOnly(env.SITE_LAST_MODIFIED);
  if(explicit)return explicit;
  const epochText=String(env.SOURCE_DATE_EPOCH||'').trim();
  if(/^\d+$/.test(epochText)){
    const epoch=Number(epochText);
    const date=new Date(epoch*1000);
    if(Number.isFinite(epoch)&&!Number.isNaN(date.getTime()))return date.toISOString().slice(0,10);
  }
  const existing=String(existingSitemap).match(/<lastmod>([^<]+)<\/lastmod>/i)?.[1];
  return validDateOnly(existing)||new Date().toISOString().slice(0,10);
}

export async function prepareSite(env = process.env, siteDir = SITE_DIR) {
  const htmlPath = path.join(siteDir, 'index.html');
  const configPath = path.join(siteDir, 'site-config.json');
  const config = buildSiteConfig(env);
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);

  let html = await readFile(htmlPath, 'utf8');
  html = html.replace(/\s*<link rel="canonical" href="[^"]*">/i, '');
  html = html.replace(/\s*<meta property="og:url" content="[^"]*">/i, '');
  const socialImage = config.siteUrl ? new URL('social-preview.png', config.siteUrl).href : 'social-preview.png';
  html = html.replace(/<meta property="og:image" content="[^"]*">/i, `<meta property="og:image" content="${socialImage}">`);
  html = html.replace(/<meta name="twitter:image" content="[^"]*">/i, `<meta name="twitter:image" content="${socialImage}">`);

  if (config.siteUrl) {
    const sitemapPath = path.join(siteDir, 'sitemap.xml');
    const existingSitemap = await readFile(sitemapPath, 'utf8').catch(() => '');
    const lastModified = resolveLastModified(env, existingSitemap);
    const canonical = `<link rel="canonical" href="${config.siteUrl}">`;
    const ogUrl = `<meta property="og:url" content="${config.siteUrl}">`;
    html = html.replace('</head>', `  ${canonical}\n  ${ogUrl}\n</head>`);
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${config.siteUrl}</loc>\n    <lastmod>${lastModified}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`;
    await writeFile(sitemapPath, sitemap);
    await writeFile(path.join(siteDir, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${new URL('sitemap.xml', config.siteUrl).href}\n`);
  } else {
    await rm(path.join(siteDir, 'sitemap.xml'), { force: true });
    await writeFile(path.join(siteDir, 'robots.txt'), 'User-agent: *\nAllow: /\n');
  }

  await writeFile(htmlPath, html);
  console.log(`Prepared site metadata for ${config.siteUrl || 'an unconfigured domain'}${config.repository ? ` · ${config.repository}` : ''}.`);
  return config;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareSite();
}
