/**
 * Interactive open-book picture book reader for WebBook.
 * Supports karaoke word highlighting, key-word tapping, auto-turn read-aloud for TV,
 * touch swipe for Galaxy Tab, image preloading, and completion celebration modal.
 */
import {
  getSettings,
  updateSettings,
  getLastPage,
  setLastPage,
  markBookCompleted,
} from './storage.js';

function normToken(s) {
  return (s || '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z']/g, '')
    .replace(/^'+|'+$/g, '');
}

export class ReaderController {
  constructor(narrator, dictionary, { onExit, onNextBook, onProgressChange, onToggleTv, onToast } = {}) {
    this.narrator = narrator;
    this.dictionary = dictionary;
    this.onExit = onExit || (() => {});
    this.onNextBook = onNextBook || (() => {});
    this.onProgressChange = onProgressChange || (() => {});
    this.onToggleTv = onToggleTv || (() => {});
    this.onToast = onToast || (() => {});

    this.book = null;
    this.bookSummary = null;
    this.pageIndex = 0;
    this.wordElements = [];
    this.timingToWordIdx = [];
    this.autoTurnTimer = null;
    this.isTurning = false;
    this.bookCache = new Map();
    this.touchStart = null;

    this._cacheElements();
    this._bindEvents();
  }

  _cacheElements() {
    this.view = document.getElementById('reader-view');
    this.btnBack = document.getElementById('btn-back-shelf');
    this.elLevelBadge = document.getElementById('reader-level-badge');
    this.elTitleEn = document.getElementById('reader-title-en');
    this.elTitleKo = document.getElementById('reader-title-ko');
    this.elPageIndicator = document.getElementById('reader-page-indicator');
    this.btnKorean = document.getElementById('btn-toggle-korean');
    this.btnWordbook = document.getElementById('btn-open-wordbook-reader');
    this.btnTv = document.getElementById('btn-toggle-tv-reader');
    this.btnSettings = document.getElementById('btn-reader-settings');
    this.settingsPopover = document.getElementById('settings-popover');
    this.voiceSelect = document.getElementById('voice-engine-select');
    this.progressFill = document.getElementById('reader-progress-fill');

    this.stage = document.getElementById('reader-stage');
    this.spread = document.getElementById('book-spread');
    this.pageImage = document.getElementById('page-image');
    this.imageLoading = document.getElementById('page-image-loading');
    this.leftPageNum = document.getElementById('left-page-num');
    this.rightPageNum = document.getElementById('right-page-num');
    this.storyText = document.getElementById('story-text');
    this.storyScroll = document.getElementById('story-scroll-area');
    this.translationCard = document.getElementById('translation-card');
    this.translationText = document.getElementById('translation-text');

    this.btnPrev = document.getElementById('btn-prev-page');
    this.btnNext = document.getElementById('btn-next-page');
    this.nextBtnLabel = document.getElementById('next-btn-label');
    this.btnPlayPause = document.getElementById('btn-play-pause');
    this.playIcon = document.getElementById('play-icon');
    this.playLabel = document.getElementById('play-label');
    this.btnAutoTurn = document.getElementById('btn-auto-turn');
    this.btnReplay = document.getElementById('btn-replay-page');

    this.completeBackdrop = document.getElementById('complete-modal-backdrop');
    this.confettiStage = document.getElementById('confetti-stage');
    this.completeBookName = document.getElementById('complete-book-name');
    this.completeTalkPrompt = document.getElementById('complete-talk-prompt');
    this.completeWordsList = document.getElementById('complete-words-list');
    this.btnCompleteShelf = document.getElementById('btn-complete-shelf');
    this.btnCompleteReplay = document.getElementById('btn-complete-replay');
    this.btnCompleteNext = document.getElementById('btn-complete-next');
  }

