// The Origin System behind the checklist: a live 3D star map.
// The page talks to it with events on window (and it answers with 'map-relay' {detail: name} when a relay in close-up is tapped):
//   'map-progress' {detail: 0..1}  share of tasks done; that share of the planet names turns gold
//   'map-focus'    {detail: name}  flies to that planet
//   'map-baro'     {detail: {relay, here, when}} or null  where Baro Ki'Teer is, or will be
//   'map-size'     something over the map has changed place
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
const scene = new T.Scene(), cam = new T.PerspectiveCamera(35, 1, .2, 700);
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

// name, x, z at the start (as on the in-game map), radius, surface (a branch of the painting shader below), three colours, extra:
//   bump (depth of the relief), axis (the pole, as seen on the screen: x right, y up, z to the viewer),
//   ring [inner, outer, colour, strength, axis], lump (how misshapen), air (colour of the lit edge), halo (thin air round it), shine (own light),
//   embers (glowing specks), model (adds the parts that make a place special), reach (how far those go, in radii), heading (which way those face)
const [MERCURY, VENUS, EARTH, LUA, MARS, PHOBOS, DEIMOS, CERES, JUPITER, EUROPA, SATURN, URANUS, NEPTUNE, PLUTO, SEDNA] = Array(15).keys(), NONE = -1;
const P = [
  ['Mercury', -3.1, 3.4, .47, MERCURY, '#33260e', '#7a5f26', '#b8964a', {bump: .06, embers: '#ff8a30'}],
  ['Venus', 2.5, 5.6, .66, VENUS, '#5c2c16', '#c87440', '#ffe0a0', {bump: .03, air: '#ffb060', shine: .55, model: 'venus'}],
  ['Earth', 7, .3, .74, EARTH, '#1b3568', '#5a3a2c', '#c4c0d2', {bump: .012, air: '#6a96e0', halo: '#6aa8e8', axis: [.35, 1, .1]}],
  ['Lua', 8.6, 1.1, .27, LUA, '#100e12', '#5e5a68', '#8f8a9a', {bump: .09, lump: .16, model: 'lua', reach: 1.45}],
  ['Mars', 6.4, -6.3, .55, MARS, '#1c1012', '#4e281c', '#6e4034', {bump: .035, air: '#8a3c2c'}],
  ['Phobos', 8.7, -9.4, .36, PHOBOS, '#1a1210', '#46362e', '#6e5f68', {bump: .12, lump: .5}],
  ['Deimos', 2.9, -4.9, .38, DEIMOS, '#080304', '#240a08', '#c8200c', {bump: .1, lump: .7, model: 'deimos', reach: 1.5}],
  ['Ceres', -5.2, -7.8, .48, CERES, '#1e160e', '#54402a', '#7e664a', {bump: .08, lump: .08}],
  ['Jupiter', -10.4, -.2, 1.4, JUPITER, '#2c1c14', '#7a5236', '#a89078', {bump: .02, air: '#6a4a30', axis: [.06, 1, 0]}],
  ['Europa', -13.9, 0, .44, EUROPA, '#2c2212', '#8a7640', '#b8a05c', {bump: .03}],
  ['Saturn', -7.4, 8.8, .84, SATURN, '#8e6434', '#a87a42', '#bf935a', {bump: .01, air: '#8a6840', axis: [0, 1, 0], ring: [1.35, 2.15, '#93a79c', .42, [-.03, 1, .02]]}],
  ['Uranus', 0, 13, .82, URANUS, '#857662', '#3f7ba6', '#86bfe2', {bump: .035, air: '#6ab0dc', halo: '#5a9cc8', axis: [-.05, 1, 0], ring: [1.68, 1.96, '#6fa6b2', .7, [.86, .1, .5]]}],
  ['Neptune', 13.5, 11, .8, NEPTUNE, '#0e1228', '#1c2850', '#4a66b0', {bump: .02, air: '#5a64a8', halo: '#4a5cb0', axis: [-.25, 1, .1]}],
  ['Pluto', 17.5, -1.4, .46, PLUTO, '#1e1c20', '#5c5860', '#8c8890', {bump: .07}],
  ['Eris Mortem', 14.3, -6.6, .5, NONE, '#000', '#000', '#000', {model: 'eris', reach: 1.7}],
  ['Sedna', 0, -14.6, .4, SEDNA, '#1c100a', '#4e301c', '#744828', {bump: .035}],
  ['Kuva Fortress', -16.6, .5, .42, NONE, '#000', '#000', '#000', {model: 'kuva', reach: 1.25}],
  ['Void', -19.4, .5, .3, NONE, '#000', '#000', '#000', {model: 'void', reach: 1.2}],
  ['Zariman', -20.4, -6, .95, NONE, '#000', '#000', '#000', {model: 'zariman', reach: 1.3, heading: .42}],
  ['Dojo', -20, 8.2, .5, NONE, '#000', '#000', '#000', {model: 'dojo', reach: 1.75}]
];
// Relays: planet, name, place next to it (as seen on the screen, in radii), and whether it lies in pieces.
const RELAYS = [
  ['Mercury', 'Larunda Relay', [1.25, -.7, .2]], ['Venus', 'Vesper Relay', [1.2, .75, .2], true], ['Earth', 'Strata Relay', [-1.2, .75, .2]], ['Mars', 'Maroo\'s Bazaar', [1.4, -.1, .2]],
  ['Saturn', 'Kronia Relay', [-1.05, 1.1, 0]], ['Europa', 'Leonov Relay', [1.05, -.95, .2], true], ['Pluto', 'Orcus Relay', [-1.3, -.45, .2]], ['Eris Mortem', 'Kuiper Relay', [1.35, -.8, .2], true]
];
const LIGHT = `
    // The sun is at 0,0,0; it is lifted a little so that the side we look down on is not all night.
    vec3 toSun(vec3 world){return normalize(-world+vec3(0.,length(world)*.42,0.));}`;

// ---------- Surfaces ----------

