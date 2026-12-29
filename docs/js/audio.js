/**
 * Dual-engine female English narrator for WebBook.
 * Primary engine ('studio'): pre-generated HTML5 <audio> MP3s (en-US-AriaNeural)
 *   with preservesPitch and 60fps requestAnimationFrame karaoke word sync.
 * Secondary engine ('browser'): Web Speech API strictly selecting a female English voice.
 */

const FEMALE_PRIORITY = [
  'aria',
  'jenny',
  'ana',
  'samantha',
  'zira',
  'google us english',
  'victoria',
  'karen',
  'moira',
  'tessa',
  'allison',
  'ava',
  'susan',
  'sara',
  'sarah',
  'emily',
  'emma',
  'olivia',
  'sonia',
  'libby',
  'hazel',
  'female',
];

const MALE_REJECT = [
  'david', 'mark', 'daniel', 'guy', 'brian', 'alex', 'fred', 'george',
  'thomas', 'oliver', 'james', 'ryan', 'eric', 'steffan', 'andrew',
  'roger', 'christopher', 'rishi', 'aaron', 'male', 'arthur', 'albert',
];

export class NarratorEngine {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.wordAudio = new Audio();
    this.wordAudio.preload = 'auto';

    this.rate = 1.0;
    this.engine = 'studio';
    this.rafId = null;
    this.isPlaying = false;
    this.isPaused = false;
    this.currentTimings = [];
    this.activeTimingIdx = -1;
    this.callbacks = {};
    this.availableVoices = [];
    this.preferredFemaleVoice = null;
    this.synthSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

