import { SKY_GRID } from '../config/heroSky'
import type { HeroEffects } from '../utils/heroEffects'

/** Cloud cover and precipitation on the grid, and how many pixels of the photo one kilometre takes. */
export type SkyMap = { clouds: Uint8Array | null; rain: Uint8Array | null; pixelsPerKm: number }

const VERTEX = 'attribute vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }'

/**
 * The camera looks straight down. Lengths are in CSS pixels from the top left corner, the result is laid over the photo.
 * Clouds come from warped noise, and the same noise moved aside is their shadow on the ground.
 */
const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform sampler2D map;
uniform vec2 mapped, mapSize;
uniform float ratio, time, cover, fog, rain, snow, frozen, storm, gusts, day, sun, golden, heat;
uniform vec2 drift, wind, sunAt;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

const mat2 TURN = mat2(.8, .6, -.6, .8);

float fbm3(vec2 p) {
  float sum = .5 * noise(p); p = TURN * p * 2.03;
  sum += .25 * noise(p); p = TURN * p * 2.01;
  return (sum + .125 * noise(p)) / .875;
}

float fbm6(vec2 p) {
  float sum = 0., part = .5;
  for (int i = 0; i < 6; i++) { sum += part * noise(p); p = TURN * p * 2.03; part *= .5; }
  return sum / .984;
}

float cloudHeight(vec2 p) {
  vec2 q = (p - drift) / 250.;
  vec2 warp = vec2(fbm3(q + time * .012), fbm3(q + 5.2 - time * .01));
  return fbm6(q + warp * .5);
}

/** Drops and flakes falling away from the camera: they shrink and close in on the point right below it. */
float falling(vec2 p, vec2 below, float amount, float speed, bool isRain) {
  float sum = 0.;
  for (int i = 0; i < 7; i++) {
    float layer = float(i);
    float way = time * speed + layer / 7.;
    float depth = fract(way);
    float scale = mix(.8, 3.2, depth);
    vec2 seed = vec2(floor(way) * 7.3 + layer * 31.7, layer * 11.1);
    vec2 away = p - below;
    vec2 plane = away * scale;
    if (!isRain) plane += vec2(sin(time * .7 + layer * 2.), cos(time * .6 + layer)) * 9.;
    vec2 cell = floor(plane / 130.);
    float chance = hash(cell + seed);
    // Snow comes in curtains, not in an even pattern.
    float curtain = isRain ? 1. : smoothstep(.2, .75, noise(plane / 420. + layer * 4.7 + time * .05)) * 1.5;
    if (chance > amount * .85 * curtain) continue;
    vec2 middle = .3 + .4 * vec2(hash(cell + seed + 3.1), hash(cell + seed + 8.7));
    vec2 offset = (fract(plane / 130.) - middle) * 130. / scale;
    float shape;
    if (isRain) {
      vec2 ray = normalize(away + .001);
      float along = abs(dot(offset, ray)), across = abs(dot(offset, vec2(-ray.y, ray.x)));
      float reach = (5. + 12. * min(length(away) / 500., 1.)) / scale * 1.6;
      shape = (1. - smoothstep(.35, 1.15, across)) * (1. - smoothstep(reach * .3, reach, along)) * .6;
    } else {
      // Soft and uneven, many of them out of focus: sharp equal dots look like stars.
      float near = hash(cell + seed + 1.7);
      vec2 ray = normalize(away + .001);
      vec2 along = vec2(dot(offset, ray), dot(offset, vec2(-ray.y, ray.x)));
      float radius = (3. + 9. * near * near) / scale + .8;
      float stretch = 1. + 1.1 * min(length(away) / 600., 1.);
      shape = (1. - smoothstep(0., radius, length(along / vec2(stretch, 1.)))) * mix(.95, .3, near);
    }
    sum += shape * smoothstep(0., .18, depth) * (1. - smoothstep(.72, 1., depth));
  }
  return min(sum, 1.);
}

