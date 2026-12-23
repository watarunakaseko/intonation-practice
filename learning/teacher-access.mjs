// Regenerate the public verifier with tools/set-teacher-password.py.
// This client-side check discourages casual use. It cannot establish identity.
const verifier = {"iterations": 600000, "salt": "kenp7rCLHwHOLKc6fKv/zA==", "digest": "1CawaZ4UeQCV10973WX5Lxb/Gm+I2qGVB04iUAFcRKk="};

async function matches(value){
  const bytes=new TextEncoder().encode(value);
  try{
    const key=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveBits']);
    const salt=Uint8Array.from(atob(verifier.salt),c=>c.charCodeAt(0));
    const bits=await crypto.subtle.deriveBits({
      name:'PBKDF2',hash:'SHA-256',iterations:verifier.iterations,salt
    },key,256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)))===verifier.digest;
  }finally{bytes.fill(0)}
}

export function confirmTeacher(signal){
  if(signal.aborted)return Promise.resolve(false);
  const dialog=document.createElement('dialog');
  dialog.id='teacherAccess';
  dialog.setAttribute('aria-labelledby','teacherTitle');
  dialog.innerHTML=`<h2 id="teacherTitle">教員用</h2>
    <label for="teacherPassword">パスワードを入力してください。</label>
    <div class="teacher-field">
      <input id="teacherPassword" type="password" autocomplete="off" autocapitalize="none"
        autocorrect="off" spellcheck="false" enterkeyhint="go" aria-describedby="teacherError" autofocus>
      <button type="button" id="teacherReveal" aria-controls="teacherPassword">表示</button>
    </div>
    <p id="teacherError" role="alert"></p>
    <div class="teacher-actions">
      <button type="button" id="teacherBack">戻る</button>
      <button type="button" id="teacherNext">次へ</button>
    </div>`;
  const input=dialog.querySelector('input'),toggle=dialog.querySelector('#teacherReveal');
  const next=dialog.querySelector('#teacherNext'),error=dialog.querySelector('#teacherError');
  document.body.append(dialog);
  dialog.showModal();
  return new Promise(resolve=>{
    function hide(){
      input.type='password';toggle.textContent='表示';
    }
    function finish(accepted){
      if(!dialog.isConnected)return;
      window.removeEventListener('pagehide',cancel);
      signal.removeEventListener('abort',cancel);
      input.value='';hide();
      dialog.close();dialog.remove();
      resolve(accepted);
    }
    const cancel=()=>finish(false);
    window.addEventListener('pagehide',cancel);
    signal.addEventListener('abort',cancel);
    dialog.oncancel=e=>{e.preventDefault();cancel()};
    dialog.onclose=cancel;
    dialog.querySelector('#teacherBack').onclick=cancel;
    toggle.onclick=()=>{
      if(input.type==='password'){input.type='text';toggle.textContent='非表示'}
      else hide();
      input.focus();
    };
    function warn(message){
      error.textContent=message;
      input.setAttribute('aria-invalid','true');
      input.focus();
    }
    async function submit(){
      if(next.disabled)return;
      if(!input.value)return warn('パスワードを入力してください。');
      next.disabled=toggle.disabled=input.disabled=true;
      next.textContent='確認中…';
      hide();
      const check=matches(input.value);
      input.value='';
      let message='パスワードが違います。大文字・小文字を確認してください。';
      try{
        if(await check){finish(true);return}
      }catch{message='確認できませんでした。ブラウザを更新してお試しください。'}
      if(!dialog.isConnected)return;
      next.disabled=toggle.disabled=input.disabled=false;
      next.textContent='次へ';
      warn(message);
    }
    input.oninput=()=>{error.textContent='';input.removeAttribute('aria-invalid')};
    input.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();submit()}
    };
    next.onclick=submit;
  });
}