// Each surface is painted once into a picture wrapped round the ball: colour, and height in the alpha channel.
// Drawing then only looks the picture up. The planet in focus gets a sharper one.
const PAINT = NOISE + `
    uniform vec3 dark,mid,light;uniform float seed;varying vec2 p2;
    float fine(vec3 p){float a=.5,s=0.;for(int i=0;i<8;i++){s+=a*n(p);p=p*2.07+5.3;a*=.52;}return s;}
    float ridge(vec3 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*(1.-abs(2.*n(p)-1.));p=p*2.1+3.7;a*=.5;}return s;}
    vec3 swirl(vec3 p){return vec3(fbm(p+9.),fbm(p+17.3),fbm(p+31.7))-.5;}
    // Distance to the nearest seam between cells: 0 on a seam.
    float seam(vec3 p){vec3 c=floor(p),f=fract(p);float a=9.,b=9.;for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){vec3 g=vec3(x,y,z);float d=length(g+vec3(h(c+g+1.3),h(c+g+7.1),h(c+g+4.9))-f);if(d<a){b=a;a=d;}else b=min(b,d);}return b-a;}
    // Bowls with a raised rim. many = share of cells that hold one.
    float craters(vec3 p,float many){vec3 c=floor(p),f=fract(p);float s=0.;for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){vec3 g=vec3(x,y,z);if(h(c+g+2.7)<many){float r=.1+.34*pow(h(c+g+8.3),2.),d=length(g+.25+.5*vec3(h(c+g+1.3),h(c+g+7.1),h(c+g+4.9))-f)/r;s+=r*2.4*(d<1.?d*d-1.:0.)+r*.9*exp(-pow((d-1.)/.2,2.));}}return s;}
    float line(vec3 p,float thin){return pow(1.-abs(2.*n(p)-1.),thin);}
    void main(){
      float a=p2.x*6.2831853,b=(1.-p2.y)*3.14159265;vec3 p=vec3(-cos(a)*sin(b),cos(b),sin(a)*sin(b)),q=p*2.6+seed,w=swirl(p*2.+seed),col=mid;
      float high=.5,x,y=p.y;
      #if KIND==0
       // Mercury: scuffed metal and small craters
        x=fine(q*1.3+w*1.4);high=x*.6+.2*ridge(q*vec3(3.,7.,3.)+w*3.)+craters(p*5.+seed,.5)*.35+craters(p*12.+seed,.6)*.3;
        col=mix(dark,mid,smoothstep(.2,.6,high));col=mix(col,light,smoothstep(.55,.95,high+.25*(x-.5)));
      #elif KIND==1
       // Venus: thick cloud, cream in the north
        x=fine(p*vec3(1.8,3.6,1.8)+seed+w*2.2);high=x;
        col=mix(mid,light,smoothstep(-.35,.8,y+(x-.5)*1.1));col=mix(dark,col,smoothstep(-1.05,-.05,y+(x-.5)*.7));col*=.84+.34*fine(p*6.+w*4.);
      #elif KIND==2
       // Earth
        x=fine(p*1.55+seed+w*.5);float land=smoothstep(.56,.58,x),veg=fine(q*3.);
        col=mix(dark*(.55+.8*fbm(q*1.4)),mix(mid,mid*vec3(1.,1.08,.7),smoothstep(.4,.62,veg))*(.65+.7*fine(q*6.)),land);
        vec3 flow=w*2.6+swirl(p*5.+seed)*.9;float c=fine(p*vec3(2.,3.,2.)+seed+flow),wisp=ridge(p*4.5+flow*1.6);
        c=smoothstep(.56,.86,c*.72+wisp*.36)*(.35+.65*smoothstep(.35,.6,fbm(p*2.2+seed+5.)));col=mix(col,light,min(1.,c*1.25));high=.3+land*(.12+.25*veg)+c*.3;
      #elif KIND==3
       // Lua: shattered plates over a dark hollow
        x=seam(p*1.25+seed+w*1.1);float y2=seam(p*4.6+seed+w*1.5),gap=1.-smoothstep(.02,.12+.12*fbm(p*3.),x),chip=(1.-smoothstep(.0,.07,y2))*.6*smoothstep(.48,.62,fbm(p*1.8+seed+2.)),r=fine(q*3.4);
        col=mix(mid,light,smoothstep(.3,.7,r));col=mix(col,dark,max(gap,chip));high=.6+r*.45+craters(p*8.+seed,.35)*.3-gap*.9-chip*.35;
      #elif KIND==4
       // Mars: dust, dark plains with torn edges, a little ice
        x=fine(q*.9+w*2.);col=mix(mid*.8,light,smoothstep(.3,.72,x));
        float plain=smoothstep(.55,.62,fine(q*vec3(1.1,2.,1.1)+11.+w*1.6));col=mix(col,dark,plain*.82);
        col=mix(col,vec3(.75,.7,.7),smoothstep(.955,.97,y+(x-.5)*.09));high=x*.6+.15*ridge(q*3.)-plain*.08+craters(p*6.+seed,.35)*.35+craters(p*14.+seed,.5)*.25;
      #elif KIND==5
       // Phobos: a battered rock, paler in the south
        x=fine(q*2.2);high=x*.9+craters(p*1.7+seed,.55)*.8+craters(p*4.6+seed,.6)*.5;
        col=mix(dark,mid,smoothstep(.2,.7,high+.15));col=mix(col,light,smoothstep(.25,-.45,y+(x-.5)*1.2)*smoothstep(.1,.6,high));
      #elif KIND==6
       // Deimos: dark flesh in a burning net
        x=fine(q*1.6+w*2.);float net=pow(ridge(q*.75+w*2.4),4.)*2.6*smoothstep(.45,.62,fbm(p*1.6+seed+3.)+.12*x),seams=line(q*1.5+w*3.,14.)*.8;
        col=mix(dark,mid,smoothstep(.3,.7,x));col=mix(col,light,clamp(max(net*.8,seams*.8)-.18,0.,1.));high=x*.8+net*.25;
      #elif KIND==7
       // Ceres: brown rock and old craters
        x=fine(q*1.7+w*1.2);high=x*.75+craters(p*2.6+seed,.5)*.5+craters(p*6.5+seed,.6)*.4+craters(p*14.+seed,.5)*.25;
        col=mix(dark,mid,smoothstep(.15,.62,high+.08));col=mix(col,light,smoothstep(.5,.9,high+.3*(x-.5)));col*=mix(vec3(.82,.9,.8),vec3(1.12,.98,.88),smoothstep(.35,.65,fbm(p*1.5+seed)));
      #elif KIND==8
       // Jupiter: storm bands folded into each other
        vec3 c=vec3(p.x,y*2.4,p.z)*1.9+seed;float w1=fbm(c),w2=fine(c*2.2+w1*2.6),st=fine(vec3(p.x*3.,y*12.,p.z*3.)+vec3(w1*2.4,w2*4.2,w1*2.));
        x=n(vec3(y*4.4+w1*1.3,seed,1.))*.42+st*.62;
        col=mix(dark,mid,smoothstep(.3,.5,x));col=mix(col,light,smoothstep(.5,.74,x)*.9);col*=mix(vec3(1.14,.84,.6),vec3(.94,.97,1.),smoothstep(-.35,.3,y+(w1-.5)*.7));high=st;
      #elif KIND==9
       // Europa: ochre ice under a web of cracks
        x=fine(q*1.5+w);float web=max(line(p*2.2+seed+w*1.6,70.),max(line(p*3.7+seed+4.+w*1.4,60.)*.8,line(p*7.3+seed+w*2.,40.)*.4))*smoothstep(.36,.6,fbm(p*1.9+seed+8.));
        high=x*.6-web*.3+craters(p*6.+seed,.3)*.4+craters(p*13.+seed,.4)*.25;col=mix(mid*.8,light,smoothstep(.3,.75,x));col=mix(col,dark,web*.8);
      #elif KIND==10
       // Saturn: nearly smooth
        x=n(vec3(y*7.,seed,1.))*.5+n(vec3(y*23.,seed,4.))*.22+fine(vec3(p.x*2.,y*14.,p.z*2.)+w)*.3;col=mix(dark,mid,smoothstep(.2,.5,x));col=mix(col,light,smoothstep(.45,.8,x)*.7);high=x;
      #elif KIND==11
       // Uranus: the blue half's torn cloud; the drawing adds the grey half and takes its craters from the height
        x=fine(vec3(p.x*2.,y*15.,p.z*2.)+vec3(w.x*3.,w.y*5.,w.z*3.))*.7+fine(vec3(p.x*4.,y*34.,p.z*4.)+w*4.)*.3;col=mix(dark*0.+mid,light,smoothstep(.3,.72,x));high=.5+craters(p*7.+seed,.5)*.7+craters(p*15.+seed,.5)*.4+(fine(q*3.)-.5)*.25;
      #elif KIND==12
       // Neptune: deep blue with thin bright cloud
        x=fine(p*vec3(1.5,2.6,1.5)+seed+w*1.5);float veil=pow(ridge(p*vec3(2.4,4.,2.4)+seed+w*3.),5.)*2.4*smoothstep(.48,.68,fbm(p*1.8+seed+w));col=mix(dark,mid,smoothstep(.3,.68,x));col=mix(col,light,clamp(veil,0.,.75));high=x*.5+veil*.4;
      #elif KIND==13
       // Pluto: smooth grey with sharp dark shores
        x=fine(q*1.1+w*1.4);float sea=smoothstep(.55,.575,fine(p*1.7+seed+4.+w*.7));col=mix(mid,light,smoothstep(.3,.7,x));col=mix(col,dark*(.8+x),sea*.8);high=x*.5-sea*.1+ridge(q*3.)*.12+craters(p*7.+seed,.3)*.35;
      #else
       // Sedna: cracked leather
        x=fine(q*1.8+w);float crack=max(line(p*2.6+seed+w*2.,60.)*.9,(1.-smoothstep(0.,.16,seam(p*24.+seed+w*5.)))*.45);col=mix(mid*.75,light,smoothstep(.3,.75,x));col=mix(col,dark,crack*.7);col*=.72+.5*smoothstep(.3,-.9,y);high=x*.6-crack*.3+ridge(q*5.)*.12;
      #endif
      gl_FragColor=vec4(col,clamp(high*.5+.25,0.,1.));
    }`;
const halfFloat = gl.extensions.has('EXT_color_buffer_half_float') || gl.extensions.has('EXT_color_buffer_float');
const blankMap = wide => new T.WebGLRenderTarget(wide, wide / 2, {type: halfFloat ? T.HalfFloatType : T.UnsignedByteType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, wrapS: T.RepeatWrapping, anisotropy: 4, depthBuffer: false});
// A painter for one planet. Each surface is a small program of its own, prepared in the background, so that the page is never held up.
const quad = new T.PlaneGeometry(2, 2);
const painter = ({kind, ...colours}) => {
  const m = new T.Mesh(quad, new T.ShaderMaterial({
    blending: T.NoBlending, depthTest: false, depthWrite: false, defines: {KIND: kind}, uniforms: Object.fromEntries(Object.entries(colours).map(([k, value]) => [k, {value}])),
    vertexShader: 'varying vec2 p2;void main(){p2=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: PAINT
  }));
  m.frustumCulled = false; return m;
};
const paint = (planet, target) => {
  gl.setRenderTarget(target); gl.render(planet.painter, cam); gl.setRenderTarget(null);
  planet.body.material.uniforms.map.value = target.texture; planet.body.material.uniforms.step.value.set(1.2 / target.width, 2.4 / target.width);
};
// What a planet shows until its own picture is ready: one plain colour.
const plain = color => { const c = new T.Color(color), t = new T.DataTexture(new Uint8Array([c.r * 255, c.g * 255, c.b * 255, 128]), 1, 1); t.needsUpdate = true; return t; };

