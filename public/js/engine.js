/* RakshaVaani engine: matching, voice commands and the first-aid conversation.
   Pure logic, no DOM and no speech, so it can be tested in Node and used in the browser. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const CALL = { numbers: ["108", "112"], hospitalUrl: "https://www.google.com/maps/search/hospital+near+me" };
  const MIN_CONFIDENCE = 0.6;

  const T = (obj, lang) => (obj && (obj[lang] || obj.en)) || "";

  // Lowercase, drop punctuation, and unify Devanagari spellings (nukta, chandrabindu).
  function normalize(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/\u093C/g, "")
      .replace(/\u0901/g, "\u0902")
      .normalize("NFC")
      .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  const tokens = (text) => { const n = normalize(text); return n ? n.split(" ") : []; };
  const isLatin = (w) => /^[a-z0-9]+$/.test(w);

  function within1(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (a.length < b.length) j++;
      else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  }
  // Fuzzy only for longer Latin words, so "cut" never matches "cat".
  const tokenHit = (tok, kw) => tok === kw || (isLatin(kw) && kw.length >= 5 && within1(tok, kw));

  function phraseHit(toks, kwToks) {
    for (let i = 0; i + kwToks.length <= toks.length; i++) {
      if (kwToks.every((k, n) => tokenHit(toks[i + n], k))) return true;
    }
    return false;
  }
  function score(toks, keywords) {
    let s = 0;
    for (const kw of keywords) {
      const kt = tokens(kw);
      if (kt.length && phraseHit(toks, kt)) s += kt.length;
    }
    return s;
  }

  // Safety first: any serious match beats every minor match.
  function matchCase(text, data) {
    const toks = tokens(text);
    const best = (list, tier) => {
      let top = null;
      for (const c of list) {
        const s = score(toks, c.keywords || []);
        if (s > 0 && (!top || s > top.score)) top = { tier, id: c.id, score: s };
      }
      return top;
    };
    return best(data.serious, "serious") || best(data.minor, "minor");
  }

  const WORDS = {
    yes: ["yes", "yeah", "yep", "yup", "haan", "han", "haa", "ha", "ji", "correct", "right", "sahi", "bilkul", "हाँ", "हां", "हा", "जी", "सही", "बिल्कुल", "यस", "येस"],
    no: ["no", "nope", "nahi", "nahin", "नहीं", "नही", "ना", "नो"],
    next: ["next", "done", "finished", "ok", "okay", "ho gaya", "ho gayi", "ho gaye", "hogaya", "kar diya", "kar liya", "theek hai", "thik hai",
           "हो गया", "हो गई", "हो गए", "होगया", "कर दिया", "कर लिया", "ठीक है", "आगे", "अगला", "डन", "ओके", "नेक्स्ट"],
    repeat: ["repeat", "again", "once more", "dobara", "dubara", "phir se", "दोबारा", "फिर से", "रिपीट"],
    pause: ["pause", "wait", "stop", "ruko", "रुको", "रुकिए", "वेट", "स्टॉप"],
    slower: ["slow", "slower", "dheere", "dhire", "धीरे", "स्लो"],
    emergency: ["112", "108", "ambulance", "एम्बुलेंस", "एंबुलेंस"]
  };
  // Voice commands: whole words only. Extra words are fine ("yes, it is done"); the earliest command wins.
  // `allowed` limits which commands count at this moment (a yes/no question only takes yes, no, repeat...).
  function command(text, allowed) {
    const norm = " " + normalize(text) + " ";
    let best = null;
    for (const [name, list] of Object.entries(WORDS)) {
      if (allowed && !allowed.includes(name)) continue;
      for (const w of list) {
        const i = norm.indexOf(" " + normalize(w) + " ");
        if (i >= 0 && (!best || i < best.i)) best = { name, i };
      }
    }
    return best ? best.name : null;
  }

  const APPLY_VERBS = ["apply", "put", "laga", "lagau", "lagaun", "lagao", "लगा", "लगाऊ", "लगाऊं", "लगाएं", "लगाओ", "रगड़"];
  function mythApplies(text, phase, myths) {
    if (!myths) return false;
    const toks = tokens(text);
    if (!score(toks, myths.words)) return false;
    // At the very first sentence ("hot oil spilled") oil is a cause, not a remedy.
    return phase !== "start" || APPLY_VERBS.some((v) => toks.includes(normalize(v)));
  }

  // Did the mic just hear the app's own voice? Real echo repeats runs of words in order (3 or more in a row);
  // a natural answer like "yes it's done" only shares a few common words with the question.
  function looksLikeEcho(heard, spoken) {
    const h = tokens(heard), s = tokens(spoken);
    if (h.length < 3) return false;
    const key = " " + s.join(" ") + " ";
    let covered = 0;
    for (let i = 0; i < h.length; ) {
      let run = 0;
      for (let n = 3; i + n <= h.length; n++) { if (key.includes(" " + h.slice(i, i + n).join(" ") + " ")) run = n; else break; }
      if (run >= 3) { covered += run; i += run; } else i++;
    }
    return covered / h.length >= 0.6;
  }

  const find = (data, id) => data.serious.find((c) => c.id === id) || data.minor.find((c) => c.id === id) || null;
  const tierOf = (data, id) => (data.serious.some((c) => c.id === id) ? "serious" : "minor");

  function createSession(lang) {
    return { lang: lang || "en", phase: "start", caseId: null, step: 0, misses: 0,
             refer: [], warning: false, rate: 1, paused: false, retry: false,
             startedAt: null, emergencyOffered: false, log: [] };
  }

  function toEmergency(s, id, now, why) {
    s.phase = "emergency"; s.caseId = id; s.emergencyOffered = true;
    s.log.push({ t: now, ev: "emergency", id, why: why || null });
  }
  // First aid starts at once: no confirmation and no up-front questions.
  function setCase(s, data, id, now, viaIcon) {
    if (id === "other" || tierOf(data, id) === "serious") return toEmergency(s, id, now);
    s.caseId = id; s.phase = "steps"; s.step = 0;
    s.log.push({ t: now, ev: "case", id, viaIcon: !!viaIcon });
  }
  function advance(s, active, now) {
    s.step++; s.paused = false;
    if (s.step >= active.steps.length) { s.phase = "summary"; s.log.push({ t: now, ev: "summary" }); }
  }

  // One conversation turn. input is {text, confidence} (voice) or {choice} (tap).
  function step(session, data, input, now) {
    now = now === undefined ? Date.now() : now;
    const s = JSON.parse(JSON.stringify(session));
    if (!s.startedAt) s.startedAt = now;
    s.warning = false; s.retry = false;
    if (s.phase === "emergency" || s.phase === "summary") return s;

    const lowConf = input.confidence !== undefined && input.confidence < MIN_CONFIDENCE;
    const text = !lowConf && input.text ? input.text : "";

    // Safety first: a serious phrase at any moment jumps straight to the call screen.
    if (text) {
      const m = matchCase(text, data);
      if (m && m.tier === "serious") { toEmergency(s, m.id, now, "spoken"); return s; }
    }
    const active = s.caseId ? find(data, s.caseId) : null;
    const cur = s.phase === "steps" && active ? active.steps[s.step] : null;
    const allowed = cur ? (cur.ask ? ["yes", "no", "repeat", "pause", "slower", "emergency"] : ["next", "yes", "repeat", "pause", "slower", "emergency"]) : null;
    const choice = input.choice || (text ? command(text, allowed) : null);
    if (choice === "emergency") { toEmergency(s, "other", now, "asked for ambulance"); return s; }
    if (choice && choice.startsWith("case:")) { setCase(s, data, choice.slice(5), now, true); return s; }

    if (text && active && mythApplies(text, s.phase, active.myths)) {
      s.warning = true; s.log.push({ t: now, ev: "myth" });
    }

    if (s.phase === "start") {
      const m = text ? matchCase(text, data) : null;
      if (!m) { s.misses++; if (s.misses >= 2) s.phase = "unsure"; else s.retry = true; return s; }
      setCase(s, data, m.id, now, false);
      if (s.phase === "steps" && mythApplies(text, "start", find(data, m.id).myths)) s.warning = true;
    } else if (s.phase === "steps") {
      const st = active.steps[s.step];
      if (st.ask) {
        if (choice === "yes") {
          if (st.ask.yes.escalate) { toEmergency(s, st.ask.yes.escalate, now, "quick check"); return s; }
          if (st.ask.yes.refer) s.refer.push(st.ask.yes.refer);
        }
        if (choice === "yes" || choice === "no") { s.log.push({ t: now, ev: "ask", step: s.step, answer: choice }); advance(s, active, now); }
        else if (choice === "repeat") s.log.push({ t: now, ev: "repeat", step: s.step });
        else s.retry = true;
      } else if (choice === "next" || choice === "yes") {
        s.log.push({ t: now, ev: "step_done", step: s.step }); advance(s, active, now);
      } else if (choice === "repeat") s.log.push({ t: now, ev: "repeat", step: s.step });
      else if (choice === "pause") s.paused = !s.paused;
      else if (choice === "slower") s.rate = 0.7;
      else if (!s.warning) s.retry = true;
    }
    return s;
  }

  // What the screen shows and what the app says for the current state.
  function view(s, data) {
    const lang = s.lang, ui = data.ui, c = s.caseId ? find(data, s.caseId) : null;
    const v = { phase: s.phase, lang, caseId: s.caseId, icon: c ? c.icon : null, title: c ? T(c.title, lang) : "",
                disclaimer: T(ui.disclaimer, lang), call: CALL, rate: s.rate, paused: s.paused, retry: s.retry,
                warning: s.warning && c && c.myths ? T(c.myths.reply, lang) : null,
                banner: s.refer.length ? T(ui.referBanner, lang) : null,
                refer: s.refer.map((r) => T(r, lang)), prompt: "", speech: "", hint: "", items: [], lines: [], timer: null, progress: null, ask: false };
    switch (s.phase) {
      case "start": v.prompt = T(ui.greeting, lang); if (s.retry) v.prompt = T(ui.unclear, lang); v.hint = T(ui.hintStart, lang); break;
      case "unsure": v.prompt = T(ui.unsure, lang);
        v.choices = data.minor.map((m) => m.id).concat(data.serious.filter((x) => x.id !== "other").map((x) => x.id), ["other"]); break;
      case "steps": { const st = c.steps[s.step]; v.ask = !!st.ask;
        v.prompt = T(st.ask ? st.ask.q : st.text, lang); v.lines = [v.prompt];
        v.items = st.ask && st.ask.items ? (st.ask.items[lang] || st.ask.items.en) : [];
        v.speech = [v.prompt].concat(v.items).join(" ");
        v.hint = T(st.ask ? ui.hintAsk : ui.hintStep, lang);
        v.timer = st.timer || null; v.progress = [s.step + 1, c.steps.length]; break; }
      case "emergency": v.banner = T(ui.callNow, lang); v.lines = T(c.hold, lang); v.prompt = [v.banner].concat(v.lines).join(" "); break;
      case "summary": v.prompt = T(ui.done, lang); v.lines = [T(c.doctor, lang)];
        v.summary = { title: T(c.title, lang), startedAt: s.startedAt,
                      stepsDone: s.log.filter((e) => e.ev === "step_done").map((e) => ({ step: e.step + 1, t: e.t })),
                      refer: v.refer, emergencyOffered: s.emergencyOffered }; break;
    }
    return v;
  }

  return { CALL, MIN_CONFIDENCE, normalize, matchCase, command, looksLikeEcho, createSession, step, view, find };
});
