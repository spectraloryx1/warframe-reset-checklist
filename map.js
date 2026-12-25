// The Origin System behind the checklist: a live 3D star map.
// The page talks to it with two events on window:
//   'map-progress' {detail: 0..1}  share of tasks done; that share of the planets gets a gold laurel
//   'map-focus'    {detail: name}  flies to that planet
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
const TAU = Math.PI * 2;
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
        col+=vec3(.0,.085,.15)*patchAt(d,vec3(.42,-.72,-.55),.34)*smoothstep(.25,.65,fine); // blue on the right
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
  scene.add(new T.Points(g, new T.PointsMaterial({vertexColors: true, size: 1.6, sizeAttenuation: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false})));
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

// A small burning star: a hot point, a rusty halo and thin uneven rays.
const sun = new T.Sprite(glowMaterial(x => {
  blob(x, [[0, '#fff0d2'], [.025, '#ffd08a'], [.07, '#e08a3c'], [.17, '#8a42188c'], [.42, '#4a201240'], [1, '#0000']]);
  for (let i = 0; i < 46; i++) {
    const a = rnd() * TAU, far = 22 + 88 * rnd() ** 2, wide = .012 + rnd() * .02;
    const g = x.createRadialGradient(128, 128, 0, 128, 128, far);
    g.addColorStop(0, '#ffb86a88'); g.addColorStop(1, '#0000');
    x.fillStyle = g; x.beginPath(); x.moveTo(128, 128);
    x.lineTo(128 + Math.cos(a - wide) * far, 128 + Math.sin(a - wide) * far);
    x.lineTo(128 + Math.cos(a + wide) * far, 128 + Math.sin(a + wide) * far); x.fill();
  }
}));
const SUN = 8.5;
const flare = glow([[0, '#ffb870'], [.12, '#9a6a5a88'], [.4, '#5a55a83a'], [1, '#0000']], 30, .26);
const haze = glow([[0, '#5a2c1660'], [.5, '#2a181030'], [1, '#0000']], 26, 26);
scene.add(haze, sun, flare);

// ---------- Orbits and spokes: faint, uneven, never a full grid ----------