const surface = {
  vertexShader: NOISE + `
    uniform float lump,seed;varying vec3 local,normalL,world;varying vec2 at;
    vec3 shape(vec3 q){return q*(1.+lump*(n(q*1.7+seed)*.8+n(q*3.7+seed)*.35-.55));}
    void main(){
      local=position;at=uv;vec3 pos=position,nor=normal;
      if(lump>0.){ // light the bumps too: rebuild the normal from two near points
        vec3 t=normalize(cross(nor,abs(nor.y)>.9?vec3(1,0,0):vec3(0,1,0))),b=cross(nor,t);
        pos=shape(position);
        nor=normalize(cross(shape(normalize(position+t*.05))-pos,shape(normalize(position+b*.05))-pos));
      }
      vec4 w=modelMatrix*vec4(pos,1.);world=w.xyz;normalL=nor;gl_Position=projectionMatrix*viewMatrix*w;
    }`,
  fragmentShader: NOISE + LIGHT + `
    uniform sampler2D map;uniform vec2 step;uniform vec3 dark,air,embers;uniform float shine,bump,time;uniform int kind;uniform mat4 modelMatrix;
    varying vec3 local,normalL,world;varying vec2 at;
    float tall(vec2 d){return texture2D(map,at+d).a;}
    void main(){
      vec4 skin=texture2D(map,at);vec3 col=skin.rgb,extra=vec3(0.),V=normalize(cameraPosition-world);mat3 turn=mat3(modelMatrix);
      // Relief: lean the normal by the slope of the height, east and north.
      float flat1=max(length(local.xz),.12);vec3 east=vec3(local.z,0.,-local.x)/max(length(local.xz),1e-4),north=cross(local,east);
      vec2 slope=vec2(tall(vec2(step.x,0.))-tall(vec2(-step.x,0.)),tall(vec2(0.,step.y))-tall(vec2(0.,-step.y)))/(2.*step)/vec2(6.283*flat1,3.142);
      vec3 smooth3=normalize(turn*normalL),N=normalize(turn*(normalize(normalL)-bump*2.*clamp(slope,-14.,14.).x*east-bump*2.*clamp(slope,-14.,14.).y*north));
      // Two lights, as in the game: warm from the sun, and a cool one from the far side. Between them runs a dark band.
      vec3 L=toSun(world);float warm=smoothstep(-.06,.92,dot(N,L)),cool=smoothstep(.12,1.,dot(N,normalize(V*.62-L)));
      float edge=pow(1.-max(dot(smooth3,V),0.),3.);
      if(kind==11){ // Uranus: a warm grey night with craters, and a sharp edge to the blue day
        vec3 R=normalize(vec3(.95,.25,.3));float lit=smoothstep(-.02,.42,dot(smooth3,R)+(skin.b-.7)*.35-.55*smoothstep(.35,.85,local.y));
        float g=.1+.8*smoothstep(-.25,.95,dot(N,normalize(vec3(-.35,.85,.4))));
        col=mix(dark*g*(.7+.3*local.y),skin.rgb*(.55+.75*smoothstep(-.1,.9,dot(smooth3,R))),lit);
      }else{
        extra=embers*smoothstep(.87,.96,n(local*21.))*smoothstep(.45,.62,n(local*2.7+3.))*(1.-warm)*(.8+.2*sin(time*2.+local.x*40.));
        if(kind==6)extra+=skin.rgb*smoothstep(.25,.7,skin.r)*(.85+.2*sin(time*1.4+local.y*9.));
        vec3 shade=vec3(.06,.06,.07)+vec3(1.32,1.16,.94)*warm+vec3(.62,.6,.86)*cool;
        col=col*mix(shade,vec3(.72+.34*max(dot(N,V),0.)),shine)+extra;
      }
      col+=air*edge*(.1+.7*max(warm,cool*.6));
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
// The same light for things drawn in great numbers: asteroids, splinters and ships.
const manyMaterial = (color, lights = '#000', share = 0, cells = 1) => new T.ShaderMaterial({
  uniforms: {tint: {value: new T.Color(color)}, lights: {value: new T.Color(lights)}, share: {value: share}, cells: {value: cells}},
  vertexShader: 'varying vec3 normalW,world,local;varying float odd;void main(){mat4 m=modelMatrix*instanceMatrix;local=position;odd=fract(instanceMatrix[3].x*7.3+instanceMatrix[3].z*3.1);vec4 w=m*vec4(position,1.);world=w.xyz;normalW=mat3(m)*normal;gl_Position=projectionMatrix*viewMatrix*w;}',
  fragmentShader: NOISE + LIGHT + `
    uniform vec3 tint,lights;uniform float share,cells;varying vec3 normalW,world,local;varying float odd;
    void main(){
      vec3 N=normalize(normalW),V=normalize(cameraPosition-world),L=toSun(world);
      vec3 col=tint*(.6+.8*odd)*(.6+.8*n(local*5.+odd*9.))*(vec3(.16,.17,.2)+vec3(1.3,1.1,.85)*smoothstep(0.,1.,dot(N,L))+vec3(.4,.4,.6)*smoothstep(.2,1.,dot(N,normalize(V*.6-L))));
      vec3 in3=fract(local*cells)-.5;col+=lights*step(1.-share,h(floor(local*cells)+odd))*smoothstep(.5,.2,length(in3));
      gl_FragColor=vec4(col,1.);
    }`
});
// A flat picture drawn by a shader that always faces the viewer. In it, p runs from -1 to 1, and ax is the way the model's own x axis points on the screen.
const card = (w, h, code) => {
  const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: {time, size: {value: new T.Vector2(w, h)}},
    vertexShader: 'uniform vec2 size;varying vec2 p;varying vec3 ax;void main(){p=position.xy;ax=normalize(modelViewMatrix[0].xyz);vec4 m=modelViewMatrix*vec4(0.,0.,0.,1.);m.xy+=p*size*length(modelMatrix[0].xyz);gl_Position=projectionMatrix*m;}',
    fragmentShader: NOISE + `uniform float time;varying vec2 p;varying vec3 ax;void main(){vec3 col=vec3(0.);${code}gl_FragColor=vec4(col*smoothstep(1.,.8,max(abs(p.x),abs(p.y))),1.);}`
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
  venus: g => { g.add(glow([[0, '#ff9a4a00'], [.36, '#ff9a4a50'], [.6, '#a0502418'], [1, '#0000']], 3.6, 3.6)); },
  // The cage of the old Orokin gate, and the pieces that float off.
  lua: g => {
    const hoop = (r, thick, x, y, z) => new T.TorusGeometry(r, thick, 6, 72).rotateX(x).rotateY(y).rotateZ(z), knot = (x, y, z) => new T.OctahedronGeometry(.07).translate(x, y, z);
    g.add(new T.Mesh(join([
      [hoop(1.32, .022, Math.PI / 2 - .12, 0, .05), '#a08e78'], [hoop(1.36, .02, 0, 1.25, .04), '#a08e78'], [hoop(1.4, .014, 0, .1, .1), '#7c7068'], [hoop(1.3, .01, Math.PI / 2 + .05, 0, -.1), '#7c7068'],
      ...[[1.34, .06, .1], [-1.34, -.06, .1], [0, 1.38, 0], [0, -1.38, 0], [.38, 0, 1.28]].map(at => [knot(...at), '#c0aa8a']),
      [box(.05, .5, .05, .03, 1.62, 0), '#a08e78'], [box(.025, .44, .025, -.05, 1.56, .04), '#7c7068'], [box(.05, .4, .05, 0, -1.58, 0), '#a08e78'],
      ...scatter(9, i => { const a = i * 2.4; return [stone(.05 + rnd() * .07, Math.cos(a) * 1.18, bell() * .8, Math.sin(a) * 1.18), '#5a5464']; })
    ]), hullMaterial('#9fd0ff', .03, 9)));
  },
  // The ship seen from the side is a crescent: two ivory arms with beaks (+x is its open side), a ring engine behind the waist (-x),
  // a long forked prong on either side, and decks in a cage between the arms. A tear in space cuts it at x = CUT:
  // what lies beyond, the beaks and the ends of the prongs, is only a ghost in the Void.
  zariman: g => {
    const CUT = .66, V3 = (x, y, z) => new T.Vector3(x, y, z), curve = points => new T.CatmullRomCurve3(points.map(q => V3(...q)), false, 'centripetal');
    // A surface over a grid of points: at(i, j) for i = 0..rows and j = 0..cols, closed when the last column repeats the first.
    const sheet = (rows, cols, at, closed = true) => {
      const spot = [], uv = [], face = [], w = cols + 1;
      for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { const q = at(i / rows, j / cols); spot.push(q.x, q.y, q.z); uv.push(i / rows, j / cols); if (i && j) { const b = i * w + j, a = b - w; face.push(a - 1, a, b - 1, a, b, b - 1); } }
      const s = new T.BufferGeometry(); s.setAttribute('position', new T.Float32BufferAttribute(spot, 3)); s.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); s.setIndex(face); s.computeVertexNormals();
      if (closed) for (let i = 0, n = s.attributes.normal; i <= rows; i++) { const a = i * w, b = a + cols, m = V3().fromBufferAttribute(n, a).add(V3().fromBufferAttribute(n, b)).normalize(); n.setXYZ(a, m.x, m.y, m.z); n.setXYZ(b, m.x, m.y, m.z); }
      return s;
    };
    const mirror = shape => { // the same shape upside down
      const m = shape.index ? shape.clone().toNonIndexed() : shape.clone();
      for (const name of Object.keys(m.attributes)) { const a = m.attributes[name], n = a.itemSize; for (let i = 0; i < a.count; i += 3) for (let k = 0; k < n; k++) { const x = a.array[i * n + k]; a.array[i * n + k] = a.array[(i + 1) * n + k]; a.array[(i + 1) * n + k] = x; } }
      return m.scale(1, -1, 1);
    };
    const power = (x, e) => Math.sign(x) * Math.abs(x) ** e;

    // The upper arm, from the waist to the tip of the beak: outer edge, inner edge, half its thickness.
    const ARM = [
      [-.8, .185, -.12, .07, .24], [-.73, .33, -.145, .2, .262], [-.57, .54, -.12, .36, .255], [-.37, .74, -.03, .52, .235], [-.14, .915, .12, .655, .2], [.08, 1.03, .29, .745, .165],
      [.24, 1.11, .45, .8, .14], [.4, 1.165, .515, .925, .128], [.57, 1.135, .6, .995, .1], [.82, 1.06, .83, .975, .06], [1.12, .945, 1.12, .935, .004]
    ];
    const outer = curve(ARM.map(a => [a[0], a[1], 0])), inner = curve(ARM.map(a => [a[2], a[3], 0])), thick = curve(ARM.map((a, i) => [i, a[4], 0]));
    const armAt = (s, a, out = 0) => {
      const o = outer.getPoint(s), n = inner.getPoint(s), c = Math.cos(a * TAU), d = Math.sin(a * TAU), e = c > 0 ? .9 : .5;
      const mid = o.clone().add(n).multiplyScalar(.5), half = o.clone().sub(n).multiplyScalar(.5);
      return mid.addScaledVector(half, power(c, e) * (1 + out / half.length())).add(V3(0, 0, power(d, c > 0 ? .8 : .62) * (thick.getPoint(s).y + out)));
    };
    const arm = sheet(84, 40, (s, a) => armAt(s, a)).toNonIndexed(), arms = new T.BufferGeometry(), under = mirror(arm);
    for (const name of ['position', 'normal', 'uv']) arms.setAttribute(name, new T.Float32BufferAttribute([...arm.attributes[name].array, ...under.attributes[name].array], arm.attributes[name].itemSize));

    const ivory = '#cfc8bb', grey = '#77706a', gold = '#94712c', bright = '#b8924a', bronze = '#5f431c', iron = '#2a2628', black = '#0c0b0e', deck = '#8c7263', teal = '#35e6e0';
    const tube = (points, r, steps = 24, sides = 5) => new T.TubeGeometry(curve(points), steps, r, sides);
    // A bar with an oval section that changes along the way: points are [x, y, z, half height, half width].
    const bar = (stops, steps = 40, sides = 10) => { const way = curve(stops), size = curve(stops.map(q => [q[3], q[4], 0])); return sheet(steps, sides, (s, a) => { const c = way.getPoint(s), k = size.getPoint(s); return c.add(V3(0, power(Math.cos(a * TAU), .6) * Math.max(.001, k.x), power(Math.sin(a * TAU), .6) * Math.max(.001, k.y))); }); };
    const disc = (r, h, x, y, z, side) => new T.CylinderGeometry(r, r * 1.08, h, 28).rotateX(side * Math.PI / 2).translate(x, y, z);
    const around = (r, thickness, x, y, z) => new T.TorusGeometry(r, thickness, 6, 32).translate(x, y, z);

    const upper = [ // what comes in pairs, above and below the waist
      // The mouth of the arm over the engine: a gold lip and a dark hollow.
      [new T.TubeGeometry(new T.CatmullRomCurve3(scatter(24, i => armAt(.004, i / 24, .004)), true), 60, .017, 6, true), bright],
      [sheet(3, 24, (s, a) => armAt(.03 * Math.min(1, s * 2), a, -.02 - .5 * s * s).lerp(V3(-.42, .22, 0), s ** 2)), iron],
      // The gold jaw below the joint.
      ...[1, -1].map(k => [bar([[-.01, .4, .13 * k, .004, .01], [.1, .555, .165 * k, .03, .022], [.26, .655, .165 * k, .036, .028], [.42, .69, .12 * k, .022, .028], [.47, .7, .03 * k, .016, .02]], 26, 8), bronze]),
      ...[1, -1].map(k => [tube([[0, .405, .15 * k], [.1, .59, .188 * k], [.26, .69, .188 * k], [.43, .712, .135 * k], [.49, .715, 0]], .0085), bright]),
      [bar([[.2, .62, 0, .03, .1], [.34, .67, 0, .04, .12], [.46, .7, 0, .02, .09]], 10, 12), iron],
      // Joints with lights on both sides.
      ...[1, -1].flatMap(k => [[disc(.08, .03, .315, .755, .178 * k, k), black], [around(.078, .009, .315, .755, .192 * k), gold], [around(.053, .0075, .315, .755, .195 * k), teal, 1], [disc(.022, .02, .315, .755, .19 * k, k), bronze],
        [disc(.045, .024, .545, .985, .104 * k, k), black], [around(.043, .007, .545, .985, .116 * k), bronze], [around(.021, .005, .545, .985, .118 * k), teal, 1]]),
      // The dark lower half of the beak.
      [bar([[.52, .925, 0, .035, .07], [.66, .945, 0, .024, .052], [.86, .945, 0, .012, .03], [1.02, .945, 0, .003, .008]], 18, 8), iron],
      // Struts from the ring to the arm.
      [bar([[-.76, .19, 0, .012, .035], [-.775, .23, 0, .03, .02], [-.72, .27, 0, .02, .03]], 8, 8), gold]
    ];
    // The decks: stacked plates in the hollow of the crescent, on a column.
    const hollow = y => { const t = Math.min(1, Math.abs(y) / .68); return -.13 + .3 * t ** 1.7; }; // where the arms begin at this height
    const decks = scatter(17, i => i).flatMap(i => { const y = -.6 + i * .075, x0 = hollow(y) + .02, x1 = .3 - .06 * (i % 3), r = Math.max(.05, (x1 - x0) / 2), wide = .115 + .014 * (i % 3), plate = (top, low, h, dy) => new T.CylinderGeometry(top, low, h, 22).scale(r, 1, wide).translate((x0 + x1) / 2, y + dy, 0);
      return [[plate(1, .82, .018 + .009 * (i % 2), 0), i % 3 ? deck : '#a68a78'], [plate(.8, .8, .006, -.017), '#d8a860', .75]]; }); // each with lit windows below its edge
    const front = y => .385 - .1 * (y / .66) ** 4;
    const cage = [
      ...[1, -1].flatMap(k => [[tube(scatter(9, i => { const y = -.66 + i * .165; return [front(y), y, .075 * k]; }), .0075), iron], [tube(scatter(9, i => { const y = -.64 + i * .16; return [front(y) - .13, y, .15 * k]; }), .0075), iron],
        [tube([[-.1, .3, .16 * k], [.02, .46, .165 * k], [.2, .53, .14 * k], [front(.55), .55, .075 * k]], .007), iron], [tube([[-.1, -.3, .16 * k], [.02, -.46, .165 * k], [.2, -.53, .14 * k], [front(.55), -.55, .075 * k]], .007), iron]]),
      ...[-.5, -.33, -.3, -.12, .12, .3, .33, .5].map(y => [tube([[hollow(y) - .02, y, .15], [.14, y, .172], [.27, y + .012, .15], [front(y) + .008, y + .012, .075], [front(y) + .014, y + .012, 0], [front(y) + .008, y + .012, -.075], [.27, y + .012, -.15], [.14, y, -.172], [hollow(y) - .02, y, -.15]], .0085, 36), iron]),
      [new T.CylinderGeometry(.045, .045, 1.24, 12).translate(.1, 0, 0), '#3a302e']
    ];
    // The prongs: two rails each, wide at the medallion, with a hooked end.
    const prongs = [1, -1].flatMap(k => {
      const rail = u => [[-.7, .036 * u, .245 * k, .018, .02], [-.5, .046 * u, .285 * k, .024, .026], [-.3, .07 * u, .31 * k, .046, .032], [-.12, .08 * u, .322 * k, .054, .034], [.08, .058 * u, .318 * k, .04, .03], [.3, .034 * u, .31 * k, .024, .026], [.78, .03 * u, .3 * k, .021, .022], [.85, .03 * u + .022, .298 * k, .018, .02], [1, .03 * u + .026, .295 * k, .015, .018]];
      const edge = u => rail(u).map(q => [q[0], q[1] + u * (q[3] + .002), q[2] + .01 * k]);
      return [
        [bar(rail(1), 60), grey], [bar(rail(-1), 60), grey], [tube(edge(1), .0095, 60), bright], [tube(edge(-1), .0095, 60), gold],
        [bar([[.83, .054, .299 * k, .02, .022], [1.005, .058, .295 * k, .017, .02]], 6, 8), gold], [bar([[.83, -.006, .299 * k, .02, .022], [1.005, -.002, .295 * k, .017, .02]], 6, 8), gold],
        [bar([[-.66, 0, .25 * k, .02, .01], [-.2, 0, .312 * k, .05, .014], [.1, 0, .312 * k, .03, .014], [.8, .01, .296 * k, .014, .01]], 30, 8), black],
        [disc(.078, .03, -.13, 0, .345 * k, k), black], [around(.074, .009, -.13, 0, .358 * k), bronze], [around(.045, .006, -.13, 0, .364 * k), gold], [new T.IcosahedronGeometry(.027, 1).translate(-.13, 0, .37 * k), teal, 1],
        ...scatter(4, i => { const a = i * TAU / 4 + .5; return [new T.ConeGeometry(.02, .075, 5).scale(1, 1, .6).translate(0, .078, 0).rotateZ(a).translate(-.13, 0, .372 * k), i % 2 ? teal : ivory, i % 2 ? .85 : 0]; }),
        // Braces to the waist.
        ...[1, -1].map(u => [bar([[-.44, .11 * u, .13 * k, .03, .03], [-.4, .09 * u, .24 * k, .026, .02], [-.28, .06 * u, .29 * k, .03, .012]], 10, 8), '#4a4444'])
      ];
    });
    // The engine at the waist, open to -x.
    const turned = shape => shape.rotateY(-Math.PI / 2); // from facing +z to facing -x
    const hoop = (r, thickness, x) => turned(new T.TorusGeometry(r, thickness, 8, 56)).translate(x, 0, 0), drum = (r1, r2, x1, x2) => turned(new T.CylinderGeometry(r1, r2, x2 - x1, 40, 1, true).rotateX(Math.PI / 2)).translate((x1 + x2) / 2, 0, 0); // r1 at x1, the open end
    const engine = [
      [drum(.17, .175, -.72, -.5), '#4a4244'], [drum(.14, .1, -.71, -.4), black], [turned(new T.RingGeometry(.138, .172, 40)).translate(-.72, 0, 0), iron], [turned(new T.CircleGeometry(.11, 32)).translate(-.42, 0, 0), black],
      [hoop(.085, .012, -.5), teal, 1], [hoop(.035, .008, -.46), teal, 1], [hoop(.178, .012, -.66), bronze], [hoop(.18, .01, -.58), iron],
      [hoop(.197, .014, -.83), bright], [hoop(.197, .012, -.92), bright], [hoop(.178, .006, -.875), gold],
      ...scatter(4, i => [bar([[-.68, 0, 0, .012, .02], [-.93, 0, 0, .008, .014]], 4, 6).translate(0, .192, 0).rotateX(i * TAU / 4 + .78), gold]),
      ...scatter(20, i => [new T.BoxGeometry(.1, .012, .012).translate(-.6, .182, 0).rotateX(i * TAU / 20), iron]),
      // The long masts that point backwards.
      ...scatter(6, i => { const a = [.5, 1.57, 2.64, 3.64, 4.71, 5.78][i], long = i % 3 === 1 ? .36 : .46, y = Math.cos(a) * .225, z = Math.sin(a) * .225; return [join([[new T.CylinderGeometry(.003, .0065, long, 5).rotateZ(Math.PI / 2).translate(-.74 - long / 2, y, z), '#fff'], [new T.CylinderGeometry(.011, .011, .035, 6).rotateZ(Math.PI / 2).translate(-.8, y, z), '#fff'], [new T.CylinderGeometry(.008, .008, .03, 6).rotateZ(Math.PI / 2).translate(-.62 - long, y, z), '#fff']]), '#8a8078']; }),
      // The dark core of the waist.
      [new T.SphereGeometry(1, 28, 18).scale(.24, .2, .15).translate(-.15, 0, 0), iron], ...[1, -1].map(u => [new T.CylinderGeometry(.13, .13, .12, 20).translate(-.5, .2 * u, 0), '#3a3436'])
    ];
    const fittings = join([...upper, ...upper.map(([shape, ...rest]) => [mirror(shape), ...rest]), ...decks, ...cage, ...prongs, ...engine]);

    const uniforms = {time}, cut = CUT.toFixed(2);
    // Both parts: how near the tear is, and the ship's colours. The first runs ragged, so the edge looks burnt.
    const EDGE = `float edgeOf(vec3 p,float t){return ${cut}-p.x+.06*p.y*p.y+.16*(fbm(vec3(p.yz*4.5,t*.12))-.5);}`;
    const SKIN = `
      varying vec2 at;
      float line(float x,float w,float f){return smoothstep(w+f,max(0.,w-f),abs(fract(x+.5)-.5))*smoothstep(.55,.2,f);}
      float band(float x,float w,float f){return smoothstep(w+f,max(0.,w-f),abs(x));}
      // at.x runs along the arm. d is 0 on its back and 1 on its inner edge. k is how deep the plating is cut.
      vec3 skin(out float k,out float gold){
        float s=at.x,d=1.-abs(at.y*2.-1.),fs=fwidth(s),fd=fwidth(d);d=min(d,1.);
        float seam=.34-.1*smoothstep(.1,0.,s)+.05*sin(s*7.),flank=smoothstep(seam-.004,seam+.004,d);
        gold=max(band(d-seam,.016,fd),band(d-seam*.52+.1*smoothstep(.35,.6,s),.008,fd)*step(s,.7));
        gold=max(gold,max(smoothstep(.05,.035,s),band(d-.8,.018,fd)*step(s,.68)));gold=max(gold,band(s-.63-.05*d,.008,fs)*step(d,.7));
        vec2 big=vec2(s*17.,d*7.),small=vec2(s*80.,d*26.);
        k=.45*max(line(s*6.,.008,fs*6.),max(line(big.x,.014,fs*17.)*step(.72,h(vec3(floor(big.x+.5),floor(big.y),1.)))*step(.13,d),band(d-.13-.05*s,.004,fd)));
        float tiles=max(line(small.x,.07,fs*80.)*step(.4,h(vec3(floor(small.x+.5),floor(small.y),3.))),line(small.y,.07,fd*26.)*step(.4,h(vec3(floor(small.x),floor(small.y+.5),4.))));
        k=max(k,tiles*flank*.34)*(1.-gold);
        vec3 c=mix(vec3(.93,.9,.86),vec3(.47,.44,.42),flank);c*=.94+.12*h(vec3(floor(small.x*.5),floor(small.y*.5),6.))*flank;
        c=mix(c,vec3(.2,.15,.11),smoothstep(.84,.9,d));return mix(c,vec3(.66,.49,.2),gold);
      }`;
    const paintShip = (geometry, plated) => new T.Mesh(geometry, new T.ShaderMaterial({
      uniforms, side: T.DoubleSide,
      vertexShader: (plated ? '' : 'attribute vec3 color;attribute float own;') + `varying vec3 local,n0,nW,world,tint;varying vec2 at;varying float glow;void main(){local=position;n0=normal;nW=mat3(modelMatrix)*normal;${plated ? 'at=uv;tint=vec3(1.);glow=0.;' : 'at=vec2(0.);tint=color;glow=own;'}vec4 w=modelMatrix*vec4(position,1.);world=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: NOISE + LIGHT + EDGE + SKIN + `
        uniform float time;varying vec3 local,n0,nW,world,tint;varying float glow;
        void main(){
          float gap=edgeOf(local,time),side=gl_FrontFacing?1.:-1.,k=0.,gold=0.;
          vec3 N=normalize(nW)*side,n1=normalize(n0)*side,V=normalize(cameraPosition-world),c=tint;
          float rough=fbm(local*11.)*.6+fbm(local*37.)*.4;
          ${plated ? 'c=skin(k,gold);' : 'gold=smoothstep(.12,.3,tint.r-tint.b);'}
          vec3 dx=dFdx(world),dy=dFdy(world);float deep=rough*.006-k*.007,bx=dFdx(deep),by=dFdy(deep),det=dot(dx,cross(dy,N));
          vec3 bend=sign(det)*(bx*cross(dy,N)+by*cross(N,dx));N=normalize(abs(det)*N-bend);
          vec3 L=toSun(world);float day=smoothstep(-.4,1.,dot(N,L)),fill=max(0.,dot(N,normalize(V+vec3(0.,.7,0.)))),edge=pow(max(0.,1.-abs(dot(N,V))),3.);
          float shine=pow(max(0.,dot(N,normalize(V+vec3(0.,.9,.0)))),mix(14.,34.,gold))*mix(.12,.75,gold)+pow(max(0.,dot(N,normalize(L+V))),24.)*mix(.15,.6,gold);
          vec3 col=c*(.72+.5*rough)*(vec3(.12,.14,.17)+vec3(.68,.66,.64)*fill*fill+vec3(.55,.48,.38)*day)*(1.-.6*k)+mix(vec3(.8,.85,.85),c*1.7,gold)*shine*(.4+.9*rough);
          // The tear lights what faces it.
          vec3 to=vec3(${cut}+.12,local.y*.8,0.)-local;float lit=max(0.,dot(n1,normalize(to))*.75+.25)/(1.+5.*dot(to,to));
          col+=(vec3(.12,.62,.6)*lit*(.3+c)+vec3(.05,.3,.31)*edge)*(.88+.12*sin(time*1.3+local.y*3.));
          col=mix(col,tint*(1.1+.2*sin(time*2.)),glow);
          col+=vec3(.75,1.,.98)*exp(-max(0.,gap)*34.)+vec3(.05,.7,.68)*exp(-max(0.,gap)*9.)*.5;
          if(gap<0.)discard; // last, because the lines above compare neighbouring pixels
          gl_FragColor=vec4(col,1.);
        }`
    }));
    const ship = [[arms, true], [fittings, false]];
    for (const [shape, plated] of ship) g.add(paintShip(shape, plated));
    // The part beyond the tear: pale, see-through and full of slow light.
    for (const shape of [arms, join(prongs)]) { // nothing else reaches that far
      const ghost = new T.Mesh(shape, new T.ShaderMaterial({
        uniforms, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
        vertexShader: 'varying vec3 local,n3,v3;void main(){local=position;vec4 m=modelViewMatrix*vec4(position,1.);n3=normalMatrix*normal;v3=-m.xyz;gl_Position=projectionMatrix*m;}',
        fragmentShader: NOISE + EDGE + `uniform float time;varying vec3 local,n3,v3;void main(){
          float past=-edgeOf(local,time);if(past<0.)discard;
          vec3 n1=normalize(n3);float edge=pow(max(0.,1.-abs(dot(n1,normalize(v3)))),2.),z=fbm(local*5.+vec3(-time*.12,0.,0.));
          gl_FragColor=vec4(vec3(.13,.62,.62)*(edge*1.1+.22+.4*max(0.,n1.y)+.4*z*z)*smoothstep(.95,.1,past)+vec3(.4,.8,.78)*exp(-past*24.)*.35,1.);}`
      }));
      ghost.renderOrder = 1; g.add(ghost);
    }
    // The tear itself: a standing column of light that boils at its edges, across the ship. Seen edge-on a sheet would be a hard line, so it fades then.
    const tear = new T.Mesh(new T.PlaneGeometry(2, 3.6).rotateY(Math.PI / 2).translate(CUT, 0, 0), new T.ShaderMaterial({
      uniforms, side: T.DoubleSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: 'varying vec2 p;varying vec3 n3,v3;void main(){p=position.zy;vec3 q=position;q.x+=.06*q.y*q.y;vec4 m=modelViewMatrix*vec4(q,1.);n3=normalMatrix*normal;v3=-m.xyz;gl_Position=projectionMatrix*m;}',
      fragmentShader: NOISE + `uniform float time;varying vec2 p;varying vec3 n3,v3;void main(){
        float bend=fbm(vec3(p.y*1.7,time*.07,3.))-.5,x=p.x-.3*bend;
        float smoke=fbm(vec3(p.x*3.4,p.y*2.3-time*.1,time*.08)),puff=fbm(vec3(p.x*7.+smoke*2.5,p.y*5.-time*.16,time*.13));
        float d=x/(.7+.8*smoothstep(-.12,.16,bend))+(puff-.5)*.3+(smoke-.5)*.28;
        float core=exp(-pow(d/.15,2.)),cloud=exp(-pow(d/.4,2.))*smoothstep(.3,.72,smoke*.55+puff*.5);
        vec3 z=vec3(p*2.7,time*.07);float bolt=pow(1.-abs(2.*fbm(z+smoke*2.2)-1.),22.);
        vec3 col=vec3(.62,.9,.9)*core*(.25+.95*smoothstep(.28,.7,puff))+vec3(.3,.66,.65)*cloud*.7+vec3(.3,.15,.07)*(core+cloud)*smoothstep(.48,.66,smoke)+vec3(.02,.3,.3)*exp(-abs(d)*3.6)*smoke+vec3(.2,.8,.78)*bolt*exp(-d*d*2.2)*.7;
        float ends=smoothstep(1.8,1.,abs(p.y)+.5*(smoke-.5)),sides=smoothstep(.98,.5,abs(p.x)),facing=smoothstep(.04,.45,abs(dot(normalize(n3),normalize(v3))));
        gl_FragColor=vec4(col*ends*sides*smoothstep(1.79,1.55,abs(p.y))*facing,1.);}`
    }));
    tear.renderOrder = 2; g.add(tear);
    // Threads of the Void all round, and the tear itself when it is seen from the side.
    const threads = card(2.4, 2.2, `
      vec3 z=vec3(p*2.4,time*.06);float w=fbm(z*1.2),v1=fbm(z*1.1+w*1.9),v2=fbm(z*2.6+w*2.6+5.),fade=smoothstep(1.,.25,length(p));
      float veil=smoothstep(.36,.66,w);
      col=(vec3(.14,.74,.7)*(pow(1.-abs(2.*v1-1.),30.)*.8+pow(1.-abs(2.*v2-1.),34.)*.45)*(.35+veil)+vec3(.01,.1,.105)*veil)*fade;
      float side=smoothstep(.72,1.,length(ax.xy)),y=p.y*2.2,q=p.x-(${cut}+.06*y*y)*ax.x/2.4+(v1-.5)*.13+(v2-.5)*.06;
      col+=(vec3(.7,.95,.94)*exp(-pow(q/(.018+.06*v2),2.))*(.4+v2)+vec3(.05,.42,.42)*exp(-abs(q)*11.)*v1)*side*smoothstep(.86,.25,abs(p.y)+.3*(w-.5));`);
    // They hang behind the middle of the ship, so that they do not veil it.
    threads.material.vertexShader = threads.material.vertexShader.replace(/}$/, 'm.z-=.45*length(modelMatrix[0].xyz);vec4 far=projectionMatrix*m;gl_Position.z=far.z/far.w*gl_Position.w;}');
    g.add(threads);
  },
  // A flat streak of light with threads of lightning round it.
  void: g => g.add(card(11, 4, `
      float r=length(p*vec2(1.,2.2)),line=exp(-abs(p.y)*70.)*exp(-abs(p.x)*4.5),haze=exp(-pow(p.y*6.5,2.))*exp(-pow(p.x*2.3,2.));
      // Two torn ribbons: one curls up on the left, one sweeps low to the right.
      vec2 k=p*vec2(2.75,1.);float wob=fbm(vec3(k*3.,time*.08))-.5,thin=fbm(vec3(k*9.,time*.1))-.5,glow=0.;
      float up=length(k-vec2(-.1,.45))-.42+wob*.16,low=length((k-vec2(.35,-.3))*vec2(.42,1.))-.24+wob*.14;
      for(int i=0;i<3;i++){float o=(float(i)-1.)*.03+thin*.1*float(i);
        glow+=exp(-abs(up+o)*70.)*smoothstep(.05,-.25,k.x)*smoothstep(.95,.6,p.y)+exp(-abs(low+o)*80.)*smoothstep(-.1,-.34,k.y+.0)*smoothstep(1.5,.7,k.x);}
      col=vec3(.88,.88,1.)*line*1.3+vec3(.34,.36,.8)*haze*.8+vec3(.5,.72,.76)*glow*.5+vec3(.95,.95,1.)*exp(-dot(p*vec2(6.,40.),p*vec2(6.,40.)));`)),
  // The clan's ship upright in a bubble, in a patch of olive cloud.
  dojo: g => {
    const pod = (w, h, d, x, y, z, turn) => new T.SphereGeometry(1, 16, 14).scale(w, h, d).rotateZ(turn).translate(x, y, z);
    g.add(glow([[0, '#6a641c70'], [.5, '#4a481638'], [1, '#0000']], 5.6, 5.6), bubble(1.7, '#b9c98a', .02, .4));
    // Side wings bow out from the shoulders and close again near the tail.
    const wing = (k, out, thick, top, low, z) => { const t = new T.TubeGeometry(new T.CatmullRomCurve3([[.2, top, 0], [out, top - .32, z], [out * .97, top - .8, z], [.17, low, 0]].map(([x, y, d]) => new T.Vector3(x * k, y, d))), 24, thick, 8); return t; };
    const ship = new T.Mesh(join([
      [new T.ConeGeometry(.1, 1.35, 10).rotateX(Math.PI).translate(0, -.62, .02), '#7d6440'], [pod(.23, .46, .2, 0, .38, .02, 0), '#6b5537'], [pod(.17, .3, .14, 0, .3, .1, 0), '#4c3c28'], [new T.CylinderGeometry(.09, .19, .38, 10).translate(0, .86, 0), '#6b5537'], [pod(.092, .1, .12, 0, 1.06, .03, 0), '#8a6e46'],
      ...[1, -1].flatMap(k => [[wing(k, .42, .085, .62, -.75, 0), '#7d6440'], [wing(k, .33, .05, .5, -.62, .1), '#57452e'], [box(.03, .4, .05, .37 * k, .62, 0, -.12 * k), '#6b5537'],
        [box(.02, .13, .02, .075 * k, .5, .225, .14 * k), '#58e0ff', 1], [box(.05, .02, .02, .05 * k, .02, .2), '#58e0ff', 1], [box(.03, .025, .02, .045 * k, 1.1, .14), '#8af0ff', 1], [box(.014, .2, .02, .4 * k, .2, .09), '#58e0ff', 1]]),
      [box(.025, .04, .02, 0, .36, .235), '#58e0ff', 1], ...scatter(6, i => [box(.3 - i * .02, .012, .02, 0, .56 - i * .07, .2 - Math.abs(i - 2.5) * .012), '#3c3020'])
    ]), hullMaterial('#58b8ff', .02, 15));
    ship.scale.setScalar(1.25); g.add(ship);
  },
  // A rusted Grineer tower among the rocks it is chained to, with red eyes.
  kuva: g => {
    const spire = new T.CylinderGeometry(.2, .06, 1.35, 10, 5).translate(0, -.32, 0), head = new T.SphereGeometry(.46, 20, 12).scale(1, .55, .8).translate(0, .52, 0);
    const chain = (side, y) => new T.TubeGeometry(new T.CatmullRomCurve3([[.3, y, .1], [.62, y + .16, .16], [.9, y - .06, .1], [1.25, y + .02, 0]].map(([a, b, c]) => new T.Vector3(a * side, b, c))), 28, .045, 6);
    g.add(new T.Mesh(join([
      [spire, '#4e3a30'], [head, '#5a4034'], [chain(1, .1), '#3a2c26'], [chain(-1, .62), '#3a2c26'],
      ...[-.16, -.06, .06, .16].map((x, i) => [box(.05, 1.2 - Math.abs(x) * 2, .1, x * 1.3, -.3, .13, x * .35), i % 2 ? '#6a4c3c' : '#44322a']),
      [box(.9, .08, .5, 0, .34, 0), '#3e2e28'], [box(.14, .5, .14, .2, .95, 0), '#4e3a30'], [box(.1, .36, .1, -.24, .88, 0), '#44322a'], ...scatter(5, i => [box(.05, .5, .05, -.1 - i * .07, -1.02 + i * .05, .1, -.5 - i * .1), '#4a362c']),
      ...[[-.2, .5, .37], [.07, .42, .38], [.27, .3, .28], [.04, -.5, .16], [.05, -.62, .15]].map(([x, y, z]) => [new T.SphereGeometry(.035, 8, 6).translate(x, y, z), '#ff3a1e', 1]),
      ...scatter(26, i => { const a = i * 2.4 + rnd(), r = .55 + .65 * rnd(); return [stone(.07 + .16 * rnd() ** 1.5, Math.cos(a) * r, Math.sin(a) * r, bell() * .5), ['#4a372c', '#3c2d26', '#5a4336'][i % 3]]; })
    ]), hullMaterial('#ff6a30', .05, 11)), glow([[0, '#8a201430'], [.6, '#4a0c0c14'], [1, '#0000']], 2.6, 2.6));
  },
  // Burning tendrils that stream away from the infested moon.
  deimos: g => {
    const parts = [], push = (thick, long, from, up, side, wild) => {
      const pts = Array.from({length: 7}, (_, j) => { const t = j / 6; return new T.Vector3(from + t * long, up * (1 - t * .25) + bell() * wild * t, side + bell() * wild * t); });
      const tube = new T.TubeGeometry(new T.CatmullRomCurve3(pts), 28, thick, 6), at = tube.attributes.position, axis = new T.CatmullRomCurve3(pts), c = new T.Vector3();
      for (let i = 0; i < at.count; i++) { const t = Math.floor(i / 7) / 28; axis.getPointAt(t, c); const k = 1 - .8 * t; at.setXYZ(i, c.x + (at.getX(i) - c.x) * k, c.y + (at.getY(i) - c.y) * k, c.z + (at.getZ(i) - c.z) * k); }
      parts.push([tube, '#fff', long]);
    };
    for (let i = 0; i < 9; i++) push(.07 - i * .003, 1.7 + rnd() * .7, 0, Math.sin(i * 2.4) * .75, Math.cos(i * 2.4) * .45, .3); // arms with burning ends
    for (let i = 0; i < 22; i++) push(.018, 1 + rnd() * 1.1, -.5 + rnd() * .5, Math.sin(i * 1.7) * .95, Math.cos(i * 1.7) * .6, .5); // threads
    const shape = join(parts.map(([t]) => [t, '#fff'])), at = shape.attributes.position, tint = [];
    for (let i = 0; i < at.count; i++) { const k = Math.min(1, Math.max(0, at.getX(i) / 2.1)); tint.push(.2 + .8 * k ** 1.3, .02 + .3 * k ** 3, .02 + .14 * k ** 3); }
    shape.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
    g.add(new T.Mesh(shape, new T.MeshBasicMaterial({vertexColors: true})), glow([[0, '#c0201040'], [.5, '#80100816'], [1, '#0000']], 4.6, 3.6));
  },
  // A world blown to splinters round a cold light.
  eris: g => {
    const count = 420, bits = new T.InstancedMesh(stone(1, 0, 0, 0), manyMaterial('#6e6878', '#4fe0dc', .02, 2), count), o = new T.Object3D();
    for (let i = 0; i < count; i++) {
      const a = rnd() * TAU, y = bell() * .75, r = (.7 + rnd() ** 2 * .95) * Math.sqrt(1 - y * y * .6);
      o.position.set(Math.cos(a) * r * 1.15, y * 1.05, Math.sin(a) * r); o.rotation.set(rnd() * TAU, rnd() * TAU, 0); o.scale.setScalar(.014 + .075 * rnd() ** 3); o.updateMatrix();
      bits.setMatrixAt(i, o.matrix);
    }
    bits.name = 'spin'; bits.frustumCulled = false;
    g.add(bits, glow([[0, '#a8e4f0b0'], [.12, '#4aa0b880'], [.45, '#1c506034'], [1, '#0000']], 2.6, 2.6));
  }
};
const ball = new T.SphereGeometry(1, 64, 44);
const planets = P.map(([name, x, z, size, look, dark, mid, light, o = {}], i) => {
  const r = size * 1.2;
  const body = new T.Mesh(ball, new T.ShaderMaterial({...surface, uniforms: {
    map: {value: look === NONE ? null : plain(mid)}, step: {value: new T.Vector2()}, kind: {value: look}, dark: {value: new T.Color(dark)}, bump: {value: o.bump || 0},
    air: {value: new T.Color(o.air || '#1c2226')}, embers: {value: new T.Color(o.embers || '#000')}, seed: {value: i * 5.3}, shine: {value: o.shine || 0}, lump: {value: o.lump || 0}, time
  }}));
  // The group holds place and size, and leans so that poles point up the screen, as in the game. The pole tilts inside it, and the body spins on the pole.
  const group = new T.Group(), pole = new T.Group(); group.rotation.order = 'YXZ';
  body.visible = look !== NONE; pole.quaternion.copy(toward(o.axis || [.2, 1, 0])); pole.add(body); group.add(pole); group.scale.setScalar(r); scene.add(group);
  const planet = {name, group, body, r, painter: look === NONE ? null : painter({dark: new T.Color(dark), mid: new T.Color(mid), light: new T.Color(light), seed: i * 5.3, kind: look}), reach: o.reach || 1 + (o.lump || 0) * .2, orbit: Math.hypot(x, z), angle: Math.atan2(z, x), shift: 0, side: 0, wide: 90, heading: o.heading || 0};
  planet.speed = .05 / Math.sqrt(planet.orbit);
  if (o.ring) {
    const ring = new T.Mesh(new T.RingGeometry(o.ring[0], o.ring[1], 128), ringMaterial(o.ring, i)), lean = new T.Group(), axis = new T.Vector3(...o.ring[4]).normalize();
    ring.rotation.x = -Math.PI / 2; lean.quaternion.copy(toward(o.ring[4])); lean.add(ring); group.add(lean);
    ring.material.uniforms.radius.value = r;
    planet.ring = {outer: o.ring[1], center: ring.material.uniforms.center.value, own: axis, axis: axis.clone()};
  }
  if (o.halo) { // a thin shell of air, seen past the edge
    const shell = new T.Mesh(ball, new T.ShaderMaterial({side: T.BackSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: {color: {value: new T.Color(o.halo)}},
      vertexShader: 'varying vec3 n3,v3;void main(){vec4 m=modelViewMatrix*vec4(position,1.);n3=normalMatrix*normal;v3=-m.xyz;gl_Position=projectionMatrix*m;}',
      fragmentShader: 'uniform vec3 color;varying vec3 n3,v3;void main(){float f=max(0.,-dot(normalize(n3),normalize(v3)));gl_FragColor=vec4(color*pow(min(1.,f*2.6),2.2)*.75,1.);}'}));
    shell.scale.setScalar(1.055); group.add(shell);
  }
  if (o.model) { planet.stay = new T.Group(); group.add(planet.stay); MODELS[o.model](planet.stay); }
  planet.spin = group.getObjectByName('spin');
  planet.tag = document.createElement('span');
  planet.tag.textContent = name; tags.append(planet.tag);
  return planet;
});
// ---------- Relays ----------