/** Cover and precipitation at a point. One square is often wider than the screen's half, so its edges are bent and blurred. */
vec2 seenAt(vec2 p) {
  vec2 bent = p - size * .5 + (vec2(fbm3(p / 210.), fbm3(p / 210. + 9.)) - .5) * min(mapSize.x / 96., 260.);
  vec2 at = (bent / mapSize + .5) * vec2(96., 32.) - .5;
  vec2 share = fract(at);
  return texture2D(map, (floor(at) + share * share * (3. - 2. * share) + .5) / vec2(96., 32.)).rg;
}

/** Rings where the drops land. */
float splashes(vec2 p, float amount) {
  float sum = 0.;
  for (int i = 0; i < 2; i++) {
    vec2 q = p / 46. + float(i) * 17.3;
    vec2 cell = floor(q);
    float way = time * 1.3 + hash(cell) * 9.;
    float age = fract(way);
    vec2 seed = cell + floor(way) * 3.7;
    if (hash(seed + 2.) > amount * .6) continue;
    vec2 middle = .25 + .5 * vec2(hash(seed + 5.), hash(seed + 9.));
    float ring = abs(length((fract(q) - middle) * 46.) - age * 7.);
    sum += (1. - smoothstep(.3, 1.2, ring)) * (1. - age);
  }
  return sum;
}

vec4 over(vec4 below, vec3 color, float alpha) {
  return vec4(color * alpha + below.rgb * (1. - alpha), alpha + below.a * (1. - alpha));
}

