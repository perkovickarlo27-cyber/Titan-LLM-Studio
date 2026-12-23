const LICENSE_PREFIX = 'license:';
const PARAMETER_PATTERN = /(?:^|[^0-9])([0-9]+(?:\.[0-9]+)?\s*[bm])(?:$|[^a-z0-9])/i;
const QUANTIZATION_PATTERN = /\b(IQ[1-4]_[A-Z0-9_]+|Q[2-8](?:_[KJ])?(?:_[SML])?|F(?:16|32)|BF16)\b/i;
const SAFE_MODEL_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[\w./ -]+\.gguf$/i;

function asFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function normalizedTags(value) {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
}

export function formatModelParameters(tags = [], config = {}) {
  const direct = config?.num_parameters ?? config?.parameters;
  if (typeof direct === 'string' && direct.trim()) return direct.trim().toUpperCase();
  const allTags = normalizedTags(tags);
  for (const tag of allTags) {
    const match = tag.match(PARAMETER_PATTERN);
    if (match) return match[1].replace(/\s+/g, '').toUpperCase();
  }
  return null;
}

export function parseQuantization(filename = '') {
  const name = String(filename).toUpperCase();
  const matches = [...name.toUpperCase().matchAll(/(?:^|[^A-Z0-9])(IQ[1-4]_[A-Z0-9_]+|Q[2-8](?:_[KJ])?(?:_[SML])?|F(?:16|32)|BF16)(?=$|[^A-Z0-9])/g)];
  return matches.length ? matches[matches.length - 1][1] : null;
}

export function normalizeHuggingFaceModel(raw) {
  const id = typeof raw?.id === 'string' ? raw.id : '';
  const tags = normalizedTags(raw?.tags);
  const card = raw?.cardData || raw?.card_data || {};
  const licenseTag = tags.find(tag => tag.toLowerCase().startsWith(LICENSE_PREFIX));
  const license = typeof card.license === 'string' && card.license.trim()
    ? card.license.trim()
    : licenseTag ? licenseTag.slice(LICENSE_PREFIX.length) : null;
  const gated = typeof raw?.gated === 'boolean'
    ? raw.gated
    : typeof raw?.gated === 'string' ? raw.gated !== 'false' : null;
  return {
    id,
    author: typeof raw?.author === 'string' && raw.author ? raw.author : (id.includes('/') ? id.split('/')[0] : null),
    downloads: asFiniteNumber(raw?.downloads),
    likes: asFiniteNumber(raw?.likes),
    lastModified: typeof raw?.lastModified === 'string' ? raw.lastModified : (typeof raw?.last_modified === 'string' ? raw.last_modified : null),
    pipelineTag: typeof raw?.pipeline_tag === 'string' ? raw.pipeline_tag : null,
    gated,
    license,
    parameters: formatModelParameters(tags, card),
    tags,
    isGguf: tags.some(tag => tag.toLowerCase() === 'gguf') || Boolean(raw?.gguf),
    url: id ? `https://huggingface.co/${id}` : null,
  };
}

export function normalizeGgufFiles(rows = []) {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    const path = typeof row?.path === 'string' ? row.path : '';
    if (row?.type && row.type !== 'file') return [];
    if (!SAFE_MODEL_PATH.test(path)) return [];
    const sizeBytes = asFiniteNumber(row?.size ?? row?.lfs?.size);
    const lfsOid = typeof row?.lfs?.oid === 'string' ? row.lfs.oid : '';
    const rawSha = typeof row?.lfs?.sha256 === 'string' ? row.lfs.sha256 : (lfsOid.startsWith('sha256:') ? lfsOid.slice(7) : '');
    const sha256 = /^[a-f0-9]{64}$/i.test(rawSha) ? rawSha.toLowerCase() : null;
    return [{
      path,
      sizeBytes,
      quantization: parseQuantization(path),
      sha256,
      downloadUrl: null,
    }];
  }).sort((a, b) => {
    const aSize = a.sizeBytes ?? Number.MAX_SAFE_INTEGER;
    const bSize = b.sizeBytes ?? Number.MAX_SAFE_INTEGER;
    return aSize - bSize || a.path.localeCompare(b.path);
  });
}

export function estimateModelMemory(modelBytes, contextTokens = 4096) {
  const size = asFiniteNumber(modelBytes);
  const context = asFiniteNumber(contextTokens);
  if (size === null || size === 0 || context === null) {
    return { isEstimate: true, totalBytes: null, modelBytes: size, contextBytes: null, overheadBytes: null };
  }
  // Architecture-agnostic planning heuristic only: GGUF layers, KV heads, embedding
  // width and K/V quantization vary, so this fixed per-token allowance is not an upper
  // bound and must not be presented as a guarantee of available VRAM.
  const contextBytes = Math.ceil(context) * 32 * 1024;
  const overheadBytes = 512 * 1024 * 1024;
  return {
    isEstimate: true,
    totalBytes: Math.ceil(size * 1.2) + contextBytes + overheadBytes,
    modelBytes: size,
    contextBytes,
    overheadBytes,
  };
}

export function classifyModelFit(modelBytes, availableMemoryBytes, contextTokens = 4096) {
  const available = asFiniteNumber(availableMemoryBytes);
  const estimate = estimateModelMemory(modelBytes, contextTokens);
  if (!available || !estimate.totalBytes) return 'unknown';
  if (estimate.totalBytes > available) return 'likely-too-large';
  if (estimate.totalBytes > available * 0.8) return 'may-fit-with-limits';
  return 'likely-fit';
}
