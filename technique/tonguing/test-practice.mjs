import assert from 'node:assert/strict';
import test from 'node:test';
import {patterns, presets, createDrill, meterInfo} from './patterns.mjs';
import {planPractice} from './practice.mjs';
import '../../audio/metronome.js'; // Pure grid math only, no audio engine.

const grid = globalThis.UTMetronome;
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
