/* Practice steps use the same pool and grading as free practice. */
window.UTLearningSteps = {
 reading:[
  {id:'names',name:'基本の音名',goal:'中央のドからソまでの音名を読む。',description:'ト音記号・C管・ド〜ソ。',range:'names',clef:'treble',level:'basic'},
  {id:'lines',name:'五線の線の上',goal:'線を貫く音符を読み分ける。',description:'ト音記号・第1線から第5線。',range:'lines',clef:'treble',level:'basic'},
  {id:'spaces',name:'五線の線と線の間',goal:'線の間にある音符を読み分ける。',description:'ト音記号・第1間から第4間。',range:'spaces',clef:'treble',level:'basic'},
  {id:'staff',name:'五線の中の音',goal:'線と間の音を組み合わせて読む。',description:'ト音記号・第1線から第5線の範囲。',range:'staff',clef:'treble',level:'basic'},
  {id:'ledger',name:'加線のある音',goal:'短い加線を目印に、五線の外の音を読む。',description:'ト音記号の直近の加線とその周辺。',range:'ledger',clef:'treble',level:'basic'},
  {id:'accidentals',name:'臨時記号',goal:'シャープとフラットなどを含めて音名を読む。',description:'ト音記号・譜表周辺・♭、♯、♮。',range:'basic',clef:'treble',level:'chromatic'},
  {id:'clefs',name:'ト音記号とヘ音記号',goal:'音部記号が変わっても音名を読めるようにする。',description:'両方の音部記号・五線の範囲。',range:'staff',clef:'both',level:'basic'},
  {id:'transpose',name:'移調楽器',goal:'B♭管の記譜音から実際に鳴る音を答える。',description:'B♭クラリネット・ト音記号・実音で解答。',range:'basic',clef:'treble',level:'basic',instrument:'bbClarinet',language:'concert'},
  {id:'review',name:'総合練習',goal:'音部記号と臨時記号を確かめて音名を読む。',description:'両方の音部記号・全音域・臨時記号あり。',range:'all',clef:'both',level:'all'}
 ].map(item=>({...item,help:'正解の音を聴く'})),
 rhythm:[
  {id:'quarter',name:'四分音符',goal:'1拍ずつ、押してはなす。',description:'2/4拍子・1小節・テンポ60。',meter:'2/4',bpm:60,bars:1,patterns:[['m3-0-1','m3-0-1']]},
  {id:'half',name:'四分音符と二分音符',goal:'1拍と2拍の長さを押し分ける。',description:'4/4拍子・1小節・テンポ64。',meter:'4/4',bpm:64,bars:1,patterns:[['m2-0-1','m3-0-1','m3-0-1'],['m3-0-1','m3-0-1','m2-0-1']]},
  {id:'rest',name:'四分休符',goal:'1拍、押さずに待つ。',description:'4/4拍子・1小節・テンポ64。',meter:'4/4',bpm:64,bars:1,patterns:[['m3-0-1','m8-1-2','m3-0-1','m3-0-1'],['m3-0-1','m3-0-1','m8-1-2','m3-0-1'],['m3-0-1','m8-1-2','m3-0-1','m8-1-2']]},
  {id:'eighth',name:'八分音符',goal:'1拍を2つに分けて演奏する。',description:'4/4拍子・1小節・テンポ72。',meter:'4/4',bpm:72,bars:1,patterns:[['m4-0-2','m3-0-1','m3-0-1','m3-0-1'],['m3-0-1','m4-0-2','m3-0-1','m4-0-2']]},
  {id:'dotted-half',name:'付点二分音符',goal:'3拍の長さを保つ。',description:'4/4拍子・1小節・テンポ72。',meter:'4/4',bpm:72,bars:1,patterns:[['m11-0-1','m3-0-1'],['m3-0-1','m11-0-1']]},
  {id:'sixteenth',name:'十六分音符',goal:'四分音符の1拍を4つに分けて演奏する。',description:'4/4拍子・1小節・テンポ72。',meter:'4/4',bpm:72,bars:1,patterns:[['m3-0-1','m5-0-4','m4-0-2','m3-0-1'],['m5-0-4','m3-0-1','m3-0-1','m20-0-3']]},
  {id:'dotted-quarter',name:'付点四分音符',goal:'6/8拍子の1拍を感じながら演奏する。',description:'6/8拍子・1小節・付点四分音符を1拍としてテンポ60。',meter:'6/8',bpm:60,bars:1,patterns:[['m36-1-2','m35-0-3'],['m35-0-3','m36-1-2'],['m36-1-2','m36-1-2']]},
  {id:'tie',name:'タイ',goal:'タイの間、指をはなさず押し続ける。',description:'4/4拍子・2小節・テンポ72。',meter:'4/4',bpm:72,bars:2,patterns:[['m26-0-2','m3-0-1','m3-0-1'],['m3-0-1','m3-0-1','m27-1-4'],['m29-0-4','m3-0-1','m3-0-1']]},
  {id:'triple',name:'3拍子のリズム',goal:'1小節の3拍を感じて演奏する。',description:'3/4拍子・2小節・テンポ76。',meter:'3/4',bpm:76,bars:2,level:'middle'},
  {id:'compound',name:'6/8拍子のリズム',goal:'3つの八分音符をひとまとまりに感じる。',description:'6/8拍子・2小節・テンポ72。',meter:'6/8',bpm:72,bars:2,level:'advanced'},
  {id:'review',name:'総合練習',goal:'音符、休符、長さの違いをまとめて練習する。',description:'4/4拍子・4小節・テンポ88。',meter:'4/4',bpm:88,bars:4,level:'expert'}
 ].map(item=>({...item,guide:true,help:'お手本とガイド線'}))
};
