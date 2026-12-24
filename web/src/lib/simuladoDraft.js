const DRAFT_PREFIX = 'ezypass:simulado_draft:v1';

export function getDraftKey(examId = 'default') {
  return `${DRAFT_PREFIX}:${examId || 'default'}`;
}

export function loadSimuladoDraft(examId = 'default') {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.localStorage.getItem(getDraftKey(examId));
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.completed) return null;

    return {
      startedAt: parsed.startedAt || new Date().toISOString(),
      updatedAt: parsed.updatedAt || null,
      currentIndex: Number.isInteger(parsed.currentIndex) ? parsed.currentIndex : 0,
      answers: Array.isArray(parsed.answers) ? parsed.answers : [],
      elapsedSeconds: Number.isFinite(parsed.elapsedSeconds) ? parsed.elapsedSeconds : 0,
      isPaused: Boolean(parsed.isPaused),
      completed: false,
    };
  } catch {
    return null;
  }
}

export function saveSimuladoDraft(examId = 'default', draft) {
  if (typeof window === 'undefined') return;

  try {
    const payload = {
      startedAt: draft.startedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      currentIndex: draft.currentIndex ?? 0,
      answers: draft.answers ?? [],
      elapsedSeconds: draft.elapsedSeconds ?? 0,
      isPaused: Boolean(draft.isPaused),
      completed: Boolean(draft.completed),
    };
    window.localStorage.setItem(getDraftKey(examId), JSON.stringify(payload));
  } catch {
    // Ignora erros de quota/modo privado sem quebrar o simulado
  }
}

export function clearSimuladoDraft(examId = 'default') {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.removeItem(getDraftKey(examId));
  } catch {
    // Ignora
  }
}