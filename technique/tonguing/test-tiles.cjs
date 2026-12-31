// Read the production event lists without loading images or the application.
const {readFileSync} = require('node:fs');
const html = readFileSync(require('node:path').join(__dirname,'../../index.html'),'utf8');
const {tiles,simple} = JSON.parse(html.match(/^const RHYTHM_DATA = (.*);$/m)[1]);
module.exports = Object.fromEntries(simple.map(id => {
  const {events,source,dur} = tiles[id];
  return [id,{events,source,dur}];
}));
