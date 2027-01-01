// One sentinel per document. A transport, input or player owns only its own
// activity flag. No polling, audio changes, persistent preferences or fallback.
(() => {
  let api;
  try { api=navigator.wakeLock; } catch { return; }
  if (typeof api?.request!=='function') return;

  const activities=new Set();
  let lock, pending=false, departed=false, revision=0, retry, retried=false;
  const needed=()=>activities.size && !document.hidden && !departed;

  async function sync() {
    if (!needed()) {
      revision++;
      clearTimeout(retry);
      retry=null;
      retried=false;
    }
    if (pending || retry || Boolean(lock)===Boolean(needed())) return;
    pending=true;
    const id=revision, releasing=Boolean(lock);
    try {
      if (lock) {
        const old=lock;
        lock=null;
        await old.release();
      } else {
        const next=await api.request('screen');
        if (id!==revision || !needed()) {
          await next.release();
        } else if (!next.released) {
          lock=next;
          next.addEventListener('release',()=>{
            if (lock!==next) return;
            lock=null;
            // A platform can revoke a visible lock for power reasons. Try once
            // per active period, never loop on repeated revocation or denial.
            if (needed() && !retried) {
              retried=true;
              retry=setTimeout(()=>{retry=null;sync()},1000);
            }
          },{once:true});
        }
      }
    } catch { /* Denial must not affect playback or recording. */ }
    finally {
      pending=false;
      if (id!==revision || (!lock && needed() && releasing)) sync();
    }
  }

  function set(owner,on) {
    if (activities.has(owner)===Boolean(on)) return;
    const active=Boolean(activities.size);
    if (on) activities.add(owner); else activities.delete(owner);
    if (active!==Boolean(activities.size)) sync();
  }
  globalThis.UTScreenWake=set;
  document.addEventListener('visibilitychange',sync);
  addEventListener('pagehide',()=>{departed=true;sync()});
  addEventListener('pageshow',()=>{departed=false;sync()});

  // Review players are created and replaced dynamically. Observe termination
  // on the element itself, even when its dialog or take has already gone.
  document.addEventListener('play',({target})=>{
    if (target.tagName!=='AUDIO' || target.paused || activities.has(target)) return;
    const ends=['pause','ended','emptied','error'];
    function stop() {
      if (!target.paused && !target.ended && !target.error && target.isConnected) return;
      for (const name of ends) target.removeEventListener(name,stop);
      set(target,false);
    }
    for (const name of ends) target.addEventListener(name,stop);
    set(target,true);
  },true);
})();
