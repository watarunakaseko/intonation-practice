import assert from 'node:assert/strict';
import test from 'node:test';
import tiles from './test-tiles.cjs';
import {patterns, presets, createDrill, meterInfo, mixedGroups, allPatterns, techniqueGroups} from './patterns.mjs';
import {planPractice} from './practice.mjs';
import {defaults,prepare as prepareSettings,sharedSettings,expandSettings} from './settings.mjs';
import '../../audio/metronome.js'; // Pure grid math only, no audio engine.

const grid = globalThis.UTMetronome;
const concertNames = 'A Ais As B C Ces Cis D Des Dis E Eis Es F Fes Fis G Ges Gis H His'.split(' ');
const prepare = (s,seed) => prepareSettings(s,seed,concertNames);
const meters = ['2/4','3/4','4/4','6/8'];
const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-7, a + ' ≠ ' + b);
const drill = createDrill({selected:['T','K','TK','KT'],order:'sequence'});
const cycle = (d,n) => Array.from({length:n},(_,i) => d.measure(i).map(b => b.pattern)).flat();

test('four complete groups, all presets and every fixed drill', () => {
  let group = [''];
  for (let i = 1; i <= 4; i++) {
    group = group.flatMap(p => [p+'T',p+'K']);
    assert.deepEqual(patterns.filter(p => p.length === i),group);
  }
  assert.equal(new Set(patterns).size,30);
  assert.deepEqual(presets.all,patterns);
  assert.deepEqual(presets.none,[]);
  for (const pattern of patterns) {
    const d = createDrill({selected:[pattern]});
    assert.deepEqual(cycle(d,3),Array(12).fill(pattern));
  }
  for (const selected of Object.values(presets)) {
    if (!selected.length) continue;
    for (const order of ['fixed','sequence','progressive','random']) {
      for (const change of ['bar','beat']) {
        const d = createDrill({selected,order,change},428);
        assert.ok(cycle(d,40).every(p => selected.includes(p)));
        if (change === 'bar') assert.equal(new Set(cycle(d,1)).size,1);
      }
    }
  }
});

test('techniques offer only the preset consonants on compatible rhythms; v1 ids round-trip', () => {
  const single = ['T','TT','TTT','TTTT','20-TTT','21-TTT','22-TTT','15-TT','16-TT'];
  const expected = {
    single, k:single.map(id => id.replaceAll('T','K')),
    double:['TK','KT','TKTK','KTKT','15-TK','15-KT','16-TK','16-KT'],
    triple:['','20-','21-','22-'].flatMap(prefix => ['TTK','TKT','KTT'].map(p => prefix+p)),
    mixed:['T','K','TK','KT','TTK','TKT','TKTK','KTKT','20-TTK','20-TKT','21-TTK','21-TKT',
      '22-TTK','22-TKT','15-TK','15-KT','16-TK','16-KT']
  };
  for (const meter of meters) for (const [key,ids] of Object.entries(expected)) {
    const groups = techniqueGroups(key,meter);
    const selected = groups.flatMap(group => group.ids);
    assert.deepEqual(selected,meter === '6/8' ? presets[key] : ids);
    assert.ok(groups.every(({tile,ids}) => ids.length && (!tile ||
      ids.every(id => id.split('-')[1].length === tiles[tile].events.length))));
    const settings = {...defaults,meter,selected,change:'beat',marks:defaults.marks.slice(0,meterInfo(meter).beats)};
    const restored = expandSettings(sharedSettings(settings));
    assert.deepEqual(restored,settings);
    assert.deepEqual(cycle(createDrill({...restored,sequence:selected},0,tiles),
      selected.length).slice(0,selected.length),selected);
  }
});

test('custom order spans bars, repeats, marks and mixes subdivisions without moving beats', () => {
  const selected = ['T','KT','KTT','KTKK'];
  const sequence = ['KTKK','KT','KT','T','KTT'];
  const marks = ['>.-.','->','.', ''];
  const d = createDrill({selected,order:'sequence',sequence,change:'beat',marks});
  const expected = sequence.slice();
  sequence.reverse();
  marks[0] = '';
  assert.deepEqual(cycle(d,3),[...expected,...expected,...expected.slice(0,2)]);
  const [a,b,c,e] = d.measure(0);
  assert.deepEqual(a.entries.map(x => x.offset),[0,1/16,2/16,3/16]);
  assert.deepEqual(a.entries.map(x => x.symbol),['K','T','休','K']);
  assert.equal(a.entries[0].accent,true);
  assert.deepEqual(b.entries,[{symbol:'休',accent:false,offset:1/4},{symbol:'T',accent:true,offset:3/8}]);
  assert.equal(c.entries[0].offset,1/2);
  assert.equal(e.entries[0].offset,3/4);
  assert.equal(d.measure(1)[0].entries[1].offset,1/12);
});

