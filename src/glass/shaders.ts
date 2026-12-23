// Three passes. SHAPE traces every pixel through the apparatus once, whenever its shape
// changes, and stores where the light went. BEADS draws the crowd flat. TABLE puts the two
// together every frame with lookups only.
import { ABSORB, GLASS, REACH, WALL, WATER } from "./optics.ts";
import { ARM_CORNER, ARM_RADIUS } from "./geometry.ts";

export const MOST_STEPS = 8;
const float = (value: number) => (Number.isInteger(value) ? `${value}.0` : String(value));

export const QUAD = `#version 300 es
in vec2 corner;
out vec2 uv;
void main() { uv = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }`;

const SPACE = `
uniform vec2 size;      // the drawing, in design units
uniform float axis;
uniform bool down;      // the flow runs down the page
vec2 toFlow(vec2 p) { return down ? vec2(p.y, p.x - axis) : vec2(p.x, p.y - axis); }
vec2 toPage(vec2 f) { return down ? vec2(f.y, f.x) : f; }   // directions, not points
`;

export const SHAPE = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
layout(location = 0) out vec4 bend;    // page offsets: to the beads, to the table
layout(location = 1) out vec4 light;   // transmitted, softbox reflection, inside, edge
layout(location = 2) out vec4 shade;   // caustic rgb, how much of the shadow is water
${SPACE}
uniform sampler2D outline;             // radius and slope along the flow
uniform sampler2D caustics;            // one row per way the light can cross a tube
uniform vec4 arms[${MOST_STEPS}];      // from, to, reach, present
uniform int steps;
uniform vec2 lamp;                     // where the shadow of a point one unit up falls
const float WALL = ${float(WALL)};
const float GLASS = ${float(GLASS)};
const float WATER = ${float(WATER[1])};

vec2 profile(float u) {
  float at = clamp(u, 0.0, float(textureSize(outline, 0).x) - 1.001);
  int cell = int(at);
  return mix(texelFetch(outline, ivec2(cell, 0), 0).xy, texelFetch(outline, ivec2(cell + 1, 0), 0).xy, fract(at));
}
float exitAt(vec3 p, vec3 d, float r) {
  float a = dot(d.yz, d.yz), b = dot(p.yz, d.yz), c = dot(p.yz, p.yz) - r * r;
  float h = b * b - a * c;
  return h < 0.0 ? -1.0 : (-b + sqrt(h)) / a;
}
float enterAt(vec3 p, vec3 d, float r) {
  float a = dot(d.yz, d.yz), b = dot(p.yz, d.yz), c = dot(p.yz, p.yz) - r * r;
  float h = b * b - a * c;
  return h < 0.0 ? -1.0 : (-b - sqrt(h)) / a;
}
float reflected(float cosine) { return 0.036 + 0.964 * pow(1.0 - cosine, 5.0); }

