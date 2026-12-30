// Practice plan upload (David, Dec 2026): reads a plan written anywhere else (Word, PDF, Excel/CSV,
// Google Docs downloaded or copied, plain text, or the builder's own JSON) and turns it into the
// Practice Plan Builder's format: { date, startTime, timeRange, objective, news, defTerms, offTerms,
// activities: [{ duration, activity, notes }] }. Rules only (no AI service). The coach checks the
// result in a preview before it fills the builder.
// window.GriffinPlanImport in the page; require() in Node for tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GriffinPlanImport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- Libraries for file types, loaded only when needed (cdnjs, pinned versions) ----
  const LIBS = {
    pdf: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    pdfWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    docx: 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js',
    xlsx: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
  };
  const loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise((ok, bad) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => { delete loaded[src]; bad(new Error('Could not load the reader for this file type (check the internet connection).')); };
      document.head.appendChild(s);
    });
    return loaded[src];
  }

  const clean = s => String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();

  // ---- Files → rows (each row = list of cells) ----
  async function readFile(file) {
    const name = (file.name || '').toLowerCase();
    const ext = (name.match(/\.([a-z0-9]+)$/) || [])[1] || '';
    if (ext === 'json') return { json: JSON.parse(await file.text()) };
    if (['txt', 'md', 'text', 'rtf'].includes(ext) || /^text\//.test(file.type || '')) return { rows: textToRows(await file.text()) };
    if (['csv', 'tsv', 'xlsx', 'xls', 'xlsm', 'ods', 'numbers'].includes(ext)) {
      await loadScript(LIBS.xlsx);
      const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
      // First sheet that has something in it.
      for (const sn of wb.SheetNames) {
        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: '' })
          .map(r => r.map(clean)).filter(r => r.some(Boolean));
        if (rows.length) return { rows };
      }
      return { rows: [] };
    }
    if (ext === 'docx') {
      await loadScript(LIBS.docx);
      const res = await window.mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
      return { rows: htmlToRows(res.value) };
    }
    if (ext === 'pdf') {
      await loadScript(LIBS.pdf);
      const lib = window.pdfjsLib;
      lib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
      const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
      const rows = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        rows.push(...pdfItemsToRows(tc.items, i));
      }
      if (!rows.length) throw new Error('This PDF has no text in it (it may be a scan or a photo). Export it from Word or Google Docs as a PDF, or paste the plan text instead.');
      return { rows };
    }
    if (ext === 'html' || ext === 'htm') return { rows: htmlToRows(await file.text()) };
    if (ext === 'doc' || ext === 'pages') throw new Error('Old Word (.doc) and Pages files can\'t be read here. Save it as .docx or PDF, or paste the plan text.');
    if (/^image\//.test(file.type || '') || ['png', 'jpg', 'jpeg', 'heic', 'gif', 'webp'].includes(ext)) throw new Error('Pictures of a plan can\'t be read here. Upload the Word, PDF or Excel file, or paste the plan text.');
    // Unknown: try it as text.
    return { rows: textToRows(await file.text()) };
  }

  // Plain text: one line per row; cells split on tabs, " | " or wide gaps.
  function textToRows(text) {
    return String(text || '').replace(/\r/g, '').split('\n')
      .map(line => line.replace(/\u00a0/g, ' '))
      .filter(line => line.trim())
      .map(line => (/\t|\s\|\s|\s{3,}/.test(line) ? line.split(/\t|\s*\|\s*|\s{3,}/) : [line]).map(clean).filter((c, i, a) => c || a.length === 1));
  }

  // HTML (from Word through mammoth, or a saved page): tables row by row, other blocks as lines.
  function htmlToRows(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const rows = [];
    const walk = el => {
      for (const n of el.children) {
        const tag = n.tagName;
        if (tag === 'TABLE') {
          n.querySelectorAll('tr').forEach(tr => {
            const cells = [...tr.children].filter(c => /^T[DH]$/.test(c.tagName)).map(c => {
              c.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
              // keep line breaks inside a cell (notes often have several lines)
              const parts = [...c.querySelectorAll('p, li')];
              const keepLines = t => t.split('\n').map(clean).filter(Boolean).join('\n');
              return parts.length > 1 ? parts.map(p => keepLines(p.textContent)).filter(Boolean).join('\n') : keepLines(c.textContent);
            });
            if (cells.some(Boolean)) rows.push(cells);
          });
        } else if (/^(P|H[1-6]|LI)$/.test(tag)) {
          const t = clean(n.textContent);
          if (t) rows.push(...textToRows((tag === 'LI' ? '- ' : '') + n.textContent.replace(/\u00a0/g, ' ')));
        } else if (/^(UL|OL|DIV|SECTION|ARTICLE|BODY|MAIN)$/.test(tag)) walk(n);
        else { const t = clean(n.textContent); if (t) rows.push([t]); }
      }
    };
    walk(doc.body);
    return rows;
  }

  // PDF text items → rows by line (same height), cells where there is a wide gap.
  function pdfItemsToRows(items, pageNo) {
    const lines = [];
    items.filter(it => it.str && it.str.trim()).forEach(it => {
      const x = it.transform[4], y = it.transform[5], w = it.width || 0, h = Math.abs(it.transform[3]) || 10;
      let line = lines.find(l => Math.abs(l.y - y) <= Math.max(2, h * 0.4));
      if (!line) { line = { y, h, parts: [] }; lines.push(line); }
      line.parts.push({ x, w, s: it.str });
    });
    lines.sort((a, b) => b.y - a.y);
    const page = pageNo || 0;
    return lines.map(l => {
      l.parts.sort((a, b) => a.x - b.x);
      const cells = [], xs = []; let cur = '', end = null, x0 = null;
      l.parts.forEach(p => {
        if (end != null && p.x - end > Math.max(14, l.h * 1.2)) { cells.push(cur); xs.push(x0); cur = ''; x0 = null; }
        else if (end != null && p.x - end > 1 && cur && !/\s$/.test(cur)) cur += ' ';
        if (x0 == null) x0 = p.x;
        cur += p.s; end = p.x + p.w;
      });
      cells.push(cur); xs.push(x0);
      // Keep where each cell sits, for the builder's own printout (columns, centred labels).
      const keep = cells.map((c, i) => [clean(c), xs[i]]).filter(c => c[0]);
      const row = keep.map(c => c[0]);
      row.xs = keep.map(c => c[1]); row.y = l.y; row.page = page;
      return row;
    }).filter(r => r.length);
  }

  // ---- Rows → plan ----
  const TIME = /^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/i;
  const TIME_IN = /(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?/i;
  const RANGE = /^(\d{1,2}:\d{2}\s*(?:[ap]\.?m\.?)?)\s*(?:-|–|—|to)\s*(\d{1,2}:\d{2}\s*(?:[ap]\.?m\.?)?)$/i;
  const DUR = /^(\d{1,3})\s*(?:min|mins|minutes|minute|m|')?\.?$/i;
  const HEAD = {
    time: /^(time|start|start time|clock|when)$/i,
    dur: /^(min|mins|minutes|duration|dur|length|time \(min\)|mins\.?|#min|total)$/i,
    activity: /^(activity|activities|drill|drills|segment|item|what|period|block|topic|drill \/ activity|activity \/ drill)$/i,
    notes: /^(notes?|details?|coaching points?|description|emphasis|teaching points?|focus|comments?|keys?|points?)$/i
  };
  // Header lines before the activities ("Objective: …").
  const FIELDS = [
    ['objective', /^(objective|objectives|theme|focus|emphasis|goal|goals|practice focus|today'?s focus)\s*[:\-–]\s*(.*)$/i],
    ['news', /^(news|announcements?|reminders?|notes for team|team notes)\s*[:\-–]\s*(.*)$/i],
    ['defTerms', /^(def(?:ense|ence|ensive)?(?: terms)?|d terms)\s*[:\-–]\s*(.*)$/i],
    ['offTerms', /^(off(?:ense|ence|ensive)?(?: terms)?|o terms)\s*[:\-–]\s*(.*)$/i],
    ['week', /^week\s*[:#\-–]?\s*(\d+)\b(.*)$/i],
    ['timeRange', /^(time|practice time|times?)\s*[:\-–]\s*(.*\d{1,2}:\d{2}.*)$/i],
    ['date', /^(date|day)\s*[:\-–]\s*(.*)$/i]
  ];
  const MONTHS_FULL = /^(january|february|march|april|may|june|july|august|september|october|november|december|sept)$/i;
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  function toMinutes(t, prev) {
    const m = String(t).trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/i);
    if (!m) return null;
    let h = +m[1]; const min = +(m[2] || 0); const ap = (m[3] || '').toLowerCase()[0];
    if (h > 23 || min > 59) return null;
    if (ap === 'p' && h < 12) h += 12;
    if (ap === 'a' && h === 12) h = 0;
    let v = h * 60 + min;
    // No am/pm: practice times; keep each time after the previous one (12:55 → 1:05).
    if (!ap && prev != null) { while (v < prev - 6 * 60) v += 12 * 60; if (v < prev && v + 12 * 60 - prev < 6 * 60) v += 12 * 60; }
    else if (!ap && h >= 1 && h <= 6) v += 12 * 60;   // a practice at "4:00" is in the afternoon
    return v;
  }
  function fmtTime(v) {
    v = ((v % 1440) + 1440) % 1440;
    let h = Math.floor(v / 60); const m = v % 60; const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ' ' + ap;
  }
  function findDate(s) {
    s = String(s || '');
    let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = [...s.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b,?\s*(\d{4})?/g)].find(x => MONTHS.indexOf(x[1].slice(0, 3).toLowerCase()) >= 0 && (x[1].length === 3 || MONTHS_FULL.test(x[1])));
    if (m) {
      const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
      const yr = m[3] || guessYear(mo);
      return `${yr}-${String(mo).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    }
    m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);   // Canadian staff write month/day
    if (m) { const yr = m[3].length === 2 ? '20' + m[3] : m[3]; return `${yr}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
    return '';
  }
  function guessYear(mo) {
    const now = new Date(); const y = now.getFullYear();
    // Season runs Aug–Mar: a month far behind today belongs to next year.
    return (mo < now.getMonth() + 1 - 6) ? y + 1 : (mo > now.getMonth() + 1 + 6 ? y - 1 : y);
  }

  // Split "Activity - notes" / "Activity: notes" in one cell only on a clear separator.
  function splitActivity(text) {
    const t = clean(text);
    const m = t.match(/^(.{2,60}?)\s+(?:—|–|\|)\s+(.+)$/) || t.match(/^([^:]{2,50}):\s+(.+)$/);
    return m ? [clean(m[1]), clean(m[2])] : [t, ''];
  }

  function parseRows(rows) {
    if (looksLikeBuilderPrint(rows)) return parseBuilderPrint(rows);
    const out = { activities: [], warnings: [] };
    const fieldsSeen = {};
    let cols = null;            // column map from a header row
    let current = null;         // activity receiving continuation lines
    let lastStart = null;
    const starts = [];          // parallel to activities: start minute or null
    const ends = [];

    const sniffDate = t => { if (!out.date) { const d = findDate(t); if (d) out.date = d; } };
    const addField = (k, v) => {
      v = clean(v);
      if (!v) return;
      if (k === 'date') { const d = findDate(v); if (d) out.date = d; return; }
      if (k === 'timeRange') { out.timeRange = v; return; }
      if (k === 'week') { out.week = v.match(/\d+/)[0]; return; }
      out[k] = out[k] ? out[k] + '\n' + v : v;
      fieldsSeen[k] = true;
    };
    let openField = null;       // a header like "Announcements:" followed by lines

    const pushActivity = (start, end, dur, activity, notes) => {
      const [a, n2] = notes ? [clean(activity), ''] : splitActivity(activity);
      current = { duration: dur != null ? dur : null, activity: a, notes: clean([notes, n2].filter(Boolean).join('\n')) };
      out.activities.push(current); starts.push(start); ends.push(end);
      openField = null;
    };

    rows.forEach(raw => {
      const row = raw.map(c => String(c == null ? '' : c).trim());
      const cells = row.filter(Boolean);
      if (!cells.length) return;

      // Header row of a table?
      const hdr = {};
      row.forEach((c, i) => {
        const k = c.toLowerCase().replace(/\s+/g, ' ').trim();
        for (const key of Object.keys(HEAD)) if (HEAD[key].test(k) && hdr[key] == null) hdr[key] = i;
      });
      if (Object.keys(hdr).length >= 2 && (hdr.activity != null || hdr.dur != null)) { cols = hdr; current = null; return; }

      if (cols) {
        const get = k => (cols[k] != null ? (row[cols[k]] || '').trim() : '');
        let act = get('activity'), notes = get('notes'), t = get('time'), d = get('dur');
        // Cells outside the known columns go to notes.
        const extra = row.filter((c, i) => c && !Object.values(cols).includes(i));
        if (!act && !d && !t) {                     // continuation row in a table
          const txt = [notes, ...extra].filter(Boolean).join('\n');
          if (current && txt) current.notes = clean([current.notes, txt].filter(Boolean).join('\n'));
          return;
        }
        if (!act && extra.length) act = extra.shift();
        notes = [notes, ...extra].filter(Boolean).join('\n');
        let start = null, end = null, dur = null;
        const rg = t.match(RANGE);
        if (rg) { start = toMinutes(rg[1], lastStart); end = toMinutes(rg[2], start); }
        else if (TIME.test(t) && /:/.test(t)) start = toMinutes(t, lastStart);
        const dm = d.match(DUR) || d.match(/(\d{1,3})/);
        if (dm) dur = +dm[1];
        if (start != null) lastStart = start;
        if (act || dur != null) pushActivity(start, end, dur, act || '(activity)', notes);
        return;
      }

      // ---- No header: work it out from each line ----
      if (cells.length === 1) {
        const line = cells[0];
        // Header-style "Key: value" before or between activities.
        if (!out.activities.length || !/^\d/.test(line)) {
          for (const [k, re] of FIELDS) {
            const m = line.match(re);
            if (m && (k !== 'date' || findDate(m[2]))) {
              sniffDate(line);
              if (k === 'week') addField('week', m[1]);
              else { addField(k, m[2]); openField = /^(objective|news|defTerms|offTerms)$/.test(k) && !clean(m[2]) ? k : (k === 'news' || k === 'defTerms' || k === 'offTerms' ? k : null); }
              current = null;
              return;
            }
          }
        }
        let m;
        // "4:00 - 4:10 Warm up" or "4:00 Warm up"
        if ((m = line.match(/^(\d{1,2}:\d{2}\s*(?:[ap]\.?m\.?)?)(?:\s*(?:-|–|—|to)\s*(\d{1,2}:\d{2}\s*(?:[ap]\.?m\.?)?))?\s*[-–—:.)]?\s+(.+)$/i))) {
          const start = toMinutes(m[1], lastStart); const end = m[2] ? toMinutes(m[2], start) : null;
          let rest = m[3], dur = null, dm;
          if ((dm = rest.match(/^\(?(\d{1,3})\s*(?:min|mins|minutes|')\)?\s*[-–—:.]?\s*(.+)$/i))) { dur = +dm[1]; rest = dm[2]; }
          else if ((dm = rest.match(/^(.+?)\s*[-–—(]\s*(\d{1,3})\s*(?:min|mins|minutes|')\)?\s*$/i))) { dur = +dm[2]; rest = dm[1]; }
          if (start != null) lastStart = start;
          pushActivity(start, end, dur, rest, '');
          return;
        }
        // "10 min Warm up" / "10' Warm up" / "(10) Warm up"
        if ((m = line.match(/^\(?(\d{1,3})\s*(?:min|mins|minutes|minute|')\)?\.?\s*[-–—:|]?\s*(.+)$/i)) || (m = line.match(/^\((\d{1,3})\)\s*(.+)$/))) {
          pushActivity(null, null, +m[1], m[2], ''); return;
        }
        // "Warm up - 10 min" / "Warm up (10 mins)"
        if ((m = line.match(/^(.+?)\s*[-–—:(|]\s*(\d{1,3})\s*(?:min|mins|minutes|minute|')\)?\.?\s*$/i))) {
          pushActivity(null, null, +m[2], m[1], ''); return;
        }
        // "1. Warm up" (a numbered list with no minutes): an activity, minutes to fill in.
        if ((m = line.match(/^(\d{1,2})[.)]\s+(.{2,})$/)) && (+m[1] === out.activities.length + 1)) {
          pushActivity(null, null, null, m[2], ''); return;
        }
        // Anything else: notes for the activity above, a header field still open, or the objective.
        const txt = line.replace(/^[-•*●▪◦]\s*/, '');
        if (current) { current.notes = clean([current.notes, line].filter(Boolean).join('\n')); return; }
        if (openField) { addField(openField, line); return; }
        if (!out.activities.length) {
          const d = findDate(line); if (d && !out.date) { out.date = d; return; }
          if (TIME_IN.test(line) && !out.timeRange && /-|–|to/.test(line)) { out.timeRange = line; return; }
          if (!out.title) { out.title = txt; return; }
          out.extra = (out.extra ? out.extra + '\n' : '') + txt;
        }
        return;
      }

      // Several cells in a row: find the time, the minutes, the activity, the notes.
      let start = null, end = null, dur = null; const rest = [];
      cells.forEach(c => {
        const rg = c.match(RANGE);
        if (rg && start == null) { start = toMinutes(rg[1], lastStart); end = toMinutes(rg[2], start); return; }
        if (start == null && /:/.test(c) && TIME.test(c)) { start = toMinutes(c, lastStart); return; }
        if (dur == null && DUR.test(c) && !rest.length) { dur = +c.match(DUR)[1]; return; }
        rest.push(c);
      });
      // "Key | value" header row
      if (start == null && dur == null && rest.length >= 2) {
        const kv = (rest[0] + ': ' + rest.slice(1).join(' ')).trim();
        for (const [k, re] of FIELDS) { const m = kv.match(re); if (m && (k !== 'date' || findDate(m[2]))) { sniffDate(kv); if (k === 'week') addField('week', m[1]); else addField(k, m[2]); current = null; return; } }
        if (current) { current.notes = clean([current.notes, rest.join(' — ')].join('\n')); return; }
      }
      if (start == null && dur == null) {
        if (current) current.notes = clean([current.notes, rest.join(' — ')].filter(Boolean).join('\n'));
        return;
      }
      if (start != null) lastStart = start;
      pushActivity(start, end, dur, rest[0] || '(activity)', rest.slice(1).join('\n'));
    });

    // A last line like "5:25 End" is the finish time, not an activity.
    for (let i = out.activities.length - 1; i >= 0; i--) {
      const a = out.activities[i];
      if (/^(end|done|finish(ed)?|dismiss(al|ed)?|practice (ends?|over)|out|stop)\.?$/i.test(a.activity) && !a.notes && starts[i] != null) {
        if (i > 0 && ends[i - 1] == null) ends[i - 1] = starts[i];
        out.activities.splice(i, 1); starts.splice(i, 1); ends.splice(i, 1);
      }
    }
    // Minutes from the clock where they weren't written.
    const acts = out.activities;
    let practiceEnd = null;
    if (out.timeRange) { const t = [...out.timeRange.matchAll(/(\d{1,2}:\d{2}\s*(?:[ap]\.?m\.?)?)/gi)].map(x => x[1]); if (t.length >= 2) { const a = toMinutes(t[0]); practiceEnd = toMinutes(t[1], a); } }
    acts.forEach((a, i) => {
      if (a.duration != null) return;
      if (starts[i] != null && ends[i] != null) a.duration = ends[i] - starts[i];
      else if (starts[i] != null && starts[i + 1] != null) a.duration = starts[i + 1] - starts[i];
      else if (starts[i] != null && i === acts.length - 1 && practiceEnd != null) a.duration = practiceEnd - starts[i];
    });
    let guessed = 0;
    acts.forEach(a => { if (a.duration == null || !(a.duration > 0) || a.duration > 240) { a.duration = 10; a.guessed = true; guessed++; } });
    if (guessed) out.warnings.push(`${guessed} activit${guessed === 1 ? 'y has' : 'ies have'} no minutes in the plan, so they were set to 10 (highlighted). Fix them before filling the builder.`);
    const firstStart = starts.find(s => s != null);
    if (firstStart != null) {
      out.startTime = fmtTime(firstStart);
      if (!out.timeRange) { const total = acts.reduce((t, a) => t + a.duration, 0); out.timeRange = fmtTime(firstStart).replace(/^0/, '') + ' - ' + fmtTime(firstStart + total).replace(/^0/, ''); }
    } else if (out.timeRange) {
      const t = (out.timeRange.match(TIME_IN) || [])[0]; if (t) out.startTime = fmtTime(toMinutes(t));
    }
    // A real title ("Zone O install day") becomes the objective; "MacEwan Practice Plan" doesn't.
    if (!out.objective && out.title && !findDate(out.title) && !/^(macewan|griffins?|men'?s|basketball|mbb|practice|plan|session|\s|[-–—:|])+$/i.test(out.title)) out.objective = out.title;
    if (!acts.length) out.warnings.push('No activities were found. Each activity needs its own line or table row with its minutes (e.g. "10 min Warm up") or a start time (e.g. "4:10 Shell drill").');
    return out;
  }

  // ---- The builder's own printout (Print Plan → Save as PDF) ----
  // Its layout: SEASON / WEEK / DAY / DATE / TIME boxes, AVAILABLE / UNAVAILABLE / TEAM A-C / OBJECTIVE /
  // NEWS rows (labels centred beside lists that can wrap), two key-term columns side by side, then a
  // TIME | ACTIVITY | NOTES table where each time is three lines ("11:00 AM-", "12:15", "(75 MIN)").
  const isJunk = r => {
    const t = r.join(' ');
    return /^https?:\/\//.test(r[0]) || /^\d{1,2}\/\d{1,2}\/\d{2},\s*\d{1,2}:\d{2}/.test(r[0]) || /^MACEWAN UNIVERSITY$/i.test(t) ||
      /PRACTICE PLAN$/i.test(t) && /BASKETBALL/i.test(t) || /STAFFSHEET|MACEWANGRIFFINSBASKETBALL/i.test(t.replace(/\s+/g, '')) || /^\d+\/\d+$/.test(t);
  };
  function looksLikeBuilderPrint(rows) {
    return rows.some(r => /NOTES \/ DETAILS/i.test(r.join(' '))) && rows.some(r => r.join(' ').toUpperCase().replace(/\s+/g, ' ') === 'SEASON WEEK DAY DATE TIME');
  }
  const names = t => clean(String(t || '').replace(/^roster:\s*/i, '')).split(/\s*,\s*/).map(clean).filter(n => n && !/^(none|n\/a|-)$/i.test(n));
  function parseBuilderPrint(rows0) {
    const rows = rows0.filter(r => !isJunk(r)).map(r => { const keep = r.map((c, i) => [c, r.xs ? r.xs[i] : i]).filter(c => !/^https?:\/\//.test(c[0]) && !/^\d+\/\d+$/.test(c[0])); const o = keep.map(c => c[0]); o.xs = keep.map(c => c[1]); o.y = r.y; o.page = r.page; return o; }).filter(r => r.length);
    const out = { activities: [], warnings: [], roster: { available: [], unavailable: [], teams: { A: [], B: [], C: [] } } };
    const up = r => r.join(' ').toUpperCase().replace(/\s+/g, ' ');
    // Header boxes
    const hi = rows.findIndex(r => up(r) === 'SEASON WEEK DAY DATE TIME');
    if (hi >= 0 && rows[hi + 1]) {
      const lab = rows[hi], val = rows[hi + 1];
      lab.forEach((L, i) => {
        // value under this label: same index, or nearest by position
        let v = val.length === lab.length ? val[i] : val[val.xs.reduce((b, x, j) => Math.abs(x - lab.xs[i]) < Math.abs(val.xs[b] - lab.xs[i]) ? j : b, 0)];
        const k = L.toUpperCase();
        if (k === 'SEASON') out.season = v; else if (k === 'WEEK') out.week = v; else if (k === 'DAY') out.day = v;
        else if (k === 'DATE') out.date = findDate(v) || ''; else if (k === 'TIME') out.timeRange = v;
      });
    }
    const ti = rows.findIndex(r => /^TIME$/i.test(r[0]) && /ACTIVITY/i.test(r[1] || ''));
    const di = rows.findIndex(r => /DEFENSIVE KEY TERMS/i.test(r.join(' ')));
    const preEnd = di >= 0 ? di : ti;
    // Labelled lists: each content line goes to the label nearest to it on the page (labels are centred).
    const LABELS = /^(AVAILABLE|UNAVAILABLE|TEAM [ABC]|OBJECTIVE|NEWS)$/i;
    const labels = [], lines = [];
    rows.slice(hi >= 0 ? hi + 2 : 0, preEnd < 0 ? rows.length : preEnd).forEach(r => {
      const li = r.findIndex(c => LABELS.test(c));
      if (li >= 0) labels.push({ name: r[li].toUpperCase(), y: r.y, page: r.page });
      const content = r.filter((c, i) => i !== li).join(' ');
      if (content) lines.push({ text: content, y: r.y, page: r.page, label: li >= 0 ? r[li].toUpperCase() : null });
    });
    const blocks = {};
    lines.forEach(l => {
      let lab = l.label;
      if (!lab) { const near = labels.filter(b => b.page === l.page).sort((a, b) => Math.abs(a.y - l.y) - Math.abs(b.y - l.y))[0]; lab = near && near.name; }
      if (lab) (blocks[lab] = blocks[lab] || []).push(l);
    });
    const blockText = k => (blocks[k] || []).sort((a, b) => b.y - a.y).map(l => l.text).join(' ').replace(/(\w)- (\w)/g, '$1-$2');
    out.roster.available = names(blockText('AVAILABLE'));
    out.roster.unavailable = names(blockText('UNAVAILABLE'));
    ['A', 'B', 'C'].forEach(t => { out.roster.teams[t] = names(blockText('TEAM ' + t)); });
    out.objective = blockText('OBJECTIVE');
    out.news = (blocks.NEWS || []).sort((a, b) => b.y - a.y).map(l => l.text).join('\n');
    // Key terms: two columns.
    if (di >= 0) {
      const hdr = rows[di]; const offX = hdr.xs[hdr.findIndex(c => /OFFENSIVE/i.test(c))] ;
      const def = [], off = [];
      rows.slice(di + 1, ti < 0 ? rows.length : ti).forEach(r => r.forEach((c, i) => {
        if (/OFFENSIVE KEY TERMS|DEFENSIVE KEY TERMS/i.test(c)) return;
        (offX != null && r.xs[i] >= offX - 20 ? off : def).push(c);
      }));
      out.defTerms = def.join('\n'); out.offTerms = off.join('\n');
    }
    // Activities table. Column headings are centred, so columns come from the rows themselves:
    // the time pieces are first, the activity starts where it starts on a time row, notes sit to the right.
    if (ti >= 0) {
      const TIMEBIT = /^(\d{1,2}:\d{2}\s*([AP]M)?\s*-?|\(\d{1,3}\s*MIN\))$/i;
      let hdr = rows[ti], actLeft = null, notesLeft = null, cur = null;
      const notesGuess = () => notesLeft != null ? notesLeft : (actLeft != null ? hdr.xs[2] - (hdr.xs[1] - actLeft) : hdr.xs[2] - 40);
      rows.slice(ti + 1).forEach(r => {
        if (/^TIME$/i.test(r[0]) && /ACTIVITY/i.test(r[1] || '')) { hdr = r; return; }   // next page's heading
        const timeCells = [], rest = [];
        r.forEach((c, i) => { (TIMEBIT.test(c) && !rest.length ? timeCells : rest).push({ c, x: r.xs[i] }); });
        const t = timeCells.map(o => o.c).join(' ');
        let m;
        if ((m = t.match(/^(\d{1,2}:\d{2}\s*[AP]M)\s*-/i))) {
          cur = { duration: null, activity: rest[0] ? rest[0].c : '', notes: rest.slice(1).map(o => o.c).join('\n'), start: m[1] };
          if (rest[0]) actLeft = actLeft == null ? rest[0].x : Math.min(actLeft, rest[0].x);
          if (rest[1]) notesLeft = notesLeft == null ? rest[1].x : Math.min(notesLeft, rest[1].x);
          out.activities.push(cur);
          return;
        }
        if (!cur) return;
        if ((m = t.match(/\((\d{1,3})\s*MIN\)/i))) cur.duration = +m[1];
        rest.forEach(o => {
          const isNotes = actLeft == null ? false : o.x >= (actLeft + notesGuess()) / 2;
          if (isNotes) cur.notes = [cur.notes, o.c].filter(Boolean).join('\n');
          else cur.activity = clean(cur.activity + ' ' + o.c);
        });
      });
      // Minutes from the next start when the "(N MIN)" line is missing.
      out.activities.forEach((a, i) => {
        if (a.duration == null) { const n = out.activities[i + 1]; if (n) { const s = toMinutes(a.start), e = toMinutes(n.start, s); if (e > s) a.duration = e - s; } }
        if (a.duration == null) { a.duration = 10; a.guessed = true; }
        delete a.start;
      });
      if (out.activities.some(a => a.guessed)) out.warnings.push('Some activities had no minutes, so they were set to 10 (highlighted).');
    }
    const t0 = (out.timeRange || '').match(/(\d{1,2}:\d{2}\s*[AP]M)/i);
    if (t0) out.startTime = fmtTime(toMinutes(t0[1]));
    if (!out.activities.length) out.warnings.push('No activities were found in this printout.');
    out.fromBuilderPrint = true;
    return out;
  }

  // The builder's own JSON (Export JSON) passes straight through.
  function fromJson(j) {
    if (j && Array.isArray(j.activities)) {
      return { date: j.date || '', startTime: j.startTime || '', timeRange: j.timeRange || '', week: j.week || '', objective: j.objective || '',
        news: j.news || '', defTerms: j.defTerms || '', offTerms: j.offTerms || '',
        activities: j.activities.map(a => ({ duration: parseInt(a.duration) || 0, activity: String(a.activity || ''), notes: String(a.notes || '') })),
        roster: Array.isArray(j.roster) ? {
          available: j.roster.filter(p => p.available).map(p => p.name), unavailable: j.roster.filter(p => !p.available).map(p => p.name),
          teams: { A: j.roster.filter(p => p.team === 'A').map(p => p.name), B: j.roster.filter(p => p.team === 'B').map(p => p.name), C: j.roster.filter(p => p.team === 'C').map(p => p.name) } } : null,
        season: j.season || '', day: j.day || '', warnings: [] };
    }
    throw new Error('This JSON file isn\'t a practice plan from the builder.');
  }

  async function fromFile(file) {
    const r = await readFile(file);
    return r.json ? fromJson(r.json) : parseRows(r.rows);
  }
  function fromText(text) {
    const t = String(text || '').trim();
    if (/^\{[\s\S]*"activities"/.test(t)) { try { return fromJson(JSON.parse(t)); } catch (e) {} }
    return parseRows(textToRows(t));
  }

  return { fromFile, fromText, parseRows, textToRows, htmlToRows, pdfItemsToRows, findDate, toMinutes, fmtTime, LIBS };
});