const faded = {vertexColors: true, transparent: true, depthWrite: false};
{
  const at = [], tint = [];
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU, stops = [[.9, .3], [9, .17], [48, 0]];
    for (let j = 0; j < 2; j++) for (const [r, alpha] of [stops[j], stops[j + 1]]) {
      at.push(Math.cos(a) * r, 0, Math.sin(a) * r); tint.push(.78, .72, .56, alpha * (i % 3 ? .65 : 1));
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
const ROCK = 0, GAS = 1, OCEAN = 2, INFESTED = 3;
// name, x, z at the start (as on the in-game map), radius, look, three colours, extra:
//   ring [inner, outer, colour, strength], tilt [x, z], lump (how misshapen), air (colour of the lit edge), glow [colour stops, width, height], veins
const P = [
  ['Mercury', -3.1, 3.4, .46, ROCK, '#33261a', '#7a5a34', '#b8965e', {air: '#3a2a18'}],
  ['Venus', 2.5, 5.6, .64, ROCK, '#8a4a22', '#d08c48', '#f2cf98', {air: '#c8803c'}],
  ['Earth', 7, .3, .74, OCEAN, '#16325a', '#4a5c40', '#cfd8dc', {air: '#5a92c8', tilt: [.1, -.35]}],
  ['Lua', 8.6, 1.1, .24, ROCK, '#565c60', '#8e9698', '#c2c8c8'],
  ['Mars', 6.4, -6.3, .56, ROCK, '#30181a', '#6a382c', '#9a6248', {air: '#6a3424'}],
  ['Phobos', 8.7, -9.4, .3, ROCK, '#241c1a', '#4c3c36', '#74605a', {lump: .3}],
  ['Deimos', 2.9, -4.9, .42, INFESTED, '#240e0d', '#5e2620', '#8e5040', {lump: 1.1, veins: '#b03a20'}],
  ['Ceres', -5.2, -7.8, .52, ROCK, '#1e1212', '#4a2826', '#6e4440', {lump: .3, air: '#5a2420'}],
  ['Jupiter', -10.4, -.2, 1.4, GAS, '#3a2a1e', '#7e6046', '#b49a7c', {air: '#7a5a3a', tilt: [.05, .12]}],
  ['Europa', -13.9, 0, .42, ROCK, '#453522', '#83694a', '#bcaa8a'],
  ['Saturn', -7.4, 8.8, .86, GAS, '#5c422a', '#94704a', '#bd9b70', {air: '#8a6840', tilt: [-.5, .1], ring: [1.3, 2.3, '#c2b49a', .62]}],
  ['Uranus', 0, 13, .84, GAS, '#143450', '#34708e', '#84bccc', {air: '#5aa8c4', tilt: [.35, 1.12], ring: [1.62, 1.74, '#8cc4d8', .75]}],
  ['Neptune', 13.5, 11, .8, GAS, '#0d1530', '#1c2f58', '#3e587e', {air: '#4468b0', tilt: [.2, .4]}],
  ['Pluto', 17.5, -1.4, .4, ROCK, '#302e2e', '#6a635c', '#a89e90'],
  ['Eris Mortem', 14.3, -6.6, .5, INFESTED, '#0e1a22', '#2a4a56', '#5e8e98', {lump: 1.2, veins: '#1e7890'}],
  ['Sedna', 0, -14.6, .42, ROCK, '#221414', '#4c2c24', '#744c3c'],
  ['Kuva Fortress', -16.6, .5, .34, INFESTED, '#120a0a', '#3a1a18', '#5e2a24', {lump: 1.2, veins: '#e0301c'}],
  ['Void', -19.4, .5, .12, ROCK, '#8a7cff', '#c4bcff', '#ffffff', {glow: [[[0, '#f0ecff'], [.1, '#a89cffaa'], [.45, '#4a3cc044'], [1, '#0000']], 60, 9]}],
  ['Zariman', -20.4, -6, .58, INFESTED, '#0c1a1c', '#2c4a4c', '#7ca4a0', {lump: .7, veins: '#58ffe8', tilt: [0, -.12], glow: [[[0, '#c8fff8'], [.2, '#2ed8c8aa'], [.55, '#0e6a6644'], [1, '#0000']], 3.6, 7]}],
  ['Dojo', -20, 8.2, .2, ROCK, '#20302c', '#4a6a5c', '#9ab8a4', {lump: 1.4, ring: [4.2, 4.32, '#b8d8b8', .5], tilt: [1.1, 0]}]
];
const surface = {
  vertexShader: NOISE + `
    uniform float lump,seed;varying vec3 local,normalW,world,sunward;
    vec3 shape(vec3 q){return q*(1.+lump*(n(q*2.4+seed)*.7+n(q*5.2+seed)*.4-.6));}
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
  fragmentShader: NOISE + `
    uniform vec3 dark,mid,light,air,veins;uniform float seed,look,glow,radius;
    varying vec3 local,normalW,world,sunward;
    void main(){
      vec3 q=local*2.6+seed,col,extra=vec3(0.);
      float relief=0.; // how much a slope faces the sun, from the height here and a step sunward
      vec3 q2=q+sunward*.16;
      if(look<.5){ // rock
        float bend=fbm(q*2.)*.9,high=fbm(q+bend);relief=high-fbm(q2+bend);
        col=mix(dark,mid,smoothstep(.3,.6,high));col=mix(col,light,smoothstep(.55,.8,high+n(q*9.)*.1));
      }else if(look<1.5){ // gas: wide and narrow bands, bent by turbulence
        float bend=fbm(vec3(local.x*2.,local.y*4.,local.z*2.)+seed),y=local.y+(bend-.5)*.28;
        float band=n(vec3(y*5.,seed,1.))*.6+n(vec3(y*15.,seed,4.))*.28+fbm(vec3(local.x*2.,y*16.,local.z*2.)+seed)*.3;
        col=mix(dark,mid,smoothstep(.25,.55,band));col=mix(col,light,smoothstep(.5,.85,band));
      }else if(look<2.5){ // sea, land and cloud
        float ground=fbm(q),bend=fbm(q*1.2+3.)*2.2,cloud=fbm(q*1.5+bend);
        col=mix(dark*(.7+ground*.6),mid,smoothstep(.5,.54,ground));
        col=mix(col,light,.9*smoothstep(.48,.7,cloud));relief=(cloud-fbm(q2*1.5+bend))*.5;
      }else{ // infested flesh with burning veins
        float high=fbm(q*1.3),vein=pow(1.-abs(2.*fbm(q*1.1+5.)-1.),14.);
        col=mix(dark,mid,smoothstep(.3,.6,high));col=mix(col,light,smoothstep(.55,.75,high));
        relief=high-fbm(q2*1.3);extra=veins*vein*.55;
      }
      vec3 N=normalize(normalW),V=normalize(cameraPosition-world);
      // The sun is at 0,0,0; it is lifted a little so that the side we look down on is not all night.
      vec3 L=normalize(-world+vec3(0.,length(world)*.42,0.));
      float day=smoothstep(-.12,.95,dot(N,L))*clamp(1.+relief*3.2,.35,1.6),edge=pow(1.-max(dot(N,V),0.),3.);
      col=col*(vec3(.085,.13,.14)+vec3(1.32,1.16,.98)*day)+extra;
      col+=air*edge*(.06+.75*day);
      gl_FragColor=vec4(mix(col,mix(mid,light,.4)*(.7+.5*fbm(q*1.5))+edge*.5,glow),1.);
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
      float r=length(flat2),t=(r-inner)/(outer-inner),wide=outer-inner;
      float band=.25+.95*n(vec3(r*9.,seed,0.))*(.55+.45*n(vec3(r*42.,seed,3.)));
      band*=1.-.88*smoothstep(.05,0.,abs(t-.68))*step(.5,wide); // the Cassini gap
      float soft=smoothstep(0.,.22,t)*smoothstep(1.,.86,t);
      vec3 L=normalize(-world),off=center-world;float along=dot(off,L);
      float shade=along>0.?smoothstep(radius*.72,radius*1.12,length(off-L*along)):1.;
      gl_FragColor=vec4(color*(.4+.7*shade)*(.75+.5*band),strength*soft*band*(.55+.45*shade));
    }`
});
const ball = new T.SphereGeometry(1, 48, 32);
const planets = P.map(([name, x, z, size, look, dark, mid, light, o = {}], i) => {
  const r = size * 1.2;
  const body = new T.Mesh(ball, new T.ShaderMaterial({...surface, uniforms: {
    dark: {value: new T.Color(dark)}, mid: {value: new T.Color(mid)}, light: {value: new T.Color(light)},
    air: {value: new T.Color(o.air || '#1c2626')}, veins: {value: new T.Color(o.veins || '#000')},
    seed: {value: i * 5.3}, look: {value: look}, glow: {value: name === 'Void' ? 1 : 0}, lump: {value: o.lump || 0}, radius: {value: r}
  }}));
  // The group holds place, size and tilt; only the body inside it spins.
  const group = new T.Group(); group.add(body); group.scale.setScalar(r); scene.add(group);
  const [tiltX, tiltZ] = o.tilt || [0, .2]; group.rotation.set(tiltX, 0, tiltZ);
  const planet = {name, group, body, r, orbit: Math.hypot(x, z), angle: Math.atan2(z, x), shift: 0, side: 0, wide: 90};
  planet.speed = .05 / Math.sqrt(planet.orbit);
  if (o.ring) {
    const ring = new T.Mesh(new T.RingGeometry(o.ring[0], o.ring[1], 96), ringMaterial(o.ring, i));
    ring.rotation.x = -Math.PI / 2; group.add(ring);
    ring.material.uniforms.radius.value = r;
    planet.ring = {outer: o.ring[1], center: ring.material.uniforms.center.value, axis: new T.Vector3(0, 1, 0).applyEuler(group.rotation)};
  }
  if (o.glow) group.add(glow(...o.glow));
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
    const big = .025 + .15 * rnd() ** 3;
    o.scale.set(big, big * (.5 + rnd() * .5), big * (.7 + rnd() * .8));
    o.updateMatrix(); rocks.setMatrixAt(i, o.matrix);
  }
  rocks.frustumCulled = false; scene.add(rocks);
}

// Ships: tiny dark fleets that hold station near the planets, some with lit engines.
const fleet = [];
for (const [name, count] of [['Earth', 5], ['Jupiter', 5], ['Saturn', 4], ['Venus', 4], ['Mars', 3], ['Uranus', 3], ['Mercury', 2], ['Neptune', 3], ['Phobos', 3], ['Ceres', 3], ['Sedna', 2], ['Pluto', 2]]) {
  const host = find(name), reach = host.ring ? host.ring.outer : 1;
  const a0 = rnd() * TAU; // ships of one fleet stay near each other
  for (let i = 0; i < count; i++) fleet.push({host, a: a0 + bell() * 1.5, far: host.r * reach + .3 + rnd() * .75, up: bell() * .5, speed: .02 + rnd() * .02, size: .1 + .12 * rnd() ** 2});
}
const hull = (() => { // a long body, a cross wing and a tall bridge, joined into one shape
  const at = [];
  for (const [w, h, l, x, y, z] of [[.22, .2, 2, 0, 0, 0], [1.3, .08, .5, 0, 0, -.45], [.1, .5, .5, 0, .2, -.55], [.12, .12, .9, .6, 0, -.2], [.12, .12, .9, -.6, 0, -.2], [.5, .12, .35, 0, 0, .55]]) {
    at.push(...new T.BoxGeometry(w, h, l).translate(x, y, z).toNonIndexed().attributes.position.array);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); return g;
})();
const ships = new T.InstancedMesh(hull, new T.MeshBasicMaterial({color: 0x070c0e}), fleet.length);
const engines = new T.Points(new T.BufferGeometry(), new T.PointsMaterial({color: 0x59c8cc, size: touch ? 1.5 : 1.6 * Math.min(devicePixelRatio, 2), sizeAttenuation: false, transparent: true, opacity: .7, blending: T.AdditiveBlending, depthWrite: false}));
const LIT = Math.ceil(fleet.length / 3); // every third ship
engines.geometry.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(LIT * 3), 3));
ships.frustumCulled = engines.frustumCulled = false; scene.add(ships, engines);
const dummy = new T.Object3D();
const placeShips = t => {
  const lit = engines.geometry.attributes.position;
  fleet.forEach((s, i) => {
    const a = s.a - t * s.speed, c = s.host.group.position;
    dummy.position.set(c.x + Math.cos(a) * s.far, s.up, c.z + Math.sin(a) * s.far);
    dummy.rotation.y = -a + Math.PI; // nose along the path
    dummy.scale.setScalar(s.size); dummy.updateMatrix(); ships.setMatrixAt(i, dummy.matrix);
    if (i % 3 === 0) { const e = dummy.matrix.elements; lit.setXYZ(i / 3, e[12] - e[8] * 1.1, e[13] - e[9] * 1.1, e[14] - e[10] * 1.1); }
  });
  ships.instanceMatrix.needsUpdate = lit.needsUpdate = true;
};

// The wave that runs out from the sun when a task is ticked.
const wave = new T.Mesh(new T.RingGeometry(.72, 1, 96, 4), new T.MeshBasicMaterial({color: 0xffc878, vertexColors: true, transparent: true, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false}));
{
  const at = wave.geometry.attributes.position, tint = [];
  for (let i = 0; i < at.count; i++) { const k = Math.max(0, (Math.hypot(at.getX(i), at.getY(i)) - .72) / .28); tint.push(1, 1, 1, .75 * k ** 3); }
  wave.geometry.setAttribute('color', new T.Float32BufferAttribute(tint, 4)); wave.rotation.x = -Math.PI / 2; scene.add(wave);
}

// ---------- Camera, labels, drawing ----------

let waveT = 9, waveBig = false, yaw = 0, pitch = .95, zoom = 1, near = 1, focus = null, dirty = true, seen = true, lost = false, done = 0, W = 0, H = 0;
let box = {w: 0, h: 0}, title = null;
const look = new T.Vector3(), v = new T.Vector3(), up = new T.Vector3(), side = new T.Vector3(), back = new T.Vector3();
const isPhone = () => innerWidth < 900;

const size = () => {
  if (!canvas.clientWidth) return; // hidden: the picture is shown instead
  W = canvas.clientWidth; H = canvas.clientHeight;
  // Centre the sun in the part of the screen that the panel leaves free.
  const r = space.getBoundingClientRect();
  box = isPhone() ? {w: W, h: r.height} : {w: r.width, h: H};
  gl.setPixelRatio(Math.min(devicePixelRatio, touch ? 1.6 : 2)); gl.setSize(W, H, false);
  cam.aspect = W / H; cam.setViewOffset(W, H, W / 2 - box.w / 2, H / 2 - box.h * (isPhone() ? .56 : .52), W, H);
  // Labels need their own width, and must keep off the page title.
  for (const p of planets) p.wide = p.tag.offsetWidth;
  const h1 = space.querySelector('h1');
  if (h1) { const range = document.createRange(); range.selectNodeContents(h1); const b = range.getBoundingClientRect(); title = {x: b.left + b.width / 2, y: b.bottom - r.top + 4, w: b.width, h: b.height + 8}; }
  dirty = true;
};

const place = t => {
  for (const p of planets) {
    const a = p.angle - t * p.speed * .25;
    p.group.position.set(Math.cos(a) * p.orbit, 0, Math.sin(a) * p.orbit);
    p.body.rotation.y = t * .12 / Math.sqrt(p.r);
    if (p.ring) p.ring.center.copy(p.group.position);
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
    // How far the planet reaches up on the screen, its tilted ring and its lumps included.
    const px = zoomPx * p.r / Math.max(depth, .1), lump = 1 + p.body.material.uniforms.lump.value * .35;
    const reach = p.ring ? Math.max(1, p.ring.outer * Math.sqrt(1 - p.ring.axis.dot(up) ** 2)) : lump;
    p.top = p.sy - px * reach * 1.04; p.half = px * lump;
  }
  // Each label sits above its planet. If something is in the way it moves aside, and only then hides.
  const taken = title ? [title] : [];
  const discs = planets.filter(p => p.inFront).map(p => ({p, x: p.sx, y: p.sy + p.half, w: p.half * 2, h: p.half * 2}));
  const order = focus ? [focus, ...planets.filter(p => p !== focus)] : planets;
  for (const p of order) {
    const y = p.top - GAP, w = p.wide, free = s => {
      const b = {x: p.sx + s * (w / 2 + p.half * .4), y, w, h: LABEL_H};
      return b.x > w / 2 + 4 && b.x < box.w - w / 2 - 4 && y > LABEL_H + 4 && y < box.h - 4 && !taken.some(t => crosses(b, t)) && !discs.some(d => d.p !== p && crosses(b, d)) && b;
    };
    let spot = null;
    if (p.inFront) for (const s of new Set([p.side, 0, 1, -1])) { spot = free(s); if (spot) { p.side = s; break; } }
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
  const tall = Math.min(box.h * .86, box.w * .98) * (1 + close * 1.3);
  cam.matrixWorld.extractBasis(side, up, back);
  figure.quaternion.copy(cam.quaternion); figure.scale.setScalar(tall * px);
  figure.position.copy(cam.position).addScaledVector(back, -FAR).addScaledVector(side, Math.sin(turnNow) * -60 * px).addScaledVector(up, tall * px * (.03 - close * .22));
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
  const ext = isPhone() ? Math.min(18, Math.max(12.5, box.w / 38)) : 20.5;
  const dist = ext * H / (box.w * Math.tan(cam.fov * Math.PI / 360)) * near, turn = yaw + (calm ? 0 : Math.sin(clock * .05) * .12);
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
