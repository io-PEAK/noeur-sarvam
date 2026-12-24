import React from "react";
import { Text as RNText } from "react-native";

/** Bricolage comma: 0.005em left bearing, 0.024em right bearing. */
const COMMA_SKEW = 0.019;

/** A 7 drops away from the comma, so it needs extra pull-in to read like other digits. */
const SEVEN_OPTICAL = 0.05;

/** Light digits carry a wider apparent comma gap and get extra pull-in. */
const LIGHT_OPTICAL = 0.04;
const LIGHT_WEIGHT = 400;

/** Splits "1,495" into text and comma pieces; null when there is no thousands comma. */
function commaPieces(text: string): string[] | null {
  const pieces: string[] = [];
  let start = 0;
  let found = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ",") continue;
    if (i === 0 || !/\d/.test(text[i - 1])) continue;
    const next = text.slice(i + 1, i + 4);
    const after = text[i + 4];
    if (!/^\d{3}$/.test(next) || (after != null && /\d/.test(after))) continue;
    pieces.push(text.slice(start, i), ",");
    start = i + 1;
    found = true;
  }
  if (!found) return null;
  pieces.push(text.slice(start));
  return pieces;
}

/** True when a plain string carries a thousands comma. */
export function hasThousandsComma(text: string): boolean {
  return commaPieces(text) != null;
}

/** Pads each thousands comma with hair spaces and cancels the surrounding letterSpacing. */
export function airyCommas(
  children: React.ReactNode,
  fontSize: number,
  letterSpacing: number,
  weight = 400,
  gap = 0,
): React.ReactNode {
  if (typeof children === "string") {
    const pieces = commaPieces(children);
    if (!pieces) return children;
    const light = weight < LIGHT_WEIGHT ? LIGHT_OPTICAL * fontSize : 0;
    const tighten = gap * fontSize;
    const comma = { letterSpacing: letterSpacing - COMMA_SKEW * fontSize - light - tighten };
    return pieces.map((piece, i) => {
      if (i % 2 === 0) return piece;
      const pull =
        (pieces[i - 1].endsWith("7") ? SEVEN_OPTICAL * fontSize : 0) + light;
      return (
        <React.Fragment key={i}>
          <RNText style={{ letterSpacing: -letterSpacing - pull - tighten }}>{"\u200A"}</RNText>
          <RNText style={comma}>{piece}</RNText>
          <RNText style={{ letterSpacing: -letterSpacing - tighten }}>{"\u200A"}</RNText>
        </React.Fragment>
      );
    });
  }
  if (Array.isArray(children)) {
    return children.map((child, i) =>
      typeof child === "string" ? (
        <React.Fragment key={i}>
          {airyCommas(child, fontSize, letterSpacing, weight, gap)}
        </React.Fragment>
      ) : (
        child
      ),
    );
  }
  return children;
}
