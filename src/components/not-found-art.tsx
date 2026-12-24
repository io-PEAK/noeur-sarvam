import React, { useEffect } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useFrameCallback,
  runOnJS,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from "react-native-svg";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

/** The artwork's viewBox in `web/src/components/404Artwork.astro`. */
const ART = { x: 173, y: 58, width: 982, height: 402 };

/** Gravity (dp/s²), edge inset (dp) and start delay (s) from the web fall. */
const GRAVITY = 2400;
const WALL = 12;
const START = 0.26;
const SPIN_MAX = 70;
const STILL_AFTER = 2.5;
/** A throw faster than this tears across the screen in one frame. */
const THROW_MAX = 3200;
/** How close to its slot a piece must land to click back in. */
const SNAP = 56;

const NUMERAL_LEFT =
  "M181.652 369V301.5L310.402 99H371.652V189H336.652L267.277 299V301.5H457.277V369H181.652ZM337.277 419V348.375L339.152 319V99H420.402V419H337.277Z";
const NUMERAL_RIGHT =
  "M873.652 369V301.5L1002.4 99H1063.65V189H1028.65L959.277 299V301.5H1149.28V369H873.652ZM1029.28 419V348.375L1031.15 319V99H1112.4V419H1029.28Z";

type PieceDef = {
  /** Clip id, also the draw order. */
  id: number;
  /** The rotated clip rect in artwork units. */
  x: number;
  y: number;
  width: number;
  height: number;
  rotate: number;
  /** Axis-aligned bounds of that rect, the SVG's viewBox. */
  box: { x: number; y: number; width: number; height: number };
  paths: React.ReactNode;
};

/** One piece's motion, in screen dp. */
type Body = {
  x: number;
  y: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  r: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  lag: number;
  asleep: boolean;
  /** True once the user has grabbed it. */
  touched: boolean;
  /** True when it sits back in its slot inside the zero. */
  home: boolean;
  /** True while a finger holds it. */
  held: boolean;
  floor: number;
  left: number;
  right: number;
};

export type ArtScene = { width: number; height: number };
export type ArtSlot = ArtScene & { x: number; y: number };

