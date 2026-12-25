// The Origin System behind the checklist: a live 3D star map.
// The page talks to it with two events on window:
//   'map-progress' {detail: 0..1}  share of tasks done; that share of the planets gets a gold laurel
//   'map-focus'    {detail: name}  flies to that planet
//   'map-size'     something over the map has changed place
//   'map-pulse'    {detail: true|false}  a wave from the sun; true is the big one
(() => {
const canvas = document.getElementById('map'), space = document.getElementById('space'), tags = document.getElementById('tags');
const fail = () => document.documentElement.classList.add('no3d');
if (!window.THREE) return fail();
const T = THREE;
T.ColorManagement.enabled = false;
let gl;
try { gl = new T.WebGLRenderer({canvas, antialias: true, powerPreference: 'low-power'}); } catch { return fail(); }
gl.outputColorSpace = T.LinearSRGBColorSpace;
const touch = matchMedia('(pointer:coarse)').matches, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(35, 1, .5, 700);
const TAU = Math.PI * 2, PITCH = .95;
const time = {value: 0}; // seconds, shared by the moving shaders
// Chrome trims the part of a fixed canvas that the bottom bar hides, but cuts it off the top instead,
// which leaves a black band there. A scale too small to see stops the trimming.
canvas.style.transform = 'scaleY(1.0001)';

// Repeatable random numbers, so the map looks the same on every visit.
let seed = 7;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const bell = () => (rnd() + rnd() + rnd()) / 1.5 - 1; // -1..1, mostly near 0

const NOISE = `
float h(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}
`;

// ---------- Sky ----------

// Nebula: drawn once into the six faces of a cube, then used as the background.
const sky = new T.WebGLCubeRenderTarget(touch ? 512 : 1024);
const bakeSky = () => {
  const shell = new T.Mesh(new T.SphereGeometry(10, 32, 16), new T.ShaderMaterial({
    side: T.BackSide,
    vertexShader: 'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: NOISE + `
      varying vec3 dir;
      // A soft patch of cloud round one point of the sky.
      float patchAt(vec3 d,vec3 at,float size){return exp(-dot(d-at,d-at)/(size*size));}
      void main(){
        vec3 d=normalize(dir);
        float warp=fbm(d*2.4+4.),big=fbm(d*3.4+warp*2.4),fine=fbm(d*9.+big*3.),wisp=fbm(d*22.+fine*2.);
        vec3 col=mix(vec3(.018,.066,.074),vec3(.065,.2,.21),smoothstep(.32,.7,big));
        // The first two of each colour sit where the camera looks at the start.
        float olive=patchAt(d,vec3(-.24,-.86,-.42),.19)+.6*patchAt(d,vec3(.3,-.62,-.74),.17)+.55*smoothstep(.58,.78,fbm(d*2.6+19.));
        float rust=patchAt(d,vec3(.02,-.93,-.36),.17)+.75*patchAt(d,vec3(.06,-.56,-.83),.15)+.7*smoothstep(.58,.78,fbm(d*2.2+41.));
        col+=vec3(.3,.255,.11)*olive*smoothstep(.3,.72,fine);
        col+=vec3(.27,.1,.065)*rust*smoothstep(.3,.75,fbm(d*6.+big*2.+60.));
        col+=vec3(.0,.1,.19)*patchAt(d,vec3(.42,-.72,-.55),.4)*smoothstep(.25,.65,fine); // blue on the right
        col*=.42+fine*.75+wisp*.42;
        col*=.5+.5*smoothstep(.28,.5,fbm(d*4.+80.)); // dark lanes of dust
        col+=(h(d*913.)-.5)*.012; // grain, so that the dark parts do not show bands
        gl_FragColor=vec4(col,1.);
      }`
  }));
  const s = new T.Scene(); s.add(shell);
  new T.CubeCamera(1, 20, sky).update(gl, s);
  shell.geometry.dispose(); shell.material.dispose();
};
bakeSky();
scene.background = sky.texture;

{ // Stars: few and faint.
  const at = [], tint = [];
  for (let i = 0; i < 1100; i++) {
    const a = rnd() * TAU, y = rnd() * 2 - 1, r = Math.sqrt(1 - y * y), light = .12 + .75 * rnd() ** 5;
    at.push(r * Math.cos(a) * 300, y * 300, r * Math.sin(a) * 300);
    tint.push(light * .85, light, light * .95);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
  const stars = new T.Points(g, new T.PointsMaterial({vertexColors: true, size: 1.6, sizeAttenuation: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false}));
  stars.renderOrder = -2; scene.add(stars); // behind the Warframe
}

// ---------- Sun ----------

const glowMaterial = paint => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'); x.globalCompositeOperation = 'lighter'; paint(x);
  return new T.SpriteMaterial({map: new T.CanvasTexture(c), blending: T.AdditiveBlending, depthWrite: false, transparent: true});
};
const blob = (x, stops) => {
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
};
const glow = (stops, w, h) => { const s = new T.Sprite(glowMaterial(x => blob(x, stops))); s.scale.set(w, h, 1); return s; };

// A dim rusty star with a soft halo and thin uneven rays.
const sun = new T.Sprite(glowMaterial(x => {
  blob(x, [[0, '#ffd9a0'], [.03, '#f0a858'], [.1, '#b06a2cc0'], [.24, '#7a42187a'], [.5, '#4a26123a'], [1, '#0000']]);
  for (let i = 0; i < 40; i++) {
    const a = rnd() * TAU, far = 22 + 70 * rnd() ** 2, wide = .01 + rnd() * .016;
    const g = x.createRadialGradient(128, 128, 0, 128, 128, far);
    g.addColorStop(0, '#ffb06055'); g.addColorStop(1, '#0000');
    x.fillStyle = g; x.beginPath(); x.moveTo(128, 128);
    x.lineTo(128 + Math.cos(a - wide) * far, 128 + Math.sin(a - wide) * far);
    x.lineTo(128 + Math.cos(a + wide) * far, 128 + Math.sin(a + wide) * far); x.fill();
  }
}));
const SUN = 8.5;
const flare = glow([[0, '#ffb870'], [.12, '#9a6a4a66'], [.4, '#6a4a3a22'], [1, '#0000']], 22, .2);
const haze = glow([[0, '#5a2c1660'], [.5, '#2a181030'], [1, '#0000']], 26, 26);
scene.add(haze, sun, flare);

// ---------- Orbits and spokes: faint, uneven, never a full grid ----------

const faded = {vertexColors: true, transparent: true, depthWrite: false};
{
  const at = [], tint = [];
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU, stops = [[.9, .34], [9, .2], [48, 0]];
    for (let j = 0; j < 2; j++) for (const [r, alpha] of [stops[j], stops[j + 1]]) {
      at.push(Math.cos(a) * r, 0, Math.sin(a) * r); tint.push(.78, .72, .56, alpha * (i % 4 ? .65 : 1));
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(tint, 4));
  scene.add(new T.LineSegments(g, new T.LineBasicMaterial(faded)));
}
const orbitLine = (radius, alpha, dotted) => {
  const count = dotted ? Math.round(radius * 34) : 180, at = [], tint = [], turn = radius * 2.1;
  for (let i = 0; i < count; i++) {
    const a = i / count * TAU;
    at.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    tint.push(.62, .74, .68, alpha * (.3 + .7 * (.5 + .5 * Math.sin(a + turn)))); // one side fades out
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(tint, 4));
  scene.add(dotted ? new T.Points(g, new T.PointsMaterial({...faded, size: touch ? 1 : 1.3 * Math.min(devicePixelRatio, 2), sizeAttenuation: false})) : new T.LineLoop(g, new T.LineBasicMaterial(faded)));
};
[[4.6, .2], [7, .18], [9.4, .4, true], [10.4, .17], [13, .42, true], [15.9, .15], [18.7, .4, true], [21.3, .34, true], [27, .25, true]].forEach(o => orbitLine(...o));

// ---------- Planets ----------

// Looks: how the surface shader paints a planet.
const ROCK = 0, GAS = 1, OCEAN = 2, INFESTED = 3, ICE = 4, NONE = -1;
// name, x, z at the start (as on the in-game map), radius, look, three colours, extra:
//   detail (contrast of the surface, 1 = full), axis (the pole, as seen on the screen: x right, y up, z to the viewer),
//   ring [inner, outer, colour, strength, axis], lump (how misshapen), air (colour of the lit edge), veins, shine (own light),
//   embers (glowing specks), model (adds the parts that make a place special), reach (how far those go, in radii)
const P = [
  ['Mercury', -3.1, 3.4, .47, ROCK, '#241804', '#5e4312', '#8a6a24', {air: '#3a2a10', embers: '#ff8a30'}],
  ['Venus', 2.5, 5.6, .66, ROCK, '#b4552a', '#e88a48', '#ffdc9c', {air: '#ffb060', detail: .4, shine: .6, model: 'venus'}],
  ['Earth', 7, .3, .74, OCEAN, '#1c3470', '#6a4a3c', '#dcd8ea', {air: '#6a86c8', axis: [.35, 1, .1]}],
  ['Lua', 8.6, 1.1, .25, ROCK, '#3a342c', '#6e6250', '#9a8c74'],
  ['Mars', 6.4, -6.3, .55, ROCK, '#1a1013', '#54201a', '#86382a', {air: '#7a2c1c', detail: .55, model: 'mars'}],
  ['Phobos', 8.7, -9.4, .33, ROCK, '#1c1a1c', '#4c2c2a', '#6a4440', {detail: .8, lump: .1}],
  ['Deimos', 2.9, -4.9, .38, INFESTED, '#0c0506', '#2a0c0a', '#541a14', {lump: .9, veins: '#ff2c14', model: 'deimos', reach: 1.3}],
  ['Ceres', -5.2, -7.8, .36, ROCK, '#0e0808', '#241414', '#3a2422', {model: 'ceres', reach: 1.8}],
  ['Jupiter', -10.4, -.2, 1.4, GAS, '#1c120c', '#5a3c26', '#a08468', {air: '#6a4a30', axis: [.06, 1, 0]}],
  ['Europa', -13.9, 0, .44, ROCK, '#3c2c18', '#7a5c30', '#a48a58', {detail: .6}],
  ['Saturn', -7.4, 8.8, .84, GAS, '#7a4c22', '#a06a34', '#b98548', {air: '#8a6840', detail: .22, axis: [0, 1, 0], ring: [1.35, 2.15, '#93a79c', .42, [-.03, 1, .02]]}],
  ['Uranus', 0, 13, .82, ICE, '#5a5048', '#2c6a9c', '#8cc8ec', {air: '#6ab0dc', axis: [-.05, 1, 0], ring: [1.68, 1.96, '#8fc4d4', 1, [.86, .1, .5]]}],
  ['Neptune', 13.5, 11, .8, GAS, '#141c34', '#2a3a5c', '#4a5c80', {air: '#4a5c90', detail: .3, axis: [-.25, 1, .1]}],
  ['Pluto', 17.5, -1.4, .46, ROCK, '#1e2c3a', '#34495c', '#56697a', {detail: .4, air: '#3a5468'}],
  ['Eris Mortem', 14.3, -6.6, .5, NONE, '#000', '#000', '#000', {model: 'eris', reach: 1.7}],
  ['Sedna', 0, -14.6, .4, ROCK, '#241610', '#4a2c18', '#6a4426', {detail: .45}],
  ['Kuva Fortress', -16.6, .5, .42, NONE, '#000', '#000', '#000', {model: 'kuva', reach: 1.1}],
  ['Void', -19.4, .5, .3, NONE, '#000', '#000', '#000', {model: 'void', reach: 1.2}],
  ['Zariman', -20.4, -6, .95, NONE, '#000', '#000', '#000', {model: 'zariman', reach: 1.25}],
  ['Dojo', -20, 8.2, .5, NONE, '#000', '#000', '#000', {model: 'dojo', reach: 1.75}]
];
const LIGHT = `
    // The sun is at 0,0,0; it is lifted a little so that the side we look down on is not all night.
    vec3 toSun(vec3 world){return normalize(-world+vec3(0.,length(world)*.42,0.));}`;
const surface = {
  vertexShader: NOISE + `
    uniform float lump,seed;varying vec3 local,normalW,world,sunward;
    vec3 shape(vec3 q){return q*(1.+lump*(n(q*1.7+seed)*.8+n(q*3.7+seed)*.35-.55));}
    void main(){
      local=position;vec3 pos=position,nor=normal;
      if(lump>0.){ // light the bumps too: rebuild the normal from two near points
        vec3 t=normalize(cross(nor,abs(nor.y)>.9?vec3(1,0,0):vec3(0,1,0))),b=cross(nor,t);
        pos=shape(position);
        nor=normalize(cross(shape(normalize(position+t*.05))-pos,shape(normalize(position+b*.05))-pos));
      }
      vec4 w=modelMatrix*vec4(pos,1.);world=w.xyz;normalW=mat3(modelMatrix)*nor;
      sunward=normalize(-world*mat3(modelMatrix)); // where the sun is, as the planet itself sees it
      gl_Position=projectionMatrix*viewMatrix*w;
    }`,
  fragmentShader: NOISE + LIGHT + `
    uniform vec3 dark,mid,light,air,veins,embers;uniform float seed,look,shine,detail,cap,time;
    varying vec3 local,normalW,world,sunward;
    float soften(float x){return .5+(x-.5)*detail;}
    void main(){
      vec3 N=normalize(normalW),V=normalize(cameraPosition-world);
      float sunny=dot(N,toSun(world)),day=smoothstep(-.18,.95,sunny),edge=pow(1.-max(dot(N,V),0.),3.);
      vec3 q=local*2.6+seed,col,extra=vec3(0.);
      float relief=0.; // how much a slope faces the sun, from the height here and a step sunward
      vec3 q2=q+sunward*.16;
      if(look<.5){ // rock
        float bend=fbm(q*2.)*.9,high=fbm(q+bend);relief=(high-fbm(q2+bend))*detail;high=soften(high);
        col=mix(dark,mid,smoothstep(.3,.6,high));col=mix(col,light,smoothstep(.5,.82,high+n(q*9.)*.1*detail));
        if(cap>0.){ // Mars: a dark north with a little ice on the pole
          float north=local.y+(bend-.45)*.7;col=mix(col,dark*1.3,.85*smoothstep(-.05,.3,north));
          col=mix(col,vec3(.62,.6,.6),smoothstep(.93,.97,local.y+bend*.04));
        }
        if(cap<0.)col=mix(col*vec3(.86,.62,.52),vec3(1.,.86,.6),smoothstep(-.5,.75,local.y+(bend-.45)*.8)); // Venus: pale clouds in the north
        extra=embers*smoothstep(.86,.95,n(q*8.))*(1.-day)*.9;
      }else if(look<1.5){ // gas: storm bands, folded into each other by turbulence
        vec3 c=vec3(local.x,local.y*2.6,local.z)*1.7+seed;
        float w1=fbm(c+vec3(time*.012,0.,0.)),w2=fbm(c*2.1+w1*1.6),y=local.y+(w1-.5)*.2*detail+(w2-.5)*.1*detail;
        float wide=n(vec3(y*4.2,seed,1.)),fine=n(vec3(y*13.,seed,4.)),streak=fbm(vec3(local.x*2.4,y*15.,local.z*2.4)+w2*1.5);
        float band=soften(wide*.5+fine*.2+streak*.42);
        col=mix(dark,mid,smoothstep(.26,.55,band));col=mix(col,light,smoothstep(.55,.82,band)*.85);
        relief=(w2-.5)*.12*detail;
      }else if(look<2.5){ // sea, land and cloud
        float ground=fbm(q*.8),bend=fbm(q*.8+3.)*2.6,cloud=fbm(q*vec3(.9,1.7,.9)+bend);
        col=mix(dark*(.7+ground*.6),mid,smoothstep(.48,.55,ground));
        col=mix(col,light,.92*smoothstep(.42,.7,cloud));relief=(cloud-fbm(q2*vec3(.9,1.7,.9)+bend))*.4;
      }else if(look<3.5){ // infested flesh with burning veins
        float high=fbm(q*1.3),vein=pow(1.-abs(2.*fbm(q*1.1+5.)-1.),9.);
        col=mix(dark,mid,smoothstep(.3,.6,high));col=mix(col,light,smoothstep(.55,.75,high));
        relief=high-fbm(q2*1.3);extra=veins*vein*(.75+.25*sin(time*1.4+high*20.));
      }else{ // Uranus: a warm grey night, and a day of torn blue bands with a sharp edge between them
        sunny=dot(N,normalize(vec3(.95,.25,.3)));float torn=fbm(vec3(local.x*2.2,local.y*17.,local.z*2.2)+fbm(local*3.)*1.3),lit=smoothstep(.02,.3,sunny+(torn-.5)*.12);
        col=mix(dark*(1.+.5*local.y),mix(mid,light,smoothstep(.36,.64,torn))*1.05,lit);day=mix(.62,max(day,.6),lit);
      }
      day*=clamp(1.+relief*3.2,.35,1.6);
      col=col*mix(vec3(.17,.2,.21)+vec3(1.32,1.16,.98)*day,vec3(1.),shine)+extra;
      col+=air*edge*(.08+.75*day);
      gl_FragColor=vec4(col,1.);
    }`
};
// A ring of fine bands: soft edges, gaps, and the shadow of its planet across it.
const ringMaterial = ([inner, outer, color, strength], id) => new T.ShaderMaterial({
  transparent: true, depthWrite: false, side: T.DoubleSide,
  uniforms: {inner: {value: inner}, outer: {value: outer}, color: {value: new T.Color(color)}, strength: {value: strength}, seed: {value: id}, center: {value: new T.Vector3()}, radius: {value: 1}},
  vertexShader: 'varying vec2 flat2;varying vec3 world;void main(){flat2=position.xy;vec4 w=modelMatrix*vec4(position,1.);world=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
  fragmentShader: NOISE + `
    uniform float inner,outer,strength,seed,radius;uniform vec3 color,center;varying vec2 flat2;varying vec3 world;
    void main(){
      float r=length(flat2),t=(r-inner)/(outer-inner),wide=step(.5,outer-inner);
      // A wide ring is an even sheet with one gap; a narrow one is a few separate threads.
      float sheet=(.72+.4*n(vec3(r*22.,seed,0.)))*(1.-.75*smoothstep(.05,0.,abs(t-.7)));
      float threads=smoothstep(.12,.03,abs(t-.12))+.8*smoothstep(.1,.02,abs(t-.45))+smoothstep(.16,.04,abs(t-.82));
      float soft=smoothstep(0.,.1,t)*smoothstep(1.,.92,t);
      vec3 L=normalize(-world),off=center-world;float along=dot(off,L);
      float shade=along>0.?smoothstep(radius*.72,radius*1.12,length(off-L*along)):1.;
      gl_FragColor=vec4(color*(.45+.65*shade),strength*soft*mix(threads,sheet,wide)*(.5+.5*shade));
    }`
});

// ---------- Special places: the Zariman, the Void, the Dojo and other wrecks ----------

const UP = new T.Vector3(0, 1, 0);
const toward = axis => new T.Quaternion().setFromUnitVectors(UP, new T.Vector3(...axis).normalize());
// Joins shapes into one. Each is [geometry, colour, own light 0..1].
const join = parts => {
  const at = [], nor = [], tint = [], own = [];
  for (const [shape, color, light = 0] of parts) {
    const g = shape.index ? shape.toNonIndexed() : shape, c = new T.Color(color);
    at.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) { tint.push(c.r, c.g, c.b); own.push(light); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(tint, 3)); g.setAttribute('own', new T.Float32BufferAttribute(own, 1));
  return g;
};
// Dark metal or stone with small lit windows: lights = colour, share of cells lit, cells per unit.
const hullMaterial = (lights, share, cells) => new T.ShaderMaterial({
  uniforms: {lights: {value: new T.Color(lights)}, share: {value: share}, cells: {value: cells}, time},
  vertexShader: 'attribute vec3 color;attribute float own;varying vec3 local,normalW,world,tint;varying float glow;void main(){local=position;tint=color;glow=own;normalW=mat3(modelMatrix)*normal;vec4 w=modelMatrix*vec4(position,1.);world=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
  fragmentShader: NOISE + LIGHT + `
    uniform vec3 lights;uniform float share,cells,time;varying vec3 local,normalW,world,tint;varying float glow;
    void main(){
      vec3 N=normalize(normalW),cell=floor(local*cells),in3=fract(local*cells)-.5;
      float day=smoothstep(-.3,1.,dot(N,toSun(world))),edge=pow(1.-abs(dot(N,normalize(cameraPosition-world))),2.);
      float on=step(1.-share,h(cell+3.7)),spot=smoothstep(.5,.2,length(in3))*(.75+.25*sin(time*2.+h(cell)*40.));
      vec3 col=tint*(.3+.9*day)*(.7+.6*n(local*9.))+tint*edge*.5;
      gl_FragColor=vec4(mix(col+lights*on*spot*(1.-glow),tint,glow),1.);
    }`
});
// A flat picture drawn by a shader that always faces the viewer. In it, p runs from -1 to 1.
const card = (w, h, code) => {
  const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: {time, size: {value: new T.Vector2(w, h)}},
    vertexShader: 'uniform vec2 size;varying vec2 p;void main(){p=position.xy;vec4 m=modelViewMatrix*vec4(0.,0.,0.,1.);m.xy+=p*size*length(modelMatrix[0].xyz);gl_Position=projectionMatrix*m;}',
    fragmentShader: NOISE + `uniform float time;varying vec2 p;void main(){vec3 col=vec3(0.);${code}gl_FragColor=vec4(col*smoothstep(1.,.8,max(abs(p.x),abs(p.y))),1.);}`
  }));
  m.frustumCulled = false; return m;
};
// A clear shell: faint inside, brighter at the rim.
const bubble = (radius, color, inside, rim) => {
  const m = new T.Mesh(new T.SphereGeometry(radius, 48, 32), new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: {color: {value: new T.Color(color)}, inside: {value: inside}, rim: {value: rim}, time},
    vertexShader: 'varying vec3 local,n3,v3;void main(){local=position;vec4 m=modelViewMatrix*vec4(position,1.);n3=normalMatrix*normal;v3=-m.xyz;gl_Position=projectionMatrix*m;}',
    fragmentShader: NOISE + 'uniform vec3 color;uniform float inside,rim,time;varying vec3 local,n3,v3;void main(){float f=1.-abs(dot(normalize(n3),normalize(v3))),c=fbm(local*2.+time*.05);gl_FragColor=vec4(color,inside*(.7+.6*c)+rim*pow(f,7.)*(.5+c)*smoothstep(1.,.96,f));}'
  }));
  m.renderOrder = 2; return m;
};
const scatter = (count, make) => Array.from({length: count}, (_, i) => make(i));
const stone = (r, x, y, z) => { // a rough rock
  const g = new T.IcosahedronGeometry(1, 1), at = g.attributes.position, s = rnd() * 50;
  for (let i = 0; i < at.count; i++) { const k = r * (.7 + .5 * Math.abs(Math.sin(at.getX(i) * 7 + s) * Math.cos(at.getY(i) * 6 + at.getZ(i) * 5 + s))); at.setXYZ(i, at.getX(i) * k, at.getY(i) * k, at.getZ(i) * k); }
  g.computeVertexNormals(); return g.translate(x, y, z);
};
const box = (w, h, d, x, y, z, turn = 0) => new T.BoxGeometry(w, h, d).rotateZ(turn).translate(x, y, z);

const MODELS = {
  venus: (g, body) => { body.material.uniforms.cap.value = -1; g.add(glow([[0, '#ff9a4a00'], [.36, '#ff9a4a50'], [.6, '#a0502418'], [1, '#0000']], 3.6, 3.6)); },
  mars: (g, body) => { body.material.uniforms.cap.value = 1; },
  // A broken half of the ship's hull, held against a tear in space.
  zariman: g => {
    const half = new T.SphereGeometry(1, 40, 28), at = half.attributes.position;
    for (let i = 0; i < at.count; i++) { // flatten one side, and press grooves into the other
      const x = at.getX(i), y = at.getY(i), z = at.getZ(i), rib = 1 - .07 * Math.max(0, Math.sin(Math.atan2(y, x + .5) * 11)) ** 2;
      at.setXYZ(i, x > 0 ? x * .62 * rib : x * .06, y * rib, z * .5 * rib);
    }
    half.computeVertexNormals();
    const arc = (r, thick, turn) => new T.TorusGeometry(r, thick, 6, 40, Math.PI).rotateZ(-Math.PI / 2).scale(.66, 1, 1).rotateY(turn);
    g.add(new T.Mesh(join([
      [half, '#3b3a30'], [arc(1.03, .05, 0), '#5a5546'], [arc(1, .035, .55), '#4a463a'], [arc(1, .035, -.55), '#4a463a'], [arc(.98, .03, 1.1), '#4a463a'], [arc(.7, .03, -.3), '#5a5546'],
      [box(.5, .14, .5, .5, .02, .2), '#28261f'], [box(.3, .3, .3, .62, .02, .1), '#33312a'], [box(.42, .05, .1, .8, .12, .1, .35), '#28261f'], [box(.42, .05, .1, .8, -.1, .1, -.35), '#28261f'], [box(.08, .5, .08, .5, .78, 0, -.5), '#28261f'], [box(.08, .5, .08, .5, -.78, 0, .5), '#28261f']
    ]), hullMaterial('#ffc05a', .16, 13)));
    g.add(card(2.5, 2.1, `
      float bow=-.05+.2*p.y*p.y,x=p.x-bow,tall=smoothstep(.82,.3,abs(p.y));
      float jag=fbm(vec3(p.x*1.6-time*.05,p.y*7.,time*.12)),lick=fbm(vec3(p*5.,time*.2));
      float core=exp(-pow(x/(.05+.035*lick),2.))*tall,tongue=exp(-abs(x)/(.03+.95*pow(jag,3.)))*tall;
      float tips=exp(-abs(p.x-.06+.1*(lick-.5))/.04)*smoothstep(.98,.55,abs(p.y))*smoothstep(.4,.6,abs(p.y))*lick;
      col=vec3(.85,1.,.97)*core*1.15+vec3(.1,.78,.74)*(tongue*.95+tips*1.3)+vec3(.02,.2,.2)*exp(-dot(p,p)*5.);`));
  },
  // A flat streak of light with threads of lightning round it.
  void: g => g.add(card(11, 4, `
      float r=length(p*vec2(1.,2.2)),line=exp(-abs(p.y)*70.)*exp(-abs(p.x)*4.5),haze=exp(-pow(p.y*6.5,2.))*exp(-pow(p.x*2.3,2.));
      vec3 c=vec3(p*vec2(3.2,1.7),time*.06);float a=n(c+4.)+.5*n(c*2.3),thread=pow(1.-abs(a-.72),46.)*smoothstep(.62,.12,r)*n(c*1.3+9.);
      col=vec3(.88,.88,1.)*line*1.3+vec3(.34,.36,.8)*haze*.8+vec3(.55,.62,.85)*thread*.9+vec3(.95,.95,1.)*exp(-dot(p*vec2(6.,40.),p*vec2(6.,40.)));`)),
  // The clan's ship upright in a bubble, in a patch of olive cloud.
  dojo: g => {
    const spine = new T.OctahedronGeometry(1, 2).scale(.13, .85, .16);
    g.add(glow([[0, '#6a641c70'], [.5, '#4a481638'], [1, '#0000']], 5.6, 5.6), bubble(1.7, '#b9c98a', .05, .95));
    g.add(new T.Mesh(join([
      [spine, '#4a3c34'], [box(.42, .3, .1, 0, .12, 0), '#3a302c'], [box(.1, .5, .3, .16, .1, 0, -.14), '#54443a'], [box(.1, .5, .3, -.16, .1, 0, .14), '#54443a'], [box(.05, .6, .05, .03, -.72, 0), '#5a4638'], [box(.1, .2, .1, 0, .84, 0), '#3f8cff', 1], [box(.12, .08, .2, .02, .42, .1), '#48c8ff', 1], [box(.08, .12, .2, -.05, .2, .1), '#2f6cff', 1]
    ]), hullMaterial('#58b8ff', .2, 11)));
  },
  // Black rock and towers with red lights.
  kuva: g => g.add(new T.Mesh(join([
    ...scatter(16, i => { const a = i * 2.4, r = .75 * Math.sqrt(i / 16); return [stone(.42 - .3 * i / 16, Math.cos(a) * r, Math.sin(a) * r * 1.05, bell() * .3), i % 2 ? '#1a1112' : '#241719']; }),
    ...scatter(7, () => { const x = bell() * .6; return [box(.07, .5 + rnd() * .5, .07, x, rnd() > .4 ? -.45 : .4, .1), '#150d0e']; })
  ]), hullMaterial('#ff2a1c', .13, 7)), glow([[0, '#8a141430'], [.6, '#4a0c0c18'], [1, '#0000']], 3, 3)),
  // Burning tendrils that stream away from the infested moon.
  deimos: g => {
    const parts = scatter(22, i => {
      const a = i * 2.4, up = Math.sin(a) * .75, out = Math.cos(a) * .5, pts = [], long = 1.3 + rnd() * 1.2;
      for (let j = 0; j < 7; j++) { const t = j / 6; pts.push(new T.Vector3(.1 + t * long, up * (1 - t * .35) + bell() * .22 * t, out + bell() * .2 * t)); }
      return new T.TubeGeometry(new T.CatmullRomCurve3(pts), 24, .035 * (1 - i / 60), 5);
    });
    const shape = join(parts.map(t => [t, '#ff2c14'])), at = shape.attributes.position, tint = [];
    for (let i = 0; i < at.count; i++) { const k = Math.max(0, 1 - at.getX(i) / 2.3) ** 1.2; tint.push(1, .16, .07, k * .85); }
    shape.setAttribute('color', new T.Float32BufferAttribute(tint, 4));
    g.add(new T.Mesh(shape, new T.MeshBasicMaterial({vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false})), glow([[0, '#d0201048'], [.5, '#80100818'], [1, '#0000']], 4.6, 3.6));
  },
  // The shipyards: a red haze round a dark core, cut by a pale beam of wreckage.
  ceres: g => {
    g.add(bubble(2.7, '#8a1a1c', .3, .1));
    g.add(new T.Mesh(join([
      [box(2.2, .09, .09, 1.05, -.62, .9, -.62), '#d8c8e8', 1], ...scatter(9, i => [box(.16, .3 * rnd() + .1, .08, .3 + i * .2, -.1 - i * .15 + bell() * .16, .95, rnd() * 3), '#b8a0d0', 1]),
      ...scatter(8, i => [box(.4 - i * .03, .06, .06, .5 + i * .17, 1 + Math.sin(i * .5) * .42, .7, .5 - i * .1), '#8c5cb0', 1])
    ]), hullMaterial('#fff', 0, 1)));
  },
  // A world blown to splinters round a cold light.
  eris: g => {
    const count = 420, bits = new T.InstancedMesh(new T.TetrahedronGeometry(1), new T.MeshBasicMaterial(), count), o = new T.Object3D(), c = new T.Color();
    for (let i = 0; i < count; i++) {
      const a = rnd() * TAU, y = bell() * .75, r = (.7 + rnd() ** 2 * .95) * Math.sqrt(1 - y * y * .6);
      o.position.set(Math.cos(a) * r * 1.15, y * 1.05, Math.sin(a) * r); o.rotation.set(rnd() * TAU, rnd() * TAU, 0); o.scale.setScalar(.018 + .07 * rnd() ** 2.5); o.updateMatrix();
      bits.setMatrixAt(i, o.matrix); bits.setColorAt(i, c.set(i % 24 ? '#080c0f' : '#3fd0d8'));
    }
    bits.name = 'spin'; bits.frustumCulled = false;
    g.add(bits, glow([[0, '#a8e4f0b0'], [.12, '#4aa0b880'], [.45, '#1c506034'], [1, '#0000']], 2.6, 2.6));
  }
};
const ball = new T.SphereGeometry(1, 64, 44);
const planets = P.map(([name, x, z, size, look, dark, mid, light, o = {}], i) => {
  const r = size * 1.2;
  const body = new T.Mesh(ball, new T.ShaderMaterial({...surface, uniforms: {
    dark: {value: new T.Color(dark)}, mid: {value: new T.Color(mid)}, light: {value: new T.Color(light)},
    air: {value: new T.Color(o.air || '#1c2626')}, veins: {value: new T.Color(o.veins || '#000')}, embers: {value: new T.Color(o.embers || '#000')},
    seed: {value: i * 5.3}, look: {value: look}, shine: {value: o.shine || 0}, detail: {value: o.detail ?? 1}, cap: {value: 0}, lump: {value: o.lump || 0}, time
  }}));
  // The group holds place and size, and leans so that poles point up the screen, as in the game. The pole tilts inside it, and the body spins on the pole.
  const group = new T.Group(), pole = new T.Group(); group.rotation.order = 'YXZ';
  body.visible = look !== NONE; pole.quaternion.copy(toward(o.axis || [.2, 1, 0])); pole.add(body); group.add(pole); group.scale.setScalar(r); scene.add(group);
  const planet = {name, group, body, r, reach: o.reach || 1 + (o.lump || 0) * .2, orbit: Math.hypot(x, z), angle: Math.atan2(z, x), shift: 0, side: 0, wide: 90};
  planet.speed = .05 / Math.sqrt(planet.orbit);
  if (o.ring) {
    const ring = new T.Mesh(new T.RingGeometry(o.ring[0], o.ring[1], 128), ringMaterial(o.ring, i)), lean = new T.Group(), axis = new T.Vector3(...o.ring[4]).normalize();
    ring.rotation.x = -Math.PI / 2; lean.quaternion.copy(toward(o.ring[4])); lean.add(ring); group.add(lean);
    ring.material.uniforms.radius.value = r;
    planet.ring = {outer: o.ring[1], center: ring.material.uniforms.center.value, own: axis, axis: axis.clone()};
  }
  if (o.model) MODELS[o.model](group, body);
  planet.spin = group.getObjectByName('spin');
  planet.tag = document.createElement('span');
  planet.tag.innerHTML = '<svg viewBox="0 0 40 26"><use href="#laurel"/></svg>'; planet.tag.append(name); tags.append(planet.tag);
  return planet;
});
const find = name => planets.find(p => p.name === name);
// Moons keep to their planet's pace.
for (const [moon, host] of [['Lua', 'Earth'], ['Europa', 'Jupiter'], ['Kuva Fortress', 'Jupiter']]) find(moon).speed = find(host).speed;

// ---------- Black specks: asteroids and ships ----------

// Asteroids: a thick black swarm round Ceres, and a thin belt.
const ceres = find('Ceres'), ROCKS = 440;
const rocks = new T.InstancedMesh(new T.DodecahedronGeometry(1, 0), new T.MeshBasicMaterial({color: 0x060a0b}), ROCKS);
{
  const o = new T.Object3D();
  for (let i = 0; i < ROCKS; i++) {
    const swarm = i < 300;
    const a = swarm ? ceres.angle + bell() * .5 : rnd() * TAU, r = ceres.orbit + bell() * (swarm ? 4 : 1.3);
    o.position.set(Math.cos(a) * r, bell() * (swarm ? 2.2 : 1), Math.sin(a) * r);
    o.rotation.set(rnd() * TAU, rnd() * TAU, 0);
    const big = .02 + .115 * rnd() ** 3;
    o.scale.set(big, big * (.5 + rnd() * .5), big * (.7 + rnd() * .8));
    o.updateMatrix(); rocks.setMatrixAt(i, o.matrix);
  }
  rocks.frustumCulled = false; scene.add(rocks);
}

// Ships: tiny dark fleets that hold station near the planets. Grineer ships are bulky with red lights, Corpus ships slim with teal ones.
const fleet = [];
for (const [name, count, corpus] of [['Earth', 5], ['Jupiter', 6], ['Saturn', 5], ['Uranus', 5], ['Mercury', 2], ['Ceres', 4], ['Sedna', 2], ['Lua', 1], ['Venus', 4, 1], ['Mars', 5, 1], ['Neptune', 6, 1], ['Phobos', 5, 1], ['Pluto', 5, 1], ['Europa', 2, 1]]) {
  const host = find(name), reach = host.ring ? host.ring.outer : host.reach;
  const a0 = rnd() * TAU; // ships of one fleet stay near each other
  for (let i = 0; i < count; i++) fleet.push({host, corpus, a: a0 + bell() * 2.2, far: host.r * reach + .2 + rnd() * .7, up: bell() * .5, speed: .02 + rnd() * .02, size: (corpus ? .08 : .1) + .09 * rnd() ** 2});
}
const joinBoxes = list => {
  const at = [];
  for (const [w, h, l, x, y, z] of list) at.push(...new T.BoxGeometry(w, h, l).translate(x, y, z).toNonIndexed().attributes.position.array);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); return g;
};
const yards = [ // Grineer: a heavy bow, a hanging keel and a tall bridge. Corpus: a long body between two blades.
  [[.5, .34, 1.7, 0, 0, 0], [.8, .5, .6, 0, -.06, .75], [1.1, .16, .5, 0, .05, -.6], [.16, .7, .4, 0, .35, -.5], [.14, .6, .5, 0, -.4, .3], [.2, .3, .9, .5, -.1, -.1], [.2, .3, .9, -.5, -.1, -.1]],
  [[.2, .16, 2.1, 0, 0, 0], [1.2, .06, .5, 0, 0, -.5], [.08, .34, 1.1, .55, 0, -.3], [.08, .34, 1.1, -.55, 0, -.3], [.36, .12, .4, 0, 0, .7]]
].map((shape, corpus) => {
  const ships = fleet.filter(s => !!s.corpus === !!corpus), mesh = new T.InstancedMesh(joinBoxes(shape), new T.MeshBasicMaterial({color: corpus ? 0x0a1518 : 0x0a0808}), ships.length);
  const lamps = new T.Points(new T.BufferGeometry(), new T.PointsMaterial({color: corpus ? 0x4fe0dc : 0xe03222, size: (corpus ? 2 : 1.4) * (touch ? 1 : Math.min(devicePixelRatio, 2)), sizeAttenuation: false, transparent: true, opacity: .8, blending: T.AdditiveBlending, depthWrite: false}));
  lamps.geometry.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(ships.length * 3), 3));
  mesh.frustumCulled = lamps.frustumCulled = false; scene.add(mesh, lamps);
  return {ships, mesh, lamps};
});
const dummy = new T.Object3D();
const placeShips = t => {
  for (const {ships, mesh, lamps} of yards) {
    const lit = lamps.geometry.attributes.position;
    ships.forEach((s, i) => {
      const a = s.a - t * s.speed, c = s.host.group.position;
      dummy.position.set(c.x + Math.cos(a) * s.far, s.up, c.z + Math.sin(a) * s.far);
      dummy.rotation.y = -a + Math.PI; // nose along the path
      dummy.scale.setScalar(s.size); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
      const e = dummy.matrix.elements; lit.setXYZ(i, e[12] - e[8] * 1.1, e[13] - e[9] * 1.1, e[14] - e[10] * 1.1);
    });
    mesh.instanceMatrix.needsUpdate = lit.needsUpdate = true;
  }
};

// The wave that runs out from the sun when a task is ticked.
const wave = new T.Mesh(new T.RingGeometry(.72, 1, 96, 4), new T.MeshBasicMaterial({color: 0xffc878, vertexColors: true, transparent: true, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false}));
{
  const at = wave.geometry.attributes.position, tint = [];
  for (let i = 0; i < at.count; i++) { const k = Math.max(0, (Math.hypot(at.getX(i), at.getY(i)) - .72) / .28); tint.push(1, 1, 1, .75 * k ** 3); }
  wave.geometry.setAttribute('color', new T.Float32BufferAttribute(tint, 4)); wave.rotation.x = -Math.PI / 2; scene.add(wave);
}

// ---------- Camera, labels, drawing ----------

let waveT = 9, waveBig = false, yaw = 0, pitch = PITCH, zoom = 1, near = 1, focus = null, dirty = true, seen = true, lost = false, done = 0, W = 0, H = 0;
let free = {w: 0, h: 0}, solid = []; // solid: what names must keep off
const look = new T.Vector3(), v = new T.Vector3(), up = new T.Vector3(), side = new T.Vector3(), back = new T.Vector3();
const isPhone = () => innerWidth < 900;

const size = () => {
  if (!canvas.clientWidth) return; // hidden: the picture is shown instead
  W = canvas.clientWidth; H = canvas.clientHeight;
  // Centre the sun in the part of the screen that the panel leaves free.
  const r = space.getBoundingClientRect();
  free = isPhone() ? {w: W, h: r.height} : {w: r.width, h: H};
  gl.setPixelRatio(Math.min(devicePixelRatio, touch ? 1.6 : 2)); gl.setSize(W, H, false);
  cam.aspect = W / H; cam.setViewOffset(W, H, W / 2 - free.w / 2, H / 2 - free.h * (isPhone() ? .56 : .52), W, H);
  // Labels need their own width, and must keep off the page title.
  for (const p of planets) p.wide = p.tag.offsetWidth;
  const h1 = space.querySelector('h1');
  solid = [];
  if (h1) { const range = document.createRange(); range.selectNodeContents(h1); const b = range.getBoundingClientRect(); solid.push({x: b.left + b.width / 2, y: b.bottom - r.top + 4, w: b.width, h: b.height + 8}); }
  const button = document.getElementById('acct')?.getBoundingClientRect(); // made by sync.js
  if (button) solid.push({x: button.left + button.width / 2, y: button.bottom - r.top + 4, w: button.width + 8, h: button.height + 8});
  dirty = true;
};

const place = t => {
  time.value = t;
  for (const p of planets) {
    const a = p.angle - t * p.speed * .25;
    p.group.position.set(Math.cos(a) * p.orbit, 0, Math.sin(a) * p.orbit);
    p.group.rotation.set(.3 - PITCH, turnNow, 0); // seen from a little above when the map is not tilted
    p.body.rotation.y = t * .12 / Math.sqrt(p.r) - turnNow;
    if (p.spin) p.spin.rotation.y = t * .05;
    if (p.ring) { p.ring.center.copy(p.group.position); p.ring.axis.copy(p.ring.own).applyEuler(p.group.rotation); }
  }
  rocks.rotation.y = t * ceres.speed * .25;
  placeShips(t);
};

const LABEL_H = 20, GAP = 7;
const crosses = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && a.y > b.y - b.h && b.y > a.y - a.h; // x: middle, y: bottom edge
const labels = ease => {
  cam.matrixWorld.extractBasis(side, up, back);
  const zoomPx = H / 2 / Math.tan(cam.fov * Math.PI / 360);
  for (const p of planets) {
    const at = p.group.position, depth = v.copy(at).sub(cam.position).dot(back) * -1;
    v.copy(at).project(cam); p.sx = (v.x + 1) / 2 * W; p.sy = (1 - v.y) / 2 * H; p.inFront = depth > 1;
    // How far the planet reaches up on the screen, its tilted ring or its model included.
    const px = zoomPx * p.r / Math.max(depth, .1);
    const reach = p.ring ? Math.max(1, p.ring.outer * Math.sqrt(1 - p.ring.axis.dot(up) ** 2)) : p.reach;
    p.top = p.sy - px * reach * 1.04; p.half = px * p.reach;
  }
  // Each label sits above its planet. If something is in the way it moves aside, and only then hides.
  const taken = [...solid];
  const discs = planets.filter(p => p.inFront).map(p => ({p, x: p.sx, y: p.sy + p.half, w: p.half * 2, h: p.half * 2}));
  const order = focus ? [focus, ...planets.filter(p => p !== focus)] : planets;
  for (const p of order) {
    const y = p.top - GAP, w = p.wide, fits = s => {
      const b = {x: p.sx + s * (w / 2 + p.half * .4), y, w, h: LABEL_H};
      return b.x > w / 2 + 4 && b.x < free.w - w / 2 - 4 && y > LABEL_H + 4 && y < free.h - 4 && !taken.some(t => crosses(b, t)) && !discs.some(d => d.p !== p && crosses(b, d)) && b;
    };
    let spot = null;
    if (p.inFront) for (const s of new Set([p.side, 0, 1, -1])) { spot = fits(s); if (spot) { p.side = s; break; } }
    if (spot) taken.push(spot);
    p.shift += ((spot ? spot.x - p.sx : p.shift) - p.shift) * ease;
    p.tag.style.opacity = spot ? 1 : 0;
    p.tag.style.transform = `translate(${(p.sx + p.shift).toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    p.tag.className = planets.indexOf(p) < Math.floor(done * planets.length + .001) ? 'won' : '';
  }
};

// The Warframe that stands behind the map. It keeps its place on the screen, and grows when you zoom in.
const figure = new T.Mesh(new T.PlaneGeometry(800 / 860, 1), new T.MeshBasicMaterial({transparent: true, opacity: 0, depthWrite: false}));
figure.renderOrder = -1; figure.visible = false; scene.add(figure);
new T.TextureLoader().load('img/figure.webp', t => { figure.material.map = t; figure.material.needsUpdate = true; figure.visible = true; dirty = true; });
const FAR = 280;
const placeFigure = () => {
  const px = 2 * FAR * Math.tan(cam.fov * Math.PI / 360) / H, close = Math.max(0, 1 - near); // map units per pixel, that far away
  const tall = Math.min(free.h * .86, free.w * .98) * (1 + close * 1.3);
  cam.matrixWorld.extractBasis(side, up, back);
  figure.quaternion.copy(cam.quaternion); figure.scale.setScalar(tall * px);
  figure.position.copy(cam.position).addScaledVector(back, -FAR).addScaledVector(side, Math.sin(turnNow) * -60 * px).addScaledVector(up, tall * px * (.03 - close * .22));
  figure.material.color.setRGB(1 + close * .55, 1 + close * .12, 1 - close * .12); // up close the sun warms it, as in the game
  figure.material.opacity = .8 + Math.min(.2, close * .4);
};
let turnNow = 0;
let last = 0, clock = 0, settled = false;
const frame = now => {
  requestAnimationFrame(frame);
  if (document.hidden || !seen || lost || !W || touch && now - last < 30) return;
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (!calm) clock += dt; else if (!dirty && waveT > 3) return;
  dirty = false; place(clock);
  const ease = calm ? 1 : 1 - Math.exp(-dt * 4);
  look.lerp(focus ? focus.group.position : v.set(0, 0, 0), ease);
  near += ((focus ? .22 + focus.r * .16 : 1) * zoom - near) * ease;
  // Half the width, in map units, that the free part of the screen shows.
  const ext = isPhone() ? Math.min(18, Math.max(12.5, free.w / 38)) : 23;
  const dist = ext * H / (free.w * Math.tan(cam.fov * Math.PI / 360)) * near, turn = yaw + (calm ? 0 : Math.sin(clock * .05) * .12);
  cam.position.set(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch)).multiplyScalar(dist).add(look);
  cam.lookAt(look); cam.updateMatrixWorld(); turnNow = turn; placeFigure();
  waveT += dt;
  const left = Math.max(0, 1 - waveT / (waveBig ? 2.4 : 1.4));
  wave.visible = left > 0; wave.scale.setScalar(.5 + waveT * (waveBig ? 16 : 11)); wave.material.opacity = left;
  sun.scale.setScalar(SUN + Math.sin(clock * 1.3) * .25 + (waveBig ? 14 : 4) * Math.max(0, 1 - waveT * 1.2));
  sun.material.rotation = clock * .015;
  gl.render(scene, cam); labels(settled ? ease : 1); settled = true;
};
addEventListener('map-progress', e => { done = e.detail; dirty = true; });
addEventListener('map-focus', e => { focus = planets.find(p => p.name === e.detail || p.name.startsWith(e.detail + ' ')) || null; dirty = true; });
addEventListener('map-size', size);
addEventListener('map-pulse', e => { waveT = 0; waveBig = e.detail; });

// Drag to turn, tap a planet to fly to it, wheel to zoom.
let grab = null;
canvas.addEventListener('pointerdown', e => { grab = {x: e.clientX, y: e.clientY, far: 0}; try { canvas.setPointerCapture(e.pointerId); } catch {} });
canvas.addEventListener('pointermove', e => {
  if (!grab) return;
  const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
  grab.x = e.clientX; grab.y = e.clientY; grab.far += Math.abs(dx) + Math.abs(dy);
  yaw -= dx * .006; if (!touch) pitch = Math.min(1.5, Math.max(.3, pitch + dy * .005));
  dirty = true;
});
canvas.addEventListener('pointerup', e => {
  if (grab && grab.far < 8) {
    // Big planets can be tapped anywhere on their disc.
    const miss = p => Math.hypot(p.sx - e.clientX, p.sy - e.clientY) - Math.max(0, p.half - 20);
    const hit = planets.filter(p => p.inFront).sort((a, b) => miss(a) - miss(b))[0];
    focus = hit && miss(hit) < 44 && hit !== focus ? hit : null; dirty = true;
  }
  grab = null;
});
canvas.addEventListener('pointercancel', () => { grab = null; });
canvas.addEventListener('wheel', e => { if (isPhone()) return; e.preventDefault(); zoom = Math.min(1.8, Math.max(.35, zoom * Math.exp(e.deltaY * .001))); dirty = true; }, {passive: false});
// A phone may take the graphics away while the page is in the background: show the still picture, and come back if it returns them.
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; fail(); });
canvas.addEventListener('webglcontextrestored', () => { lost = false; document.documentElement.classList.remove('no3d'); bakeSky(); size(); });
new ResizeObserver(size).observe(canvas); new ResizeObserver(size).observe(space);
if (document.fonts) document.fonts.ready.then(size);
// On a phone, stop drawing once the panel has scrolled over the map.
new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(space);
size(); requestAnimationFrame(frame);
})();
