import { useEffect, useMemo } from "react"
import { useColorScheme, View } from "react-native"
import {
  Canvas,
  Fill,
  ImageShader,
  Shader,
  Skia,
  useImage,
} from "@shopify/react-native-skia"
import {
  SharedValue,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
} from "react-native-reanimated"

export type AgentState = null | "thinking" | "listening" | "talking"

type OrbProps = {
  size?: number
  colors?: [string, string]
  agentState?: AgentState
  seed?: number
  /** Defaults to the system theme. true = dark look (black gaps). */
  inverted?: boolean
  /** Optional real audio levels, 0..1. They override the fake animation. */
  inputVolume?: SharedValue<number>
  outputVolume?: SharedValue<number>
}

const source = Skia.RuntimeEffect.Make(`
uniform shader perlin;
uniform float uSize;
uniform float uTime;
uniform float uAnimation;
uniform float uInverted;
uniform float uOffsets[7];
uniform float3 uColor1;
uniform float3 uColor2;
uniform float uInputVolume;
uniform float uOutputVolume;
uniform float uOpacity;

const float PI = 3.14159265358979;

float tex(float x, float y) {
  return perlin.eval(float2(x, y) * 256.0).r;
}

float2 hash2(float2 p) {
  return fract(sin(float2(dot(p, float2(127.1, 311.7)), dot(p, float2(269.5, 183.3)))) * 43758.5453);
}

float noise2D(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 u = f * f * (3.0 - 2.0 * f);
  float n = mix(
    mix(dot(hash2(i), f),
        dot(hash2(i + float2(1.0, 0.0)), f - float2(1.0, 0.0)), u.x),
    mix(dot(hash2(i + float2(0.0, 1.0)), f - float2(0.0, 1.0)),
        dot(hash2(i + float2(1.0, 1.0)), f - float2(1.0, 1.0)), u.x),
    u.y);
  return 0.5 + 0.5 * n;
}

float ringNoise(float3 d, float time, float scale) {
  return mix(
    noise2D(float2(d.x, time) * scale),
    noise2D(float2(d.y, time) * scale),
    d.z);
}

half4 main(float2 coord) {
  float2 uv = coord / uSize * 2.0 - 1.0;
  uv.y = -uv.y;

  float radius = length(uv);
  float theta = atan(uv.y, uv.x);
  if (theta < 0.0) theta += 2.0 * PI;

  float turn = theta / (2.0 * PI);
  float3 d = float3(turn, mod(turn + 0.5, 1.0) + 1.0, abs(theta / PI - 1.0));

  float ft = radius * 0.03 - uAnimation * 0.2;
  float flow = mix(tex(ft, d.x / 2.0), tex(ft, d.y / 2.0), d.z) - 0.5;
  theta += flow * mix(0.08, 0.25, uOutputVolume);

  float gray = 1.0;

  for (int i = 0; i < 7; i++) {
    float center = float(i) * 0.5 * PI + 0.5 * sin(uTime / 20.0 + uOffsets[i]);
    float n = tex(mod(center + uTime * 0.05, 1.0), 0.5);
    float a = 0.5 + n * 0.3;
    float b = n * mix(3.5, 2.5, uInputVolume);

    float dist = min(abs(theta - center),
      min(abs(theta + 2.0 * PI - center), abs(theta - 2.0 * PI - center)));

    float oval = (dist * dist) / (a * a) + (radius * radius) / (b * b);
    float edge = 1.0 - smoothstep(0.4, 1.0, oval);

    if (edge > 0.0) {
      float g = (dist / a + 1.0) / 2.0;
      if (mod(float(i), 2.0) > 0.5) g = 1.0 - g;
      gray = mix(gray, mix(0.5, g, 0.1), 0.85 * edge);
    }
  }

  float t = uTime * 0.1;
  float ring1 = 1.0 + (ringNoise(d, t, 5.0) - 0.5) * 2.5 * 0.45;
  float ring2 = 0.9 + (ringNoise(d, t, 6.0) - 0.5) * 5.0 * 0.2;

  float alpha1 = (radius + uInputVolume * 0.15 >= ring1) ? mix(0.2, 0.6, uInputVolume) : 0.0;
  float alpha2 = smoothstep(ring2 - 0.05, ring2 + 0.05, radius + uInputVolume * 0.2)
    * mix(0.15, 0.45, uInputVolume);

  gray = 1.0 - (1.0 - gray) * (1.0 - max(alpha1, alpha2));

  float lum = mix(gray, 1.0 - gray, uInverted);
  float3 rgb;
  if (lum < 0.33) {
    rgb = mix(float3(0.0), uColor1, lum * 3.0);
  } else if (lum < 0.66) {
    rgb = mix(uColor1, uColor2, (lum - 0.33) * 3.0);
  } else {
    rgb = mix(uColor2, float3(1.0), (lum - 0.66) * 3.0);
  }

  float px = 2.0 / uSize;
  float alpha = uOpacity * (1.0 - smoothstep(1.0 - px, 1.0, radius));
  return half4(half3(rgb * alpha), half(alpha));
}
`)!

