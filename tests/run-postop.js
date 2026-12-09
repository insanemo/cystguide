const R = require('../rules.js');
const cases = {
 lgdPartial: {status:'resected', type:'bd-ipmn', grade:'lgd', age:70, yearsSince:1},
 hgd: {status:'resected', type:'bd-ipmn', grade:'hgd', age:66, yearsSince:3, margin:'negative', subtype:'pancreatobiliary'},
 invasive: {status:'resected', type:'mixed-ipmn', grade:'invasive', age:60},
 totalLgd6y: {status:'resected', type:'bd-ipmn', grade:'lgd', extent:'total', yearsSince:6},
 mcn: {status:'resected', type:'mcn', grade:'hgd'},
 spn: {status:'resected', type:'spn', yearsSince:6, grade:'lgd'},
 remnant: {status:'resected', type:'bd-ipmn', grade:'lgd', remnantCyst:true, size:'15 mm', age:72},
 remnantWF: {status:'resected', type:'bd-ipmn', grade:'lgd', remnantCyst:true, size:'32 mm', mpdMm:7, age:72},
};
for (const [n,raw] of Object.entries(cases)) {
  const {input,results} = R.evaluate(raw);
  console.log('\n=== '+n, input.notes);
  for (const r of results) console.log(`  ${r.name.padEnd(16)} [${r.category}] ${r.headline} | ${r.surveillance}${r.remnant?' || REM ['+r.remnant.category+'] '+r.remnant.headline:''}`);
}