test('progressive stages and shuffled rounds use only the selection even after a seek', () => {
  const selected = ['KTK','TT','K','KK','T','TK'];
  const d = createDrill({selected,order:'progressive',change:'beat',stageRepeats:2});
  assert.deepEqual(cycle(d,3),['T','K','TT','TK','KK','KTK'].flatMap(p => [p,p]));
  for (let n = 1; n <= patterns.length; n++) {
    const pool = patterns.slice(-n);
    const random = createDrill({selected:pool,change:'beat',order:'random'},123);
    const first = random.measure(0);
    random.measure(12000);
    assert.deepEqual(random.measure(0),first);
    const draws = cycle(random,n);
    for (let i = 0; i < draws.length; i += n) {
      assert.deepEqual(new Set(draws.slice(i,i+n)),new Set(pool));
    }
    if (n > 1) assert.ok(draws.every((p,i) => !i || p !== draws[i-1]));
  }
});

test('invalid selections, sequence entries and timing conditions have actionable errors', () => {
  const selected = ['TK'];
  assert.throws(() => createDrill({selected:presets.none}),/1つ以上/);
  assert.throws(() => createDrill({selected:['TKX']}),/組み合わせ/);
  assert.throws(() => createDrill({selected,order:'sequence',sequence:['K']}),/選択中/);
  assert.throws(() => createDrill({selected,order:'sequence',sequence:[]}),/1つ以上/);
  assert.throws(() => createDrill({selected,order:'random'}),/初期値/);
  assert.throws(() => createDrill({selected,marks:['????']}),/休符/);
  assert.throws(() => createDrill({selected,meter:'5/4'}),/拍子/);
  for (const invalid of [{bpm:39},{bpm:241},{countIn:3},{limit:{bars:0}},
    {limit:{seconds:-1}},{limit:{bars:5,seconds:2}},{rest:{every:0,bars:1}},
    {ramp:{target:59,every:2,step:1,finish:true}},{ramp:{target:240,every:2,step:0,finish:true}}]) {
    assert.throws(() => planPractice(drill,{bpm:60,...invalid}),/ください/);
  }
});

test('all meters and subdivisions follow the shared grid, including fractional ticks in 6/8', () => {
  const compound = meterInfo('6/8');
  assert.equal(compound.unit,'八分音符');
  assert.equal(compound.beats,2);
  assert.deepEqual(compound.divisions,['付点四分音符','大きな1拍を2等分','八分音符3つ','大きな1拍を4等分']);
  for (const meter of meters) for (const bpm of [40,91,137,240]) for (const countIn of [0,1,2]) {
    const d = createDrill({meter,selected:patterns,order:'sequence'});
    const signature = Number(meter[0]);
    const size = grid.barTicks(signature);
    const clock = new grid.Timeline(0,bpm,signature);
    const plan = planPractice(d,{bpm,countIn,limit:{bars:30}});
    const ready = plan.read(-1);
    assert.equal(ready.phase,'ready');
    assert.equal(ready.current.number,1);
    assert.equal(ready.next.number,2);
    for (let i = 0; i < countIn * signature; i++) {
      const s = plan.read(clock.timeAt(i * grid.ticksPerBeat(signature)));
      assert.equal(s.phase,'count');
      assert.equal(s.count,i+1);
      assert.equal(s.current,ready.current);
      assert.equal(s.next,ready.next);
    }
    close(plan.begin,clock.timeAt(size*countIn));
    for (const [i,pattern] of patterns.entries()) {
      const start = (i+countIn) * size;
      const state = plan.read(clock.timeAt(start));
      assert.equal(state.current.number,i+1);
      assert.equal(state.next?.number,i===29 ? undefined : i+2);
      const beatTicks = meter === '6/8' ? 18 : 12;
      for (const [beat,group] of state.current.beats.entries()) {
        assert.equal(group.pattern,pattern);
        for (const [j,entry] of group.entries.entries()) {
          const at = clock.timeAt(start + (beat + j / pattern.length) * beatTicks);
          close(at,state.current.start + state.current.duration * entry.offset);
          close(plan.read(at).progress,entry.offset);
        }
      }
    }
    assert.equal(plan.read(clock.timeAt((30+countIn)*size)).phase,'end');
  }
});