// A tube of radius r (slope k along the flow) seen from straight above. Lengths in units.
// Returns bead offset and table offset in xy/zw; light: transmitted, softbox, hit.
void tube(float v, float r, float k, out vec4 offset, out vec2 lit) {
  k *= 0.4;                            // full slopes throw their light clean off the table and go black
  float s = v / r;
  vec3 p = vec3(0.0, v, r * sqrt(max(0.0, 1.0 - s * s)));
  vec3 n = normalize(vec3(-r * k, p.yz));
  vec3 d = vec3(0.0, 0.0, -1.0);
  float through = 1.0 - reflected(max(0.0, n.z));

  // Two softboxes overhead: a long one upstream of the light, a faint one opposite.
  vec3 m = reflect(d, n);
  vec2 sky = m.xy / max(0.08, m.z);
  float side = -1.0;                   // the lamp is up and to the left, on the low side of v
  float box = smoothstep(0.34, 0.24, abs(sky.y - side * 1.02)) * smoothstep(2.6, 1.6, abs(sky.x));
  float rim = smoothstep(0.16, 0.06, abs(sky.y + side * 2.1)) * smoothstep(3.0, 1.0, abs(sky.x)) * 0.35;
  lit = vec2(0.0, box + rim);

  d = refract(d, n, 1.0 / GLASS);
  float inner = r * (1.0 - WALL) - 1.6;
  float t = enterAt(p, d, inner);
  offset = vec4(0.0);
  if (t > 0.0) {
    p += d * t;
    n = normalize(vec3(-r * k, p.yz));
    d = refract(d, n, GLASS / WATER);
    vec3 mid = p + d * (p.z / max(1e-3, -d.z));
    offset.xy = mid.xy - vec2(0.0, v);
    p += d * max(0.0, exitAt(p, d, inner));
    n = -normalize(vec3(-r * k, p.yz));
    vec3 next = refract(d, n, WATER / GLASS);
    if (next == vec3(0.0)) return;
    d = next;
  }
  p += d * max(0.0, exitAt(p, d, r));
  n = -normalize(vec3(-r * k, p.yz));
  through *= 1.0 - reflected(max(0.0, -dot(d, n)));
  vec3 last = refract(d, n, GLASS);
  if (last == vec3(0.0) || last.z > -0.05) return;
  offset.zw = (p + last * ((p.z + r) / -last.z)).xy - vec2(0.0, v);
  // A light table shines mostly straight up, so rays bent far sideways find little light.
  lit.x = through * pow(-last.z, 5.0);
}

// Distance to a side arm's centre line: x across it, y the direction of the run (0 along, 1 up).
vec3 nearArm(vec2 f, vec4 arm) {
  float c = ${float(ARM_CORNER)};
  vec2 middle = vec2((arm.x + arm.y) * 0.5, 0.0);
  vec2 q = vec2(abs(f.x - middle.x), f.y);
  vec2 half_ = vec2((arm.y - arm.x) * 0.5, -arm.z);
  if (q.y > 0.0) return vec3(1e3, 0.0, 0.0);
  vec2 centre = vec2(half_.x - c, half_.y + c);
  float side = f.x < middle.x ? -1.0 : 1.0;
  if (q.x > centre.x && q.y < centre.y) {
    vec2 out_ = q - centre;
    float d = length(out_);
    vec2 n = out_ / max(1e-3, d);
    return vec3(d - c, n.x * side, n.y);
  }
  if (q.y >= centre.y) return vec3(q.x - half_.x, side, 0.0);
  return vec3(half_.y - q.y, 0.0, -1.0);
}

vec3 caustic(float across, int row) {
  float at = (across / ${float(REACH)} * 0.5 + 0.5) * float(textureSize(caustics, 0).x) - 0.5;
  int cell = int(floor(at));
  if (cell < 0 || cell + 1 >= textureSize(caustics, 0).x) return vec3(1.0);
  return mix(texelFetch(caustics, ivec2(cell, row), 0).rgb, texelFetch(caustics, ivec2(cell + 1, row), 0).rgb, fract(at));
}

