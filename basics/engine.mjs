const epsilon = 1e-7;
export const keyId = key => `${key.root}${key.mode === 'moll' ? 'm' : 'M'}`;

export function planScore(score, settings) {
  const measures = [], sections = [], notes = [];
  const ending = n => score.measures[n - 1][0] + score.measures[n - 1][1];
  const tailBySource = new Map();
  let total = 0;
  for (const category of score.categories) {
    if (settings.mode === 'select' && !settings.categories.includes(category.id)) continue;
    const planned = category.keys.length ? category.keys : [category];
    for (const key of planned) {
      if (settings.mode === 'select' && category.keys.length && settings.keys.length && !settings.keys.includes(keyId(key))) continue;
      const first = Math.max(key.first, settings.first), last = Math.min(key.last, settings.last);
      if (first > last) continue;
      const repeats = category.repetitions ? settings.repeats || category.repetitions : 1;
      const law = settings.law === 'equal' ? 'equal' : category.law;
      for (let iteration = 1; iteration <= repeats; iteration++) {
        const from = score.measures[first - 1][0], to = ending(last), start = total;
        for (let number = first; number <= last; number++) {
          const [, duration, numerator, denominator] = score.measures[number - 1];
          measures.push({number, start:total, duration, numerator, denominator, category,
            key:category.keys.length ? key : null, iteration, repeats, law});
          total += duration;
        }
        for (const [source, [begin, end, midi]] of score.notes.entries()) {
          if (begin >= to) break;
          if (end <= from) continue;
          const attack = start + Math.max(begin, from) - from, release = start + Math.min(end, to) - from;
          const old = tailBySource.get(source);
          if (old && old.sourceEnd === from && Math.abs(old.release - attack) < epsilon && old.law === law && old.root === key.root) {
            old.release = release;
            old.sourceEnd = Math.min(end, to);
          } else {
            const note = {attack, release, midi, root:key.root, law, sourceEnd:Math.min(end, to)};
            notes.push(note);
            tailBySource.set(source, note);
          }
        }
      }
      sections.push({end:total, category, key:category.keys.length ? key : null});
    }
  }
  notes.sort((a, b) => a.attack-b.attack || a.midi-b.midi);
  return {measures, sections, notes, total};
}

export function atMeasure(plan, beat) {
  let low = 0, high = plan.measures.length;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (plan.measures[mid].start <= beat+epsilon) low = mid;
    else high = mid;
  }
  return plan.measures[low];
}

export function tuningFrequency(note, equal, chord) {
  const {midi, root, law} = note;
  if (law === 'equal' || root === undefined) return equal(midi);
  const third = law === 'minor' ? 3 : 4;
  const interval = ((midi - root) % 12 + 12) % 12;
  const member = [0, third, 7].indexOf(interval);
  return member < 0 ? equal(midi) : chord(equal(midi-interval), law, 'just', [member])[0];
}

// A single AudioContext clock drives notes, click subdivisions and visual progress.
export class Playback {
  constructor(plan, audio) {
    this.plan = plan;
    this.audio = audio;
    this.voices = new Map();
    this.clicks = new Set();
    this.position = 0;
    this.state = 'ready';
    this.seconds = 0;
  }

  timeAt(beat) { return this.originTime + (beat-this.originBeat) * 60/this.bpm; }
  beatAt(time) { return this.originBeat + (time-this.originTime) * this.bpm/60; }
  local(beat) { return this.loop ? ((beat % this.plan.total)+this.plan.total)%this.plan.total : Math.min(this.plan.total, beat); }
  current() { return this.state === 'playing' ? Math.max(this.originBeat,this.beatAt(this.audio.now())) : this.position; }
  activeBeat() { return Math.max(this.playFrom ?? 0, this.current()); }

  start(position, options, at) {
    this.cancel();
    this.position = position;
    this.playFrom = position;
    this.bpm = options.bpm;
    this.loop = options.loop;
    this.wait = options.wait;
    const location = atMeasure(this.plan,this.local(position));
    this.countSpan = options.count * 4/location.denominator;
    this.countFrom = position-this.countSpan;
    this.originBeat = this.countFrom;
    this.spokenCount = this.countSpan ? this.audio.prepareCount?.(60/this.bpm*4/location.denominator,options.count) : null;
    this.originTime = at ?? this.audio.now()+.10;
    this.lastTime = this.timeAt(position);
    this.limit = this.stopAt(position);
    this.state = 'playing';
    this.resetCursors(position);
    this.nextCountTick = 0;
    this.nextClick = Math.ceil(position*12-epsilon);
    this.tick();
  }

  stopAt(position) {
    const {sections,total} = this.plan;
    const cycle = this.loop ? Math.floor((position+epsilon)/total)*total : 0;
    if (this.wait !== 'none') {
      const boundary = sections.find((section,i) => section.end+cycle > position+epsilon &&
        (this.wait === 'key' ? section.key : sections[i+1]?.category !== section.category));
      if (boundary) return boundary.end+cycle;
    }
    return this.loop ? Infinity : total;
  }

  resetCursors(position) {
    const cycle = this.loop ? Math.floor((position+epsilon)/this.plan.total) : 0;
    const local = position-cycle*this.plan.total;
    this.noteCycle = cycle;
    const i = this.plan.notes.findIndex(note => note.attack >= local-epsilon);
    this.noteIndex = i < 0 ? this.plan.notes.length : i;
    // Seek and resume reconstruct any notes already sounding at the target beat.
    for (const [index,note] of this.plan.notes.entries()) {
      if (note.attack >= local-epsilon) break;
      if (note.release > local+epsilon) this.scheduleNote(note,index,cycle,position);
    }
  }

