const R = require('../rules.js');
const cases = {
 small: {age:60, type:'bd-ipmn', size:'1.2 cm'},
 wf32: {age:70, type:'bd-ipmn', size:'32 mm', mpdMm:6},
 hrs: {age:70, type:'bd-ipmn', size:'25', mn:true, mnMm:7},
 relComorb: {age:80, type:'bd-ipmn', size:'42mm', comorbid:true},
 stable: {age:78, type:'bd-ipmn', size:'14 mm', stableYears:6},
 mcn: {age:45, sex:'F', type:'mcn', size:'4.5 cm'},
 unknownFluid: {age:55, type:'unknown', size:'2.1 x 1.8 cm', eusDone:true, cea:450, glucose:20, kras:'detected', gnas:'detected', amylase:3000, cytology:'nondiagnostic'},
 growth: {age:66, type:'bd-ipmn', size:'18', priorSize:'12', priorMonths:24},
};
for (const [n,raw] of Object.entries(cases)) {
  const {input,results} = R.evaluate(raw);
  console.log('\n=== '+n+' size='+input.sizeMm+' growth='+input.growth, input.notes);
  for (const r of results) console.log(`  ${r.name.padEnd(16)} [${r.category}] ${r.headline} | ${r.surveillance}`);
  if (n==='unknownFluid') console.log(input.fluid);
}
