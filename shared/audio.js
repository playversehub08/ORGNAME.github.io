/* PlayVerse audio: original music and effects, synthesised with the Web Audio API.
   No audio files. Replaces the old OGAudio and keeps its play / toggle / enabled API. */
window.OGAudio = (() => {
  const KEY = 'playverse:audio';
  const settings = { music: true, sfx: true, musicVolume: 50, sfxVolume: 70 };
  try {
    if (localStorage.getItem('opengames:sound') === 'off') settings.sfx = false;
    Object.assign(settings, JSON.parse(localStorage.getItem(KEY)));
  } catch { /* Storage is optional. */ }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
      localStorage.setItem('opengames:sound', settings.sfx ? 'on' : 'off');
    } catch { /* Optional. */ }
  }

  const page = () => document.body?.dataset.game || 'home';
  let ctx, musicBus, sfxBus, noise, timer = 0, step = 0, nextTime = 0;

  /* ---------- Music ----------
     bpm, lead and bass wave, one chord root per bar (MIDI notes; m = minor),
     and 16-step patterns. Melody digits pick a note of the chord scale; "." rests. */
  const TRACKS = {
    home:          { bpm: 96,  lead: 'triangle', bass: 'sine',     chords: [60, '57m', 65, 67], melody: ['0...2...4...2...', '4..5..4.2.......', '0...2...4...7...', '5..4..2.1.......'], bassline: '0.......0...0...', hat: '....x.......x...', kick: '' },
    blocks:        { bpm: 118, lead: 'triangle', bass: 'triangle', chords: [62, '59m', 67, 69], melody: ['0.2.4.2.5.4.2...', '4.4.2.0.2...4...', '7.5.4.2.4.5.7...', '5.4.2.1.0.......'], bassline: '0..0..0.0..0..4.', hat: '..x...x...x...x.', kick: 'x.......x.......' },
    snake:         { bpm: 132, lead: 'square',   bass: 'square',   chords: ['57m', '57m', 65, '64m'], melody: ['0.4.7.4.0.4.7.9.', '7.4.2.4.0...2...', '0.2.4.5.7.5.4.2.', '4...2...0.......'], bassline: '0.7.0.7.0.7.0.7.', hat: 'x.x.x.x.x.x.x.x.', kick: 'x...x...x...x...' },
    flap:          { bpm: 108, lead: 'triangle', bass: 'sine',     chords: [65, 70, 72, 65], melody: ['4.5.7...4...2...', '2.4.5...4.......', '7.9.7.5.4...5...', '4.2.0...........'], bassline: '0...4...0...4...', hat: '....x.......x...', kick: '' },
    memory:        { bpm: 82,  lead: 'sine',     bass: 'sine',     chords: [67, '64m', 60, 62], melody: ['0.....4.....2...', '2.....5.....4...', '4.....7.....5...', '2.....1.....0...'], bassline: '0...............', hat: '........x.......', kick: '' },
    'whac-a-mole': { bpm: 148, lead: 'square',   bass: 'sawtooth', chords: [64, 69, 71, 64], melody: ['0.0.4.0.5.4.2.4.', '7.7.5.4.2...0...', '4.5.7.9.7.5.4.5.', '7...4...0.0.0...'], bassline: '0.0.4.4.0.0.4.4.', hat: 'x.x.x.x.x.x.x.x.', kick: 'x...x...x...x.x.' },
    labyrinth:     { bpm: 68,  lead: 'sine',     bass: 'triangle', chords: ['50m', 58, '55m', '57m'], melody: ['7.......9.......', '........5...4...', '2.......4.......', '....1.......0...'], bassline: '0...............', hat: '', kick: '' },
    'grid-pop':    { bpm: 100, lead: 'triangle', bass: 'sine',     chords: [65, '62m', 70, 60], melody: ['0...4...2...4...', '5.4.2...0.......', '4...7...5...4...', '2...1...0.......'], bassline: '0.....0.0.......', hat: '....x.......x...', kick: 'x...............' },
    'tic-tac-toe': { bpm: 90,  lead: 'sine',     bass: 'sine',     chords: [60, 65, '62m', 67], melody: ['0...2...4.......', '2...4...5.......', '4...2...0.......', '1...2...4.......'], bassline: '0.......4.......', hat: '', kick: '' },
    'odd-colour':  { bpm: 120, lead: 'triangle', bass: 'sine',     chords: [69, 62, 64, 69], melody: ['0.4.7.4.0.4.7.4.', '2.4.5.4.2.4.5.4.', '4.5.7.5.4.2.4...', '7...4...0.......'], bassline: '0...0...0...0...', hat: '..x...x...x...x.', kick: '' },
    reaction:      { bpm: 92,  lead: 'sine',     bass: 'triangle', chords: ['52m', '52m', 60, 62], melody: ['0.......4.......', '........2.......', '4.......7.......', '........1.......'], bassline: '0.......0.......', hat: '', kick: '' },
    'dot-guess':   { bpm: 88,  lead: 'sine',     bass: 'sine',     chords: [63, '60m', 68, 70], melody: ['0..2..4..7......', '4..2..0.........', '2..4..5..4......', '1..2..4.........'], bassline: '0...............', hat: '', kick: '' },
    'find-middle': { bpm: 76,  lead: 'triangle', bass: 'sine',     chords: [67, 60, '57m', 62], melody: ['4.......2.......', '0...............', '2.......4.......', '1...............'], bassline: '0.......0.......', hat: '', kick: '' },
    'ten-seconds': null, // no music: a steady beat would give the time away
  };
  const hz = midi => 440 * 2 ** ((midi - 69) / 12);

  function tone(bus, time, freq, length, type, volume, slide) {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, time + length);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
    osc.connect(gain).connect(bus);
    osc.start(time);
    osc.stop(time + length + 0.02);
    osc.onended = () => gain.disconnect();
  }
  function hiss(bus, time, length, volume, filterType, freq) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = noise;
    filter.type = filterType;
    filter.frequency.value = freq;
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
    source.connect(filter).connect(gain).connect(bus);
    source.start(time);
    source.stop(time + length);
    source.onended = () => gain.disconnect();
  }
  function playStep(track, time) {
    const bar = Math.floor(step / 16) % track.melody.length, i = step % 16;
    const chord = track.chords[bar], minor = String(chord).endsWith('m'), root = parseInt(chord, 10);
    const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    const note = degree => root + scale[degree % 7] + 12 * Math.floor(degree / 7);
    const beat = 60 / track.bpm;
    const m = track.melody[bar][i], b = track.bassline[i];
    const soft = track.lead === 'square' ? 0.07 : 0.17;
    if (m !== '.') tone(musicBus, time, hz(note(+m) + 12), beat * 0.9, track.lead, soft);
    if (b !== '.') tone(musicBus, time, hz(note(+b) - 12), beat * 0.8, track.bass, track.bass === 'sine' || track.bass === 'triangle' ? 0.2 : 0.07);
    if (i === 0) [0, 2, 4].forEach(d => tone(musicBus, time, hz(note(d)), beat * 3.8, 'sine', 0.04));
    if (track.hat[i] === 'x') hiss(musicBus, time, 0.04, 0.08, 'highpass', 7000);
    if (track.kick[i] === 'x') tone(musicBus, time, 130, 0.14, 'sine', 0.3, 45);
  }
  // Schedules slightly ahead of the audio clock, so the loop has no gaps.
  function schedule() {
    if (!ctx || ctx.state !== 'running') return;
    const track = page() in TRACKS ? TRACKS[page()] : TRACKS.home;
    if (!track) return;
    if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.05;
    while (nextTime < ctx.currentTime + 0.25) {
      playStep(track, nextTime);
      nextTime += 60 / track.bpm / 4;
      step++;
    }
  }
  function syncMusic() {
    if (!ctx) return;
    const wanted = settings.music && settings.musicVolume > 0 && !document.hidden;
    if (wanted && !timer) { timer = setInterval(schedule, 60); schedule(); }
    if (!wanted && timer) { clearInterval(timer); timer = 0; }
  }
  function applyVolumes() {
    if (!ctx) return;
    musicBus.gain.setTargetAtTime(settings.music ? settings.musicVolume / 100 * 0.7 : 0, ctx.currentTime, 0.05);
    sfxBus.gain.setTargetAtTime(settings.sfx ? settings.sfxVolume / 100 : 0, ctx.currentTime, 0.02);
  }

  /* Audio is only ever created inside a real tap, click or key press. */
  function unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio || (!settings.music && !settings.sfx)) return;
    try {
      if (!ctx) {
        ctx = new Audio();
        const out = ctx.createDynamicsCompressor();
        out.connect(ctx.destination);
        musicBus = ctx.createGain(); sfxBus = ctx.createGain();
        musicBus.gain.value = 0;
        musicBus.connect(out); sfxBus.connect(out);
        noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        applyVolumes();
      }
      if (ctx.state !== 'running') ctx.resume().then(syncMusic).catch(() => {});
      else syncMusic();
    } catch { /* The games work without audio. */ }
  }
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(type => document.addEventListener(type, unlock, true));
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) { syncMusic(); ctx.suspend().catch(() => {}); }
    else ctx.resume().then(syncMusic).catch(() => {});
  });
  // Leaving a page stops its music; coming back with the Back button restores it.
  window.addEventListener('pagehide', () => { clearInterval(timer); timer = 0; ctx?.suspend().catch(() => {}); });
  window.addEventListener('pageshow', event => { if (event.persisted && ctx) ctx.resume().then(syncMusic).catch(() => {}); });

  /* ---------- Sound effects ---------- */
  const notes = (list, gap, type, volume, delay = 0) =>
    list.forEach((freq, i) => tone(sfxBus, ctx.currentTime + delay + i * gap, freq, gap * 1.8, type, volume));
  const thud = (volume = 0.4) => { tone(sfxBus, ctx.currentTime, 150, 0.16, 'sine', volume, 45); hiss(sfxBus, ctx.currentTime, 0.1, volume / 2, 'lowpass', 700); };
  const gameOver = delay => notes([392, 330, 262, 196], 0.16, 'triangle', 0.25, delay);
  const fanfare = () => notes([523, 659, 784, 1047, 784, 1047], 0.11, 'triangle', 0.25);
  const sounds = {
    click:    () => notes([520], 0.05, 'triangle', 0.15),
    place:    () => thud(0.35),
    boom:     () => { hiss(sfxBus, ctx.currentTime, 0.45, 0.45, 'lowpass', 2200); tone(sfxBus, ctx.currentTime, 220, 0.35, 'sawtooth', 0.15, 50); notes([659, 988, 1319], 0.06, 'square', 0.08); },
    combo:    level => notes([523, 659, 784, 1047].map(f => f * 2 ** (Math.min(level, 6) / 12)), 0.065, 'square', 0.09, 0.14),
    food:     () => notes([440, 660, 880], 0.05, 'square', 0.1),
    crash:    () => { thud(0.55); hiss(sfxBus, ctx.currentTime, 0.25, 0.25, 'bandpass', 900); },
    wing:     () => { hiss(sfxBus, ctx.currentTime, 0.11, 0.25, 'bandpass', 1500); tone(sfxBus, ctx.currentTime, 330, 0.1, 'sine', 0.15, 620); },
    point:    () => notes([988, 1319], 0.08, 'sine', 0.25),
    flip:     () => { hiss(sfxBus, ctx.currentTime, 0.07, 0.2, 'highpass', 3000); notes([620], 0.05, 'sine', 0.15); },
    match:    () => notes([659, 880, 1109], 0.08, 'triangle', 0.25, 0.08),
    mismatch: () => notes([247, 185], 0.13, 'sawtooth', 0.1, 0.12),
    bonk:     () => { thud(0.45); tone(sfxBus, ctx.currentTime, 700, 0.09, 'square', 0.12, 250); },
    miss:     () => tone(sfxBus, ctx.currentTime, 420, 0.18, 'triangle', 0.18, 140),
    walk:     () => tone(sfxBus, ctx.currentTime, 300, 0.07, 'sine', 0.22, 380),
    wall:     () => thud(0.3),
    checkpoint: () => notes([784, 1175, 1568], 0.09, 'sine', 0.22, 0.05),
    win:      fanfare,
    over:     () => gameOver(0),
    crashOver: () => { sounds.crash(); gameOver(0.3); },
    pickup:   () => tone(sfxBus, ctx.currentTime, 400, 0.08, 'triangle', 0.2, 640),
    markX:    () => { hiss(sfxBus, ctx.currentTime, 0.08, 0.2, 'bandpass', 2500); notes([587], 0.06, 'square', 0.08); },
    markO:    () => tone(sfxBus, ctx.currentTime, 330, 0.14, 'sine', 0.3, 440),
    draw:     () => notes([392, 392, 330], 0.14, 'triangle', 0.22),
    tickOn:   () => notes([880, 1320], 0.05, 'square', 0.08),
    tickOff:  () => notes([1320, 880], 0.05, 'square', 0.08),
    correct:  () => notes([784, 1047], 0.06, 'triangle', 0.22),
    wrong:    () => tone(sfxBus, ctx.currentTime, 200, 0.22, 'sawtooth', 0.14, 110),
    go:       () => notes([1568], 0.12, 'square', 0.12),
    early:    () => notes([220, 165], 0.1, 'square', 0.1),
    zap:      () => tone(sfxBus, ctx.currentTime, 1600, 0.14, 'sawtooth', 0.14, 300),
    dots:     () => notes([900, 1100, 1000, 1250, 1150, 1400], 0.04, 'sine', 0.14),
    line:     () => tone(sfxBus, ctx.currentTime, 260, 0.2, 'triangle', 0.16, 520),
  };
  function emit(name, value) {
    if (!settings.sfx || !ctx || ctx.state !== 'running') return;
    api.last = name;
    sounds[name](value);
  }

  /* Translates the games' own OGAudio.play() calls into game-specific sounds. */
  let combo = 0, streak = 0, lastHit = 0;
  function play(event) {
    const game = page();
    if (game === 'blocks') {
      if (event === 'move') { combo = 0; return emit('place'); }
      if (event === 'eat' || event === 'success') { emit('boom'); if (++combo > 1 || event === 'success') emit('combo', combo); return; }
      if (event === 'failure') { combo = 0; return emit('over'); }
    }
    if (game === 'snake') return emit({ eat: 'food', failure: 'crashOver', success: 'win' }[event] || 'click');
    if (game === 'flap') return emit({ move: 'wing', eat: 'point', failure: 'crashOver' }[event] || 'click');
    if (game === 'memory') return emit({ flip: 'flip', hit: 'match', success: 'win' }[event] || 'click');
    if (game === 'whac-a-mole') {
      if (event === 'hit') {
        const now = performance.now();
        streak = now - lastHit < 1800 ? streak + 1 : 1;
        lastHit = now;
        emit('bonk');
        if (streak >= 3) emit('combo', streak - 2);
        return;
      }
      if (event === 'success') { streak = 0; return emit('over'); }
    }
    if (game === 'labyrinth') return emit({ move: 'walk', success: 'win' }[event] || 'click');
    emit('click');
  }

  /* Events the games do not report: wrong match, missed mole, wall bump, checkpoints. */
  function watchGames() {
    const game = page(), board = document.getElementById('board'), overlay = document.getElementById('overlay');
    if (game === 'memory') {
      const announcement = document.getElementById('announcement');
      new MutationObserver(() => { if (announcement.textContent.startsWith('No match')) emit('mismatch'); })
        .observe(announcement, { childList: true, characterData: true, subtree: true });
    }
    if (game === 'whac-a-mole') {
      const miss = hole => { if (hole && overlay.hidden && !hole.classList.contains('up')) { streak = 0; emit('miss'); } };
      board.addEventListener('pointerdown', event => miss(event.target.closest('.hole')));
      window.addEventListener('keydown', event => { if (!event.repeat && /^[1-9]$/.test(event.key)) miss(board.children[event.key - 1]); });
    }
    if (game === 'labyrinth' && typeof MazeLogic !== 'undefined') {
      // Checkpoints sound at one third and two thirds of the true route to the flag.
      const original = MazeLogic.move;
      let current, distance, total, reached, lastBump = 0;
      const measure = maze => {
        const found = new Map([[maze.size * maze.size - 1, 0]]);
        for (const [index, d] of found) {
          const at = { x: index % maze.size, y: Math.floor(index / maze.size) };
          for (const name of ['up', 'right', 'down', 'left']) {
            const next = original(maze, at, name), id = next.y * maze.size + next.x;
            if (next !== at && !found.has(id)) found.set(id, d + 1);
          }
        }
        return found;
      };
      MazeLogic.move = (maze, player, name) => {
        const next = original(maze, player, name);
        if (maze !== current) { current = maze; distance = measure(maze); total = distance.get(0); reached = 0; }
        if (next === player) {
          if (performance.now() - lastBump > 220) { lastBump = performance.now(); emit('wall'); }
        } else {
          const progress = 1 - distance.get(next.y * maze.size + next.x) / total;
          const mark = progress >= 2 / 3 ? 2 : progress >= 1 / 3 ? 1 : 0;
          if (mark > reached && progress < 1) { reached = mark; emit('checkpoint'); }
        }
        return next;
      };
    }
  }

  /* ---------- Audio settings button and panel ---------- */
  function buildPanel() {
    const inGame = page() !== 'home';
    const style = document.createElement('style');
    style.textContent = `
      .pva-button{position:fixed;z-index:60;${inGame ? 'top:6px;right:10px;width:44px;height:44px' : 'right:16px;bottom:16px;width:56px;height:56px'};min-height:0;padding:0;border:2px solid #1c1633;border-radius:50%;background:#ffcb3d;color:#1c1633;font-size:21px;box-shadow:3px 3px 0 #1c1633;cursor:pointer}
      .pva-panel{position:fixed;z-index:61;right:12px;${inGame ? 'top:58px' : 'bottom:84px'};width:min(290px,calc(100vw - 24px));max-height:calc(100dvh - 100px);overflow:auto;box-sizing:border-box;padding:18px;background:#fffdf8;color:#1c1633;border:2px solid #1c1633;border-radius:20px;box-shadow:5px 5px 0 #1c1633;font:15px system-ui,sans-serif;text-align:left}
      .pva-panel[hidden]{display:none}
      .pva-panel strong{display:block;font-size:18px;margin-bottom:8px}
      .pva-panel label{display:flex;justify-content:space-between;align-items:center;min-height:44px;font-weight:700}
      .pva-panel input[type=checkbox]{width:24px;height:24px;accent-color:#1c1633}
      .pva-panel input[type=range]{width:100%;height:36px;accent-color:#c93d22}
      .game-header{padding-right:64px}`;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'pva-button';
    button.setAttribute('aria-label', 'Audio settings');
    button.setAttribute('aria-expanded', 'false');
    const panel = document.createElement('div');
    panel.className = 'pva-panel'; panel.hidden = true;
    panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', 'Audio settings');
    panel.innerHTML = `<strong>Audio settings</strong>
      <label>Music <input type="checkbox" data-key="music"></label>
      <input type="range" data-key="musicVolume" min="0" max="100" aria-label="Music volume">
      <label>Sound effects <input type="checkbox" data-key="sfx"></label>
      <input type="range" data-key="sfxVolume" min="0" max="100" aria-label="Sound effects volume">`;
    function refresh() {
      button.textContent = settings.music || settings.sfx ? '🔊' : '🔇';
      panel.querySelectorAll('input').forEach(input => {
        if (input.type === 'checkbox') input.checked = settings[input.dataset.key];
        else input.value = settings[input.dataset.key];
      });
      const old = document.getElementById('sound');
      if (old) { old.textContent = settings.sfx ? 'Sound on' : 'Sound off'; old.setAttribute('aria-pressed', String(settings.sfx)); }
    }
    api.refresh = refresh;
    function open(show) {
      panel.hidden = !show;
      button.setAttribute('aria-expanded', String(show));
      // Pause a running game while the panel is open.
      if (show && document.getElementById('overlay')?.hidden) document.getElementById('pause')?.click();
    }
    button.addEventListener('click', () => open(panel.hidden));
    panel.addEventListener('input', event => {
      const input = event.target;
      settings[input.dataset.key] = input.type === 'checkbox' ? input.checked : Number(input.value);
      save(); unlock(); applyVolumes(); syncMusic(); refresh();
    });
    panel.addEventListener('change', event => { if (event.target.dataset.key.startsWith('sfx')) emit('point'); });
    document.addEventListener('pointerdown', event => { if (!panel.hidden && !panel.contains(event.target) && event.target !== button) open(false); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) { open(false); button.focus(); } });
    document.head.append(style);
    document.body.append(button, panel);
    refresh();
  }

  const api = {
    play,
    sfx: emit,
    last: '',
    refresh: () => {},
    get enabled() { return settings.sfx; },
    toggle() {
      settings.sfx = !settings.sfx;
      save(); unlock(); applyVolumes(); api.refresh();
      if (settings.sfx) emit('click');
      return settings.sfx;
    },
    get state() { return { context: ctx?.state || 'none', music: Boolean(timer), step, track: page(), ...settings }; }
  };
  const ready = () => { buildPanel(); watchGames(); };
  // Waits for the game scripts, so their logic objects exist.
  if (document.readyState === 'complete') ready();
  else document.addEventListener('DOMContentLoaded', ready);
  return api;
})();