test('rest and tempo change share a boundary, unwind the count-in once and stop at the target', () => {
  const ramp = {target:95,every:2,step:20,finish:true};
  const rest = {every:2,bars:2};
  const plan = planPractice(drill,{bpm:60,countIn:1,rest,ramp});
  assert.deepEqual(plan.changes.map(p => [p.slot,p.at,p.bpm]),[[2,12,80],[6,24,95]]);
  const clock = new grid.Timeline(0,60,4);
  let previous;
  for (const [i,number] of [1,2,0,0,3,4,0,0,5,6].entries()) {
    const tick = (i+1)*grid.barTicks(4);
    const at = clock.timeAt(tick);
    const change = plan.changes.find(p => p.slot === i);
    if (change) clock.change(change.at,change.bpm,4);
    const s = plan.read(at);
    assert.equal(s.phase,number ? 'play' : 'rest');
    if (previous) assert.equal(s.current,previous.next);
    previous = s;
    if (number) {
      assert.equal(s.current.number,number);
      assert.deepEqual(s.current.beats,drill.measure(number-1));
    } else assert.equal(s.current.ordinal,i%2+1);
    close(plan.read(clock.timeAt(tick+24)).progress,0.5);
    assert.equal(plan.read(clock.timeAt(tick+48)-0.0001).current,s.current);
  }
  close(plan.end,clock.timeAt(11*48));
  assert.equal(plan.read(plan.end).phase,'end');
  assert.equal(plan.read(plan.end).next,null);
  const early = planPractice(drill,{bpm:60,rest,ramp,limit:{bars:2}});
  assert.equal(early.end,8);
  assert.equal(early.read(4).next,null);
  assert.equal(early.changes.length,0);
  const same = planPractice(drill,{bpm:95,ramp});
  close(same.end,480/95);
});

test('concert spelling follows played bars through count-in, rests, ramp, looping and a partial last bar', () => {
  const s = {...defaults,meter:'6/8',marks:['....','....'],countIn:2,bpm:120,pitch:['B','H','Es'],
    rest:{every:2,bars:1},ramp:{every:2,target:180,step:60,finish:false},limit:{seconds:11}};
  const plan = prepare(s,0);
  assert.equal(plan.begin,6);
  assert.equal(plan.end,17);
  for (const [at,phase,slot,number,upper,lower] of [
    [-1,'ready',0,1,'B','H'],[0,'count',0,1,'B','H'],[5.99,'count',0,1,'B','H'],
    [6,'play',0,1,'B','H'],[9,'play',1,2,'H',undefined],
    [12,'rest',2,undefined,undefined,'Es'],[14,'play',3,3,'Es','B'],
    [16,'play',4,4,'B',undefined],[17,'end',4,4,'B',undefined]
  ]) {
    const state = plan.read(at);
    assert.deepEqual([state.phase,state.current.slot,state.current.number,state.current.pitch,state.next?.pitch],
      [phase,slot,number,upper,lower]);
  }
  assert.equal(plan.read(16).current.fraction,.5);
  assert.equal(plan.read(-1).current.pitch,'B');
  for (const pitch of concertNames) {
    const fixed = prepare({...s,pitch},0);
    assert.equal(fixed.read(0).current.pitch,pitch);
    assert.equal(fixed.read(12).current.pitch,undefined);
    assert.equal(fixed.read(12).next.pitch,pitch);
  }
});

test('legacy settings, optional German names and two independent 40-item sequences fit classroom v1', () => {
  assert.equal(prepare(defaults,0).read(-1).current.pitch,undefined);
  assert.deepEqual(sharedSettings(defaults),defaults);
  for (const pitch of [false,null,1,'B♭','B4','Bb','',[],['C','B4'],['__proto__'],Array(41).fill('C')]) {
    assert.throws(() => prepare({...defaults,pitch},0),/ドイツ音名/);
  }
  assert.throws(() => prepare({...defaults,record:true,pitch:'H'},0),/練習条件/);
  const s = {...defaults,bpm:240,countIn:2,change:'beat',guide:false,selected:patterns,stageRepeats:9999,
    sequence:Array(40).fill('KKKK'),pitch:Array(40).fill('Ges'),limit:{seconds:9999},rest:{every:9999,bars:9999},
    ramp:{target:240,step:200,every:9999,finish:false}};
  const task = {v:1,f:'tonguing',m:'conditions',n:1,t:0,s:sharedSettings(s)};
  assert.ok(Buffer.from(JSON.stringify(task)).toString('base64url').length <= 1120);
  assert.deepEqual(expandSettings(task.s),s);
  assert.equal(prepare(expandSettings(task.s),0).read(-1).current.pitch,'Ges');
  assert.deepEqual(expandSettings(sharedSettings({...s,sequence:patterns})).sequence,patterns);
  for (const sequence of ['','u','0'.repeat(41),'?']) {
    assert.throws(() => expandSettings({...task.s,sequence}),/指定する順序/);
  }
});