void main() {
  vec2 page = vec2(uv.x, 1.0 - uv.y) * size;
  vec2 f = toFlow(page);
  bend = vec4(0.0);
  light = vec4(1.0, 0.0, 0.0, 0.0);

  vec2 shape = profile(f.x);
  float blur = fwidth(f.y) + 1e-4;
  bool main_ = abs(f.y) < shape.x;
  vec4 offset; vec2 lit;
  if (main_) {
    tube(f.y, shape.x, shape.y, offset, lit);
    bend = vec4(toPage(offset.xy), toPage(offset.zw));
    float steep = sqrt(1.0 + shape.y * shape.y);
    light = vec4(lit, 1.0, smoothstep(0.0, 1.4, (shape.x - abs(f.y)) / steep));
  }
  // The arm joins the neck, so it only counts outside the main tube.
  for (int i = 0; i < steps && !main_; i += 1) {
    if (arms[i].w < 0.5) continue;
    vec3 near = nearArm(f, arms[i]);
    if (abs(near.x) >= ${float(ARM_RADIUS)}) continue;
    tube(near.x, ${float(ARM_RADIUS)}, 0.0, offset, lit);
    vec2 n = near.yz;
    bend = vec4(toPage(n * offset.y), toPage(n * offset.w));
    light = vec4(lit, 1.0, smoothstep(0.0, 1.2, ${float(ARM_RADIUS)} - abs(near.x)));
  }

  // Shadows: find the piece of glass between this bit of table and the lamp.
  vec2 fall = down ? lamp.yx : lamp;
  float r = shape.x;
  vec2 q = f;
  for (int i = 0; i < 5; i += 1) { q = f - fall * r; r = mix(r, profile(q.x).x, 0.7); }
  float across = q.y / r;
  bool ends = q.x > -30.0;
  shade = vec4(ends ? caustic(across, 0) : vec3(1.0), smoothstep(1.25, 0.8, abs(across)));
  for (int i = 0; i < steps; i += 1) {
    if (arms[i].w < 0.5) continue;
    float up = 1.8;
    vec3 near = nearArm(f - fall * ${float(ARM_RADIUS)} * up, arms[i]);
    float a = near.x / ${float(ARM_RADIUS)};
    if (abs(a) < 2.6) shade.rgb *= mix(vec3(1.0), caustic(a * (abs(near.y) > 0.7 ? sign(near.y) : sign(near.z)), abs(near.y) > 0.7 ? 2 : 1), 0.85);
  }
}`;

export const BEAD_VERTEX = `#version 300 es
in vec2 corner;
in vec4 bead;            // u, v, waited, depth
uniform float radius;
${SPACE}
out vec2 at;
out float waited;
out float depth;
void main() {
  at = corner;
  waited = bead.z;
  depth = bead.w;
  vec2 centre = down ? vec2(axis + bead.y, bead.x) : vec2(bead.x, axis + bead.y);
  vec2 page = centre + corner * radius * 1.08;
  gl_Position = vec4(page.x / size.x * 2.0 - 1.0, 1.0 - page.y / size.y * 2.0, 0.0, 1.0);
}`;

export const BEADS = `#version 300 es
precision highp float;
in vec2 at;
in float waited;
in float depth;
out vec4 color;
uniform vec2 lamp;
void main() {
  float d = length(at) * 1.08;
  float edge = fwidth(d);
  float cover = 1.0 - smoothstep(1.0 - edge, 1.0, d);
  if (cover <= 0.0) discard;
  float inside = min(1.0, d);
  float path = 2.0 * sqrt(1.0 - inside * inside);
  bool hollow = depth > 1.5;
  // Beer and Lambert: the dye gets stronger with waiting, and the middle of a ball is thicker.
  float dose = (0.32 + 3.6 * clamp(waited, 0.0, 1.15)) * (0.42 + 0.4 * path) * mix(0.9, 1.12, fract(depth));
  vec3 through = exp(-vec3(${ABSORB.map(float).join(", ")}) * dose);
  // A ball lens gathers the table's light into its middle and starves its rim.
  float lens = mix(0.42, 1.06, smoothstep(1.0, 0.55, inside));
  vec2 away = normalize(lamp);
  float focus = smoothstep(0.5, 0.0, length(at - away * 0.42)) * 0.5;
  float glint = smoothstep(0.2, 0.08, length(at + away * 0.45));
  vec3 c = through * lens + sqrt(through) * focus * 0.55 + vec3(glint * 0.75);
  if (hollow) {
    // Out of anyone's hands: a bubble. All shell, so the light goes straight through its middle.
    float shell = smoothstep(0.5, 0.95, inside);
    vec3 skin = exp(-vec3(${ABSORB.map(float).join(", ")}) * (0.25 + 2.6 * clamp(waited, 0.0, 1.15)));
    c = skin * mix(1.0, 0.72, shell) + vec3(glint * 0.8);
    cover *= max(mix(0.16, 0.86, shell), glint * 0.9);
  }
  color = vec4(c * cover, cover);
}`;

export const BLUR = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D source;
uniform vec2 pace;
void main() {
  color = texture(source, uv) * 0.227;
  color += (texture(source, uv + pace * 1.385) + texture(source, uv - pace * 1.385)) * 0.316;
  color += (texture(source, uv + pace * 3.231) + texture(source, uv - pace * 3.231)) * 0.0703;
}`;