// three.js feeds the web shader linear colors, so convert to match the web look.
function toLinear(hex: string): number[] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
}

function randomOffsets(seed: number) {
  let a = seed | 0
  return Array.from({ length: 7 }, () => {
    a = (a + 0x9e3779b9) | 0
    let t = a ^ (a >>> 16)
    t = Math.imul(t, 0x21f0aaad)
    t ^= t >>> 15
    t = Math.imul(t, 0x735a2d97)
    return (((t ^ (t >>> 15)) >>> 0) / 4294967296) * Math.PI * 2
  })
}

const FALLBACK_SEED = Math.floor(Math.random() * 2 ** 32)

function clamp01(n: number) {
  "worklet"
  return Math.min(1, Math.max(0, n))
}

function lerp(from: number[], to: number[]) {
  "worklet"
  return from.map((v, i) => v + (to[i] - v) * 0.08)
}

export function Orb({
  size = 120,
  colors = ["#CADCFC", "#A0B9D1"],
  agentState = null,
  seed,
  inverted,
  inputVolume,
  outputVolume,
}: OrbProps) {
  const scheme = useColorScheme()
  const isInverted = inverted ?? scheme === "dark"
  const noise = useImage(require("./perlin-noise.png"))
  const offsets = useMemo(
    () => randomOffsets(seed ?? FALLBACK_SEED),
    [seed]
  )

  const color0 = colors[0]
  const color1 = colors[1]
  const state = useSharedValue<AgentState>(agentState)
  const target1 = useSharedValue(toLinear(color0))
  const target2 = useSharedValue(toLinear(color1))

  useEffect(() => {
    state.value = agentState
  }, [agentState, state])

  useEffect(() => {
    target1.value = toLinear(color0)
    target2.value = toLinear(color1)
  }, [color0, color1, target1, target2])

  const anim = useSharedValue({
    time: 0,
    animation: 0.1,
    speed: 0.1,
    input: 0,
    output: 0,
    opacity: 0,
    color1: toLinear(color0),
    color2: toLinear(color1),
  })

  useFrameCallback((frame) => {
    const delta = Math.min((frame.timeSincePreviousFrame ?? 16) / 1000, 0.05)
    const p = anim.value
    const time = p.time + delta * 0.5
    const t = time * 2

    let inT = 0
    let outT = 0.3
    if (state.value === "listening") {
      inT = clamp01(0.55 + Math.sin(t * 3.2) * 0.35)
      outT = 0.45
    } else if (state.value === "talking") {
      inT = clamp01(0.65 + Math.sin(t * 4.8) * 0.22)
      outT = clamp01(0.75 + Math.sin(t * 3.6) * 0.22)
    } else if (state.value === "thinking") {
      inT = clamp01(
        0.38 + 0.07 * Math.sin(t * 0.7) +
          0.05 * Math.sin(t * 2.1) * Math.sin(t * 0.37 + 1.2)
      )
      outT = clamp01(0.48 + 0.12 * Math.sin(t * 1.05 + 0.6))
    }
    if (inputVolume) inT = clamp01(inputVolume.value)
    if (outputVolume) outT = clamp01(outputVolume.value)

    const input = p.input + (inT - p.input) * 0.2
    const output = p.output + (outT - p.output) * 0.2
    const targetSpeed = 0.1 + (1 - Math.pow(output - 1, 2)) * 0.9
    const speed = p.speed + (targetSpeed - p.speed) * 0.12

    anim.value = {
      time,
      speed,
      input,
      output,
      animation: p.animation + delta * speed,
      opacity: Math.min(1, p.opacity + delta * 2),
      color1: lerp(p.color1, target1.value),
      color2: lerp(p.color2, target2.value),
    }
  })

  const uniforms = useDerivedValue(() => ({
    uSize: size,
    uTime: anim.value.time,
    uAnimation: anim.value.animation,
    uInverted: isInverted ? 1 : 0,
    uOffsets: offsets,
    uColor1: anim.value.color1,
    uColor2: anim.value.color2,
    uInputVolume: anim.value.input,
    uOutputVolume: anim.value.output,
    uOpacity: anim.value.opacity,
  }), [size, isInverted, offsets])

  if (!noise) {
    return <View style={{ width: size, height: size }} />
  }

  return (
    <Canvas style={{ width: size, height: size }}>
      <Fill>
        <Shader source={source} uniforms={uniforms}>
          <ImageShader
            image={noise}
            tx="repeat"
            ty="repeat"
            fit="fill"
            rect={{ x: 0, y: 0, width: 256, height: 256 }}
          />
        </Shader>
      </Fill>
    </Canvas>
  )
}