test('a time limit excludes the count-in, includes rests and omits attacks at or beyond the deadline', () => {
  const rest = {every:1,bars:1};
  for (const seconds of [1,4,5,8,9]) {
    const plan = planPractice(drill,{bpm:60,countIn:2,rest,limit:{seconds}});
    assert.equal(plan.end,8+seconds);
    const final = plan.read(plan.end-.001);
    assert.equal(final.next,null);
    assert.equal(final.phase,seconds===5 || seconds===8 ? 'rest' : 'play');
    assert.equal(plan.read(plan.end).phase,'end');
    if (seconds===1 || seconds===9) {
      assert.equal(final.current.fraction,.25);
      assert.equal(final.current.beats.flatMap(b => b.entries).length,1);
    }
  }
});

test('random pitch is indexed by played bar, independent of rhythm, tempo and frames', () => {
  const pitch = {random:concertNames};
  const settings = {...defaults,pitch,selected:patterns,order:'random',change:'beat',countIn:2,
    meter:'6/8',marks:['.->.','....'],bpm:120,rest:{every:2,bars:1},
    ramp:{every:2,target:180,step:60,finish:false},limit:{seconds:11}};
  const plan = prepareSettings(settings,123,concertNames,456);
  const reference = prepareSettings({...defaults,bpm:60,countIn:0,pitch},999,concertNames,456);
  const rhythm = prepare({...settings,pitch:'B'},123);
  const first = plan.read(-1);
  for (const at of [0,1,5.999,6,8.99]) {
    assert.equal(plan.read(at).current,first.current);
    assert.equal(plan.read(at).next,first.next);
  }
  assert.equal(plan.read(9).current,first.next);
  assert.equal(plan.read(9).next.pitch,undefined);
  const rest = plan.read(12);
  assert.equal(rest.current.pitch,undefined);
  assert.equal(rest.current.bpm,180);
  assert.equal(plan.read(14).current,rest.next);
  assert.equal(plan.read(16).next,null);
  for (const at of [17,0,14,16,9,6,12,14,17]) {
    const state = plan.read(at);
    assert.deepEqual(state.current.beats,rhythm.read(at).current.beats);
    for (const bar of [state.current,state.next]) {
      if (bar?.kind === 'play') assert.equal(bar.pitch,reference.read(4*(bar.number-1)).current.pitch);
    }
  }
  const names = Array.from({length:1000},(_,i) => reference.read(4*i).current.pitch);
  assert.deepEqual(new Set(names),new Set(concertNames));
  assert.ok(names.some((x,i) => i && names[i-1] === x));
  const changed = prepareSettings(settings,123,concertNames,789);
  assert.deepEqual(changed.read(6).current.beats,first.current.beats);
  assert.notDeepEqual([changed.read(6).current.pitch,changed.read(6).next.pitch],[first.current.pitch,first.next.pitch]);
});

test('random pitch pools validate spellings, preserve one candidate and fit classroom v1', () => {
  for (const name of concertNames) {
    const plan = prepare({...defaults,pitch:{random:[name]}},0);
    assert.equal(plan.read(-1).current.pitch,name);
    assert.equal(plan.read(4000).next.pitch,name);
  }
  for (const random of [false,null,'B',[],['B','B'],['Bb'],['__proto__'],['B',1]]) {
    assert.throws(() => prepare({...defaults,pitch:{random}},0),/ドイツ音名/);
  }
  assert.throws(() => prepare({...defaults,pitch:{random:['H'],seed:4}},0),/ドイツ音名/);
  const s = {...defaults,bpm:240,countIn:2,change:'beat',guide:false,selected:patterns,stageRepeats:9999,
    sequence:Array(40).fill('KKKK'),pitch:{random:concertNames},limit:{seconds:9999},rest:{every:9999,bars:9999},
    ramp:{target:240,step:200,every:9999,finish:false}};
  const task = {v:1,f:'tonguing',m:'conditions',n:1,t:3,s:sharedSettings(s)};
  assert.ok(Buffer.from(JSON.stringify(task)).toString('base64url').length <= 1120);
  assert.deepEqual(expandSettings(task.s),s);
});

