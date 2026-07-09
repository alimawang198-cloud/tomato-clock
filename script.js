(function () {
  /* ===== Constants ===== */
  const CIRCUMFERENCE = 2 * Math.PI * 90;

  const DEFAULT_MODES = {
    focus: { label: '专注', minutes: 45 },
    shortBreak: { label: '短休息', minutes: 5 },
    longBreak: { label: '长休息', minutes: 15 },
  };

  const STORAGE_KEYS = {
    darkMode: 'tomato-dark-mode',
    soundEnabled: 'tomato-sound-enabled',
    focusMinutes: 'tomato-focus-minutes',
    shortBreakMinutes: 'tomato-short-break-minutes',
    longBreakMinutes: 'tomato-long-break-minutes',
    totalCycles: 'tomato-total-cycles',
    todayCycles: 'tomato-today-cycles',
    todayDate: 'tomato-today-date',
    todayMinutes: 'tomato-today-minutes',
    task: 'tomato-task',
  };

  /* ===== State ===== */
  let modes = { ...DEFAULT_MODES };
  let currentMode = 'focus';
  let timeLeft = modes.focus.minutes * 60;
  let totalTime = timeLeft;
  let timerId = null;
  let completedTimeout = null;
  let cycleCount = 0; // sessions since last long break
  let soundEnabled = true;

  // Stats
  let totalCycles = 0;
  let todayCycles = 0;
  let todayMinutes = 0;

  /* ===== DOM Refs ===== */
  const $ = (sel) => document.querySelector(sel);
  const timerText = $('#timerText');
  const progressRing = $('#progressRing');
  const timerRing = $('#timerRing');
  const btnStart = $('#btnStart');
  const btnPause = $('#btnPause');
  const btnReset = $('#btnReset');
  const btnSound = $('#btnSound');
  const btnDarkMode = $('#btnDarkMode');
  const btnSettings = $('#btnSettings');
  const tabs = $('#tabs');
  const taskInput = $('#taskInput');
  const statCycles = $('#statCycles');
  const statMinutes = $('#statMinutes');
  const settingsOverlay = $('#settingsOverlay');
  const settingFocus = $('#settingFocus');
  const settingShortBreak = $('#settingShortBreak');
  const settingLongBreak = $('#settingLongBreak');

  /* ===== Persistence ===== */
  function loadFromStorage() {
    // Dark mode
    if (readStorage(STORAGE_KEYS.darkMode) === 'true') document.body.classList.add('dark');

    // Sound
    const storedSound = readStorage(STORAGE_KEYS.soundEnabled);
    if (storedSound !== null) soundEnabled = storedSound === 'true';

    // Custom durations
    const fm = readStorage(STORAGE_KEYS.focusMinutes);
    if (fm) modes.focus.minutes = parseInt(fm, 10) || DEFAULT_MODES.focus.minutes;
    const sb = readStorage(STORAGE_KEYS.shortBreakMinutes);
    if (sb) modes.shortBreak.minutes = parseInt(sb, 10) || DEFAULT_MODES.shortBreak.minutes;
    const lb = readStorage(STORAGE_KEYS.longBreakMinutes);
    if (lb) modes.longBreak.minutes = parseInt(lb, 10) || DEFAULT_MODES.longBreak.minutes;

    // Stats with daily reset
    totalCycles = parseInt(readStorage(STORAGE_KEYS.totalCycles), 10) || 0;
    const todayDate = readStorage(STORAGE_KEYS.todayDate);
    const today = new Date().toISOString().slice(0, 10);
    if (todayDate === today) {
      todayCycles = parseInt(readStorage(STORAGE_KEYS.todayCycles), 10) || 0;
      todayMinutes = parseInt(readStorage(STORAGE_KEYS.todayMinutes), 10) || 0;
    } else {
      todayCycles = 0;
      todayMinutes = 0;
      persist(STORAGE_KEYS.todayDate, today);
      persist(STORAGE_KEYS.todayCycles, '0');
      persist(STORAGE_KEYS.todayMinutes, '0');
    }

    // Task
    const task = readStorage(STORAGE_KEYS.task);
    if (task) taskInput.value = task;

    updateSoundButton();
    updateDarkModeButton();
  }

  function persist(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // localStorage unavailable (e.g. private browsing)
    }
  }

  function readStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  /* ===== Display ===== */
  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateDisplay() {
    timerText.textContent = formatTime(timeLeft);
    const fraction = 1 - timeLeft / totalTime;
    progressRing.style.strokeDashoffset = CIRCUMFERENCE * fraction;
  }

  function updateTabTitle() {
    const prefix = timerId ? '▶ ' : '';
    document.title = `${prefix}${formatTime(timeLeft)} — ${modes[currentMode].label}`;
  }

  function updateStats() {
    statCycles.textContent = todayCycles;
    statMinutes.textContent = todayMinutes;
  }

  function updateBodyMode() {
    document.body.classList.toggle('break', currentMode !== 'focus');
  }

  function updateSoundButton() {
    btnSound.textContent = soundEnabled ? '🔊' : '🔇';
  }

  function updateDarkModeButton() {
    btnDarkMode.textContent = document.body.classList.contains('dark') ? '☀️' : '🌙';
  }

  function updateStartButton() {
    btnStart.disabled = !!timerId;
  }

  function refreshUI() {
    updateDisplay();
    updateTabTitle();
    updateStats();
    updateBodyMode();
    updateStartButton();
    timerRing.classList.toggle('running', !!timerId);
    timerRing.classList.remove('completed');

    const activeTab = tabs.querySelector(`[data-mode="${currentMode}"]`);
    tabs.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    if (activeTab) activeTab.classList.add('active');
  }

  /* ===== Sound ===== */
  let audioCtx = null;

  function getAudioContext() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function playAlarm() {
    if (!soundEnabled) return;
    try {
      const ctx = getAudioContext();

      function beep(freq, startTime, duration) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.25, startTime);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startTime);
        osc.stop(startTime + duration);
      }

      const now = ctx.currentTime;
      beep(880, now, 0.15);
      beep(880, now + 0.2, 0.15);
      beep(880, now + 0.4, 0.15);
      beep(1100, now + 0.7, 0.5);
    } catch {
      // AudioContext may not be available
    }
  }

  function playTick() {
    if (!soundEnabled) return;
    try {
      const ctx = getAudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 600;
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.04);
    } catch {
      // ignore
    }
  }

  /* ===== Notifications ===== */
  function requestNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }

  function notify(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body, icon: '🍅' });
    }
  }

  /* ===== Timer Logic ===== */
  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function tick() {
    if (timeLeft <= 0) {
      completeSession();
      return;
    }
    timeLeft--;
    updateDisplay();
    updateTabTitle();
    if (timeLeft <= 5 && timeLeft > 0) playTick();
  }

  function completeSession() {
    stopTimer();

    if (currentMode === 'focus') {
      cycleCount++;
      todayCycles++;
      totalCycles++;
      todayMinutes += modes.focus.minutes;

      persist(STORAGE_KEYS.totalCycles, totalCycles);
      persist(STORAGE_KEYS.todayCycles, todayCycles);
      persist(STORAGE_KEYS.todayMinutes, todayMinutes);

      const nextMode = cycleCount % 4 === 0 ? 'longBreak' : 'shortBreak';
      playAlarm();
      notify('专注完成！', `太棒了，休息${cycleCount % 4 === 0 ? '长' : '短'}休息一下吧 🍅`);
      timerRing.classList.add('completed');
      completedTimeout = setTimeout(() => {
        completedTimeout = null;
        switchMode(nextMode);
      }, 1500);
    } else {
      playAlarm();
      notify('休息结束！', '准备开始新的专注吧 💪');
      timerRing.classList.add('completed');
      completedTimeout = setTimeout(() => {
        completedTimeout = null;
        switchMode('focus');
      }, 1500);
    }

    refreshUI();
  }

  function switchMode(mode) {
    if (completedTimeout) {
      clearTimeout(completedTimeout);
      completedTimeout = null;
    }
    currentMode = mode;
    timeLeft = modes[mode].minutes * 60;
    totalTime = timeLeft;
    stopTimer();
    refreshUI();
  }

  function startTimer() {
    if (timerId) return;
    if (completedTimeout) {
      clearTimeout(completedTimeout);
      completedTimeout = null;
    }
    if (timeLeft <= 0) {
      timeLeft = totalTime;
      updateDisplay();
    }
    requestNotificationPermission();
    timerId = setInterval(tick, 1000);
    refreshUI();
  }

  function pauseTimer() {
    stopTimer();
    refreshUI();
  }

  function resetTimer() {
    if (completedTimeout) {
      clearTimeout(completedTimeout);
      completedTimeout = null;
    }
    stopTimer();
    timeLeft = totalTime;
    refreshUI();
  }

  /* ===== Settings ===== */
  function openSettings() {
    settingFocus.value = modes.focus.minutes;
    settingShortBreak.value = modes.shortBreak.minutes;
    settingLongBreak.value = modes.longBreak.minutes;
    settingsOverlay.classList.add('open');
    settingFocus.focus();
  }

  function closeSettings() {
    settingsOverlay.classList.remove('open');
  }

  function saveSettings() {
    const fm = Math.max(1, Math.min(120, parseInt(settingFocus.value, 10) || 45));
    const sb = Math.max(1, Math.min(60, parseInt(settingShortBreak.value, 10) || 5));
    const lb = Math.max(1, Math.min(60, parseInt(settingLongBreak.value, 10) || 15));

    modes.focus.minutes = fm;
    modes.shortBreak.minutes = sb;
    modes.longBreak.minutes = lb;

    persist(STORAGE_KEYS.focusMinutes, fm);
    persist(STORAGE_KEYS.shortBreakMinutes, sb);
    persist(STORAGE_KEYS.longBreakMinutes, lb);

    // Reset to current mode's new duration
    timeLeft = modes[currentMode].minutes * 60;
    totalTime = timeLeft;
    stopTimer();
    refreshUI();
    closeSettings();
  }

  /* ===== Event Listeners ===== */
  btnStart.addEventListener('click', startTimer);
  btnPause.addEventListener('click', pauseTimer);
  btnReset.addEventListener('click', resetTimer);

  btnSound.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    updateSoundButton();
    persist(STORAGE_KEYS.soundEnabled, soundEnabled);
    if (soundEnabled) {
      try {
        const ctx = getAudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 660;
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.1);
      } catch { /* ignore */ }
    }
  });

  btnDarkMode.addEventListener('click', () => {
    document.body.classList.toggle('dark');
    updateDarkModeButton();
    persist(STORAGE_KEYS.darkMode, document.body.classList.contains('dark'));
  });

  btnSettings.addEventListener('click', openSettings);
  $('#btnSaveSettings').addEventListener('click', saveSettings);
  $('#btnCancelSettings').addEventListener('click', closeSettings);
  $('#btnCloseSettings').addEventListener('click', closeSettings);
  settingsOverlay.addEventListener('click', (e) => {
    if (e.target === settingsOverlay) closeSettings();
  });

  tabs.addEventListener('click', (e) => {
    if (e.target.classList.contains('tab')) {
      const mode = e.target.dataset.mode;
      if (mode && mode !== currentMode) {
        cycleCount = 0; // reset cycle count when manually switching
        switchMode(mode);
      }
    }
  });

  taskInput.addEventListener('input', () => {
    persist(STORAGE_KEYS.task, taskInput.value);
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'number') return;
    if (settingsOverlay.classList.contains('open')) {
      if (e.key === 'Escape') closeSettings();
      if (e.key === 'Enter') saveSettings();
      return;
    }

    switch (e.key) {
      case ' ':
        e.preventDefault();
        timerId ? pauseTimer() : startTimer();
        break;
      case 'r':
      case 'R':
        if (!e.ctrlKey && !e.metaKey) resetTimer();
        break;
      case '1':
        if (currentMode !== 'focus') { cycleCount = 0; switchMode('focus'); }
        break;
      case '2':
        if (currentMode !== 'shortBreak') { cycleCount = 0; switchMode('shortBreak'); }
        break;
      case '3':
        if (currentMode !== 'longBreak') { cycleCount = 0; switchMode('longBreak'); }
        break;
      case 'Escape':
        closeSettings();
        break;
    }
  });

  /* ===== Init ===== */
  progressRing.style.strokeDasharray = CIRCUMFERENCE;
  progressRing.style.strokeDashoffset = '0';

  loadFromStorage();
  timeLeft = modes[currentMode].minutes * 60;
  totalTime = timeLeft;
  refreshUI();
})();