const tower = () => [
  [new T.CylinderGeometry(.09, .12, .95, 10).translate(0, .3, 0), '#1c2230'], [new T.ConeGeometry(.09, .2, 10).translate(0, .87, 0), '#2a3040'], [new T.CylinderGeometry(.38, .34, .05, 24).translate(0, -.2, 0), '#232836'], [new T.ConeGeometry(.12, .62, 8).rotateX(Math.PI).translate(0, -.54, 0), '#2c2620'],
  ...[1, -1].flatMap(k => [
    [box(.025, .85, .025, .25 * k, .24, 0), '#1c2230'], [box(.09, .26, .09, .32 * k, .74, 0, -.6 * k), '#262c3c'], [box(.05, .5, .06, .24 * k, -.45, 0, .75 * k), '#2c2620'], [new T.SphereGeometry(.05, 8, 6).translate(.42 * k, -.62, 0), '#3a342c'],
    [box(.03, .09, .02, .055 * k, .62, .085), '#4aa8ff', 1], [box(.035, .03, .02, .055 * k, .47, .095), '#4aa8ff', 1], [box(.035, .03, .02, .055 * k, .41, .095), '#4aa8ff', 1], [box(.03, .03, .03, .42 * k, -.62, .045), '#4aa8ff', 1]
  ]),
  ...scatter(9, i => { const a = (i / 8 - .5) * 2.4; return [box(.025, .015, .025, Math.sin(a) * .37, -.2, Math.cos(a) * .37), '#4aa8ff', 1]; })
];
const wreck = () => { // three pieces that drift apart in rust
  const parts = tower(), piece = (g, turn, x, y) => g.rotateZ(turn).translate(x, y, 0);
  return [...parts.map(([g, c, own]) => { g.computeBoundingBox(); const y = (g.boundingBox.min.y + g.boundingBox.max.y) / 2; return [y > .5 ? piece(g, .5, .2, .2) : y > -.25 ? piece(g, 1.4, .16, 0) : piece(g, -.35, -.22, -.25), c, own ? .35 : 0]; }),
    ...scatter(26, () => [stone(.02 + .035 * rnd(), bell() * 1.1, bell() * 1.2, bell() * .6), '#7a3a20'])];
};
const relays = RELAYS.map(([host, name, at, broken]) => {
  const planet = planets.find(p => p.name === host), node = new T.Mesh(join(broken ? wreck() : tower()), hullMaterial('#4aa8ff', broken ? .01 : .05, 17));
  node.position.set(...at); node.scale.setScalar((.13 + .06 / planet.r) * (host === 'Eris Mortem' ? 1.4 : 1)); planet.group.add(node);
  const tag = document.createElement('span'); tag.className = 'relay'; tags.append(tag);
  return {planet, name, node, tag, wide: 0, side: at[0] < 0 ? -1 : 1, text: ''};
});
// Baro Ki'Teer, from baro.js: {relay, here, when}. His relay keeps its mark while the whole system is in view.
let trader = null;
const MARK = '<svg viewBox="0 0 24 36" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" d="M12 2l5 6-5 6-5-6zM6 11l5 6-5 6-4-6zM18 11l4 6-4 6-5-6zM12 19l6 7-6 8-6-8z"/></svg>';
const nameRelays = () => {
  for (const r of relays) {
    const his = trader?.relay === r.name, near = focus === r.planet;
    const text = his ? `${MARK}<i>${near ? `<b>${r.name}</b>` : ''}${near ? trader.here ? "Baro Ki'Teer is here" : trader.when : "Baro Ki'Teer"}</i>` : `<i><b>${r.name}</b></i>`;
    r.shown = near || his && trader.here;
    if (text !== r.text) { r.tag.innerHTML = r.text = text; r.tag.classList.toggle('baro', his); }
    r.wide = r.tag.offsetWidth; r.tall = r.tag.offsetHeight;
  }
};
const find = name => planets.find(p => p.name === name);
// Moons keep to their planet's pace.
for (const [moon, host] of [['Lua', 'Earth'], ['Europa', 'Jupiter'], ['Kuva Fortress', 'Jupiter']]) find(moon).speed = find(host).speed;