const PIECES: PieceDef[] = [
  {
    id: 1,
    x: 576,
    y: 255,
    width: 43,
    height: 49,
    rotate: 23,
    box: { x: 556.85, y: 255.00, width: 58.73, height: 61.91 },
    paths: (
      <>
          <Path d="M566.27 278.029C572.169 262.427 582.169 257.619 596.27 263.604C608.884 269.683 612.065 280.086 605.813 294.814C590.947 295.746 577.766 290.151 566.27 278.029Z" fillRule="evenodd" clipRule="evenodd" fill="#EFF4FC" />
          <Path d="M583.582 283.205L593.708 287.503L585.39 312.217L571.582 306.356L583.582 283.205Z" fillRule="evenodd" clipRule="evenodd" fill="#B9CAE3" />
          <Path d="M574.907 280.609C581.789 288.283 589.767 291.669 598.84 290.768L595.534 293.438C586.579 292.353 579.704 288.077 574.907 280.609Z" fillRule="evenodd" clipRule="evenodd" fill="#606B7D" />
      </>
    ),
  },
  {
    id: 2,
    x: 643,
    y: 381,
    width: 79,
    height: 71,
    rotate: -22,
    box: { x: 643.00, y: 351.41, width: 99.84, height: 95.42 },
    paths: (
      <>
          <Path d="M658.261 397.362L668.911 375.763C677.263 364.462 689.36 360.655 705.203 364.343L722.315 374.725C732.874 384.872 734.911 397.02 728.428 411.17L714.975 428.496L689.788 435.429L669.175 429.705C656.9 422.413 653.262 411.632 658.261 397.362Z" fillRule="evenodd" clipRule="evenodd" fill="#B9CAE3" />
          <Path d="M689.79 379.352L700.56 379.315L699.277 384.147L691.288 383.061L689.79 379.352ZM674.889 419.886L684.535 417.067L683.252 421.899L678.813 426.929L674.889 419.886ZM708.801 399.713L713.615 395.611L714.936 401.549L708.801 399.713Z" fillRule="evenodd" clipRule="evenodd" fill="#606B7D" />
      </>
    ),
  },
  {
    id: 3,
    x: 740,
    y: 317,
    width: 91,
    height: 92,
    rotate: 13,
    box: { x: 719.30, y: 317.00, width: 109.36, height: 110.11 },
    paths: (
      <>
          <Path d="M742.274 341.18C737.481 329.454 741.38 324.38 753.97 325.96C761.542 319.743 768.914 321.777 776.085 332.061C786.392 325.812 793.836 327.531 798.418 337.217C811.736 335.646 817.555 339.976 815.875 350.207C826.006 356.529 825.846 363.129 815.394 370.008C815.722 383.357 809.703 387.277 797.338 381.768C788.18 388.946 780.412 387.152 774.034 376.388C763.08 382.487 755.457 380.063 751.166 369.117C735.55 368.83 730.2 363.945 735.117 354.461C730.455 348.075 732.841 343.648 742.274 341.18Z" fillRule="evenodd" clipRule="evenodd" fill="#465D7C" />
          <Path d="M765.255 358.751L777.246 377.94L793.812 368.423L780.917 393.156L779.716 420.589L759.254 415.865L767.276 390.007L765.255 358.751Z" fillRule="evenodd" clipRule="evenodd" fill="#8FA9D0" />
      </>
    ),
  },
  {
    id: 4,
    x: 514,
    y: 336,
    width: 103,
    height: 98,
    rotate: -8,
    box: { x: 514.00, y: 321.67, width: 115.64, height: 111.38 },
    paths: (
      <>
          <Path d="M568.878 356.215C548.95 347.798 534.315 350.845 524.973 365.355C517.035 380.327 520.384 397.013 535.02 415.411C543.859 430.665 557.161 432.425 574.927 420.69C594.017 427.905 608.051 422.963 617.03 405.865C627.815 382.574 625.688 365.057 610.648 353.314C597.85 343.235 583.927 344.202 568.878 356.215Z" fillRule="evenodd" clipRule="evenodd" fill="#465D7C" />
          <Path d="M564.595 351.106L564.782 330.883L572.426 327.789L571.527 350.131L564.595 351.106Z" fillRule="evenodd" clipRule="evenodd" fill="#14171C" />
          <Path d="M545.33 364.921C533.888 371.242 532.508 382.207 541.192 397.817C538.793 385.363 540.172 374.398 545.33 364.921Z" fillRule="evenodd" clipRule="evenodd" fill="#8FA9D0" />
      </>
    ),
  },
  {
    id: 5,
    x: 767,
    y: 203,
    width: 85,
    height: 85,
    rotate: 11,
    box: { x: 750.78, y: 203.00, width: 99.66, height: 99.66 },
    paths: (
      <>
          <Path d="M767 203C822.626 213.813 845.032 247.032 834.22 302.657L750.781 286.438L767 203Z" fillRule="evenodd" clipRule="evenodd" fill="#EFF4FC" />
          <Path d="M776.299 218.051C814.91 225.556 830.463 248.614 822.957 287.225M773.437 232.775C802.231 238.372 813.83 255.568 808.233 284.362M770.575 247.5C789.553 251.189 797.198 262.522 793.509 281.5M767.713 262.224C776.875 264.005 780.565 269.476 778.784 278.638" strokeWidth="4" stroke="#B9CAE3" />
      </>
    ),
  },
  {
    id: 6,
    x: 619,
    y: 220,
    width: 91,
    height: 149,
    rotate: 20,
    box: { x: 568.04, y: 220.00, width: 136.47, height: 171.14 },
    paths: (
      <>
          <Path d="M609.036 270.845C623.711 267.689 636.423 270.899 647.175 280.477C658.609 288.18 659.449 296.629 649.695 305.824C627.684 331.094 600.465 349.157 568.039 360.014C581.651 332.396 591.242 308.979 596.812 289.763C597.885 280.948 601.959 274.642 609.036 270.845Z" fillRule="evenodd" clipRule="evenodd" fill="#8FA9D0" />
          <Path d="M623.768 277.073L652.401 236.414L655.475 239.661L635.303 271.693L667.864 237.785L670.939 241.033L642.479 275.369L681.787 249.238L684.519 253.425L649.312 279.985L684.088 269.23L684.257 274.613L646.32 285.281L623.768 277.073Z" fillRule="evenodd" clipRule="evenodd" fill="#465D7C" />
          <Path d="M618.637 291.168L635.123 301.425L632.815 304.842L616.329 294.585L618.637 291.168ZM601.284 324.226L612.132 332.431L609.824 335.848L599.916 327.985L601.284 324.226Z" fillRule="evenodd" clipRule="evenodd" fill="#465D7C" />
      </>
    ),
  },
  {
    id: 7,
    x: 468,
    y: 215,
    width: 104,
    height: 108,
    rotate: -13,
    box: { x: 468.00, y: 191.61, width: 125.63, height: 128.63 },
    paths: (
      <>
          <Path d="M483.068 240.258L493.71 228.564L495.957 211.624L512.821 204.652L526.088 208.773L542.427 203.975L553.822 217.765L570.012 221.212L570.688 237.476L582.832 250.067L576.462 266.932L577.138 283.197L561.249 289.944L555.629 305.61L536.515 302.839L521.825 310.335L508.932 298.944L492.967 296.472L491.841 278.258L480.147 267.616L485.243 254.124L483.068 240.258Z" fillRule="evenodd" clipRule="evenodd" fill="#465D7C" />
          <Path d="M537.482 222.564C523.393 241.553 518.523 264.914 522.873 292.646C530.766 267.561 535.636 244.2 537.482 222.564Z" fillRule="evenodd" clipRule="evenodd" fill="#8FA9D0" />
      </>
    ),
  },
  {
    id: 8,
    x: 527,
    y: 131,
    width: 91,
    height: 85,
    rotate: -14,
    box: { x: 527.00, y: 108.99, width: 108.86, height: 104.49 },
    paths: (
      <>
          <Path d="M540.702 154.89C532.165 145.408 534.274 138.735 547.026 134.873C549.786 123.94 556.567 120.883 567.37 125.703C578.033 116.214 586.988 116.372 594.232 126.176C607.63 122.153 613.35 127.215 611.391 141.363C621.869 147.63 622.421 155.347 613.049 164.513C613.192 176.089 606.488 180.833 592.939 178.748C586.79 189.843 578.963 191.453 569.456 183.578C555.733 189.049 548.557 186.398 547.929 175.627C535.025 173.38 532.616 166.468 540.702 154.89Z" fillRule="evenodd" clipRule="evenodd" fill="#EFF4FC" />
          <Path d="M543.23 163.025C565.868 160.129 581.306 165.555 589.544 179.304C597.478 161.523 608.885 149.404 623.764 142.945C629.406 171.083 619.854 190.642 595.108 201.621C570.047 200.312 552.754 187.446 543.23 163.025Z" fillRule="evenodd" clipRule="evenodd" fill="#8FA9D0" />
      </>
    ),
  },
  {
    id: 9,
    x: 718,
    y: 138,
    width: 115,
    height: 55,
    rotate: -21,
    box: { x: 718.00, y: 96.79, width: 127.07, height: 92.56 },
    paths: (
      <>
          <Path d="M732.089 174.704C761.06 166.463 783.638 148.078 799.822 119.549C809.921 114.233 815.011 107.96 815.092 100.73L827.529 102.434C830.598 127.172 821.391 146.903 799.908 161.629C777.039 178.326 754.433 182.684 732.089 174.704Z" fillRule="evenodd" clipRule="evenodd" fill="#465D7C" />
          <Path d="M741.415 171.093C774.169 157.827 799.706 139.71 818.025 116.742C816.657 137.361 791.12 155.478 741.415 171.093Z" fillRule="evenodd" clipRule="evenodd" fill="#B9CAE3" />
          <Circle cx="810.703" cy="115.804" r="6.5" transform="rotate(-21 810.703 115.804)" fill="#8FA9D0" />
          <Circle cx="798.703" cy="130.586" r="7" transform="rotate(-21 798.703 130.586)" fill="#8FA9D0" />
          <Circle cx="784.12" cy="144.218" r="6.5" transform="rotate(-21 784.12 144.218)" fill="#8FA9D0" />
          <Circle cx="769.753" cy="155.624" r="6" transform="rotate(-21 769.753 155.624)" fill="#8FA9D0" />
      </>
    ),
  },
  {
    id: 10,
    x: 618,
    y: 58,
    width: 113,
    height: 109,
    rotate: 9,
    box: { x: 600.95, y: 58.00, width: 128.66, height: 125.34 },
    paths: (
      <>
          <Path d="M624.023 83.8932C634.935 78.9219 646.078 81.0216 657.45 90.1923C673.281 83.9904 686.987 84.8212 698.566 92.6848L711.052 109.736L704.151 127.737L707.904 142.401L691.592 155.896L686.144 171.112L665.148 175.826L647.314 166.972L629.902 168.234L613.987 153.654L615.639 136.832L608.246 119.582L617.644 104.991L615.557 92.6016L624.023 83.8932Z" fillRule="evenodd" clipRule="evenodd" fill="#8FA9D0" />
          <Path d="M675.169 93.3788C689.623 91.6182 697.234 84.049 698.003 70.6712L708.241 76.3427C703.313 90.4117 692.289 96.0904 675.169 93.3788Z" fillRule="evenodd" clipRule="evenodd" fill="#465D7C" />
          <Path d="M648.551 95.2377C657.362 111.483 657.138 129.672 647.878 149.804C652.174 132.26 652.399 114.071 648.551 95.2377Z" fillRule="evenodd" clipRule="evenodd" fill="#B9CAE3" />
      </>
    ),
  },
];