    this._bindAudioEvents();
    this._initVoices();
  }

  _initVoices() {
    if (!this.synthSupported) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.availableVoices = voices;
      const enVoices = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
      const nonMale = enVoices.filter((v) => {
        const name = (v.name || '').toLowerCase();
        return !MALE_REJECT.some((m) => name.includes(m));
      });
      const pool = nonMale.length ? nonMale : enVoices;

      let best = null;
      let bestScore = -1;
      for (const v of pool) {
        const n = (v.name || '').toLowerCase();
        let score = v.lang.toLowerCase().startsWith('en-us') ? 50 : 20;
        for (let i = 0; i < FEMALE_PRIORITY.length; i++) {
          if (n.includes(FEMALE_PRIORITY[i])) {
            score += (FEMALE_PRIORITY.length - i) * 10;
            break;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          best = v;
        }
      }
      this.preferredFemaleVoice = best;
    };

    pick();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.addEventListener('voiceschanged', pick);
    }
  }

  _bindAudioEvents() {
    this.audio.addEventListener('ended', () => {
      this._stopSyncLoop();
      this.isPlaying = false;
      this.isPaused = false;
      this.callbacks.onWordHighlight?.(-1);
      this.callbacks.onStateChange?.('ended');
      this.callbacks.onEnded?.();
    });

    this.audio.addEventListener('error', () => {
      if (!this.isPlaying) return;
      // Fallback cleanly to browser female voice if studio MP3 fails to load
      if (this.currentText && this.synthSupported) {
        this._speakBrowserText(this.currentText, true);
      } else {
        this.stop();
        this.callbacks.onError?.('음성 파일을 불러오지 못했어요.');
      }
    });
  }

  setRate(rate) {
    this.rate = Number(rate) || 1.0;
    try {
      this.audio.preservesPitch = true;
      this.audio.webkitPreservesPitch = true;
      this.audio.mozPreservesPitch = true;
    } catch {
      // Ignore if unsupported
    }
    this.audio.playbackRate = this.rate;
  }

  setEngine(engine) {
    this.engine = engine === 'browser' ? 'browser' : 'studio';
  }

  getAvailableFemaleVoices() {
    return this.availableVoices.filter((v) => {
      if (!/^en([-_]|$)/i.test(v.lang)) return false;
      const n = (v.name || '').toLowerCase();
      return !MALE_REJECT.some((m) => n.includes(m));
    });
  }

  _startSyncLoop() {
    this._stopSyncLoop();
    const tick = () => {
      if (!this.isPlaying || this.isPaused) return;
      const ms = this.audio.currentTime * 1000;
      const timings = this.currentTimings;
      let found = -1;
      for (let i = 0; i < timings.length; i++) {
        const [start, end] = timings[i];
        if (ms >= start - 35 && ms <= end + 80) {
          found = i;
          break;
        }
        if (ms < start) break;
      }
      if (found !== this.activeTimingIdx) {
        this.activeTimingIdx = found;
        this.callbacks.onWordHighlight?.(found);
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  _stopSyncLoop() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  playPage(pageData, callbacks = {}) {
    this.stop();
    this.callbacks = callbacks;
    this.currentText = pageData.text || '';
    this.currentTimings = Array.isArray(pageData.timings) ? pageData.timings : [];
    this.activeTimingIdx = -1;

    if (this.engine === 'studio' && pageData.audio) {
      this.isPlaying = true;
      this.isPaused = false;
      this.callbacks.onStateChange?.('playing');
      this.audio.src = pageData.audio;
      this.audio.currentTime = 0;
      this.setRate(this.rate);
      const p = this.audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (this.isPlaying && !this.isPaused) this._startSyncLoop();
        }).catch(() => {
          // If autoplay blocked or decode error, surface gently
          this.isPlaying = false;
          this.callbacks.onStateChange?.('stopped');
        });
      } else {
        this._startSyncLoop();
      }
    } else if (this.synthSupported) {
      this._speakBrowserText(this.currentText, true);
    } else {
      this.callbacks.onError?.('이 기기에서는 음성 재생을 지원하지 않아요.');
    }
  }

  _speakBrowserText(text, isPageNarration = false) {
    if (!this.synthSupported || !text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    if (this.preferredFemaleVoice) utter.voice = this.preferredFemaleVoice;
    utter.pitch = 1.04;
    utter.rate = Math.max(0.65, Math.min(1.3, this.rate * 0.92));

    if (isPageNarration) {
      this.isPlaying = true;
      this.isPaused = false;
      this.callbacks.onStateChange?.('playing');
      utter.onboundary = (e) => {
        if (e.name === 'word') {
          // Approximate timing index by counting words before charIndex
          const before = text.slice(0, e.charIndex).trim();
          const idx = before ? before.split(/\s+/).length : 0;
          this.callbacks.onWordHighlight?.(idx);
        }
      };
      utter.onend = () => {
        this.isPlaying = false;
        this.isPaused = false;
        this.callbacks.onWordHighlight?.(-1);
        this.callbacks.onStateChange?.('ended');
        this.callbacks.onEnded?.();
      };
      utter.onerror = () => {
        this.isPlaying = false;
        this.isPaused = false;
        this.callbacks.onStateChange?.('stopped');
      };
    }

    window.speechSynthesis.speak(utter);
  }

  pause() {
    if (!this.isPlaying || this.isPaused) return;
    this.isPaused = true;
    this._stopSyncLoop();
    if (!this.audio.paused) {
      this.audio.pause();
    } else if (this.synthSupported && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
    }
    this.callbacks.onStateChange?.('paused');
  }

  resume() {
    if (!this.isPlaying || !this.isPaused) return;
    this.isPaused = false;
    this.callbacks.onStateChange?.('playing');
    if (this.audio.src && this.engine === 'studio') {
      this.setRate(this.rate);
      this.audio.play().then(() => this._startSyncLoop()).catch(() => {});
    } else if (this.synthSupported && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
  }

  stop() {
    this._stopSyncLoop();
    this.isPlaying = false;
    this.isPaused = false;
    this.activeTimingIdx = -1;
    try {
      this.audio.pause();
      this.audio.currentTime = 0;
    } catch {
      // Ignore
    }
    try {
      this.wordAudio.pause();
    } catch {
      // Ignore
    }
    if (this.synthSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.callbacks.onWordHighlight?.(-1);
    this.callbacks.onStateChange?.('stopped');
  }

  speakWord(word, audioPath) {
    // Pause page narration politely if active
    if (this.isPlaying && !this.isPaused) {
      this.pause();
    }
    try {
      this.wordAudio.pause();
    } catch {
      // Ignore
    }
    if (this.synthSupported) {
      try { window.speechSynthesis.cancel(); } catch {}
    }

    if (audioPath && this.engine === 'studio') {
      this.wordAudio.src = audioPath;
      this.wordAudio.currentTime = 0;
      this.wordAudio.playbackRate = 1.0;
      const p = this.wordAudio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => this._speakBrowserText(word, false));
      }
      return;
    }
    this._speakBrowserText(word, false);
  }

  speakSentence(text, onUnsupported) {
    if (this.isPlaying && !this.isPaused) {
      this.pause();
    }
    if (this.synthSupported) {
      this._speakBrowserText(text, false);
    } else if (typeof onUnsupported === 'function') {
      onUnsupported('이 기기에서는 예문 음성 재생을 지원하지 않아요.');
    } else {
      this.callbacks.onError?.('이 기기에서는 예문 음성 재생을 지원하지 않아요.');
    }
  }
}
