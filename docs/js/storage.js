/**
 * Safe localStorage persistence for WebBook reading progress, wordbook, and settings.
 */
const STORAGE_KEY = 'webbook_v1';

const DEFAULT_STATE = {
  completedBooks: [],
  lastPage: {},       // bookId -> 0-based page index
  lastBookId: null,
  savedWords: [],     // ordered array of lowercase headword keys
  settings: {
    rate: 1.0,
    autoTurn: false,
    showKorean: false,
    tvMode: false,
    voiceEngine: 'studio', // 'studio' | 'browser'
  },
};

function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      completedBooks: Array.isArray(parsed.completedBooks) ? parsed.completedBooks : [],
      lastPage: parsed.lastPage && typeof parsed.lastPage === 'object' ? parsed.lastPage : {},
      lastBookId: typeof parsed.lastBookId === 'string' ? parsed.lastBookId : null,
      savedWords: Array.isArray(parsed.savedWords) ? parsed.savedWords : [],
      settings: {
        ...DEFAULT_STATE.settings,
        ...(parsed.settings || {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

let state = loadState();

function persist() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or private mode storage errors gracefully.
  }
}

export function getState() {
  return state;
}

export function getSettings() {
  return { ...state.settings };
}

export function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  persist();
  return getSettings();
}

export function isBookCompleted(bookId) {
  return state.completedBooks.includes(bookId);
}

export function markBookCompleted(bookId) {
  if (!state.completedBooks.includes(bookId)) {
    state.completedBooks.push(bookId);
    persist();
  }
}

export function getLastPage(bookId) {
  const val = state.lastPage[bookId];
  return typeof val === 'number' && val >= 0 ? val : 0;
}

export function setLastPage(bookId, pageIndex) {
  state.lastBookId = bookId;
  state.lastPage[bookId] = pageIndex;
  persist();
}

export function getLastBookId() {
  return state.lastBookId;
}

export function getSavedWords() {
  return [...state.savedWords];
}

export function isWordSaved(wordKey) {
  return state.savedWords.includes(wordKey.toLowerCase());
}

export function toggleSavedWord(wordKey) {
  const key = wordKey.toLowerCase();
  const idx = state.savedWords.indexOf(key);
  let saved;
  if (idx >= 0) {
    state.savedWords.splice(idx, 1);
    saved = false;
  } else {
    state.savedWords.unshift(key);
    saved = true;
  }
  persist();
  return saved;
}

export function removeSavedWord(wordKey) {
  const key = wordKey.toLowerCase();
  state.savedWords = state.savedWords.filter((w) => w !== key);
  persist();
}
