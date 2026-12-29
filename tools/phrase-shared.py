"""Export the same voice profiles, notation and ratios without loading the home UI."""
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1]
source = (root/'index.html').read_text()
output = root/'lab/phrase/shared.mjs'
data = '// Generated from index.html by tools/phrase-shared.py. Do not edit.\n'
for key in ['STAFF_INSTRUMENTS','bandGroups','bandDefaults','bandShortNames','keyboardJustRatios',
            'instrumentVoiceAliases','INSTRUMENT_VOICES']:
    data += 'export ' + re.search(r'^const '+key+r'=.*?;$',source,re.M|re.S)[0]+'\n'
data += 'export ' + re.search(r'^function instrumentCoefficients.*?^}',source,re.M|re.S)[0]+'\n'
data += '''export function profileFor(id) {
  return INSTRUMENT_VOICES.find(v=>v.id===(instrumentVoiceAliases[id]||id))
}
'''
if '--check' in sys.argv:
    assert output.read_text()==data, 'Regenerate with python tools/phrase-shared.py'
else:
    output.write_text(data)
