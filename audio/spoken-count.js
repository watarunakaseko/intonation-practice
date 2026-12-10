(() => {
  'use strict';
  const directory = new URL('./',document.currentScript.src);
  const lengths = 12, slot = .46, sampleRate = 24000;
  const rates = new Map(), packs = new Map();
  const language = value => ['ja','en','off'].includes(value) ? value : 'ja';

  // Offline decoding does not unlock, create or suspend the playback clock.
  function preload(value) {
    if (value === 'off' || packs.has(value) || rates.has(value)) return;
    const Decoder = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Decoder) return;
    const pending = fetch(new URL('count-'+value+'.wav',directory))
      .then(response => {
        if (!response.ok) throw Error('Count samples unavailable');
        return response.arrayBuffer();
      })
      .then(bytes => new Decoder(1,1,sampleRate).decodeAudioData(bytes))
      .then(buffer => {
        if (Math.abs(buffer.duration-lengths*slot)>.005) throw Error('Invalid count pack');
        const samples = buffer.getChannelData(0), stride = Math.round(slot*buffer.sampleRate);
        const durations = Array.from({length:lengths},(_,i) => {
          const start=i*stride;
          let end=start+stride-1;
          while (end>start && samples[end]===0) end--;
          return (end-start+1)/buffer.sampleRate;
        });
        packs.set(value,{buffer,durations});
      })
      .catch(() => {})
      .finally(() => rates.delete(value));
    rates.set(value,pending);
  }

  // Capture readiness once per sequence. Never add speech partway through.
  function prepare(value,volume,beat,count) {
    const pack = packs.get(value);
    if (volume<=0 || !pack || count<1 || count>lengths || beat<.20) return null;
    const longest = Math.max(...pack.durations.slice(0,count));
    if (longest/1.28>beat-.018) return null;
    return {pack,volume,neededBeat:longest/1.28+.018};
  }

  function schedule(context,plan,at,ordinal,beat,output,track) {
    const duration = plan?.pack.durations[ordinal-1];
    if (!duration || plan.neededBeat>beat+1e-7) return null;
    const speed=Math.max(1,duration/(beat-.018)), end=at+duration/speed;
    const osc=context.createBufferSource(), gain=context.createGain();
    osc.buffer=plan.pack.buffer;osc.playbackRate.value=speed;
    // The voice may use the reserve on count-in beats. Keep its peak
    // separate from the existing click and instrument level controls.
    const level=.26*plan.volume/100, edge=Math.min(.004,(end-at)/3);
    gain.gain.setValueAtTime(0,at);
    gain.gain.linearRampToValueAtTime(level,at+edge);
    gain.gain.setValueAtTime(level,end-edge);
    gain.gain.linearRampToValueAtTime(0,end);
    osc.connect(gain);gain.connect(output);
    const voice={osc,gain,start:at,end,level,spoken:true};
    track?.add(voice);
    osc.onended=()=>{track?.delete(voice);osc.disconnect();gain.disconnect()};
    osc.start(at,(ordinal-1)*slot,duration);
    return voice;
  }

  function cancel(voice) {
    if (!voice?.spoken) return false;
    const {osc,gain,start,end,level}=voice, now=osc.context.currentTime;
    try {
      if (now<=start || now>=end) osc.stop(now);
      else {
        const stop=Math.min(end,now+.007), parameter=gain.gain;
        if (parameter.cancelAndHoldAtTime) parameter.cancelAndHoldAtTime(now);
        else {
          parameter.cancelScheduledValues(now);
          parameter.setValueAtTime(level,now);
        }
        parameter.linearRampToValueAtTime(0,stop);
        osc.stop(stop);
      }
    } catch {}
    return true;
  }

  window.UTSpokenCount=Object.freeze({language,preload,prepare,schedule,cancel,ready:value=>packs.has(value)});
})();
