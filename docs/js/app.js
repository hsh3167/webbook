/**
 * WebBook application bootstrap: Bookshelf, Filtering, Search, Hash Routing,
 * TV Big-Screen Mode, and full Keyboard / Smart TV Remote D-pad navigation.
 */
import {
  getSettings,
  updateSettings,
  getState,
  isBookCompleted,
  getLastBookId,
  getLastPage,
  getSavedWords,
} from './storage.js';
import { NarratorEngine } from './audio.js';
import { DictionaryController } from './dictionary.js';
import { ReaderController } from './reader.js';

class WebBookApp {
  constructor() {
    this.catalog = [];
    this.activeFilter = 'all';
    this.searchQuery = '';
    this.toastTimer = null;

    this.narrator = new NarratorEngine();
    this.dictionary = new DictionaryController(this.narrator, {
      onWordbookChange: (count) => this.updateWordbookBadge(count),
      onToast: (msg) => this.showToast(msg),
    });
    this.reader = new ReaderController(this.narrator, this.dictionary, {
      onExit: () => {
        this.shelfView.hidden = false;
        this.renderShelf();
        if (window.location.hash !== '#shelf' && window.location.hash !== '') {
          window.history.pushState(null, '', '#shelf');
        }
      },
      onNextBook: (currentId) => this.openNextBook(currentId),
      onProgressChange: () => this.updateProgressCounters(),
      onToggleTv: () => this.toggleTvMode(),
      onToast: (msg) => this.showToast(msg),
    });

    this._cacheElements();
    this._bindEvents();
  }

  _cacheElements() {
    this.shelfView = document.getElementById('shelf-view');
    this.brandHomeLink = document.getElementById('brand-home-link');
    this.completedCount = document.getElementById('completed-count');
    this.totalCount = document.getElementById('total-count');
    this.wbBadge = document.getElementById('wordbook-count-badge');
    this.btnOpenWbShelf = document.getElementById('btn-open-wordbook-shelf');
    this.btnToggleTvShelf = document.getElementById('btn-toggle-tv-shelf');
    this.tvModeLabelShelf = document.getElementById('tv-mode-label-shelf');

    this.resumeBanner = document.getElementById('resume-banner');
    this.resumeCover = document.getElementById('resume-cover');
    this.resumeTitleEn = document.getElementById('resume-title-en');
    this.resumeTitleKo = document.getElementById('resume-title-ko');
    this.resumePageInfo = document.getElementById('resume-page-info');
    this.btnResumeBook = document.getElementById('btn-resume-book');

    this.filterTabs = document.querySelectorAll('.filter-tab');
    this.searchInput = document.getElementById('shelf-search-input');
    this.booksGrid = document.getElementById('books-grid');
    this.emptyState = document.getElementById('books-empty-state');
    this.btnResetFilter = document.getElementById('btn-reset-filter');

    this.countAll = document.getElementById('count-all');
    this.countModern = document.getElementById('count-modern');
    this.countL1 = document.getElementById('count-l1');
    this.countL2 = document.getElementById('count-l2');
    this.countL3 = document.getElementById('count-l3');
    this.countDone = document.getElementById('count-done');

    this.btnOpenJamsune = document.getElementById('btn-open-jamsune-guide');
    this.jamsuneBackdrop = document.getElementById('jamsune-modal-backdrop');
    this.btnCloseJamsune = document.getElementById('btn-close-jamsune');
    this.btnCloseJamsuneBottom = document.getElementById('btn-close-jamsune-bottom');
    this.jCount12 = document.getElementById('j-count-12');
    this.jCount2 = document.getElementById('j-count-2');
    this.jCount3 = document.getElementById('j-count-3');
    this.jCount34 = document.getElementById('j-count-34');

    this.toastEl = document.getElementById('toast');
  }

