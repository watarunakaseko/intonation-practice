import {programs,base,release} from './registry.mjs';

const $=id=>document.getElementById(id);
const routes=new Map([['','ULTRA LAB']]);
for(const p of programs)for(const item of p.views)routes.set(item.id,item.name);
const view=()=>new URLSearchParams(location.search).get('view')||'';
const active=view()?programs.find(p=>p.views.some(v=>v.id===view())):programs[0];
function showLink(){
  const id=$('destination').value;
  $('address').value=base+(id?'?view='+id:'');
  $('qr').href=$('qr').querySelector('img').src='./qr/'+(id||'lab')+'.svg';
  $('copied').textContent='';
}
for(const [id,label] of routes)$('destination').add(new Option(label,id));
$('destination').onchange=showLink;
$('links').onclick=()=>{
  $('destination').value=routes.has(view())?view():'';
  showLink();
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
  document.querySelector('.notice').hidden=true;
  $('project').textContent='この実験は現在公開していません。';
}else{
  try{
    const module=await import('./'+active.id+'/ui.mjs');
    module.mount($('project'),active,view());
  }catch(error){
    $('project').textContent='実験を読み込めませんでした。通信を確認して再読み込みしてください。';
    console.error(error);
  }
}
const footer=document.createElement('footer');
footer.textContent='ULTRA TUNE　'+release;
document.body.append(footer);
