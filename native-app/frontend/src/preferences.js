export const PREFERENCES_KEY = 'titan-desktop-preferences-v1';

export const DEFAULT_PREFERENCES = Object.freeze({
  appearance: {
    theme: 'system',
    density: 'comfortable',
    scale: 100,
    sidebar: 'expanded',
    chatWidth: 'wide',
    motion: true
  },
  startup: { showIntro: true, restoreLastModel: true },
  agent: {
    planBeforeActions: true,
    responseDetail: 'balanced',
    maxPasses: 20,
    effort: 'medium',
    mode: 'normal',
    customInstructions: ''
  },
  computerUse: {
    allowWhenAvailable: false,
    browserScope: false,
    desktopScope: false,
    showPreview: true,
    retainSessionHistory: false,
    allowedDomains: '*'
  }
});

const oneOf = (value, options, fallback) => options.includes(value) ? value : fallback;
const bool = (value, fallback) => typeof value === 'boolean' ? value : fallback;
const bounded = (value, choices, fallback) => choices.includes(Number(value)) ? Number(value) : fallback;

export function normalizeDesktopPreferences(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const appearance = source.appearance && typeof source.appearance === 'object' ? source.appearance : {};
  const startup = source.startup && typeof source.startup === 'object' ? source.startup : {};
  const agent = source.agent && typeof source.agent === 'object' ? source.agent : {};
  const computerUse = source.computerUse && typeof source.computerUse === 'object' ? source.computerUse : {};
  const legacyUltraCode = agent.effort === 'ultra-code';

  return {
    appearance: {
      theme: oneOf(appearance.theme, ['system', 'light', 'dark'], DEFAULT_PREFERENCES.appearance.theme),
      density: oneOf(appearance.density, ['compact', 'comfortable', 'spacious'], DEFAULT_PREFERENCES.appearance.density),
      scale: bounded(appearance.scale, [90, 95, 100, 105, 110, 115, 120], DEFAULT_PREFERENCES.appearance.scale),
      sidebar: oneOf(appearance.sidebar, ['expanded', 'compact'], DEFAULT_PREFERENCES.appearance.sidebar),
      chatWidth: oneOf(appearance.chatWidth, ['narrow', 'wide', 'full'], DEFAULT_PREFERENCES.appearance.chatWidth),
      motion: bool(appearance.motion, DEFAULT_PREFERENCES.appearance.motion)
    },
    startup: {
      showIntro: bool(startup.showIntro, DEFAULT_PREFERENCES.startup.showIntro),
      restoreLastModel: bool(startup.restoreLastModel, DEFAULT_PREFERENCES.startup.restoreLastModel)
    },
    agent: {
      planBeforeActions: bool(agent.planBeforeActions, DEFAULT_PREFERENCES.agent.planBeforeActions),
      responseDetail: oneOf(agent.responseDetail, ['concise', 'balanced', 'detailed'], DEFAULT_PREFERENCES.agent.responseDetail),
      maxPasses: bounded(agent.maxPasses, [4, 8, 12, 20, 28, 32], DEFAULT_PREFERENCES.agent.maxPasses),
      effort: oneOf(agent.effort, ['low', 'medium', 'high', 'extreme', 'rampage', 'ultra'], DEFAULT_PREFERENCES.agent.effort),
      mode: oneOf(agent.mode, ['normal', 'ultra-code'], legacyUltraCode ? 'ultra-code' : DEFAULT_PREFERENCES.agent.mode),
      customInstructions: typeof agent.customInstructions === 'string' ? agent.customInstructions.slice(0, 3000) : DEFAULT_PREFERENCES.agent.customInstructions
    },
    computerUse: {
      allowWhenAvailable: bool(computerUse.allowWhenAvailable, DEFAULT_PREFERENCES.computerUse.allowWhenAvailable),
      browserScope: bool(computerUse.browserScope, DEFAULT_PREFERENCES.computerUse.browserScope),
      desktopScope: bool(computerUse.desktopScope, DEFAULT_PREFERENCES.computerUse.desktopScope),
      showPreview: bool(computerUse.showPreview, DEFAULT_PREFERENCES.computerUse.showPreview),
      retainSessionHistory: bool(computerUse.retainSessionHistory, DEFAULT_PREFERENCES.computerUse.retainSessionHistory),
      allowedDomains: typeof computerUse.allowedDomains === 'string' ? computerUse.allowedDomains.slice(0, 1000) : DEFAULT_PREFERENCES.computerUse.allowedDomains
    }
  };
}

export function loadDesktopPreferences(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(PREFERENCES_KEY);
    return normalizeDesktopPreferences(raw ? JSON.parse(raw) : {});
  } catch {
    return normalizeDesktopPreferences({});
  }
}

export function saveDesktopPreferences(value, storage = globalThis.localStorage) {
  const normalized = normalizeDesktopPreferences(value);
  try {
    storage?.setItem(PREFERENCES_KEY, JSON.stringify(normalized));
    return { saved: Boolean(storage), preferences: normalized };
  } catch {
    return { saved: false, preferences: normalized };
  }
}

export function resolveTheme(theme, systemPrefersDark = false) {
  const normalized = oneOf(theme, ['system', 'light', 'dark'], 'system');
  return normalized === 'system' ? (systemPrefersDark ? 'dark' : 'light') : normalized;
}

export function getComputerUseReadiness(preferences, capabilities = {}) {
  const safe = normalizeDesktopPreferences(preferences);
  const browserAvailable = capabilities.browserAdapter === true;
  const desktopAvailable = capabilities.desktopAdapter === true;
  const allowed = safe.computerUse.allowWhenAvailable;
  const browserReady = allowed && safe.computerUse.browserScope && browserAvailable;
  const desktopReady = allowed && safe.computerUse.desktopScope && desktopAvailable;

  return {
    enabled: browserReady || desktopReady,
    browserReady,
    desktopReady,
    browserAvailable,
    desktopAvailable,
    status: browserReady || desktopReady ? 'ready' : 'unavailable',
    message: browserAvailable || desktopAvailable
      ? 'Computer Use requires explicit scope consent before a session can start.'
      : 'Computer Use adapters are not included in this build. Titan cannot control a browser or desktop yet.'
  };
}