/** The numerals never move; the art bumps once the zero is whole again. */
export function ArtNumerals({
  style,
  complete,
}: {
  style?: StyleProp<ViewStyle>;
  complete: boolean;
}) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!complete || reduce) return;
    scale.value = withSequence(
      withTiming(1.04, { duration: 150 }),
      withTiming(1, { duration: 260 }),
    );
  }, [complete, reduce, scale]);

  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel="404 — the zero is a plate of food"
      style={[{ width: "100%", aspectRatio: ART.width / ART.height }, style, animated]}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox={`${ART.x} ${ART.y} ${ART.width} ${ART.height}`}
      >
        <Path d={NUMERAL_LEFT} fill="#14171C" />
        <Path d={NUMERAL_RIGHT} fill="#14171C" />
      </Svg>
    </Animated.View>
  );
}

/** A piece's box on screen, in dp. */
type Box = { x: number; y: number; w: number; h: number };

/** Seeds each piece inside the zero with the web's random velocities. */
function seed(scene: ArtScene, boxes: Box[], reduce: boolean): Body[] {
  "worklet";
  const out: Body[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    const x = box.x + box.w / 2;
    const y = box.y + box.h / 2;
    out.push({
      x,
      y,
      ox: x,
      oy: y,
      w: box.w,
      h: box.h,
      r: Math.min(40, Math.max(box.w, box.h) * 0.34),
      vx: (Math.random() - 0.5) * 280,
      vy: 0,
      rot: 0,
      vr: (Math.random() - 0.5) * 80,
      lag: Math.random() * 0.14,
      asleep: reduce,
      touched: false,
      home: false,
      held: false,
      floor: scene.height,
      left: WALL,
      right: scene.width - WALL,
    });
  }
  return out;
}

