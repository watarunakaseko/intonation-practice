// Keep the single-screen shell and modules together across HTTP cache refreshes.
const layout=new URL(import.meta.url).search;
const {programs,base,release}=await import('./registry.mjs'+layout);

const $=id=>document.getElementById(id);
// Keep distributed routes as aliases. Share only the canonical project link.
const view=new URLSearchParams(location.search).get('view');
const active=view?programs.find(p=>p.views.some(v=>v.id===view)):programs[0];
$("phrase").hidden=!programs.some(p=>p.id==="phrase");
if(active?.id==="phrase") location.replace("./phrase/");
$('links').hidden=!active;
$('links').onclick=()=>{
  const id=active===programs[0]?'':active.views[0].id;
  $('address').value=base+(id?'?view='+id:'');
  $('qr').href=$('qr').querySelector('img').src='./qr/'+(id||'lab')+'.svg';
  $('copied').textContent='';
  $('access').showModal();
};
$('copy').onclick=async()=>{
  try{
    await navigator.clipboard.writeText($('address').value);
    $('copied').textContent='コピーしました。';
  }catch{
    $('address').select();
    $('copied').textContent='選択したURLを手動でコピーしてください。';
  }
};
if(!active){
  $('project').textContent='この実験は現在公開していません。';
}else if(active.id!=="phrase"){
  try{
    const module=await import('./'+active.id+'/ui.mjs'+layout);
    module.mount($('project'),active);
  }catch(error){
    $('project').textContent='実験を読み込めませんでした。通信を確認して再読み込みしてください。';
    console.error(error);
  }
}
const footer=document.createElement('footer');
footer.textContent='ULTRA TUNE　'+release;
document.body.append(footer);
