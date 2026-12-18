/**
 * AnyTool.io - Core JavaScript Engine
 * Provides Theme Management, Bilingual Support (EN/ML), Command Palette (Ctrl+K),
 * Favorites & Recents Tracking, and UI Feedback.
 */

const AnyTool = {
  // --- 1. THEME MANAGER (Light & Dark Theme Engine) ---
  currentTheme: localStorage.getItem('anytool_theme') || 'dark',

  initTheme() {
    this.applyTheme(this.currentTheme);
  },

  toggleTheme() {
    const nextTheme = this.currentTheme === 'dark' ? 'light' : 'dark';
    this.setTheme(nextTheme);
  },

  setTheme(theme) {
    this.currentTheme = theme;
    localStorage.setItem('anytool_theme', theme);
    this.applyTheme(theme);
    this.showToast(theme === 'dark' ? 'Switched to Dark Theme 🌙' : 'Switched to Light Theme ☀️', 'info');
  },

  applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    this.updateThemeIcons(theme);
  },

  updateThemeIcons(theme) {
    document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
      if (theme === 'light') {
        btn.innerHTML = '<span>🌙</span><span class="hidden sm:inline">Dark</span>';
      } else {
        btn.innerHTML = '<span>☀️</span><span class="hidden sm:inline">Light</span>';
      }
    });
  },
  // --- 2. BILINGUAL SUPPORT (EN & ML) ---
  currentLang: localStorage.getItem('anytool_lang') || 'en',

  translations: {
    en: {
      siteTagline: "One Website – All Digital Tools.",
      heroSub: "100% Free, secure, in-browser digital toolkit. Zero data collection, zero registration — private and instant.",
      searchPlaceholder: "Search 50+ tools (e.g. merge pdf, hash, json, base64, subnet)...",
      pressCtrlK: "Press Ctrl + K",
      allTools: "All Tools",
      pdfTools: "PDF Suite",
      imageTools: "Image & Photo",
      qrTools: "QR & Barcode",
      cyberTools: "Cyber Security",
      devTools: "Developer & Code",
      csTools: "Computer Science",
      textTools: "Text & Docs",
      calcTools: "Calculators & Units",
      pythonTools: "Python & Turtle",
      recentTools: "Recently Used",
      favoriteTools: "Favorite Tools",
      noResults: "No matching tools found.",
      copied: "Copied to clipboard! ✓",
      feedbackTitle: "Share Your Feedback & Suggestions",
      sendFeedback: "Send Feedback ✉️"
    },
    ml: {
      siteTagline: "എല്ലാ ഡിജിറ്റൽ ടൂളുകളും ഒരൊറ്റ വെബ്‌സൈറ്റിൽ.",
      heroSub: "100% സൗജന്യം, സുരക്ഷിതം, അതിവേഗം. നിങ്ങളുടെ ഫയലുകൾ ബ്രൗസറിൽ മാത്രം പ്രവർത്തിക്കുന്നു — ലോഗിൻ ആവശ്യമില്ല.",
      searchPlaceholder: "ഏതൊരു ടൂളും തിരയൂ (ഉദാ: PDF, ബാക്ക്ഗ്രൗണ്ട് മാറ്റാൻ, QR, ബൈനറി, ഹാഷ്)...",
      pressCtrlK: "Ctrl + K അമർത്തുക",
      allTools: "എല്ലാ ടൂളുകളും",
      pdfTools: "PDF ടൂളുകൾ",
      imageTools: "ഇമേജ് ടൂളുകൾ",
      qrTools: "QR & ബാർകോഡ്",
      cyberTools: "സൈബർ സെക്യൂരിറ്റി",
      devTools: "ഡെവലപ്പർ ടൂളുകൾ",
      csTools: "കമ്പ്യൂട്ടർ സയൻസ്",
      textTools: "ടെക്സ്റ്റ് ടൂളുകൾ",
      calcTools: "ദൈനംദിന കാൽക്കുലേറ്ററുകൾ",
      pythonTools: "പൈത്തൺ & ടർടിൽ",
      recentTools: "അടുത്തിടെ ഉപയോഗിച്ചവ",
      favoriteTools: "പ്രിയപ്പെട്ടവ",
      noResults: "അനുയോജ്യമായ ടൂളുകൾ കണ്ടെത്തിയില്ല.",
      copied: "ക്ലിപ്പ്ബോർഡിലേക്ക് കോപ്പി ചെയ്തു! ✓",
      feedbackTitle: "നിങ്ങളുടെ നിർദ്ദേശങ്ങളും അഭിപ്രായങ്ങളും അറിയിക്കാം",
      sendFeedback: "അഭിപ്രായം അയക്കുക ✉️"
    }
  },

  initLanguage() {
    this.applyLanguage(this.currentLang);
  },

  setLanguage(lang) {
    this.currentLang = lang;
    localStorage.setItem('anytool_lang', lang);
    this.applyLanguage(lang);
    this.showToast(lang === 'ml' ? 'മലയാളം ഭാഷ തെരഞ്ഞെടുത്തു' : 'Switched to English', 'info');
  },

  toggleLanguage() {
    this.setLanguage(this.currentLang === 'en' ? 'ml' : 'en');
  },

  applyLanguage(lang) {
    const t = this.translations[lang] || this.translations.en;
    
    // Update language toggle buttons
    document.querySelectorAll('.lang-toggle-btn').forEach(btn => {
      btn.innerText = lang === 'en' ? '🌐 മലയാളം' : '🌐 English';
    });

    // Update data-i18n elements
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      if (t[key]) {
        if (el.tagName === 'INPUT' && el.getAttribute('placeholder')) {
          el.placeholder = t[key];
        } else {
          el.innerText = t[key];
        }
      }
    });

    // Update Malayalam tool subtitles if elements exist
    document.querySelectorAll('[data-title-ml]').forEach(el => {
      const enTitle = el.getAttribute('data-title-en') || el.innerText;
      const mlTitle = el.getAttribute('data-title-ml');
      if (lang === 'ml' && mlTitle) {
        el.innerText = mlTitle;
      } else if (lang === 'en' && enTitle) {
        el.innerText = enTitle;
      }
    });
  },

  // --- 3. TOAST NOTIFICATIONS ---
  showToast(message, type = 'success') {
    let toast = document.getElementById('anytoolToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'anytoolToast';
      toast.className = 'fixed bottom-20 right-6 z-50 px-5 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 border backdrop-blur-md';
      document.body.appendChild(toast);
    }

    if (type === 'success') {
      toast.className = 'fixed bottom-20 right-6 z-50 px-5 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 border backdrop-blur-md bg-emerald-950/90 text-emerald-300 border-emerald-800 show';
      toast.innerHTML = `<span>✓</span><span>${message}</span>`;
    } else if (type === 'error') {
      toast.className = 'fixed bottom-20 right-6 z-50 px-5 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 border backdrop-blur-md bg-rose-950/90 text-rose-300 border-rose-800 show';
      toast.innerHTML = `<span>⚠️</span><span>${message}</span>`;
    } else {
      toast.className = 'fixed bottom-20 right-6 z-50 px-5 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 border backdrop-blur-md bg-slate-900/90 text-cyan-300 border-cyan-800 show';
      toast.innerHTML = `<span>ℹ️</span><span>${message}</span>`;
    }

    setTimeout(() => {
      toast.classList.remove('show');
    }, 2800);
  },

  // --- 4. CLIPBOARD COPY ---
  copyToClipboard(text, successMsg = null) {
    if (!text || text.trim() === '') {
      this.showToast('Nothing to copy!', 'error');
      return;
    }
    navigator.clipboard.writeText(text).then(() => {
      const msg = successMsg || (this.currentLang === 'ml' ? this.translations.ml.copied : this.translations.en.copied);
      this.showToast(msg, 'success');
    }).catch(err => {
      this.showToast('Failed to copy', 'error');
    });
  },

  // --- 5. RECENTS & FAVORITES TRACKER ---
  trackTool(id, title, url, icon, category) {
    try {
      let recents = JSON.parse(localStorage.getItem('anytool_recents') || '[]');
      recents = recents.filter(item => item.id !== id);
      recents.unshift({ id, title, url, icon, category, timestamp: Date.now() });
      if (recents.length > 8) recents.pop();
      localStorage.setItem('anytool_recents', JSON.stringify(recents));
    } catch (e) {}
  },

  getRecents() {
    try {
      return JSON.parse(localStorage.getItem('anytool_recents') || '[]');
    } catch (e) {
      return [];
    }
  },

  toggleFavorite(id, title, url, icon, category) {
    try {
      let favs = JSON.parse(localStorage.getItem('anytool_favs') || '[]');
      const exists = favs.some(f => f.id === id);
      if (exists) {
        favs = favs.filter(f => f.id !== id);
        this.showToast('Removed from favorites', 'info');
      } else {
        favs.push({ id, title, url, icon, category });
        this.showToast('Added to favorites! ★', 'success');
      }
      localStorage.setItem('anytool_favs', JSON.stringify(favs));
      return !exists;
    } catch (e) {
      return false;
    }
  },

  isFavorite(id) {
    try {
      const favs = JSON.parse(localStorage.getItem('anytool_favs') || '[]');
      return favs.some(f => f.id === id);
    } catch (e) {
      return false;
    }
  },

  // --- 6. COMMAND PALETTE (Ctrl + K) ---
  initCommandPalette(toolsList = []) {
    let modal = document.getElementById('commandPaletteModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'commandPaletteModal';
      modal.className = 'fixed inset-0 z-50 hidden flex items-start justify-center pt-20 px-4 cmd-modal-backdrop';
      modal.innerHTML = `
        <div class="bg-slate-900 border border-slate-700/80 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col text-slate-100 animate-in fade-in zoom-in-95 duration-150">
          <div class="p-4 border-b border-slate-800 flex items-center space-x-3">
            <svg class="w-5 h-5 text-cyan-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
            <input id="cmdSearchInput" type="text" placeholder="Type a command or search any tool..." class="w-full bg-transparent border-none text-sm sm:text-base focus:outline-none text-slate-100 placeholder-slate-500 font-medium">
            <kbd class="text-[10px] uppercase font-mono px-2 py-1 rounded bg-slate-800 border border-slate-700 text-slate-400">ESC</kbd>
          </div>
          <div id="cmdResultsList" class="max-h-96 overflow-y-auto p-2 space-y-1"></div>
          <div class="px-4 py-2.5 bg-slate-950/80 border-t border-slate-800 text-[11px] text-slate-500 flex justify-between items-center font-mono">
            <span>Navigate: ↑ ↓ • Select: ↵</span>
            <span>AnyTool Quick Launcher</span>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      });
    }

    const input = document.getElementById('cmdSearchInput');
    const results = document.getElementById('cmdResultsList');

    const renderResults = (query = '') => {
      const q = query.toLowerCase().trim();
      const filtered = toolsList.filter(t => 
        t.title.toLowerCase().includes(q) || 
        t.desc.toLowerCase().includes(q) || 
        (t.category && t.category.toLowerCase().includes(q))
      );

      if (filtered.length === 0) {
        results.innerHTML = '';
        const empty = document.createElement('div');
        empty.className = 'p-8 text-center text-xs text-slate-500 font-medium';
        empty.textContent = `No tools matching "${query}"`;
        results.appendChild(empty);
        return;
      }

      results.innerHTML = filtered.map((t, idx) => `
        <a href="${t.url}" class="cmd-item flex items-center justify-between p-3 rounded-2xl hover:bg-slate-800/80 transition group ${idx === 0 ? 'bg-slate-800/50' : ''}">
          <div class="flex items-center space-x-3">
            <span class="text-xl p-2 rounded-xl bg-slate-800 border border-slate-700/60">${t.icon || '⚡'}</span>
            <div>
              <div class="text-sm font-bold text-slate-200 group-hover:text-cyan-400 transition">${t.title}</div>
              <div class="text-xs text-slate-500 line-clamp-1">${t.desc}</div>
            </div>
          </div>
          <span class="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 uppercase tracking-wider">${t.category || 'Tool'}</span>
        </a>
      `).join('');
    };

    input.addEventListener('input', () => renderResults(input.value));

    // Keyboard shortcut Ctrl + K or Cmd + K
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        modal.classList.remove('hidden');
        input.value = '';
        renderResults('');
        input.focus();
      } else if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
        modal.classList.add('hidden');
      }
    });
  }
};

// Auto-initialize theme, language, and Master Offline Service Worker on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  AnyTool.initTheme();
  AnyTool.initLanguage();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js')
      .then(reg => console.log('[AnyTool Master Offline SW] Active for whole site:', reg.scope))
      .catch(err => console.warn('[AnyTool SW] Offline register note:', err));
  }
});


// --- 7. GOOGLE AUTH & USER MODE ENGINE ---
AnyTool.Auth = {
  currentUser: null,
  googleClientId: '323551612032-hhef4g97ee9k60ipk1s0a80fbmcnlvck.apps.googleusercontent.com',
  currentProfileTab: 'profile',

  pendingAction: null,

  init() {
    // 1. Load saved user from localStorage & silently sync with server
    try {
      const saved = localStorage.getItem('anytool_user');
      if (saved) {
        this.currentUser = JSON.parse(saved);
        fetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.currentUser)
        }).catch(() => {});
      }
    } catch (e) {
      this.currentUser = null;
    }

    // 2. Fetch Google Client ID and init Google Identity Services
    this.fetchGoogleConfig();

    // 3. Mount UI in navigation bar & bottom profile
    this.renderNavWidget();
    this.renderBottomProfileWidget();
    this.renderFooterUsersBar();

    // 4. Apply current user mode
    this.applyUserMode(this.currentUser ? (this.currentUser.mode || 'standard') : 'guest');

    // 5. FIRST-TIME WEB OPEN PROMPT (One time only)
    this.checkFirstVisitPrompt();

    // 6. Listen for feedback, suggestions, and issue reporting to require Google Login
    this.attachFeedbackInterceptors();
  },

  checkFirstVisitPrompt() {
    // If already signed in, don't show
    if (this.currentUser) return;

    // Check if user has already seen the first-time prompt
    const hasSeen = localStorage.getItem('anytool_first_visit_prompt_seen');
    if (!hasSeen) {
      // Mark as seen so it only happens ONE TIME EVER
      localStorage.setItem('anytool_first_visit_prompt_seen', 'true');

      // Slight delay so the homepage loads smoothly first
      setTimeout(() => {
        if (!this.currentUser) {
          this.openLoginModal({
            title: "Welcome to AnyTool.io! 👋",
            subtitle: "One Website – All Digital Tools. Sign in with Google to sync bookmarks, access Pro developer modes, or continue exploring as Guest.",
            showGuestSkip: true
          });
        }
      }, 800);
    }
  },

  attachFeedbackInterceptors() {
    // Intercept feedback/report submissions across any page
    document.addEventListener('submit', (e) => {
      const form = e.target;
      if (form && (form.id === 'fbForm' || form.classList.contains('feedback-form'))) {
        if (!this.currentUser) {
          e.preventDefault();
          e.stopImmediatePropagation();
          
          this.pendingAction = () => {
            // Auto fill sender contact if available
            const contactInput = form.querySelector('#fbContact');
            if (contactInput && this.currentUser) {
              contactInput.value = this.currentUser.name + ' (' + (this.currentUser.email || '') + ')';
            }
            // Trigger actual submit
            if (typeof form.requestSubmit === 'function') {
              form.requestSubmit();
            } else {
              form.submit();
            }
          };

          this.openLoginModal({
            title: "Sign in with Google to Submit 💬",
            subtitle: "Please connect with your Google account to share feedback, report a bug, or suggest a new tool. This allows us to notify you when your requested tool is ready!",
            showGuestSkip: false
          });
        }
      }
    }, true);
  },

  requireLogin(actionCallback, reasonText = "Please sign in with Google to continue.") {
    if (this.currentUser) {
      if (actionCallback) actionCallback();
      return true;
    }
    this.pendingAction = actionCallback;
    this.openLoginModal({
      title: "Google Sign-In Required",
      subtitle: reasonText,
      showGuestSkip: false
    });
    return false;
  },

  async fetchGoogleConfig() {
    try {
      const res = await fetch('/api/auth/config');
      const data = await res.json();
      this.googleClientId = data.clientId;
      this.loadGoogleGSI();
    } catch (e) {
      console.warn('Auth config fetch failed, using fallback.');
    }
  },

  loadGoogleGSI() {
    if (document.getElementById('google-gsi-script')) return;
    const script = document.createElement('script');
    script.id = 'google-gsi-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      this.setupGoogleOneTap();
      this.renderGoogleGisButton();
    };
    document.head.appendChild(script);
  },

  setupGoogleOneTap() {
    if (window.google && this.googleClientId && !this.currentUser) {
      try {
        window.google.accounts.id.initialize({
          client_id: this.googleClientId,
          callback: (response) => this.handleGoogleCredentialResponse(response),
          auto_select: false,
          cancel_on_tap_outside: true,
          use_fedcm_for_prompt: false
        });
      } catch (err) {
        console.warn('Google One Tap init:', err);
      }
    }
  },

  handleGoogleCredentialResponse(response) {
    if (!response || !response.credential) return;
    try {
      const base64Url = response.credential.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(atob(base64).split('').map(c => {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      const payload = JSON.parse(jsonPayload);

      this.loginWithProfile({
        sub: payload.sub,
        name: payload.name,
        given_name: payload.given_name || payload.name?.split(' ')[0],
        email: payload.email,
        picture: payload.picture,
        mode: 'standard'
      });
    } catch (e) {
      console.error('Failed to parse Google JWT:', e);
      AnyTool.showToast('Failed to parse Google sign-in response', 'error');
    }
  },

  async loginWithProfile(profile) {
    try {
      const res = await fetch('/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile)
      });
      const data = await res.json();
      if (data.success && data.user) {
        this.currentUser = data.user;
      } else {
        this.currentUser = profile;
      }
    } catch (err) {
      this.currentUser = profile;
    }

    localStorage.setItem('anytool_user', JSON.stringify(this.currentUser));
    this.renderNavWidget();
    this.renderBottomProfileWidget();
    this.renderFooterUsersBar();
    this.applyUserMode(this.currentUser.mode || 'standard');
    this.closeModal('anytoolAuthModal');
    if (typeof window.loadUserAvatarStack === 'function') {
      window.loadUserAvatarStack();
    }
    if (this.pendingAction) {
      const action = this.pendingAction;
      this.pendingAction = null;
      setTimeout(() => action(), 300);
    }
    AnyTool.showToast(`Welcome, ${this.currentUser.name}! (Mode: ${this.getModeLabel(this.currentUser.mode)})`, 'success');
  },

  logout() {
    this.currentUser = null;
    localStorage.removeItem('anytool_user');
    this.renderNavWidget();
    this.renderBottomProfileWidget();
    this.applyUserMode('guest');
    this.closeModal('anytoolProfileModal');
    AnyTool.showToast('Signed out. Switched to Guest Mode.', 'info');
  },

  async setMode(newMode) {
    if (!this.currentUser) {
      AnyTool.showToast('Please sign in with Google to set custom user mode', 'error');
      return;
    }
    this.currentUser.mode = newMode;
    localStorage.setItem('anytool_user', JSON.stringify(this.currentUser));

    try {
      await fetch('/api/auth/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: this.currentUser.email, mode: newMode })
      });
    } catch (e) {}

    this.applyUserMode(newMode);
    this.renderNavWidget();
    this.renderBottomProfileWidget();
    this.renderProfileModalContent();
    AnyTool.showToast(`Switched to ${this.getModeLabel(newMode)} Mode! ⚡`, 'success');
  },

  getModeLabel(mode) {
    switch (mode) {
      case 'pro': return 'Pro Developer';
      case 'cyber': return 'Cyber Security';
      case 'standard': return 'Standard User';
      default: return 'Guest';
    }
  },

  getModeBadge(mode) {
    switch (mode) {
      case 'pro':
        return '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-950/80 text-purple-300 border border-purple-700/80 flex items-center space-x-1"><span>⚡</span><span>Pro Dev</span></span>';
      case 'cyber':
        return '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-cyan-950/80 text-cyan-300 border border-cyan-700/80 flex items-center space-x-1"><span>🛡️</span><span>Cyber</span></span>';
      case 'standard':
        return '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-950/80 text-emerald-300 border border-emerald-700/80 flex items-center space-x-1"><span>🟢</span><span>Standard</span></span>';
      default:
        return '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-800 text-slate-400 border border-slate-700 flex items-center space-x-1"><span>👤</span><span>Guest</span></span>';
    }
  },

  applyUserMode(mode) {
    document.documentElement.setAttribute('data-user-mode', mode);
    window.dispatchEvent(new CustomEvent('anytool-mode-change', { detail: { mode } }));
  },

  renderNavWidget() {
    let container = document.getElementById('anytoolAuthContainer');
    const navActions = document.querySelector('nav .flex.items-center.space-x-3') || 
                       document.querySelector('nav .flex.items-center.space-x-2') || 
                       document.querySelector('nav .flex.items-center');

    if (!container && navActions) {
      container = document.createElement('div');
      container.id = 'anytoolAuthContainer';
      container.className = 'flex items-center ml-1';
      navActions.appendChild(container);
    } else if (container && navActions) {
      if (navActions.lastElementChild !== container) {
        navActions.appendChild(container);
      }
    }
    if (!container) return;

    if (this.currentUser) {
      // User request: "login cheyth icon profile web botom only show dont show on nav"
      container.innerHTML = '';
      container.classList.add('hidden');
    } else {
      container.classList.remove('hidden');
      container.innerHTML = `
        <div class="flex items-center">
          <button type="button" onclick="event.stopPropagation(); AnyTool.Auth.openLoginModal({ showGuestSkip: false })" class="flex items-center space-x-1.5 bg-slate-800/90 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 hover:border-cyan-500/60 px-2.5 py-1.5 rounded-xl transition shadow-md font-bold text-xs group" title="Continue with Google">
            <svg class="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
            </svg>
            <span class="hidden sm:inline">Google</span>
          </button>
        </div>
      `;
    }
  },

  renderBottomProfileWidget() {
    let widget = document.getElementById('anytoolBottomProfile');
    if (!this.currentUser) {
      if (widget) widget.remove();
      return;
    }

    if (!widget) {
      widget = document.createElement('div');
      widget.id = 'anytoolBottomProfile';
      widget.className = 'fixed bottom-5 right-5 z-40 flex items-center animate-in fade-in slide-in-from-bottom-3 duration-200';
      document.body.appendChild(widget);
    }

    const u = this.currentUser;
    const initial = (u.given_name || u.name || 'U').charAt(0).toUpperCase();
    const avatarHtml = u.picture 
      ? `<img src="${u.picture}" alt="${u.name}" referrerpolicy="no-referrer" class="w-9 h-9 rounded-full object-cover border-2 border-cyan-500 shadow-md">`
      : `<div class="w-9 h-9 rounded-full bg-gradient-to-tr from-cyan-600 to-indigo-600 text-white font-bold flex items-center justify-center text-xs shadow-md border-2 border-cyan-500">${initial}</div>`;

    widget.innerHTML = `
      <button onclick="AnyTool.Auth.openProfileModal()" class="flex items-center space-x-2.5 bg-slate-900/95 hover:bg-slate-800 text-slate-100 border border-slate-700/90 hover:border-cyan-400 p-1.5 sm:px-3 sm:py-2 rounded-2xl shadow-2xl backdrop-blur-md transition duration-200 group focus:outline-none focus:ring-2 focus:ring-cyan-500/50" title="${u.name} (${this.getModeLabel(u.mode)}) - Click to open Profile & Modes">
        <div class="relative flex-shrink-0">
          ${avatarHtml}
          <span class="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-400 border-2 border-slate-900 rounded-full shadow-sm" title="Active"></span>
        </div>
        <div class="hidden sm:flex flex-col text-left pr-1">
          <span class="text-xs font-bold text-white group-hover:text-cyan-300 leading-tight truncate max-w-[120px]">${u.given_name || u.name}</span>
          <span class="text-[10px] text-cyan-400 font-mono leading-tight">${this.getModeLabel(u.mode)}</span>
        </div>
        <div class="hidden sm:flex items-center text-slate-400 group-hover:text-cyan-400 pl-1 border-l border-slate-800">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
        </div>
      </button>
    `;
  },

  openLoginModal(options = {}) {
    const title = options.title || "Continue with Google";
    const subtitle = options.subtitle || "Sign in with your Google Account to sync bookmarks, access Pro developer modes, and save your preferences.";
    const showGuestSkip = options.showGuestSkip !== false;

    let modal = document.getElementById('anytoolAuthModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'anytoolAuthModal';
      modal.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm';
      document.body.appendChild(modal);
    }

    modal.innerHTML = `
      <div class="bg-slate-900 border border-slate-700/80 rounded-3xl w-full max-w-sm shadow-2xl p-6 sm:p-8 text-slate-100 relative animate-in fade-in zoom-in-95 duration-200">
        <button onclick="AnyTool.Auth.closeModal('anytoolAuthModal')" class="absolute top-5 right-5 text-slate-400 hover:text-white text-lg">✕</button>
        
        <div class="text-center space-y-3 mb-6">
          <div class="w-14 h-14 bg-white rounded-2xl flex items-center justify-center mx-auto shadow-md">
            <svg class="w-8 h-8" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
            </svg>
          </div>
          <h3 class="text-xl font-black text-white">${title}</h3>
          <p class="text-xs text-slate-400 leading-relaxed">${subtitle}</p>
        </div>

        <!-- Google Sign-In: ONLY Continue with Google -->
        <div class="my-5 space-y-3">
          <!-- Official Google GIS rendered button -->
          <div id="googleBtnWrapper" class="flex justify-center"></div>

          <!-- Direct Google OAuth Popup Button (Only Google Sign-In allowed) -->
          <button id="directGoogleBtn" onclick="AnyTool.Auth.startGoogleOAuth()" class="w-full flex items-center justify-center space-x-3 bg-white hover:bg-slate-100 text-slate-900 font-bold py-3 px-4 rounded-2xl shadow-lg transition duration-200 border border-slate-200 text-sm">
            <svg class="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
            </svg>
            <span id="googleBtnLabel">Continue with Google</span>
          </button>

          <div id="googleAuthNotice" class="hidden p-3 rounded-xl bg-amber-950/60 border border-amber-700/70 text-[11px] text-amber-200 leading-relaxed text-left"></div>
        </div>

        <div class="mt-6 pt-4 border-t border-slate-800/80 text-center space-y-3">
          ${showGuestSkip ? `
            <button type="button" onclick="AnyTool.Auth.closeModal('anytoolAuthModal')" class="w-full py-2.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white bg-slate-800/60 hover:bg-slate-800 border border-slate-700/60 transition">
              Skip for now & Continue as Guest →
            </button>
          ` : ''}
          <span class="text-[10px] text-slate-500 flex items-center justify-center space-x-1">
            <span>🔒</span>
            <span>Google Account Authentication • Zero Passwords Stored</span>
          </span>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');

    // Render Google GIS button
    this.renderGoogleGisButton();
  },

  renderGoogleGisButton() {
    if (window.google && window.google.accounts && window.google.accounts.id && this.googleClientId) {
      try {
        const wrapper = document.getElementById('googleBtnWrapper');
        if (wrapper) {
          wrapper.innerHTML = '';
          window.google.accounts.id.renderButton(wrapper, {
            type: 'standard',
            theme: 'filled_blue',
            size: 'large',
            text: 'continue_with',
            shape: 'pill',
            width: 280,
            logo_alignment: 'left'
          });
        }
      } catch (e) {
        console.warn('GIS render error:', e);
      }
    }
  },

  startGoogleOAuth() {
    const btn = document.getElementById('directGoogleBtn');
    const label = document.getElementById('googleBtnLabel');
    if (btn) btn.disabled = true;
    if (label) label.innerText = 'Opening Google...';

    // 1. Try Google OAuth2 Token Client (real Google Account chooser popup)
    if (window.google && window.google.accounts && window.google.accounts.oauth2 && this.googleClientId) {
      try {
        const client = window.google.accounts.oauth2.initTokenClient({
          client_id: this.googleClientId,
          scope: 'openid email profile',
          callback: async (tokenResponse) => {
            if (tokenResponse && tokenResponse.access_token) {
              try {
                const uRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                  headers: { Authorization: `Bearer ${tokenResponse.access_token}` }
                });
                const u = await uRes.json();
                this.loginWithProfile({
                  sub: u.sub,
                  name: u.name || 'Google User',
                  given_name: u.given_name || (u.name ? u.name.split(' ')[0] : 'User'),
                  email: u.email,
                  picture: u.picture,
                  mode: 'standard'
                });
                return;
              } catch (err) {
                console.warn('Userinfo fetch failed:', err);
              }
            }
            if (btn) btn.disabled = false;
            if (label) label.innerText = 'Continue with Google';
          },
          error_callback: (err) => {
            if (btn) btn.disabled = false;
            if (label) label.innerText = 'Continue with Google';
            const notice = document.getElementById('googleAuthNotice');
            if (notice) {
              notice.innerHTML = `<b>Google Popup Closed / Blocked:</b> Make sure <code>${window.location.origin}</code> is added to <b>Authorized JavaScript origins</b> in your Google Cloud OAuth Client ID, and allow browser popups.`;
              notice.classList.remove('hidden');
            }
            AnyTool.showToast('Google Sign-In popup closed or origin not authorized.', 'error');
          }
        });
        client.requestAccessToken({ prompt: 'select_account' });
        return;
      } catch (e) {
        console.warn('OAuth2 client error:', e);
      }
    }

    if (btn) btn.disabled = false;
    if (label) label.innerText = 'Continue with Google';
    AnyTool.showToast('Google Sign-In is still loading. Please try again in a moment.', 'info');
  },

  openProfileModal(initialTab = 'profile') {
    let modal = document.getElementById('anytoolProfileModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'anytoolProfileModal';
      modal.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm';
      document.body.appendChild(modal);
    }

    modal.classList.remove('hidden');
    this.currentProfileTab = initialTab;
    this.renderProfileModalContent();
  },

  switchProfileTab(tab) {
    this.currentProfileTab = tab;
    this.renderProfileModalContent();
  },

  async renderProfileModalContent() {
    const modal = document.getElementById('anytoolProfileModal');
    if (!modal) return;
    const u = this.currentUser || { name: 'Guest User', email: 'guest@anytool.io', mode: 'guest' };

    modal.innerHTML = `
      <div class="bg-slate-900 border border-slate-700/80 rounded-3xl w-full max-w-xl shadow-2xl p-6 sm:p-8 text-slate-100 relative animate-in fade-in zoom-in-95 duration-150">
        <button onclick="AnyTool.Auth.closeModal('anytoolProfileModal')" class="absolute top-5 right-5 text-slate-400 hover:text-white text-lg">✕</button>

        <div class="flex items-center space-x-2 border-b border-slate-800 pb-3 mb-6">
          <button onclick="AnyTool.Auth.switchProfileTab('profile')" class="px-4 py-1.5 rounded-xl text-xs font-bold transition ${this.currentProfileTab === 'profile' ? 'bg-cyan-500 text-black shadow-md' : 'text-slate-400 hover:text-white bg-slate-800'}">
            👤 My Profile & Mode
          </button>
          <button onclick="AnyTool.Auth.switchProfileTab('users')" class="px-4 py-1.5 rounded-xl text-xs font-bold transition ${this.currentProfileTab === 'users' ? 'bg-cyan-500 text-black shadow-md' : 'text-slate-400 hover:text-white bg-slate-800'}">
            👥 Active Community Users
          </button>
        </div>

        <div id="profileTabBody">
          ${this.currentProfileTab === 'profile' ? this.getProfileTabHtml(u) : '<div class="py-12 text-center text-xs text-slate-400">Loading community users...</div>'}
        </div>
      </div>
    `;

    if (this.currentProfileTab === 'users') {
      this.loadUsersList();
    }
  },

  getProfileTabHtml(u) {
    const favsCount = JSON.parse(localStorage.getItem('anytool_favs') || '[]').length;
    const recentsCount = AnyTool.getRecents ? AnyTool.getRecents().length : 0;
    const currentMode = u.mode || 'standard';

    return `
      <div class="flex items-center space-x-4 p-4 rounded-2xl bg-slate-950/80 border border-slate-800/80 mb-6">
        <img src="${u.picture || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80'}" alt="${u.name}" class="w-16 h-16 rounded-2xl object-cover border-2 border-cyan-500/80 shadow-md">
        <div class="flex-grow">
          <div class="flex items-center space-x-2">
            <h3 class="text-lg font-black text-white">${u.name}</h3>
            <span class="text-xs bg-emerald-950/80 text-emerald-400 border border-emerald-800 px-2 py-0.5 rounded-full font-bold">Google Verified ✓</span>
          </div>
          <p class="text-xs text-slate-400 font-mono">${u.email || 'N/A'}</p>
          <div class="flex items-center space-x-3 mt-1 text-[11px] text-slate-400">
            <span>Status: <b class="text-emerald-400">● Active</b></span>
            <span>•</span>
            <span>Provider: <b class="text-cyan-400">Google Account</b></span>
          </div>
        </div>
      </div>

      <div class="space-y-3 mb-6">
        <div class="flex items-center justify-between">
          <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400">Select User Mode ("യൂസർ മോഡ്")</h4>
          <span class="text-[10px] font-mono text-cyan-400">Active: ${this.getModeLabel(currentMode)}</span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button onclick="AnyTool.Auth.setMode('standard')" class="p-3.5 rounded-2xl border text-left transition relative ${currentMode === 'standard' ? 'bg-cyan-950/40 border-cyan-500 shadow-lg shadow-cyan-950/50' : 'bg-slate-950/40 border-slate-800 hover:border-slate-700'}">
            <div class="text-lg mb-1">🟢</div>
            <div class="text-xs font-black text-white">Standard Mode</div>
            <p class="text-[10px] text-slate-400 leading-snug mt-1">Clean, simple interface for everyday tasks.</p>
            ${currentMode === 'standard' ? '<span class="absolute top-2 right-2 text-cyan-400 font-bold text-xs">✓</span>' : ''}
          </button>

          <button onclick="AnyTool.Auth.setMode('pro')" class="p-3.5 rounded-2xl border text-left transition relative ${currentMode === 'pro' ? 'bg-purple-950/40 border-purple-500 shadow-lg shadow-purple-950/50' : 'bg-slate-950/40 border-slate-800 hover:border-slate-700'}">
            <div class="text-lg mb-1">⚡</div>
            <div class="text-xs font-black text-white">Pro Developer</div>
            <p class="text-[10px] text-slate-400 leading-snug mt-1">Advanced JSON, token viewers & developer shortcuts.</p>
            ${currentMode === 'pro' ? '<span class="absolute top-2 right-2 text-purple-400 font-bold text-xs">✓</span>' : ''}
          </button>

          <button onclick="AnyTool.Auth.setMode('cyber')" class="p-3.5 rounded-2xl border text-left transition relative ${currentMode === 'cyber' ? 'bg-blue-950/40 border-blue-500 shadow-lg shadow-blue-950/50' : 'bg-slate-950/40 border-slate-800 hover:border-slate-700'}">
            <div class="text-lg mb-1">🛡️</div>
            <div class="text-xs font-black text-white">Cyber Security</div>
            <p class="text-[10px] text-slate-400 leading-snug mt-1">Enhanced hashing, subnet tools & packet audit.</p>
            ${currentMode === 'cyber' ? '<span class="absolute top-2 right-2 text-cyan-400 font-bold text-xs">✓</span>' : ''}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-950/50 border border-slate-800/80 mb-6 text-center">
        <div>
          <div class="text-lg font-black text-amber-400">★ ${favsCount}</div>
          <div class="text-[10px] text-slate-400 font-medium">Favorite Tools Saved</div>
        </div>
        <div>
          <div class="text-lg font-black text-cyan-400">⏱️ ${recentsCount}</div>
          <div class="text-[10px] text-slate-400 font-medium">Recently Used Tools</div>
        </div>
      </div>

      <div class="flex items-center justify-between pt-4 border-t border-slate-800">
        <button onclick="AnyTool.Auth.openLoginModal()" class="text-xs font-bold text-slate-400 hover:text-white transition">
          🔄 Switch Google Account
        </button>
        <button onclick="AnyTool.Auth.logout()" class="px-4 py-2 rounded-xl bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800 text-xs font-bold transition">
          Sign Out 🚪
        </button>
      </div>
    `;
  },

  async loadUsersList() {
    const container = document.getElementById('profileTabBody');
    if (!container) return;

    try {
      const res = await fetch('/api/auth/users');
      const data = await res.json();
      const users = data.users || [];

      container.innerHTML = `
        <div class="space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <h4 class="text-xs font-bold text-white uppercase tracking-wider">AnyTool Community Members</h4>
              <p class="text-[11px] text-slate-400">ആരൊക്കെയാണ് നിലവിലെ AnyTool യൂസർമാർ (Total: ${data.total || users.length} Users)</p>
            </div>
            <span class="text-[11px] font-mono px-2.5 py-1 bg-emerald-950 text-emerald-400 border border-emerald-800 rounded-lg font-bold">
              ● Live Community
            </span>
          </div>

          <div class="max-h-72 overflow-y-auto space-y-2 pr-1">
            ${users.map((member) => `
              <div class="flex items-center justify-between p-3 rounded-2xl bg-slate-950/70 border border-slate-800/80 hover:border-slate-700 transition">
                <div class="flex items-center space-x-3">
                  <img src="${member.picture || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80'}" alt="${member.name}" class="w-10 h-10 rounded-xl object-cover border border-slate-700">
                  <div>
                    <div class="flex items-center space-x-2">
                      <span class="text-xs font-bold text-white">${member.name}</span>
                      ${this.currentUser && this.currentUser.email === member.email ? '<span class="text-[9px] bg-cyan-950 text-cyan-400 border border-cyan-800 px-1.5 py-0.2 rounded font-mono font-bold">You</span>' : ''}
                    </div>
                    <div class="text-[10px] text-slate-400 font-mono">${member.emailMasked || member.email}</div>
                  </div>
                </div>
                <div class="text-right">
                  <div class="mb-0.5">${this.getModeBadge(member.mode)}</div>
                  <div class="text-[9px] text-slate-500 font-mono">${member.role || 'Member'}</div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    } catch (e) {
      container.innerHTML = '<div class="py-8 text-center text-xs text-rose-400">Failed to load user list.</div>';
    }
  },

  
  async renderFooterUsersBar() {
    let container = document.getElementById('footerUsersScrollContainer');
    let badge = document.getElementById('footerTotalUsersBadge');

    if (!container) {
      const footer = document.querySelector('footer');
      if (footer) {
        let wrapper = document.getElementById('anytoolFooterUsersShowcase');
        if (!wrapper) {
          wrapper = document.createElement('div');
          wrapper.id = 'anytoolFooterUsersShowcase';
          wrapper.className = 'max-w-7xl mx-auto mb-8 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-2xl';
          wrapper.innerHTML = `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-800/80">
              <div class="flex items-center space-x-3">
                <div class="w-9 h-9 rounded-xl bg-white flex items-center justify-center shadow-md flex-shrink-0">
                  <svg class="w-5 h-5" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                </div>
                <div>
                  <div class="flex items-center space-x-2">
                    <h3 class="text-sm sm:text-base font-black text-white">Google Verified Community Logins</h3>
                    <span id="footerTotalUsersBadge" class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-cyan-950 text-cyan-300 border border-cyan-700/80">Loading users...</span>
                  </div>
                  <p class="text-[11px] text-slate-400">Recently active Google members • Scroll sideways to explore community profiles</p>
                </div>
              </div>
              <div class="flex items-center space-x-2 text-[11px] font-mono text-slate-400">
                <span class="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>Live Google User Network</span>
              </div>
            </div>
            <div id="footerUsersScrollContainer" class="flex items-center space-x-3 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-slate-800 scrollbar-track-transparent">
              <div class="py-4 text-xs text-slate-500">Loading verified users...</div>
            </div>
          `;
          footer.insertBefore(wrapper, footer.firstChild);
          container = document.getElementById('footerUsersScrollContainer');
          badge = document.getElementById('footerTotalUsersBadge');
        }
      }
    }

    if (!container) return;

    try {
      const res = await fetch('/api/auth/users');
      const data = await res.json();
      const users = data.users || [];
      const total = data.total || users.length;

      if (badge) {
        badge.innerText = `🎉 ${total} User${total === 1 ? '' : 's'} Logged In`;
      }

      if (users.length === 0) {
        container.innerHTML = '<div class="py-3 text-xs text-slate-500">No users found. Be the first to sign in with Google!</div>';
        return;
      }

      container.innerHTML = users.map(u => {
        const initial = (u.given_name || u.name || 'U').charAt(0).toUpperCase();
        const avatar = u.picture
          ? `<img src="${u.picture}" alt="${u.name}" class="w-9 h-9 rounded-xl object-cover border border-cyan-500/70 shadow-sm flex-shrink-0">`
          : `<div class="w-9 h-9 rounded-xl bg-gradient-to-tr from-cyan-600 to-indigo-600 text-white font-bold flex items-center justify-center text-xs border border-cyan-500/70 flex-shrink-0">${initial}</div>`;
        
        let modeBadge = '<span class="text-[9px] font-mono font-bold text-emerald-400 bg-emerald-950/80 px-1.5 py-0.5 rounded border border-emerald-800/80">🟢 User</span>';
        if (u.mode === 'pro') {
          modeBadge = '<span class="text-[9px] font-mono font-bold text-purple-300 bg-purple-950/80 px-1.5 py-0.5 rounded border border-purple-800/80">⚡ Pro Dev</span>';
        } else if (u.mode === 'cyber') {
          modeBadge = '<span class="text-[9px] font-mono font-bold text-cyan-300 bg-cyan-950/80 px-1.5 py-0.5 rounded border border-cyan-800/80">🛡️ Cyber</span>';
        }

        return `
          <div class="flex-shrink-0 flex items-center space-x-3 p-3 rounded-2xl bg-slate-950/80 hover:bg-slate-950 border border-slate-800 hover:border-cyan-500/50 transition duration-200 min-w-[220px] max-w-[260px] shadow-md group">
            ${avatar}
            <div class="flex-grow min-w-0">
              <div class="flex items-center space-x-1">
                <span class="text-xs font-bold text-white group-hover:text-cyan-300 transition truncate">${u.name}</span>
                <span class="text-cyan-400 text-[10px] font-bold" title="Google Verified">✓</span>
              </div>
              <div class="flex items-center space-x-1.5 mt-1">
                ${modeBadge}
                <span class="text-[10px] font-mono text-slate-500">${u.loginCount || 1} logins</span>
              </div>
            </div>
          </div>
        `;
      }).join('');
    } catch (e) {
      console.warn('Failed to load footer users:', e);
      if (badge) badge.innerText = 'Verified Google Community';
    }
  },

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('hidden');
  }
};

// Auto-initialize theme, language, and auth on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  AnyTool.initTheme();
  AnyTool.initLanguage();
  if (AnyTool.Auth && typeof AnyTool.Auth.init === 'function') {
    AnyTool.Auth.init();
  }
});