/** Copies the body list so one edit cannot tear the array the sim is reading. */
function copyBodies(list: Body[]): Body[] {
  "worklet";
  const out: Body[] = [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    out.push({
      x: b.x,
      y: b.y,
      ox: b.ox,
      oy: b.oy,
      w: b.w,
      h: b.h,
      r: b.r,
      vx: b.vx,
      vy: b.vy,
      rot: b.rot,
      vr: b.vr,
      lag: b.lag,
      asleep: b.asleep,
      touched: b.touched,
      home: b.home,
      held: b.held,
      floor: b.floor,
      left: b.left,
      right: b.right,
    });
  }
  return out;
}

/** Lifts a piece: it holds under the finger and turns solid for its neighbours. */
function grabBody(
  bodies: SharedValue<Body[]>,
  done: SharedValue<boolean>,
  lift: SharedValue<boolean>,
  index: number,
) {
  "worklet";
  const s = copyBodies(bodies.value);
  const b = s[index];
  if (!b) return;
  b.asleep = true;
  b.vx = 0;
  b.vy = 0;
  b.vr = 0;
  b.touched = true;
  b.home = false;
  b.held = true;
  bodies.value = s;
  done.value = false;
  lift.value = true;
}

/** Moves a held piece, kept whole inside the scene. */
function dragBody(bodies: SharedValue<Body[]>, index: number, x: number, y: number) {
  "worklet";
  const s = copyBodies(bodies.value);
  const b = s[index];
  if (!b) return;
  b.x = Math.min(b.right - b.w / 2, Math.max(b.left + b.w / 2, x));
  b.y = Math.min(b.floor - b.h / 2, Math.max(b.h / 2, y));
  bodies.value = s;
}

