// Only the container and its single score are decompressed. No filesystem, URL
// resolution or general purpose ZIP extraction. Check both headers and actual bytes.
const MiB=1024*1024
const decoder=new TextDecoder('utf-8',{fatal:true})
export function requireScore(ok,msg='楽譜の構造または数値を確認してください。'){
  if(!ok)throw new Error(msg)
}
function xml(bytes,root){
  let str=decoder.decode(bytes)
  // Accept the standard MusicXML PUBLIC declaration as inert text only.
  str=str.replace(/<!DOCTYPE\s+score-partwise\s+PUBLIC\s+"-\/\/Recordare\/\/DTD MusicXML [1-4]\.\d Partwise\/\/EN"\s+"https?:\/\/www\.musicxml\.org\/dtds\/partwise\.dtd"\s*>/,'')
  requireScore(!/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)|\0/i.test(str),'DTD・実体宣言・処理命令には対応しません。')
  requireScore(str.length<=4*MiB && (str.match(/</g)||[]).length<160000,'XMLが大きすぎます。')
  const doc=new DOMParser().parseFromString(str,'application/xml')
  const el=doc.documentElement
  requireScore(el.nodeName===root&&!doc.doctype&&!doc.querySelector('parsererror'),'単一の score-partwise 形式のMusicXML（UTF-8）を選んでください。')
  function visit(node,depth){
    requireScore(depth<40 && node.namespaceURI===el.namespaceURI && !node.prefix &&
      !['link','image','opus','credit-image','include','script','score-timewise'].includes(node.nodeName) &&
      !(depth&&node.nodeName===root),'外部参照・複数スコア・不正な階層には対応しません。')
    for(const a of node.attributes)requireScore(!['href','src','source','base','schemaLocation','noNamespaceSchemaLocation'].includes(a.localName),'外部参照には対応しません。')
    for(const child of node.children)visit(child,depth+1)
  }
  visit(el,0)
  return el
}
function check(ok){
  requireScore(ok,'MXLが破損しているか、未対応の圧縮・サイズ・パスです。')
}
function crc32(data){
  let c=-1
  for(const b of data){
    c^=b
    for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)
  }
  return ~c>>>0
}
function entries(data){
  const v=new DataView(data.buffer)
  const u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true)
  let end=data.length-22
  while(end>=0&&data.length-end<=65557&&u32(end)!==0x06054b50)end--
  check(end>=0&&data.length-end<=65557&&end+22+u16(end+20)===data.length&&u32(end+4)===0)
  const count=u16(end+10),start=u32(end+16)
  check(count<=64&&count===u16(end+8)&&start+u32(end+12)===end)
  const files=new Map(),spans=[]
  let p=start,total=0
  for(let i=0;i<count;i++){
    check(p+46<=end&&u32(p)===0x02014b50&&u16(p+34)===0)
    const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),size=u32(p+20),len=u32(p+24)
    const n=u16(p+28),local=u32(p+42)
    check(!(flags&~0x80e)&&[0,8].includes(method)&&n>0&&n<512&&local+30<=start)
    const name=decoder.decode(data.subarray(p+46,p+46+n))
    check(!files.has(name)&&!/[\\:\x00-\x1f%?#]/.test(name)&&
      name.replace(/\/$/,'').split('/').every(s=>s&&s!=='.'&&s!=='..'))
    total+=len
    check(total<=8*MiB&&len<=4*MiB&&len<=size*200+1024&&u32(local)===0x04034b50&&
      u16(local+6)===flags&&u16(local+8)===method&&u16(local+26)===n&&
      decoder.decode(data.subarray(local+30,local+30+n))===name)
    if(!(flags&8))check(u32(local+14)===crc&&u32(local+18)===size&&u32(local+22)===len)
    const offset=local+30+n+u16(local+28)
    check(offset+size<=start&&spans.every(([a,b])=>local>=b||offset+size<=a))
    spans.push([local,offset+size])
    files.set(name,{method,crc,len,payload:data.subarray(offset,offset+size)})
    p+=46+n+u16(p+30)+u16(p+32)
  }
  check(p===end)
  return files
}
async function extract(entry){
  check(entry)
  const {method,crc,len,payload}=entry
  let out=payload
  if(method===8){
    let stream
    try{stream=new DecompressionStream('deflate-raw')}
    catch{throw new Error('このブラウザでは圧縮解除できません。非圧縮のMusicXMLを選んでください。')}
    const reader=new Blob([payload]).stream().pipeThrough(stream).getReader()
    out=new Uint8Array(len)
    let p=0
    try{
      while(true){
        const {done,value}=await reader.read()
        if(done)break
        check(p+value.length<=len)
        out.set(value,p)
        p+=value.length
      }
      check(p===len)
    }finally{await reader.cancel().catch(()=>{})}
  }
  check(out.length===len&&crc32(out)===crc)
  return out
}
export async function readScore(file){
  requireScore(file.size>0&&file.size<=4*MiB&&/\.(musicxml|xml|mxl)$/i.test(file.name),'4 MiB以内の .musicxml / .xml / .mxl を選んでください。')
  let bytes=new Uint8Array(await file.arrayBuffer())
  if(/\.mxl$/i.test(file.name)){
    const files=entries(bytes)
    const container=xml(await extract(files.get('META-INF/container.xml')),'container')
    const roots=container.querySelectorAll(':scope > rootfiles > rootfile')
    requireScore(roots.length===1,'複数のスコア・代替版には対応しません。1曲ずつ書き出してください。')
    const path=roots[0].getAttribute('full-path')
    check(path&&/\.(musicxml|xml)$/i.test(path)&&![...files.keys()].some(k=>k!==path&&k!=='META-INF/container.xml'&&/\.(musicxml|xml|mxl)$/i.test(k)))
    bytes=await extract(files.get(path))
  }
  return xml(bytes,'score-partwise')
}
