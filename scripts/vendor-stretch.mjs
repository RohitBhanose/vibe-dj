// Copies the WebAssembly core out of the signalsmith-stretch package, without the worklet wrapped around it.
import { readFileSync, writeFileSync } from 'node:fs';

const source = readFileSync('node_modules/signalsmith-stretch/SignalsmithStretch.mjs', 'utf8');
const core = source.slice(source.indexOf('var SignalsmithStretch = (() => {'), source.indexOf('if (typeof exports ==='));
const note = '// Signalsmith Stretch 1.3.2, MIT licence, (c) Geraint Luff / Signalsmith Audio Ltd.\n'
  + '// The WebAssembly core only, taken unchanged from the npm package "signalsmith-stretch" by scripts/vendor-stretch.mjs.\n';
writeFileSync('src/audio/vendor/signalsmith-core.js', `${note}${core}export default SignalsmithStretch;\n`);
