const MOOD_KEY = 'soulsync_moods_v1';
const JOURNAL_KEY = 'soulsync_journal_v1';

// State
let currentMood = null;
let unlockedPassphrase = null;
let breathInterval = null;
let breathRunning = false;
let completedCycles = 0;

// DOM Elements
const moodButtons = document.querySelectorAll('.mood-btn');
const moodHistoryEl = document.getElementById('mood-history');
const clearMoodsBtn = document.getElementById('clear-moods-btn');

const breathCircle = document.getElementById('breath-circle');
const breathPhaseEl = document.getElementById('breath-phase');
const breathTimerEl = document.getElementById('breath-timer');
const breathStartBtn = document.getElementById('breath-start-btn');
const breathResetBtn = document.getElementById('breath-reset-btn');
const breathCycleCountEl = document.getElementById('breath-cycle-count');

const passphraseInput = document.getElementById('passphrase-input');
const unlockVaultBtn = document.getElementById('unlock-vault-btn');
const lockVaultBtn = document.getElementById('lock-vault-btn');
const vaultStatusEl = document.getElementById('vault-status');
const journalForm = document.getElementById('journal-form');
const journalEntryInput = document.getElementById('journal-entry');
const journalFeedbackEl = document.getElementById('journal-feedback');
const journalEntriesEl = document.getElementById('journal-entries');

const reflectionOutputEl = document.getElementById('reflection-output');
const newPromptBtn = document.getElementById('new-prompt-btn');

// --- Web Crypto API (PBKDF2 + AES-GCM) ---
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(str) {
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(passphrase, salt) {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 120000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptText(plaintext, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(plaintext)
  );

  return {
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(ciphertext))
  };
}

async function decryptText(payload, passphrase) {
  const salt = fromBase64(payload.salt);
  const iv = fromBase64(payload.iv);
  const data = fromBase64(payload.data);
  const key = await deriveAesKey(passphrase, salt);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    data
  );
  return decoder.decode(decrypted);
}

// --- Mood Check-In ---
function loadMoods() {
  try {
    return JSON.parse(localStorage.getItem(MOOD_KEY)) || [];
  } catch {
    return [];
  }
}

function renderMoods() {
  const moods = loadMoods();
  moodHistoryEl.innerHTML = '';

  if (moods.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty-state';
    li.textContent = 'No check-ins logged yet.';
    moodHistoryEl.appendChild(li);
    return;
  }

  moods.slice(0, 8).forEach((item) => {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = item.mood;
    const time = document.createElement('span');
    time.className = 'mood-time';
    time.textContent = new Date(item.timestamp).toLocaleString();
    li.append(label, time);
    moodHistoryEl.appendChild(li);
  });
}

moodButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    moodButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentMood = btn.dataset.mood;

    const moods = loadMoods();
    moods.unshift({ mood: currentMood, timestamp: Date.now() });
    localStorage.setItem(MOOD_KEY, JSON.stringify(moods.slice(0, 30)));
    renderMoods();
    updateReflection(currentMood, journalEntryInput.value);
  });
});

clearMoodsBtn.addEventListener('click', () => {
  localStorage.removeItem(MOOD_KEY);
  renderMoods();
});

// --- Guided 4-7-8 Breathing Timer ---
const phases = [
  { name: 'Inhale', key: 'inhale', seconds: 4 },
  { name: 'Hold', key: 'hold', seconds: 7 },
  { name: 'Exhale', key: 'exhale', seconds: 8 }
];

let phaseIndex = 0;
let secondsLeft = phases[0].seconds;

function renderBreathingState() {
  if (!breathRunning) {
    breathCircle.dataset.phase = 'ready';
    breathPhaseEl.textContent = 'Ready';
    breathTimerEl.textContent = '4-7-8';
    return;
  }
  const phase = phases[phaseIndex];
  breathCircle.dataset.phase = phase.key;
  breathPhaseEl.textContent = phase.name;
  breathTimerEl.textContent = `${secondsLeft}s`;
}

function startBreathing() {
  if (breathRunning) {
    clearInterval(breathInterval);
    breathRunning = false;
    breathStartBtn.textContent = 'Resume Session';
    return;
  }

  breathRunning = true;
  breathStartBtn.textContent = 'Pause';
  renderBreathingState();

  breathInterval = setInterval(() => {
    secondsLeft -= 1;
    if (secondsLeft <= 0) {
      phaseIndex += 1;
      if (phaseIndex >= phases.length) {
        phaseIndex = 0;
        completedCycles += 1;
        breathCycleCountEl.textContent = `Completed cycles: ${completedCycles}`;
      }
      secondsLeft = phases[phaseIndex].seconds;
    }
    renderBreathingState();
  }, 1000);
}

function resetBreathing() {
  clearInterval(breathInterval);
  breathRunning = false;
  phaseIndex = 0;
  secondsLeft = phases[0].seconds;
  breathStartBtn.textContent = 'Start Session';
  renderBreathingState();
}

breathStartBtn.addEventListener('click', startBreathing);
breathResetBtn.addEventListener('click', resetBreathing);

// --- Encrypted Journal ---
function loadEncryptedEntries() {
  try {
    return JSON.parse(localStorage.getItem(JOURNAL_KEY)) || [];
  } catch {
    return [];
  }
}

function setVaultUnlockedUI(unlocked) {
  if (unlocked) {
    vaultStatusEl.textContent = 'Vault Unlocked';
    vaultStatusEl.classList.add('status-unlocked');
    lockVaultBtn.hidden = false;
  } else {
    vaultStatusEl.textContent = 'Vault Locked';
    vaultStatusEl.classList.remove('status-unlocked');
    lockVaultBtn.hidden = true;
  }
}