  scheduleNote(note,index,cycle,minimum) {
    const id = `${cycle}:${index}`;
    if (this.voices.has(id)) return;
    const from = Math.max(minimum,note.attack+cycle*this.plan.total);
    const to = Math.min(this.limit,note.release+cycle*this.plan.total);
    if (to <= from+epsilon) return;
    const start = Math.max(this.audio.now()+.003,this.timeAt(from)), end = this.timeAt(to);
    if (end <= start+.002) return;
    const voice = this.audio.note(note,start,end);
    this.voices.set(id,{voice,start,to,end});
  }

  scheduleClick(quarter, tick, measure, count, now) {
    const when = Math.max(now+.002,this.timeAt(quarter));
    const node = this.audio.click(when,tick,measure,count,60/this.bpm/12);
    if (node) this.clicks.add({node,when});
    const beatTicks = 48/measure.denominator;
    if (count && this.spokenCount && tick%beatTicks===0) {
      const voice = this.audio.spoken(this.spokenCount,when,tick/beatTicks+1,60/this.bpm*4/measure.denominator);
      if (voice) this.clicks.add({node:voice,when});
    }
  }

  tick() {
    if (this.state !== 'playing') return;
    const now = this.audio.now(), beat = this.beatAt(now);
    if (now > this.lastTime) {
      this.seconds += Math.max(0,Math.min(now,this.timeAt(this.limit)) - this.lastTime);
      this.lastTime = now;
    }
    if (beat >= this.limit-epsilon) {
      this.position = this.limit;
      this.state = !this.loop && this.limit >= this.plan.total ? 'done' : 'boundary';
      this.cancel();
      return;
    }
    for (const [id,entry] of this.voices) if (entry.end+.015 < now) this.voices.delete(id);
    for (const entry of this.clicks) if ((entry.node.end??entry.when+.06) < now) this.clicks.delete(entry);
    const horizon = Math.min(this.limit,this.beatAt(now+(this.audio.lookahead?.()??.10)),
      this.beatAt(this.audio.deadline?.()??Infinity));
    if (this.plan.notes.length) for (;;) {
      if (this.noteIndex === this.plan.notes.length) {
        if (!this.loop) break;
        this.noteCycle++;
        this.noteIndex=0;
      }
      const note = this.plan.notes[this.noteIndex];
      const attack = note.attack+this.noteCycle*this.plan.total;
      if (attack >= horizon-epsilon) break;
      this.scheduleNote(note,this.noteIndex++,this.noteCycle,beat);
    }
    // A paused position can fall between subdivision ticks. Anchor the lead-in
    // to the exact resume position, then return to the score's click grid.
    if (this.countSpan && this.nextCountTick < this.countSpan*12) {
      const measure = atMeasure(this.plan,this.local(this.playFrom));
      this.nextCountTick = Math.max(this.nextCountTick,Math.ceil((this.beatAt(now-.004)-this.countFrom)*12-epsilon));
      const end = Math.min(this.playFrom,horizon);
      for (;this.countFrom+this.nextCountTick/12 < end-epsilon;this.nextCountTick++) {
        this.scheduleClick(this.countFrom+this.nextCountTick/12,this.nextCountTick,measure,true,now);
      }
    }
    // Do not replay queued historical clicks if a tab was throttled.
    this.nextClick = Math.max(this.nextClick,Math.ceil(this.beatAt(now-.004)*12-epsilon));
    for (;this.nextClick/12 < horizon-epsilon;this.nextClick++) {
      const quarter = this.nextClick/12;
      const local = this.local(quarter);
      const measure = atMeasure(this.plan,local);
      this.scheduleClick(quarter,Math.round((local-measure.start)*12),measure,false,now);
    }
  }

  retime(bpm, at) {
    if (this.state !== 'playing' || bpm === this.bpm) return;
    if(at===undefined)this.tick();
    if (this.state !== 'playing') return;
    const now = at ?? this.audio.now(), position = Math.max(this.originBeat,this.beatAt(now));
    this.originTime = Math.max(now,this.originTime);
    this.originBeat = position;
    this.bpm = bpm;
    this.lastTime = Math.max(now,this.timeAt(this.playFrom));
    for (const [id,entry] of this.voices) {
      if (entry.start > now) {
        this.audio.cancel(entry.voice);
        this.voices.delete(id);
      } else if (entry.end > now) {
        entry.end = this.timeAt(entry.to);
        this.audio.release(entry.voice,entry.end,at);
      }
    }
    this.resetCursors(Math.max(this.playFrom,position));
    for (const entry of this.clicks) if (entry.node.spoken && entry.when<=now && at===undefined) {
      this.audio.cancel(entry.node);
      this.clicks.delete(entry);
    }
    this.refreshClicks(at);
    this.tick();
  }

  refreshClicks(at) {
    const now = at ?? this.audio.now();
    for (const entry of this.clicks) if (entry.when > now || at!==undefined&&entry.when===now) {
      this.audio.cancel(entry.node);
      this.clicks.delete(entry);
    }
    if (this.state === 'playing') {
      const from = this.beatAt(now+(at===undefined?.003:0));
      this.nextCountTick = Math.max(0,Math.ceil((from-this.countFrom)*12-epsilon));
      this.nextClick = Math.ceil(Math.max(this.playFrom,from)*12-epsilon);
    }
  }

  halt(state, at, position) {
    if (at===undefined && this.state === 'playing') {
      this.tick();
      if (this.state === 'playing') this.position = this.activeBeat();
    }
    if(position!==undefined)this.position=position;
    this.state = state;
    this.cancel(at);
  }

  cancel(at) {
    for (const {voice} of this.voices.values()) this.audio.cancel(voice,at);
    for (const {node} of this.clicks) this.audio.cancel(node,at);
    this.voices.clear(); this.clicks.clear();
  }
}
