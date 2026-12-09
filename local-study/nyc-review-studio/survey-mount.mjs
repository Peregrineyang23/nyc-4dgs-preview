// The timestamps are the media presentation times of the source panoramas, in milliseconds.
export function sampleSurveyMount(keys,ms,position,orientation,nextOrientation){
  let lo=0,hi=keys.length-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(keys[mid].ms<=ms)lo=mid;else hi=mid;
  }
  const a=keys[lo],b=keys[hi];
  const f=Math.max(0,Math.min(1,(ms-a.ms)/(b.ms-a.ms)));
  position.set(...a.eye.map((v,i)=>v+f*(b.eye[i]-v)));
  orientation.fromArray(a.rotation).slerp(nextOrientation.fromArray(b.rotation),f);
}