// ---------- Black specks: asteroids and ships ----------

// Asteroids: a thick black swarm round Ceres, and a thin belt.
const ceres = find('Ceres'), ROCKS = 440;
const rocks = new T.InstancedMesh(stone(1, 0, 0, 0), manyMaterial('#4a3a2c'), ROCKS);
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
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); g.computeVertexNormals(); return g;
};
const yards = [ // Grineer: a heavy bow, a hanging keel and a tall bridge. Corpus: a long body between two blades.
  [[.5, .34, 1.7, 0, 0, 0], [.8, .5, .6, 0, -.06, .75], [1.1, .16, .5, 0, .05, -.6], [.16, .7, .4, 0, .35, -.5], [.14, .6, .5, 0, -.4, .3], [.2, .3, .9, .5, -.1, -.1], [.2, .3, .9, -.5, -.1, -.1]],
  [[.2, .16, 2.1, 0, 0, 0], [1.2, .06, .5, 0, 0, -.5], [.08, .34, 1.1, .55, 0, -.3], [.08, .34, 1.1, -.55, 0, -.3], [.36, .12, .4, 0, 0, .7]]
].map((shape, corpus) => {
  const ships = fleet.filter(s => !!s.corpus === !!corpus), mesh = new T.InstancedMesh(joinBoxes(shape), corpus ? manyMaterial('#1c2c30', '#4fe0dc', .16, 7) : manyMaterial('#30221a', '#ff5a30', .07, 7), ships.length);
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

// ---------- Camera, labels, drawing ----------

let yaw = 0, pitch = PITCH, zoom = 1, near = 1, focus = null, dirty = true, seen = true, lost = false, done = 0, W = 0, H = 0;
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
  nameRelays();
  const h1 = space.querySelector('h1');
  solid = [];
  if (h1) { const range = document.createRange(); range.selectNodeContents(h1); const b = range.getBoundingClientRect(); solid.push({x: b.left + b.width / 2, y: b.bottom - r.top + 4, w: b.width, h: b.height + 8}); }
  for (const link of space.querySelectorAll('.btn')) { // the way to the Mastery page, and the account button that sync.js makes
    const b = link.getBoundingClientRect(); solid.push({x: b.left + b.width / 2, y: b.bottom - r.top + 4, w: b.width + 8, h: b.height + 8});
  }
  dirty = true;
};

const place = t => {
  time.value = t;
  for (const p of planets) {
    const a = p.angle - t * p.speed * .25;
    p.group.position.set(Math.cos(a) * p.orbit, 0, Math.sin(a) * p.orbit);
    p.group.rotation.set(.3 - PITCH, turnNow, 0); // seen from a little above when the map is not tilted
    if (p.stay) p.stay.rotation.y = p.heading - turnNow; // a ship or station does not turn with the viewer, so you can look round it
    p.body.rotation.y = t * .12 / Math.sqrt(p.r) - turnNow;
    if (p.spin) p.spin.rotation.y = t * .05;
    if (p.ring) { p.ring.center.copy(p.group.position); p.ring.axis.copy(p.ring.own).applyEuler(p.group.rotation); }
  }
  for (const r of relays) r.node.rotation.y = -turnNow;
  rocks.rotation.y = t * ceres.speed * .25;
  placeShips(t);
};

let closeMap = null, sharp = null; // the focused planet's sharper picture
const sharpen = () => {
  if (sharp && sharp !== focus) { sharp.body.material.uniforms.map.value = sharp.map.texture; sharp.body.material.uniforms.step.value.set(1.2 / sharp.map.width, 2.4 / sharp.map.width); sharp = null; }
  if (focus?.map && sharp !== focus) paint(sharp = focus, closeMap ||= blankMap(touch ? 1024 : 2048));
};
// Paint the planets one after another, big ones first.
(async () => {
  for (const p of planets.filter(p => p.painter).sort((a, b) => b.r - a.r)) {
    try { await gl.compileAsync(p.painter, cam); } catch {}
    if (lost) await new Promise(ready => canvas.addEventListener('webglcontextrestored', ready, {once: true}));
    paint(p, p.map = blankMap(touch ? 512 : 1024)); if (p === focus) sharpen();
    dirty = true;
  }
})();
// Everything that follows from a change of focus.
const aim = planet => { focus = planet; sharpen(); nameRelays(); dirty = true; };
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
  for (const r of relays) { r.node.getWorldPosition(v); const depth = v.clone().sub(cam.position).dot(back) * -1; v.project(cam); r.sx = (v.x + 1) / 2 * W; r.sy = (1 - v.y) / 2 * H; r.inFront = depth > .3; r.half = zoomPx * r.node.scale.x * r.planet.r * .5 / Math.max(depth, .1); }
  // Baro's mark comes first, then planets, then other relays.
  const placeRelay = r => {
    let spot = null;
    if (r.shown && r.inFront) for (const s of [r.side, -r.side]) {
      const b = {x: r.sx + s * (r.half + 8 + r.wide / 2), y: r.sy + r.tall / 2, w: r.wide, h: r.tall};
      if (b.x > r.wide / 2 + 4 && b.x < free.w - r.wide / 2 - 4 && b.y > r.tall && b.y < free.h && !taken.some(t => crosses(b, t))) { spot = b; break; }
    }
    r.box = spot; if (spot) { taken.push(spot); r.tag.style.transform = `translate(${spot.x.toFixed(1)}px,${spot.y.toFixed(1)}px) translate(-50%,-100%)`; }
    r.tag.style.opacity = spot ? 1 : 0;
  };
  const his = relays.find(r => r.name === trader?.relay); if (his) placeRelay(his);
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
  for (const r of relays) if (r !== his) placeRelay(r);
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
  if (!calm) clock += dt; else if (!dirty) return;
  dirty = false; place(clock);
  const ease = calm ? 1 : 1 - Math.exp(-dt * 4);
  look.lerp(focus ? focus.group.position : v.set(0, 0, 0), ease);
  // Half the width, in map units, that the free part of the screen shows. A planet in focus fills most of it.
  const ext = isPhone() ? Math.min(18, Math.max(12.5, free.w / 38)) : 23, reach = focus && Math.max(focus.reach, focus.ring ? focus.ring.outer * .85 : 1.3);
  near += ((focus ? focus.r * reach * 1.25 / (ext * Math.min(1, free.h / free.w)) : 1) * zoom - near) * ease;
  const dist = ext * H / (free.w * Math.tan(cam.fov * Math.PI / 360)) * near, turn = yaw + (calm ? 0 : Math.sin(clock * .05) * .12);
  cam.position.set(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch)).multiplyScalar(dist).add(look);
  cam.lookAt(look); cam.updateMatrixWorld(); turnNow = turn; placeFigure();
  sun.scale.setScalar(SUN + Math.sin(clock * 1.3) * .25);
  sun.material.rotation = clock * .015;
  gl.render(scene, cam); labels(settled ? ease : 1); settled = true;
};
addEventListener('map-progress', e => { done = e.detail; dirty = true; });
addEventListener('map-focus', e => { aim(planets.find(p => p.name === e.detail || p.name.startsWith(e.detail + ' ')) || null); });
addEventListener('map-baro', e => { trader = e.detail; nameRelays(); dirty = true; });
addEventListener('map-size', size);

