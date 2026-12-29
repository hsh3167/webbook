/**
 * Child-friendly Korean dictionary lookup, word meaning popup, and My Wordbook flashcards.
 */
import { isWordSaved, toggleSavedWord, getSavedWords, removeSavedWord } from './storage.js';

export class DictionaryController {
  constructor(narrator, { onWordbookChange, onToast } = {}) {
    this.narrator = narrator;
    this.onWordbookChange = onWordbookChange || (() => {});
    this.onToast = onToast || (() => {});

    this.entries = {};
    this.aliases = {};
    this.currentWordKey = null;
    this.currentEntry = null;
    this.lastFocused = null;

    this._cacheElements();
    this._bindEvents();
  }

  _cacheElements() {
    this.modalBackdrop = document.getElementById('word-modal-backdrop');
    this.elTitle = document.getElementById('word-modal-title');
    this.elPos = document.getElementById('word-modal-pos');
    this.elReading = document.getElementById('word-modal-reading');
    this.elMeaning = document.getElementById('word-modal-meaning');
    this.elExplainBox = document.getElementById('word-explain-box');
    this.elExplanation = document.getElementById('word-modal-explanation');
    this.elExampleBox = document.getElementById('word-example-box');
    this.elExampleEn = document.getElementById('word-modal-example-en');
    this.elExampleKo = document.getElementById('word-modal-example-ko');
    this.btnPlayWord = document.getElementById('btn-play-word');
    this.btnPlayExample = document.getElementById('btn-play-example');
    this.btnSaveWord = document.getElementById('btn-save-word');
    this.saveIcon = document.getElementById('save-word-icon');
    this.saveLabel = document.getElementById('save-word-label');
    this.btnCloseWord = document.getElementById('btn-close-word-modal');
    this.btnDoneWord = document.getElementById('btn-done-word-modal');

    this.wbBackdrop = document.getElementById('wordbook-modal-backdrop');
    this.wbGrid = document.getElementById('wordbook-grid');
    this.wbEmpty = document.getElementById('wordbook-empty');
    this.wbSubtitle = document.getElementById('wordbook-subtitle');
    this.btnCloseWb = document.getElementById('btn-close-wordbook');
    this.btnCloseWbBottom = document.getElementById('btn-close-wordbook-bottom');
  }

