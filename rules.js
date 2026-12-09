/*
 * Pancreatic cyst guideline rule engine.
 * Pure functions, no network, no storage. Runs in the browser and in Node (for tests).
 *
 * Every rule carries a citation to the guideline section it comes from.
 * Flags on notes:
 *   verify  = threshold or wording not yet checked against the original figure
 *   interp  = the guideline is silent or vague; the app had to make a coding choice
 *   gap     = the guideline does not address this input
 *
 * Sources (project files unless stated):
 *   Kyoto 2024   Ohtsuka T et al. Pancreatology 2024;24:255-270
 *   Fukuoka 2017 Tanaka M et al. Pancreatology 2017;17:738-753 (not uploaded; from rule summary)
 *   European 2018 European Study Group on Cystic Tumours of the Pancreas. Gut 2018;67:789-804
 *   AGA 2015     Vege SS et al. Gastroenterology 2015;148:819-822
 *   AGA 2026     Das KK et al. Clinical Practice Update, Clin Gastroenterol Hepatol 2026 (doi 10.1016/j.cgh.2026.08.005)
 *   ACG 2018     Elta GH et al. Am J Gastroenterol 2018;113:464-479
 *   ASGE 2016    Muthusamy VR et al. Gastrointest Endosc 2016;84:1-9
 */