export const TABLE = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
${SPACE}
uniform sampler2D bend;
uniform sampler2D light;
uniform sampler2D shade;
uniform sampler2D beads;
uniform sampler2D glow;
uniform vec2 lamp;
uniform vec4 gates[${MOST_STEPS}];   // u, neck half-width, turn in radians, lit
uniform float plugs[${MOST_STEPS}];
uniform int steps;
uniform float lens;                   // height of the shadow caster, in units

const vec3 TABLE = vec3(0.835, 0.878, 0.905);
const vec3 KEY = vec3(0.012, 0.078, 0.66);

vec2 toUv(vec2 page) { return vec2(page.x / size.x, 1.0 - page.y / size.y); }

float bar(vec2 p, vec2 half_, float r) {
  vec2 q = abs(p) - half_ + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 surface(vec2 page) {
  vec4 s = texture(shade, toUv(page));
  // Light that came through the beads carries their colour down to the table with it.
  vec4 dye = texture(glow, toUv(page - lamp * lens));
  vec3 tint = dye.a > 0.002 ? mix(vec3(1.0), pow(dye.rgb / dye.a, vec3(0.85)) * 0.92, min(1.0, dye.a * 1.25)) : vec3(1.0);
  vec3 lit = min(s.rgb, vec3(2.6));
  // The table itself glows, so a shadow never goes far below it.
  vec3 key = mix(vec3(1.0), lit * mix(vec3(1.0), tint, max(s.a, 0.6)), 0.34);
  return TABLE * key * mix(vec3(1.0), tint, 0.42);
}

void main() {
  vec2 page = vec2(uv.x, 1.0 - uv.y) * size;
  vec4 b = texture(bend, uv);
  vec4 l = texture(light, uv);
  vec3 c = surface(page);
  if (l.z > 0.5) {
    vec3 under = mix(TABLE * 1.09, surface(page + b.zw), 0.45);
    vec3 water = vec3(0.965, 0.985, 0.99);
    c = under * water * mix(0.3, 1.0, smoothstep(0.0, 0.86, l.x));
    vec4 grain = texture(beads, toUv(page + b.xy));
    c = c * (1.0 - grain.a) + grain.rgb * mix(0.35, 1.0, smoothstep(0.0, 0.8, l.x));
    c = mix(vec3(0.02, 0.06, 0.09), c, 0.35 + 0.65 * l.w);
    c = mix(c, vec3(1.0), clamp(l.y, 0.0, 1.0) * 0.5);
  }

  vec2 f = toFlow(page);
  for (int i = 0; i < steps; i += 1) {
    vec4 gate = gates[i];
    vec2 p = f - vec2(gate.x, 0.0);
    float disc = plugs[i];
    float d = length(p) - disc;
    if (d > 26.0) continue;
    float soft = fwidth(d);
    vec2 fall = down ? lamp.yx : lamp;
    float under = length(p - fall * 9.0) - disc;
    if (l.z < 0.5) c *= mix(1.0, 0.62, smoothstep(5.0, -7.0, under) * smoothstep(-soft, soft, d));
    float turn = gate.z;
    vec2 q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p;
    float bore = abs(q.y) - max(3.5, gate.y - 3.2);
    float body = max(d, -bore);
    float cover = smoothstep(soft, -soft, body);
    // Blue PTFE: matte, with a turned edge that catches the lamp.
    float lip = smoothstep(3.2, 0.6, -body);
    vec2 n = normalize(p + 1e-4);
    float facing = dot(n, -normalize(fall));
    vec3 key = KEY * (1.0 + 0.28 * dot(p, -normalize(fall)) / disc) + lip * max(0.0, facing) * vec3(0.32, 0.42, 0.5) - lip * max(0.0, -facing) * 0.02;
    key += gate.w * vec3(0.05, 0.10, 0.12);
    // Inside the turned bore there is no light from below.
    if (d < 0.0 && bore < 0.0) c *= mix(1.0, 0.8, smoothstep(0.35, 1.2, abs(turn)));
    c = mix(c, max(key, vec3(0.0)), cover);
  }
  color = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;
