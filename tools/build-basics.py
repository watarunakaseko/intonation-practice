#!/usr/bin/env python3
"""Compile the provided concert-pitch keyboard part and verify it against the score."""
import argparse
from collections import Counter
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import unicodedata
from xml.etree import ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
PITCHES = dict(zip('CDEFGAB', (0, 2, 4, 5, 7, 9, 11)))
TONICS = {'c': 0, 'cis': 1, 'des': 1, 'd': 2, 'es': 3, 'e': 4, 'fes': 4, 'f': 5,
          'fis': 6, 'ges': 6, 'g': 7, 'gis': 8, 'as': 8, 'a': 9, 'b': 10, 'h': 11, 'ces': 11}
TONAL = re.compile(r'^([A-Za-z]+)(?: \([A-Za-z]+\))? (dur|moll)(?: \([135]\))?$')


def parse(path):
    root = ET.parse(path).getroot()
    if root.tag != 'score-partwise':
        raise ValueError('Expected score-partwise MusicXML')
    keys = [p.get('id') for p in root.findall('./part-list/score-part') if p.findtext('part-name') == 'Keyboard']
    if len(keys) != 1:
        raise ValueError('Expected one Keyboard part')
    part = next(p for p in root.findall('./part') if p.get('id') == keys[0])
    tempos = {int(e.get('tempo')) for e in root.iter('sound') if e.get('tempo')}
    if len(tempos) != 1:
        raise ValueError('This dataset requires one MusicXML tempo throughout')
    tempo = tempos.pop()
    notes, raw, measures, words, repeats = [], [], [], {}, []
    offset, divisions = Fraction(0), 1
    meter = [4, 4]
    ties = {}
    for index, measure in enumerate(part.findall('measure'), 1):
        if measure.get('number') != str(index):
            raise ValueError(f'Unsupported measure numbering at {index}')
        words[index] = [' '.join(e.text.split()) for e in measure.findall('./direction/direction-type/words') if e.text]
        divisions = int(measure.findtext('./attributes/divisions', divisions))
        time = measure.find('./attributes/time')
        if time is not None:
            meter = [int(time.findtext('beats')), int(time.findtext('beat-type'))]
        length = Fraction(meter[0] * 4, meter[1])
        cursor = onset = Fraction(0)
        for item in measure:
            if item.tag in ('backup', 'forward'):
                cursor += Fraction(int(item.findtext('duration')), divisions) * (1 if item.tag == 'forward' else -1)
            if item.tag != 'note':
                continue
            if item.find('grace') is not None or item.find('unpitched') is not None:
                raise ValueError(f'Unsupported keyboard notation at measure {index}')
            duration = Fraction(int(item.findtext('duration')), divisions)
            if item.find('chord') is None:
                onset = cursor
                cursor += duration
            if item.find('rest') is not None:
                continue
            p = item.find('pitch')
            midi = (1 + int(p.findtext('octave'))) * 12 + PITCHES[p.findtext('step')] + int(p.findtext('alter', '0'))
            start, end = offset + onset, offset + onset + duration
            if not 0 <= onset < onset + duration <= length:
                raise ValueError(f'Note outside measure {index}')
            kinds = tuple(sorted(t.get('type') for t in item.findall('tie')))
            raw.append((start, end, midi, kinds))
            key = (item.findtext('staff', '1'), item.findtext('voice', '1'), midi)
            if 'stop' in kinds:
                note = ties.pop(key)
                if note[1] != start:
                    raise ValueError(f'Noncontiguous tie at {index}')
                note[1] = end
            else:
                note = [start, end, midi]
                notes.append(note)
            if 'start' in kinds:
                if key in ties:
                    raise ValueError(f'Overlapping ties at {index}')
                ties[key] = note
        for repeat in measure.findall('./barline/repeat'):
            repeats.append([index, repeat.get('direction'), repeat.get('times')])
        measures.append([offset, length, *meter])
        offset += length
    if ties:
        raise ValueError('Unclosed tie in keyboard part')
    return { 'part': keys[0], 'version': root.get('version'), 'parts': len(root.findall('part')),
             'tempo': tempo, 'raw': Counter(raw), 'notes': sorted(notes), 'measures': measures,
             'words': words, 'repeats': repeats }


def pdf_contents(path):
    result = subprocess.run(['pdftotext', '-layout', str(path), '-'], check=True, text=True, capture_output=True)
    pages = result.stdout.split('\f')[:-1]
    score = []
    for physical, page in enumerate(pages, 1):
        normalized = unicodedata.normalize('NFKC', page)
        footer = re.search(r'^\s*-\s*(\d+)[ \t]*-\s*$', normalized, re.M)
        if footer is None:
            continue
        number = int(footer[1])
        head = '\n'.join(line.strip() for line in normalized.splitlines() if line.strip())
        start = re.search(r'^(\d{1,3})(?:\s|$)', head, re.M)
        score.append({'number': number, 'page': physical, 'first': 1 if number == 1 else int(start[1]), 'text': normalized})
    if [p['number'] for p in score] != list(range(1, len(score) + 1)):
        raise ValueError('Score page footer numbers are not consecutive')
    return pages, score


