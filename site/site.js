const $ = (id) => document.getElementById(id);
import { platformLabels, platformFromHints } from './platform-detect.js';
import { safeExternalDownloadUrl } from './download-safety.js';
import './motion.js';

const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const SUPPORTED_PLATFORMS = ['windows-x86','windows-x64','windows-arm64','linux-x64','linux-arm64','macos-x64','macos-arm64'];

async function detectDevice() {
  const hints = { platform: navigator.userAgentData?.platform || navigator.platform || '' };
  try {
    if (navigator.userAgentData?.getHighEntropyValues) {
      Object.assign(hints, await navigator.userAgentData.getHighEntropyValues(['architecture', 'bitness']));
    }
  } catch { /* Optional client hints are not supported in every browser. */ }

  const key = platformFromHints(hints, navigator.userAgent || '');
  const details = key ? platformLabels[key] : null;
  const [label, architectureDetail, icon] = details || [
    'Platform not identified',
    'This browser did not expose a reliable operating system and CPU architecture. Choose the exact target manually.',
    'OS',
  ];
  return {
    key,
    label,
    detail: architectureDetail,
    icon,
    hardware: key
      ? `${architectureDetail} · browser hints only; no CPU model, RAM or GPU is scanned`
      : 'Manual selection required · no architecture is guessed',
  };
}

async function loadJson(path) {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path} unavailable`);
  return response.json();
}

const safeUrl = safeExternalDownloadUrl;
function isVerifiedAsset(asset) {
  return Boolean(asset?.status === 'published' && safeUrl(asset.url) !== '#' && SHA256_PATTERN.test(String(asset.sha256 || '')));
}

function updateReleaseStatus(manifest, unavailable = false) {
  const root = $('release-status');
  if (!root) return;
  const published = SUPPORTED_PLATFORMS.filter(key => isVerifiedAsset(manifest?.assets?.[key])).length;
  const alternates = Object.values(manifest?.alternates || {}).flat().filter(isVerifiedAsset).length;
  const version = manifest?.version ? `Version ${manifest.version}` : 'Release information unavailable';
  root.classList.toggle('is-available', published > 0);
  root.classList.toggle('is-error', unavailable);
  root.querySelector('span').textContent = unavailable
    ? 'Could not load release information · refresh to retry'
    : `${version} · ${published}/${SUPPORTED_PLATFORMS.length} available platform builds · ${published + alternates} verified installer packages`;
}

function updateCompatibilityStatuses(manifest, unavailable = false) {
  document.querySelectorAll('[data-release-state]').forEach(node => {
    const asset = manifest?.assets?.[node.dataset.releaseState];
    const available = !unavailable && isVerifiedAsset(asset);
    node.textContent = unavailable ? 'Status unavailable' : (available ? 'Available' : 'Not published');
    node.classList.toggle('is-available', available);
    node.classList.remove('is-coming-soon');
  });
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function setBuild(device, manifest, key = device.key, manifestUnavailable = false) {
  const labelData = platformLabels[key] || null;
  const [label, detail, icon] = labelData || ['Platform not supported', 'No exact platform match is available.', 'BUILD'];
  const asset = key ? manifest?.assets?.[key] : null;
  const supportedTarget = Boolean(key && Object.hasOwn(manifest?.assets || {}, key));
  const available = !manifestUnavailable && isVerifiedAsset(asset);

  $('recommended-title').textContent = key && key === device.key ? 'Your recommended package' : 'Selected platform package';
  $('build-name').textContent = label;
  $('build-desc').textContent = asset?.format || detail;
  $('build-icon').textContent = icon;
  $('build-size').textContent = available ? (asset.size || 'Ready') : '—';

  const button = $('download-button');
  button.disabled = !available;
  $('download-label').textContent = available
    ? `Download for ${label}`
    : manifestUnavailable
      ? 'Release information unavailable'
      : supportedTarget
        ? 'Installer not published yet'
        : 'No installer for this CPU target';

  $('download-state').textContent = manifestUnavailable
    ? 'Release information could not be loaded. Check your connection and refresh this page.'
    : available
      ? `Version ${manifest.version} · SHA-256 checksum is published in the release manifest. This download matches ${label}.`
      : supportedTarget
        ? `${label} is recognized, but its exact installer is not published yet. Titan will not substitute x86, x64 or ARM64 installers for one another.`
        : `${label}: no matching release target is configured. Choose only a package built for this exact OS and CPU architecture.`;
  $('download-state').dataset.ready = String(available);

  updateReleaseStatus(manifest, manifestUnavailable);
  updateCompatibilityStatuses(manifest, manifestUnavailable);

  const checksumRow = $('checksum-row');
  const checksum = String(asset?.sha256 || '').trim();
  if (checksumRow) {
    checksumRow.hidden = !available;
    $('checksum-value').textContent = checksum;
    $('copy-checksum-button').onclick = async () => {
      try {
        await navigator.clipboard.writeText(checksum);
        $('download-state').textContent = 'SHA-256 checksum copied to clipboard.';
      } catch {
        $('download-state').textContent = 'Select the checksum text and copy it manually.';
      }
    };
  }

  button.onclick = () => {
    if (!available) return;
    // GitHub release assets are cross-origin; browsers may ignore the download attribute.
    // Navigate to the allowlisted asset and let GitHub return its attachment response.
    window.location.assign(safeUrl(asset.url));
  };

  const alternateRoot = $('alternate-downloads');
  const alternates = manifest?.alternates?.[key] || [];
  if (alternateRoot) {
    const ready = alternates.filter(isVerifiedAsset);
    alternateRoot.innerHTML = ready.length
      ? `<div class="alternate-title">Other formats</div>${ready.map(item => `<a class="alternate-link" href="${safeUrl(item.url)}" download="${escapeHtml(item.name || '')}" rel="noopener noreferrer"><span>${escapeHtml(item.format || item.name)}</span><small>${escapeHtml(item.size || 'Download')}</small></a>`).join('')}`
      : (key?.startsWith('linux-') ? '<div class="alternate-empty">The matching DEB package will appear here only after its checksum-verified release is published.</div>' : '');
  }
}

function configureRepositoryLinks(config = {}) {
  const repo = String(config.repository || '');
  const validRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo);
  const links = {
    repository: validRepo ? `https://github.com/${repo}` : '',
    releases: validRepo ? `https://github.com/${repo}/releases` : '',
    changelog: validRepo ? `https://github.com/${repo}/blob/main/CHANGELOG.md` : '',
  };
  for (const [kind, href] of Object.entries(links)) {
    const selector = kind === 'releases' ? '[data-release-link], [data-releases-link]' : `[data-${kind}-link]`;
    document.querySelectorAll(selector).forEach(link => {
      if (href) {
        link.href = href;
        link.hidden = false;
      } else {
        link.hidden = true;
        link.removeAttribute('href');
      }
    });
  }
}

