/* UI for the pancreatic cyst guide. All data stays in this browser (localStorage). No network calls. */
{
  const APP_VERSION = '0.3.0 (2026-12-09)';
  const KEY_CASES = 'pcyst.cases.v1';
  const KEY_DRAFT = 'pcyst.draft.v1';
  const KEY_AP = 'pcyst.ap.v1';
  const R = window.CystRules;
  const f = document.getElementById('f');
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // ---- storage (may be unavailable) ----
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  // ---- molecular selects ----
  for (const s of document.querySelectorAll('select.mol')) {
    s.innerHTML = '<option value="not-done">Not done</option><option value="detected">Detected</option><option value="not-detected">Not detected</option>';
  }

  // ---- form <-> object ----
  const FIELDS = Array.from(f.elements).filter((el) => el.name);
  function readForm() {
    const o = {};
    for (const el of FIELDS) {
      if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; continue; }
      o[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim();
    }
    const age = Number(o.age);
    if (o.age !== '' && isFinite(age) && age > 89) o.age = '90';
    return o;
  }
  function writeForm(o) {
    for (const el of FIELDS) {
      const v = o ? o[el.name] : undefined;
      if (el.type === 'radio') el.checked = (v || '') === el.value;
      else if (el.type === 'checkbox') el.checked = !!v;
      else if (v !== undefined && v !== null) el.value = v;
      else el.value = el.tagName === 'SELECT' ? el.options[0].value : '';
    }
    update();
  }

  // ---- rendering ----
  const ORDER = ['kyoto', 'fukuoka', 'european', 'aga', 'acg', 'asge'];
  const LVL = { hrs: 'HRS', wf: 'WF', abs: 'Absolute', rel: 'Relative', hr: 'High-risk' };
  const FLAG = { verify: 'verify', interp: 'app choice', gap: 'not addressed' };
  const flagHtml = (fl) => fl ? ` <span class="flag ${fl}">${FLAG[fl]}</span>` : '';
  const citeHtml = (c) => c ? `<span class="cite">${esc(c)}</span>` : '';
  let lastEval = null;

  function update() {
    const raw = readForm();
    $('ageHint').hidden = !(Number(f.elements.age.value) > 89);
    for (const p of document.querySelectorAll('.parsed[data-for]')) {
      const r = R.parseSize(f.elements[p.dataset.for].value);
      p.textContent = r ? `Read as ${r.mm} mm${r.note && !/^\d/.test(r.note) ? ' · ' + r.note : ''}` : (f.elements[p.dataset.for].value.trim() ? 'Could not read this size' : '');
    }
    document.querySelector('.eus').classList.toggle('off', !f.elements.eusDone.checked);
    const post = raw.status === 'resected';
    f.classList.toggle('post', post);
    $('typeLabel').textContent = post ? 'Final histology of the resected lesion' : 'Presumed cyst type';
    $('cystLegend').textContent = post ? 'Resected lesion and remnant pancreas' : 'Cyst';
    f.elements.size.placeholder = post ? 'remnant cyst, e.g. 12 mm' : 'e.g. 2.3 cm or 23 mm';
    const ev = R.evaluate(raw);
    lastEval = ev;
    const c = ev.input;
    $('growthOut').textContent = c.growth !== null ? `Growth ${c.growth} mm/year${c.growthDerived ? ` (${c.growthTotalMm} mm over ${c.growthSpanMonths} months)` : ''}` : '';

    const notes = c.notes.slice();
    if (c.sizeMm === null && !c.resected) notes.unshift('Enter the largest cyst size to see surveillance intervals.');
    $('caseNotes').innerHTML = notes.length ? `<div class="casenotes">${notes.map((n) => `<div>${esc(n)}</div>`).join('')}</div>` : '';

    const blank = !c.resected && c.sizeMm === null && ev.results.every((r) => r.findings.length === 0) && c.fluid.items.length === 0 && !c.comorbid && ['unknown', 'bd-ipmn', 'md-ipmn', 'mixed-ipmn'].includes(c.type);
    if (blank) {
      $('compare').innerHTML = '<li class="na"><span class="hl">Recommendations appear here as you fill in the form. Start with the cyst type and size.</span></li>';
      $('fluid').innerHTML = ''; $('cards').innerHTML = ''; $('apBox').hidden = true;
      store.set(KEY_DRAFT, raw);
      return;
    }
    const res = ev.results.slice().sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
    $('compare').innerHTML = res.map((r) => `<li class="${r.applies ? '' : 'na'}"><a href="#g-${r.id}">${esc(r.name)}</a><span class="pill cat-${r.category}">${esc(R.CATS[r.category].label)}</span><span class="hl">${esc(r.headline)}${r.remnant ? ` Remnant cyst: ${esc(R.CATS[r.remnant.category].label.toLowerCase())}.` : ''}</span></li>`).join('');

    const fl = c.fluid;
    $('fluid').innerHTML = fl.items.length ? `<div class="fluidbox"><h3>Cyst fluid and molecular results</h3>${fl.summary ? `<p class="sum">${esc(fl.summary)}</p>` : ''}<ul>${fl.items.map((i) => `<li>${esc(i.text)}${flagHtml(i.flag)}${citeHtml(i.cite)}</li>`).join('')}</ul></div>` : '';

    $('cards').innerHTML = res.map(card).join('');
    renderAP();
    store.set(KEY_DRAFT, raw);
  }

  function card(r) {
    const finds = r.findings.length ? `<h4>Features counted</h4><ul>${r.findings.map((x) => `<li><span class="lvl ${x.level}">${LVL[x.level]}</span>${esc(x.label)}${flagHtml(x.flag)}${citeHtml(x.cite)}</li>`).join('')}</ul>` : '';
    const acts = r.actions.length ? `<h4>Recommended</h4><ul>${r.actions.map((x) => `<li>${esc(x.text)}${flagHtml(x.flag)}${citeHtml(x.cite)}</li>`).join('')}</ul>` : '';
    const surv = r.surveillance ? `<div class="surv"><b>Surveillance:</b> ${esc(r.surveillance)}</div>` : '';
    const rem = r.remnant ? `<div class="remnant"><b>Remnant cyst</b><span class="pill cat-${r.remnant.category}">${esc(R.CATS[r.remnant.category].label)}</span><div>${esc(r.remnant.headline)}</div>${r.remnant.surveillance ? `<div>Surveillance: ${esc(r.remnant.surveillance)}</div>` : ''}${r.remnant.findings.length ? `<div class="cite">${r.remnant.findings.map((x) => esc(x.label)).join(' · ')}</div>` : ''}</div>` : '';
    const notes = r.notes.length ? `<h4>Notes</h4><ul>${r.notes.map((x) => `<li>${esc(x.text)}${flagHtml(x.flag)}${citeHtml(x.cite)}</li>`).join('')}</ul>` : '';
    return `<article class="card cat-${r.category}" id="g-${r.id}"><header><h3>${esc(r.name)}</h3><span class="pill cat-${r.category}">${esc(R.CATS[r.category].label)}</span></header>
      <p class="sub2">${esc(r.sub)}${r.scope ? ' ' + esc(r.scope) : ''}</p><p class="head">${esc(r.headline)}</p>${finds}${acts}${surv}${rem}${notes}</article>`;
  }

  // ---- assessment / plan block ----
  const apPrefs = store.get(KEY_AP, { g: 'kyoto', cite: false, cds: true });
  $('apGuide').value = apPrefs.g; $('apCite').checked = !!apPrefs.cite; $('apCds').checked = apPrefs.cds !== false;
  function renderAP() {
    if (!lastEval || !window.CystAP) return;
    $('apBox').hidden = false;
    $('apText').textContent = window.CystAP.build(lastEval, $('apGuide').value, { cite: $('apCite').checked, cds: $('apCds').checked });
  }
  for (const id of ['apGuide', 'apCite', 'apCds']) {
    $(id).addEventListener('change', () => {
      store.set(KEY_AP, { g: $('apGuide').value, cite: $('apCite').checked, cds: $('apCds').checked });
      renderAP();
    });
  }
  $('apCopy').addEventListener('click', async () => {
    const text = $('apText').textContent;
    try { await navigator.clipboard.writeText(text); toast('Assessment and plan copied'); }
    catch (e) {
      const sel = window.getSelection(), rg = document.createRange();
      rg.selectNodeContents($('apText')); sel.removeAllRanges(); sel.addRange(rg);
      toast('Text selected: press copy on your keyboard or device');
    }
  });

  function summaryText() {
    if (!lastEval) return '';
    const c = lastEval.input;
    const lines = ['Pancreatic cyst guideline summary (decision support only; verify against the original guidelines)'];
    const facts = [];
    if (c.age !== null) facts.push(`age ${c.age}`);
    if (c.sex) facts.push(c.sex === 'F' ? 'female' : 'male');
    facts.push(R.TYPE_LABELS[c.type]);
    if (c.sizeMm !== null) facts.push(`${c.sizeMm} mm`);
    if (c.mpdMm !== null) facts.push(`MPD ${c.mpdMm} mm`);
    if (c.growth !== null) facts.push(`growth ${c.growth} mm/yr`);
    if (c.comorbid) facts.push('significant comorbidity / not a surgical candidate');
    if (c.resected) facts.unshift('after resection (' + (R.GRADE_LABEL[c.grade] || 'grade not stated') + (c.extent === 'total' ? ', total pancreatectomy' : '') + ')');
    lines.push('Case: ' + facts.join(', '));
    if (lastEval.input.fluid.summary) lines.push('Fluid: ' + lastEval.input.fluid.summary);
    lines.push('');
    for (const r of lastEval.results) {
      lines.push(`${r.name}: ${R.CATS[r.category].label}. ${r.headline}`);
      if (r.surveillance) lines.push(`  Surveillance: ${r.surveillance}`);
      if (r.remnant) lines.push(`  Remnant cyst: ${R.CATS[r.remnant.category].label}. ${r.remnant.headline}`);
    }
    return lines.join('\n');
  }

  // ---- toast ----
  let toastT;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }

  // ---- dialogs ----
  function open(d) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } }
  function close(d) { try { d.close(); } catch (e) { d.removeAttribute('open'); } }
  for (const d of document.querySelectorAll('dialog')) {
    d.addEventListener('click', (e) => { if (e.target === d || e.target.classList.contains('close')) close(d); });
  }
  let confirmCb = null;
  function confirmBox(text, cb) { $('confirmText').textContent = text; confirmCb = cb; open($('dlgConfirm')); }
  $('confirmYes').addEventListener('click', () => { close($('dlgConfirm')); if (confirmCb) confirmCb(); confirmCb = null; });

  // ---- saved cases ----
  const cases = () => store.get(KEY_CASES, []);
  function renderCases() {
    const list = cases();
    $('caseList').innerHTML = list.length ? list.map((c, i) => `<li><div><div>${esc(c.label)}</div><div class="meta">${esc(new Date(c.savedAt).toLocaleString())}</div></div><div class="btns"><button type="button" data-load="${i}">Open</button><button type="button" class="ghost" data-del="${i}">Delete</button></div></li>`).join('') : '<li class="empty">No saved cases yet.</li>';
    $('exportText').hidden = true;
  }
  $('caseList').addEventListener('click', (e) => {
    const l = e.target.dataset.load, d = e.target.dataset.del;
    const list = cases();
    if (l !== undefined) { writeForm(list[+l].input); close($('dlgCases')); toast('Opened "' + list[+l].label + '"'); }
    if (d !== undefined) confirmBox(`Delete "${list[+d].label}"?`, () => { list.splice(+d, 1); store.set(KEY_CASES, list); renderCases(); });
  });
  $('btnCases').addEventListener('click', () => { renderCases(); open($('dlgCases')); });
  $('btnSave').addEventListener('click', () => { $('saveLabel').value = ''; open($('dlgSave')); $('saveLabel').focus(); });
  $('saveForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const label = $('saveLabel').value.trim();
    if (!label) return;
    const list = cases();
    list.unshift({ id: Date.now().toString(36), label, savedAt: Date.now(), input: readForm() });
    if (store.set(KEY_CASES, list)) toast('Saved on this device'); else toast('Could not save: storage is unavailable in this browser');
    close($('dlgSave'));
  });
  $('btnExport').addEventListener('click', () => {
    const data = JSON.stringify({ app: 'pancreatic-cyst-guide', version: 1, exportedAt: new Date().toISOString(), cases: cases() }, null, 1);
    let ok = false;
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = 'cyst-cases.json';
      document.body.appendChild(a); a.click(); a.remove();
      ok = true;
    } catch (e) { ok = false; }
    const t = $('exportText'); t.value = data; t.hidden = false;
    toast(ok ? 'Export file created; the text is also shown below to copy' : 'Copy the text below to keep a backup');
  });
  $('fileImport').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const obj = JSON.parse(await file.text());
      const incoming = Array.isArray(obj) ? obj : obj.cases;
      if (!Array.isArray(incoming)) throw new Error('bad');
      const list = cases(); const ids = new Set(list.map((c) => c.id));
      let n = 0;
      for (const c of incoming) if (c && c.input && typeof c.label === 'string' && !ids.has(c.id)) { list.push({ id: String(c.id || Date.now().toString(36) + n), label: c.label.slice(0, 40), savedAt: Number(c.savedAt) || Date.now(), input: c.input }); n++; }
      store.set(KEY_CASES, list); renderCases(); toast(`Imported ${n} case${n === 1 ? '' : 's'}`);
    } catch (err) { toast('That file is not a cyst-guide export'); }
    e.target.value = '';
  });
  $('btnClearAll').addEventListener('click', () => confirmBox('Delete all saved cases on this device? This cannot be undone.', () => { store.del(KEY_CASES); renderCases(); toast('All saved cases deleted'); }));

  // ---- other buttons ----
  $('btnNew').addEventListener('click', () => { writeForm(null); window.scrollTo(0, 0); toast('Form cleared'); });
  $('btnAbout').addEventListener('click', () => open($('dlgAbout')));
  $('btnCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(summaryText()); toast('Summary copied'); }
    catch (e) { toast('Copy was blocked by the browser'); }
  });
  $('version').textContent = 'Version ' + APP_VERSION + '. Rules coded from the guideline PDFs; see notes marked "verify".';

  f.addEventListener('input', update);
  f.addEventListener('change', update);

  // hide the jump button once the results are on screen
  if ('IntersectionObserver' in window) {
    const jumpObs = new IntersectionObserver((ents) => { $('jump').classList.toggle('hide', ents[0].isIntersecting); });
    jumpObs.observe($('recs'));
  }

  // ---- first-visit notice ----
  const KEY_ACK = 'pcyst.ack.v1';
  if (!store.get(KEY_ACK, false)) open($('dlgWelcome'));
  $('btnAck').addEventListener('click', () => { store.set(KEY_ACK, true); close($('dlgWelcome')); });
  $('dlgWelcome').addEventListener('cancel', () => store.set(KEY_ACK, true));

  // ---- start ----
  writeForm(store.get(KEY_DRAFT, null));

  // ---- offline support (ignored where service workers are not allowed) ----
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { /* not allowed here */ }
  }
}
