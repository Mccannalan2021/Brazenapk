// Original ambient compositions. The first five are bundled WAV files; the other
// 45 are generated offline only when chosen, so startup and APK size stay small.
const groups=[
 ["Midnight",55,[0,3,7,10]],
 ["Dark Romance",65.406,[0,3,7,12]],
 ["Slow Connection",73.416,[0,4,7,14]],
 ["Energy",82.407,[0,3,7,12]],
 ["Relaxation",49,[0,7,12,19]],
] as const;
const titles=["Velvet","Ember","Twilight","Echo","Dusk","Moonlight","Horizon","Stillwater","Nocturne"];
export const generatedMusic=groups.flatMap((g,group)=>titles.map((title,variation)=>({id:group*9+variation,name:g[0]+" · "+title,group:g[0]})));
export const ambientGroups=groups.map(g=>g[0]);
export const AMBIENT_BYTES=256044;
export async function synthesizeAmbient(id:number, yieldWork:()=>Promise<void>=()=>Promise.resolve()):Promise<Uint8Array>{
 if(!Number.isInteger(id)||id<0||id>=45)throw new Error("Unknown ambient track");
 const gi=Math.floor(id/9),vi=id%9,rate=16000,seconds=8,n=rate*seconds,bytes=new Uint8Array(AMBIENT_BYTES),d=new DataView(bytes.buffer);
 const str=(offset:number,s:string)=>{for(let i=0;i<s.length;i++)bytes[offset+i]=s.charCodeAt(i);};
 str(0,"RIFF");d.setUint32(4,36+n*2,true);str(8,"WAVE");str(12,"fmt ");d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);str(36,"data");d.setUint32(40,n*2,true);
 const tau=2*Math.PI,root=groups[gi][1]*Math.pow(2,[0,2,5,7,-2,3,4,-5,9][vi]/12);
 const freqs=groups[gi][2].map(note=>Math.round(root*Math.pow(2,note/12)*seconds)/seconds);
 const pulse=gi===3?12:gi===4?2:4+vi%4;
 for(let i=0;i<n;i++){
   const t=i/rate;let v=0;
   for(let j=0;j<freqs.length;j++){const f=freqs[j],env=.55+.45*Math.cos(tau*(j+1)*t/seconds+vi*.6+j);v+=(Math.sin(tau*f*t+j)+.12*Math.sin(tau*f*2*t+j)+.04*Math.sin(tau*f*3*t+j))*env/(j+2);}
   const beat=Math.pow(.5-.5*Math.cos(tau*pulse*t/seconds),gi===3?4:2);
   v=v*.24+Math.sin(tau*Math.round(root/2*seconds)/seconds*t)*(.04+gi*.008)*beat;
   const noteIndex=Math.floor(t*4)%freqs.length,local=t*4-Math.floor(t*4);
   v+=Math.sin(tau*freqs[noteIndex]*2*t)*Math.sin(Math.PI*local)**2*.025*(gi===3?1.5:1);
   const edge=Math.min(1,i/128,(n-1-i)/128);d.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,v*edge))*32767),true);
   if(i>0&&i%4096===0)await yieldWork();
 }
 return bytes;
}
