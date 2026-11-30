// Capture mono microphone PCM without sending it to the speakers.
class UltraTuneCapture extends AudioWorkletProcessor {
  constructor(){
    super();this.buf=new Float32Array(2048);this.used=0;this.first=0;this.closed=false;
    this.port.onmessage=e=>{if(e.data==='stop'){this.flush();this.closed=true;this.port.postMessage({done:true})}};
  }
  flush(){
    if(!this.used)return;
    const data=this.buf.slice(0,this.used);
    this.port.postMessage({frame:this.first,data},[data.buffer]);this.used=0;
  }
  process(inputs){
    if(this.closed)return false;
    const input=inputs[0]?.[0];if(!input)return true;
    for(let i=0;i<input.length;i++){
      if(this.used===0)this.first=currentFrame+i;
      this.buf[this.used++]=input[i];
      if(this.used===this.buf.length)this.flush();
    }
    return true;
  }
}
registerProcessor('ultra-tune-capture',UltraTuneCapture);
