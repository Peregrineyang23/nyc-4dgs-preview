import * as THREE from 'three';

// The calibrated panorama camera attaches to car.root. Apply suspension and grade below that root.
export async function installTeslaContact(adapter){
  const app=adapter.app,car=app.car,road=adapter.entries.get('road-route-v3');
  const response=await fetch('/nyc-4dgs-preview/local-study/nyc-review-studio/native-hood/tesla-road-profile.json');
  if(!response.ok)throw Error('Tesla road profile '+response.status);
  const profile=await response.json();await car.ready;
  if(road.spec.asset.sha256!==profile.road)throw Error('Tesla support surface changed');
  const samples=profile.samples,visual=new THREE.Group(),root=car.root;
  const children=[...root.children];root.add(visual);for(const child of children)visual.add(child);
  const wheels=profile.names.map(name=>{
    const node=car.model.getObjectByName(name),rubber=[];
    node.traverse(mesh=>{if(mesh.isMesh&&[].concat(mesh.material).some(m=>m.name==='Tire1Mtl'))rubber.push(mesh)});
    if(!rubber.length)throw Error('Missing rubber on '+name);
    const bounds=new THREE.Box3(),p=new THREE.Vector3();
    for(const mesh of rubber){
      const a=mesh.geometry.attributes.position;
      for(let i=0;i<a.count;i++)bounds.expandByPoint(p.fromBufferAttribute(a,i));
    }
    const center=bounds.getCenter(new THREE.Vector3()),radius=Math.max(bounds.max.z-center.z,bounds.max.x-center.x);
    const pieces=node.children.filter(m=>m.isMesh).map(mesh=>{
      const a=mesh.geometry.attributes.position;let largest=0;
      for(let i=0;i<a.count;i++)largest=Math.max(largest,Math.hypot(a.getX(i)-center.x,a.getZ(i)-center.z));
      // The export groups portions of the wheel arch with the rim. Only pieces inside
      // the tire envelope rotate around its measured axis. GLTF primitive nodes have identity rest transforms.
      return {mesh,roll:rubber.includes(mesh)||largest<=radius*1.025};
    });
    return {node,rubber,center,pieces,z:node.position.z};
  });
  const shadow=car.shadow,shadowScene=new THREE.Scene(),shadowMat=shadow.material.clone();
  shadowMat.onBeforeCompile=program=>{
    program.vertexShader=program.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
      vec4 groundPoint=modelMatrix*vec4(transformed,1.);vec3 rayToRoad=groundPoint.xyz-cameraPosition;
      float lengthToRoad=length(rayToRoad);
      float slack=min(.08*lengthToRoad,.16*lengthToRoad/max(.5,-rayToRoad.z));
      vec4 depthAtRoad=projectionMatrix*viewMatrix*vec4(groundPoint.xyz-normalize(rayToRoad)*slack,1.);
      gl_Position.z=gl_Position.w*depthAtRoad.z/depthAtRoad.w;`);
  };
  const shadowCopy=new THREE.Mesh(shadow.geometry,shadowMat);shadowCopy.matrixAutoUpdate=false;
  shadowScene.add(shadowCopy);
  const drawLayer=30,selected=[];
  function include(object){selected.push([object,object.layers.mask]);object.layers.enable(drawLayer)}
  visual.traverse(include);app.scene.traverse(obj=>{if(obj.isLight)include(obj)});
  const desired=new THREE.Quaternion(),euler=new THREE.Euler(),inv=new THREE.Quaternion(),pos=new THREE.Vector3();
  const spin=new THREE.Matrix4(),shift=new THREE.Matrix4(),steering=new THREE.Quaternion();
  let active=false,height=0;
  function restore(){
    if(!active)return;
    active=false;visual.position.set(0,0,0);visual.quaternion.identity();
    for(const w of wheels){
      w.node.position.z=w.z;w.node.matrixAutoUpdate=true;w.node.updateMatrix();
      for(const {mesh} of w.pieces){mesh.matrixAutoUpdate=true;mesh.updateMatrix()}
    }
  }
  function align(){
    if(!app.showCar||!root.visible||!road.group.visible){restore();return false}
    const index=Math.max(0,Math.min(samples.length-1,app.T*(samples.length-1)/30));
    const i=Math.floor(index),j=Math.min(i+1,samples.length-1),f=index-i,a=samples[i],b=samples[j];
    if(!a[8]||!b[8]){restore();return false}
    const value=k=>a[k]+f*(b[k]-a[k]);
    const rx=value(1),sx=value(2),sy=value(3);
    root.updateWorldMatrix(true,false);
    root.getWorldQuaternion(inv);const nativeYaw=euler.setFromQuaternion(inv,'ZYX').z;
    desired.setFromEuler(euler.set(Math.atan(sy/Math.sqrt(1+sx*sx)),-Math.atan(sx),nativeYaw,'ZYX'));
    root.getWorldPosition(pos);height=rx-pos.z;
    visual.position.set(0,0,height).applyQuaternion(inv.invert());
    visual.quaternion.copy(inv).multiply(desired);
    for(const w of wheels){
      const n=w.node,c=w.center;
      n.position.z=w.z;n.matrixAutoUpdate=false;
      steering.setFromEuler(euler.set(0,0,n.name.startsWith('wheel_f')?car.steerSmoothed:0,'ZYX'));
      n.matrix.compose(n.position,steering,n.scale);n.matrixWorldNeedsUpdate=true;
      spin.makeTranslation(c.x,c.y,c.z).multiply(shift.makeRotationY(car.spin)).multiply(shift.makeTranslation(-c.x,-c.y,-c.z));
      for(const {mesh,roll} of w.pieces){
        mesh.matrixAutoUpdate=false;if(roll)mesh.matrix.copy(spin);else mesh.matrix.identity();
        mesh.matrixWorldNeedsUpdate=true;
      }
    }
    visual.updateWorldMatrix(true,true);
    for(const [k,w] of wheels.entries()){
      let low=Infinity;
      for(const mesh of w.rubber){
        const p=mesh.geometry.attributes.position,m=mesh.matrixWorld.elements;
        for(let v=0;v<p.count;v++)low=Math.min(low,m[2]*p.getX(v)+m[6]*p.getY(v)+m[10]*p.getZ(v)+m[14]);
      }
      w.node.position.z+=(value(k+4)-low)/w.node.parent.matrixWorld.elements[10];
      w.node.matrix.setPosition(w.node.position);w.node.matrixWorldNeedsUpdate=true;
    }
    visual.updateWorldMatrix(true,true);active=true;return true;
  }
  function finish(renderer,render,cam){
    if(!active||!app.showCar)return;
    const visible=shadow.visible,mask=cam.layers.mask;
    try{
      if(visible){
        shadowCopy.matrix.copy(shadow.matrixWorld);shadowCopy.matrixWorldNeedsUpdate=true;
        render.call(renderer,shadowScene,cam);
      }
      shadow.visible=false;cam.layers.set(drawLayer);
      render.call(renderer,app.scene,cam);
    }finally{cam.layers.mask=mask;shadow.visible=visible}
  }
  const handle={align,finish,restore,snapshot:()=>({active,body_offset:active?height:0}),dispose(){
    restore();for(const [object,mask] of selected)object.layers.mask=mask;
    for(const child of children)root.add(child);
    visual.removeFromParent();shadowMat.dispose();delete adapter.teslaContact;
  }};
  adapter.teslaContact=handle;return handle;
}