def compile_curriculum(config, solo, full, pdf):
    for name in ('version', 'tempo', 'raw', 'notes', 'measures', 'repeats'):
        if solo[name] != full[name]:
            raise ValueError(f'Keyboard data differs between XML exports: {name}')
    pages, score = pdf_contents(pdf)
    categories = config['categories']
    total = len(solo['measures'])
    starts = {page['first']: page for page in score}
    accidental = []
    for i, cat in enumerate(categories):
        first = cat['first']
        last = categories[i+1]['first'] - 1 if i+1 < len(categories) else total
        cat['last'] = last
        cat['title'] = next(w for w in solo['words'][first] if not TONAL.match(w) and w != 'Play 3 times')
        cat['page'] = starts[first]['number']
        expected_name = re.sub(r'\s+', '', cat['title'])
        page_text = re.sub(r'\s+', '', starts[first]['text'])
        if expected_name not in page_text:
            raise ValueError(f'Category heading differs at printed page {cat["page"]}: {cat["title"]}')
        keys = []
        for n in range(first, last+1):
            for w in solo['words'][n]:
                key = TONAL.match(w)
                if not key:
                    continue
                label = re.sub(r' \([135]\)$', '', w)
                root = TONICS[key[1].lower()]
                peer = next(p for p in reversed(score) if p['first'] <= n)
                if label not in ' '.join(peer['text'].split()):
                    accidental.append([n, label, peer['number']])
                keys.append({'first': n, 'name': label, 'root': root, 'mode': key[2]})
        cat['keys'] = keys
        for j, key in enumerate(keys):
            key['last'] = keys[j+1]['first'] - 1 if j+1 < len(keys) else last
        if cat.get('repetitions'):
            repeats = [item[:2] for item in solo['repeats'] if first <= item[0] <= last]
            if len(repeats) != len(keys)*2:
                raise ValueError('Printed repeated sections and XML repeat barlines disagree')
            for j, key in enumerate(keys):
                (a, forward), (b, backward) = repeats[j*2:j*2+2]
                if forward != 'forward' or backward != 'backward' or not a <= key['first'] <= b:
                    raise ValueError('A repeated section cannot be matched to its printed key')
                if a != key['first']:
                    print(f'{key["name"]}: label at {key["first"]}, XML repeat starts at {a}')
                key.update(first=a, last=b)
            if sum(p['text'].count('Play 3 times') for p in score if first <= p['first'] <= last) != len(keys):
                raise ValueError('Printed play-three-times indications do not cover the repeated keys')
    measures = [[float(a), float(b), c, d] for a,b,c,d in solo['measures']]
    notes = [[float(a), float(b), c] for a,b,c in solo['notes']]
    total_beats = sum(sum(measures[n-1][1] for n in range(cat['first'], cat['last']+1)) * cat.get('repetitions',1) for cat in categories)
    duration = round(total_beats * 60 / solo['tempo'])
    if not re.search(rf'Total\s+{duration//60}:{duration%60:02d}', '\n'.join(pages)):
        raise ValueError('Compiled playback duration does not agree with the printed contents')
    data = {**config, 'bpm': solo['tempo'], 'seconds': duration, 'measures': measures, 'notes': notes,
            'pages': [{k: v for k,v in page.items() if k!='text'} for page in score]}
    data['revision'] = sha256(json.dumps(data, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:12]
    print(f'{total} measures / {len(categories)} categories / {total_beats:g} quarter beats / {duration//60}:{duration%60:02d}')
    print(f'PDF pages: {len(pages)}, numbered score pages: {len(score)}; keyboard MIDI entries: {sum(solo["raw"].values())}, tied events: {len(notes)}')
    print(f'Keyboard identity: {solo["part"]} in standalone, {full["part"]} of {full["parts"]} parts in full score')
    print('Keys that need visual PDF verification:', accidental)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('keyboard', type=Path)
    parser.add_argument('full', type=Path)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    config = json.loads((ROOT/'basics/curriculum.json').read_text())
    data = compile_curriculum(config, parse(args.keyboard), parse(args.full), args.pdf)
    encoded = json.dumps(data, ensure_ascii=False, separators=(',', ':'))+'\n'
    outfile = ROOT/'basics/score.json'
    if args.check:
        if outfile.read_text() != encoded:
            raise ValueError('Generated data differs from the supplied sources')
    else:
        outfile.write_text(encoded)


if __name__ == '__main__':
    main()
