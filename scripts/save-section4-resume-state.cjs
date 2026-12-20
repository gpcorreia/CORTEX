// Preserve the latest checkpoint instead of resetting it to a historical run.
const fs = require('node:fs');
const file = 'tmp/section4-visual-integration/projects/liviara-test-nl-nl/run/section4-research-state.json';
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
console.log(JSON.stringify({status:state.status,comparison:state.currentComparison,next:state.next}));
