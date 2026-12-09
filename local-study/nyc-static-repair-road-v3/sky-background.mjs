// Direction-only artistic background. The lower hemisphere is a colour field,
// not ground geometry or a photographic claim. No building silhouettes are extended.
export const skyVertexShader = `
varying vec3 direction;
void main(){
  direction=normalize(position);
  vec3 viewDirection=mat3(viewMatrix)*position;
  vec4 p=projectionMatrix*vec4(viewDirection,1.0);
  gl_Position=vec4(p.xy,p.w*0.99999,p.w);
}`;
export const skyFragmentShader = `
uniform sampler2D pano;
uniform float yaw;
uniform float uSign;
uniform float lowerBlendRad;
uniform vec3 groundColour;
varying vec3 direction;
void main(){
  vec3 d=normalize(direction);
  float elevation=asin(clamp(d.z,-1.0,1.0));
  vec2 uv=vec2(fract(0.5+uSign*(atan(d.y,d.x)-yaw)/6.28318530718),0.5+max(elevation,0.0)/3.14159265359);
  vec4 photo=texture2D(pano,uv);
  // Preserve each longitude's observed/interpolated horizon colour. A full-ring
  // average would introduce an artificial blue band into the white forward sky.
  vec3 horizonColour=texture2D(pano,vec2(uv.x,0.5)).rgb;
  vec3 lower=mix(horizonColour,groundColour,smoothstep(0.0,lowerBlendRad,-elevation));
  gl_FragColor=vec4(elevation>=0.0?photo.rgb:lower,1.0);
}`;
