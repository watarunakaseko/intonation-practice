// One pattern fills a quarter in simple time or a dotted quarter in 6/8.
// The metronome still counts six eighths in 6/8.
export function meterInfo(signature) {
  if (!['2/4','3/4','4/4','6/8'].includes(signature)) throw Error('拍子を選んでください。');
  const meter = Number(signature[0]);
  return meter === 6 ? {
    signature, meter, beats:2, unit:'八分音符',
    divisions:['付点四分音符','大きな1拍を2等分','八分音符3つ','大きな1拍を4等分']
  } : {
    signature, meter, beats:meter, unit:'四分音符',
    divisions:['四分音符','八分音符','三連符','十六分音符']
  };
}

export const patterns = Object.freeze([1,2,3,4].flatMap(length =>
  Array.from({length:2 ** length}, (_,i) =>
    i.toString(2).padStart(length,'0').replaceAll('0','T').replaceAll('1','K'))));

export const presets = {
  single: ['T','TT','TTT','TTTT'],
  double: ['TK','KT','TKTK','KTKT'],
  triple: ['TTK','TKT','KTT'],
  k: ['K','KK','KKK','KKKK'],
  mixed: ['T','K','TK','KT','TTK','TKT','TKTK','KTKT'],
  all: patterns,
  none: []
};

function checkPatterns(list) {
  if (!Array.isArray(list) || !list.length) throw Error('T・Kのパターンを1つ以上選んでください。');
  for (const pattern of list) {
    if (!patterns.includes(pattern)) throw Error('T・Kの組み合わせを確認してください。');
  }
}

// A round depends only on its number and seed. Looking ahead, skipping frames
// or re-reading a bar never consumes the next random choice.
function shuffled(pool, seed, round) {
  const result = pool.slice();
  let state = (seed + Math.imul(round,0x9e3779b9)) >>> 0;
  for (let i = result.length - 1; i > 0; i--) {
    state = (Math.imul(1664525,state) + 1013904223) >>> 0;
    const j = Math.floor((state / 2 ** 32) * (i + 1));
    [result[i],result[j]] = [result[j],result[i]];
  }
  return result;
}

function orderPatterns({selected, order = 'fixed', sequence = selected, stageRepeats = 1}, seed) {
  checkPatterns(selected);
  const pool = [...new Set(selected)];
  if (order === 'fixed') return () => pool[0];
  if (order === 'sequence') {
    checkPatterns(sequence);
    const steps = [...sequence];
    if (steps.some(p => !pool.includes(p))) throw Error('順序には選択中のパターンだけを指定してください。');
    return i => steps[i % steps.length];
  }
  if (order === 'progressive') {
    if (!Number.isSafeInteger(stageRepeats) || stageRepeats < 1) throw Error('段階ごとの反復回数を確認してください。');
    const kCount = p => p.split('K').length - 1;
    pool.sort((a,b) => a.length - b.length || kCount(a) - kCount(b));
    return i => pool[Math.floor(i / stageRepeats) % pool.length];
  }
  if (order === 'random') {
    if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 32) throw Error('ランダム出題の初期値を確認してください。');
    if (pool.length <= 2) {
      const pair = shuffled(pool,seed,0);
      return i => pair[i % pair.length];
    }
    return i => {
      const round = Math.floor(i / pool.length);
      const steps = shuffled(pool,seed,round);
      // Swap only the first two so the previous round's last stays predictable.
      if (round && steps[0] === shuffled(pool,seed,round-1).at(-1)) {
        [steps[0],steps[1]] = [steps[1],steps[0]];
      }
      return steps[i % pool.length];
    };
  }
  throw Error('出題の順序を選んでください。');
}

// Each mark string describes one beat. "." normal, "-" rest, ">" accent.
// Offsets are fractions of the entire bar, also used for guide positioning.
export function createDrill(settings, seed) {
  const {meter = '4/4', change = 'bar', marks = []} = settings;
  const info = meterInfo(meter);
  const pick = orderPatterns(settings,seed);
  if (!['bar','beat'].includes(change)) throw Error('小節ごと、または拍ごとを選んでください。');
  if (!Array.isArray(marks) || marks.length > info.beats ||
      [...marks].some(m => typeof m !== 'string' || !/^[.>\-]{0,4}$/.test(m))) {
    throw Error('休符・アクセントの位置を確認してください。');
  }
  const beatMarks = marks.slice();
  function measure(index) {
    if (!Number.isSafeInteger(index) || index < 0) throw Error('小節番号を確認してください。');
    return Array.from({length:info.beats}, (_,beat) => {
      const pattern = pick(change === 'bar' ? index : index * info.beats + beat);
      const entries = [...pattern].map((letter,slot) => {
        const mark = beatMarks[beat]?.[slot];
        return {
          symbol:mark === '-' ? '休' : letter, accent:mark === '>',
          offset:(beat + slot / pattern.length) / info.beats
        };
      });
      return {pattern, entries};
    });
  }
  return {info,measure};
}
