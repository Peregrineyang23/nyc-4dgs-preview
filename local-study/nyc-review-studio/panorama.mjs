const TAU=2*Math.PI, rad=Math.PI/180;
const vertex='attribute vec2 point; varying vec2 p; void main(){p=point;gl_Position=vec4(point,0.,1.);}';
const fragment=`precision highp float;
varying vec2 p;
uniform sampler2D image, body;
uniform vec2 extent, yaw, pitch;
void main(){
  vec3 ray=normalize(vec3(p*extent,1.));
  vec2 yz=vec2(pitch.x*ray.y+pitch.y*ray.z,-pitch.y*ray.y+pitch.x*ray.z);
  vec3 world=vec3(yaw.x*ray.x+yaw.y*yz.y,yz.x,-yaw.y*ray.x+yaw.x*yz.y);
  vec2 uv=vec2(.5+atan(world.x,world.z)/6.28318530718,.5-asin(clamp(world.y,-1.,1.))/3.14159265359);
  vec4 car=texture2D(body,uv);
  gl_FragColor=vec4(mix(texture2D(image,uv).rgb,car.rgb,car.a),1.);
}`;

function webgl(canvas,gl,body){
  function compile(type,code){
    const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    return s;
  }
  const program=gl.createProgram();
  gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const pos=gl.getAttribLocation(program,'point');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
  for(const [i,name] of ['image','body'].entries()){
    gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
    for(const mode of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,mode,gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    gl.uniform1i(gl.getUniformLocation(program,name),i);
  }
  let bodyReady=false;
  const loc=name=>gl.getUniformLocation(program,name),extent=loc('extent'),yaw=loc('yaw'),pitch=loc('pitch');
  return (video,fresh,v)=>{
    if(body?.naturalWidth&&!bodyReady){
      gl.activeTexture(gl.TEXTURE1);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,body);bodyReady=true;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.viewport(0,0,canvas.width,canvas.height);
    if(fresh)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,video);
    const height=Math.tan(v.fov*rad/2);gl.uniform2f(extent,height*canvas.width/canvas.height,height);
    gl.uniform2f(yaw,Math.cos(v.yaw*rad),Math.sin(v.yaw*rad));gl.uniform2f(pitch,Math.cos(v.pitch*rad),Math.sin(v.pitch*rad));
    gl.drawArrays(gl.TRIANGLES,0,3);
  };
}

function software(canvas,body){
  const src=document.createElement('canvas');src.width=720;src.height=360;
  const reader=src.getContext('2d',{willReadFrequently:true}),ctx=canvas.getContext('2d');
  let pixels,lookup,key='',output;
  return (video,fresh,v)=>{
    if(fresh||!pixels){
      reader.drawImage(video,0,0,720,360);
      if(body?.naturalWidth)reader.drawImage(body,0,0,720,360);
      pixels=new Uint32Array(reader.getImageData(0,0,720,360).data.buffer);
    }
    const next=[canvas.width,canvas.height,v.yaw,v.pitch,v.fov].join(',');
    if(next!==key){
      key=next;const w=canvas.width,h=canvas.height,f=Math.tan(v.fov*rad/2);
      const c=Math.cos(v.pitch*rad),s=Math.sin(v.pitch*rad),a=Math.cos(v.yaw*rad),b=Math.sin(v.yaw*rad);
      lookup=new Uint32Array(w*h);output=ctx.createImageData(w,h);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const dx=((2*x+1)/w-1)*f*w/h,dy=(1-(2*y+1)/h)*f,z=c-s*dy;
        const u=.5+Math.atan2(a*dx+b*z,a*z-b*dx)/TAU;
        const t=.5-Math.asin((c*dy+s)/Math.hypot(dx,dy,1))/Math.PI;
        lookup[y*w+x]=Math.min(359,Math.max(0,t*360|0))*720+((u*720|0)+720)%720;
      }
    }
    const dst=new Uint32Array(output.data.buffer);
    for(let i=0;i<dst.length;i++)dst[i]=pixels[lookup[i]];
    ctx.putImageData(output,0,0);
  };
}

