const MAX_URL_LENGTH = 4096;
const MAX_ACTION_LABEL = 240;
const SENSITIVE_INPUT = /password|passcode|secret|token|api[ _-]?key|private[ _-]?key|credit|debit|card number|cvv|cvc|bank|routing|account number|one.?time|verification code|\botp\b|\bpin\b|social security|\bssn\b/i;
const HIGH_IMPACT_ACTION = /\b(send|submit|publish|post|buy|purchase|pay|checkout|order|place order|delete|remove|install|uninstall|transfer|withdraw|subscribe|confirm|save changes|sign out|log out|share|invite|reset password|change password)\b/i;

export function validateBrowserNavigationUrl(input) {
  const value = typeof input === 'string' ? input.trim() : '';
  if (!value || value.length > MAX_URL_LENGTH) return { ok: false, reason: 'Enter an absolute HTTP or HTTPS URL (maximum 4096 characters).' };
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) return { ok: false, reason: 'Only HTTP and HTTPS pages are allowed.' };
    if (parsed.username || parsed.password) return { ok: false, reason: 'URLs containing embedded credentials are blocked.' };
    if (!parsed.hostname) return { ok: false, reason: 'The URL must include a hostname.' };
    return { ok: true, url: parsed.href };
  } catch {
    return { ok: false, reason: 'The URL is not valid.' };
  }
}


function isRestrictedLocalHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.lan') || host.endsWith('.internal') || host.endsWith('.home')) return true;
  if (host.includes(':')) {
    return host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd') ||
      host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') ||
      host.startsWith('feb') || host.startsWith('ff') || host.startsWith('::ffff:');
  }
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false;
  const [a,b] = parts.map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19));
}

function matchesExplicitDomain(hostname, raw) {
  if (!raw || raw === '*') return false;
  const subdomainsOnly = raw.startsWith('*.');
  let rule = subdomainsOnly ? raw.slice(2) : raw;
  if (rule.startsWith('https://')) rule = rule.slice(8);
  else if (rule.startsWith('http://')) rule = rule.slice(7);
  rule = rule.split(/[/?#]/, 1)[0];
  if (rule.endsWith('.')) rule = rule.slice(0, -1);
  if (!rule || rule.length > 253 || !/^[a-z0-9.:[\]-]+$/.test(rule) || rule.startsWith('.') || rule.endsWith('.') || rule.includes('..')) return false;
  return subdomainsOnly ? hostname.endsWith('.' + rule) : hostname === rule || hostname.endsWith('.' + rule);
}

export function isBrowserHostAllowed(input, rulesInput = '*') {
  // about:blank is the private initial tab created by Titan, not a network destination.
  if (typeof input === 'string' && /^about:blank(?:#.*)?$/i.test(input.trim())) return true;
  const checked = validateBrowserNavigationUrl(input);
  if (!checked.ok) return false;
  const hostname = new URL(checked.url).hostname.toLowerCase().replace(/\.$/, '');
  const rules = String(rulesInput ?? '*').replaceAll('\n', ',').split(/[;,]+/).map(value => value.trim().toLowerCase()).filter(Boolean);
  const explicitMatch = rules.some(rule => matchesExplicitDomain(hostname, rule));
  if (isRestrictedLocalHost(hostname)) return explicitMatch;
  if (!rules.length || rules.includes('*')) return true;
  return explicitMatch;
}

export function classifyBrowserAction(metadata = {}) {
  const label = String(metadata.label || metadata.text || '').slice(0, MAX_ACTION_LABEL);
  const type = String(metadata.type || '').toLowerCase();
  const href = String(metadata.href || '');
  const fieldName = [metadata.name, metadata.autocomplete, metadata.placeholder, metadata.label].filter(Boolean).join(' ');
  if (['password', 'file', 'hidden'].includes(type) || SENSITIVE_INPUT.test(fieldName)) {
    return { blocked: true, requiresApproval: false, reason: 'Sensitive credential, secret or file-input controls are never automated.' };
  }
  const target = label + ' ' + href + ' ' + String(metadata.formAction || '');
  return {
    blocked: false,
    requiresApproval: HIGH_IMPACT_ACTION.test(target) || type === 'submit' || metadata.formSubmit === true,
    reason: 'This action can submit, publish, purchase, delete, install or change account data and needs fresh user approval.'
  };
}

export function createComputerActionGuard({ maxSteps = 24, repeatLimit = 2 } = {}) {
  const stepLimit = Math.max(1, Math.min(40, Number(maxSteps) || 24));
  const repeats = Math.max(1, Math.min(3, Number(repeatLimit) || 2));
  let steps = 0;
  const fingerprints = new Map();
  return {
    check(action, args = {}) {
      const fingerprint = String(action) + ':' + JSON.stringify(args);
      const count = (fingerprints.get(fingerprint) || 0) + 1;
      if (count > repeats) return { allowed: false, reason: 'repeated-action', steps };
      if (steps >= stepLimit) return { allowed: false, reason: 'step-limit', steps };
      fingerprints.set(fingerprint, count);
      steps += 1;
      return { allowed: true, reason: '', steps };
    },
    reset() {
      steps = 0;
      fingerprints.clear();
    },
    get steps() { return steps; },
    get maxSteps() { return stepLimit; }
  };
}
