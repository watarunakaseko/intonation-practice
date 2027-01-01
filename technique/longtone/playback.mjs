// The original mono PCM16 WAV remains the only full-length copy. Everything
// scheduled here, including silence at the end, uses the same sample indices.
export function targetHz(take,row) {
  return take.hz*2**((row.note.midi-69)/12);
}

export function envelope(param,a,b,edge=.012) {
  const fade=Math.min(edge,(b-a)/3);
  param.setValueAtTime(0,a);
  param.linearRampToValueAtTime(1,a+fade);
  param.setValueAtTime(1,b-fade);
  param.linearRampToValueAtTime(0,b);
}

async function samples(ctx,take,first,end) {
  const data=await take.blob.slice(44+first*2,44+end*2).arrayBuffer();
  const pcm=new Int16Array(data);
  if(pcm.length!==end-first)throw Error();
  const buffer=ctx.createBuffer(1,pcm.length,take.rate);
  const channel=buffer.getChannelData(0);
  for(let i=0;i<pcm.length;i++)channel[i]=pcm[i]/32768;
  return buffer;
}

// One active or preparing player across both cards. A stopped player's
// outstanding Blob read can finish, but cannot attach nodes to the new one.
export function transport(api,blocked) {
  let active;
  function stop(message='停止') {
    const p=active;
    if(!p)return;
    active=null;
    clearTimeout(p.timer);
    cancelAnimationFrame(p.frame);
    p.ctx.removeEventListener('statechange',p.state);
    p.ctx.removeEventListener('sinkchange',p.route);
    for(const node of p.nodes) {
      try { node.stop() } catch {}
      node.disconnect();
    }
    p.nodes.clear();
    for(const gain of [p.voice,p.guide])gain?.disconnect();
    p.status(message);
    api.reviewActive(false);
  }
  function start(take,kind,from,to,update,status) {
    stop();
    if(blocked() || document.hidden || take.disposed)return;
    const {rate,rows}=take;
    const first=Math.round(from*rate), end=Math.round(to*rate);
    const audio=api.reviewAudio();
    if(!audio || end<=first)return status('再生できません。音声設定や再生範囲を確認してください。');
    const {ctx,output,levels}=audio;
    const p=active={take,ctx,status,nodes:new Set()};
    const valid=()=>active===p;
    const fail=()=>{if(valid())stop('再生が中断されました。もう一度お試しください。')};
    p.route=fail;
    p.state=()=>{if(ctx.state==='running')begin();else if(p.started || ctx.state==='closed')fail()};
    ctx.addEventListener('statechange',p.state);
    ctx.addEventListener('sinkchange',p.route);
    api.reviewActive(true);
    status('準備中',kind);
    p.timer=setTimeout(fail,5000);

    function channel(name,level) {
      const gain=ctx.createGain();
      gain.gain.value=level*take.mix[name]/100;
      gain.connect(output);
      p[name]=gain;
    }
    p.mix=()=>{
      for(const [name,level] of [['voice',levels.reviewVoice],['guide',levels.reviewScale]])
        p[name]?.gain.setTargetAtTime(level*take.mix[name]/100,ctx.currentTime,.015);
    };
    function connect(source,gain) {
      p.nodes.add(source);
      source.connect(gain);
      source.onended=()=>{p.nodes.delete(source);source.disconnect()};
    }
    // Read at most one chunk ahead. Use the original absolute origin for
    // every buffer, never an ended callback or a media element's currentTime.
    const chunk=4*rate;
    let next=first, cursor=0, origin, loading=false;
    const time=i=>origin+(i-first)/rate;
    async function queue() {
      loading=true;
      try {
        const last=Math.min(end,next+chunk);
        const buffer=p.voice?await samples(ctx,take,next,last):null;
        if(!valid())return;
        if(blocked() || document.hidden || ctx.state!=='running')return fail();
        if(next===first) {
          origin=ctx.currentTime+.065;
          if(p.voice)envelope(p.edge.gain,origin,time(end),.008);
        }
        if(time(next)<ctx.currentTime)return fail();
        if(buffer) {
          const source=ctx.createBufferSource();
          source.buffer=buffer;
          connect(source,p.edge);
          source.start(time(next));
        }
        if(p.guide)while(cursor<rows.length) {
          const row=rows[cursor];
          const a=Math.max(first,Math.round(row.start*rate));
          if(a>=last)break;
          cursor++;
          const b=Math.min(end,Math.round(row.end*rate));
          if(b<=a)continue;
          const voice=api.oscillator(row.note.midi,take.settings.instrument,take.hz);
          const gain=ctx.createGain();
          envelope(gain.gain,time(a),time(b));
          gain.connect(p.guide);
          connect(voice,gain);
          voice.start(time(a));
          voice.stop(time(b));
        }
        if(next===first) {
          clearTimeout(p.timer);
          status('再生中',kind);
        }
        next=last;
      } catch { fail() }
      finally { loading=false }
    }
    let position=first/rate;
    function tick() {
      if(!valid())return;
      if(blocked() || document.hidden || !take.box.getClientRects().length)return stop();
      if(origin!==undefined) {
        position=Math.max(position,Math.min(end/rate,first/rate+api.audibleTime()-origin));
        update(position);
        if(position>=end/rate)return stop('再生完了');
        // Never run the guide or cursor ahead of missing playback data.
        if(next<end && time(next)<=ctx.currentTime)return fail();
        if(!loading && next<end && time(next)-ctx.currentTime<1.5)queue();
      }
      if(valid())p.frame=requestAnimationFrame(tick);
    }
    function begin() {
      if(!valid() || p.started || ctx.state!=='running')return;
      p.started=true;
      try {
        if(kind!=='guide') {
          channel('voice',levels.reviewVoice);
          p.edge=ctx.createGain();
          p.edge.connect(p.voice);
        }
        if(kind!=='voice')channel('guide',levels.reviewScale);
        queue();
        tick();
      } catch { fail() }
    }
    begin();
  }
  return {start,stop,playing:()=>!!active,mix:take=>{if(take===active?.take)active.mix()}};
}