  _bindEvents() {
    this.brandHomeLink.addEventListener('click', (e) => {
      e.preventDefault();
      this.activeFilter = 'all';
      this.searchQuery = '';
      this.searchInput.value = '';
      this._syncFilterTabs();
      this.renderShelf();
    });

    this.btnOpenWbShelf.addEventListener('click', () => this.dictionary.openWordbook());
    this.btnToggleTvShelf.addEventListener('click', () => this.toggleTvMode());
    if (this.btnOpenJamsune) this.btnOpenJamsune.addEventListener('click', () => this.openJamsuneModal());
    if (this.btnCloseJamsune) this.btnCloseJamsune.addEventListener('click', () => this.closeJamsuneModal());
    if (this.btnCloseJamsuneBottom) this.btnCloseJamsuneBottom.addEventListener('click', () => this.closeJamsuneModal());
    if (this.jamsuneBackdrop) {
      this.jamsuneBackdrop.addEventListener('click', (e) => {
        if (e.target === this.jamsuneBackdrop) this.closeJamsuneModal();
      });
    }

    this.filterTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        this.activeFilter = tab.dataset.filter || 'all';
        this._syncFilterTabs();
        this.renderShelf();
      });
    });

    this.searchInput.addEventListener('input', () => {
      this.searchQuery = this.searchInput.value.trim().toLowerCase();
      this.renderShelf();
    });

    this.btnResetFilter.addEventListener('click', () => {
      this.activeFilter = 'all';
      this.searchQuery = '';
      this.searchInput.value = '';
      this._syncFilterTabs();
      this.renderShelf();
    });

    this.btnResumeBook.addEventListener('click', () => {
      const id = getLastBookId();
      const summary = this.catalog.find((b) => b.id === id);
      if (summary) this.openBook(summary);
    });

    window.addEventListener('hashchange', () => this._handleRouteFromHash());
    window.addEventListener('keydown', (e) => this._handleGlobalKeydown(e));
  }

  async init() {
    const s = getSettings();
    this.narrator.setRate(s.rate);
    this.narrator.setEngine(s.voiceEngine);
    this.applyTvMode(s.tvMode);
    this.updateWordbookBadge(getSavedWords().length);

    try {
      const [catRes] = await Promise.all([
        fetch('./data/catalog.json'),
        this.dictionary.load(),
      ]);
      if (!catRes.ok) throw new Error('Failed to load catalog.json');
      this.catalog = await catRes.json();
    } catch (err) {
      this.booksGrid.innerHTML = `<div class="empty-state"><p>도서관 자료를 불러오지 못했어요. 새로고침해 주세요.</p></div>`;
      console.error(err);
      return;
    }

    this.updateProgressCounters();
    this.renderShelf();
    this._handleRouteFromHash();
  }

  applyTvMode(enabled) {
    document.body.classList.toggle('tv-mode', Boolean(enabled));
    this.btnToggleTvShelf.setAttribute('aria-pressed', String(Boolean(enabled)));
    this.tvModeLabelShelf.textContent = enabled ? 'TV 모드 켜짐' : 'TV 큰 화면';
    this.reader.syncSettingsUI();
  }

  toggleTvMode() {
    const next = !getSettings().tvMode;
    updateSettings({ tvMode: next });
    this.applyTvMode(next);
    this.showToast(next ? '📺 TV 큰 화면 모드를 켰어요!' : '기본 화면 크기로 돌아왔어요.');
  }

  updateWordbookBadge(count) {
    this.wbBadge.textContent = String(count);
  }

  updateProgressCounters() {
    const total = this.catalog.length;
    const done = this.catalog.filter((b) => isBookCompleted(b.id)).length;
    this.totalCount.textContent = String(total);
    this.completedCount.textContent = String(done);
    this.countAll.textContent = String(total);
    if (this.countModern) this.countModern.textContent = String(this.catalog.filter((b) => b.isModern).length);
    this.countL1.textContent = String(this.catalog.filter((b) => b.level === 1).length);
    this.countL2.textContent = String(this.catalog.filter((b) => b.level === 2).length);
    this.countL3.textContent = String(this.catalog.filter((b) => b.level === 3).length);
    this.countDone.textContent = String(done);

    if (this.jCount12) this.jCount12.textContent = `${this.catalog.filter((b) => b.jamsuneStage === 'J1~J2').length}권`;
    if (this.jCount2) this.jCount2.textContent = `${this.catalog.filter((b) => b.jamsuneStage === 'J2').length}권`;
    if (this.jCount3) this.jCount3.textContent = `${this.catalog.filter((b) => b.jamsuneStage === 'J3').length}권`;
    if (this.jCount34) this.jCount34.textContent = `${this.catalog.filter((b) => b.jamsuneStage === 'J3~J4').length}권`;
  }

  openJamsuneModal() {
    if (!this.jamsuneBackdrop) return;
    this.jamsuneBackdrop.hidden = false;
    this.btnCloseJamsune?.focus();
  }

  closeJamsuneModal() {
    if (!this.jamsuneBackdrop) return;
    this.jamsuneBackdrop.hidden = true;
  }

  isJamsuneModalOpen() {
    return Boolean(this.jamsuneBackdrop && !this.jamsuneBackdrop.hidden);
  }

  _syncFilterTabs() {
    this.filterTabs.forEach((tab) => {
      const active = tab.dataset.filter === this.activeFilter;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
  }

  renderResumeBanner() {
    const lastId = getLastBookId();
    const summary = lastId ? this.catalog.find((b) => b.id === lastId) : null;
    if (!summary) {
      this.resumeBanner.hidden = true;
      return;
    }
    const pageIdx = getLastPage(summary.id);
    this.resumeCover.src = summary.cover;
    this.resumeCover.alt = `${summary.titleEn} 표지`;
    this.resumeTitleEn.textContent = summary.titleEn;
    this.resumeTitleKo.textContent = summary.titleKo;
    this.resumePageInfo.textContent = isBookCompleted(summary.id)
      ? `완독한 그림책 · 총 ${summary.pageCount}쪽`
      : `지난번에 ${pageIdx + 1}쪽까지 읽었어요 (총 ${summary.pageCount}쪽)`;
    this.resumeBanner.hidden = false;
  }

  renderShelf() {
    this.updateProgressCounters();
    this.renderResumeBanner();

    const q = this.searchQuery;
    const filtered = this.catalog.filter((book) => {
      if (this.activeFilter === 'completed' && !isBookCompleted(book.id)) return false;
      if (this.activeFilter === 'modern' && !book.isModern) return false;
      if (['1', '2', '3'].includes(this.activeFilter) && String(book.level) !== this.activeFilter) return false;
      if (q) {
        const hay = `${book.titleEn} ${book.titleKo} ${book.author} ${book.category} ${book.jamsuneStage || ''} ${book.isModern ? '최신 현대 modern new book dash' : ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      const mDiff = Number(Boolean(b.isModern)) - Number(Boolean(a.isModern));
      if (mDiff !== 0) return mDiff;
      return (a.number || 0) - (b.number || 0);
    });

    this.booksGrid.innerHTML = '';
    if (filtered.length === 0) {
      this.emptyState.hidden = false;
      return;
    }
    this.emptyState.hidden = true;

    const state = getState();
    for (const book of filtered) {
      const done = isBookCompleted(book.id);
      const savedIdx = state.lastPage[book.id];
      const pct = done
        ? 100
        : (typeof savedIdx === 'number' && savedIdx > 0 ? Math.min(95, Math.round(((savedIdx + 1) / book.pageCount) * 100)) : 0);

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'book-card';
      card.id = `book-card-${book.id}`;
      card.style.setProperty('--book-accent', book.accentColor || '#2E7D6B');
      card.setAttribute('aria-label', `${book.titleKo} (${book.titleEn}) 읽기`);

      card.innerHTML = `
        <div class="book-cover-wrap">
          <img src="${book.cover}" alt="${book.titleEn} 표지" class="book-cover-img" loading="lazy">
          <span class="book-num-tag">#${String(book.number).padStart(2, '0')}</span>
          ${done ? '<span class="book-done-ribbon">★ 완독</span>' : (book.isModern ? '<span class="book-new-ribbon">✨ 최신</span>' : '')}
        </div>
        <div class="book-card-body">
          <div class="book-meta-row">
            <span class="book-badges-left">
              <span class="level-badge level-${book.level}">${book.level}단계</span>
              ${book.jamsuneStage ? `<span class="jamsune-badge" title="잠수네 난이도 참고 기준">${book.jamsuneStage}</span>` : ''}
            </span>
            <span class="book-page-count">${book.isModern && book.year ? `${book.year} · ` : ''}${book.pageCount}쪽</span>
          </div>
          <h3 class="book-title-en" lang="en">${book.titleEn}</h3>
          <p class="book-title-ko">${book.titleKo}</p>
          ${pct > 0 ? `
          <div class="book-progress-bar" aria-label="읽기 진행률 ${pct}%">
            <div class="book-progress-track">
              <div class="book-progress-fill ${done ? 'is-done' : ''}" style="width: ${pct}%"></div>
            </div>
          </div>` : ''}
        </div>
      `;

      card.addEventListener('click', () => this.openBook(book));
      this.booksGrid.appendChild(card);
    }
  }

  async openBook(bookSummary, requestedPageIdx = null) {
    this.shelfView.hidden = true;
    try {
      await this.reader.openBook(bookSummary, requestedPageIdx);
    } catch (err) {
      this.shelfView.hidden = false;
      this.showToast('이 책을 열지 못했어요. 다시 시도해 주세요.');
      console.error(err);
    }
  }

  openNextBook(currentId) {
    const idx = this.catalog.findIndex((b) => b.id === currentId);
    const nextBook = idx >= 0 && idx + 1 < this.catalog.length ? this.catalog[idx + 1] : this.catalog[0];
    if (nextBook) this.openBook(nextBook, 0);
  }

  _handleRouteFromHash() {
    const hash = window.location.hash || '';
    const m = hash.match(/^#book\/([^/]+)(?:\/p(\d+))?/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      const pNum = m[2] ? Math.max(0, Number(m[2]) - 1) : null;
      const summary = this.catalog.find((b) => b.id === id);
      if (summary) {
        this.openBook(summary, pNum);
        return;
      }
    }
    if (this.reader.isOpen()) {
      this.reader.exit();
    }
  }

  _handleGlobalKeydown(e) {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

    // Escape closes top-most modal first, then returns to shelf
    if (e.key === 'Escape') {
      if (this.isJamsuneModalOpen()) {
        e.preventDefault();
        this.closeJamsuneModal();
        return;
      }
      if (this.dictionary.isWordModalOpen()) {
        e.preventDefault();
        this.dictionary.closeWordModal();
        return;
      }
      if (this.dictionary.isWordbookOpen()) {
        e.preventDefault();
        this.dictionary.closeWordbook();
        return;
      }
      if (this.reader.isCompleteModalOpen()) {
        e.preventDefault();
        this.reader.closeCompleteModal();
        return;
      }
      if (this.reader.isOpen()) {
        e.preventDefault();
        this.reader.exit();
        return;
      }
    }

    if (isTyping) return;
    if (this.isJamsuneModalOpen() || this.dictionary.isWordModalOpen() || this.dictionary.isWordbookOpen() || this.reader.isCompleteModalOpen()) {
      return;
    }

    // Reader shortcuts (TV remote / keyboard D-pad)
    if (this.reader.isOpen()) {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.reader.nextPage();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.reader.prevPage();
      } else if (e.key === ' ' && tag !== 'button') {
        e.preventDefault();
        this.reader.togglePlayPause();
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        this.reader.toggleKorean();
      } else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        this.reader.toggleAutoTurn();
      }
      return;
    }

    // Bookshelf 4-way TV remote / keyboard D-pad navigation
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      const cards = Array.from(this.booksGrid.querySelectorAll('.book-card'));
      if (cards.length === 0) return;
      const curIdx = cards.indexOf(document.activeElement);
      const gridStyle = window.getComputedStyle(this.booksGrid);
      const cols = Math.max(1, gridStyle.gridTemplateColumns.split(' ').filter(Boolean).length);

      let nextIdx = curIdx;
      if (curIdx === -1) {
        nextIdx = 0;
      } else if (e.key === 'ArrowRight') {
        nextIdx = Math.min(cards.length - 1, curIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        nextIdx = Math.max(0, curIdx - 1);
      } else if (e.key === 'ArrowDown') {
        nextIdx = Math.min(cards.length - 1, curIdx + cols);
      } else if (e.key === 'ArrowUp') {
        if (curIdx - cols < 0) return; // Allow normal scroll/focus to header
        nextIdx = curIdx - cols;
      }

      e.preventDefault();
      cards[nextIdx].focus();
      cards[nextIdx].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  showToast(message) {
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true;
    }, 2400);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new WebBookApp();
  app.init();
});
