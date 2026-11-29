/* RakshaVaani screens: turns an engine view into HTML. Pure functions, so they can be tested in Node. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Render = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const label = (data, key, lang) => { const o = data.ui[key]; return (o && (o[lang] || o.en)) || ""; };
  const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : ""));

  // An OpenMoji file if present in public/img, otherwise the plain emoji (see the error handler in app.js).
  function icon(hex, cls) {
    const ch = String.fromCodePoint(parseInt(hex, 16));
    return '<img class="ico ' + (cls || "") + '" src="img/' + esc(hex) + '.svg" alt="" data-emoji="' + esc(ch) + '">';
  }
  const button = (act, text, cls, attrs) =>
    '<button type="button" class="btn ' + (cls || "") + '" data-act="' + act + '"' + (attrs || "") + ">" + text + "</button>";

  function caseLabel(c, lang) {
    const t = (c.title[lang] || c.title.en).replace(/^(a|an) /, "");
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  function micButton(v, data, x, cls) {
    if (!x.speechOk) return "";
    const L = (k) => label(data, k, v.lang);
    return '<button type="button" class="mic ' + (cls || "") + (x.listening ? " on" : "") + '" data-act="mic" aria-pressed="' + !!x.listening +
      '">' + icon("1F3A4") + "<span>" + esc(x.listening ? L("listening") : L(x.speaking ? "tapToAnswer" : v.phase === "start" ? "tapMic" : "tapToSpeak")) + "</span></button>";
  }

  function emergency(v, data) {
    const L = (k) => label(data, k, v.lang);
    return '<ul class="hold">' + v.lines.map((l) => "<li>" + esc(l) + "</li>").join("") + "</ul>" +
      '<p class="ask">' + esc(L("callAsk")) + "</p>" +
      '<div class="calls"><a class="btn call" href="tel:108">' + icon("1F4DE") + esc(L("call108")) + "</a>" +
      '<a class="btn call" href="tel:112">' + icon("1F4DE") + esc(L("call112")) + "</a>" +
      '<a class="btn hosp" href="' + esc(v.call.hospitalUrl) + '" target="_blank" rel="noopener">' + icon("1F3E5") + esc(L("hospital")) + "</a></div>" +
      button("restart", esc(L("startOver")), "ghost");
  }

  function summary(v, data) {
    const L = (k) => label(data, k, v.lang), s = v.summary;
    const time = (t) => new Date(t).toLocaleTimeString(v.lang === "hi" ? "hi-IN" : "en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    let h = '<h3 class="sumhead">' + esc(L("summaryTitle")) + '</h3><dl class="sum"><dt>' + esc(L("startedAt")) + "</dt><dd>" + esc(time(s.startedAt)) + "</dd>" +
      "<dt>" + esc(L("stepsDoneLbl")) + "</dt><dd>" + s.stepsDone.length + "</dd></dl>";
    if (s.refer.length) h += '<p class="reasons"><strong>' + esc(L("reasons")) + ":</strong> " + s.refer.map(esc).join("; ") + "</p>";
    h += '<p class="doctor">' + v.lines.map(esc).join(" ") + "</p>";
    return h + button("restart", esc(L("startOver")), "primary");
  }

  // x: { speechOk, listening, heard, notice, timerText }
  function screen(v, data, x) {
    x = x || {};
    const L = (k) => label(data, k, v.lang);
    let h = '<section class="card phase-' + v.phase + '" aria-live="polite">';
    if (v.icon) h += icon(v.icon, "big");
    if (v.phase !== "start" && v.phase !== "unsure" && v.title) h += "<h2>" + esc(v.title.replace(/^(a|an) /, "")) + "</h2>";
    if (v.banner) h += '<p class="banner" role="alert">' + esc(v.banner) + "</p>";
    if (v.banner && v.phase === "steps") {
      h += '<div class="calls mini"><a class="btn call" href="tel:108">' + icon("1F4DE") + esc(L("call108")) + "</a>" +
        '<a class="btn hosp" href="' + esc(v.call.hospitalUrl) + '" target="_blank" rel="noopener">' + icon("1F3E5") + esc(L("hospital")) + "</a></div>";
    }
    if (v.phase === "steps") {
      h += '<p class="progress">' + esc(v.ask ? L("quickCheck") : fill(L("stepOf"), { n: v.progress[0], t: v.progress[1] })) + "</p>";
    }
    if (v.phase === "emergency") {
      h += emergency(v, data);
    } else if (v.phase === "summary") {
      h += summary(v, data);
    } else {
      h += '<p class="prompt">' + esc(v.prompt) + "</p>";
      if (v.items && v.items.length) h += '<ul class="items">' + v.items.map((i) => "<li>" + esc(i) + "</li>").join("") + "</ul>";
      if (v.hint) h += '<p class="hint">' + esc(v.hint) + "</p>";
      if (v.warning) h += '<p class="warning" role="alert">' + esc(v.warning) + "</p>";
      if (v.refer.length && v.phase === "steps") h += '<p class="reasons">' + v.refer.map(esc).join("; ") + "</p>";
    }
    if (v.phase === "steps") {
      h += '<p class="timer" id="timer">' + esc(x.timerText || "") + "</p>";
      h += v.ask
        ? '<div class="row">' + button("yes", esc(L("yes")), "primary big") + button("no", esc(L("no")), "big") + button("repeat", esc(L("repeat"))) + "</div>"
        : '<div class="row">' + button("next", esc(L("next")), "primary big") + button("repeat", esc(L("repeat"))) +
          button("pause", esc(L(v.paused ? "resume" : "pause"))) + button("slower", esc(L("slower"))) + "</div>";
    }
    if (v.phase === "unsure") {
      h += '<div class="grid">' + v.choices.map((id) => {
        const c = data.minor.find((m) => m.id === id) || data.serious.find((m) => m.id === id);
        return '<button type="button" class="tile" data-act="case" data-id="' + esc(id) + '">' + icon(c.icon) + "<span>" + esc(caseLabel(c, v.lang)) + "</span></button>";
      }).join("") + "</div>";
    }
    if (v.phase === "start") {
      h += '<div class="row">' + micButton(v, data, x) + button("grid", esc(L("pictures"))) + "</div>";
    } else if (v.phase === "steps") {
      h += micButton(v, data, x, "small") + button("grid", esc(L("notThis")), "ghost");
    }
    h += '<p class="heard" id="heard">' + (x.heard ? esc(L("heard")) + " " + esc(x.heard) : "") + "</p>";
    if (x.notice) h += '<p class="notice">' + esc(x.notice) + "</p>";
    return h + "</section>";
  }

  function bar(v, data) {
    const L = (k) => label(data, k, v.lang);
    return '<a class="sos" href="tel:112">' + icon("1F4DE") + esc(L("call112")) + '</a><p class="disc">' + esc(v.disclaimer) + "</p>" +
      '<p class="credits">' + esc(L("credits")) + "</p>";
  }

  return { screen, bar, esc, icon, caseLabel };
});