async function init() {
  const device = await detectDevice();
  $('detected-title').textContent = device.label;
  $('detected-detail').textContent = device.hardware;
  $('detected-icon').textContent = device.icon;
  $('scan-state').textContent = device.key?.endsWith('-unknown') || !device.key ? 'MANUAL' : 'DETECTED';
  if (device.key && !device.key.endsWith('-unknown')) $('scan-state').classList.add('ready');

  let manifest;
  let manifestUnavailable = false;
  try {
    manifest = await loadJson('release-manifest.json');
  } catch {
    manifest = { version: '', channel: 'unavailable', assets: {}, alternates: {} };
    manifestUnavailable = true;
  }
  try {
    configureRepositoryLinks(await loadJson('site-config.json'));
  } catch {
    configureRepositoryLinks();
  }

  $('download-state').dataset.version = manifest.version || '';
  const compatibilityVersion = $('compatibility-version');
  if (compatibilityVersion) compatibilityVersion.textContent = String(manifest.version || 'UNRELEASED').replace(/^3\.0\.0-/i, '').toUpperCase();
  const releaseVersion = $('release-version');
  const releaseChannel = $('release-channel');
  if (releaseVersion) releaseVersion.textContent = `VERSION ${String(manifest.version || 'UNRELEASED').toUpperCase()}`;
  if (releaseChannel) releaseChannel.textContent = String(manifest.channel || 'preview').toUpperCase() + ' CHANNEL';
  setBuild(device, manifest, device.key, manifestUnavailable);

  $('all-builds-button').addEventListener('click', () => {
    const panel = $('all-builds');
    const opening = panel.hidden;
    panel.hidden = !opening;
    $('all-builds-button').setAttribute('aria-expanded', String(opening));
    $('all-builds-button').innerHTML = opening ? 'Hide other platforms <span aria-hidden="true">⌃</span>' : 'Choose another platform <span aria-hidden="true">⌄</span>';
  });

  document.querySelectorAll('[data-platform]').forEach(button => button.addEventListener('click', () => {
    setBuild(device, manifest, button.dataset.platform, manifestUnavailable);
    $('all-builds').hidden = true;
    $('all-builds-button').setAttribute('aria-expanded', 'false');
    $('all-builds-button').innerHTML = 'Choose another platform <span aria-hidden="true">⌄</span>';
    $('platforms').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
}


function playIntroSequence() {
  const intro = $('intro-screen');
  if (!intro) return;

  const skip = $('intro-skip');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let closing = false;
  let finishTimer = 0;
  let hideTimer = 0;

  const closeIntro = () => {
    if (closing) return;
    closing = true;
    window.clearTimeout(finishTimer);
    intro.classList.add('is-leaving');
    intro.setAttribute('aria-hidden', 'true');
    if (skip) skip.disabled = true;

    hideTimer = window.setTimeout(() => {
      intro.hidden = true;
      document.body.classList.remove('intro-playing');
      document.removeEventListener('keydown', handleIntroKey);
      if (document.activeElement === skip) {
        document.querySelector('.header-cta')?.focus({ preventScroll: true });
      }
    }, reducedMotion ? 40 : 560);
  };

  const handleIntroKey = event => {
    if (event.key === 'Escape') {
      closeIntro();
      return;
    }
    // The skip control is the only focusable element while the intro is modal.
    if (event.key === 'Tab' && skip) {
      event.preventDefault();
      skip.focus({ preventScroll: true });
    }
  };

  intro.hidden = false;
  intro.setAttribute('aria-hidden', 'false');
  document.body.classList.add('intro-playing');
  document.addEventListener('keydown', handleIntroKey);
  skip?.addEventListener('click', closeIntro, { once: true });
  skip?.focus({ preventScroll: true });

  // The progress line is part of the intro sequence, not a real model-load indicator.
  finishTimer = window.setTimeout(closeIntro, reducedMotion ? 650 : 3850);
}

function setupMobileNavigation() {
  const toggle = $('mobile-menu-toggle');
  const panel = $('mobile-navigation');
  if (!toggle || !panel) return;
  const close = () => {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open navigation');
    toggle.classList.remove('is-open');
  };
  toggle.addEventListener('click', () => {
    const opening = panel.hidden;
    panel.hidden = !opening;
    toggle.setAttribute('aria-expanded', String(opening));
    toggle.setAttribute('aria-label', opening ? 'Close navigation' : 'Open navigation');
    toggle.classList.toggle('is-open', opening);
  });
  panel.querySelectorAll('a').forEach(link => link.addEventListener('click', close));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
}

playIntroSequence();
setupMobileNavigation();
init().catch(error => {
  $('detected-title').textContent = 'Select your platform';
  $('detected-detail').textContent = error.message || 'Try a supported desktop or mobile browser.';
  $('scan-state').textContent = 'MANUAL';
});


function setupSectionNavigation() {
  const links = [...document.querySelectorAll('.main-nav a[href^="#"], .mobile-nav a[href^="#"]')];
  if (!links.length || !('IntersectionObserver' in window)) return;

  const targets = [...new Set(links.map(link => {
    const id = link.getAttribute('href')?.slice(1);
    return id ? document.getElementById(id) : null;
  }).filter(Boolean))];
  if (!targets.length) return;

  const setCurrent = id => {
    links.forEach(link => {
      if (link.getAttribute('href') === `#${id}`) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  };

  const observer = new IntersectionObserver(entries => {
    const visible = entries
      .filter(entry => entry.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    if (visible.length) setCurrent(visible[0].target.id);
  }, { rootMargin: '-18% 0px -68% 0px', threshold: [0, 0.15, 0.35] });

  targets.forEach(target => observer.observe(target));
}

function enableRevealMotion() {
  const items = [...document.querySelectorAll('.reveal')];
  if (!items.length || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.documentElement.classList.add('js-motion');
  const observer = new IntersectionObserver((entries, currentObserver) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        currentObserver.unobserve(entry.target);
      }
    }
  }, { threshold: 0.12, rootMargin: '0px 0px -36px 0px' });
  items.forEach((item, index) => {
    item.style.setProperty('--reveal-delay', String(Math.min(index % 6, 5) * 55) + 'ms');
    if (index === 0) item.classList.add('is-visible');
    else observer.observe(item);
  });
}

function setupScrollProgress() {
  const progress = $('scroll-progress');
  if (!progress) return;
  let scheduled = false;
  const update = () => {
    const scrollable = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
    progress.style.transform = `scaleX(${ratio})`;
    scheduled = false;
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(update);
  };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  update();
}


function enableAmbientMotion() {
  const scenes = [...document.querySelectorAll('.motion-scene')];
  if (!scenes.length || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.documentElement.classList.add('ambient-motion-ready');
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      entry.target.classList.toggle('is-in-view', entry.isIntersecting && entry.intersectionRatio > 0.08);
    }
  }, { threshold: [0, 0.08, 0.25], rootMargin: '80px 0px 80px 0px' });
  scenes.forEach(scene => observer.observe(scene));
}

enableAmbientMotion();
enableRevealMotion();
setupScrollProgress();
setupSectionNavigation();
// The website never uploads hardware telemetry or caches model weights/installers.
