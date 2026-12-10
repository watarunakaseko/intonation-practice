#!/usr/bin/env python3
"""Match Dorico PDF barlines/noteheads to the printed full-score MusicXML."""
import argparse
from collections import defaultdict
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
from statistics import median
from xml.etree import ElementTree as ET

import fitz


ROOT = Path(__file__).resolve().parents[1] / 'basics'
CLEFS = {'G': 4 * 7 + 4, 'F': 3 * 7 + 3, 'C': 4 * 7}
NOTEHEADS = {'cccc': 'filled', 'cccccccc': 'hollow', 'ccccccccccc': 'hollow'}


def read_notation(path, measures):
    root = ET.parse(path).getroot()
    parts = root.findall('part')
    if root.tag != 'score-partwise' or not parts:
        raise ValueError('Expected full-score MusicXML')
    notation = [defaultdict(list) for _ in measures]
    systems = {}
    staff_base = 0
    for part_index, part in enumerate(parts):
        divisions, staff_count, clefs = 1, 1, {}
        bars = part.findall('measure')
        if len(bars) != len(measures):
            raise ValueError('MusicXML and keyboard data have different lengths')
        page, system = 1, 1
        for index, measure in enumerate(bars):
            if measure.get('number') != str(index+1):
                raise ValueError(f'Unsupported measure number {measure.get("number")}')
            layout = measure.find('print')
            if layout is not None and index:
                if layout.get('new-page') == 'yes':
                    page += 1
                    system = 1
                elif layout.get('new-system') == 'yes':
                    system += 1
            if part_index == 0:
                systems.setdefault((page, system), []).append(index+1)
            staff_count = max(staff_count, int(measure.findtext('./attributes/staves', '1')))
            divisions = int(measure.findtext('./attributes/divisions', str(divisions)))
            for clef in measure.findall('./attributes/clef'):
                clefs[int(clef.get('number', '1'))] = (clef.findtext('sign'), int(clef.findtext('line')))
            cursor = onset = Fraction(0)
            for item in measure:
                delta = Fraction(int(item.findtext('duration', '0')), divisions)
                if item.tag in ('backup', 'forward'):
                    cursor += delta if item.tag == 'forward' else -delta
                if item.tag != 'note' or item.find('grace') is not None:
                    continue
                if item.find('chord') is None:
                    onset = cursor
                    cursor += delta
                pitch = item.find('pitch')
                if pitch is None or item.get('print-object') == 'no':
                    continue
                if not 0 <= onset < onset + delta <= measures[index][1]:
                    raise ValueError(f'Invalid score timing at measure {index+1}')
                staff = int(item.findtext('staff', '1'))
                sign, line = clefs[staff]
                steps = (int(pitch.findtext('octave')) * 7 + 'CDEFGAB'.index(pitch.findtext('step'))
                         - CLEFS[sign] + 2 * (line-1))
                kind = 'hollow' if item.findtext('type') in ('whole', 'half', 'breve') else 'filled'
                notation[index][staff_base+staff-1].append((onset, kind, steps))
        staff_base += staff_count
    return notation, systems, staff_base


def clusters(values, distance):
    groups = []
    for value in sorted(values):
        if not groups or value-groups[-1][-1] > distance:
            groups.append([value])
        else:
            groups[-1].append(value)
    return groups


def staff_anchors(symbols, events, lines):
    top, bottom = lines[0].y0, lines[-1].y1
    thickness = lines[-1].height
    spacing = (bottom-top-thickness)/8
    expected = sorted((t, kind, bottom-thickness/2-step*spacing) for t, kind, step in events)
    found = [(x, kind, y) for x, kind, y in symbols
             if any(k == kind and abs(yy-y) < .6 for _, k, yy in expected)]
    if len(found) != len(expected):
        return []
    groups = defaultdict(list)
    for t, kind, y in expected:
        groups[t].append((kind, y))
    anchors = []
    for time, want in sorted(groups.items()):
        head, found = found[:len(want)], found[len(want):]
        pitches = sorted((kind, y) for _, kind, y in head)
        if (head[-1][0]-head[0][0] > 5 or
                any(a != c or abs(b-d) >= .6 for (a, b), (c, d) in zip(sorted(want), pitches))):
            return []
        anchors.append((time, median(x for x, _, _ in head)))
    return anchors


