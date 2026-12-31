import {createDrill, meterInfo, patterns, allPatterns} from './patterns.mjs?v=223';
import {planPractice} from './practice.mjs?v=223';

export const defaults = {
  meter:'4/4', bpm:80, countIn:1, guide:true,
  selected:['TK'], order:'sequence', change:'bar', sequence:[], stageRepeats:2,
  marks:['....','....','....','....'], limit:null, rest:null, ramp:null
};

const fields = (value,keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k));
const count = n => Number.isInteger(n) && n >= 1 && n <= 9999;

// v1: keep legacy arrays and base-36 sequences. Mixed selections need
// one character per id for BOTH lists to fit the 1120-character QR budget.
const codes = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const pack = ids => ids.map(id => codes[allPatterns.indexOf(id)]).join('');
const unpack = text => Array.from(text,c => allPatterns[codes.indexOf(c)]);
const pitchList = pitch => Array.isArray(pitch) || fields(pitch,['random']);
export function sharedSettings(s) {
  if (s.selected.some(id => !patterns.includes(id))) {
    return {...s,selected:pack(s.selected),sequence:pack(s.sequence)};
  }
  if (!pitchList(s.pitch) || !s.sequence.length) return s;
  return {...s,sequence:s.sequence.map(p => patterns.indexOf(p).toString(36)).join('')};
}

export function expandSettings(s) {
  if (typeof s?.selected === 'string') {
    if (!/^[0-9a-zA-Z]{1,62}$/.test(s.selected) || typeof s.sequence !== 'string' ||
        !/^[0-9a-zA-Z]{0,40}$/.test(s.sequence)) throw Error('リズムの組み合わせを確認してください。');
    return {...s,selected:unpack(s.selected),sequence:unpack(s.sequence)};
  }
  if (!pitchList(s?.pitch) || typeof s.sequence !== 'string') return s;
  if (!/^[0-9a-t]{1,40}$/.test(s.sequence)) throw Error('指定する順序を確認してください。');
  return {...s,sequence:Array.from(s.sequence,id => patterns[parseInt(id,36)])};
}

// The same allowlist applies to the local preference and to a classroom task.
// The seed belongs to the prepared drill only, never to the shared conditions.
export function prepare(s,seed,concertNames,pitchSeed = seed,tiles) {
  const keys = Object.keys(defaults);
  if (Object.hasOwn(s ?? {},'pitch')) {
    keys.push('pitch');
    if (fields(s.pitch,['random'])) {
      const names = s.pitch.random;
      if (!Array.isArray(names) || !names.length || names.length > concertNames.length ||
          new Set(names).size !== names.length || !names.every(name => concertNames.includes(name))) {
        throw Error('ランダムで使うドイツ音名を1つ以上選んでください。');
      }
    } else {
      const names = Array.isArray(s.pitch) ? s.pitch : [s.pitch];
      if (!names.length || names.length > 40 || !names.every(name => concertNames.includes(name))) {
        throw Error('ドイツ音名を1〜40個指定してください（例　B H Fis Ges）。');
      }
    }
  }
  if (!fields(s,keys) || typeof s.guide !== 'boolean' ||
      !Array.isArray(s.selected) || s.selected.length > allPatterns.length ||
      new Set(s.selected).size !== s.selected.length || !Array.isArray(s.sequence) ||
      !Array.isArray(s.marks) || s.marks.length !== meterInfo(s.meter).beats ||
      s.marks.some(m => typeof m !== 'string' || m.length !== 4) ||
      (s.order !== 'sequence' && s.sequence.length)) throw Error('練習条件を確認してください。');
  if (s.sequence.length > 40) throw Error('指定する順序は40個までです。');
  if (!count(s.stageRepeats) ||
      (s.limit !== null && !['bars','seconds'].some(k => fields(s.limit,[k]) && count(s.limit[k]))) ||
      (s.rest !== null && !(fields(s.rest,['every','bars']) && count(s.rest.every) && count(s.rest.bars)))) {
    throw Error('反復回数・小節数・秒数は1〜9999の整数で指定してください。');
  }
  if (s.ramp !== null && !(fields(s.ramp,['every','step','target','finish']) &&
      count(s.ramp.every) && count(s.ramp.step) && s.ramp.step <= 200)) {
    throw Error('上昇幅は1〜200、変更間隔は1〜9999小節で指定してください。');
  }
  const drill = createDrill({...s,sequence:s.sequence.length ? s.sequence : s.selected},seed,tiles);
  return planPractice(drill,s,pitchSeed);
}
