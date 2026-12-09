/*
 * Builds a plain-text Assessment/Plan block from one guideline's result, for pasting into an EMR.
 * Uses only the clinical inputs plus age and sex. Never adds identifiers or dates.
 * Plain ASCII-friendly text: hyphen bullets, no tabs, no markdown.
 */
(function (root) {
  'use strict';

  var REFS = {
    kyoto: 'International evidence-based Kyoto guidelines for IPMN (Ohtsuka et al., Pancreatology 2024)',
    fukuoka: 'International consensus Fukuoka guidelines for IPMN (Tanaka et al., Pancreatology 2017)',
    european: 'European evidence-based guidelines on pancreatic cystic neoplasms (Gut 2018)',
    aga: 'AGA Institute guideline 2015 (Gastroenterology 2015) with the 2026 AGA Clinical Practice Update',
    acg: 'ACG clinical guideline on pancreatic cysts (Am J Gastroenterol 2018)',
    asge: 'ASGE guideline on endoscopy in cystic pancreatic neoplasms (Gastrointest Endosc 2016)'
  };

  var LEVEL_NAMES = {
    hrs: 'High-risk stigmata',
    wf: 'Worrisome features',
    abs: 'Absolute indications for surgery',
    rel: 'Relative indications for surgery',
    hr: 'High-risk features'
  };

  var TYPE_TEXT = {
    'bd-ipmn': 'presumed branch-duct IPMN',
    'md-ipmn': 'presumed main-duct IPMN',
    'mixed-ipmn': 'presumed mixed-type IPMN',
    'mcn': 'presumed mucinous cystic neoplasm',
    'scn': 'presumed serous cystic neoplasm',
    'spn': 'presumed solid pseudopapillary neoplasm',
    'pnet': 'presumed cystic neuroendocrine tumor',
    'pseudocyst': 'presumed pseudocyst',
    'unknown': 'pancreatic cyst of indeterminate type'
  };
  var HISTO_TEXT = {
    'bd-ipmn': 'branch-duct IPMN', 'md-ipmn': 'main-duct IPMN', 'mixed-ipmn': 'mixed-type IPMN',
    'mcn': 'mucinous cystic neoplasm', 'scn': 'serous cystic neoplasm', 'spn': 'solid pseudopapillary neoplasm',
    'pnet': 'cystic neuroendocrine tumor', 'pseudocyst': 'pseudocyst', 'unknown': 'pancreatic cystic lesion'
  };
  var LOC_TEXT = { 'head': 'pancreatic head/uncinate', 'body-tail': 'pancreatic neck/body/tail', 'diffuse': 'multifocal' };
  var GRADE_TEXT = { lgd: 'low/intermediate-grade dysplasia', hgd: 'high-grade dysplasia', invasive: 'invasive carcinoma' };
  var MARGIN_TEXT = { negative: 'negative margin', lgd: 'LGD at margin', hgd: 'HGD/carcinoma at margin' };
  var CYTO_TEXT = {
    'nondiagnostic': 'non-diagnostic', 'negative': 'negative for malignancy', 'atypical': 'atypical',
    'suspicious': 'suspicious for HGD/malignancy', 'positive': 'positive for HGD/adenocarcinoma'
  };

  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function trimDot(s) { return String(s).replace(/\s+$/, '').replace(/\.$/, ''); }
  function mm(v) { return (Math.round(v * 10) / 10) + ' mm'; }

  function patientPhrase(c) {
    var who = c.age !== null ? (c.age >= 90 ? '90+ year-old' : c.age + '-year-old') : 'Patient';
    var sex = c.sex === 'F' ? 'female' : c.sex === 'M' ? 'male' : (c.age !== null ? 'patient' : '');
    return (who + (sex ? ' ' + sex : '')).trim();
  }

  function lesionPhrase(c) {
    var parts = [];
    if (c.sizeMm !== null) parts.push(mm(c.sizeMm));
    parts.push(TYPE_TEXT[c.type] || 'pancreatic cyst');
    var s = parts.join(' ');
    if (c.location && LOC_TEXT[c.location]) s += ' (' + LOC_TEXT[c.location] + ')';
    return s;
  }

  function imagingFacts(c) {
    var f = [];
    if (c.mpdMm !== null) f.push('MPD ' + mm(c.mpdMm));
    if (c.growth !== null) f.push('growth ' + c.growth + ' mm/yr' + (c.growthDerived ? ' (' + c.growthTotalMm + ' mm over ' + c.growthSpanMonths + ' mo)' : ''));
    if (c.mn) f.push('enhancing mural nodule' + (c.mnMm !== null ? ' ' + mm(c.mnMm) : ''));
    if (c.solid) f.push('solid component');
    if (c.thickWall) f.push('thickened/enhancing wall');
    if (c.abruptMpd) f.push('abrupt MPD caliber change with distal atrophy');
    if (c.lymph) f.push('lymphadenopathy');
    if (c.stableYears !== null) f.push('stable on surveillance ' + c.stableYears + ' yr');
    return f;
  }

  function clinicalFacts(c) {
    var f = [];
    if (c.jaundice) f.push('obstructive jaundice');
    if (c.pancreatitis) f.push('acute pancreatitis attributed to cyst');
    if (c.recurrentPancreatitis) f.push('recurrent pancreatitis');
    if (c.newDM) f.push('new-onset/worsening diabetes within 1 yr');
    if (c.symptomatic) f.push('symptoms attributed to cyst');
    if (c.ca199 !== null) f.push('CA19-9 ' + c.ca199 + ' U/mL');
    else if (c.ca199Elevated) f.push('CA19-9 elevated');
    if (c.familyHistory) f.push('family history of pancreatic cancer');
    if (c.comorbid) f.push('significant comorbidity / not a surgical candidate');
    return f;
  }

  function eusFacts(c) {
    var f = [];
    if (c.sizeEus !== null) f.push('size ' + mm(c.sizeEus));
    if (c.eusMn) f.push('mural nodule' + (c.eusMnMm !== null ? ' ' + mm(c.eusMnMm) : ''));
    if (c.eusMpdInvolved) f.push('MPD involvement suspected');
    if (c.cea !== null) f.push('CEA ' + c.cea + ' ng/mL');
    if (c.glucose !== null) f.push('glucose ' + c.glucose + ' mg/dL');
    if (c.amylase !== null) f.push('amylase ' + c.amylase + ' U/L');
    if (c.lipase !== null) f.push('lipase ' + c.lipase + ' U/L');
    if (c.cytology && c.cytology !== 'not-done') f.push('cytology ' + CYTO_TEXT[c.cytology]);
    var mol = [];
    [['KRAS', c.kras], ['GNAS', c.gnas], ['VHL', c.vhl], ['TP53/SMAD4/CDKN2A/PIK3CA', c.hgdMut]].forEach(function (p) {
      if (p[1] === 'detected') mol.push(p[0] + ' mutation detected');
      else if (p[1] === 'not-detected') mol.push(p[0] + ' not detected');
    });
    return f.concat(mol);
  }

  function plain(t) {
    return String(t).replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[–—]/g, '-').replace(/±/g, '+/-').replace(/§/g, 'sec. ')
      .replace(/·/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/favour/g, 'favor').replace(/tumour/g, 'tumor')
      .replace(/ \(calculated from the prior size\)/g, '');
  }

  function findingLines(findings, id) {
    var groups = {}, order = [];
    findings.forEach(function (x) {
      if (!groups[x.level]) { groups[x.level] = []; order.push(x.level); }
      groups[x.level].push(trimDot(x.label));
    });
    return order.map(function (lv) {
      var name = (id === 'acg' && lv === 'wf') ? 'Short-interval surveillance triggers' : (LEVEL_NAMES[lv] || 'Features');
      return name + ': ' + groups[lv].join('; ') + '.';
    });
  }

  /**
   * @param ev   result of CystRules.evaluate()
   * @param id   guideline id (kyoto, fukuoka, european, aga, acg, asge)
   * @param opts { cite: boolean, cds: boolean }
   */
  function build(ev, id, opts) {
    opts = opts || {};
    var c = ev.input;
    var r = ev.results.filter(function (x) { return x.id === id; })[0];
    if (!r) return '';
    var L = [];
    var gname = r.name;

    L.push('ASSESSMENT:');
    var first;
    if (c.resected) {
      first = patientPhrase(c) + ' s/p ' + (c.extent === 'total' ? 'total' : 'partial') + ' pancreatectomy for ' + (HISTO_TEXT[c.type] || 'pancreatic cystic lesion');
      var path = [];
      if (c.grade) path.push(GRADE_TEXT[c.grade]);
      if (c.margin && MARGIN_TEXT[c.margin]) path.push(MARGIN_TEXT[c.margin]);
      if (c.subtype && c.subtype !== 'unknown') path.push(c.subtype + ' subtype');
      if (path.length) first += ' (' + path.join(', ') + ')';
      if (c.yearsSince !== null) first += ', ' + c.yearsSince + ' yr post-resection';
      first += '.';
      L.push(first);
      if (c.remnantCyst) {
        var rem = 'Remnant pancreas: ' + (c.sizeMm !== null ? mm(c.sizeMm) + ' ' : '') + 'cyst';
        var imf = imagingFacts(c);
        if (imf.length) rem += '; ' + imf.join(', ');
        L.push(rem + '.');
      }
    } else {
      first = patientPhrase(c) + ' with ' + lesionPhrase(c) + '.';
      L.push(first);
      var im = imagingFacts(c);
      if (im.length) L.push('Imaging: ' + im.join(', ') + '.');
    }
    var cl = clinicalFacts(c);
    if (cl.length) L.push('Clinical: ' + cl.join(', ') + '.');
    if (c.eusDone) {
      var eu = eusFacts(c);
      L.push('EUS' + (c.cea !== null || c.cytology !== 'not-done' ? '-FNA' : '') + ': ' + (eu.length ? eu.join(', ') : 'performed') + '.');
    }
    if (!c.resected && c.fluid && c.fluid.summary) L.push(c.fluid.summary);
    if (r.findings.length) {
      L.push('Per ' + gname + ':');
      findingLines(r.findings, id).forEach(function (x) { L.push('- ' + x); });
    } else if (r.applies && r.category !== 'not-covered') {
      L.push('No ' + (id === 'european' ? 'indications for surgery' : id === 'kyoto' || id === 'fukuoka' ? 'high-risk stigmata or worrisome features' : 'high-risk features') + ' per ' + gname + '.');
    }
    if (r.remnant && r.remnant.findings.length) {
      L.push('Remnant cyst features: ' + r.remnant.findings.map(function (x) { return trimDot(x.label); }).join('; ') + '.');
    }

    L.push('');
    L.push('PLAN (' + gname + '):');
    if (!r.applies || r.category === 'not-covered') {
      L.push('- ' + trimDot(r.headline) + '.');
      L.push('- Consider another guideline for this scenario.');
    } else {
      L.push('- ' + trimDot(r.headline) + '.');
      var seen = {};
      var head = trimDot(r.headline).toLowerCase();
      seen[head] = 1;
      r.actions.forEach(function (a) {
        var t = trimDot(a.text);
        if (seen[t.toLowerCase()] || head.indexOf(t.toLowerCase()) >= 0) return;
        seen[t.toLowerCase()] = 1;
        L.push('- ' + t + '.' + (opts.cite && a.cite ? ' [' + a.cite + ']' : ''));
      });
      if (r.surveillance && !seen[trimDot(r.surveillance).toLowerCase()] && !r.actions.some(function (a) { return a.text.indexOf(trimDot(r.surveillance)) >= 0; })) {
        L.push('- Surveillance: ' + trimDot(r.surveillance) + '.');
      }
      if (r.remnant) {
        L.push('- Remnant cyst: ' + trimDot(r.remnant.headline) + '.' + (r.remnant.surveillance ? ' Surveillance: ' + trimDot(r.remnant.surveillance) + '.' : ''));
      }
    }
    if (opts.cite) L.push('Reference: ' + REFS[id] + '.');
    if (opts.cds) L.push('Recommendation generated with guideline-based clinical decision support; reviewed and individualized by the treating clinician.');
    return plain(L.join('\n'));
  }

  var api = { build: build, REFS: REFS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CystAP = api;
})(this);