test('remaining time follows the output clock through rests and any earlier tempo finish', () => {
  const timed = {...defaults,bpm:120,countIn:1,limit:{seconds:180},rest:{every:2,bars:1},
    ramp:{every:2,target:160,step:40,finish:false}};
  const plan = prepare(timed,55);
  assert.equal(plan.end,182);
  for (const [at,left] of [[-1,180],[1.99,180],[2,180],[2.99,180],[3,179],[6,176],[7,175],[181.99,1],[182,0]]) {
    assert.equal(plan.read(at).remaining,left);
  }
  const short = prepare({...timed,ramp:{...timed.ramp,finish:true}},55);
  assert.equal(short.end,10.5);
  assert.equal(short.read(-1).remaining,9);
  assert.equal(short.read(short.end).remaining,0);
  assert.equal(prepare(defaults,0).read(0).remaining,null);
  assert.equal(prepare({...defaults,limit:{bars:2}},0).read(0).remaining,null);
});

test('unlimited practice continues at the target and recovers the same preview after a long pause', () => {
  const plan = planPractice(drill,{bpm:60,ramp:{every:1,target:240,step:1,finish:false}});
  assert.equal(plan.end,Infinity);
  assert.equal(plan.changes.length,180);
  const at = 4*3600;
  const later = plan.read(at);
  assert.equal(later.current.bpm,240);
  assert.equal(later.phase,'play');
  assert.equal(later.next.number,later.current.number+1);
  assert.equal(plan.read(0).current.number,1);
  assert.deepEqual(plan.read(at),later);
});

test('boundaries agree with advancing one bar at a time across 5,760 combinations', () => {
  for (const meter of meters) for (const bpm of [40,72,111,199,240]) for (const countIn of [0,1,2])
  for (const every of [1,2,3,7]) for (const finish of [true,false]) for (const interval of [1,3,4])
  for (const limit of [{bars:10},{bars:25},{seconds:42},{seconds:79}]) {
    const d = createDrill({meter,selected:patterns,order:'random',change:'beat'},123);
    const rest = {every:interval,bars:2};
    const ramp = {every,step:17,target:240,finish};
    const plan = planPractice(d,{bpm,countIn,limit,rest,ramp});
    const size = Number(meter[0]) * 60;
    let start = countIn * size / bpm, speed = bpm, number = 0, slot = 0;
    const deadline = start + (limit.seconds ?? Infinity);
    function advance(kind) {
      const s = plan.read(start);
      assert.equal(s.phase,kind);
      assert.equal(s.current.slot,slot++);
      assert.equal(s.current.bpm,speed);
      if (kind === 'play') assert.equal(s.current.number,number);
      start = Math.min(deadline,start + size / speed);
    }
    while (start < deadline - 1e-7) {
      number++;
      advance('play');
      if (number === limit.bars || start >= deadline - 1e-7) break;
      if (number % every === 0) {
        if (speed === 240 && finish) break;
        speed = Math.min(240,speed + 17);
      }
      if (number % interval === 0) {
        for (let i = 0; i < rest.bars && start < deadline - 1e-7; i++) advance('rest');
      }
    }
    close(start,plan.end);
    assert.equal(plan.read(start).phase,'end');
    assert.equal(plan.read(start).current.slot,slot - 1);
  }
});