async function renderJournalEntries() {
  const entries = loadEncryptedEntries();
  journalEntriesEl.innerHTML = '';

  if (!unlockedPassphrase) {
    journalEntriesEl.innerHTML =
      '<p class="empty-state">Enter your passphrase and click Unlock Vault to decrypt saved entries.</p>';
    return;
  }

  if (entries.length === 0) {
    journalEntriesEl.innerHTML = '<p class="empty-state">No encrypted entries saved yet.</p>';
    return;
  }

  let decryptedCount = 0;
  for (const item of entries) {
    try {
      const text = await decryptText(item.cipher, unlockedPassphrase);
      decryptedCount += 1;
      const div = document.createElement('article');
      div.className = 'entry-item';

      const meta = document.createElement('div');
      meta.className = 'entry-meta';
      meta.innerHTML = `<span>Mood: ${item.mood || 'Unspecified'}</span><span>${new Date(item.timestamp).toLocaleString()}</span>`;

      const body = document.createElement('p');
      body.textContent = text;

      div.append(meta, body);
      journalEntriesEl.appendChild(div);
    } catch {
      // Skip entries encrypted with a different passphrase
    }
  }

  if (decryptedCount === 0) {
    journalEntriesEl.innerHTML =
      '<p class="empty-state">No entries matched this passphrase. Check your passphrase or write a new entry.</p>';
  }
}

unlockVaultBtn.addEventListener('click', async () => {
  const pass = passphraseInput.value.trim();
  if (!pass) {
    journalFeedbackEl.textContent = 'Please enter a passphrase first.';
    return;
  }
  unlockedPassphrase = pass;
  setVaultUnlockedUI(true);
  journalFeedbackEl.textContent = 'Vault unlocked locally.';
  await renderJournalEntries();
});

lockVaultBtn.addEventListener('click', () => {
  unlockedPassphrase = null;
  passphraseInput.value = '';
  setVaultUnlockedUI(false);
  journalFeedbackEl.textContent = 'Vault locked.';
  renderJournalEntries();
});

journalForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = journalEntryInput.value.trim();
  const pass = unlockedPassphrase || passphraseInput.value.trim();

  if (!pass) {
    journalFeedbackEl.textContent = 'Enter a passphrase to encrypt your journal entry.';
    passphraseInput.focus();
    return;
  }
  if (!text) return;

  unlockedPassphrase = pass;
  setVaultUnlockedUI(true);

  const cipher = await encryptText(text, pass);
  const entries = loadEncryptedEntries();
  entries.unshift({
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    timestamp: Date.now(),
    mood: currentMood || 'Reflective',
    cipher
  });

  localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries));
  journalEntryInput.value = '';
  journalFeedbackEl.textContent = 'Entry encrypted with AES-GCM and saved locally.';
  await renderJournalEntries();
  updateReflection(currentMood, text);
});

// --- Supportive AI Reflection ---
const reflectionPrompts = {
  Calm: [
    'You are in a grounded space right now. What helped you arrive at this sense of calm, and how can you carry a small piece of it into tomorrow?',
    'Notice how steady your breath feels when things slow down. What is one gentle intention you would like to set for yourself today?'
  ],
  Grateful: [
    'Gratitude anchors us in what matters most. Who or what brought this warmth into your day, and how might you express appreciation?',
    'Savoring good moments builds emotional resilience. What small detail from today do you want to remember next week?'
  ],
  Anxious: [
    'It is okay to feel anxious—your mind is trying to protect you. Try one cycle of 4-7-8 breathing, then name one thing within your control right now.',
    'When thoughts race, grounding in the present helps. What are three things you can see and two things you can physically feel right now?'
  ],
  Overwhelmed: [
    'You do not have to solve everything at once. If you could set down just one expectation for the next hour, what would give you the most relief?',
    'Take a slow exhale. Break your next step down into something tiny and kind to yourself—what is one 2-minute action that feels manageable?'
  ],
  Low: [
    'Be gentle with yourself today. Low energy is a signal for rest and compassion, not judgment. What is one comforting thing you can offer yourself?',
    'Even heavy days pass, one hour at a time. Is there someone safe you could send a brief check-in to, or a small comfort you can lean on tonight?'
  ],
  Default: [
    'Take a quiet moment to check in with your body. Where are you holding tension, and what would it feel like to soften your shoulders on your next exhale?',
    'Your thoughts deserve a safe, private space. What is something you have been carrying quietly that feels lighter once written down?'
  ]
};

function updateReflection(mood, text = '') {
  const pool = reflectionPrompts[mood] || reflectionPrompts.Default;
  const prompt = pool[Math.floor(Math.random() * pool.length)];

  let contextNote = '';
  const lower = text.toLowerCase();
  if (lower.includes('sleep') || lower.includes('tired')) {
    contextNote = '<p><strong>Gentle note:</strong> Rest sounds especially important right now—consider winding down with a few 4-7-8 breathing cycles.</p>';
  } else if (lower.includes('work') || lower.includes('exam') || lower.includes('deadline')) {
    contextNote = '<p><strong>Gentle note:</strong> Progress counts even in small steps. Remember to pause and step away from the screen when needed.</p>';
  }

  reflectionOutputEl.innerHTML = `<p>${prompt}</p>${contextNote}`;
}

newPromptBtn.addEventListener('click', () => {
  updateReflection(currentMood, journalEntryInput.value);
});

// Initialize
renderMoods();
renderBreathingState();
renderJournalEntries();