export class Panorama {
  constructor(canvas,video,onchange,body){
    this.canvas=canvas;this.video=video;this.onchange=onchange;
    this.body=body;
    body?.addEventListener('load',()=>{this.fresh=this.dirty=true});
    this.view={yaw:0,pitch:0,fov:90};this.active=false;this.dirty=true;this.fresh=true;
    this.pointers=new Map();this.frameToken=0;
    for(const event of ['loadeddata','seeked','canplay','emptied','resize'])video.addEventListener(event,()=>{this.fresh=true;this.dirty=true});
    if(video.requestVideoFrameCallback){
      const notify=(_,frame)=>{
        this.fresh=true;this.onframe?.(frame.mediaTime);
        video.requestVideoFrameCallback(notify);
      };
      video.requestVideoFrameCallback(notify);
    }
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.lost=true});
    canvas.addEventListener('webglcontextrestored',()=>{this.draw=undefined;this.lost=false;this.fresh=this.dirty=true});
    canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});this.pointers.set(e.pointerId,[e.clientX,e.clientY])};
    canvas.onpointermove=e=>{
      const old=this.pointers.get(e.pointerId);if(!old)return;
      const other=[...this.pointers.entries()].find(([id])=>id!==e.pointerId)?.[1];
      const dx=e.clientX-old[0],dy=e.clientY-old[1];this.pointers.set(e.pointerId,[e.clientX,e.clientY]);
      if(other){
        const before=Math.hypot(old[0]-other[0],old[1]-other[1]),after=Math.hypot(e.clientX-other[0],e.clientY-other[1]);
        if(after>2)this.set({...this.view,fov:this.view.fov*before/after},true);
      }else{
        const k=this.view.fov/Math.max(1,canvas.clientHeight);
        this.set({...this.view,yaw:this.view.yaw-dx*k,pitch:this.view.pitch+dy*k},true);
      }
    };
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>this.pointers.delete(e.pointerId));
    canvas.addEventListener('wheel',e=>{e.preventDefault();this.set({...this.view,fov:this.view.fov*Math.exp(.0012*e.deltaY)},true)},{passive:false});
    canvas.ondblclick=()=>this.reset(true);
    canvas.onkeydown=e=>{
      const v={...this.view};
      if(e.key==='ArrowLeft')v.yaw-=6;else if(e.key==='ArrowRight')v.yaw+=6;
      else if(e.key==='ArrowUp')v.pitch+=6;else if(e.key==='ArrowDown')v.pitch-=6;
      else if(e.key==='+'||e.key==='=')v.fov-=5;else if(e.key==='-')v.fov+=5;
      else if(e.key==='Home'){this.reset(true);e.preventDefault();return}else return;
      e.preventDefault();this.set(v,true);
    };
  }
  set(view,notify=false){
    this.view={yaw:((view.yaw+180)%360+360)%360-180,pitch:Math.min(90,Math.max(-90,view.pitch)),fov:Math.min(115,Math.max(35,view.fov))};
    this.canvas.dataset.view=[this.view.yaw,this.view.pitch,this.view.fov].map(x=>x.toFixed(2)).join(',');
    this.dirty=true;if(notify)this.onchange(this.view);
  }
  reset(notify=false){this.set({yaw:0,pitch:0,fov:90},notify)}
  enable(on){this.active=on;this.canvas.hidden=!on;if(on)this.fresh=this.dirty=true}
  render(){
    const c=this.canvas,v=this.video;if(!this.active||this.lost||!c.clientWidth||!c.clientHeight||v.readyState<2||v.seeking)return;
    if(!this.draw){const gl=c.getContext('webgl',{alpha:false,antialias:false,depth:false,powerPreference:'low-power'});this.cpu=!gl;this.draw=gl?webgl(c,gl,this.body):software(c,this.body);this.fresh=true}
    const scale=Math.min(devicePixelRatio||1,this.cpu?480/c.clientWidth:1.5,1440/c.clientWidth);
    const w=Math.max(1,Math.round(c.clientWidth*scale)),h=Math.max(1,Math.round(c.clientHeight*scale));
    if(c.width!==w||c.height!==h){c.width=w;c.height=h;this.dirty=true}
    if(!v.requestVideoFrameCallback&&v.currentTime!==this.frameToken){this.fresh=true;this.frameToken=v.currentTime}
    if(this.fresh||this.dirty){this.draw(v,this.fresh,this.view);this.fresh=this.dirty=false}
  }
}