def page_geometry(page, systems, notation, measures, staff_count):
    paths = page.get_drawings()
    lines = sorted((p['rect'] for p in paths if p['rect'].width > page.rect.width*.35
                    and 0 < p['rect'].height < .75), key=lambda r: r.y0)
    if len(lines) != len(systems)*staff_count*5:
        raise ValueError(f'Cannot identify all staff lines on PDF page {page.number+1}')
    heads = []
    for path in paths:
        rect = path['rect']
        if path['type'] == 'f' and 3.7 < rect.width < 6.8 and 3.3 < rect.height < 4.2:
            kind = NOTEHEADS.get(''.join(item[0] for item in path['items']))
            if kind:
                heads.append(((rect.x0+rect.x1)/2, kind, (rect.y0+rect.y1)/2))
    heads.sort()
    norm_x = lambda x: round(x/page.rect.width, 6)
    norm_y = lambda y: round(y/page.rect.height, 6)
    words = page.get_text('words')
    result = {}
    for system, numbers in enumerate(systems):
        start = system*staff_count*5
        staff = [lines[i:i+5] for i in range(start, start+staff_count*5, 5)]
        for row in staff:
            gaps = [b.y0-a.y0 for a,b in zip(row,row[1:])]
            if not 2 < min(gaps) <= max(gaps) < 6 or max(gaps)-min(gaps) > .35:
                raise ValueError(f'Unrecognised staff spacing on PDF page {page.number+1}')
        left, top, bottom = staff[0][0].x0, staff[0][0].y0, staff[-1][-1].y1
        vertical = {(r.x0+r.x1)/2: r.width for p in paths if .06 < (r:=p['rect']).width < 3
                    and r.height > 4*(staff[0][-1].y1-top) and abs(r.y0-top) < 1 and r.x0 > left+10}
        # Heavy–light is a repeat start, not the preceding measure's end.
        ends = [group[-1] for group in clusters(vertical, 4)
                if not (len(group) == 2 and vertical[group[0]] > 1 and vertical[group[-1]] < 1)]
        if len(ends) != len(numbers):
            raise ValueError(f'Cannot reconcile the barlines on PDF page {page.number+1}: {len(ends)} vs {len(numbers)}')
        # Keep the staff names, headers and markings, including ledger notes.
        lower = lines[start+staff_count*5].y0 if system+1 < len(systems) else page.rect.height
        upper = lines[start-1].y1 if system else 0
        crop = [0, norm_y(min(top-16, (top+upper)/2) if system else min(top-16, 12)),
                1, norm_y(min(bottom+37, (lower+bottom)/2) if system+1 < len(systems) else min(bottom+37, lower))]
        for number, right in zip(numbers, ends):
            points = defaultdict(list)
            for i, events in notation[number-1].items():
                for time, x in staff_anchors([head for head in heads if left+1 < head[0] < right-1], events, staff[i]):
                    points[time].append(x)
            expected = {t for events in notation[number-1].values() for t, _, _ in events}
            confirmed = [(float(t), norm_x(median(xs))) for t, xs in sorted(points.items())
                         if max(xs)-min(xs) < 3.5]
            complete = len(confirmed) == len(expected) and all(a[1] < b[1] for a, b in zip(confirmed, confirmed[1:]))
            if complete and confirmed:
                confirmed.append((measures[number-1][1], norm_x(right)))
            else:
                confirmed = []
            geometry = {'page': page.number+1, 'system': system+1,
                        'box': [norm_x(left), norm_y(top), norm_x(right), norm_y(bottom)],
                        'crop': crop, 'points': confirmed}
            # Reuse the printed number, when Dorico placed one just above this barline.
            labels = [word for word in words if word[4] == str(number)
                      and abs(word[0]-left) < 3 and word[2] < right
                      and 0 < top-word[3] < 10 and norm_y(word[1]) >= crop[1]]
            if len(labels) == 1:
                a, b, c, d = labels[0][:4]
                geometry['numberBox'] = [norm_x(a), norm_y(b), norm_x(c), norm_y(d)]
            result[str(number)] = geometry
            left = right
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('musicxml', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    metadata = json.loads((ROOT / 'conductor.json').read_text())
    score = json.loads((ROOT / 'score.json').read_text())
    source = ROOT / metadata['file']
    digest = sha256(source.read_bytes()).hexdigest()
    if digest != metadata['sha256'] or metadata['playbackRevision'] != score['revision']:
        raise ValueError('Update conductor.json before generating new guide coordinates')
    notation, systems, staff_count = read_notation(args.musicxml, score['measures'])
    coords = {}
    with fitz.open(source) as pdf:
        for entry in metadata['pages']:
            numbered = [numbers for (page, _), numbers in systems.items() if page == entry['number']]
            if not numbered or numbered[0][0] != entry['first']:
                raise ValueError(f'MusicXML page break differs from the PDF manifest at {entry["number"]}')
            coords.update(page_geometry(pdf[entry['page']-1], numbered, notation, score['measures'], staff_count))
    if list(coords) != [str(i) for i in range(1, len(score['measures'])+1)]:
        raise ValueError('Guide data does not cover the complete score in printed order')
    data = {'schema': 2, 'pdfSha256': digest, 'playbackRevision': score['revision'], 'measures': coords}
    target = ROOT / 'conductor-guides.json'
    content = json.dumps(data, ensure_ascii=False, separators=(',', ':'))+'\n'
    if args.check:
        if target.read_text() != content:
            raise ValueError('Guide coordinates are out of date')
    else:
        target.write_text(content, encoding='utf-8')
    missing = [int(number) for number, data in coords.items() if not data['points']]
    noteheads = sum(max(0, len(value['points'])-1) for value in coords.values())
    print(f'{len(coords)} measures, {noteheads} confirmed onset columns. Measures without an exact guide: {missing}')


if __name__ == '__main__':
    main()