  _bindEvents() {
    this.btnCloseWord.addEventListener('click', () => this.closeWordModal());
    this.btnDoneWord.addEventListener('click', () => this.closeWordModal());
    this.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.modalBackdrop) this.closeWordModal();
    });

    this.btnPlayWord.addEventListener('click', () => {
      if (this.currentEntry) {
        this.narrator.speakWord(this.currentEntry.word, this.currentEntry.audio);
      } else if (this.currentWordKey) {
        this.narrator.speakWord(this.currentWordKey, null);
      }
    });

    this.btnPlayExample.addEventListener('click', () => {
      if (this.currentEntry?.exampleEn) {
        this.narrator.speakSentence(this.currentEntry.exampleEn, (msg) => this.onToast(msg));
      }
    });

    this.btnSaveWord.addEventListener('click', () => {
      if (!this.currentWordKey) return;
      const saved = toggleSavedWord(this.currentWordKey);
      this._updateSaveButton(saved);
      this.onWordbookChange(getSavedWords().length);
      this.onToast(saved ? `“${this.currentEntry?.word || this.currentWordKey}” 단어를 단어장에 담았어요!` : '내 단어장에서 뺐어요.');
    });

    this.btnCloseWb.addEventListener('click', () => this.closeWordbook());
    this.btnCloseWbBottom.addEventListener('click', () => this.closeWordbook());
    this.wbBackdrop.addEventListener('click', (e) => {
      if (e.target === this.wbBackdrop) this.closeWordbook();
    });
  }

  async load() {
    const res = await fetch('./data/dictionary.json');
    if (!res.ok) throw new Error('Failed to load dictionary.json');
    const data = await res.json();
    this.entries = {};
    for (const [k, v] of Object.entries(data.entries || {})) {
      this.entries[k.toLowerCase()] = v;
    }
    this.aliases = {};
    for (const [k, v] of Object.entries(data.aliases || {})) {
      this.aliases[k.toLowerCase()] = v.toLowerCase();
    }
  }

  normalizeWord(raw) {
    return (raw || '')
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/^[^a-z]+|[^a-z]+$/g, '')
      .replace(/'s$/, '');
  }

  lookup(rawWord) {
    const w = this.normalizeWord(rawWord);
    if (!w) return null;

    if (this.entries[w]) return { key: w, entry: this.entries[w] };
    if (this.aliases[w] && this.entries[this.aliases[w]]) {
      const k = this.aliases[w];
      return { key: k, entry: this.entries[k] };
    }

    // Morphological fallback stripping common English inflections
    const candidates = [];
    if (w.endsWith('ies') && w.length > 4) candidates.push(w.slice(0, -3) + 'y');
    if (w.endsWith('ied') && w.length > 4) candidates.push(w.slice(0, -3) + 'y');
    if (w.endsWith('es') && w.length > 3) candidates.push(w.slice(0, -2));
    if (w.endsWith('s') && w.length > 2) candidates.push(w.slice(0, -1));
    if (w.endsWith('ed') && w.length > 3) {
      candidates.push(w.slice(0, -2));
      candidates.push(w.slice(0, -1));
      if (w.length > 4 && w[w.length - 3] === w[w.length - 4]) candidates.push(w.slice(0, -3));
    }
    if (w.endsWith('ing') && w.length > 4) {
      candidates.push(w.slice(0, -3));
      candidates.push(w.slice(0, -3) + 'e');
      if (w.length > 5 && w[w.length - 4] === w[w.length - 5]) candidates.push(w.slice(0, -4));
    }
    if (w.endsWith('er') && w.length > 3) {
      candidates.push(w.slice(0, -2));
      candidates.push(w.slice(0, -1));
    }
    if (w.endsWith('est') && w.length > 4) {
      candidates.push(w.slice(0, -3));
      candidates.push(w.slice(0, -2));
    }
    if (w.endsWith('ly') && w.length > 4) {
      candidates.push(w.slice(0, -2));
      candidates.push(w.slice(0, -3) + 'y');
    }

    for (const c of candidates) {
      if (this.entries[c]) return { key: c, entry: this.entries[c] };
      if (this.aliases[c] && this.entries[this.aliases[c]]) {
        const k = this.aliases[c];
        return { key: k, entry: this.entries[k] };
      }
    }

    return null;
  }

  hasEntry(rawWord) {
    return this.lookup(rawWord) !== null;
  }

  openWord(rawWord) {
    const clean = this.normalizeWord(rawWord);
    if (!clean) return;

    this.lastFocused = document.activeElement;
    const hit = this.lookup(clean);

    if (hit) {
      this.currentWordKey = hit.key;
      this.currentEntry = hit.entry;
      this.elTitle.textContent = hit.entry.word;
      this.elPos.textContent = hit.entry.pos || '낱말';
      this.elPos.hidden = false;
      this.elReading.textContent = hit.entry.readingKo ? `읽는 법 · [${hit.entry.readingKo}]` : '';
      this.elMeaning.textContent = hit.entry.meaningKo || '';

      if (hit.entry.explanationKo) {
        this.elExplainBox.hidden = false;
        this.elExplanation.textContent = hit.entry.explanationKo;
      } else {
        this.elExplainBox.hidden = true;
      }

      if (hit.entry.exampleEn) {
        this.elExampleBox.hidden = false;
        this.elExampleEn.textContent = hit.entry.exampleEn;
        this.elExampleKo.textContent = hit.entry.exampleKo || '';
      } else {
        this.elExampleBox.hidden = true;
      }

      this._updateSaveButton(isWordSaved(hit.key));
      this.btnSaveWord.hidden = false;
      this.modalBackdrop.hidden = false;
      this.btnPlayWord.focus();
      // Auto-pronounce gently on open
      this.narrator.speakWord(hit.entry.word, hit.entry.audio);
    } else {
      // Friendly fallback for simple/proper words not in dictionary
      this.currentWordKey = clean;
      this.currentEntry = { word: rawWord.replace(/^[^A-Za-z]+|[^A-Za-z']+$/g, '') || clean, audio: null };
      this.elTitle.textContent = this.currentEntry.word;
      this.elPos.hidden = true;
      this.elReading.textContent = '발음을 들으며 따라 읽어보세요';
      this.elMeaning.textContent = '이 단어는 기본 낱말이나 주인공 이름이에요.';
      this.elExplainBox.hidden = false;
      this.elExplanation.textContent = '아래 “발음 듣기” 버튼을 눌러 원어민 여성 선생님의 소리를 반복해 들어보아요!';
      this.elExampleBox.hidden = true;
      this.btnSaveWord.hidden = true;
      this.modalBackdrop.hidden = false;
      this.btnPlayWord.focus();
      this.narrator.speakWord(this.currentEntry.word, null);
    }
  }

  _updateSaveButton(saved) {
    this.btnSaveWord.setAttribute('aria-pressed', String(saved));
    this.saveIcon.textContent = saved ? '★' : '☆';
    this.saveLabel.textContent = saved ? '단어장에 저장됨' : '내 단어장에 담기';
  }

  closeWordModal() {
    if (this.modalBackdrop.hidden) return;
    this.modalBackdrop.hidden = true;
    if (this.lastFocused && typeof this.lastFocused.focus === 'function') {
      try { this.lastFocused.focus(); } catch {}
    }
  }

  isWordModalOpen() {
    return !this.modalBackdrop.hidden;
  }

  openWordbook() {
    this.lastFocused = document.activeElement;
    this.renderWordbook();
    this.wbBackdrop.hidden = false;
    this.btnCloseWb.focus();
  }

  closeWordbook() {
    if (this.wbBackdrop.hidden) return;
    this.wbBackdrop.hidden = true;
    if (this.lastFocused && typeof this.lastFocused.focus === 'function') {
      try { this.lastFocused.focus(); } catch {}
    }
  }

  isWordbookOpen() {
    return !this.wbBackdrop.hidden;
  }

  renderWordbook() {
    const saved = getSavedWords();
    this.wbGrid.innerHTML = '';
    this.wbSubtitle.textContent = saved.length
      ? `지금까지 ${saved.length}개 단어를 모았어요. 카드를 눌러 뜻을 확인하고 발음을 들어보아요!`
      : '그림책을 읽다가 모르는 단어를 담아보세요!';

    if (saved.length === 0) {
      this.wbEmpty.hidden = false;
      return;
    }
    this.wbEmpty.hidden = true;

    for (const key of saved) {
      const entry = this.entries[key];
      if (!entry) continue;

      const card = document.createElement('div');
      card.className = 'flashcard';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `${entry.word} 카드 뒤집기`);

      const top = document.createElement('div');
      const wordEl = document.createElement('div');
      wordEl.className = 'flashcard-word';
      wordEl.lang = 'en';
      wordEl.textContent = entry.word;
      top.appendChild(wordEl);

      const readingEl = document.createElement('div');
      readingEl.className = 'flashcard-reading';
      readingEl.textContent = `[${entry.readingKo || ''}] · ${entry.pos || ''}`;
      top.appendChild(readingEl);

      const back = document.createElement('div');
      back.hidden = true;
      const meanEl = document.createElement('div');
      meanEl.className = 'flashcard-meaning';
      meanEl.textContent = entry.meaningKo;
      const expEl = document.createElement('div');
      expEl.className = 'flashcard-explain';
      expEl.textContent = entry.explanationKo || '';
      back.appendChild(meanEl);
      back.appendChild(expEl);

      const hint = document.createElement('div');
      hint.className = 'flashcard-explain';
      hint.textContent = '눌러서 뜻 확인하기 →';

      const actions = document.createElement('div');
      actions.className = 'flashcard-actions';

      const listenBtn = document.createElement('button');
      listenBtn.type = 'button';
      listenBtn.className = 'btn-card-mini';
      listenBtn.textContent = '🔊 듣기';
      listenBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.narrator.speakWord(entry.word, entry.audio);
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn-card-mini btn-card-remove';
      removeBtn.textContent = '삭제';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeSavedWord(key);
        this.onWordbookChange(getSavedWords().length);
        this.renderWordbook();
      });

      actions.appendChild(listenBtn);
      actions.appendChild(removeBtn);

      card.appendChild(top);
      card.appendChild(hint);
      card.appendChild(back);
      card.appendChild(actions);

      const toggleFlip = () => {
        const flipped = card.classList.toggle('is-flipped');
        back.hidden = !flipped;
        hint.hidden = flipped;
        if (flipped) this.narrator.speakWord(entry.word, entry.audio);
      };

      card.addEventListener('click', toggleFlip);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleFlip();
        }
      });

      this.wbGrid.appendChild(card);
    }
  }
}
