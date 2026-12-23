// Browser UI fixture. Transport only. No socket, microphone or timing stubs.
// Run the independent werift test for actual ICE / DTLS / SCTP.
(() => {
  const bus=new BroadcastChannel('class-test');
  const channels=new Map();
  Object.defineProperty(navigator,'locks',{value:undefined});
  class Link {
    constructor(pc,label){this.pc=pc;this.label=label;this.readyState='connecting'}
    send(data){
      if(window.dropClassMessages)return;
      bus.postMessage({to:this.pc.other,data});
    }
    close(){
      if(this.readyState==='closed')return;
      this.readyState='closed';bus.postMessage({to:this.pc.other,close:true});this.onclose?.();
    }
  }
  window.RTCPeerConnection=class Fixture {
    constructor(){
      this.id=crypto.randomUUID();this.iceGatheringState='complete';channels.set(this.id,this);
      window.lastClassConnection=this;
    }
    createDataChannel(label){return this.channel=new Link(this,label)}
    createOffer(){return {sdp:'a=id:'+this.id+'\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 123 127.0.0.1 5678 typ host\r\n'}}
    createAnswer(){return this.createOffer()}
    setLocalDescription(d){this.localDescription=d}
    setRemoteDescription(d){
      this.other=d.sdp.split('\r')[0].slice(5);
      if(d.type==='answer'){
        bus.postMessage({to:this.other,open:true});
        this.open();
      }
    }
    open(){
      if(!this.channel)this.ondatachannel({channel:this.createDataChannel('class-v1')});
      this.channel.readyState='open';this.channel.onopen();
    }
    close(){channels.delete(this.id);this.channel?.close()}
  };
  bus.onmessage=({data:m})=>{
    const pc=channels.get(m.to);if(!pc)return;
    if(m.open)pc.open();
    else if(m.close)pc.close();
    else pc.channel.onmessage({data:m.data});
  };
})();