/** Drops a piece: near its slot it clicks home, otherwise gravity takes it. */
function throwBody(
  bodies: SharedValue<Body[]>,
  done: SharedValue<boolean>,
  index: number,
  vx: number,
  vy: number,
): boolean {
  "worklet";
  const s = copyBodies(bodies.value);
  const b = s[index];
  if (!b) return false;
  b.held = false;
  if (Math.hypot(b.x - b.ox, b.y - b.oy) <= SNAP) {
    b.x = b.ox;
    b.y = b.oy;
    b.rot = 0;
    b.vx = 0;
    b.vy = 0;
    b.vr = 0;
    b.asleep = true;
    b.home = true;
  } else {
    b.asleep = false;
    b.vx = Math.max(-THROW_MAX, Math.min(THROW_MAX, vx));
    b.vy = Math.max(-THROW_MAX, Math.min(THROW_MAX, vy));
    b.vr = Math.max(-SPIN_MAX, Math.min(SPIN_MAX, b.vx * 0.12));
  }
  let all = true;
  for (let i = 0; i < s.length; i++) {
    if (!s[i].home) all = false;
  }
  bodies.value = s;
  done.value = false;
  return all;
}

/** One piece's artwork, reused by the piece and its ghost slot. */
function PieceSvg({ piece, width, height }: { piece: PieceDef; width: number; height: number }) {
  const clip = `e404-c${piece.id}`;
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`${piece.box.x} ${piece.box.y} ${piece.box.width} ${piece.box.height}`}
    >
      <Defs>
        <ClipPath id={clip}>
          <Rect
            width={piece.width}
            height={piece.height}
            transform={`translate(${piece.x} ${piece.y}) rotate(${piece.rotate})`}
          />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${clip})`}>{piece.paths}</G>
    </Svg>
  );
}

/** Draws one piece at its slot position and follows the body the sim writes. */
function FoodPiece({
  piece,
  index,
  box,
  bodies,
  done,
  lift,
  onAllHome,
}: {
  piece: PieceDef;
  index: number;
  box: Box;
  bodies: SharedValue<Body[]>;
  done: SharedValue<boolean>;
  lift: SharedValue<boolean>;
  onAllHome: (all: boolean) => void;
}) {
  const start = useSharedValue({ x: 0, y: 0 });
  const ghostFade = useSharedValue(0);

  useAnimatedReaction(
    () => {
      const body = bodies.value[index];
      return !!body && body.held && !body.home;
    },
    (show, was) => {
      if (show === was) return;
      ghostFade.value = withTiming(show ? 0.34 : 0, {
        duration: 180,
        easing: Easing.out(Easing.quad),
      });
    },
    [bodies, ghostFade, index],
  );

  const ghost = useAnimatedStyle(() => ({ opacity: ghostFade.value }));

  const animated = useAnimatedStyle(() => {
    const body = bodies.value[index];
    if (!body) {
      return { transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: "0deg" }] };
    }
    return {
      transform: [
        { translateX: body.x - body.ox },
        { translateY: body.y - body.oy },
        { rotate: `${body.rot}deg` },
        { scale: body.held ? 1.08 : 1 },
      ],
    };
  });

  const pan = Gesture.Pan()
    .onBegin(() => {
      "worklet";
      const body = bodies.value[index];
      if (!body) return;
      start.value = { x: body.x, y: body.y };
      grabBody(bodies, done, lift, index);
      runOnJS(onAllHome)(false);
    })
    .onChange((event) => {
      "worklet";
      const body = bodies.value[index];
      if (!body || !body.held) return;
      dragBody(
        bodies,
        index,
        start.value.x + event.translationX,
        start.value.y + event.translationY,
      );
    })
    .onEnd((event) => {
      "worklet";
      const all = throwBody(bodies, done, index, event.velocityX, event.velocityY);
      runOnJS(onAllHome)(all);
    })
    .onFinalize(() => {
      "worklet";
      const body = bodies.value[index];
      if (!body || !body.held) return;
      const all = throwBody(bodies, done, index, 0, 0);
      runOnJS(onAllHome)(all);
    });

  return (
    <>
      <Animated.View
        style={[
          styles.piece,
          { left: box.x, top: box.y, width: box.w, height: box.h },
          ghost,
        ]}
        pointerEvents="none"
      >
        <PieceSvg piece={piece} width={box.w} height={box.h} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            styles.piece,
            { left: box.x, top: box.y, width: box.w, height: box.h },
            animated,
          ]}
        >
          <PieceSvg piece={piece} width={box.w} height={box.h} />
        </Animated.View>
      </GestureDetector>
    </>
  );
}

/** The web 404's falling food: it leaves the zero, bumps neighbours, lands and stays. */
export function FallingFood({
  slot,
  scene,
  run,
  onAllHome,
}: {
  slot: ArtSlot;
  scene: ArtScene;
  run: number;
  onAllHome: (all: boolean) => void;
}) {
  const reduce = useReducedMotion();
  const bodies = useSharedValue<Body[]>([]);
  const elapsed = useSharedValue(0);
  const last = useSharedValue(-1);
  const done = useSharedValue(false);
  const lift = useSharedValue(false);
  const lifted = useAnimatedStyle(() => ({ zIndex: lift.value ? 2 : 0 }));
  const seeded = useSharedValue("");
  const layout = `${run}|${slot.x}|${slot.y}|${slot.width}|${scene.width}|${scene.height}`;
  const scale = slot.width / ART.width;
  const boxes = PIECES.map((piece) => ({
    x: slot.x + (piece.box.x - ART.x) * scale,
    y: slot.y + (piece.box.y - ART.y) * scale,
    w: piece.box.width * scale,
    h: piece.box.height * scale,
  }));

  useFrameCallback((frame) => {
    if (seeded.value !== layout) {
      seeded.value = layout;
      bodies.value = seed(scene, boxes, reduce);
      elapsed.value = 0;
      last.value = -1;
      done.value = false;
      lift.value = false;
      return;
    }
    const start = bodies.value;
    if (!start.length || done.value) return;
    if (last.value < 0) {
      last.value = frame.timestamp;
      return;
    }
    const dt = Math.min(0.032, (frame.timestamp - last.value) / 1000);
    last.value = frame.timestamp;
    elapsed.value += dt;
    const now = elapsed.value;
    const s: Body[] = [];
    for (let i = 0; i < start.length; i++) {
      const b = start[i];
      s.push({
        x: b.x,
        y: b.y,
        ox: b.ox,
        oy: b.oy,
        w: b.w,
        h: b.h,
        r: b.r,
        vx: b.vx,
        vy: b.vy,
        rot: b.rot,
        vr: b.vr,
        lag: b.lag,
        asleep: b.asleep,
        touched: b.touched,
        home: b.home,
        held: b.held,
        floor: b.floor,
        left: b.left,
        right: b.right,
      });
    }

    for (let i = 0; i < s.length; i++) {
      const b = s[i];
      if (b.asleep || now < START + b.lag) continue;
      b.vy += GRAVITY * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += b.vr * dt;

      if (b.x - b.w / 2 < b.left) {
        b.x = b.left + b.w / 2;
        b.vx = Math.abs(b.vx) * 0.2;
      } else if (b.x + b.w / 2 > b.right) {
        b.x = b.right - b.w / 2;
        b.vx = -Math.abs(b.vx) * 0.2;
      }
      if (b.y + b.h / 2 >= b.floor) {
        b.y = b.floor - b.h / 2;
        if (b.vy > 180) {
          b.vy = -b.vy * 0.3;
          b.vx *= 0.9;
          b.vr += (b.vx >= 0 ? 1 : -1) * 26;
        } else if (b.vy > 0) {
          b.vy = 0;
          b.vx *= 0.62;
          b.vr *= 0.55;
        }
        if (b.vr > SPIN_MAX) b.vr = SPIN_MAX;
        else if (b.vr < -SPIN_MAX) b.vr = -SPIN_MAX;
        if (b.vy === 0 && Math.abs(b.vx) < 16 && Math.abs(b.vr) < 20) {
          b.vx = 0;
          b.vy = 0;
          b.vr = 0;
          b.asleep = true;
        }
      }
    }

    for (let i = 0; i < s.length; i++) {
      for (let j = i + 1; j < s.length; j++) {
        const a = s[i];
        const c = s[j];
        if (a.asleep && c.asleep) continue;
        if (now < START + Math.max(a.lag, c.lag)) continue;
        const dx = c.x - a.x;
        const dy = c.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const min = (a.r + c.r) * 0.9;
        if (dist >= min) continue;
        const nx = dx / dist;
        const ny = dy / dist;
        const push = Math.min(8, (min - dist) * 0.7);
        const sx = nx * push;
        const sy = ny * Math.min(push, 1.2);

        if (!a.asleep && !c.asleep) {
          a.x -= sx * 0.5;
          a.y -= sy * 0.5;
          c.x += sx * 0.5;
          c.y += sy * 0.5;
          const rel = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
          if (rel < -50) {
            const impulse = -0.85 * rel * 0.5;
            a.vx -= impulse * nx;
            a.vy -= impulse * ny * 0.35;
            c.vx += impulse * nx;
            c.vy += impulse * ny * 0.35;
            a.vr += nx * 6;
            c.vr -= nx * 6;
            if (a.vr > SPIN_MAX) a.vr = SPIN_MAX;
            else if (a.vr < -SPIN_MAX) a.vr = -SPIN_MAX;
            if (c.vr > SPIN_MAX) c.vr = SPIN_MAX;
            else if (c.vr < -SPIN_MAX) c.vr = -SPIN_MAX;
          }
        } else if (a.asleep) {
          if (!c.asleep) {
            c.x += nx * push;
            const into = c.vx * nx + c.vy * ny;
            if (into < -80) {
              c.vx -= 1.15 * into * nx;
              c.vy -= 1.15 * into * ny;
            } else if (into < 0) {
              c.vx -= into * nx;
              c.vy -= into * ny;
            }
          }
        } else if (!a.asleep) {
          a.x -= nx * push;
          const into = a.vx * -nx + a.vy * -ny;
          if (into < -80) {
            a.vx += 1.15 * into * nx;
            a.vy += 1.15 * into * ny;
          } else if (into < 0) {
            a.vx += into * nx;
            a.vy += into * ny;
          }
        }
      }
    }

    let awake = 0;
    for (let i = 0; i < s.length; i++) {
      const b = s[i];
      if (b.vr > SPIN_MAX) b.vr = SPIN_MAX;
      else if (b.vr < -SPIN_MAX) b.vr = -SPIN_MAX;
      if (!b.asleep && !b.touched && now > STILL_AFTER) {
        b.y = b.floor - b.h / 2;
        b.vx = 0;
        b.vy = 0;
        b.vr = 0;
        b.asleep = true;
      }
      if (!b.asleep || b.held) awake++;
    }

    bodies.value = s;
    if (awake === 0) {
      done.value = true;
      lift.value = false;
    }
  });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, lifted]}
      pointerEvents="box-none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {PIECES.map((piece, index) => (
        <FoodPiece
          key={piece.id}
          piece={piece}
          index={index}
          box={boxes[index]}
          bodies={bodies}
          done={done}
          lift={lift}
          onAllHome={onAllHome}
        />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  piece: { position: "absolute" },
});