// Drag to turn, tap a planet to fly to it, wheel to zoom.
// A finger moves either the map or the page, never both: the first few pixels decide, and up or down belongs to the page.
let grab = null, scrolled = 0;
addEventListener('scroll', () => { scrolled = performance.now(); }, {passive: true});
canvas.addEventListener('pointerdown', e => {
  if (!e.isPrimary) { grab = null; return; }
  grab = {x: e.clientX, y: e.clientY, far: 0, finger: e.pointerType === 'touch', turns: e.pointerType !== 'touch', late: performance.now() - scrolled < 250}; // late: this touch only stops the page
  if (!grab.finger) try { canvas.setPointerCapture(e.pointerId); } catch {}
});
canvas.addEventListener('pointermove', e => {
  if (!grab || !e.isPrimary) return;
  const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
  if (!grab.turns) {
    if (Math.hypot(dx, dy) < 10) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.5) { grab = null; return; }
    grab.turns = true; grab.far = 99; grab.x = e.clientX; grab.y = e.clientY; return;
  }
  grab.x = e.clientX; grab.y = e.clientY; grab.far += Math.abs(dx) + Math.abs(dy);
  yaw -= dx * .006; if (!grab.finger) pitch = Math.min(1.5, Math.max(.3, pitch + dy * .005));
  dirty = true;
});
// Once a finger turns the map, the page stays where it is.
canvas.addEventListener('touchmove', e => { if (grab?.turns && e.cancelable) e.preventDefault(); }, {passive: false});
canvas.addEventListener('pointerup', e => {
  if (grab && grab.far < 8 && !grab.late) {
    // Big planets can be tapped anywhere on their disc.
    const miss = p => Math.hypot(p.sx - e.clientX, p.sy - e.clientY) - Math.max(0, p.half - 20);
    const hit = planets.filter(p => p.inFront).sort((a, b) => miss(a) - miss(b))[0];
    const relay = relays.find(r => r.shown && r.inFront && (Math.hypot(r.sx - e.clientX, r.sy - e.clientY) < 26 || r.box && Math.abs(r.box.x - e.clientX) < r.box.w / 2 + 6 && e.clientY < r.box.y + 6 && e.clientY > r.box.y - r.box.h - 6));
    if (relay) { if (focus !== relay.planet) aim(relay.planet); else dispatchEvent(new CustomEvent('map-relay', {detail: relay.name})); }
    else aim(hit && miss(hit) < 44 && hit !== focus ? hit : null);
  }
  grab = null;
});
canvas.addEventListener('pointercancel', () => { grab = null; });
canvas.addEventListener('wheel', e => { if (isPhone()) return; e.preventDefault(); zoom = Math.min(1.8, Math.max(.35, zoom * Math.exp(e.deltaY * .001))); dirty = true; }, {passive: false});
// A phone may take the graphics away while the page is in the background: show the still picture, and come back if it returns them.
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; fail(); });
canvas.addEventListener('webglcontextrestored', () => { lost = false; document.documentElement.classList.remove('no3d'); bakeSky(); for (const p of planets) if (p.map) paint(p, p.map); sharp = null; aim(focus); size(); });
new ResizeObserver(size).observe(canvas); new ResizeObserver(size).observe(space);
if (document.fonts) document.fonts.ready.then(size);
// On a phone, stop drawing once the panel has scrolled over the map.
new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(space);
size(); requestAnimationFrame(frame);
})();
