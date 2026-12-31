// Relative seconds from the start of the count-in. No timers, sounds or
// scheduling loop here. The caller supplies the shared output clock.
const epsilon = 1e-8;
const positive = n => Number.isSafeInteger(n) && n > 0;
const tempo = n => Number.isInteger(n) && n >= 40 && n <= 240;

// Index the Mulberry32 stream directly by played bar. This keeps a seek,
// rest or tempo edit from consuming any draws. Repeated names are allowed.
function pitchPicker(pitch,seed) {
  if (!pitch?.random) {
    const names = Array.isArray(pitch) ? pitch.slice() : [pitch];
    return index => names[index % names.length];
  }
  const pool = pitch.random.slice();
  return index => {
    let t = seed + Math.imul(index + 1,0x6d2b79f5);
    t = Math.imul(t ^ t >>> 15,t | 1);
    t ^= t + Math.imul(t ^ t >>> 7,t | 61);
    const unit = ((t ^ t >>> 14) >>> 0) / 2 ** 32;
    return pool[Math.floor(unit * pool.length)];
  };
}

export function planPractice(drill, {bpm, countIn = 0, limit, rest, ramp, pitch}, pitchSeed) {
  const {info,measure} = drill;
  const pitchAt = pitchPicker(pitch,pitchSeed);
  if (!tempo(bpm)) throw Error('開始テンポは40〜240で指定してください。');
  if (![0,1,2].includes(countIn)) throw Error('予備拍はなし・1小節・2小節から選んでください。');
  if (limit != null && !(
    (positive(limit.bars) && limit.seconds === undefined) ||
    (positive(limit.seconds) && limit.bars === undefined)
  )) throw Error('練習する小節数または秒数を1以上の整数で指定してください。');
  if (rest != null && (!positive(rest.every) || !positive(rest.bars))) {
    throw Error('休息までの小節数と休息の長さを1以上の整数で指定してください。');
  }
  if (ramp != null && (!tempo(ramp.target) || ramp.target < bpm ||
      !positive(ramp.step) || !positive(ramp.every) || typeof ramp.finish !== 'boolean')) {
    throw Error('到達テンポは開始テンポ以上で、上昇幅と小節数は1以上の整数で指定してください。');
  }

  const play = rest?.every ?? Infinity, pause = rest?.bars ?? 0;
  const duration = speed => info.meter * 60 / speed;
  const countBeats = countIn * info.meter;
  const begin = countIn * duration(bpm);
  // Elapsed bars immediately after n played bars, before any following rest.
  const after = n => n + Math.floor((n - 1) / play) * pause;
  const steps = ramp ? Math.ceil((ramp.target - bpm) / ramp.step) : 0;
  const targetEnd = ramp?.finish ? (steps + 1) * ramp.every : Infinity;
  const total = Math.min(limit?.bars ?? Infinity,targetEnd);

  // At most 201 tempo sections even for an unlimited drill. If a rest and a
  // change coincide, rehearse the new tempo during the rest.
  const sections = [{slot:0, at:begin, bpm, duration:duration(bpm)}];
  let end = begin + (limit?.seconds ?? Infinity);
  for (let i = 1; i <= steps && i * ramp.every < total; i++) {
    const slot = after(i * ramp.every);
    const previous = sections.at(-1);
    const at = previous.at + (slot - previous.slot) * previous.duration;
    if (at >= end - epsilon) break;
    const speed = Math.min(ramp.target,bpm + i * ramp.step);
    sections.push({slot,at,bpm:speed,duration:duration(speed)});
  }
  if (Number.isFinite(total)) {
    const last = sections.at(-1);
    end = Math.min(end,last.at + (after(total) - last.slot) * last.duration);
  }

  function position(at) {
    const part = sections.findLast(p => p.at <= at);
    return part.slot + (at - part.at) / part.duration;
  }
  const lastSlot = Number.isFinite(end) ? Math.floor(position(end - epsilon)) : Infinity;

  function bar(slot) {
    if (slot > lastSlot) return null;
    const part = sections.findLast(p => p.slot <= slot);
    const start = part.at + (slot - part.slot) * part.duration;
    const fraction = end >= start + part.duration - epsilon ? 1 : (end - start) / part.duration;
    const inCycle = slot % (play + pause);
    const bar = {slot, start, duration:part.duration, bpm:part.bpm, fraction};
    if (inCycle >= play) {
      return {...bar, kind:'rest', ordinal:inCycle - play + 1, bars:pause};
    }
    const index = slot - Math.floor(slot / (play + pause)) * pause;
    const beats = measure(index);
    if (fraction < 1) {
      for (const beat of beats) beat.entries = beat.entries.filter(e => e.offset < fraction - epsilon);
    }
    return {...bar, kind:'play', number:index + 1, beats, pitch:pitchAt(index)};
  }

  // Cache only the two visible bars. Seeking across a suspended frame or back
  // to the start costs the same as advancing by a single bar.
  let current = bar(0), next = bar(1);
  function read(at) {
    if (!Number.isFinite(at)) throw Error('経過時間を確認してください。');
    const ended = at >= end - epsilon;
    const before = at < begin - epsilon;
    const slot = ended ? lastSlot : before ? 0 : Math.floor(position(Math.max(begin,at + epsilon)));
    if (current.slot !== slot) {
      current = next?.slot === slot ? next : bar(slot);
      next = bar(slot + 1);
    }
    const phase = ended ? 'end' : before ? (at < 0 ? 'ready' : 'count') : current.kind;
    const count = phase === 'count' ? Math.min(countBeats,1 + Math.floor(at * bpm / 60 + epsilon)) : 0;
    const progress = Math.max(0,Math.min(current.fraction,(at - current.start) / current.duration));
    const remaining = limit?.seconds ? Math.max(0,Math.ceil(end - Math.max(begin,at) - epsilon)) : null;
    return {info,phase,count,countBeats,current,next,progress,remaining};
  }
  return {begin,end,changes:sections.slice(1),read};
}