test('all 32 mixed ids use the simple-time Dorico events on the shared clock', () => {
  const expected = {20:[2,1,1],21:[1,1,2],22:[1,2,1],15:[3,1],16:[1,3]};
  assert.equal(new Set(allPatterns).size,62);
  assert.deepEqual(allPatterns.slice(0,30),patterns);
  assert.deepEqual(mixedGroups.map(g => tiles[g.tile].source),[20,21,22,15,16]);
  for (const {tile,ids} of mixedGroups) {
    const {events,source,dur} = tiles[tile], units = expected[source];
    assert.equal(dur,1);
    assert.deepEqual(events.map(e => e.d*4),units);
    assert.deepEqual(ids,patterns.filter(p => p.length === units.length).map(p => source+'-'+p));
    for (const id of ids) {
      assert.throws(() => createDrill({meter:'6/8',selected:[id]},0,tiles),/混合音価/);
      for (const meter of ['2/4','3/4','4/4']) for (const bpm of [40,137,240]) {
        const beats = Number(meter[0]), timeline = new grid.Timeline(0,bpm,beats);
        const plan = planPractice(createDrill({meter,selected:[id]},0,tiles),{bpm,countIn:1,limit:{bars:2}});
        const ready = plan.read(-1);
        for (const [i,group] of ready.current.beats.entries()) {
          assert.equal(group.pattern,id);
          assert.equal(group.events,events);
          assert.equal(group.entries.map(e => e.symbol).join(''),id.split('-')[1]);
          let tick = (beats+i)*12;
          for (const [j,entry] of group.entries.entries()) {
            const at = timeline.timeAt(tick);
            close(ready.current.start + ready.current.duration*entry.offset,at);
            close(plan.read(at).progress,entry.offset);
            tick += units[j]*3;
          }
        }
        assert.equal(plan.read(plan.begin*2).current,ready.next);
        assert.equal(plan.read(plan.begin*3).phase,'end');
      }
    }
  }
});

test('mixed and uniform identities survive ordering, rests, ramps and a partial final beat', () => {
  const selected = ['TKT','20-TKT','21-TKT','22-TKT','15-TK','16-KT'];
  const drill = order => createDrill({selected,order,change:'beat',stageRepeats:2},123,tiles);
  assert.deepEqual(cycle(drill('progressive'),3),[...selected.slice(4),...selected.slice(0,4)].flatMap(p => [p,p]));
  const random = cycle(drill('random'),30);
  for (let i=0; i<random.length; i+=6) {
    assert.deepEqual(new Set(random.slice(i,i+6)),new Set(selected));
    if (i) assert.notEqual(random[i-1],random[i]);
  }
  const plan = planPractice(drill('sequence'),{bpm:120,countIn:1,rest:{every:1,bars:1},
    ramp:{every:1,step:30,target:150,finish:false},limit:{seconds:5},pitch:['B','H']});
  assert.equal(plan.read(0).next.kind,'rest');
  const rest = plan.read(4);
  assert.equal(rest.current.bpm,150);
  assert.equal(rest.next.pitch,'H');
  const last = plan.read(5.6);
  assert.equal(last.current,rest.next);
  assert.deepEqual(last.current.beats.map(b => b.pattern),[...selected.slice(4),'TKT','20-TKT']);
  assert.deepEqual(last.current.beats[3].entries.map(e => e.symbol),['T']);
  assert.equal(last.next,null);
  assert.equal(plan.read(7).phase,'end');
});

test('mixed v1 is lossless with all 62 choices and two 40-item lists, rejects invalid conditions', () => {
  const settings = {...defaults,bpm:240,countIn:2,change:'beat',guide:false,selected:allPatterns,stageRepeats:9999,
    sequence:allPatterns.slice(-40).reverse(),pitch:Array(40).fill('Ges'),limit:{seconds:9999},
    rest:{every:9999,bars:9999},ramp:{target:240,step:200,every:9999,finish:false}};
  const s = sharedSettings(settings);
  assert.equal(s.selected,'0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ');
  assert.ok(Buffer.from(JSON.stringify({v:1,f:'tonguing',m:'conditions',n:1,t:3,s})).toString('base64url').length <= 1120);
  assert.deepEqual(expandSettings(s),settings);
  const restore = data => prepareSettings(expandSettings(data),0,concertNames,0,tiles);
  assert.equal(restore(s).read(0).current.beats[0].pattern,'16-KK');
  for (const patch of [{selected:'~'}, {selected:'uu'}, {sequence:'?'}, {sequence:'Z'.repeat(41)},
    {selected:'u',sequence:'0'}, {meter:'6/8',marks:['....','....']}, {selected:['20-TK'],sequence:[]}]) {
    assert.throws(() => restore({...s,...patch}),/確認|選択|混合音価/);
  }
  const legacy = {...defaults,selected:['TKT','TTTT','KKKK'],sequence:'8et',pitch:['H','Ges']};
  assert.deepEqual(expandSettings(legacy).sequence,legacy.selected);
  assert.deepEqual(sharedSettings(expandSettings(legacy)),legacy);
});
