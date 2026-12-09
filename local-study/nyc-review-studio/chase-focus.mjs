// Inspect the opening light from the recorded chase eye without moving the vehicle rig.
export function focusOpeningSignal(ctl,focus){
  const cam=ctl.camera,previous=ctl.update,owned=Object.hasOwn(ctl,'update'),mode=ctl.mode;
  const saved={p:cam.position.clone(),q:cam.quaternion.clone(),up:cam.up.clone(),fov:cam.fov};
  const target=cam.position.clone().fromArray(focus.target);
  ctl.setMode('chase');
  function aim(){
    cam.position.fromArray(focus.eye);cam.up.set(0,0,1);cam.lookAt(target);cam.fov=focus.fov;
    cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
  }
  ctl.update=function(...args){previous.apply(this,args);aim();};
  aim();
  return ()=>{
    if(owned)ctl.update=previous;else delete ctl.update;
    ctl.setMode(mode);cam.position.copy(saved.p);cam.quaternion.copy(saved.q);cam.up.copy(saved.up);cam.fov=saved.fov;
    cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
  };
}
