"use strict";
var ContinuoNet = (() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod2) => __copyProps(__defProp({}, "__esModule", { value: true }), mod2);

  // cli-server/continuonet/entry.mjs
  var entry_exports = {};
  __export(entry_exports, {
    keys: () => keys,
    meters: () => meters,
    plan: () => plan,
    presets: () => presets
  });

  // public/labs/continuonet/figures.js
  var NATURAL = [0, 2, 4, 5, 7, 9, 11];
  var SHARPS = [3, 0, 4, 1, 5, 2, 6];
  var mod = (a, n) => (a % n + n) % n;
  function keyAlter(letter, sig) {
    return sig > 0 && SHARPS.slice(0, sig).includes(letter) ? 1 : sig < 0 && SHARPS.slice(sig).includes(letter) ? -1 : 0;
  }
  var WORDS = { ts: "t.s.", tastosolo: "t.s.", unis: "unis.", unisono: "unis.", allunisono: "unis.", sa: "s.a.", senzaaccompagnamento: "s.a." };
  var MODES = { "t.s.": "solo", "unis.": "unison", "s.a.": "tacet" };
  function clean(fig) {
    const letters = fig.toLowerCase().replace(/[^a-z]/g, "");
    if (!/[\d#♯♭♮]/.test(fig) && letters) {
      if (WORDS[letters]) return WORDS[letters];
      if (!/^[bnx]+$/.test(letters) && Object.keys(WORDS).some((w) => w.startsWith(letters))) return letters;
    }
    return fig.trim().replace(/𝄪|×/gu, "x").replace(/𝄫/gu, "bb").replace(/♯/g, "#").replace(/♭/g, "b").replace(/♮/g, "n").replace(/−/g, "-").replace(/[⌢⁀^]/g, "⌒").replace(/\*/g, "+").replace(/[A-WYZ]/g, (c) => c.toLowerCase()).replace(/\s*(?:-{3,}|[–—―→])\s*/g, (m, at, all) => at > 0 && !/[([/_-]$/.test(all.slice(0, at)) && /^[^)\]/_-]/.test(all.slice(at + m.length)) ? "-" : "_").replace(/\s*([-_])\s*/g, "$1").replace(/([([])\s+/g, "$1").replace(/\s+([)\]])/g, "$1").replace(/(\d)\/\s+(?=[^\s/])/g, "$1//").replace(/\s*\/\s*/g, "/").replace(/\s+/g, "/").replace(/[^0-9#bnxX+\-/\\⌒()[\]_]/g, "");
  }
  var TOKEN = /1[0-5]|[0-9X]|##|bb|[#bnx+\-/\\⌒()[\]_]/g;
  var SIGNS = ["#", "b", "n", "x", "##", "bb", "+"];
  var isNumber = (t) => /^(\d+|X)$/.test(t != null ? t : "");
  var fail = (why) => {
    throw new Error(why);
  };
  function bind(run) {
    const out = [], number = (i) => run[i] && run[i].n !== void 0;
    const after = number(0) && !number(run.length - 1);
    const give = (item, sign) => {
      if (item.sign) fail("two signs on one figure");
      item.sign = sign.sign;
      if (sign.after) item.after = true;
      if (sign.aside) item.signAside = sign.aside;
    };
    let waiting = null;
    run.forEach((item, i) => {
      if (item.n !== void 0) {
        if (waiting) {
          give(item, waiting);
          waiting = null;
        }
        out.push(item);
        return;
      }
      if (waiting) {
        out.push(alone(waiting));
        waiting = null;
      }
      if (number(i - 1) && !run[i - 1].sign && (after || item.sign === "+" && number(0))) give(run[i - 1], __spreadProps(__spreadValues({}, item), { after: true }));
      else waiting = item;
    });
    if (waiting) out.push(alone(waiting));
    return out;
  }
  var alone = ({ sign, aside }) => __spreadValues({ n: 3, sign, alone: true }, aside && { aside });
  function parse(fig) {
    var _a;
    const text = clean(fig);
    if (!text) return { parts: [] };
    if (MODES[text]) return { word: text, mode: MODES[text], parts: [{ mode: MODES[text], word: text }] };
    if (/[a-z]/.test(text.replace(/[bnx]/g, ""))) fail("not a direction");
    if (text === "-") return { parts: [{ hold: true }] };
    const tokens = (_a = text.match(TOKEN)) != null ? _a : [], parts = [];
    let items = [], run = [], aside = null, slashed = false;
    const endRun = () => {
      items.push(...bind(run));
      run = [];
    };
    const endPart = () => {
      endRun();
      if (slashed || !items.length) fail("nothing beside a divider");
      parts.push({ items });
      items = [];
    };
    tokens.forEach((t, i) => {
      const before = tokens[i - 1], next = tokens[i + 1], last = run.at(-1), opens = before === void 0 || ["-", "/", "(", "["].includes(before);
      const wasSlashed = slashed;
      slashed = false;
      if (isNumber(t)) run.push(__spreadValues(__spreadValues({ n: t === "X" ? 10 : Number(t) }, t === "X" && { roman: true }), aside && { aside }));
      else if (SIGNS.includes(t)) run.push(__spreadValues({ sign: t === "##" ? "x" : t }, aside && { aside }));
      else if (t === "\\" || t === "⌒") {
        if ((last == null ? void 0 : last.n) === void 0) fail("a stroke needs a number");
        if (t === "⌒") last.arc = true;
        else last.slash = "up";
      } else if (t === "(" || t === "[") {
        if (aside || next === ")" || next === "]") fail("brackets do not match");
        aside = t;
        slashed = wasSlashed;
      } else if (t === ")" || t === "]") {
        if (aside !== (t === ")" ? "(" : "[")) fail("brackets do not match");
        aside = null;
        slashed = wasSlashed;
      } else if (t === "/") {
        const ends = next === void 0 || ["/", "-", ")", "]", "⌒"].includes(next);
        if (ends && (last == null ? void 0 : last.n) !== void 0 && !last.slash) last.slash = "through";
        else {
          endRun();
          if (wasSlashed || !items.length) fail("nothing above a divider");
          slashed = true;
        }
      } else if (t === "_") {
        if (before === "/" || next === "/") {
          endRun();
          items.push({ hold: true });
        } else {
          if (run.length || items.length) endPart();
          parts.push(__spreadValues({ hold: true }, aside && { aside }));
        }
      } else if (t === "-") {
        const lowers = (last == null ? void 0 : last.n) !== void 0 && !last.sign && before !== ")" && before !== "]" && (next === void 0 || ["/", ")", "]"].includes(next));
        if (opens && isNumber(next)) run.push(__spreadValues({ sign: "-" }, aside && { aside }));
        else if (lowers) {
          last.sign = "-";
          last.after = true;
        } else if (before === "_" || next === "_") {
          if (run.length || items.length) endPart();
        } else if (["(", "["].includes(before) || next === void 0) {
          if (run.length || items.length) endPart();
          parts.push({ hold: true });
        } else endPart();
        slashed = wasSlashed && opens;
      }
    });
    if (aside) fail("brackets do not match");
    if (run.length || items.length || slashed) endPart();
    for (const part of parts) {
      if (part.hold) continue;
      if (part.items.every((x) => x.hold)) {
        delete part.items;
        part.hold = true;
        continue;
      }
      const only = part.items.length === 1 && !part.items[0].sign && !part.items[0].slash ? part.items[0].n : null;
      if (only === 0 || only === 1) {
        part.mode = only ? "unison" : "solo";
        continue;
      }
      if (part.items.some((x) => x.n === 0)) fail("0 stands alone");
      const numbers = part.items.filter((x) => !x.hold).map((x) => reduce(x.n));
      if (new Set(numbers).size < numbers.length) fail("the same interval twice");
    }
    return { parts };
  }
  var reduce = (n) => n === 1 ? 8 : n > 9 ? n - 7 : n;
  function layout(fig) {
    try {
      return parse(fig).parts;
    } catch (e) {
      return null;
    }
  }
  function stacks(fig) {
    var _a;
    return ((_a = layout(fig)) != null ? _a : []).map(({ items = [], mode }) => mode ? [] : items.filter((x) => !x.hold).map((x) => {
      var _a2;
      return [reduce(x.n), (_a2 = x.sign) != null ? _a2 : x.slash ? "/" : ""];
    }).sort((a, b) => b[0] - a[0]));
  }
  var AUGMENTED = { 2: 3, 3: 5, 4: 6, 5: 8, 6: 10, 7: 12, 8: 13, 9: 3 };
  var DIMINISHED = { 2: 0, 3: 2, 4: 4, 5: 6, 6: 7, 7: 9, 8: 11, 9: 0 };
  function altered(k, { sign, slash }, bass, sig) {
    const letter = mod(bass.letter + k - 1, 7), own = k === 8 ? bass.alter : keyAlter(letter, sig);
    const size = (alter) => mod(NATURAL[letter] - NATURAL[bass.letter], 12) + (k === 8 ? 12 : 0) + alter - bass.alter;
    const raised = size(own) < AUGMENTED[k] ? own + 1 : own, lowered = size(own) > DIMINISHED[k] ? own - 1 : own;
    switch (sign) {
      case "#":
        return own < 0 ? 0 : 1;
      case "b":
        return own > 0 ? 0 : -1;
      case "n":
        return 0;
      case "x":
        return 2;
      case "bb":
        return -2;
      case "+":
        return raised;
      case "-":
        return lowered;
      default:
    }
    if (slash === "up") return raised;
    if (slash) return k === 5 || k === 7 ? own - (size(own) - DIMINISHED[k]) : raised;
    return own;
  }
  function usual(given) {
    const has = (...n) => n.every((k) => given.has(k));
    let rest = [8, 3, 5];
    if (has(7, 4)) rest = [4, 5, 7];
    else if (has(9, 7)) rest = [3, 7, 9];
    else if (has(6, 7)) rest = [3, 6, 7];
    else if (has(9)) rest = [3, 5, 9];
    else if (has(7)) rest = [3, 5, 7];
    else if (has(2)) rest = [2, 4, 6];
    else if (has(4, 3)) rest = [3, 4, 6];
    else if (has(6, 4)) rest = [8, 4, 6];
    else if (has(6, 5)) rest = [3, 5, 6];
    else if (has(6)) rest = [8, 3, 6];
    else if (has(4)) rest = [8, 4, 5];
    return rest;
  }
  var pitchClass = ({ letter, alter }) => mod(NATURAL[letter] + alter, 12);
  var SPELL = { "-1": "b", 0: "n", 1: "#" };
  function voice(marks, bass, sig) {
    const given = new Map(marks.map((m) => [m.k, m]));
    const note = (k, mark = {}) => ({ k, letter: mod(bass.letter + k - 1, 7), alter: altered(k, mark, bass, sig), named: given.has(k), marked: Boolean(mark.sign || mark.slash) });
    let rest = usual(given), whole = false;
    let notes = marks.map((m) => note(m.k, m));
    if (notes.length === 1 && notes[0].k === 4 && notes[0].marked && mod(pitchClass(notes[0]) - pitchClass(bass), 12) === 6) {
      rest = [6, 2];
      whole = true;
    }
    const only = (...n) => marks.length === n.length && n.every((k) => given.has(k)), tritone = () => mod(pitchClass(notes.find((x) => x.k === 4)) - pitchClass(bass), 12) === 6;
    const told = only(9, 4) ? 5 : only(7, 2) ? 4 : only(6, 4) && given.get(4).sign && tritone() ? 2 : null;
    if (told) {
      rest = [told];
      whole = true;
    }
    notes.push(...rest.filter((k) => !given.has(k)).map((k) => note(k)));
    notes = notes.filter((x, i) => notes.findIndex((y) => pitchClass(y) === pitchClass(x)) === i);
    for (const k of [8, 5, 3, 6]) if (notes.filter((x) => x.named).length > 3) notes = notes.filter((x) => x.k !== k || x.marked || !x.named);
    if (notes.filter((x) => x.named).length > 3) fail("more notes than the hand takes");
    notes = notes.slice(0, 3);
    for (const k of [8, 5, 6, 3]) {
      const more = note(k);
      if (notes.length < 3 && !given.has(k) && !notes.some((x) => pitchClass(x) === pitchClass(more))) {
        notes.push(more);
        whole = true;
      }
    }
    if (notes.length < 3) fail("fewer notes than the hand needs");
    return { notes, whole };
  }
  function names(note, bass) {
    const pc = pitchClass(note), near = [2, 3, 4, 5, 6, 7, 8].sort((a, b) => Math.abs(a - note.k) - Math.abs(b - note.k));
    return [note, ...near.filter((k) => k !== note.k).map((k) => {
      var _a;
      const letter = mod(bass.letter + k - 1, 7);
      return __spreadProps(__spreadValues({}, note), { k, letter, alter: (_a = [-1, 0, 1].find((a) => pitchClass({ letter, alter: a }) === pc)) != null ? _a : 9 });
    })].filter((x) => Math.abs(x.alter) < 2);
  }
  function respell([first, ...rest], bass, taken = []) {
    if (!first) return [];
    for (const x of names(first, bass)) {
      if (taken.includes(x.k)) continue;
      const others = respell(rest, bass, [...taken, x.k]);
      if (others) return [x, ...others];
    }
    return null;
  }
  function forHand({ notes, whole }, bass, sig) {
    var _a;
    const doubled = notes.some((x) => Math.abs(x.alter) > 1);
    const plain = doubled ? (_a = respell(notes, bass)) != null ? _a : fail("no plainer spelling") : notes;
    return plain.filter((x) => x.named || whole || doubled).map((x) => {
      const own = x.k === 8 ? bass.alter : keyAlter(x.letter, sig);
      return (x.marked || x.alter !== own ? SPELL[x.alter] : "") + x.k;
    }).join("") || "_";
  }
  function realize(notes, sig) {
    let harmony = null, direction = null;
    return notes.map((bass) => {
      if (bass.rest) return null;
      const plain = () => {
        const v = voice([], bass, sig);
        return __spreadProps(__spreadValues({ mode: "chord" }, v), { text: "_" });
      };
      const silent = (mode) => ({ mode, notes: mode === "unison" ? [{ k: 8, letter: bass.letter, alter: bass.alter }] : [], text: "_" });
      let read2;
      try {
        read2 = parse(bass.fig || "");
      } catch (e) {
        harmony = null;
        return { error: e.message };
      }
      if (!read2.parts.length) {
        const only = direction ? silent(direction) : plain();
        harmony = only;
        return [only];
      }
      direction = null;
      let before = null;
      try {
        return read2.parts.map((part, i) => {
          var _a;
          let now, marks = null;
          if (part.mode) {
            now = silent(part.mode);
            if (part.word) direction = part.mode;
          } else if (part.hold) {
            if (!harmony) now = plain();
            else if (harmony.mode !== "chord") {
              now = silent(harmony.mode);
              if (i === 0 && read2.parts.length === 1) direction = (_a = harmony.lasting) != null ? _a : null;
            } else if (before) {
              now = harmony;
              marks = before;
            } else {
              const kept = harmony.notes.map((x) => {
                const k = mod(x.letter - bass.letter, 7) + 1;
                return { k: k === 1 ? 8 : k, letter: x.letter, alter: x.alter, named: true };
              });
              now = { mode: "chord", notes: kept, held: true, text: forHand({ notes: kept, whole: true }, bass, sig) };
            }
          } else {
            marks = part.items.map((x, row) => {
              var _a2;
              return x.hold ? (_a2 = (before != null ? before : [])[row]) != null ? _a2 : fail("nothing to hold") : { k: reduce(x.n), sign: x.sign, slash: x.slash };
            });
            if (before && marks.length < before.length) {
              const near = (a, b) => Math.abs(a.k - b.k) <= 1, stays = before.filter((b) => [7, 9].includes(b.k) && !marks.some((m) => near(m, b)));
              const others = before.filter((b) => !stays.includes(b));
              if (marks.every((m) => others.some((b) => near(m, b)))) marks = [...stays, ...marks];
            }
            const v = voice(marks, bass, sig);
            now = __spreadProps(__spreadValues({ mode: "chord" }, v), { text: forHand(v, bass, sig), light: part.items.every((x) => x.hold || x.arc || x.aside === "(") });
          }
          if (part.word) now.lasting = part.mode;
          before = marks;
          harmony = now;
          return now;
        });
      } catch (e) {
        harmony = null;
        return { error: e.message };
      }
    });
  }

  // public/labs/continuonet/music.js
  var LETTERS = "CDEFGAB";
  var NATURAL2 = [0, 2, 4, 5, 7, 9, 11];
  var SIGN = { "-1": "b", 0: "", 1: "#" };
  var repeats = (piece) => piece.passes !== 1;
  var KEYS = ["C", "G", "D", "A", "E", "F", "Bb", "Eb", "Am", "Em", "Bm", "F#m", "Dm", "Gm", "Cm", "Fm"];
  var METERS = ["4/4", "2/2", "2/4", "3/4", "3/2", "3/8", "6/8", "6/4", "12/8"];
  function signature(key) {
    const [, letter, sign, minor] = key.match(/^([A-G])([#b]?)(m?)$/);
    return [0, 2, 4, -1, 1, 3, 5][LETTERS.indexOf(letter)] + (sign === "#" ? 7 : sign === "b" ? -7 : 0) - (minor ? 3 : 0);
  }
  var barLength = (meter) => {
    const [n, d] = meter.split("/").map(Number);
    return n * 4 / d;
  };
  var restOf = (dur) => ({ rest: true, step: 22, acc: null, dur, fig: "" });
  var alterOf = (note, sig) => {
    var _a;
    return (_a = note.acc) != null ? _a : keyAlter(note.step % 7, sig);
  };
  var midiOf = (note, sig) => NATURAL2[note.step % 7] + 12 * (Math.floor(note.step / 7) + 1) + alterOf(note, sig);
  var inRange = (note, sig) => {
    const m = midiOf(note, sig);
    return m >= 35 && m <= 64;
  };
  var nameOf = (note, sig) => LETTERS[note.step % 7] + SIGN[alterOf(note, sig)] + Math.floor(note.step / 7);
  var token = (note, sig) => (note.rest ? "r" : nameOf(note, sig) + (note.fig ? ":" + note.fig : "")) + "*" + note.dur;
  function write(piece) {
    const sig = signature(piece.key), bar = barLength(piece.meter);
    const final = piece.finish && repeats(piece) && piece.notes.length > 1;
    const body = final ? piece.notes.slice(0, -1) : piece.notes;
    let t = 0, text = "";
    body.forEach((note, i) => {
      if (i) text += Math.abs(t / bar - Math.round(t / bar)) < 1e-9 ? " | " : " ";
      text += token(note, sig);
      t += note.dur;
    });
    return { text, finish: final ? token(piece.notes.at(-1), sig) : null };
  }
  var read = (notes, sig) => realize(notes.map((n) => n.rest ? n : { letter: n.step % 7, alter: alterOf(n, sig), fig: n.fig }), sig);
  function forPlayer(piece) {
    const silent = [], hands = [], light = [], all = read(piece.notes, signature(piece.key));
    let held, last, slot = 0;
    const notes = piece.notes.map((note, i) => {
      if (note.rest) {
        silent.push(i);
        slot += 1;
        return __spreadProps(__spreadValues({}, held), { dur: note.dur, fig: last });
      }
      held = note;
      const parts = all[i];
      if (parts.error) {
        slot += 1;
        last = "";
        return __spreadProps(__spreadValues({}, note), { fig: "?" });
      }
      parts.forEach(({ mode, light: easy }, k) => {
        if (mode !== "chord") hands.push([i, k / parts.length, (k + 1) / parts.length, mode]);
        if (easy) light.push(slot + k);
      });
      slot += parts.length;
      last = parts.at(-1).text === "_" ? "" : parts.at(-1).text;
      return __spreadProps(__spreadValues({}, note), { fig: parts.length === 1 ? last : parts.map((p) => p.text).join("-") });
    });
    return __spreadProps(__spreadValues({}, write(__spreadProps(__spreadValues({}, piece), { notes }))), { silent, hands, light });
  }
  function parse2(text, key) {
    const sig = signature(key);
    return text.replace(/\|/g, " ").split(/\s+/).filter(Boolean).map((word) => {
      const r = word.match(/^r\*([\d.]+)$/), whole = (d, most) => d >= 0.25 && d <= most && Number.isInteger(d * 4);
      if (r && whole(Number(r[1]), 64)) return restOf(Number(r[1]));
      const m = word.match(/^([A-G])([#b]?)([1-5])(?::([^*]+))?\*([\d.]+)$/);
      if (!m || !whole(Number(m[5]), 16)) throw new Error("Cannot read " + word);
      const letter = LETTERS.indexOf(m[1]), alter = m[2] === "#" ? 1 : m[2] ? -1 : 0;
      const note = { step: letter + 7 * Number(m[3]), acc: alter === keyAlter(letter, sig) ? null : alter, dur: Number(m[5]), fig: clean(m[4] || "") };
      if (!inRange(note, sig)) throw new Error("Out of range " + word);
      return note;
    });
  }

  // public/labs/continuonet/character.js
  var GENRES = {
    air: { names: ["air", "aria", "tono"], florid: 0.5, tempo: { "4/4": [54, 68], "3/4": [60, 76], "2/4": [50, 64], "2/2": [66, 84], "3/2": [84, 104], "3/8": [58, 74], "6/8": [64, 82], "6/4": [76, 96], "12/8": [56, 72] } },
    allemande: { names: ["allemande", "allemanda", "alemana"], florid: 0.75, tempo: { "4/4": [50, 62], "2/2": [64, 78] } },
    bourree: { byHand: true, names: ["bourrée", "borea", "borea"], florid: 0.25, tempo: { "2/2": [112, 130], "4/4": [112, 130], "2/4": [60, 72] } },
    canarie: { byHand: true, names: ["canarie", "canario", "canario"], florid: 0.25, tempo: { "3/4": [108, 126], "3/8": [86, 102], "6/8": [86, 102] } },
    chaconne: { names: ["chaconne", "ciaccona", "chacona"], florid: 0.75, tempo: { "3/4": [80, 98], "3/2": [120, 144], "4/4": [46, 58] } },
    courante: { names: ["courante", "corrente", "corriente"], florid: 0.5, tempo: { "3/2": [96, 116], "3/4": [90, 108] } },
    folia: { names: ["folie", "follia", "folía"], florid: 0.75, tempo: { "3/4": [58, 72], "3/2": [92, 112] } },
    gaillarde: { byHand: true, names: ["gaillarde", "gagliarda", "gallarda"], florid: 0.5, tempo: { "3/2": [104, 126], "3/4": [72, 90] } },
    gavotte: { names: ["gavotte", "gavotta", "gavota"], florid: 0.25, tempo: { "2/2": [84, 102], "4/4": [84, 102], "2/4": [54, 66] } },
    gigue: { names: ["gigue", "giga", "giga"], florid: 0.25, tempo: { "6/8": [82, 100], "6/4": [116, 138], "12/8": [82, 100], "4/4": [88, 106] } },
    loure: { byHand: true, names: ["loure", "loure", "loure"], florid: 0.75, tempo: { "6/4": [62, 78] } },
    marche: { byHand: true, names: ["marche", "marcia", "marcha"], florid: 0.25, tempo: { "2/2": [84, 100], "4/4": [72, 88] } },
    menuet: { names: ["menuet", "minuetto", "minueto"], florid: 0.25, tempo: { "3/4": [90, 108] } },
    passacaille: { names: ["passacaille", "passacaglia", "pasacalle"], florid: 0.75, tempo: { "3/4": [60, 74], "3/2": [84, 102] } },
    passepied: { names: ["passepied", "passepied", "paspié"], florid: 0.25, tempo: { "3/8": [62, 76] } },
    pavane: { byHand: true, names: ["pavane", "pavana", "pavana"], florid: 0.5, tempo: { "2/2": [54, 68], "4/4": [54, 68] } },
    rigaudon: { byHand: true, names: ["rigaudon", "rigaudon", "rigodón"], florid: 0.25, tempo: { "2/2": [112, 130], "4/4": [112, 130], "2/4": [60, 72] } },
    sarabande: { names: ["sarabande", "sarabanda", "zarabanda"], florid: 0.75, tempo: { "3/4": [46, 58], "3/2": [70, 86] } },
    sicilienne: { byHand: true, names: ["sicilienne", "siciliana", "siciliana"], florid: 0.5, tempo: { "12/8": [44, 54], "6/8": [44, 54] } },
    toccata: { names: ["toccata", "toccata", "tiento"], florid: 1, tempo: { "4/4": [46, 60], "2/2": [54, 70] } }
  };
  var REGIONS = {
    french: { label: "French", school: "couperin", timing: "auto", names: 0 },
    italian: { label: "Italian (around 1600)", school: "diruta", timing: "micro", names: 1 },
    spanish: { label: "Spanish (1500s)", school: "santamaria", timing: "micro", names: 2 },
    mixed: { label: "Mixed", school: "continuo", timing: "auto", names: 0 }
  };
  var genreName = (genre, region) => GENRES[genre].names[REGIONS[region].names];
  function draw(seed, question) {
    let h = seed ^ 2654435769;
    for (const c of question) h = Math.imul(h ^ c.charCodeAt(0), 1540483477) ^ h >>> 13;
    h = Math.imul(h ^ h >>> 15, 739982445);
    h = Math.imul(h ^ h >>> 12, 695872825);
    return ((h ^ h >>> 15) >>> 0) / 2 ** 32;
  }
  function choose(scores, seed, question) {
    const noisy = Object.entries(scores).map(([k, v]) => [k, v - 0.45 * Math.log(-Math.log(1e-3 + 0.998 * draw(seed, question + k)))]);
    return noisy.sort((a, b) => b[1] - a[1])[0][0];
  }
  function hear(piece) {
    const sig = signature(piece.key), minor = piece.key.endsWith("m"), bar = barLength(piece.meter);
    const tonic = ((7 * sig + (minor ? 9 : 0)) % 12 + 12) % 12;
    const repeated = repeats(piece);
    const body = (repeated && piece.finish && piece.notes.length > 1 ? piece.notes.slice(0, -1) : piece.notes).reduce(
      (all, n) => n.rest && all.length ? [...all.slice(0, -1), __spreadProps(__spreadValues({}, all.at(-1)), { dur: all.at(-1).dur + n.dur })] : [...all, n],
      []
    );
    const length = body.reduce((sum, n) => sum + n.dur, 0), figures = body.flatMap((n) => stacks(n.fig));
    let t = 0;
    let first = 0, second = 0;
    const strong = [];
    for (const n of body) {
      const beat = 3 * (t / bar - Math.floor(t / bar + 1e-9)), long = Math.abs(3 * n.dur / bar - 2) < 1e-9;
      if (Math.abs(beat) < 1e-9) {
        strong.push((midiOf(n, sig) - tonic + 120) % 12);
        if (long) first += 1;
      }
      if (Math.abs(beat - 1) < 1e-9 && long) second += 1;
      t += n.dur;
    }
    const degrees = body.map((n) => (midiOf(n, sig) - tonic + 120) % 12);
    const starts = (line, ...patterns) => patterns.some((p) => p.every((d, i) => line[i] === d));
    const falls = [[0, 10, 8, 7], [0, 11, 10, 9], [0, 11, 9, 7], [0, 10, 9, 7]];
    return {
      minor,
      repeated,
      first,
      second,
      bars: length / bar,
      mean: length / Math.max(1, body.length),
      shortest: Math.min(4, ...body.map((n) => n.dur / Math.max(1, stacks(n.fig).length))),
      ground: repeated && length / bar <= 8.01,
      fall: starts(strong, ...falls) || starts(degrees, ...falls),
      folia: starts(strong, [0, 7, 0, 10, 3], [0, 7, 0, 10, 3, 10]) || starts(degrees, [0, 7, 0, 10, 3]),
      dissonant: figures.filter((s) => s.some(([n]) => [2, 7, 9].includes(n))).length / Math.max(1, body.length),
      raised: figures.filter((s) => s.length === 1 && s[0][0] === 3 && s[0][1]).length / Math.max(1, body.length),
      chromatic: body.filter((n) => n.acc !== null && alterOf(n, sig)).length / Math.max(1, body.length)
    };
  }
  function guessGenre(piece, h) {
    const triple = ["3/4", "3/2", "3/8"].includes(piece.meter), scores = {};
    for (const [id, g] of Object.entries(GENRES)) if (g.tempo[piece.meter] && !g.byHand) scores[id] = 0;
    const add = (id, v) => {
      if (id in scores) scores[id] += v;
    };
    add("air", 0.4);
    if (triple) {
      add("chaconne", h.ground ? h.minor ? 0.8 : 2.6 : -1.5);
      add("passacaille", h.ground ? h.minor ? 2.6 : 0.8 : -1.5);
      if (h.fall) {
        add("passacaille", h.minor ? 1.6 : 0.6);
        add("chaconne", h.minor ? 0.2 : 1.6);
      }
      add("passepied", 2);
      add("folia", h.folia ? 6 : -4);
      add("sarabande", (h.mean >= 1.4 ? 1.2 : 0.2) + (h.second ? 2 : 0));
      add("menuet", (h.mean >= 1.4 ? 0.4 : 1.2) + (h.first > h.second ? 2 : 0));
      add("courante", h.mean < 1.2 || piece.meter === "3/2" ? 1 : -0.4);
    } else {
      add("toccata", h.mean >= 3 ? 3 : h.mean >= 2 ? 0.6 : -1.5);
      if (h.chromatic + h.dissonant > 0.6) add("toccata", 0.8);
      add("allemande", h.mean <= 1.5 ? 1.4 : 0.4);
      add("gavotte", piece.meter === "4/4" ? -0.6 : 1.6);
      add("gigue", piece.meter === "4/4" ? -2 : 3);
    }
    return choose(scores, piece.seed, "genre");
  }
  function guessRegion(piece, h, genre) {
    const scores = { french: 1, italian: 0.6, spanish: -0.4, mixed: 0.4 };
    if (genre === "toccata") scores.italian += 1.6;
    if (genre === "folia") scores.spanish += 1.6;
    if (["menuet", "gavotte", "sarabande", "passacaille"].includes(genre)) scores.french += 1;
    scores.italian += Math.min(1, 3 * h.raised);
    scores.french += Math.min(1, 1.5 * h.dissonant);
    return choose(scores, piece.seed, "region");
  }
  function characterOf(piece) {
    var _a, _b, _c, _d;
    const h = hear(piece), set = piece.set, guess = {};
    guess.genre = guessGenre(piece, h);
    const genre = (_a = set.genre) != null ? _a : guess.genre;
    guess.region = guessRegion(piece, h, genre);
    const region = (_b = set.region) != null ? _b : guess.region, g = GENRES[genre];
    const [low, high] = (_c = g.tempo[piece.meter]) != null ? _c : Object.values(g.tempo)[0];
    guess.bpm = Math.round(Math.max(30, Math.min(low + (high - low) * draw(piece.seed, "tempo"), 60 * h.shortest / 0.17)));
    const bpm = (_d = set.bpm) != null ? _d : guess.bpm;
    const amount = g.florid + (region === "french" ? 0.1 : 0) + (bpm < low * 0.9 ? 0.2 : bpm > high * 1.1 ? -0.2 : 0) + 0.3 * (draw(piece.seed, "florid") - 0.5);
    guess.florid = Math.min(1, Math.max(0.25, Math.round(amount * 4) / 4));
    guess.timing = REGIONS[region].timing;
    guess.closing = region === "italian" && h.minor ? "italian" : "key";
    return __spreadValues(__spreadValues({ guess }, guess), set);
  }

  // public/labs/continuonet/presets.js
  var LULLY = "Notes and figures from Nicolas Sceaux’s edition at Mutopia";
  var WALSH = "Notes and figures read from Walsh’s London print";
  var ADDED = "figures added for this page";
  var PRESETS = {
    "Grounds and stock basses": [
      { name: "Romanesca", by: `Traditional, ${ADDED}.`, k: "Gm", m: "3/2", g: "air", r: "italian", b: "Bb3*6 | F3*6 | G3*6 | D3:#*6 | Bb3*6 | F3*6 | G3*4 D3:#*2 | G3:n*6" },
      { name: "Passamezzo antico", by: `Traditional, ${ADDED}.`, k: "Gm", m: "4/4", g: "pavane", r: "italian", b: "G3*4 | F3*4 | G3*4 | D3:#*4 | Bb3*4 | F3*4 | G3*2 D3:#*2 | G3*4" },
      { name: "Passamezzo moderno", by: "Traditional.", k: "G", m: "4/4", g: "pavane", r: "italian", b: "G3*4 | C3*4 | G3*4 | D3*4 | G3*4 | C3*4 | G3*2 D3*2 | G2*4" },
      { name: "Follia", by: "Corelli, Sonata op. 5 no. 12, 1700. Notes and figures read from Walsh’s London print, page 84.", k: "Dm", m: "3/4", g: "folia", r: "italian", b: "D3*3 | A2:#*3 | D3:5-6*3 | C3*3 | F3*3 | C3*2 C#3:6*1 | D3*1 Bb2:7-6*2 | A2:#*3 | D3*3 | A2:#*3 | D3:5-6*3 | C3*3 | F3*3 | C3*1.5 C#3:6*0.5 D3*1 | G2:75*1 A2:54-#*2 | D3*3" },
      { name: "Bergamasca", by: "Traditional.", k: "G", m: "2/2", g: "gavotte", r: "italian", b: "G3*2 C3*2 | D3*2 G2*2", f: "G2*4" },
      { name: "Descending tetrachord", by: `Traditional, ${ADDED}.`, k: "Am", m: "3/4", g: "passacaille", b: "A3*3 | G3:6*3 | F3:6*3 | E3:#*3", f: "A2*3" },
      { name: "Chromatic lament", by: `Traditional, ${ADDED}.`, k: "Dm", m: "3/2", g: "passacaille", b: "D3*6 | C#3:6*6 | C3:6*6 | B2:6*6 | Bb2:6*6 | A2:4-#*6", f: "D3*6" },
      { name: "An Italian Ground", by: `From Walsh’s Division Flute, London, 1708, ${ADDED}.`, k: "Dm", m: "3/4", g: "chaconne", b: "D3*3 | G2*3 | C3*3 | F2*3 | Bb2*3 | G2*3 | A2:#*3 | D2*3" }
    ],
    Dances: [
      { name: "Allemanda", by: `Corelli, Sonata op. 4 no. 5, 1694, the opening four bars. ${WALSH}.`, k: "Am", m: "4/4", g: "allemande", r: "italian", b: "A3*0.5 C4*0.5 B3*0.5 A3*0.5 G#3:6*0.5 F#3*0.5 G#3*0.5 E3*0.5 | A3*0.5 A2*0.5 C3*0.5 A2*0.5 D3:65*0.5 B2*0.5 E3:#*0.5 E2*0.5 | A2*0.5 C3*0.5 E3:6*0.5 C3*0.5 F3:65*0.5 D3*0.5 G3:3*0.5 G2*0.5 | C3*0.5 D3*0.5 E3*0.5 C3*0.5 F3:65*0.5 D3*0.5 G3:3*0.5 G2*0.5", f: "C3*4" },
      { name: "Bourrée", by: `Lully, Phaéton, 1683. ${LULLY}.`, k: "C", m: "2/2", g: "bourree", r: "french", b: "C4*1 B3*1 C4*1 F3*1 | G3*2 E3*2 | A3*1 F3*1 G3*1 G2*1 | C3*3 C3*1 | G2*1 A2:#6*1 B2*1 C3*1 | D3:#*1 B2*1 E3*1 C3*1 | D3:7#3*1 G2*1 D2:7#3*2 | G2*3 C4*1", f: "C3*4" },
      { name: "Canarie", by: `Lully, Le Bourgeois gentilhomme, 1670, ${ADDED}.`, k: "Gm", m: "3/4", g: "canarie", r: "french", b: "G3*2 F3:6*1 | Eb3*1.5 F3*0.5 G3*1 | C3*1 D3:#*2 | G2*3 | A2:6*1 F2*2 | Bb2*1 G2*2 | C3*1 A2:6*2 | D3:#*3", f: "G2*3" },
      { name: "Corrente", by: `Corelli, Sonata op. 4 no. 5, 1694. ${WALSH}.`, k: "Am", m: "3/4", g: "courante", r: "italian", b: "A3*3 | G3:6*1 F3:6*2 | E3:#*3 | A3*3 | A3:7*1 B3:5*2 | C4*2 B3:6*1 | A3:6*2 G3:6*1 | F3:5-64*2 E3:6*1 | F3*1 G3:4*1 G2:3*1 | C3*3" },
      { name: "Gaillarde", by: `Lully, LWV 8, ${ADDED}.`, k: "Gm", m: "3/2", g: "gaillarde", r: "french", b: "G2*4 C3*2 | D3:#*6 | G3*2 C3*2 D3:#*2 | G2*6 | Bb2*6 | Eb3*6 | F3*6 | Bb2*6", f: "G2*6" },
      { name: "Gavotta", by: `Corelli, Sonata op. 4 no. 5, 1694. ${WALSH}.`, k: "Am", m: "2/2", g: "gavotte", r: "italian", b: "A2*2 C4*1 G3*1 | C3:5-6*2 D3*1 E3:#*1 | F3:7-6*2 E3:#*2 | r*2 A3*1 E3:#*1", f: "A2*4" },
      { name: "Giga", by: `Corelli, Sonata op. 4 no. 7, 1694. ${WALSH}.`, k: "F", m: "4/4", g: "gigue", r: "italian", b: "F3*2 Bb2*1 F3*1 | D3:6*1 E3:5*1 F3*2 | E3:6*2 D3:7*1 G3:7n3*1 | C3*2 D3:6*1 E3:5*1 | F3*2 G3:b6*1 A3:5*1 | Bb3:5-6*2 C4:7*1 D4:5*1 | Bb3:65*1 C4:3*1 F3*2 | E3:6*2 F3*2 | B2:6*2 C3*1 E3:6*1 | F3:5-6*2 G3:7n3*1 A3:5*1 | F3:65*1 G3:n*1 C3*2", f: "F2*4" },
      { name: "Loure", by: "Bass and figures written for this page.", k: "G", m: "6/4", g: "loure", r: "french", b: "G2*1.5 A2:6*0.5 B2:6*1 C3*2 A2:6*1 | D3*1.5 C3:42*0.5 B2:6*1 C3*1 D3:4-3*2 | G3*2 F#3:6*1 E3*2 C#3:65*1 | D3*2 G2*1 D2*3", f: "G2*6" },
      { name: "Marche", by: `Lully, Phaéton, 1683. ${LULLY}.`, k: "D", m: "2/2", g: "marche", r: "french", b: "D4*2 C#4:65*2 | D4*2 G3:65*2 | A3*2 A3*1.5 G3*0.5 | F#3:6*3 F#3:6*1 | G3*1.5 G3*0.5 G3:42*1.5 F#3:6*0.5 | E3*1.5 D3*0.5 C#3:65*2 | D3*1.5 C#3*0.5 B2:#6*1.5 A2*0.5 | E3:#*1.5 F#3*0.5 G#3:65*2 | A3*2 D3:65*2 | E3:#*2 A2*2", f: "D3*4" },
      { name: "Menuet", by: `Lully, Le Bourgeois gentilhomme, 1670, ${ADDED}.`, k: "C", m: "3/4", g: "menuet", r: "french", b: "C4*1.5 B3:6*0.5 C4*1 | F3*1 C3*2 | G3*2 A3:6*1 | B3:6*2 C4*1 | A3*1.5 B3:6*0.5 C4*1 | F3*1 C3*2 | B2:6*2 C3*1 | G2*3", f: "C3*3" },
      { name: "Passepied", by: `Rameau, Les Fêtes de Ramire, 1745, ${ADDED}.`, k: "D", m: "3/8", g: "passepied", r: "french", b: "D4*0.5 C#4:6*0.5 B3*0.5 | A3*0.5 G3:6*0.5 F#3:6*0.5 | F#3:6*0.5 E3:6*0.5 D3*0.5 | A3*1 D4*0.5 | D4*0.5 C#4:6*0.5 B3*0.5 | A3*0.5 G3:6*0.5 F#3:6*0.5 | G3*0.5 A3*1 | D3*1 D4*0.5", f: "D3*1.5" },
      { name: "Pavane", by: "Bass and figures written for this page.", k: "Gm", m: "2/2", g: "pavane", b: "G2*2 G3*1 F3:6*1 | Eb3*2 D3:#*2 | G3*2 C3*1 D3:#*1 | G2*4 | Bb2*2 Bb3*1 A3:6*1 | G3*2 F3*2 | Eb3*1 C3*1 D3:4-#*2 | G2*4" },
      { name: "Rigaudon", by: `Charpentier, David et Jonathas, 1688, ${ADDED}.`, k: "D", m: "2/2", g: "rigaudon", r: "french", b: "D3*3 D3*1 | G3*1 F#3:6*1 E3:65*1 A3*1 | D3*3 D4*1 | C#4:6*1 D4*1 G3*1 A3*1", f: "D3*4" },
      { name: "Sarabanda", by: `Corelli, Sonata op. 4 no. 3, 1694. ${WALSH}.`, k: "A", m: "3/2", g: "sarabande", r: "italian", b: "G#3:6*1 F#3*1 G#3*1 E3*1 A3*1 A2*1 | E3*1 D#3*1 E3*1 F#3*1 G#3*1 E3*1 | F#3:7*1 G#3*1 F#3:#6*1 E3*1 D#3*1 B2*1 | E3:9*1 D#3*1 E3*1 F#3*1 G#3*1 E3*1 | A3:9*1 G#3*1 A3:8*1 B3*1 C#4*1 A3*1 | B3:7#3*1 C#4*1 B3*1 A3*1 G#3:6*1 E3*1 | A3:65*1 F#3*1 B3:4*2 B2:#*2 | E3*4 A3*2", f: "A2*6" },
      { name: "Siciliana", by: `Handel, Recorder Sonata in F, HWV 369, ${ADDED}.`, k: "Dm", m: "12/8", g: "sicilienne", r: "italian", b: "D3*1 E3:6*0.5 F3:6*1 G3:6*0.5 A3:#*1 A2:#*0.5 A3:#*1 G3:42*0.5 | F3:6*1 G3:6*0.5 A3:6*1 Bb3*0.5 C4*1 C3*0.5 C4*1 F3*0.5 | Bb3*1 A3:6*0.5 Bb3*1 G3:6*0.5 A3:6*1 G3:6*0.5 F3:6*1 E3:6*0.5 | D3*1 Bb3:6*0.5 A3:#*1 A2:#*0.5 D3*3" }
    ],
    "Chaconnes and passacailles": [
      { name: "Lully, Passacaille from Armide", by: `Paris, 1686. ${LULLY}, without the bass’s drop of an octave at each cadence.`, k: "Gm", m: "3/4", g: "passacaille", r: "french", b: "G3*3 | F3:5-6*3 | Eb3:7-6*3 | D3:64-#*3 | G2*1 G3*2 | F3:5-6*3 | Eb3:7-6*3 | D3:64-#*3", f: "G2*3" },
      { name: "Lully, Chaconne from Phaéton", by: `Paris, 1683. ${LULLY}.`, k: "G", m: "3/4", g: "chaconne", r: "french", b: "G2*1 G3*2 | D3*2 D3*1 | E3:5-6*2 C3*1 | D3:7*1 D2:7*2 | G2*1 G3*2 | D3*2 D3*1 | E3:5-6*2 C3*1 | D3:64*1 D2*2", f: "G2*3" },
      { name: "Lully, Chaconne from Le Bourgeois gentilhomme", by: `Paris, 1670, ${ADDED}.`, k: "G", m: "3/4", g: "chaconne", r: "french", b: "G2*1 G3*2 | F#3:6*3 | E3*2 C3*1 | D3*1 D2*2 | G2*1 G3*2 | F#3:6*2 D3*1 | E3*3 | C3*1 D3*1 D2*1", f: "G2*3" },
      { name: "Monteverdi, Ciaccona from Zefiro torna", by: "Venice, 1632, read from the print, which has almost no figures.", k: "G", m: "3/2", g: "chaconne", r: "italian", b: "G2*2 G2*4 | G2*2 D3*4 | E3*2 B2*4 | C3*2 D3*4", f: "G2*6" },
      { name: "Marini, Passacalio", by: `Venice, 1655, notes read from the print, ${ADDED}.`, k: "Gm", m: "3/2", g: "passacaille", r: "italian", b: "F3:6*2 D3*4 | Eb3*2 C3*4 | C#3:6*2 D3:#*4 | G2*4 G3*2", f: "G2*6" },
      { name: "Pachelbel, Canon in D", by: "The bass has no figures.", k: "D", m: "4/4", g: "chaconne", b: "D3*1 A2*1 B2*1 F#2*1 | G2*1 D2*1 G2*1 A2*1", f: "D3*4" },
      { name: "Bach, Passacaglia in C minor", by: `BWV 582, ${ADDED}.`, k: "Cm", m: "3/4", g: "passacaille", b: "C2*2 C3*1 | G3:n*2 Eb3*1 | F3*2 G3:n*1 | Ab3*2 F3*1 | G3:n*2 D3:6*1 | Eb3*2 B2:6*1 | C3*2 F2*1 | G2:4-n*3", f: "C2*3" },
      { name: "Bach, Ciaccona in D minor", by: "BWV 1004, the opening, an octave down. Figures taken from the violin’s chords.", k: "Dm", m: "3/4", g: "chaconne", q: 60, b: "D3*1 D3*2 | D3:42*1 C#3:65*2 | D3*1 Bb2*2 | G2*1 A2:64*1 C#3:6*1", f: "D3*3" }
    ],
    Toccatas: [
      { name: "Bach, Toccata in D minor", by: "BWV 565, bars 1 to 12 reduced to their bass. Figures taken from the organ’s chords.", k: "Dm", m: "4/4", n: 1, g: "toccata", b: "D3*4 | D2:#742*2 D2:#*2 | E4*1 D4*1 C4*1 Bb3*1 | A3*1 G3*1 F3*1 E3*1 | D3*1 C#3*1 D2:#742*2 | D2*4" },
      { name: "Muffat, Toccata prima", by: "Salzburg, 1690, the opening over its held pedal. Figures taken from the organ’s chords.", k: "Dm", m: "4/4", n: 1, g: "toccata", b: "D2*4 | D2:5-6*4 | D2:5-64*4 | D2:4-#*2 D2:n6*1 D2:#742*1 | D2:#*4" },
      { name: "Durezze e ligature", by: "Bass and figures written for this page, after the slow Italian toccatas of held dissonances.", k: "Dm", m: "2/2", n: 1, g: "toccata", r: "italian", b: "D3*4 | G3:7-6*4 | F3:7-6*4 | E3:7-6*4 | D3:4-#*4 | G2*4 | C3:4-3*4 | F2*4 | Bb2:7-6*4 | A2:4-#*4 | D3:n6*4 | A2:4-#*4 | D2:#*4" }
    ]
  };

  // cli-server/continuonet/entry.mjs
  var ALL = Object.values(PRESETS).flat();
  var keys = KEYS;
  var meters = METERS;
  var presets = () => JSON.stringify(ALL.map(({ name, by, k, m }) => ({ name, by, key: k, meter: m })));
  function spellOut(text, key) {
    const sig = signature(key);
    let near = 48;
    return text.replace(/\|/g, " ").split(/\s+/).filter(Boolean).map((word) => {
      var _a;
      if (/^r(\*[\d.]+)?$/i.test(word)) return "r*" + ((_a = word.split("*")[1]) != null ? _a : 1);
      const m = word.match(/^([A-Ga-g])([#b]?)([1-5]?)(?::([^*]+))?(?:\*([\d.]+))?$/);
      if (!m) throw new Error(`Can’t read “${word.slice(0, 24)}”. Write a note like G2, or G2:6 with a figure.`);
      const spelled = (octave) => {
        var _a2;
        return `${m[1].toUpperCase()}${m[2]}${octave}${m[4] ? ":" + m[4] : ""}*${(_a2 = m[5]) != null ? _a2 : 1}`;
      };
      const found = (m[3] ? [m[3]] : [1, 2, 3, 4]).flatMap((octave) => {
        try {
          const [note] = parse2(spelled(octave), key);
          return [[Math.abs(midiOf(note, sig) - near), octave, midiOf(note, sig)]];
        } catch (error) {
          if (m[3]) throw new Error(/^Out/.test(error.message) ? `“${word}” is outside the bass, which runs from B1 to E4.` : `Can’t read “${word.slice(0, 24)}”.`);
          return [];
        }
      }).sort((a, b) => a[0] - b[0])[0];
      if (!found) throw new Error(`Can’t read “${word.slice(0, 24)}”. A length is a number of quarter notes, such as G2*2.`);
      near = found[2];
      return spelled(found[1]);
    }).join(" ");
  }
  function plan(request) {
    var _a, _b, _c;
    const { preset, text, instrument, seed, most } = JSON.parse(request);
    let { key, meter, rounds } = JSON.parse(request);
    const from = preset && ALL.find((p) => p.name.toLowerCase() === preset.toLowerCase());
    if (preset && !from) throw new Error(`There is no bass called “${preset.slice(0, 40)}”.`);
    if (from) {
      key = from.k;
      meter = from.m;
      rounds = (_a = from.n) != null ? _a : rounds;
    }
    if (!KEYS.includes(key)) throw new Error(`The keys are ${KEYS.join(", ")}.`);
    if (!METERS.includes(meter)) throw new Error(`The meters are ${METERS.join(", ")}.`);
    const notes = parse2(from ? from.b : spellOut(text != null ? text : "", key), key);
    if (!notes.length) throw new Error("Write at least one bass note.");
    if (notes[0].rest) throw new Error("Begin with a note, not a rest.");
    if (notes.length > 96) throw new Error("That is more than 96 bass notes. Try a shorter bass here, or the web page.");
    const set = {};
    if (from == null ? void 0 : from.g) set.genre = from.g;
    if (from == null ? void 0 : from.r) set.region = from.r;
    if (from == null ? void 0 : from.q) set.bpm = from.q;
    const last = (from == null ? void 0 : from.f) ? parse2(from.f, key) : [];
    const make = (passes) => ({ key, meter, passes, finish: last.length > 0 && passes > 1, notes: passes > 1 ? [...notes, ...last] : notes, seed, instrument, set, ornaments: true });
    const { bpm } = characterOf(make(rounds)), round = notes.reduce((sum, n) => sum + n.dur, 0) * 60 / bpm;
    rounds = Math.max(1, Math.min(rounds, Math.floor(most / round)));
    const piece = make(rounds), character = characterOf(piece), sig = signature(key), [top, bottom] = meter.split("/").map(Number);
    const { text: bass, finish, silent, hands, light } = forPlayer(piece);
    const config = {
      text: bass,
      key,
      meter: bottom === 4 && top < 5 ? top : meter,
      passes: rounds,
      seed,
      tries: 4,
      silent,
      instrument,
      bpm: character.bpm,
      timing: character.timing,
      closing: character.closing,
      school: REGIONS[character.region].school,
      florid: character.florid
    };
    if (finish) config.finish = finish;
    if (hands.length) config.hands = hands;
    if (light.length) config.light = light;
    return JSON.stringify({
      config,
      rounds,
      key,
      meter,
      bpm: character.bpm,
      count: notes.length,
      name: (_b = from == null ? void 0 : from.name) != null ? _b : "",
      by: (_c = from == null ? void 0 : from.by) != null ? _c : "",
      genre: genreName(character.genre, character.region),
      region: REGIONS[character.region].label,
      labels: piece.notes.map((n) => n.rest ? { name: "rest", fig: "" } : { name: nameOf(n, sig), fig: n.fig })
    });
  }
  return __toCommonJS(entry_exports);
})();
