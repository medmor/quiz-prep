// Quiz Prep App - استعداد التفتيش والتوجيه (CFIE & COPE)
(function() {
  'use strict';

  // --- Storage Keys (preserving existing 'quiz-progress' & 'quiz-typos'!) ---
  const DECK_CONFIG = {
    classic: {
      id: 'classic',
      name: 'بنك علوم التربية الأصلي',
      shortName: 'علوم التربية',
      url: 'js/questions.json',
      storageKey: 'quiz-progress',
      hasTimer: false,
      hasCategories: false,
      supportsTypos: true
    },
    reforms: {
      id: 'reforms',
      name: 'المستجدات 2024–2026 والتفتيش والتوجيه',
      shortName: 'المستجدات 24–26',
      url: 'js/data/qcm-reforms.json',
      storageKey: 'quiz-progress-reforms',
      hasTimer: false,
      hasCategories: true,
      supportsTypos: false
    },
    psychotech: {
      id: 'psychotech',
      name: 'البسيكوتقني السريع (COPE)',
      shortName: 'البسيكوتقني',
      url: 'js/data/psychotech.json',
      storageKey: 'quiz-progress-psychotech',
      hasTimer: true,
      hasCategories: true,
      supportsTypos: false
    }
  };

  const ACTIVE_DECK_KEY = 'quiz-active-deck';
  const TYPO_KEY = 'quiz-typos';
  const ORAL_KEY = 'quiz-oral-progress';
  const PLAN_KEY = 'quiz-plan-progress';

  // --- Data ---
  const decksData = { classic: [], reforms: [], psychotech: [] };
  const decksProgress = {};
  let oralData = [];
  let planData = [];
  let summariesData = [];

  // --- State ---
  let activeDeckId = loadActiveDeck();
  let activeCategory = 'ALL';
  let currentQuestion = null;
  let currentQueue = [];
  let queueIndex = 0;
  let quizMode = 'sequential'; // 'sequential' | 'weak' | 'random'
  let answered = false;

  // Psychotech timer
  let timerInterval = null;
  let elapsedSeconds = 0;

  // Oral state
  let oralProgress = loadJSON(ORAL_KEY, {});
  let oralTrackFilter = 'all';
  let oralFiltered = [];
  let oralIndex = 0;

  // Plan state
  let planProgress = loadJSON(PLAN_KEY, { weeks: {}, dailyCount: 0, lastDailyDate: '' });
  let planPhaseFilter = 'all';

  // Admin typo state (classic deck)
  let flaggedTypos = loadJSON(TYPO_KEY, []);
  const params = new URLSearchParams(window.location.search);
  const isAdmin = params.get('user') === 'admin' && params.get('pass') === 'admin';

  // --- Helpers ---
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  function loadActiveDeck() {
    const saved = localStorage.getItem(ACTIVE_DECK_KEY);
    return DECK_CONFIG[saved] ? saved : 'classic';
  }

  function loadDeckProgress(deckId) {
    const cfg = DECK_CONFIG[deckId];
    const data = loadJSON(cfg.storageKey, null);
    if (data && typeof data === 'object' && data.seen) {
      return {
        seen: data.seen || {},
        streak: data.streak || 0,
        bestStreak: data.bestStreak || 0,
        nextQ: data.nextQ || 1
      };
    }
    return { seen: {}, streak: 0, bestStreak: 0, nextQ: 1 };
  }

  function saveDeckProgress(deckId) {
    const cfg = DECK_CONFIG[deckId];
    saveJSON(cfg.storageKey, decksProgress[deckId]);
  }

  function getDeckQuestions(deckId) {
    return decksData[deckId] || [];
  }

  function getFilteredQuestions() {
    const all = getDeckQuestions(activeDeckId);
    if (activeCategory === 'ALL') return all;
    return all.filter(q => q.category === activeCategory);
  }

  function getDeckTotal(deckId) {
    return getDeckQuestions(deckId).length;
  }

  function getSeenCount(deckId) {
    return Object.keys(decksProgress[deckId].seen).length;
  }

  function getCorrectRate(deckId) {
    const entries = Object.values(decksProgress[deckId].seen);
    if (entries.length === 0) return 0;
    const totalCorrect = entries.reduce((s, e) => s + (e.correct || 0), 0);
    const totalAttempts = entries.reduce((s, e) => s + (e.attempts || 0), 0);
    return totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;
  }

  function getWrongQuestions(deckId) {
    const wrong = [];
    for (const [num, e] of Object.entries(decksProgress[deckId].seen)) {
      if ((e.correct || 0) < (e.attempts || 0)) {
        wrong.push(parseInt(num, 10));
      }
    }
    return wrong;
  }

  function formatTime(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // --- Init ---
  async function init() {
    Object.keys(DECK_CONFIG).forEach(id => {
      decksProgress[id] = loadDeckProgress(id);
    });

    try {
      const [classic, reforms, psychotech, oral, plan, summaries] = await Promise.all([
        fetch(DECK_CONFIG.classic.url).then(r => r.json()),
        fetch(DECK_CONFIG.reforms.url).then(r => r.json()),
        fetch(DECK_CONFIG.psychotech.url).then(r => r.json()),
        fetch('js/data/oral.json').then(r => r.json()),
        fetch('js/data/plan.json').then(r => r.json()),
        fetch('js/data/summaries.json').then(r => r.json())
      ]);
      decksData.classic = classic;
      decksData.reforms = reforms;
      decksData.psychotech = psychotech;
      oralData = oral;
      planData = plan;
      summariesData = summaries;
    } catch (e) {
      document.getElementById('question-text').textContent = 'خطأ في تحميل البيانات. يرجى تحديث الصفحة.';
      return;
    }

    bindEvents();
    renderDeckTabs();
    renderCategoryBar();
    updateHeader();
    showView('view-home');
    registerServiceWorker();
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // --- Timer (Psychotech) ---
  function startTimer() {
    stopTimer();
    const timerEl = document.getElementById('psycho-timer');
    if (!DECK_CONFIG[activeDeckId].hasTimer) {
      timerEl.classList.add('hidden');
      return;
    }
    elapsedSeconds = 0;
    timerEl.classList.remove('hidden', 'warn', 'over');
    timerEl.textContent = '⏱️ 00:00';
    timerInterval = setInterval(() => {
      elapsedSeconds++;
      timerEl.textContent = `⏱️ ${formatTime(elapsedSeconds)}`;
      if (elapsedSeconds >= 45) {
        timerEl.classList.remove('warn');
        timerEl.classList.add('over');
      } else if (elapsedSeconds >= 30) {
        timerEl.classList.add('warn');
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // --- Deck Switching & Categories ---
  function switchDeck(deckId, openQuiz) {
    if (!DECK_CONFIG[deckId]) return;
    stopTimer();
    activeDeckId = deckId;
    activeCategory = 'ALL';
    quizMode = 'sequential';
    localStorage.setItem(ACTIVE_DECK_KEY, deckId);

    renderDeckTabs();
    renderCategoryBar();
    updateHeader();
    if (openQuiz) {
      buildQueue();
      showView('view-quiz');
      showNextQuestion();
    }
  }

  function renderDeckTabs() {
    document.querySelectorAll('.deck-tab').forEach(tab => {
      const id = tab.dataset.deck;
      tab.classList.toggle('active', id === activeDeckId);
    });
    document.querySelectorAll('[data-count-for]').forEach(el => {
      const id = el.dataset.countFor;
      if (DECK_CONFIG[id]) {
        el.textContent = `${getSeenCount(id)}/${getDeckTotal(id)}`;
      }
    });
    const quizTitle = document.getElementById('quiz-deck-title');
    if (quizTitle && DECK_CONFIG[activeDeckId]) {
      const icons = { classic: '📘', reforms: '🚀', psychotech: '⚡' };
      quizTitle.textContent = `${icons[activeDeckId] || '📘'} ${DECK_CONFIG[activeDeckId].shortName}`;
    }
  }

  function renderCategoryBar() {
    const bar = document.getElementById('category-bar');
    const cfg = DECK_CONFIG[activeDeckId];
    if (!cfg.hasCategories) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }

    const cats = [...new Set(getDeckQuestions(activeDeckId).map(q => q.category).filter(Boolean))];
    bar.innerHTML = '';
    bar.classList.remove('hidden');

    const allBtn = document.createElement('button');
    allBtn.className = `chip ${activeCategory === 'ALL' ? 'active' : ''}`;
    allBtn.textContent = `الكل (${getDeckTotal(activeDeckId)})`;
    allBtn.addEventListener('click', () => selectCategory('ALL'));
    bar.appendChild(allBtn);

    cats.forEach(cat => {
      const count = getDeckQuestions(activeDeckId).filter(q => q.category === cat).length;
      const btn = document.createElement('button');
      btn.className = `chip ${activeCategory === cat ? 'active' : ''}`;
      btn.textContent = `${cat} (${count})`;
      btn.addEventListener('click', () => selectCategory(cat));
      bar.appendChild(btn);
    });
  }

  function selectCategory(cat) {
    activeCategory = cat;
    quizMode = 'sequential';
    renderCategoryBar();
    buildQueue();
    updateHeader();
    showNextQuestion();
  }

  // --- Header & Menu Updates ---
  function updateHeader() {
    const total = getDeckTotal(activeDeckId) || 1;
    const seen = getSeenCount(activeDeckId);
    const prog = decksProgress[activeDeckId];

    document.getElementById('stat-seen').textContent = `${seen}/${total}`;
    document.getElementById('stat-correct').textContent = `${getCorrectRate(activeDeckId)}%`;
    document.getElementById('stat-streak').textContent = `🔥 ${prog.streak || 0}`;
    document.getElementById('progress-bar-fill').style.width = `${Math.min(100, (seen / total) * 100)}%`;

    const modePill = document.getElementById('mode-pill');
    if (quizMode === 'weak') {
      modePill.textContent = '🔁 مراجعة الأخطاء';
      modePill.classList.remove('hidden');
    } else if (quizMode === 'random') {
      modePill.textContent = '🔀 تمرين عشوائي';
      modePill.classList.remove('hidden');
    } else {
      modePill.classList.add('hidden');
    }

    renderDeckTabs();

    // Update Home & Menu labels
    const continueText = prog.nextQ <= total
      ? `${DECK_CONFIG[activeDeckId].shortName} — السؤال التالي: ${prog.nextQ}`
      : `${DECK_CONFIG[activeDeckId].shortName} — أكملت كل الأسئلة!`;
    document.querySelectorAll('[data-role="continue-desc"]').forEach(el => {
      el.textContent = continueText;
    });

    const wrongCount = getWrongQuestions(activeDeckId).length;
    const weakText = `${wrongCount} أسئلة خاطئة في ${DECK_CONFIG[activeDeckId].shortName}`;
    document.querySelectorAll('[data-role="weak-desc"]').forEach(el => {
      el.textContent = weakText;
    });

    const randomText = `أسئلة مبعثرة من ${DECK_CONFIG[activeDeckId].shortName}`;
    document.querySelectorAll('[data-role="random-desc"]').forEach(el => {
      el.textContent = randomText;
    });

    const resetText = `تصفير تقدم «${DECK_CONFIG[activeDeckId].shortName}» فقط`;
    document.querySelectorAll('[data-role="reset-desc"]').forEach(el => {
      el.textContent = resetText;
    });

    const oralMastered = Object.values(oralProgress).filter(v => v === 'confident').length;
    const oralText = `${oralData.length} سؤالاً نموذجياً (متقَن: ${oralMastered})`;
    document.querySelectorAll('[data-role="oral-menu-desc"]').forEach(el => {
      el.textContent = oralText;
    });

    const doneWeeks = Object.values(planProgress.weeks || {}).filter(Boolean).length;
    const planPct = planData.length ? Math.round((doneWeeks / planData.length) * 100) : 0;
    const planText = `أنجزت ${doneWeeks} / ${planData.length} أسبوعاً (${planPct}%)`;
    document.querySelectorAll('[data-role="plan-menu-desc"]').forEach(el => {
      el.textContent = planText;
    });
  }

  // --- Queue ---
  function buildQueue() {
    const filtered = getFilteredQuestions();
    const prog = decksProgress[activeDeckId];
    const total = getDeckTotal(activeDeckId);

    if (quizMode === 'sequential') {
      if (activeCategory === 'ALL') {
        currentQueue = [];
        const start = Math.max(1, prog.nextQ || 1);
        for (let i = start; i <= total; i++) {
          if (!prog.seen[i]) currentQueue.push(i);
        }
        for (let i = 1; i < start; i++) {
          if (!prog.seen[i]) currentQueue.push(i);
        }
      } else {
        // Category filter: unseen first, then all in category if all seen
        const unseen = filtered.filter(q => !prog.seen[q.num]).map(q => q.num);
        currentQueue = unseen.length > 0 ? unseen : filtered.map(q => q.num);
      }
      queueIndex = 0;
    } else if (quizMode === 'weak') {
      const allowedNums = new Set(filtered.map(q => q.num));
      const wrongNums = getWrongQuestions(activeDeckId).filter(n => allowedNums.has(n));
      currentQueue = shuffleArray(wrongNums);
      queueIndex = 0;
    } else if (quizMode === 'random') {
      currentQueue = shuffleArray(filtered.map(q => q.num));
      queueIndex = 0;
    }
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getQuestionByNum(num) {
    return getDeckQuestions(activeDeckId).find(q => q.num === num);
  }

  // --- Recording Answers ---
  function recordAnswer(num, correct) {
    const prog = decksProgress[activeDeckId];
    const total = getDeckTotal(activeDeckId);
    const existing = prog.seen[num];

    if (existing) {
      existing.attempts = (existing.attempts || 0) + 1;
      existing.correct = (existing.correct || 0) + (correct ? 1 : 0);
      existing.lastSeen = Date.now();
    } else {
      prog.seen[num] = {
        attempts: 1,
        correct: correct ? 1 : 0,
        lastSeen: Date.now()
      };
    }

    if (correct) {
      prog.streak = (prog.streak || 0) + 1;
      if (prog.streak > (prog.bestStreak || 0)) {
        prog.bestStreak = prog.streak;
      }
    } else {
      prog.streak = 0;
    }

    // Update nextQ pointer cleanly
    if (quizMode === 'sequential' && activeCategory === 'ALL') {
      let nextUnseen = total + 1;
      for (let i = num + 1; i <= total; i++) {
        if (!prog.seen[i]) { nextUnseen = i; break; }
      }
      if (nextUnseen > total) {
        for (let i = 1; i <= total; i++) {
          if (!prog.seen[i]) { nextUnseen = i; break; }
        }
      }
      prog.nextQ = nextUnseen;
    }

    saveDeckProgress(activeDeckId);
    updateHeader();
  }

  // --- Quiz Rendering ---
  function showNextQuestion() {
    stopTimer();
    const cardEl = document.getElementById('quiz-card');
    const feedbackEl = document.getElementById('quiz-feedback');
    const completeEl = document.getElementById('quiz-complete');
    const typoBtn = document.getElementById('btn-typo');

    feedbackEl.classList.add('hidden');
    feedbackEl.classList.remove('correct-fb', 'wrong-fb');

    if (queueIndex >= currentQueue.length) {
      cardEl.classList.add('hidden');
      typoBtn.style.display = 'none';
      completeEl.classList.remove('hidden');

      const emoji = document.getElementById('complete-emoji');
      const title = document.getElementById('complete-title');
      const stats = document.getElementById('complete-stats');
      const weakBtn = document.getElementById('btn-complete-weak');
      const wrongCount = getWrongQuestions(activeDeckId).length;

      if (quizMode === 'weak') {
        emoji.textContent = '✅';
        title.textContent = 'أكملت مراجعة الأخطاء!';
      } else if (quizMode === 'random') {
        emoji.textContent = '🎯';
        title.textContent = 'أكملت الجولة العشوائية!';
      } else {
        emoji.textContent = '🎉';
        title.textContent = `أحسنت! أكملت أسئلة ${DECK_CONFIG[activeDeckId].shortName}`;
      }
      stats.textContent = `${getSeenCount(activeDeckId)} / ${getDeckTotal(activeDeckId)} سؤال — ${getCorrectRate(activeDeckId)}% صحيح`;
      weakBtn.classList.toggle('hidden', wrongCount === 0);
      return;
    }

    const qNum = currentQueue[queueIndex];
    currentQuestion = getQuestionByNum(qNum);
    if (!currentQuestion) {
      queueIndex++;
      showNextQuestion();
      return;
    }

    cardEl.classList.remove('hidden');
    completeEl.classList.add('hidden');

    const total = getDeckTotal(activeDeckId);
    document.getElementById('question-num').textContent =
      quizMode === 'sequential' && activeCategory === 'ALL'
        ? `السؤال ${currentQuestion.num} من ${total}`
        : `السؤال ${queueIndex + 1} من ${currentQueue.length} (رقم ${currentQuestion.num})`;

    const catEl = document.getElementById('question-cat');
    if (currentQuestion.category) {
      catEl.textContent = currentQuestion.category;
      catEl.classList.remove('hidden');
    } else {
      catEl.classList.add('hidden');
    }

    document.getElementById('question-text').textContent = currentQuestion.question;

    const optionsEl = document.getElementById('options-list');
    optionsEl.innerHTML = '';

    const optionKeys = Object.keys(currentQuestion.options);
    const displayLabels = { A: 'أ', B: 'ب', C: 'ج', D: 'د' };

    optionKeys.forEach((key) => {
      const btn = document.createElement('button');
      btn.className = 'option-btn';
      btn.dataset.key = key;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'option-label';
      labelSpan.textContent = `${activeDeckId === 'classic' ? key : (displayLabels[key] || key)}.`;

      const textNode = document.createTextNode(` ${currentQuestion.options[key]}`);
      btn.appendChild(labelSpan);
      btn.appendChild(textNode);

      btn.addEventListener('click', () => handleAnswer(key));
      optionsEl.appendChild(btn);
    });

    answered = false;

    // Admin typo button (classic deck only)
    if (isAdmin && DECK_CONFIG[activeDeckId].supportsTypos) {
      typoBtn.style.display = 'block';
      updateTypoButtonState();
    } else {
      typoBtn.style.display = 'none';
    }

    startTimer();
  }

  function handleAnswer(selected) {
    if (answered) return;
    answered = true;
    stopTimer();

    const isCorrect = selected === currentQuestion.answer;
    recordAnswer(currentQuestion.num, isCorrect);

    const options = document.querySelectorAll('.option-btn');
    options.forEach(btn => {
      btn.disabled = true;
      if (btn.dataset.key === currentQuestion.answer) {
        btn.classList.add('correct');
      } else if (btn.dataset.key === selected && !isCorrect) {
        btn.classList.add('wrong');
      }
    });

    const feedback = document.getElementById('quiz-feedback');
    feedback.classList.remove('hidden', 'correct-fb', 'wrong-fb');
    feedback.classList.add(isCorrect ? 'correct-fb' : 'wrong-fb');

    const streak = decksProgress[activeDeckId].streak || 0;
    document.getElementById('feedback-icon').textContent = isCorrect ? '✅' : '❌';
    document.getElementById('feedback-text').textContent = isCorrect
      ? 'أحسنت!' + (streak >= 3 ? ` 🔥 سلسلة ${streak}!` : '')
      : `الجواب الصحيح: ${currentQuestion.options[currentQuestion.answer]}`;

    const timeEl = document.getElementById('feedback-time');
    if (DECK_CONFIG[activeDeckId].hasTimer) {
      const speedNote = elapsedSeconds <= 45 ? 'ممتاز (ضمن هدف 45 ثانية)' : 'تجاوزت 45 ثانية — حاول تسريع الإيقاع';
      timeEl.textContent = `⏱️ الوقت المستغرق: ${formatTime(elapsedSeconds)} — ${speedNote}`;
      timeEl.classList.remove('hidden');
    } else {
      timeEl.classList.add('hidden');
    }

    const expEl = document.getElementById('feedback-explanation');
    if (currentQuestion.explanation) {
      expEl.innerHTML = '';
      const strong = document.createElement('strong');
      strong.textContent = DECK_CONFIG[activeDeckId].hasTimer ? '💡 خطوة الحل: ' : '💡 التوضيح: ';
      expEl.appendChild(strong);
      expEl.appendChild(document.createTextNode(currentQuestion.explanation));
      expEl.classList.remove('hidden');
    } else {
      expEl.classList.add('hidden');
    }

    queueIndex++;
    feedback.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // --- Modes ---
  function continueSequential() {
    quizMode = 'sequential';
    buildQueue();
    updateHeader();
    closeMenu();
    showView('view-quiz');
    showNextQuestion();
  }

  function startWeakReview() {
    const wrongNums = getWrongQuestions(activeDeckId);
    if (wrongNums.length === 0) {
      alert(`لا توجد أسئلة خاطئة للمراجعة في «${DECK_CONFIG[activeDeckId].shortName}»! 🎉`);
      return;
    }
    activeCategory = 'ALL';
    quizMode = 'weak';
    renderCategoryBar();
    buildQueue();
    updateHeader();
    closeMenu();
    showView('view-quiz');
    showNextQuestion();
  }

  function startRandomPractice() {
    quizMode = 'random';
    buildQueue();
    updateHeader();
    closeMenu();
    showView('view-quiz');
    showNextQuestion();
  }

  function resetCurrentDeckProgress() {
    const name = DECK_CONFIG[activeDeckId].name;
    if (confirm(`هل أنت متأكد من إعادة تعيين تقدم «${name}» فقط؟ لا يمكن التراجع عن هذا.`)) {
      decksProgress[activeDeckId] = { seen: {}, streak: 0, bestStreak: 0, nextQ: 1 };
      saveDeckProgress(activeDeckId);
      quizMode = 'sequential';
      activeCategory = 'ALL';
      renderCategoryBar();
      updateHeader();
      buildQueue();
      closeMenu();
      const quizActive = document.getElementById('view-quiz').classList.contains('active');
      if (quizActive) {
        showNextQuestion();
      } else {
        showView('view-home');
      }
    }
  }

  // --- Oral Flashcards ---
  function openOralView() {
    closeMenu();
    stopTimer();
    showView('view-oral');
    applyOralFilter(oralTrackFilter);
  }

  function applyOralFilter(track) {
    oralTrackFilter = track;
    document.querySelectorAll('#oral-filters .chip').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.track === track);
    });

    if (track === 'all') {
      oralFiltered = oralData.slice();
    } else if (track === 'review') {
      oralFiltered = oralData.filter(item => oralProgress[item.id] === 'review');
    } else {
      oralFiltered = oralData.filter(item => item.track === track);
    }
    oralIndex = 0;
    renderOralProgress();
    renderOralCard();
  }

  function renderOralProgress() {
    const total = oralData.length || 1;
    const mastered = Object.values(oralProgress).filter(v => v === 'confident').length;
    const needReview = Object.values(oralProgress).filter(v => v === 'review').length;

    document.getElementById('oral-progress-text').textContent = `متقَن: ${mastered} / ${oralData.length}`;
    document.getElementById('oral-review-count').textContent = `للمراجعة: ${needReview}`;
    document.getElementById('oral-progress-fill').style.width = `${Math.round((mastered / total) * 100)}%`;
  }

  function renderOralCard() {
    const card = document.getElementById('oral-card');
    const empty = document.getElementById('oral-empty');

    if (oralFiltered.length === 0) {
      card.classList.add('hidden');
      empty.classList.remove('hidden');
      return;
    }

    card.classList.remove('hidden');
    empty.classList.add('hidden');

    if (oralIndex < 0) oralIndex = oralFiltered.length - 1;
    if (oralIndex >= oralFiltered.length) oralIndex = 0;

    const item = oralFiltered[oralIndex];
    document.getElementById('oral-card-num').textContent = `${oralIndex + 1} / ${oralFiltered.length} (سؤال #${item.id})`;
    document.getElementById('oral-card-track').textContent = item.trackLabel;
    document.getElementById('oral-question').textContent = item.question;
    document.getElementById('oral-answer').textContent = item.answer;

    document.getElementById('oral-answer-box').classList.add('hidden');
    document.getElementById('btn-oral-reveal').classList.remove('hidden');

    const status = oralProgress[item.id];
    document.getElementById('btn-oral-confident').classList.toggle('selected', status === 'confident');
    document.getElementById('btn-oral-review').classList.toggle('selected', status === 'review');
  }

  function rateOralCard(status) {
    if (!oralFiltered[oralIndex]) return;
    const id = oralFiltered[oralIndex].id;
    oralProgress[id] = status;
    saveJSON(ORAL_KEY, oralProgress);
    renderOralProgress();
    updateHeader();

    if (oralTrackFilter === 'review' && status === 'confident') {
      oralFiltered = oralData.filter(item => oralProgress[item.id] === 'review');
      if (oralIndex >= oralFiltered.length) oralIndex = 0;
    } else {
      oralIndex = (oralIndex + 1) % Math.max(1, oralFiltered.length);
    }
    renderOralCard();
  }

  // --- 16-Week Plan ---
  function openPlanView() {
    closeMenu();
    stopTimer();
    showView('view-plan');
    renderPlan();
  }

  function renderPlan() {
    const weeksMap = planProgress.weeks || {};
    const doneCount = planData.filter(w => weeksMap[w.week]).length;
    const pct = planData.length ? Math.round((doneCount / planData.length) * 100) : 0;

    document.getElementById('plan-progress-text').textContent = `أنجزت: ${doneCount} / ${planData.length} أسبوعاً (${pct}%)`;
    document.getElementById('plan-progress-fill').style.width = `${pct}%`;

    // Daily psychotech habit
    const isTodayDone = planProgress.lastDailyDate === todayKey();
    document.getElementById('habit-stats').textContent = `أيام التدريب المسجلة: ${planProgress.dailyCount || 0}`;
    const habitBtn = document.getElementById('btn-habit-done');
    habitBtn.classList.toggle('done-today', isTodayDone);
    habitBtn.textContent = isTodayDone ? 'أُنجز اليوم ✅' : 'أنجزت اليوم ✓';

    const listEl = document.getElementById('plan-list');
    listEl.innerHTML = '';

    const items = planPhaseFilter === 'all'
      ? planData
      : planData.filter(w => String(w.phaseId) === String(planPhaseFilter));

    items.forEach(item => {
      const checked = Boolean(weeksMap[item.week]);
      const card = document.createElement('div');
      card.className = `plan-card phase-${item.phaseId} ${checked ? 'completed' : ''}`;

      const top = document.createElement('div');
      top.className = 'plan-top';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'plan-checkbox';
      cb.checked = checked;
      cb.addEventListener('change', () => {
        if (!planProgress.weeks) planProgress.weeks = {};
        planProgress.weeks[item.week] = cb.checked;
        saveJSON(PLAN_KEY, planProgress);
        renderPlan();
        updateHeader();
      });

      const body = document.createElement('div');
      body.className = 'plan-body';

      const meta = document.createElement('div');
      meta.className = 'plan-meta';
      const weekSpan = document.createElement('span');
      weekSpan.className = 'plan-week';
      weekSpan.textContent = `الأسبوع ${item.week} · ${item.phase}`;
      const trackSpan = document.createElement('span');
      trackSpan.className = 'plan-track';
      trackSpan.textContent = item.track;
      meta.appendChild(weekSpan);
      meta.appendChild(trackSpan);

      const topics = document.createElement('div');
      topics.className = 'plan-topics';
      topics.textContent = item.topics;

      const deliv = document.createElement('div');
      deliv.className = 'plan-detail';
      deliv.textContent = `🎯 المخرج: ${item.deliverable}`;

      const ref = document.createElement('div');
      ref.className = 'plan-detail';
      ref.textContent = `📁 المرجع: ${item.driveRef}`;

      const habit = document.createElement('div');
      habit.className = 'plan-detail';
      habit.textContent = `⚡ ${item.dailyHabit}`;

      body.appendChild(meta);
      body.appendChild(topics);
      body.appendChild(deliv);
      body.appendChild(ref);
      body.appendChild(habit);

      top.appendChild(cb);
      top.appendChild(body);
      card.appendChild(top);
      listEl.appendChild(card);
    });
  }

  function markDailyHabit() {
    const today = todayKey();
    if (planProgress.lastDailyDate === today) return;
    planProgress.lastDailyDate = today;
    planProgress.dailyCount = (planProgress.dailyCount || 0) + 1;
    saveJSON(PLAN_KEY, planProgress);
    renderPlan();
  }

  function resetPlanProgress() {
    if (confirm('إعادة تعيين علامات خطة 16 أسبوعاً؟')) {
      planProgress = { weeks: {}, dailyCount: 0, lastDailyDate: '' };
      saveJSON(PLAN_KEY, planProgress);
      renderPlan();
      updateHeader();
    }
  }

  // --- Pocket Summaries ---
  function openSummariesView() {
    closeMenu();
    stopTimer();
    showView('view-summaries');
    renderSummaries(document.getElementById('summary-search').value || '');
  }

  function renderSummaries(query) {
    const q = query.trim().toLowerCase();
    const listEl = document.getElementById('summaries-list');
    listEl.innerHTML = '';

    const matched = summariesData.filter(card => {
      if (!q) return true;
      const haystack = `${card.title} ${card.badge} ${card.keywords} ${JSON.stringify(card.sections)}`.toLowerCase();
      return haystack.includes(q);
    });

    if (matched.length === 0) {
      listEl.innerHTML = '<div class="empty-card">لا توجد نتائج مطابقة للبحث.</div>';
      return;
    }

    matched.forEach((card, idx) => {
      const details = document.createElement('details');
      details.className = 'summary-accordion';
      if (q || idx === 0) details.open = true;

      const summary = document.createElement('summary');
      const left = document.createElement('span');
      left.className = 'summary-head-left';
      left.textContent = `${card.icon} ${card.title}`;

      const badge = document.createElement('span');
      badge.className = 'summary-badge';
      badge.textContent = card.badge;

      summary.appendChild(left);
      summary.appendChild(badge);
      details.appendChild(summary);

      const content = document.createElement('div');
      content.className = 'summary-content';

      card.sections.forEach(sec => {
        const h = document.createElement('div');
        h.className = 'summary-subhead';
        h.textContent = sec.heading;
        content.appendChild(h);

        if (sec.bullets) {
          const ul = document.createElement('ul');
          ul.className = 'summary-bullets';
          sec.bullets.forEach(b => {
            const li = document.createElement('li');
            li.textContent = b;
            ul.appendChild(li);
          });
          content.appendChild(ul);
        }

        if (sec.links) {
          sec.links.forEach(lk => {
            const a = document.createElement('a');
            a.className = 'drive-link-item';
            a.href = lk.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';

            const lbl = document.createElement('span');
            lbl.className = 'drive-link-label';
            lbl.textContent = lk.label;
            const note = document.createElement('span');
            note.className = 'drive-link-note';
            note.textContent = lk.note;

            a.appendChild(lbl);
            a.appendChild(note);
            content.appendChild(a);
          });
        }
      });

      details.appendChild(content);
      listEl.appendChild(details);
    });
  }

  // --- Stats & Backup ---
  function showStats() {
    stopTimer();
    closeMenu();

    // All-decks consolidated grid
    const grid = document.getElementById('all-decks-stats');
    grid.innerHTML = '';

    ['classic', 'reforms', 'psychotech'].forEach(id => {
      const box = document.createElement('div');
      box.className = 'mini-stat-box';
      const lbl = document.createElement('div');
      lbl.className = 'mini-stat-label';
      lbl.textContent = DECK_CONFIG[id].shortName;
      const val = document.createElement('div');
      val.className = 'mini-stat-val';
      val.textContent = `${getSeenCount(id)} / ${getDeckTotal(id)}`;
      const sub = document.createElement('div');
      sub.className = 'mini-stat-sub';
      sub.textContent = `الصحة: ${getCorrectRate(id)}%`;
      box.appendChild(lbl);
      box.appendChild(val);
      box.appendChild(sub);
      grid.appendChild(box);
    });

    const oralMastered = Object.values(oralProgress).filter(v => v === 'confident').length;
    const doneWeeks = Object.values(planProgress.weeks || {}).filter(Boolean).length;
    const extraBox = document.createElement('div');
    extraBox.className = 'mini-stat-box';
    const extraLbl = document.createElement('div');
    extraLbl.className = 'mini-stat-label';
    extraLbl.textContent = 'الشفوي والخطة';
    const extraVal = document.createElement('div');
    extraVal.className = 'mini-stat-val';
    extraVal.textContent = `${oralMastered}/${oralData.length} شفوي`;
    const extraSub = document.createElement('div');
    extraSub.className = 'mini-stat-sub';
    extraSub.textContent = `خطة: ${doneWeeks}/${planData.length} أسبوعاً`;
    extraBox.appendChild(extraLbl);
    extraBox.appendChild(extraVal);
    extraBox.appendChild(extraSub);
    grid.appendChild(extraBox);

    // Active deck details
    const total = getDeckTotal(activeDeckId);
    const seen = getSeenCount(activeDeckId);
    const accuracy = getCorrectRate(activeDeckId);
    const wrongNums = getWrongQuestions(activeDeckId);
    const prog = decksProgress[activeDeckId];

    document.getElementById('stats-active-deck-title').textContent = `تفاصيل: ${DECK_CONFIG[activeDeckId].name}`;
    document.getElementById('prog-seen').textContent = `${seen} / ${total}`;
    document.getElementById('prog-accuracy').textContent = `${accuracy}%`;
    document.getElementById('prog-streak').textContent = prog.bestStreak || 0;
    document.getElementById('prog-wrong').textContent = wrongNums.length;

    const wrongList = document.getElementById('wrong-list');
    const practiceWrongBtn = document.getElementById('btn-stats-practice-wrong');
    wrongList.innerHTML = '';

    if (wrongNums.length === 0) {
      wrongList.innerHTML = '<div class="no-data">لا توجد أسئلة خاطئة في هذه المجموعة 🎉</div>';
      practiceWrongBtn.classList.add('hidden');
    } else {
      practiceWrongBtn.classList.remove('hidden');
      const wrongQuestions = getDeckQuestions(activeDeckId).filter(q => wrongNums.includes(q.num));
      wrongQuestions.slice(0, 20).forEach(q => {
        const div = document.createElement('div');
        div.className = 'wrong-item';
        div.textContent = `${q.num}. ${q.question.substring(0, 90)}${q.question.length > 90 ? '...' : ''}`;
        wrongList.appendChild(div);
      });
      if (wrongQuestions.length > 20) {
        const more = document.createElement('div');
        more.className = 'no-data';
        more.textContent = `+${wrongQuestions.length - 20} أسئلة أخرى`;
        wrongList.appendChild(more);
      }
    }

    // Admin Typo list (classic deck)
    const typoSection = document.getElementById('typo-list-section');
    if (!isAdmin) {
      typoSection.style.display = 'none';
    } else {
      typoSection.style.display = 'block';
      const typoList = document.getElementById('typo-list');
      const exportBtn = document.getElementById('btn-export-typos');
      typoList.innerHTML = '';
      if (flaggedTypos.length === 0) {
        typoList.innerHTML = '<div class="no-data">لم تعلم عن أي خطأ مطبعي بعد</div>';
        exportBtn.style.display = 'none';
      } else {
        exportBtn.style.display = 'inline-block';
        flaggedTypos.slice().sort((a, b) => a - b).forEach(num => {
          const q = decksData.classic.find(item => item.num === num);
          const div = document.createElement('div');
          div.className = 'typo-item';

          const numSpan = document.createElement('span');
          numSpan.className = 'typo-num';
          numSpan.textContent = `س${num}`;

          const textSpan = document.createElement('span');
          textSpan.textContent = q ? q.question.substring(0, 50) + '...' : '';

          const rmBtn = document.createElement('button');
          rmBtn.className = 'typo-remove';
          rmBtn.textContent = '✕';
          rmBtn.addEventListener('click', () => {
            flaggedTypos = flaggedTypos.filter(n => n !== num);
            saveJSON(TYPO_KEY, flaggedTypos);
            showStats();
          });

          div.appendChild(numSpan);
          div.appendChild(textSpan);
          div.appendChild(rmBtn);
          typoList.appendChild(div);
        });
      }
    }

    document.getElementById('backup-status').classList.add('hidden');
    showView('view-stats');
  }

  function exportAllProgress() {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      activeDeck: activeDeckId,
      decks: {
        classic: decksProgress.classic,
        reforms: decksProgress.reforms,
        psychotech: decksProgress.psychotech
      },
      oral: oralProgress,
      plan: planProgress,
      typos: flaggedTypos
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quiz-prep-backup-${todayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showBackupStatus('✅ تم تصدير ملف التقدم بنجاح! احتفظ به لاستعادته على أي جهاز.', false);
  }

  function importAllProgress(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || typeof data !== 'object' || !data.decks) {
          throw new Error('invalid');
        }
        ['classic', 'reforms', 'psychotech'].forEach(id => {
          if (data.decks[id] && data.decks[id].seen) {
            decksProgress[id] = {
              seen: data.decks[id].seen || {},
              streak: data.decks[id].streak || 0,
              bestStreak: data.decks[id].bestStreak || 0,
              nextQ: data.decks[id].nextQ || 1
            };
            saveDeckProgress(id);
          }
        });
        if (data.oral && typeof data.oral === 'object') {
          oralProgress = data.oral;
          saveJSON(ORAL_KEY, oralProgress);
        }
        if (data.plan && typeof data.plan === 'object') {
          planProgress = data.plan;
          saveJSON(PLAN_KEY, planProgress);
        }
        if (Array.isArray(data.typos)) {
          flaggedTypos = data.typos;
          saveJSON(TYPO_KEY, flaggedTypos);
        }
        updateHeader();
        buildQueue();
        showStats();
        showBackupStatus('✅ تم استيراد التقدم بنجاح وتحديث كل المجموعات!', false);
      } catch (e) {
        showBackupStatus('❌ الملف غير صالح. تأكد من اختيار ملف JSON مصدّر من هذا التطبيق.', true);
      }
      event.target.value = '';
    };
    reader.readAsText(file);
  }

  function showBackupStatus(msg, isError) {
    const el = document.getElementById('backup-status');
    el.textContent = msg;
    el.classList.remove('hidden', 'err');
    if (isError) el.classList.add('err');
  }

  // --- Admin Typos ---
  function updateTypoButtonState() {
    const typoBtn = document.getElementById('btn-typo');
    if (!typoBtn || !currentQuestion) return;
    if (flaggedTypos.includes(currentQuestion.num)) {
      typoBtn.classList.add('typped');
      typoBtn.textContent = '✏️ تم التعليم';
    } else {
      typoBtn.classList.remove('typped');
      typoBtn.textContent = '✏️ خطأ مطبعي';
    }
  }

  function handleTypoFlag() {
    if (!currentQuestion) return;
    const num = currentQuestion.num;
    if (flaggedTypos.includes(num)) {
      flaggedTypos = flaggedTypos.filter(n => n !== num);
    } else {
      flaggedTypos.push(num);
    }
    saveJSON(TYPO_KEY, flaggedTypos);
    updateTypoButtonState();
  }

  function exportTypos() {
    const text = flaggedTypos.slice().sort((a, b) => a - b).join(', ');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => alert('تم نسخ أرقام الأسئلة: ' + text))
        .catch(() => prompt('نسخ أرقام الأسئلة:', text));
    } else {
      prompt('نسخ أرقام الأسئلة:', text);
    }
  }

  // --- Views & Menu ---
  function showView(viewId) {
    if (viewId !== 'view-quiz') stopTimer();
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(viewId).classList.add('active');

    const fab = document.getElementById('btn-menu');
    if (fab) {
      fab.classList.toggle('hidden', viewId === 'view-home');
    }

    if (viewId === 'view-home') {
      quizMode = 'sequential';
      updateHeader();
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function openMenu() {
    updateHeader();
    document.getElementById('menu-overlay').classList.remove('hidden');
  }

  function closeMenu() {
    document.getElementById('menu-overlay').classList.add('hidden');
  }

  function goHome() {
    closeMenu();
    showView('view-home');
  }

  // --- Events ---
  function bindEvents() {
    // Header title returns to Home
    document.getElementById('header-title').addEventListener('click', goHome);

    // Home Deck tabs (stay on Home so user picks mode)
    document.querySelectorAll('#home-deck-switcher .deck-tab').forEach(tab => {
      tab.addEventListener('click', () => switchDeck(tab.dataset.deck, false));
    });

    // Quiz Deck tabs (switch deck directly inside Quiz)
    document.querySelectorAll('#deck-switcher .deck-tab').forEach(tab => {
      tab.addEventListener('click', () => switchDeck(tab.dataset.deck, true));
    });

    // Home Dashboard buttons
    document.getElementById('home-btn-continue').addEventListener('click', continueSequential);
    document.getElementById('home-btn-weak').addEventListener('click', startWeakReview);
    document.getElementById('home-btn-random').addEventListener('click', startRandomPractice);
    document.getElementById('home-btn-oral').addEventListener('click', openOralView);
    document.getElementById('home-btn-plan').addEventListener('click', openPlanView);
    document.getElementById('home-btn-summaries').addEventListener('click', openSummariesView);
    document.getElementById('home-btn-stats').addEventListener('click', showStats);
    document.getElementById('home-btn-reset').addEventListener('click', resetCurrentDeckProgress);
    document.getElementById('home-btn-about').addEventListener('click', () => {
      showView('view-about');
    });

    // Quiz actions
    document.getElementById('btn-next').addEventListener('click', showNextQuestion);
    document.getElementById('btn-restart').addEventListener('click', resetCurrentDeckProgress);
    document.getElementById('btn-complete-weak').addEventListener('click', startWeakReview);
    document.getElementById('btn-complete-home').addEventListener('click', goHome);
    document.getElementById('btn-typo').addEventListener('click', handleTypoFlag);
    document.getElementById('btn-export-typos').addEventListener('click', exportTypos);

    // Floating Menu
    document.getElementById('btn-menu').addEventListener('click', openMenu);
    document.getElementById('btn-close-menu').addEventListener('click', closeMenu);
    document.getElementById('btn-home-menu').addEventListener('click', goHome);
    document.getElementById('menu-overlay').addEventListener('click', (e) => {
      if (e.target === document.getElementById('menu-overlay')) closeMenu();
    });

    document.getElementById('btn-continue').addEventListener('click', continueSequential);
    document.getElementById('btn-weak').addEventListener('click', startWeakReview);
    document.getElementById('btn-random').addEventListener('click', startRandomPractice);
    document.getElementById('btn-oral').addEventListener('click', openOralView);
    document.getElementById('btn-plan').addEventListener('click', openPlanView);
    document.getElementById('btn-summaries').addEventListener('click', openSummariesView);
    document.getElementById('btn-stats').addEventListener('click', showStats);
    document.getElementById('btn-reset-progress').addEventListener('click', resetCurrentDeckProgress);
    document.getElementById('btn-about').addEventListener('click', () => {
      closeMenu();
      showView('view-about');
    });

    // Back buttons (all return to Home Dashboard)
    document.getElementById('btn-back-stats').addEventListener('click', goHome);
    document.getElementById('btn-back-about').addEventListener('click', goHome);
    document.querySelectorAll('.btn-back-home').forEach(btn => {
      btn.addEventListener('click', goHome);
    });

    // Oral controls
    document.querySelectorAll('#oral-filters .chip').forEach(btn => {
      btn.addEventListener('click', () => applyOralFilter(btn.dataset.track));
    });
    document.getElementById('btn-oral-reveal').addEventListener('click', () => {
      document.getElementById('oral-answer-box').classList.remove('hidden');
      document.getElementById('btn-oral-reveal').classList.add('hidden');
    });
    document.getElementById('btn-oral-confident').addEventListener('click', () => rateOralCard('confident'));
    document.getElementById('btn-oral-review').addEventListener('click', () => rateOralCard('review'));
    document.getElementById('btn-oral-prev').addEventListener('click', () => { oralIndex--; renderOralCard(); });
    document.getElementById('btn-oral-next').addEventListener('click', () => { oralIndex++; renderOralCard(); });
    document.getElementById('btn-oral-shuffle').addEventListener('click', () => {
      oralFiltered = shuffleArray(oralFiltered);
      oralIndex = 0;
      renderOralCard();
    });

    // Plan controls
    document.querySelectorAll('#plan-phase-filters .chip').forEach(btn => {
      btn.addEventListener('click', () => {
        planPhaseFilter = btn.dataset.phase;
        document.querySelectorAll('#plan-phase-filters .chip').forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        renderPlan();
      });
    });
    document.getElementById('btn-habit-done').addEventListener('click', markDailyHabit);
    document.getElementById('btn-reset-plan').addEventListener('click', resetPlanProgress);

    // Summaries search
    document.getElementById('summary-search').addEventListener('input', (e) => {
      renderSummaries(e.target.value);
    });

    // Stats & Backup
    document.getElementById('btn-stats-practice-wrong').addEventListener('click', startWeakReview);
    document.getElementById('btn-export-progress').addEventListener('click', exportAllProgress);
    document.getElementById('input-import-progress').addEventListener('change', importAllProgress);
  }

  // --- Start ---
  init();
})();
