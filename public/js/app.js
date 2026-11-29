/* RakshaVaani browser glue: speech in, speech out, timers and screen updates.
   The conversation itself lives in engine.js; the HTML lives in render.js. */
(function () {
  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k]);
  const SETTLE_MS = 700; // quiet time after the app stops talking, before the mic opens

  let data, session, lang = "hi";
  let handsFree = false, listening = false, userActed = false, rec = null;
  let heard = "", notice = "", silentMisses = 0, timer = null, voices = [];
  let speakGen = 0, speakTimer = null, spokenText = "";
  let speaking = false, introDone = false, hintedStep = false, hintedStart = false;

  const U = (k, l) => data.ui[k][l || lang] || data.ui[k].en;
  const view = () => Engine.view(session, data);
  const needsVoice = (p) => p === "start" || p === "steps" || p === "emergency";

  // ---------- speech out ----------
  function loadVoices() { voices = synth ? synth.getVoices() : []; }
  function pickVoice(code) {
    const norm = (v) => v.lang.replace("_", "-").toLowerCase();
    if (code === "en") return voices.find((v) => norm(v) === "en-in") || voices.find((v) => norm(v).startsWith("en"));
    return voices.find((v) => norm(v).startsWith(code));
  }
  // Resolves true only if this sentence finished and nothing newer has started.
  function speak(text, rate, sl) {
    const gen = ++speakGen;
    clearTimeout(speakTimer);
    return new Promise((resolve) => {
      if (!synth || !text) return resolve(true);
      stopListening();
      synth.cancel();
      spokenText = text;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = sl === "hi" ? "hi-IN" : "en-IN";
      const voice = pickVoice(sl); if (voice) u.voice = voice;
      u.rate = rate || 1;
      let done = false;
      const finish = () => {
        if (done) return; done = true;
        if (gen === speakGen) { speaking = false; render(); }
        let waited = 0;
        const idle = () => { // wait until the speaker is really silent
          if (gen !== speakGen) return resolve(false);
          if (synth.speaking && waited < 2000) { waited += 100; return setTimeout(idle, 100); }
          resolve(true);
        };
        idle();
      };
      u.onend = finish; u.onerror = finish;
      setTimeout(finish, text.length * 110 + 4000); // Chrome sometimes never fires onend
      speakTimer = setTimeout(() => { if (gen === speakGen) { speaking = true; render(); synth.speak(u); } }, 80);
    });
  }
  // If the device has no Hindi voice, read the English version and say so on screen.
  const spokenLang = () => (lang === "hi" && !pickVoice("hi") ? "en" : lang);
  const listenSoon = () => { const gen = speakGen; setTimeout(() => { if (gen === speakGen) startListening(); }, SETTLE_MS); };
  async function say(text) { if (await speak(text, 1, spokenLang())) listenSoon(); }

  async function announce(v) {
    if (!userActed || session.paused) return;
    const sl = spokenLang();
    if (lang === "hi" && sl === "en") notice = U("noVoice");
    const sv = sl === lang ? v : Engine.view({ ...session, lang: sl }, data);
    const parts = [];
    if (sv.warning) parts.push(sv.warning);
    if (session.retry && session.phase !== "start") parts.push(U("unclear", sl));
    parts.push(sv.speech || sv.prompt);
    if (session.phase === "start" && !session.retry && !hintedStart) { parts.push(sv.hint); hintedStart = true; }
    if (session.phase === "steps") {
      if (sv.ask) parts.push(U("askShort", sl));
      else if (!hintedStep) { parts.push(sv.hint); hintedStep = true; }
    }
    if (session.phase === "summary") parts.push(sv.lines.join(" "));
    if (session.phase === "emergency") parts.push(U("callAsk", sl));
    if (await speak(parts.join(" "), v.rate, sl)) listenSoon();
  }

  // ---------- speech in ----------
  const isEcho = (text) => Engine.looksLikeEcho(text, spokenText);
  function startListening() {
    if (!SR || !handsFree || listening || session.paused || !needsVoice(session.phase)) return;
    if (synth && (synth.speaking || synth.pending)) { setTimeout(startListening, 300); return; }
    rec = new SR();
    rec.lang = lang === "hi" ? "hi-IN" : "en-IN";
    rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
    let finalText = "", conf = 0;
    const silence = setTimeout(() => { try { rec.stop(); } catch (e) {} }, 6000);
    rec.onresult = (e) => {
      clearTimeout(silence);
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) { finalText += r[0].transcript; conf = r[0].confidence; } else interim += r[0].transcript;
      }
      const el = $("heard"); if (el) el.textContent = U("heard") + " " + (finalText + interim).trim();
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { handsFree = false; notice = U("noMic"); }
    };
    rec.onend = () => {
      clearTimeout(silence); listening = false; render();
      if (!handsFree) return;
      const text = finalText.trim();
      if (!text) return onMiss();
      if (isEcho(text)) { heard = ""; render(); setTimeout(startListening, SETTLE_MS); return; } // it heard the speaker, not the person
      silentMisses = 0; onHeard(text, conf || 0.9);
    };
    try { rec.start(); listening = true; render(); } catch (e) { listening = false; }
  }
  function stopListening() {
    if (rec && listening) { const r = rec; rec = null; listening = false; try { r.onend = null; r.abort(); } catch (e) {} }
  }
  function onHeard(text, conf) {
    if (session.phase === "emergency") {
      if (Engine.command(text) === "yes") dial(); else startListening();
      return;
    }
    heard = text; handle({ text, confidence: conf });
  }
  function onMiss() {
    silentMisses++;
    if (session.phase === "start") { handle({ text: "", confidence: 0 }); return; } // engine counts it and re-prompts
    if (silentMisses >= 2) { handsFree = false; notice = U("noMic"); render(); return; }
    session = { ...session, retry: true }; advance();
  }
  function dial() { window.location.href = "tel:112"; }

  // ---------- timers (a timer keeps running while you move on to the next steps) ----------
  const mmss = (s) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  function clearTimer() { if (timer) { clearInterval(timer.id); timer = null; } }
  function showTimer() { const el = $("timer"); if (el) el.textContent = timer ? mmss(Math.max(timer.left, 0)) : ""; }
  function syncTimer(v) {
    if (v.phase !== "steps") return clearTimer();
    if (!v.timer) return;
    const key = session.caseId + ":" + session.step;
    if (timer && timer.key === key) return;
    clearTimer();
    timer = { key, left: v.timer, id: setInterval(tick, 1000) };
    showTimer();
  }
  function tick() {
    timer.left--; showTimer();
    if (timer.left <= 0) { clearInterval(timer.id); say(U("timerDone")); }
    else if (timer.left % 300 === 0 && !(synth && synth.speaking)) say(fill(U("timerLeft"), { m: timer.left / 60 }));
  }

  // ---------- screen ----------
  function render() {
    const v = view();
    $("screen").innerHTML = Render.screen(v, data, { speechOk: !!SR, listening, speaking, heard, notice, timerText: timer ? mmss(Math.max(timer.left, 0)) : "" });
    $("bar").innerHTML = Render.bar(v, data);
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
    $("mascot").classList.toggle("listening", listening);
  }
  async function advance() {
    render(); const v = view(); syncTimer(v); await announce(v);
  }
  function handle(input) {
    stopListening();
    if (!input.text) heard = "";
    session = Engine.step(session, data, input);
    if (input.choice === "pause" && session.paused) { speakGen++; synth && synth.cancel(); render(); return; }
    advance();
  }
  function restart() {
    stopListening(); speakGen++; synth && synth.cancel(); clearTimer();
    session = Engine.createSession(lang); heard = ""; notice = SR ? "" : U("unsupported"); silentMisses = 0;
    advance();
  }
  // Tap the mic: first time, hear the greeting then speak; after that, stop the assistant and listen right now.
  function talkNow() {
    handsFree = true; silentMisses = 0; notice = "";
    speakGen++; clearTimeout(speakTimer); speaking = false;
    if (synth) synth.cancel();
    stopListening(); render(); startListening();
  }
  function toggleMic() {
    userActed = true;
    if (listening) { handsFree = false; stopListening(); notice = ""; render(); return; } // tap while listening = mic off
    if (!introDone && session.phase === "start") { introDone = true; handsFree = true; notice = ""; advance(); return; }
    talkNow();
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]"); if (!el) return;
    userActed = true;
    const act = el.dataset.act;
    if (act === "lang") { lang = el.dataset.lang; session.lang = lang; notice = SR ? "" : U("unsupported"); stopListening(); advance(); }
    else if (act === "mic") toggleMic();
    else if (act === "grid") { stopListening(); session = { ...session, phase: "unsure" }; advance(); }
    else if (act === "restart") restart();
    else if (act === "case") handle({ choice: "case:" + el.dataset.id });
    else handle({ choice: act });
  });
  // Missing OpenMoji file? Show the plain emoji instead.
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img.tagName === "IMG" && img.dataset.emoji) {
      const s = document.createElement("span"); s.className = img.className + " emoji"; s.textContent = img.dataset.emoji; s.setAttribute("aria-hidden", "true");
      img.replaceWith(s);
    }
  }, true);

  async function init() {
    loadVoices(); if (synth) synth.onvoiceschanged = loadVoices;
    data = await (await fetch("data/cases.json")).json();
    session = Engine.createSession(lang);
    notice = SR ? "" : U("unsupported");
    render();
  }
  init();
})();