  _bindEvents() {
    this.btnBack.addEventListener('click', () => this.exit());
    this.btnPrev.addEventListener('click', () => this.prevPage());
    this.btnNext.addEventListener('click', () => this.nextPage());
    this.btnPlayPause.addEventListener('click', () => this.togglePlayPause());
    this.btnReplay.addEventListener('click', () => this.playCurrentPage());
    this.btnKorean.addEventListener('click', () => this.toggleKorean());
    this.btnAutoTurn.addEventListener('click', () => this.toggleAutoTurn());
    this.btnWordbook.addEventListener('click', () => this.dictionary.openWordbook());
    this.btnTv.addEventListener('click', () => this.onToggleTv());

    this.btnSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.settingsPopover.hidden;
      this.settingsPopover.hidden = !willOpen;
      this.btnSettings.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('click', (e) => {
      if (!this.settingsPopover.hidden && !this.settingsPopover.contains(e.target) && e.target !== this.btnSettings) {
        this.settingsPopover.hidden = true;
        this.btnSettings.setAttribute('aria-expanded', 'false');
      }
    });

    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rate = Number(btn.dataset.rate);
        updateSettings({ rate });
        this.narrator.setRate(rate);
        this.syncSettingsUI();
        this.onToast(`읽기 속도를 ${rate}배로 맞췄어요.`);
      });
    });

    this.voiceSelect.addEventListener('change', () => {
      const voiceEngine = this.voiceSelect.value;
      updateSettings({ voiceEngine });
      this.narrator.setEngine(voiceEngine);
      this.onToast(voiceEngine === 'studio' ? '스튜디오 여성 음성으로 들려줄게요.' : '기기 기본 여성 음성으로 들려줄게요.');
    });

    // Image loading state
    this.pageImage.addEventListener('load', () => {
      this.imageLoading.hidden = true;
    });
    this.pageImage.addEventListener('error', () => {
      this.imageLoading.hidden = true;
    });

    // Touch swipe for Galaxy Tab (left = next, right = prev)
    this.stage.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      this.touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });

    this.stage.addEventListener('touchend', (e) => {
      if (!this.touchStart || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - this.touchStart.x;
      const dy = e.changedTouches[0].clientY - this.touchStart.y;
      this.touchStart = null;
      if (Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) this.nextPage();
        else this.prevPage();
      }
    }, { passive: true });

    // Completion modal actions
    this.btnCompleteShelf.addEventListener('click', () => {
      this.closeCompleteModal();
      this.exit();
    });
    this.btnCompleteReplay.addEventListener('click', () => {
      this.closeCompleteModal();
      this.goToPage(0, false);
    });
    this.btnCompleteNext.addEventListener('click', () => {
      this.closeCompleteModal();
      this.onNextBook(this.book.id);
    });
  }

  syncSettingsUI() {
    const s = getSettings();
    this.btnKorean.setAttribute('aria-pressed', String(s.showKorean));
    this.translationCard.hidden = !s.showKorean;
    this.btnAutoTurn.setAttribute('aria-pressed', String(s.autoTurn));
    this.btnTv.setAttribute('aria-pressed', String(s.tvMode));
    this.voiceSelect.value = s.voiceEngine || 'studio';
    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.rate) === Number(s.rate));
    });
  }

  async openBook(bookSummary, requestedPageIdx = null) {
    this._clearAutoTurn();
    this.narrator.stop();
    this.bookSummary = bookSummary;

    // Fetch book JSON (cached)
    let bookData = this.bookCache.get(bookSummary.id);
    if (!bookData) {
      const res = await fetch(`./data/books/${encodeURIComponent(bookSummary.id)}.json`);
      if (!res.ok) throw new Error(`Failed to load book ${bookSummary.id}`);
      bookData = await res.json();
      this.bookCache.set(bookSummary.id, bookData);
    }

    this.book = bookData;
    this.elLevelBadge.textContent = `${bookData.level}단계`;
    this.elLevelBadge.className = `level-badge level-${bookData.level}`;
    this.elTitleEn.textContent = bookData.titleEn;
    this.elTitleKo.textContent = bookData.titleKo;

    this.syncSettingsUI();
    this.view.hidden = false;

    const total = bookData.pages.length;
    let startIdx = requestedPageIdx !== null ? requestedPageIdx : getLastPage(bookData.id);
    if (startIdx < 0 || startIdx >= total) startIdx = 0;

    this.goToPage(startIdx, false);
  }

  isOpen() {
    return !this.view.hidden;
  }

  isCompleteModalOpen() {
    return !this.completeBackdrop.hidden;
  }

  exit() {
    this._clearAutoTurn();
    this.narrator.stop();
    this.settingsPopover.hidden = true;
    this.btnSettings.setAttribute('aria-expanded', 'false');
    this.closeCompleteModal();
    this.view.hidden = true;
    this.onExit();
  }

  toggleKorean() {
    const s = getSettings();
    const next = !s.showKorean;
    updateSettings({ showKorean: next });
    this.syncSettingsUI();
  }

  toggleAutoTurn() {
    const s = getSettings();
    const next = !s.autoTurn;
    updateSettings({ autoTurn: next });
    this.syncSettingsUI();
    this.onToast(next ? '자동 넘김을 켰어요. 끝까지 편하게 들어보세요!' : '자동 넘김을 껐어요.');
    if (!next) this._clearAutoTurn();
  }

  _clearAutoTurn() {
    if (this.autoTurnTimer) {
      window.clearTimeout(this.autoTurnTimer);
      this.autoTurnTimer = null;
    }
  }

  _updatePlayButton(state) {
    if (state === 'playing') {
      this.btnPlayPause.classList.add('is-playing');
      this.btnPlayPause.setAttribute('aria-label', '일시 정지');
      this.playIcon.textContent = '⏸';
      this.playLabel.textContent = '잠시 멈춤';
    } else if (state === 'paused') {
      this.btnPlayPause.classList.remove('is-playing');
      this.btnPlayPause.setAttribute('aria-label', '계속 듣기');
      this.playIcon.textContent = '▶';
      this.playLabel.textContent = '이어 듣기';
    } else {
      this.btnPlayPause.classList.remove('is-playing');
      this.btnPlayPause.setAttribute('aria-label', '읽어주기 시작');
      this.playIcon.textContent = '▶';
      this.playLabel.textContent = '읽어주기';
    }
  }

  togglePlayPause() {
    this._clearAutoTurn();
    if (this.narrator.isPlaying && !this.narrator.isPaused) {
      this.narrator.pause();
    } else if (this.narrator.isPlaying && this.narrator.isPaused) {
      this.narrator.resume();
    } else {
      this.playCurrentPage();
    }
  }

  playCurrentPage() {
    if (!this.book) return;
    this._clearAutoTurn();
    const page = this.book.pages[this.pageIndex];
    if (!page) return;

    this.narrator.playPage(page, {
      onStateChange: (st) => this._updatePlayButton(st),
      onWordHighlight: (timingIdx) => this._highlightTimingWord(timingIdx),
      onEnded: () => {
        const s = getSettings();
        if (s.autoTurn) {
          this.autoTurnTimer = window.setTimeout(() => {
            if (!this.isOpen() || this.dictionary.isWordModalOpen() || this.dictionary.isWordbookOpen()) return;
            if (this.pageIndex < this.book.pages.length - 1) {
              this.goToPage(this.pageIndex + 1, true);
            } else {
              this.showCompletionModal();
            }
          }, 1350);
        }
      },
      onError: (msg) => this.onToast(msg),
    });
  }

  _highlightTimingWord(timingIdx) {
    this.wordElements.forEach((el) => el.classList.remove('is-speaking'));
    if (timingIdx < 0) return;
    const wIdx = this.timingToWordIdx[timingIdx];
    if (wIdx !== undefined && this.wordElements[wIdx]) {
      this.wordElements[wIdx].classList.add('is-speaking');
    }
  }

  _buildTimingMap(words, timings) {
    const map = [];
    if (!Array.isArray(timings) || timings.length === 0) return map;
    let cursor = 0;
    for (let t = 0; t < timings.length; t++) {
      const target = normToken(timings[t][2]);
      let matched = -1;
      for (let w = cursor; w < Math.min(words.length, cursor + 6); w++) {
        const wt = normToken(words[w]);
        if (wt === target || (target && wt.includes(target)) || (wt && target.includes(wt))) {
          matched = w;
          break;
        }
      }
      if (matched >= 0) {
        map[t] = matched;
        cursor = matched + 1;
      } else {
        // Best-effort proportional fallback
        map[t] = Math.min(words.length - 1, cursor);
      }
    }
    return map;
  }

  _renderPageText(page) {
    this.storyText.innerHTML = '';
    this.wordElements = [];
    const keySet = new Set((page.keyWords || []).map((k) => this.dictionary.normalizeWord(k)));

    // Split text keeping punctuation & whitespace intact
    const parts = (page.text || '').split(/(\s+)/);
    const pureWords = [];

    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        this.storyText.appendChild(document.createTextNode(' '));
        continue;
      }

      // Separate leading/trailing punctuation from the clickable word core
      const m = part.match(/^([^A-Za-z0-9]*)([A-Za-z0-9'’-]+)([^A-Za-z0-9]*)$/);
      if (!m) {
        const span = document.createElement('span');
        span.className = 'story-punct';
        span.textContent = part;
        this.storyText.appendChild(span);
        continue;
      }

      const [, lead, core, trail] = m;
      if (lead) {
        const sp = document.createElement('span');
        sp.className = 'story-punct';
        sp.textContent = lead;
        this.storyText.appendChild(sp);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'story-word';
      btn.textContent = core;

      const normalized = this.dictionary.normalizeWord(core);
      const hit = this.dictionary.lookup(core);
      const isKey = keySet.has(normalized) || (hit && keySet.has(hit.key));
      if (isKey) {
        btn.classList.add('is-key-word');
        btn.setAttribute('aria-label', `${core} 뜻 보기`);
      }

      btn.addEventListener('click', () => this.dictionary.openWord(core));
      this.storyText.appendChild(btn);
      this.wordElements.push(btn);
      pureWords.push(core);

      if (trail) {
        const sp = document.createElement('span');
        sp.className = 'story-punct';
        sp.textContent = trail;
        this.storyText.appendChild(sp);
      }
    }

    this.timingToWordIdx = this._buildTimingMap(pureWords, page.timings || []);
    this.translationText.textContent = page.translationKo || '';
    this.storyScroll.scrollTop = 0;
  }

  _preloadNeighborImages(idx) {
    if (!this.book) return;
    [idx + 1, idx + 2, idx - 1].forEach((i) => {
      const p = this.book.pages[i];
      if (p?.image) {
        const img = new Image();
        img.src = p.image;
      }
    });
  }

  goToPage(idx, autoPlay = false) {
    if (!this.book) return;
    const total = this.book.pages.length;
    if (idx < 0 || idx >= total) return;

    this._clearAutoTurn();
    this.narrator.stop();
    this.pageIndex = idx;
    setLastPage(this.book.id, idx);
    this.onProgressChange();

    // Update URL hash cleanly without pushing noisy stack entries
    const nextHash = `#book/${encodeURIComponent(this.book.id)}/p${idx + 1}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }

    const page = this.book.pages[idx];
    this.spread.classList.add('is-turning');

    this.imageLoading.hidden = false;
    this.pageImage.src = page.image;
    this.pageImage.alt = page.imageAlt || `${this.book.titleEn} page ${idx + 1}`;
    this.elPageIndicator.textContent = `${idx + 1} / ${total}`;
    this.leftPageNum.textContent = String(idx + 1);
    this.rightPageNum.textContent = `${this.book.titleEn} · ${idx + 1}/${total}`;
    this.progressFill.style.width = `${((idx + 1) / total) * 100}%`;

    this.btnPrev.disabled = idx === 0;
    this.nextBtnLabel.textContent = idx === total - 1 ? '완독하기' : '다음';

    this._renderPageText(page);
    this._preloadNeighborImages(idx);

    window.setTimeout(() => {
      this.spread.classList.remove('is-turning');
    }, 90);

    if (autoPlay) {
      this.playCurrentPage();
    }
  }

  prevPage() {
    if (!this.book || this.pageIndex <= 0) return;
    this.goToPage(this.pageIndex - 1, getSettings().autoTurn);
  }

  nextPage() {
    if (!this.book) return;
    if (this.pageIndex < this.book.pages.length - 1) {
      this.goToPage(this.pageIndex + 1, getSettings().autoTurn);
    } else {
      this.showCompletionModal();
    }
  }

  showCompletionModal() {
    if (!this.book) return;
    this._clearAutoTurn();
    this.narrator.stop();
    markBookCompleted(this.book.id);
    this.onProgressChange();

    this.completeBookName.textContent = `${this.book.titleEn} · ${this.book.titleKo}`;
    this.completeTalkPrompt.textContent = this.book.talkPromptKo || '오늘 읽은 이야기에서 가장 기억에 남는 장면은 무엇인가요?';

    // Collect up to 10 unique key words from this book for quick tap review
    this.completeWordsList.innerHTML = '';
    const uniq = [];
    const seen = new Set();
    for (const p of this.book.pages) {
      for (const kw of (p.keyWords || [])) {
        const norm = this.dictionary.normalizeWord(kw);
        if (norm && !seen.has(norm) && this.dictionary.hasEntry(norm)) {
          seen.add(norm);
          uniq.push(norm);
        }
        if (uniq.length >= 10) break;
      }
      if (uniq.length >= 10) break;
    }

    for (const w of uniq) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'complete-word-chip';
      chip.textContent = w;
      chip.addEventListener('click', () => this.dictionary.openWord(w));
      this.completeWordsList.appendChild(chip);
    }

    // Spawn warm paper confetti pieces
    this.confettiStage.innerHTML = '';
    const colors = ['#E5A037', '#2E7D6B', '#C45D41', '#4C86B8', '#F2C14E'];
    for (let i = 0; i < 24; i++) {
      const piece = document.createElement('span');
      piece.className = 'confetti-piece';
      piece.style.left = `${(i * 4.3 + Math.random() * 2) % 100}%`;
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = `${(Math.random() * 1.6).toFixed(2)}s`;
      piece.style.animationDuration = `${(2.0 + Math.random() * 1.2).toFixed(2)}s`;
      this.confettiStage.appendChild(piece);
    }

    this.completeBackdrop.hidden = false;
    this.btnCompleteNext.focus();
  }

  closeCompleteModal() {
    this.completeBackdrop.hidden = true;
    this.confettiStage.innerHTML = '';
  }
}