(function (root) {
  'use strict';

  // ---------- input helpers ----------

  /** Parse free-text size like "2.3 cm", "23mm", "23" (mm). Returns {mm, note} or null. */
  function parseSize(text) {
    if (text === null || text === undefined) return null;
    var s = String(text).trim().toLowerCase().replace(',', '.');
    if (!s) return null;
    var m = s.match(/^(\d+(?:\.\d+)?)\s*(mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?)?\.?$/);
    if (!m) {
      // "2.1 x 1.8 cm" -> take the largest dimension
      var dims = s.match(/(\d+(?:\.\d+)?)/g);
      var unit = /cm|centimet/.test(s) ? 'cm' : 'mm';
      if (!dims) return null;
      var max = Math.max.apply(null, dims.map(Number));
      var mmv = unit === 'cm' ? max * 10 : max;
      return { mm: round1(mmv), note: 'Largest dimension used (' + max + ' ' + unit + ')' };
    }
    var v = Number(m[1]);
    var u = m[2] || '';
    if (/^c/.test(u)) return { mm: round1(v * 10), note: v + ' cm' };
    if (u) return { mm: round1(v), note: v + ' mm' };
    return { mm: round1(v), note: 'No unit given, read as ' + v + ' mm' };
  }

  function round1(x) { return Math.round(x * 10) / 10; }
  function num(x) {
    if (x === null || x === undefined || x === '') return null;
    var n = Number(String(x).replace(',', '.'));
    return isFinite(n) ? n : null;
  }

  var IPMN_TYPES = ['bd-ipmn', 'md-ipmn', 'mixed-ipmn'];
  var TYPE_LABELS = {
    'bd-ipmn': 'Branch-duct IPMN',
    'md-ipmn': 'Main-duct IPMN',
    'mixed-ipmn': 'Mixed-type IPMN',
    'mcn': 'Mucinous cystic neoplasm (MCN)',
    'scn': 'Serous cystic neoplasm (SCN)',
    'spn': 'Solid pseudopapillary neoplasm (SPN)',
    'pnet': 'Cystic neuroendocrine tumour',
    'pseudocyst': 'Pseudocyst',
    'unknown': 'Indeterminate / not yet classified'
  };

  /** Normalise raw form values into a case object with derived fields. */
  function normalise(raw) {
    raw = raw || {};
    var c = {
      age: num(raw.age),
      sex: raw.sex || '',
      comorbid: !!raw.comorbid,
      type: raw.type || 'unknown',
      location: raw.location || '',
      symptomatic: !!raw.symptomatic,
      jaundice: !!raw.jaundice,
      pancreatitis: !!raw.pancreatitis,
      recurrentPancreatitis: !!raw.recurrentPancreatitis,
      newDM: !!raw.newDM,
      ca199: num(raw.ca199),
      ca199Elevated: !!raw.ca199Elevated,
      familyHistory: !!raw.familyHistory,
      mn: !!raw.mn,
      mnMm: num(raw.mnMm),
      solid: !!raw.solid,
      thickWall: !!raw.thickWall,
      mpdMm: num(raw.mpdMm),
      abruptMpd: !!raw.abruptMpd,
      lymph: !!raw.lymph,
      stableYears: num(raw.stableYears),
      eusDone: !!raw.eusDone,
      cea: num(raw.cea),
      amylase: num(raw.amylase),
      lipase: num(raw.lipase),
      glucose: num(raw.glucose),
      cytology: raw.cytology || 'not-done',
      kras: raw.kras || 'not-done',
      gnas: raw.gnas || 'not-done',
      vhl: raw.vhl || 'not-done',
      hgdMut: raw.hgdMut || 'not-done', // TP53 / SMAD4 / CDKN2A / PIK3CA
      eusMn: !!raw.eusMn,
      eusMnMm: num(raw.eusMnMm),
      eusMpdInvolved: !!raw.eusMpdInvolved,
      notes: [],
      resected: raw.status === 'resected',
      grade: raw.grade || '',
      margin: raw.margin || '',
      extent: raw.extent || '',
      subtype: raw.subtype || '',
      yearsSince: num(raw.yearsSince),
      remnantCyst: !!raw.remnantCyst
    };

    var img = parseSize(raw.size);
    var eus = parseSize(raw.eusSize);
    c.sizeImg = img ? img.mm : null;
    c.sizeEus = eus ? eus.mm : null;
    c.sizeMm = maxOf(c.sizeImg, c.sizeEus);
    if (c.sizeImg !== null && c.sizeEus !== null && c.sizeImg !== c.sizeEus) {
      c.notes.push('Imaging and EUS sizes differ; the larger (' + c.sizeMm + ' mm) is used for every rule.');
    }

    // growth: either a direct rate, or prior size + months since
    var rate = num(raw.growthRate);
    var prior = parseSize(raw.priorSize);
    var months = num(raw.priorMonths);
    c.growthDerived = false;
    if (rate !== null) {
      c.growth = rate;
    } else if (prior && months && months > 0 && c.sizeImg !== null) {
      c.growth = round1((c.sizeImg - prior.mm) / (months / 12));
      c.growthDerived = true;
      c.growthSpanMonths = months;
      c.growthTotalMm = round1(c.sizeImg - prior.mm);
    } else {
      c.growth = null;
    }

    // mural nodule from imaging or EUS (EUS height counts)
    c.mnMax = maxOf(c.mn ? (c.mnMm === null ? 0 : c.mnMm) : null, c.eusMn ? (c.eusMnMm === null ? 0 : c.eusMnMm) : null);
    c.anyMn = c.mn || c.eusMn;
    c.mnSizeUnknown = c.anyMn && c.mnMm === null && c.eusMnMm === null;

    c.ca199High = c.ca199 !== null ? c.ca199 > 37 : c.ca199Elevated;
    c.cytoPositive = c.cytology === 'positive';
    c.cytoSuspicious = c.cytology === 'suspicious';
    c.isIpmn = IPMN_TYPES.indexOf(c.type) >= 0;
    c.mucinousPresumed = c.isIpmn || c.type === 'mcn';
    c.fluid = interpretFluid(c);
    return c;
  }

  function maxOf(a, b) {
    if (a === null || a === undefined) return b === undefined ? null : b;
    if (b === null || b === undefined) return a;
    return Math.max(a, b);
  }

  // ---------- cyst-fluid interpretation (shared) ----------

  function interpretFluid(c) {
    var out = [];
    if (c.cea !== null) {
      if (c.cea >= 192) out.push({ k: 'mucinous', text: 'CEA ' + c.cea + ' ng/mL is at or above 192 ng/mL, which favours a mucinous cyst (IPMN or MCN).', cite: 'ACG 2018 rec 6 text; ASGE 2016; European 2018 §3; Kyoto 2024 CQ5-1 (sens 58%, spec 87%)' });
      else if (c.cea < 5) out.push({ k: 'nonmucinous', text: 'CEA ' + c.cea + ' ng/mL is below 5 ng/mL, which favours a non-mucinous cyst such as SCN.', cite: 'ACG 2018 (EUS-FNA section); ASGE 2016' });
      else out.push({ k: 'indeterminate', text: 'CEA ' + c.cea + ' ng/mL is below the 192 ng/mL cut-off. A low CEA does not exclude a mucinous cyst.', cite: 'Fukuoka 2017; ASGE 2016 (lower cut-offs such as 30 ng/mL raise sensitivity)' });
      if (c.cea > 800) out.push({ k: 'mucinous', text: 'CEA above 800 ng/mL raises specificity for a mucinous cyst to over 95%.', cite: 'ACG 2018 (EUS-FNA section)' });
      out.push({ k: 'note', text: 'CEA does not predict high-grade dysplasia or cancer.', cite: 'ACG 2018; ASGE 2016' });
    }
    if (c.glucose !== null) {
      if (c.glucose < 50) out.push({ k: 'mucinous', text: 'Cyst-fluid glucose ' + c.glucose + ' mg/dL is below 50 mg/dL, which favours a mucinous cyst.', cite: 'Kyoto 2024 CQ5-1 (sens 93%, spec 89%; PDF prints "ng/dL", read as mg/dL)', flag: 'interp' });
      else out.push({ k: 'nonmucinous', text: 'Cyst-fluid glucose ' + c.glucose + ' mg/dL is 50 mg/dL or more, which argues against a mucinous cyst.', cite: 'Kyoto 2024 CQ5-1', flag: 'interp' });
    }
    if (c.amylase !== null) {
      if (c.amylase < 250) out.push({ k: 'notpseudo', text: 'Amylase ' + c.amylase + ' U/L is below 250 U/L, which virtually excludes a pseudocyst.', cite: 'ACG 2018; ASGE 2016; European 2018 (spec 98%)' });
      else out.push({ k: 'note', text: 'Amylase ' + c.amylase + ' U/L is 250 U/L or more. High amylase fits a pseudocyst but is also common in IPMN (duct communication).', cite: 'ASGE 2016 Table; Fukuoka 2017; Kyoto 2024' });
    }
    if (c.lipase !== null) {
      out.push({ k: 'note', text: 'Lipase ' + c.lipase + ' U/L recorded. None of the guidelines gives a lipase cut-off.', cite: 'ASGE 2016 mentions lipase without a cut-off', flag: 'gap' });
    }
    var kr = c.kras === 'detected', gn = c.gnas === 'detected';
    if (kr || gn) out.push({ k: 'mucinous', text: (kr && gn ? 'KRAS and GNAS' : kr ? 'KRAS' : 'GNAS') + ' mutation detected, which supports a mucinous cyst (KRAS and/or GNAS: sens 79%, spec 98%).', cite: 'Kyoto 2024 CQ5-1; ACG 2018 rec 8' });
    if (gn) out.push({ k: 'ipmn', text: 'GNAS mutation points to IPMN rather than MCN.', cite: 'Kyoto 2024 CQ5-1; Fukuoka 2017' });
    if (c.kras === 'not-detected' && c.gnas === 'not-detected') out.push({ k: 'note', text: 'KRAS and GNAS both not detected. This lowers but does not exclude the chance of a mucinous cyst.', cite: 'Kyoto 2024 CQ5-1', flag: 'interp' });
    if (c.vhl === 'detected') out.push({ k: 'scn', text: 'VHL alteration' + (!kr && !gn ? ' without KRAS/GNAS' : '') + ' suggests a serous cystic neoplasm.', cite: 'Kyoto 2024 CQ5-1' });
    if (c.hgdMut === 'detected') out.push({ k: 'hgd', text: 'TP53, SMAD4, CDKN2A or PIK3CA mutation detected. Kyoto 2024 says these help identify high-grade dysplasia or invasive cancer.', cite: 'Kyoto 2024 CQ5-2 (grade 1+)' });
    if (c.cytology === 'atypical') out.push({ k: 'note', text: 'Atypical cytology (not further specified) is not a trigger in any of the guidelines.', cite: 'Kyoto 2024 HRS counts only suspicious or positive cytology', flag: 'interp' });
    if (c.cytology === 'nondiagnostic') out.push({ k: 'note', text: 'Non-diagnostic cytology is common (adequate in about a third of samples). ASGE and ACG suggest molecular testing when cytology and CEA are inconclusive and the result would change management.', cite: 'ACG 2018; ASGE 2016 rec 4' });

    var summary = null;
    var muc = out.some(function (o) { return o.k === 'mucinous'; });
    var non = out.some(function (o) { return o.k === 'nonmucinous' || o.k === 'scn'; });
    if (muc && !non) summary = 'Fluid results favour a mucinous cyst.';
    else if (non && !muc) summary = 'Fluid results favour a non-mucinous cyst.';
    else if (muc && non) summary = 'Fluid results conflict (some favour mucinous, some non-mucinous).';
    return { items: out, summary: summary };
  }


  // ---------- result builder ----------

  function Result(id, name, sub) {
    this.id = id; this.name = name; this.sub = sub;
    this.applies = true; this.scope = '';
    this.category = 'surveillance'; this.headline = '';
    this.actions = []; this.findings = []; this.notes = []; this.surveillance = '';
  }
  Result.prototype.find = function (label, level, cite, flag) { this.findings.push({ label: label, level: level, cite: cite, flag: flag || null }); };
  Result.prototype.note = function (text, cite, flag) { this.notes.push({ text: text, cite: cite || '', flag: flag || null }); };
  Result.prototype.act = function (text, cite, flag) { this.actions.push({ text: text, cite: cite || '', flag: flag || null }); };

  var CATS = {
    'surgery': { rank: 6, label: 'Surgery' },
    'consider-surgery': { rank: 5, label: 'Consider surgery' },
    'refer': { rank: 4, label: 'Refer / further work-up' },
    'oncology': { rank: 4, label: 'Cancer follow-up' },
    'eus': { rank: 3, label: 'EUS ± FNA' },
    'surveillance': { rank: 2, label: 'Surveillance' },
    'stop': { rank: 1, label: 'Stop or no surveillance' },
    'not-covered': { rank: 0, label: 'Not covered' }
  };

  function needsSize(r, c) {
    if (c.sizeMm === null) {
      r.note('Enter a cyst size to get a surveillance interval.', '', null);
      return true;
    }
    return false;
  }

  function growthText(c) {
    if (c.growth === null) return '';
    return c.growth + ' mm/year' + (c.growthDerived ? ' (calculated from the prior size)' : '');
  }

  function jaundiceCounts(c, r, gl) {
    if (!c.jaundice) return false;
    if (c.location && c.location !== 'head') {
      r.note('Jaundice is ticked but the cyst is not in the head. ' + gl + ' counts jaundice only when caused by the cyst, so it is counted here but needs clinical judgement.', '', 'interp');
    }
    return true;
  }

  // ---------- Kyoto 2024 ----------

  function kyoto(c) {
    var r = new Result('kyoto', 'Kyoto 2024', 'International (IAP) consensus, IPMN only. Replaces Fukuoka 2017.');
    if (!c.isIpmn && c.type !== 'unknown') {
      r.applies = false; r.category = 'not-covered';
      r.headline = 'Kyoto 2024 covers IPMN only.';
      r.scope = 'Not applied to ' + TYPE_LABELS[c.type] + '.';
      return r;
    }
    if (c.type === 'unknown') r.scope = 'Applied as if the cyst is a presumed IPMN.';

    var hrs = [], wf = [];
    if (jaundiceCounts(c, r, 'Kyoto 2024')) hrs.push(['Obstructive jaundice with a head cyst', 'Kyoto 2024 §5.3, Fig. 3']);
    if (c.solid) hrs.push(['Solid component', 'Kyoto 2024 §5.3, CQ1-1']);
    if (c.anyMn && (c.mnMax >= 5)) hrs.push(['Enhancing mural nodule ≥5 mm (' + c.mnMax + ' mm)', 'Kyoto 2024 §5.3, CQ1-2']);
    if (c.mpdMm !== null && c.mpdMm >= 10) hrs.push(['Main duct ≥10 mm (' + c.mpdMm + ' mm)', 'Kyoto 2024 §5.3, CQ1-3']);
    if (c.cytoPositive || c.cytoSuspicious) hrs.push(['Cytology ' + (c.cytoPositive ? 'positive' : 'suspicious') + ' for HGD or cancer', 'Kyoto 2024 §5.3, Fig. 3 note b']);

    if (c.pancreatitis || c.recurrentPancreatitis) wf.push(['Acute pancreatitis', 'Kyoto 2024 §5.4']);
    if (c.ca199High) wf.push(['Raised serum CA19-9 (>37 U/mL)', 'Kyoto 2024 §5.4']);
    if (c.newDM) wf.push(['New-onset or acutely worse diabetes within 1 year', 'Kyoto 2024 §5.4']);
    if (c.sizeMm !== null && c.sizeMm >= 30) wf.push(['Cyst ≥30 mm (' + c.sizeMm + ' mm)', 'Kyoto 2024 §5.4, CQ1-4']);
    if (c.anyMn && c.mnMax < 5 && !c.mnSizeUnknown) wf.push(['Enhancing mural nodule <5 mm', 'Kyoto 2024 §5.4']);
    if (c.thickWall) wf.push(['Thickened or enhancing cyst wall', 'Kyoto 2024 §5.4']);
    if (c.mpdMm !== null && c.mpdMm >= 5 && c.mpdMm < 10) wf.push(['Main duct 5–9 mm (' + c.mpdMm + ' mm)', 'Kyoto 2024 §5.4, CQ1-3']);
    if (c.abruptMpd) wf.push(['Abrupt duct calibre change with distal atrophy', 'Kyoto 2024 §5.4']);
    if (c.lymph) wf.push(['Lymphadenopathy', 'Kyoto 2024 §5.4']);
    if (c.growth !== null && c.growth >= 2.5) wf.push(['Growth ≥2.5 mm/year (' + growthText(c) + ')', 'Kyoto 2024 §5.4, CQ1-4']);
    if (c.mnSizeUnknown) r.note('A mural nodule is ticked without a size. Enter its size to decide HRS (≥5 mm) versus WF (<5 mm).', 'Kyoto 2024 §5.3–5.4', null);

    hrs.forEach(function (h) { r.find(h[0], 'hrs', h[1]); });
    wf.forEach(function (w) { r.find(w[0], 'wf', w[1]); });

    var surv = kyotoSurveillance(c);

    if (hrs.length) {
      r.category = 'consider-surgery';
      r.headline = 'High-risk stigmata present: consider surgery, if clinically appropriate.';
      r.act('Consider surgery if clinically appropriate.', 'Kyoto 2024 Fig. 3');
      if (c.comorbid) r.note('Significant comorbidity is ticked. Kyoto leaves "clinically appropriate" to the physician, considering age, condition, life expectancy and preference.', 'Kyoto 2024 Fig. 3 note e', null);
      if (c.hgdMut === 'detected') r.note('TP53/SMAD4/CDKN2A/PIK3CA mutation adds support for HGD or cancer.', 'Kyoto 2024 CQ5-2');
      return r;
    }
    if (wf.length) {
      r.act('EUS (with FNA and contrast EUS where available) to look for features of HGD or invasive cancer.', 'Kyoto 2024 CQ1-6, Fig. 3');
      var multi = wf.length >= 2;
      var factors = [];
      if (c.recurrentPancreatitis) factors.push('repeated acute pancreatitis affecting quality of life');
      if (multi) factors.push('multiple worrisome features (' + wf.length + ')');
      if (c.hgdMut === 'detected') factors.push('TP53/SMAD4/CDKN2A/PIK3CA mutation (Kyoto CQ5-2)');
      var young = c.age !== null && c.age < 65 && !c.comorbid;
      if (factors.length) {
        r.category = 'consider-surgery';
        var lead = factors.map(function (x, i) { return i === 0 ? x.charAt(0).toUpperCase() + x.slice(1) : x; }).join(' and ');
        r.headline = (multi && factors.length === 1 ? lead : 'Worrisome features with ' + lead) + ': consider surgery, if clinically appropriate.';
        r.act('Consider surgery; a nomogram can help estimate the risk of HGD or cancer.', 'Kyoto 2024 CQ1-5, Fig. 3 note d');
        if (c.comorbid) r.note('Significant comorbidity is ticked, which weighs against surgery.', 'Kyoto 2024 Fig. 3 note e');
        return r;
      }
      if (young) {
        r.note('Kyoto lists "young, fit for surgery" as a reason to consider surgery when any worrisome feature is present, but does not define "young". The app flags this for age under 65 without comorbidity.', 'Kyoto 2024 Fig. 3 note e', 'interp');
      }
      var sizeAlone = wf.length === 1 && c.sizeMm !== null && c.sizeMm >= 30;
      r.category = 'eus';
      if (sizeAlone) {
        r.headline = 'Cyst ≥30 mm is the only worrisome feature: EUS, then size-based surveillance.';
        r.surveillance = surv;
        r.act('If EUS is reassuring: ' + surv, 'Kyoto 2024 CQ2-2, Fig. 3');
      } else {
        r.headline = 'Worrisome feature present: EUS, then close surveillance.';
        r.surveillance = 'Every 1–6 months according to estimated risk.';
        r.act('If no factor favouring surgery after EUS: surveillance every 1–6 months according to estimated risk.', 'Kyoto 2024 Fig. 3');
      }
      if (young) r.act('Young and fit for surgery: surgery may also be considered.', 'Kyoto 2024 Fig. 3', 'interp');
      return r;
    }

    // no HRS or WF
    r.category = 'surveillance';
    r.headline = 'No high-risk stigmata or worrisome features: surveillance by size.';
    if (!needsSize(r, c)) {
      r.surveillance = surv;
      r.act(surv, 'Kyoto 2024 CQ2-2, Fig. 3');
      r.act('Imaging: combination of MDCT, MRI/MRCP and EUS, plus tumour marker and HbA1c, per local policy.', 'Kyoto 2024 Fig. 3 note f');
      if (c.sizeMm < 20 && c.stableYears !== null && c.stableYears >= 5 && c.familyHistory) {
        r.find('Family history of pancreatic cancer', 'hr', 'Kyoto 2024 CQ2-3');
        r.headline = 'Under 20 mm and stable 5 years, but family history of pancreatic cancer: continue surveillance.';
        r.act('Stopping may not apply with familial risk, because cancer risk accumulates over time.', 'Kyoto 2024 CQ2-3');
      } else if (c.sizeMm < 20 && c.stableYears !== null && c.stableYears >= 5) {
        r.category = 'stop';
        r.headline = 'Under 20 mm, unchanged with no worrisome features for 5 years: surveillance may be stopped, or continued.';
        r.act('Stop surveillance, or continue, considering condition and life expectancy.', 'Kyoto 2024 CQ2-3, Fig. 3 note g');
        if ((c.age !== null && c.age < 65) || c.familyHistory) r.note('Kyoto says stopping may not apply to younger patients or those with familial or genetic risk.', 'Kyoto 2024 CQ2-3', c.age !== null && c.age < 65 && !c.familyHistory ? 'interp' : null);
      }
    }
    return r;
  }

  function kyotoSurveillance(c) {
    if (c.sizeMm === null) return '';
    if (c.sizeMm < 20) return 'Imaging at 6 months once, then every 18 months if stable.';
    if (c.sizeMm < 30) return 'Imaging at 6 months twice, then every 12 months if stable.';
    return 'Imaging every 6 months.';
  }

  // ---------- Fukuoka 2017 ----------

  function fukuoka(c) {
    var r = new Result('fukuoka', 'Fukuoka 2017', 'International consensus, IPMN only. Superseded by Kyoto 2024; shown for comparison.');
    if (!c.isIpmn && c.type !== 'unknown') {
      r.applies = false; r.category = 'not-covered';
      r.headline = 'Fukuoka 2017 covers IPMN only (MCN is explicitly excluded).';
      r.scope = 'Not applied to ' + TYPE_LABELS[c.type] + '.';
      return r;
    }
    if (c.type === 'unknown') r.scope = 'Applied as if the cyst is a presumed IPMN.';
    var hrs = [], wf = [];
    if (jaundiceCounts(c, r, 'Fukuoka 2017')) hrs.push(['Obstructive jaundice with a head cyst', 'Fukuoka 2017 Fig. 2']);
    if (c.anyMn && c.mnMax >= 5) hrs.push(['Enhancing mural nodule ≥5 mm', 'Fukuoka 2017 Fig. 2']);
    if (c.solid) hrs.push(['Solid component (treated as a mural nodule ≥5 mm)', 'Fukuoka 2017 Fig. 2', 'interp']);
    if (c.mpdMm !== null && c.mpdMm >= 10) hrs.push(['Main duct ≥10 mm', 'Fukuoka 2017 Fig. 2']);

    if (c.pancreatitis || c.recurrentPancreatitis) wf.push(['Pancreatitis', 'Fukuoka 2017 Fig. 2']);
    if (c.ca199High) wf.push(['Raised serum CA19-9', 'Fukuoka 2017 Fig. 2']);
    if (c.sizeMm !== null && c.sizeMm >= 30) wf.push(['Cyst ≥3 cm', 'Fukuoka 2017 Fig. 2']);
    if (c.anyMn && c.mnMax < 5 && !c.mnSizeUnknown) wf.push(['Enhancing mural nodule <5 mm', 'Fukuoka 2017 Fig. 2']);
    if (c.thickWall) wf.push(['Thickened or enhancing cyst wall', 'Fukuoka 2017 Fig. 2']);
    if (c.mpdMm !== null && c.mpdMm >= 5 && c.mpdMm < 10) wf.push(['Main duct 5–9 mm', 'Fukuoka 2017 Fig. 2']);
    if (c.abruptMpd) wf.push(['Abrupt duct calibre change with distal atrophy', 'Fukuoka 2017 Fig. 2']);
    if (c.lymph) wf.push(['Lymphadenopathy', 'Fukuoka 2017 Fig. 2']);
    if (c.growth !== null && c.growth >= 2.5) wf.push(['Growth ≥5 mm over 2 years (' + growthText(c) + ')', 'Fukuoka 2017 Fig. 2', c.growthDerived && c.growthSpanMonths === 24 ? null : 'interp']);
    if (c.growth !== null && c.growth >= 2.5 && !(c.growthDerived && c.growthSpanMonths === 24)) r.note('Fukuoka states growth as ≥5 mm over 2 years. The app converts this to ≥2.5 mm/year.', 'Fukuoka 2017 Fig. 2', 'interp');
    if (c.newDM) r.note('New-onset diabetes is not a Fukuoka 2017 feature (Kyoto 2024 added it).', 'Fukuoka 2017 Fig. 2', 'gap');
    r.note('Mural nodule threshold printed as ">5 mm" in some copies of Fig. 2; published as ≥5 mm. Check against the original figure.', 'Fukuoka 2017 Fig. 2', 'verify');

    hrs.forEach(function (h) { r.find(h[0], 'hrs', h[1], h[2]); });
    wf.forEach(function (w) { r.find(w[0], 'wf', w[1], w[2]); });

    if (hrs.length) {
      r.category = 'surgery';
      r.headline = 'High-risk stigmata present: resection, if clinically appropriate.';
      r.act('Resection if clinically appropriate.', 'Fukuoka 2017 Fig. 2');
      if (c.comorbid) r.note('Significant comorbidity is ticked; resection only if clinically appropriate.', 'Fukuoka 2017 Fig. 2');
      return r;
    }
    var eusConcern = [];
    if (c.eusMn && c.eusMnMm !== null && c.eusMnMm >= 5) eusConcern.push('definite mural nodule ≥5 mm on EUS');
    if (c.eusMpdInvolved) eusConcern.push('main duct features suspicious for involvement');
    if (c.cytoPositive || c.cytoSuspicious) eusConcern.push('cytology suspicious or positive for malignancy');
    if (eusConcern.length) {
      r.category = 'surgery';
      r.headline = 'EUS shows ' + eusConcern.join(', ') + ': surgery, if clinically appropriate.';
      eusConcern.forEach(function (e) { r.find('EUS: ' + e, 'hrs', 'Fukuoka 2017 Fig. 2 (EUS step)'); });
      r.act('Surgery if clinically appropriate.', 'Fukuoka 2017 Fig. 2');
      return r;
    }
    var surv = fukuokaSurveillance(c);
    if (wf.length) {
      r.category = 'eus';
      r.headline = c.eusDone ? 'Worrisome feature; EUS without definite nodule, duct involvement or suspicious cytology: surveillance.' : 'Worrisome feature present: EUS.';
      r.act(c.eusDone ? 'EUS recorded without definite mural nodule, duct involvement or suspicious cytology: continue surveillance by size.' : 'Perform EUS. Surgery if it shows a definite mural nodule ≥5 mm, main duct involvement, or suspicious/positive cytology.', 'Fukuoka 2017 Fig. 2');
      if (c.eusDone) r.category = 'surveillance';
      if (surv) { r.surveillance = surv; r.act('Surveillance: ' + surv, 'Fukuoka 2017 Fig. 2'); }
      return r;
    }
    r.category = 'surveillance';
    r.headline = 'No high-risk stigmata or worrisome features: surveillance by size.';
    if (!needsSize(r, c)) { r.surveillance = surv; r.act(surv, 'Fukuoka 2017 Fig. 2'); }
    if (c.sizeMm !== null && c.sizeMm >= 20 && c.age !== null && c.age < 65 && !c.comorbid) {
      r.note('Younger patients (under 65) with cysts over 2 cm may be candidates for resection; this is controversial.', 'Fukuoka 2017 text');
    }
    return r;
  }

  function fukuokaSurveillance(c) {
    if (c.sizeMm === null) return '';
    if (c.sizeMm < 10) return 'CT/MRI at 6 months, then every 2 years if unchanged.';
    if (c.sizeMm < 20) return 'CT/MRI at 6 months for 1 year, then yearly for 2 years, then lengthen the interval if unchanged. [schedule to verify]';
    if (c.sizeMm < 30) return 'EUS in 3–6 months, then lengthen the interval up to 1 year, alternating MRI with EUS. Consider surgery in young, fit patients who need prolonged surveillance.';
    return 'Close surveillance alternating MRI with EUS every 3–6 months. Strongly consider surgery in young, fit patients.';
  }

  // ---------- European 2018 ----------

  function european(c) {
    var r = new Result('european', 'European 2018', 'European evidence-based guidelines (Gut 2018), endorsed by ESGE and other European societies. Covers all cyst types.');
    var t = c.type;
    if (t === 'pseudocyst') {
      r.applies = false; r.category = 'not-covered';
      r.headline = 'Pseudocysts are outside the scope of this guideline.';
      return r;
    }
    if (t === 'mcn') return europeanMcn(c, r);
    if (t === 'scn') {
      r.headline = 'SCN is benign: follow up for 1 year, then only if symptoms develop.';
      r.category = c.symptomatic ? 'consider-surgery' : 'surveillance';
      r.act('Asymptomatic: follow up for 1 year, then symptom-based follow-up only.', 'European 2018 st. 6.2');
      r.act('Surgery only for symptoms from compression of nearby organs.', 'European 2018 st. 6.4');
      if (c.symptomatic) r.headline = 'SCN with symptoms: surgery only if symptoms come from compression of nearby organs.';
      return r;
    }
    if (t === 'spn') {
      r.category = 'surgery'; r.headline = 'SPN: radical resection for all.';
      r.act('Radical resection.', 'European 2018 st. 7.4');
      return r;
    }
    if (t === 'pnet') {
      if (c.sizeMm !== null && c.sizeMm > 20) {
        r.category = 'surgery'; r.headline = 'Cystic neuroendocrine tumour over 20 mm: surgery.';
        r.act('Surgery.', 'European 2018 st. 7.7');
      } else {
        r.category = 'surveillance'; r.headline = 'Cystic neuroendocrine tumour 20 mm or less, asymptomatic, without malignant features: surveillance.';
        r.act('Surveillance (if asymptomatic and no signs of malignant behaviour).', 'European 2018 st. 7.7');
        if (c.sizeMm === null) r.note('Enter a size: the threshold is 20 mm.');
      }
      return r;
    }
    if (t === 'unknown') return europeanUndefined(c, r);
    return europeanIpmn(c, r);
  }

  function europeanIpmnIndications(c, r) {
    var abs = [], rel = [];
    if (c.cytoPositive) abs.push(['Cytology positive for malignancy or HGD', 'European 2018 st. 4.11, Table 3']);
    if (c.solid) abs.push(['Solid mass', 'European 2018 st. 4.11, Table 3']);
    if (jaundiceCounts(c, r, 'European 2018')) abs.push(['Jaundice (tumour related)', 'European 2018 st. 4.11, Table 3']);
    if (c.anyMn && c.mnMax >= 5) abs.push(['Enhancing mural nodule ≥5 mm', 'European 2018 st. 4.11, Table 3']);
    if (c.mpdMm !== null && c.mpdMm >= 10) abs.push(['Main duct ≥10 mm', 'European 2018 st. 4.11, Table 3']);

    if (c.growth !== null && c.growth >= 5) rel.push(['Growth ≥5 mm/year (' + growthText(c) + ')', 'European 2018 st. 4.12, Table 3']);
    if (c.ca199High && !c.jaundice) rel.push(['CA19-9 >37 U/mL (no jaundice)', 'European 2018 st. 4.12, Table 3']);
    if (c.mpdMm !== null && c.mpdMm >= 5 && c.mpdMm < 10) rel.push(['Main duct 5–9.9 mm', 'European 2018 st. 4.12, Table 3']);
    if (c.sizeMm !== null && c.sizeMm >= 40) rel.push(['Cyst ≥40 mm', 'European 2018 st. 4.12, Table 3']);
    if (c.newDM) rel.push(['New-onset diabetes', 'European 2018 st. 4.12, Table 3']);
    if (c.pancreatitis || c.recurrentPancreatitis) rel.push(['Acute pancreatitis caused by IPMN', 'European 2018 st. 4.12, Table 3']);
    if (c.anyMn && c.mnMax < 5 && !c.mnSizeUnknown) rel.push(['Enhancing mural nodule <5 mm', 'European 2018 st. 4.12, Table 3']);
    if (c.cytoSuspicious) r.note('Suspicious (not positive) cytology is not listed as an indication in European 2018.', 'European 2018 Table 3', 'interp');
    if (c.thickWall || c.lymph || c.abruptMpd) r.note('Thickened wall, lymphadenopathy and abrupt duct calibre change are not European 2018 indications.', 'European 2018 Table 3', 'gap');
    return { abs: abs, rel: rel };
  }

  function europeanIpmn(c, r) {
    var ind = europeanIpmnIndications(c, r);
    ind.abs.forEach(function (a) { r.find(a[0], 'abs', a[1]); });
    ind.rel.forEach(function (a) { r.find(a[0], 'rel', a[1]); });
    if ((c.type === 'md-ipmn' || c.type === 'mixed-ipmn') && c.mpdMm !== null && c.mpdMm > 5 && c.mpdMm < 10) {
      r.note('For main-duct and mixed-type IPMN, statement 4.10 puts the duct threshold for resection at >5 mm (weak agreement).', 'European 2018 st. 4.10, 4.7');
    }
    if (ind.abs.length) {
      r.category = 'surgery';
      r.headline = 'Absolute indication for surgery.';
      r.act('Surgery (if fit for surgery).', 'European 2018 st. 4.11');
      if (c.comorbid) r.note('Significant comorbidity is ticked; decide fitness for surgery individually.', 'European 2018 st. 4.19');
      return r;
    }
    var n = ind.rel.length;
    var countNote = 'European 2018 Fig. 1: one relative indication justifies surgery without significant comorbidity; two or more justify surgery even with significant comorbidity.';
    if (n >= 1) {
      r.note(countNote, 'European 2018 Fig. 1', 'verify');
      if (!c.comorbid || n >= 2) {
        r.category = 'surgery';
        r.headline = n + ' relative indication' + (n > 1 ? 's' : '') + (c.comorbid ? ' despite significant comorbidity' : ' without significant comorbidity') + ': surgery.';
        r.act('Surgery.', 'European 2018 st. 4.12, Fig. 1', 'verify');
        return r;
      }
      r.category = 'surveillance';
      r.headline = 'One relative indication with significant comorbidity: surveillance every 6 months.';
      r.surveillance = 'Every 6 months (MRI and/or EUS).';
      r.act('Surveillance every 6 months.', 'European 2018 st. 4.2');
      return r;
    }
    r.category = 'surveillance';
    r.headline = 'No indication for surgery: routine surveillance.';
    if (c.comorbid || (c.age !== null && c.age >= 75)) {
      r.surveillance = 'Every 6 months (elderly or severe comorbidity).';
      r.act(r.surveillance, 'European 2018 st. 4.2');
      if (c.age !== null && c.age >= 75 && !c.comorbid) r.note('European 2018 says "elderly" without an age; the app uses 75 or older.', 'European 2018 st. 4.2', 'interp');
    } else {
      r.surveillance = 'Every 6 months in the first year, then yearly (MRI and/or EUS, plus CA19-9).';
      r.act(r.surveillance, 'European 2018 st. 4.2');
    }
    r.act('Continue lifelong while the patient is fit for surgery.', 'European 2018 st. 4.5');
    if (c.comorbid) r.note('If the patient is not a surgical candidate at all, surveillance has no purpose under statement 4.5 (continue only while fit).', 'European 2018 st. 4.5', 'interp');
    return r;
  }

  function europeanMcn(c, r) {
    var feats = [];
    if (c.sizeMm !== null && c.sizeMm >= 40) feats.push(['MCN ≥40 mm', 'European 2018 st. 5.1']);
    if (c.anyMn || c.solid) feats.push(['Mural nodule or solid component', 'European 2018 st. 5.1']);
    if (c.symptomatic || c.pancreatitis || c.jaundice) feats.push(['Symptomatic', 'European 2018 st. 5.1']);
    if (c.cytoPositive) feats.push(['Cytology positive for malignancy/HGD', 'European 2018 st. 5.1', 'interp']);
    feats.forEach(function (f) { r.find(f[0], 'abs', f[1], f[2]); });
    if (feats.length) {
      r.category = 'surgery';
      r.headline = 'MCN with an indication for resection.';
      r.act('Surgical resection.', 'European 2018 st. 5.1');
      return r;
    }
    r.category = 'surveillance';
    r.headline = 'MCN under 40 mm without risk features: surveillance.';
    r.surveillance = 'Every 6 months in the first year, then yearly if unchanged, while fit for surgery.';
    r.act(r.surveillance, 'European 2018 st. 5.3');
    if (c.sizeMm === null) r.note('Enter a size: the resection threshold is 40 mm.');
    return r;
  }

  function europeanUndefined(c, r) {
    r.scope = 'Indeterminate cyst: European 2018 section 7 (undefined cysts). If you suspect IPMN, choose an IPMN type to see the IPMN rules.';
    // still show IPMN-style indications as concerns
    var ind = europeanIpmnIndications(c, r);
    ind.abs.forEach(function (a) { r.find(a[0] + ' (IPMN criterion)', 'abs', a[1]); });
    ind.rel.forEach(function (a) { r.find(a[0] + ' (IPMN criterion)', 'rel', a[1]); });
    if (ind.abs.length || ind.rel.length) {
      r.category = 'eus';
      r.headline = 'Indeterminate cyst with features of concern: cross-sectional imaging plus EUS (FNA if warranted).';
      r.act('Cross-sectional imaging and EUS, with EUS-FNA if the result would change management.', 'European 2018 st. 7.1, 3.1, 3.3');
      return r;
    }
    r.category = 'surveillance';
    if (c.sizeMm === null) { needsSize(r, c); r.headline = 'Indeterminate cyst: surveillance depends on size (15 mm threshold).'; return r; }
    if (c.sizeMm < 15) {
      r.headline = 'Indeterminate cyst under 15 mm: re-image in 1 year.';
      r.surveillance = 'Re-examine after 1 year; if stable for 3 years, every 2 years.';
      r.act('Cross-sectional imaging or EUS alone is enough for work-up.', 'European 2018 st. 7.1');
    } else {
      r.headline = 'Indeterminate cyst 15 mm or larger: imaging plus EUS, then surveillance.';
      r.surveillance = 'Every 6 months in the first year, then yearly.';
      r.act('Both cross-sectional imaging and EUS (with FNA if warranted).', 'European 2018 st. 7.1');
    }
    r.act(r.surveillance, 'European 2018 st. 7.2');
    r.act('Lifelong unless the patient is unwilling or unfit for surgery.', 'European 2018 st. 7.3');
    return r;
  }

  // ---------- AGA 2015 ----------

  function aga2015(c) {
    var r = new Result('aga2015', 'AGA 2015', 'AGA Institute guideline on asymptomatic neoplastic pancreatic cysts.');
    if (['scn', 'spn', 'pnet', 'pseudocyst', 'md-ipmn'].indexOf(c.type) >= 0) {
      r.applies = false; r.category = 'not-covered';
      r.headline = 'AGA 2015 does not cover ' + TYPE_LABELS[c.type] + '.';
      r.scope = 'The guideline covers asymptomatic neoplastic cysts and excludes main-duct IPMN, SPN, cystic NET and pseudocysts.';
      return r;
    }
    if (c.jaundice || c.pancreatitis || c.symptomatic) {
      r.note('AGA 2015 applies to asymptomatic cysts. Symptoms are recorded, so this patient is outside its scope.', 'AGA 2015 introduction', 'gap');
    }
    var hr = [];
    if (c.sizeMm !== null && c.sizeMm >= 30) hr.push(['Size ≥3 cm', 'AGA 2015 rec 3']);
    var dil = c.mpdMm !== null && c.mpdMm >= 5;
    if (dil) hr.push(['Dilated main duct (' + c.mpdMm + ' mm)', 'AGA 2015 rec 3', 'interp']);
    var solid = c.solid || c.anyMn;
    if (solid) hr.push([c.solid ? 'Solid component' : 'Mural nodule (counted as a solid component)', 'AGA 2015 rec 3', c.solid ? null : 'interp']);
    hr.forEach(function (h) { r.find(h[0], 'hr', h[1], h[2]); });
    if (c.mpdMm !== null && c.mpdMm >= 5) r.note('AGA 2015 does not define a dilated duct. The app uses 5 mm or more.', 'AGA 2015 rec 3', 'interp');

    if (c.comorbid) {
      r.category = 'stop';
      r.headline = 'Not a surgical candidate: AGA suggests stopping surveillance.';
      r.act('Stop surveillance if the patient is no longer a surgical candidate.', 'AGA 2015 rec 6');
      return r;
    }
    var cytoConcern = c.cytoPositive || c.cytoSuspicious;
    if ((solid && dil) || cytoConcern) {
      r.category = 'surgery';
      r.headline = (cytoConcern ? 'Concerning cytology' : 'Solid component and dilated duct') + ': surgery at a centre with pancreatic surgery expertise.';
      if (cytoConcern) r.find('Cytology ' + (c.cytoPositive ? 'positive' : 'suspicious'), 'hr', 'AGA 2015 rec 7', c.cytoSuspicious ? 'interp' : null);
      r.act('Surgery.', 'AGA 2015 rec 7');
      r.act('Refer to a centre with demonstrated expertise in pancreatic surgery.', 'AGA 2015 rec 8');
      return r;
    }
    if (hr.length >= 2) {
      r.category = 'eus';
      r.headline = c.eusDone ? 'Two or more high-risk features; EUS-FNA without concerning results: MRI surveillance.' : 'Two or more high-risk features: EUS-FNA.';
      r.act(c.eusDone ? 'EUS-FNA recorded without concerning results: MRI in 1 year, then every 2 years.' : 'EUS-FNA.', c.eusDone ? 'AGA 2015 rec 4' : 'AGA 2015 rec 3');
      if (c.eusDone) { r.category = 'surveillance'; r.surveillance = 'MRI in 1 year, then every 2 years.'; }
      return r;
    }
    if (hr.length === 1) {
      r.category = 'surveillance';
      r.headline = 'One high-risk feature: AGA gives no specific pathway.';
      r.act('EUS-FNA is optional with one feature (for example a prominent solid component); otherwise MRI surveillance.', 'AGA 2015 rec 3 text', 'gap');
      r.surveillance = 'MRI in 1 year, then every 2 years (app default when one feature present).';
      r.act('A new solid component, a widening duct or reaching 3 cm during surveillance is an indication for EUS-FNA.', 'AGA 2015 rec 5');
      return r;
    }
    if (c.sizeMm === null) { r.headline = 'No high-risk features entered.'; needsSize(r, c); return r; }
    if (c.stableYears !== null && c.stableYears >= 5) {
      r.category = 'stop';
      r.headline = 'No significant change after 5 years: AGA suggests stopping surveillance.';
      r.act('Stop surveillance.', 'AGA 2015 rec 6');
      return r;
    }
    r.category = 'surveillance';
    r.headline = 'Under 3 cm without solid component or dilated duct: MRI surveillance.';
    r.surveillance = 'MRI in 1 year, then every 2 years, for a total of 5 years if unchanged.';
    r.act(r.surveillance, 'AGA 2015 rec 2');
    r.act('A new solid component, a widening duct or reaching 3 cm is an indication for EUS-FNA.', 'AGA 2015 rec 5');
    if (c.growth !== null) r.note('AGA 2015 does not treat growth on its own as a risk factor.', 'AGA 2015 rec 5 text', 'gap');
    return r;
  }

  // ---------- AGA 2026 clinical practice update ----------

  function aga2026(c, kyotoRes) {
    var r = new Result('aga2026', 'AGA 2026 update', 'AGA Clinical Practice Update on stopping surveillance in older adults. Expert advice added on top of AGA 2015, not a full guideline.');
    if (['scn', 'spn', 'pnet', 'pseudocyst'].indexOf(c.type) >= 0) {
      r.applies = false; r.category = 'not-covered';
      r.headline = 'The update concerns surveillance of presumed neoplastic (mucinous) cysts.';
      return r;
    }
    var hasRisk = kyotoRes && kyotoRes.findings.length > 0;
    var stable = c.growth === null || c.growth < 3;
    r.note('"No WF/HRS" is checked using the Kyoto 2024 lists. "Stable" means growth under 3 mm/year and under 6 mm over 2 years.', 'AGA 2026 update', 'interp');
    if (c.growth !== null && !stable) r.find('Growth ' + growthText(c) + ' (not stable)', 'hr', 'AGA 2026 update');

    if (c.comorbid) {
      r.category = 'stop';
      r.headline = 'Significant comorbidity: counsel against routine surveillance.';
      r.act('Counsel against routine surveillance, especially for low-risk cysts. If a new comorbidity rules out surgery, discuss stopping even with earlier WF/HRS (if no HGD or cancer).', 'AGA 2026 update');
      return r;
    }
    if (c.age === null) { r.category = 'not-covered'; r.headline = 'Enter age: these rules apply over 65.'; return r; }
    if (c.age <= 65) {
      r.category = 'not-covered';
      r.headline = 'Age 65 or under: the update adds no stopping rule. Follow AGA 2015.';
      return r;
    }
    var yrs = c.stableYears;
    if (hasRisk || !stable) {
      r.category = 'surveillance';
      r.headline = 'Worrisome features, high-risk stigmata or growth present: the stopping rules do not apply.';
      return r;
    }
    if (yrs === null || yrs < 5) {
      r.category = 'surveillance';
      r.headline = 'Fewer than 5 years of stable surveillance recorded: continue for now.';
      r.act('Revisit stopping after 5 years of stability' + (c.age > 75 ? ' (cyst under 30 mm, over age 75).' : ' (cyst 15 mm or less, over age 65).'), 'AGA 2026 update');
      return r;
    }
    if (c.age > 75 && c.sizeMm !== null && c.sizeMm < 30) {
      r.category = 'stop';
      r.headline = 'Over 75, cyst under 30 mm, stable 5 years: surveillance may stop.';
      r.act('Discuss the questionable value of continuing; surveillance may stop.', 'AGA 2026 update');
      return r;
    }
    if (c.sizeMm !== null && c.sizeMm <= 15) {
      r.category = 'stop';
      r.headline = 'Over 65, cyst 15 mm or less, stable 5 years: consider stopping.';
      r.act('Consider stopping surveillance after shared decision-making.', 'AGA 2026 update');
      return r;
    }
    r.category = 'surveillance';
    r.headline = 'Stable 5 years but size outside the stopping thresholds: continue.';
    if (c.sizeMm === null) needsSize(r, c);
    return r;
  }

  // ---------- ACG 2018 ----------

  function acg(c) {
    var r = new Result('acg', 'ACG 2018', 'ACG clinical guideline. Still current (update in progress).');
    if (c.comorbid) {
      r.category = 'stop';
      r.headline = 'Not fit for surgery: no further evaluation or surveillance.';
      r.act('No further evaluation of an incidental cyst in a patient unfit for surgery, whatever its size.', 'ACG 2018 rec 4');
      r.act('Stop surveillance once the patient is no longer a surgical candidate.', 'ACG 2018 rec 15');
      return r;
    }
    if (c.type === 'pseudocyst' || c.type === 'scn') {
      r.category = 'stop';
      r.headline = (c.type === 'scn' ? 'Serous cystadenoma' : 'Pseudocyst') + ' (asymptomatic): no treatment or further evaluation.';
      r.act('No treatment or further evaluation if asymptomatic.', 'ACG 2018 rec 5');
      if (c.symptomatic) r.note('Symptoms are recorded; the guideline\'s no-follow-up advice is for asymptomatic cysts.', 'ACG 2018 rec 5');
      return r;
    }
    if (c.type === 'spn') {
      r.category = 'refer';
      r.headline = 'SPN: refer to a multidisciplinary group for resection.';
      r.act('Refer for consideration of surgical resection at a high-volume centre.', 'ACG 2018 rec 12');
      return r;
    }
    if (c.type === 'pnet') {
      r.applies = false; r.category = 'not-covered';
      r.headline = 'Cystic neuroendocrine tumours are not specifically addressed.';
      return r;
    }
    if (c.type === 'unknown') r.scope = 'Applied as if the cyst is a presumed IPMN or MCN (ACG follows unclear cysts as presumed IPMN/MCN).';

    var hr = [];
    if (jaundiceCounts(c, r, 'ACG 2018')) hr.push(['Jaundice secondary to the cyst', 'ACG 2018 rec 11a, Table 3']);
    if (c.pancreatitis || c.recurrentPancreatitis) hr.push(['Acute pancreatitis secondary to the cyst', 'ACG 2018 rec 11a, Table 3']);
    if (c.ca199High) hr.push(['Raised serum CA19-9 (no benign cause)', 'ACG 2018 rec 11a, Table 3']);
    if (c.anyMn || c.solid) hr.push(['Mural nodule or solid component', 'ACG 2018 rec 11b, Table 3']);
    if (c.mpdMm !== null && c.mpdMm > 5) hr.push(['Main duct >5 mm', 'ACG 2018 rec 11b, Table 3']);
    if (c.abruptMpd) hr.push(['Change in duct calibre with upstream atrophy', 'ACG 2018 rec 11b, Table 3']);
    if (c.sizeMm !== null && c.sizeMm >= 30) hr.push(['Size ≥3 cm', 'ACG 2018 rec 11b, Table 3']);
    if (c.cytoPositive) hr.push(['Cytology with HGD or cancer', 'ACG 2018 rec 11c, Table 3']);
    hr.forEach(function (h) { r.find(h[0], 'hr', h[1]); });
    if (c.mpdMm !== null && c.mpdMm === 5) r.note('ACG uses a duct diameter over 5 mm; exactly 5 mm is not counted.', 'ACG 2018 rec 11b');
    if (c.cytoSuspicious) r.note('ACG names HGD or cancer on cytology; "suspicious" is not addressed separately.', 'ACG 2018 rec 11c', 'interp');

    var short = [];
    if (c.growth !== null && c.growth >= 3) short.push('growth ' + growthText(c));
    if (c.newDM) short.push('new-onset or worsening diabetes');
    short.forEach(function (s) { r.find(s.charAt(0).toUpperCase() + s.slice(1), 'wf', 'ACG 2018 rec 10, Fig. 2'); });
    if (c.growth !== null && c.growth >= 3) r.note('ACG gives the growth threshold as >3 mm/year in rec 10 and Table 3, and ≥3 mm/year in Fig. 2. The app uses ≥3.', 'ACG 2018 rec 10, Fig. 2', 'interp');

    if (c.cytoPositive) {
      r.category = 'refer';
      r.headline = 'HGD or cancer on cytology: urgent referral to a multidisciplinary pancreatic group.';
      r.act('Urgent referral to a multidisciplinary pancreatic group.', 'ACG 2018 (concerning cytology)');
      return r;
    }
    if (hr.length) {
      r.category = 'refer';
      r.headline = 'High-risk feature present: EUS ± FNA and/or referral to a multidisciplinary group.';
      r.act('EUS ± FNA and/or referral to a multidisciplinary group.', 'ACG 2018 rec 11');
      if (c.sizeMm !== null && c.sizeMm >= 30 && hr.length === 1) {
        r.surveillance = 'MRI alternating with EUS every 6 months for 3 years, then yearly for 4 years if stable.';
        r.act('If surveillance is chosen: ' + r.surveillance, 'ACG 2018 Fig. 2');
      }
      if (c.age !== null && c.age > 75) r.note('Over 75: reasonable to assess whether surveillance is still useful; individualise for 76–85, including a discussion about surgery.', 'ACG 2018 rec 16');
      return r;
    }
    if (short.length) {
      r.category = 'eus';
      r.headline = 'Rapid growth or new diabetes: short-interval MRI or EUS ± FNA within 6 months.';
      r.act('MRI or EUS ± FNA within 6 months. If stable, MRI in 1 year, then return to size-based surveillance.', 'ACG 2018 rec 10, Fig. 2');
      return r;
    }
    r.category = 'surveillance';
    r.headline = 'No concerning features: surveillance by size.';
    if (!needsSize(r, c)) {
      var s = c.sizeMm;
      r.surveillance = s < 10 ? 'MRI every 2 years for 4 years; if stable, consider lengthening the interval.'
        : s < 20 ? 'MRI yearly for 3 years, then every 2 years for 4 years if stable; then consider lengthening.'
          : s < 30 ? 'MRI or EUS every 6–12 months for 3 years, then MRI yearly for 4 years if stable; then consider lengthening.'
            : 'Consider referral to a multidisciplinary group; MRI alternating with EUS every 6 months for 3 years, then yearly for 4 years.';
      r.act(r.surveillance, 'ACG 2018 rec 14, Fig. 2');
      r.act('MRCP is the preferred surveillance test; use the same modality each time.', 'ACG 2018 rec 13, Fig. 2');
      if (s >= 10 && s < 20 || s >= 20 && s < 30) r.note('ACG Fig. 2 boundaries are drawn as 1–2 cm and 2–3 cm; the app treats them as 10–19.9 mm and 20–29.9 mm.', 'ACG 2018 Fig. 2', 'interp');
    }
    if (c.stableYears !== null && c.stableYears >= 5) r.note('ACG found insufficient evidence to stop surveillance after 5 years in patients who are still surgically fit.', 'ACG 2018 rec 15–16 text');
    if (c.age !== null && c.age > 75) r.act('Over 75: assess whether ongoing surveillance is useful; individualise for 76–85.', 'ACG 2018 rec 16');
    return r;
  }

  // ---------- ASGE 2016 ----------

  function asge(c) {
    var r = new Result('asge', 'ASGE 2016', 'ASGE guideline on the role of endoscopy in cystic pancreatic neoplasms. Covers EUS, FNA and fluid testing only.');
    r.scope = 'ASGE 2016 gives no surgery or surveillance-interval advice.';
    var feats = [];
    if (c.sizeMm !== null && c.sizeMm > 30) feats.push(['Cyst over 3 cm', 'ASGE 2016 rec 1']);
    if (c.anyMn) feats.push(['Epithelial nodule', 'ASGE 2016 rec 1']);
    if (c.mpdMm !== null && c.mpdMm >= 5) feats.push(['Dilated main duct', 'ASGE 2016 rec 1', 'interp']);
    if (c.solid) feats.push(['Suspicious mass', 'ASGE 2016 rec 1']);
    feats.forEach(function (f) { r.find(f[0], 'hr', f[1], f[2]); });
    if (c.mpdMm !== null && c.mpdMm >= 5) r.note('ASGE 2016 does not define a dilated duct. The app uses 5 mm or more.', 'ASGE 2016 rec 1', 'interp');
    if (c.sizeMm === 30) r.note('ASGE says "over 3 cm"; exactly 30 mm is not counted.', 'ASGE 2016 rec 1');

    if (feats.length) {
      r.category = 'eus';
      r.headline = 'EUS-FNA recommended.';
      r.act('EUS-FNA.', 'ASGE 2016 rec 1');
    } else {
      r.category = 'surveillance';
      r.headline = 'EUS-FNA is optional (asymptomatic, under 3 cm, no nodule, mass or dilated duct).';
      r.act('EUS-FNA optional.', 'ASGE 2016 rec 2');
    }
    r.act('Send fluid for CEA, amylase and cytology first.', 'ASGE 2016 rec 3');
    var cytoInconclusive = c.cytology === 'nondiagnostic' || c.cytology === 'atypical' || c.cytology === 'negative';
    var ceaEquivocal = c.cea !== null && c.cea >= 5 && c.cea < 192;
    if (c.eusDone && (cytoInconclusive || ceaEquivocal)) {
      r.act('Cytology and CEA are inconclusive: consider molecular testing if the result would change management.', 'ASGE 2016 rec 4');
    } else {
      r.act('Molecular testing if cytology and CEA are inconclusive and the result would change management.', 'ASGE 2016 rec 4');
    }
    r.act('Give prophylactic antibiotics for EUS-FNA of a cystic lesion.', 'ASGE 2016 rec 5');
    if (c.type === 'md-ipmn' || c.type === 'mixed-ipmn') r.act('ERCP, pancreatoscopy and intraductal US may help in suspected main-duct IPMN.', 'ASGE 2016 rec 6');
    return r;
  }

  // ---------- run all ----------

  // =====================================================================
  // ---------- Follow-up after resection ----------
  // Uses: c.type (final histology), c.grade (lgd|hgd|invasive|''), c.margin, c.extent (partial|total),
  // c.subtype, c.yearsSince, c.remnantCyst (+ the usual size/feature inputs describe the remnant lesion)
  // =====================================================================

  var GRADE_LABEL = { lgd: 'low-grade dysplasia', hgd: 'high-grade dysplasia', invasive: 'invasive carcinoma', '': 'grade not stated' };

  function postBase(id, name, sub) {
    var r = new Result(id, name, sub);
    r.postop = true;
    return r;
  }
  function needGrade(r, c) {
    if (!c.grade) { r.note('Enter the worst grade on final pathology (LGD, HGD or invasive) for a specific schedule.', '', null); return true; }
    return false;
  }
  function cancerFollowUp(r, c, cite) {
    r.category = 'oncology';
    r.headline = 'Invasive carcinoma: follow pancreatic cancer (PDAC) surveillance protocols.';
    r.act('Surveillance as for resected pancreatic ductal adenocarcinoma.', cite);
  }

  function kyotoPost(c) {
    var r = postBase('kyoto', 'Kyoto 2024', 'Postoperative surveillance after resection of IPMN (CQ3, Fig. 5).');
    if (!c.isIpmn) { r.applies = false; r.category = 'not-covered'; r.headline = 'Kyoto 2024 covers IPMN only.'; return r; }
    if (c.grade === 'invasive') {
      cancerFollowUp(r, c, 'Kyoto 2024 Fig. 5 note b');
      r.note('Kyoto says to follow the protocol most used in your country or region for invasive disease.', 'Kyoto 2024 Fig. 5 note b', 'interp');
      return r;
    }
    if (c.extent === 'total') {
      var y = c.yearsSince;
      if (y !== null && y >= 5) {
        r.category = 'stop';
        r.headline = 'Total pancreatectomy for non-invasive IPMN, uneventful for 5 years: IPMN-specific surveillance can stop.';
        r.act('Stop IPMN-specific surveillance.', 'Kyoto 2024 §10, Fig. 5 note c');
      } else {
        r.category = 'surveillance';
        r.headline = 'Total pancreatectomy for non-invasive IPMN: surveillance for 5 years, then it can stop if uneventful.';
        r.surveillance = (c.grade === 'hgd' || c.familyHistory) ? 'Every 6 months (risk factor present).' : 'Every 12 months.';
        r.act(r.surveillance, 'Kyoto 2024 CQ3-2, Fig. 5');
        if (y === null) r.note('Enter years since resection to check the 5-year stopping point.');
      }
      return r;
    }
    needGrade(r, c);
    var risk = c.grade === 'hgd' || c.familyHistory;
    if (c.grade === 'hgd') r.find('High-grade dysplasia in the resected IPMN', 'hr', 'Kyoto 2024 CQ3-4');
    if (c.familyHistory) r.find('Family history of pancreatic cancer', 'hr', 'Kyoto 2024 CQ3-4');
    if (c.margin === 'hgd') r.note('HGD or cancer at the margin: Kyoto recommends considering additional resection.', 'Kyoto 2024 CQ4-6');
    if (c.margin === 'lgd') r.note('LGD at the margin does not by itself justify more resection.', 'Kyoto 2024 CQ4-6');
    r.category = 'surveillance';
    r.headline = risk ? 'Resected IPMN with ' + (c.grade === 'hgd' ? 'HGD' : 'family history of pancreatic cancer') + ': imaging every 6 months while fit.' : 'Resected non-invasive IPMN without risk factors: imaging every 12 months while fit.';
    r.surveillance = risk ? 'Every 6 months.' : 'Every 12 months.';
    r.act(r.surveillance + ' Use MRI, MDCT and/or EUS, plus tumour marker and HbA1c, per local policy.', 'Kyoto 2024 CQ3-2, Fig. 5');
    r.act('Continue as long as the patient is fit for further treatment; the risk keeps rising after 5 years.', 'Kyoto 2024 CQ3-2, §10');
    r.note('After pancreatoduodenectomy or central pancreatectomy, a dilated duct may be anastomotic stenosis rather than progression.', 'Kyoto 2024 CQ3-3');
    return r;
  }

  function fukuokaPost(c) {
    var r = postBase('fukuoka', 'Fukuoka 2017', 'Postoperative surveillance after resection of IPMN. Superseded by Kyoto 2024.');
    if (!c.isIpmn) { r.applies = false; r.category = 'not-covered'; r.headline = 'Fukuoka 2017 covers IPMN only.'; return r; }
    if (c.grade === 'invasive') { cancerFollowUp(r, c, 'Fukuoka 2017 (postoperative surveillance)'); return r; }
    needGrade(r, c);
    var reasons = [];
    if (c.margin === 'hgd') reasons.push('HGD at the margin');
    if (c.familyHistory) reasons.push('family history of pancreatic cancer');
    if (c.subtype && c.subtype !== 'intestinal' && c.subtype !== 'unknown') reasons.push('non-intestinal subtype (' + c.subtype + ')');
    reasons.forEach(function (x) { r.find(x.charAt(0).toUpperCase() + x.slice(1), 'hr', 'Fukuoka 2017 (postoperative surveillance)', 'verify'); });
    r.category = 'surveillance';
    if (reasons.length) {
      r.headline = 'Higher-risk resected IPMN: imaging at least twice a year.';
      r.surveillance = 'At least every 6 months.';
    } else {
      r.headline = 'Resected non-invasive IPMN: imaging every 6–12 months.';
      r.surveillance = 'Every 6–12 months.';
    }
    r.act(r.surveillance, 'Fukuoka 2017 (postoperative surveillance)', 'verify');
    r.act('Continue indefinitely while the patient is fit for surgery.', 'Fukuoka 2017');
    if (!c.subtype || c.subtype === 'unknown') r.note('Fukuoka also treats non-intestinal subtype as higher risk; enter the subtype if known.', 'Fukuoka 2017', null);
    r.note('Post-resection schedule taken from the project rule summary, not the primary PDF (not uploaded).', 'Fukuoka 2017', 'verify');
    return r;
  }

  function europeanPost(c) {
    var r = postBase('european', 'European 2018', 'Follow-up after resection (statement 4.20).');
    var t = c.type;
    if (c.isIpmn) {
      if (c.grade === 'invasive') { cancerFollowUp(r, c, 'European 2018 st. 4.20'); return r; }
      needGrade(r, c);
      var close = c.grade === 'hgd' || t === 'md-ipmn' || t === 'mixed-ipmn';
      r.category = 'surveillance';
      if (close) {
        r.find(c.grade === 'hgd' ? 'High-grade dysplasia' : 'Main-duct involvement', 'hr', 'European 2018 st. 4.20');
        r.headline = (c.grade === 'hgd' ? 'IPMN with HGD' : 'Main-duct IPMN') + ': close follow-up every 6 months for 2 years, then yearly.';
        r.surveillance = 'Every 6 months for the first 2 years, then yearly.';
        if (c.yearsSince !== null) r.surveillance += c.yearsSince < 2 ? ' (currently in the 6-monthly phase)' : ' (now yearly)';
      } else {
        r.headline = 'IPMN with LGD: follow up as for a non-resected IPMN.';
        r.surveillance = 'As for non-resected IPMN: every 6 months in the first year, then yearly.';
      }
      r.act(r.surveillance, 'European 2018 st. 4.20, 4.2');
      r.act('MRI or EUS. Lifelong while the patient is fit and willing to have surgery.', 'European 2018 st. 4.20');
      return r;
    }
    if (t === 'mcn' || t === 'spn' || t === 'scn' || t === 'pnet' || t === 'pseudocyst') {
      r.applies = false; r.category = 'not-covered';
      r.headline = 'No statement on follow-up after resection of ' + TYPE_LABELS[t] + '.';
      r.note('European 2018 gives post-resection advice for IPMN only.', 'European 2018 §4.20, §5–7', 'gap');
      return r;
    }
    r.category = 'not-covered'; r.applies = false; r.headline = 'Choose the final histology.';
    return r;
  }

  function aga2015Post(c) {
    var r = postBase('aga2015', 'AGA 2015', 'Follow-up after resection (recs 9–10).');
    if (['scn', 'spn', 'pnet', 'pseudocyst'].indexOf(c.type) >= 0) { r.applies = false; r.category = 'not-covered'; r.headline = 'AGA 2015 does not cover ' + TYPE_LABELS[c.type] + '.'; return r; }
    if (!c.grade) { needGrade(r, c); r.category = 'not-covered'; r.headline = 'Enter the final pathology grade.'; return r; }
    if (c.grade === 'lgd') {
      r.category = 'stop';
      r.headline = 'No high-grade dysplasia or cancer: no routine surveillance.';
      r.act('No routine surveillance.', 'AGA 2015 rec 10');
      return r;
    }
    r.category = 'surveillance';
    r.find(c.grade === 'hgd' ? 'High-grade dysplasia' : 'Invasive carcinoma', 'hr', 'AGA 2015 rec 9');
    r.headline = (c.grade === 'hgd' ? 'HGD' : 'Invasive cancer') + ' in the resected cyst: MRI of the remaining pancreas every 2 years.';
    r.surveillance = 'MRI every 2 years.';
    r.act(r.surveillance, 'AGA 2015 rec 9');
    if (c.grade === 'invasive') r.note('Cancer follow-up will usually be set by oncology protocols as well.', '', 'interp');
    if (c.extent === 'total') r.note('After total pancreatectomy there is no remaining pancreas to image.', '', 'interp');
    return r;
  }

  function aga2026Post(c) {
    var r = postBase('aga2026', 'AGA 2026 update', 'Clinical Practice Update: surveillance after resection in older adults.');
    if (['scn', 'spn', 'pnet', 'pseudocyst'].indexOf(c.type) >= 0) { r.applies = false; r.category = 'not-covered'; r.headline = 'The AGA 2026 update does not cover ' + TYPE_LABELS[c.type] + '.'; return r; }
    if (!c.grade) { r.category = 'not-covered'; r.headline = 'Enter the final pathology grade.'; return r; }
    if (c.grade === 'invasive') {
      r.category = 'oncology';
      r.headline = 'Cancer: follow oncology guidelines; discuss stopping with oncology after 5 years stable.';
      r.act('Oncology-led follow-up; discuss stopping after 5 years stable.', 'AGA 2026 update');
      return r;
    }
    if (c.grade === 'hgd') {
      r.category = c.comorbid ? 'stop' : 'surveillance';
      r.headline = c.comorbid ? 'HGD, but no longer a candidate for completion pancreatectomy: discuss stopping.' : 'HGD: MRI/MRCP every 6 months for 2 years, then yearly, while a candidate for completion pancreatectomy.';
      if (!c.comorbid) { r.surveillance = 'MRI/MRCP every 6 months for 2 years, then yearly.'; r.act(r.surveillance, 'AGA 2026 update'); }
      return r;
    }
    if (c.comorbid) {
      r.category = 'stop';
      r.headline = 'No HGD or cancer, with significant comorbidity: counsel against routine surveillance.';
      r.act('Counsel against routine surveillance.', 'AGA 2026 update');
      return r;
    }
    r.category = 'surveillance';
    r.headline = 'No HGD or cancer: apply the age-based stopping rules to the remnant, counting time before resection.';
    if (c.age !== null && c.age > 65 && c.stableYears !== null && c.stableYears >= 5) {
      r.category = 'stop';
      r.headline = 'Over 65, no HGD or cancer, stable 5 years (including time before resection): discuss stopping.';
      r.act('Discuss stopping surveillance.', 'AGA 2026 update');
    } else {
      r.act('Discuss stopping after 5 years stable, counting surveillance before the resection. Enter total stable years in "Years stable".', 'AGA 2026 update');
    }
    return r;
  }

  function acgPost(c) {
    var r = postBase('acg', 'ACG 2018', 'Postoperative surveillance (recs 17–20).');
    var t = c.type;
    if (c.comorbid) {
      r.category = 'stop';
      r.headline = 'No longer a surgical candidate: stop surveillance.';
      r.act('Stop surveillance.', 'ACG 2018 rec 15');
      if (c.grade === 'invasive') r.note('Cancer follow-up is a separate oncology decision.', '', 'interp');
      return r;
    }
    if (t === 'scn' || t === 'pseudocyst') {
      r.category = 'stop'; r.headline = 'Benign cyst resected: no follow-up needed.';
      r.act('No follow-up after resection.', 'ACG 2018 rec 17'); return r;
    }
    if (t === 'mcn') {
      if (c.grade === 'invasive') {
        r.category = 'oncology'; r.headline = 'MCN with invasive cancer: pancreatic cancer surveillance for 5 years, then stop.';
        r.act('Standard pancreatic cancer surveillance for 5 years; none after that.', 'ACG 2018 rec 18 text');
      } else {
        r.category = 'stop'; r.headline = 'MCN without cancer: no postoperative surveillance.';
        r.act('No postoperative surveillance.', 'ACG 2018 rec 18');
      }
      return r;
    }
    if (t === 'spn') {
      var done = c.yearsSince !== null && c.yearsSince >= 5;
      r.category = 'surveillance';
      r.headline = 'SPN: imaging yearly for at least 5 years, then stop.';
      r.surveillance = 'Yearly for at least 5 years.';
      r.act(r.surveillance + (done ? ' Five years reached: stopping is reasonable.' : ''), 'ACG 2018 rec 20');
      if (done) r.category = 'stop';
      return r;
    }
    if (t === 'pnet') { r.applies = false; r.category = 'not-covered'; r.headline = 'Cystic neuroendocrine tumours are not addressed.'; return r; }
    // IPMN or unknown
    if (!c.isIpmn) r.scope = 'Applied as for a resected IPMN.';
    if (c.grade === 'invasive') {
      cancerFollowUp(r, c, 'ACG 2018 rec 19 text');
      return r;
    }
    if (c.grade === 'hgd') {
      r.category = 'surveillance';
      r.find('High-grade dysplasia', 'hr', 'ACG 2018 rec 19 text');
      r.headline = 'IPMN with HGD: MRI or EUS every 6 months.';
      r.surveillance = 'MRI or EUS every 6 months.';
      r.act(r.surveillance, 'ACG 2018 rec 19 text');
      return r;
    }
    needGrade(r, c);
    r.category = 'surveillance';
    if (c.remnantCyst && c.sizeMm !== null) {
      r.headline = 'IPMN with low/intermediate-grade dysplasia and an IPMN in the remnant: follow the remnant by size (shortest interval).';
      r.act('Surveillance by the size of the largest remnant IPMN (see remnant box below).', 'ACG 2018 rec 19 text, Fig. 2');
    } else {
      r.headline = 'IPMN with low/intermediate-grade dysplasia, no remnant cyst: MRI every 2 years.';
      r.surveillance = 'MRI every 24 months.';
      r.act(r.surveillance, 'ACG 2018 rec 19 text');
    }
    r.act('All resected IPMNs need postoperative surveillance.', 'ACG 2018 rec 19');
    return r;
  }

  function asgePost(c) {
    var r = postBase('asge', 'ASGE 2016', 'Endoscopy guideline.');
    r.applies = false; r.category = 'not-covered';
    r.headline = 'ASGE 2016 does not address follow-up after resection.';
    if (c.remnantCyst) r.note('For a remnant cyst, ASGE\'s EUS-FNA criteria still apply (see remnant box).', 'ASGE 2016 rec 1–2');
    return r;
  }

  function evaluatePost(c) {
    var k = kyotoPost(c);
    var results = [k, fukuokaPost(c), europeanPost(c), aga2015Post(c), aga2026Post(c), acgPost(c), asgePost(c)];
    if (c.margin === 'hgd' && c.isIpmn) c.notes.push('HGD or cancer at the resection margin: discuss further resection (Kyoto 2024 CQ4-6).');
    // remnant lesion: run the non-resected pathway on it, as a presumed IPMN if the resected lesion was IPMN
    if (c.remnantCyst) {
      var rc = {};
      for (var key in c) rc[key] = c[key];
      rc.type = c.isIpmn ? 'bd-ipmn' : 'unknown';
      rc.isIpmn = c.isIpmn; rc.mucinousPresumed = c.isIpmn;
      rc.notes = [];
      var rk = kyoto(rc);
      var pre = mergeAga([rk, fukuoka(rc), european(rc), aga2015(rc), aga2026(rc, rk), acg(rc), asge(rc)], false);
      results = mergeAga(results, true);
      results.forEach(function (r, i) {
        var p = pre[i];
        if (!p.applies) return;
        r.remnant = { category: p.category, headline: p.headline, surveillance: p.surveillance, findings: p.findings };
      });
      if (c.sizeMm === null) c.notes.push('Remnant cyst ticked: enter its size in "Largest cyst size" to see its pathway.');
      return results;
    }
    return mergeAga(results, true);
  }


  // ---------- AGA: merge the 2015 guideline and the 2026 update into one result ----------
  // The 2026 Clinical Practice Update adds to AGA 2015. Where it gives a verdict (stop, cancer follow-up,
  // or a post-resection HGD schedule), that newer advice leads; otherwise the 2015 guideline leads.
  function mergeAga(list, postop) {
    var g = list[3], u = list[4];
    var m = new Result('aga', 'AGA', 'AGA Institute guideline 2015, with the 2026 Clinical Practice Update on surveillance in older adults and after resection.');
    m.postop = !!postop;
    var uLeads = u.applies && u.category !== 'not-covered' &&
      (u.category === 'stop' || u.category === 'oncology' || (postop && !!u.surveillance) || !g.applies || g.category === 'not-covered');
    if (uLeads && g.applies && g.category === 'surgery') uLeads = false;
    var lead = uLeads ? u : g, other = uLeads ? g : u;
    if (!g.applies && !u.applies) { m.applies = false; }
    m.category = lead.category; m.surveillance = lead.surveillance;
    m.headline = lead.category === 'not-covered' ? lead.headline.replace(/^(AGA 2015|The AGA 2026 update) /, 'AGA ') : lead.headline;
    m.scope = lead.scope || '';
    var seen = {};
    lead.findings.concat(other.findings).forEach(function (x) { if (!seen[x.label]) { seen[x.label] = 1; m.findings.push(x); } });
    lead.actions.forEach(function (x) { m.actions.push(x); });
    if (other.applies && other.category !== 'not-covered' && other.headline && other.headline !== lead.headline) {
      var src = other === u ? '2026 update' : '2015 guideline';
      m.act(src + ': ' + other.headline, other === u ? 'AGA 2026 update' : 'AGA 2015');
      if (other === g && postop && g.surveillance && u.surveillance) m.note('The 2026 update gives a closer schedule than AGA 2015 rec 9 (MRI every 2 years); the app shows the newer advice.', 'AGA 2026 update; AGA 2015 rec 9', 'interp');
    }
    if (uLeads && g.applies && g.surveillance && postop && u.surveillance) m.note('The 2026 update gives a closer schedule than AGA 2015 rec 9 (MRI every 2 years); the app shows the newer advice.', 'AGA 2026 update; AGA 2015 rec 9', 'interp');
    lead.notes.concat(other.notes).forEach(function (x) { m.notes.push(x); });
    if (lead.remnant || other.remnant) m.remnant = lead.remnant || other.remnant;
    var out = list.slice(0, 3).concat([m], list.slice(5));
    return out;
  }

  function evaluate(raw) {
    var c = normalise(raw);
    if (c.resected) return { input: c, results: evaluatePost(c), postop: true };
    var k = kyoto(c);
    var results = mergeAga([k, fukuoka(c), european(c), aga2015(c), aga2026(c, k), acg(c), asge(c)], false);
    if (c.type === 'unknown' && c.fluid.summary === 'Fluid results favour a mucinous cyst.') {
      c.notes.push('Type is set to indeterminate, but the fluid results favour a mucinous cyst. Consider choosing IPMN or MCN.');
    }
    if (c.type === 'unknown' && c.gnas === 'detected') c.notes.push('GNAS is detected, which points to IPMN. Consider choosing an IPMN type.');
    return { input: c, results: results };
  }

  var api = { GRADE_LABEL: GRADE_LABEL, evaluate: evaluate, normalise: normalise, parseSize: parseSize, CATS: CATS, TYPE_LABELS: TYPE_LABELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CystRules = api;
})(this);