void main() {
  float night = 1. - day;
  vec2 p = vec2(gl_FragCoord.x, size.y * ratio - gl_FragCoord.y) / ratio;
  // The text stands in the middle 1152 px and is white: brighter clouds belong to the sides.
  float side = smoothstep(560., 860., abs(p.x - size.x * .5));
  float light = mix(mix(.46, .72, side), mix(.2, .28, side), night);
  vec2 here = mix(vec2(cover, max(rain, snow)), seenAt(p), mapped);
  float cloudy = here.x;
  float raining = here.y * (1. - frozen);
  float snowing = here.y * frozen;
  float gloom = clamp(cover * .8 + fog * .4 + rain * .3, 0., 1.) * day;
  // A low sun throws longer shadows.
  vec2 shade = -sunAt * (34. + 46. * golden);
  vec4 result = vec4(0);

  result = over(result, vec3(.03, .06, .14), night * .3);
  result = over(result, vec3(.34, .4, .48), gloom * .08);

  if (snowing > .01) {
    float patches = smoothstep(.3, .75, fbm3(p / 70.));
    result = over(result, vec3(.95, .98, 1.) * light, snowing * (.15 + .4 * patches));
  }

  if (cloudy > .02) {
    float edge = mix(.78, .24, cloudy);
    float shadow = smoothstep(edge, edge + .2, cloudHeight(p - shade));
    result = over(result, vec3(0., .01, .03), shadow * (.14 + .34 * sun) * mix(1., .7, night));

    float height = cloudHeight(p);
    float towardsSun = cloudHeight(p + sunAt * 11.);
    float thick = smoothstep(edge, edge + .17, height);
    float lit = clamp(.55 + (height - towardsSun) * 9. + (height - edge) * .6, 0., 1.);
    vec3 color = mix(vec3(.46, .53, .64), vec3(.97, .99, 1.), lit) * mix(vec3(1), vec3(.72, .86, 1.2), night) * mix(vec3(1), vec3(1.12, .87, .68), golden * day * lit) * mix(1., .78, max(raining, storm));
    // One soft flash in about nine seconds, inside the clouds and never over the whole picture.
    float beat = time / 9.;
    float since = fract(beat) * 9.;
    vec2 place = size * vec2(hash(vec2(floor(beat), 1.)), hash(vec2(floor(beat), 2.)));
    float flash = storm * smoothstep(0., .12, since) * exp(-since * 2.6) * exp(-length(p - place) / 170.);
    result = over(result, color * light + vec3(.55, .6, .8) * flash, thick * mix(.3, .58, lit));
  }

  if (fog > .01) {
    float bank = fbm6((p - drift * .6) / 330. + fbm3(p / 260. + time * .01));
    result = over(result, vec3(.86, .9, .94) * light, fog * smoothstep(.15, .8, bank) * .95);
  }

  if (gusts > .01) {
    vec2 ahead = normalize(wind + .0001);
    vec2 q = vec2(dot(p, ahead), dot(p, vec2(-ahead.y, ahead.x)));
    q.y += 46. * noise(q / 240.);
    float wisp = noise(vec2(q.x / 130. - time * (.9 + gusts), q.y / 9.)) * smoothstep(.45, .85, noise(vec2(q.x / 190. - time * 1.1, q.y / 60.)));
    result = over(result, vec3(1) * mix(light + .2, light, night), smoothstep(.35, 1., wisp) * .5 * gusts);
  }

  if (sun > .01) {
    // The sun itself is behind the camera. Its light comes in from its side, as on a photo taken against it.
    vec2 source = size * .5 + sunAt * vec2(size.x * .5, size.y * .62);
    vec2 apart = (p - source) / max(size.y, 300.);
    float glow = exp(-dot(apart, apart) * .55) * .2 + .03;
    result = over(result, mix(vec3(1., .95, .82), vec3(1., .62, .27), golden), glow * sun * (.75 + 1.1 * golden));
  }

  vec2 corner = (p / size - .5) * 2.;
  float rim = smoothstep(.45, 1.5, length(corner * vec2(.95, .8)));
  result = over(result, vec3(0., .01, .03), rim * mix(.12 + .5 * gloom, .5, night));

  vec2 below = size * .5 + wind * 3.;
  if (raining > .01) {
    float drops = falling(p, below, .15 + raining * .85, 1.5, true) + splashes(p, raining) * .3;
    result = over(result, vec3(.84, .91, 1.), min(drops, 1.) * mix(.62, .4, night));
  }
  if (snowing > .01) result = over(result, vec3(1), falling(p, below, .2 + snowing * .7, .2, false) * mix(.85, .34, night));

  // Light without cover: hot air glares, and nothing under it is hidden.
  result.rgb += vec3(.05, .045, .03) * heat;

  gl_FragColor = result;
}`

const UNIFORMS = ['cover', 'fog', 'rain', 'snow', 'frozen', 'storm', 'gusts', 'day', 'sun', 'golden', 'heat'] as const
/** Without any of these the picture stands still and needs no new frames. */
const MOVING = ['cover', 'fog', 'rain', 'snow', 'gusts'] as const
const FRAME_MS = 1000 / 31
const MOST_PIXELS = 1_000_000
/** Where the clouds stand in the first frame, and the only one with reduced motion. */
const FIRST_SECOND = 20

function compile(gl: WebGLRenderingContext) {
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null
}

/** Draws the weather into the canvas while it is on the screen. Without a graphics card the photo stays alone. */
export function startWeather(canvas: HTMLCanvasElement, first: HeroEffects, firstMap: SkyMap | null) {
  const gl = canvas.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true })
  const program = gl && !gl.isContextLost() ? compile(gl) : null
  if (!gl || !program) return null

  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(program, 'at')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
  const at = (name: string) => gl.getUniformLocation(program, name)
  const places = Object.fromEntries(['size', 'ratio', 'time', 'drift', 'wind', 'sunAt', 'mapped', 'mapSize', ...UNIFORMS].map((name) => [name, at(name)]))

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value)

  const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
  const shown = { ...first }
  let target = first
  let time = FIRST_SECOND
  let drift = [0, 0]
  let last = 0
  let frame = 0
  let isVisible = false
  /** The map fades in over the forecast, each half on its own. */
  let map: SkyMap | null = null
  let mapped = [0, 0]
  let mapHasWeather = false

  function mapTarget() {
    return [Number(Boolean(map?.clouds)), Number(Boolean(map?.rain))]
  }

  function setMap(next: SkyMap | null) {
    map = next
    mapHasWeather = Boolean(map?.clouds?.some((value) => value > 5) || map?.rain?.some(Boolean))
    if (!map) return
    const pixels = new Uint8Array(SKY_GRID.columns * SKY_GRID.rows * 4)
    for (let square = 0; square < pixels.length / 4; square += 1) {
      pixels[square * 4] = map.clouds?.[square] ?? 0
      pixels[square * 4 + 1] = map.rain?.[square] ?? 0
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SKY_GRID.columns, SKY_GRID.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    gl.uniform2f(places.mapSize, SKY_GRID.columns * map.pixelsPerKm, SKY_GRID.rows * map.pixelsPerKm)
  }

  function draw() {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return
    const ratio = Math.min(devicePixelRatio, 1.5, Math.sqrt(MOST_PIXELS / (width * height)))
    const [columns, rows] = [Math.round(width * ratio), Math.round(height * ratio)]
    if (canvas.width !== columns || canvas.height !== rows) {
      canvas.width = columns
      canvas.height = rows
      gl.viewport(0, 0, columns, rows)
    }
    gl.uniform2f(places.size, width, height)
    gl.uniform1f(places.ratio, ratio)
    gl.uniform1f(places.time, time)
    gl.uniform2f(places.drift, drift[0], drift[1])
    gl.uniform2f(places.wind, shown.windX, shown.windY)
    gl.uniform2f(places.sunAt, shown.sunX, shown.sunY)
    gl.uniform2f(places.mapped, mapped[0], mapped[1])
    for (const name of UNIFORMS) gl.uniform1f(places[name], shown[name])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    canvas.dataset.drawn = ''
  }

  function play() {
    cancelAnimationFrame(frame)
    if (isVisible && !isStill) frame = requestAnimationFrame(tick)
  }

  function needsFrames() {
    const isSettled = (Object.keys(shown) as Array<keyof HeroEffects>).every((name) => Math.abs(target[name] - shown[name]) < 0.004)
    const isMapSettled = mapTarget().every((goal, half) => Math.abs(goal - mapped[half]) < 0.004)
    return !isSettled || !isMapSettled || mapHasWeather || MOVING.some((name) => shown[name] > 0.01)
  }

  function tick(now: number) {
    if (needsFrames()) frame = requestAnimationFrame(tick)
    if (now - last < FRAME_MS) return
    // After a pause everything goes on from where it stopped.
    const seconds = Math.min((now - last) / 1000, 0.1)
    last = now
    time += seconds
    for (const name of Object.keys(shown) as Array<keyof HeroEffects>) shown[name] += (target[name] - shown[name]) * Math.min(seconds * 2, 1)
    mapped = mapTarget().map((goal, half) => mapped[half] + (goal - mapped[half]) * Math.min(seconds * 1.2, 1))
    drift = [drift[0] + (2 + shown.windX * 0.4) * seconds, drift[1] + shown.windY * 0.4 * seconds]
    draw()
  }

  setMap(firstMap)
  mapped = mapTarget()
  const resized = new ResizeObserver(draw)
  resized.observe(canvas)
  const visible = new IntersectionObserver(([entry]) => {
    isVisible = entry.isIntersecting
    play()
  })
  visible.observe(canvas)
  draw()

  return {
    show(effects: HeroEffects, nextMap: SkyMap | null) {
      target = effects
      // Without a new one the old map stays in the texture until it has faded out.
      setMap(nextMap)
      if (!isStill) return play()
      Object.assign(shown, effects)
      mapped = mapTarget()
      draw()
    },
    stop() {
      cancelAnimationFrame(frame)
      resized.disconnect()
      visible.disconnect()
      gl.deleteProgram(program)
    },
  }
}
