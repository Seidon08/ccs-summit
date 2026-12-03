"use client";

import React from "react";

export type CampusSceneState = "idle" | "submitted" | "pending" | "rewarded";

export interface NightCampusSceneProps {
  state: CampusSceneState;
  pointsEarned?: number;
  baselinePoints?: number;
  bonusPoints?: number;
  caption?: string;
}

export function NightCampusScene({
  state,
  pointsEarned = 0,
  baselinePoints,
  bonusPoints,
  caption,
}: NightCampusSceneProps) {
  const statusInfo = getStatusCopy(state, pointsEarned, baselinePoints, bonusPoints, caption);

  return (
    <figure
      className={`campus-scene campus-scene--${state}`}
      aria-label={statusInfo.ariaLabel}
    >
      <div className="campus-scene__frame">
        <svg
          className="campus-scene__svg"
          viewBox="0 0 160 90"
          shapeRendering="crispEdges"
          role="img"
          aria-hidden="true"
        >
          {/* Night sky */}
          <rect x="0" y="0" width="160" height="54" fill="#10182B" />
          <rect x="0" y="34" width="160" height="20" fill="#141F38" />
          <rect x="0" y="45" width="160" height="9" fill="#182644" />

          {/* Pixel stars */}
          <g className="scene-stars" fill="#FFF1D0">
            <rect x="12" y="8" width="1" height="1" />
            <rect x="28" y="14" width="1" height="1" opacity="0.7" />
            <rect x="46" y="7" width="1" height="1" />
            <rect x="64" y="12" width="1" height="1" opacity="0.6" />
            <rect x="82" y="6" width="1" height="1" />
            <rect x="98" y="15" width="1" height="1" opacity="0.8" />
            <rect x="116" y="9" width="1" height="1" />
            <rect x="148" y="13" width="1" height="1" opacity="0.75" />
            <rect x="74" y="21" width="1" height="1" opacity="0.5" />
            <rect x="108" y="22" width="1" height="1" opacity="0.55" />
          </g>

          {/* Crescent pixel moon */}
          <g fill="#FFF1D0">
            <rect x="132" y="8" width="5" height="1" />
            <rect x="130" y="9" width="3" height="1" />
            <rect x="129" y="10" width="3" height="2" />
            <rect x="129" y="12" width="2" height="3" />
            <rect x="130" y="15" width="3" height="1" />
            <rect x="132" y="16" width="5" height="1" />
            <rect x="135" y="15" width="2" height="1" opacity="0.6" />
          </g>

          {/* Distant shoreline hills */}
          <rect x="0" y="46" width="24" height="8" fill="#15203A" />
          <rect x="4" y="43" width="16" height="3" fill="#15203A" />
          <rect x="68" y="48" width="26" height="6" fill="#15203A" />
          <rect x="73" y="46" width="16" height="2" fill="#15203A" />

          {/* Main CCS Campus Building + Computer Lab Wing (left-to-center shoreline) */}
          <g>
            {/* Roof antenna */}
            <rect x="26" y="16" width="1" height="6" fill="#3B4C73" />
            <rect x="26" y="15" width="1" height="1" fill="#FFC857" className="scene-beacon" />

            {/* Left Hall Tower */}
            <rect x="10" y="22" width="28" height="30" fill="#1E2B4A" />
            <rect x="9" y="21" width="30" height="2" fill="#2A3B63" />
            <rect x="10" y="22" width="2" height="30" fill="#17223B" />

            {/* Computer Lab Wing (closer to the sea, warm amber windows) */}
            <rect x="38" y="28" width="38" height="24" fill="#1C2947" />
            <rect x="37" y="27" width="40" height="2" fill="#2B3D66" />
            <rect x="38" y="39" width="38" height="1" fill="#25365B" />

            {/* Warm Computer-Lab Windows — Left Hall */}
            <g className="scene-windows">
              <rect x="14" y="26" width="4" height="5" fill="#FFC857" />
              <rect x="14" y="26" width="4" height="1" fill="#FFF1D0" />
              <rect x="21" y="26" width="4" height="5" fill="#2A395E" />
              <rect x="28" y="26" width="5" height="5" fill="#FFC857" />
              <rect x="28" y="26" width="5" height="1" fill="#FFF1D0" />

              <rect x="14" y="35" width="4" height="5" fill="#2A395E" />
              <rect x="21" y="35" width="4" height="5" fill="#FFC857" />
              <rect x="21" y="35" width="4" height="1" fill="#FFF1D0" />
              <rect x="28" y="35" width="5" height="5" fill="#FFC857" />
              <rect x="28" y="35" width="5" height="1" fill="#FFF1D0" />

              {/* Entrance glowing archway */}
              <rect x="20" y="45" width="6" height="7" fill="#E39D34" />
              <rect x="21" y="46" width="4" height="6" fill="#FFC857" />

              {/* Computer Lab Wing — upper row */}
              <rect x="42" y="32" width="6" height="5" fill="#FFC857" />
              <rect x="42" y="32" width="6" height="1" fill="#FFF1D0" />
              <rect x="43" y="35" width="2" height="2" fill="#E09A30" />

              <rect x="51" y="32" width="6" height="5" fill="#FFC857" />
              <rect x="51" y="32" width="6" height="1" fill="#FFF1D0" />
              <rect x="53" y="35" width="2" height="2" fill="#E09A30" />

              <rect x="60" y="32" width="6" height="5" fill="#2A395E" />

              <rect x="68" y="32" width="5" height="5" fill="#FFC857" />
              <rect x="68" y="32" width="5" height="1" fill="#FFF1D0" />

              {/* Computer Lab Wing — lower row */}
              <rect x="42" y="42" width="6" height="6" fill="#FFC857" />
              <rect x="42" y="42" width="6" height="1" fill="#FFF1D0" />
              <rect x="44" y="46" width="2" height="2" fill="#D98F28" />

              <rect x="51" y="42" width="6" height="6" fill="#FFC857" />
              <rect x="51" y="42" width="6" height="1" fill="#FFF1D0" />
              <rect x="52" y="46" width="2" height="2" fill="#D98F28" />

              <rect x="60" y="42" width="6" height="6" fill="#FFC857" />
              <rect x="60" y="42" width="6" height="1" fill="#FFF1D0" />

              <rect x="68" y="42" width="5" height="6" fill="#2A395E" />
            </g>

            {/* Coastal lamp post on the seawall */}
            <rect x="81" y="42" width="1" height="10" fill="#3B4C73" />
            <rect x="80" y="41" width="3" height="2" fill="#FFC857" />
            <rect x="81" y="41" width="1" height="1" fill="#FFF1D0" />

            {/* Pixel coastal tree beside campus */}
            <rect x="5" y="45" width="2" height="7" fill="#172033" />
            <rect x="2" y="40" width="8" height="5" fill="#19324A" />
            <rect x="3" y="38" width="6" height="2" fill="#20405C" />
          </g>

          {/* Seawall & Wooden Pier */}
          <rect x="0" y="52" width="86" height="4" fill="#253456" />
          <rect x="0" y="52" width="86" height="1" fill="#3C4E78" />
          {/* Wooden pier jutting into sea */}
          <rect x="86" y="53" width="16" height="2" fill="#473A32" />
          <rect x="88" y="55" width="2" height="5" fill="#332823" />
          <rect x="97" y="55" width="2" height="5" fill="#332823" />

          {/* Night Sea */}
          <rect x="0" y="56" width="160" height="34" fill="#0C1426" />
          <rect x="0" y="56" width="160" height="6" fill="#111D36" />
          <rect x="0" y="62" width="160" height="10" fill="#0E182E" />
          <rect x="0" y="72" width="160" height="18" fill="#091020" />

          {/* Warm Amber Reflections on the Water (aligned under computer-lab windows & lamp) */}
          <g className="scene-reflections">
            {/* Under left hall windows */}
            <rect x="14" y="58" width="5" height="1" fill="#FFC857" opacity="0.7" />
            <rect x="13" y="61" width="6" height="1" fill="#FFC857" opacity="0.45" />
            <rect x="15" y="64" width="4" height="1" fill="#E39D34" opacity="0.3" />

            <rect x="27" y="58" width="6" height="1" fill="#FFC857" opacity="0.75" />
            <rect x="26" y="61" width="7" height="1" fill="#FFC857" opacity="0.5" />
            <rect x="28" y="64" width="5" height="1" fill="#E39D34" opacity="0.35" />
            <rect x="27" y="68" width="4" height="1" fill="#E39D34" opacity="0.2" />

            {/* Under computer-lab wing windows */}
            <rect x="42" y="58" width="7" height="1" fill="#FFC857" opacity="0.85" />
            <rect x="41" y="60" width="8" height="1" fill="#FFF1D0" opacity="0.55" />
            <rect x="43" y="63" width="6" height="1" fill="#FFC857" opacity="0.45" />
            <rect x="42" y="66" width="5" height="1" fill="#E39D34" opacity="0.3" />
            <rect x="44" y="70" width="4" height="1" fill="#E39D34" opacity="0.18" />

            <rect x="51" y="58" width="7" height="1" fill="#FFC857" opacity="0.85" />
            <rect x="50" y="61" width="8" height="1" fill="#FFC857" opacity="0.55" />
            <rect x="52" y="64" width="6" height="1" fill="#FFC857" opacity="0.4" />
            <rect x="51" y="67" width="5" height="1" fill="#E39D34" opacity="0.25" />

            <rect x="60" y="58" width="6" height="1" fill="#FFC857" opacity="0.75" />
            <rect x="59" y="61" width="7" height="1" fill="#FFC857" opacity="0.45" />
            <rect x="61" y="65" width="5" height="1" fill="#E39D34" opacity="0.28" />

            <rect x="68" y="59" width="5" height="1" fill="#FFC857" opacity="0.6" />
            <rect x="67" y="62" width="5" height="1" fill="#E39D34" opacity="0.32" />

            {/* Under lamp post */}
            <rect x="80" y="58" width="3" height="1" fill="#FFF1D0" opacity="0.8" />
            <rect x="79" y="61" width="5" height="1" fill="#FFC857" opacity="0.45" />
            <rect x="80" y="64" width="3" height="1" fill="#E39D34" opacity="0.25" />

            {/* Moon reflection on far right water */}
            <rect x="131" y="59" width="6" height="1" fill="#FFF1D0" opacity="0.5" />
            <rect x="130" y="62" width="8" height="1" fill="#FFF1D0" opacity="0.35" />
            <rect x="132" y="66" width="5" height="1" fill="#FFF1D0" opacity="0.22" />
            <rect x="133" y="70" width="3" height="1" fill="#FFF1D0" opacity="0.14" />
          </g>

          {/* Subtle pixel wave crests */}
          <g className="scene-waves" fill="#23375E" opacity="0.7">
            <rect x="6" y="75" width="12" height="1" />
            <rect x="34" y="80" width="16" height="1" />
            <rect x="72" y="76" width="14" height="1" />
            <rect x="104" y="82" width="18" height="1" />
            <rect x="138" y="76" width="14" height="1" />
          </g>

          {/* STATE: SUBMITTED — letter slips into bottle and sets out to sea */}
          {state === "submitted" && (
            <g>
              {/* Letter slipping down into bottle neck */}
              <g className="scene-letter">
                <rect x="102" y="45" width="6" height="5" fill="#FFF1D0" />
                <rect x="103" y="46" width="4" height="1" fill="#FFC857" />
                <rect x="103" y="48" width="3" height="1" fill="#9AA5BD" />
              </g>
              {/* Bottle sailing out from pier */}
              <g className="scene-bottle-launch">
                {/* Water wake */}
                <rect x="97" y="66" width="14" height="1" fill="#FFF1D0" opacity="0.45" />
                {/* Cork */}
                <rect x="104" y="57" width="2" height="2" fill="#C48A47" />
                {/* Bottle neck */}
                <rect x="103" y="59" width="4" height="2" fill="#7CC4D8" />
                {/* Bottle body */}
                <rect x="101" y="61" width="8" height="5" fill="#63ABC2" />
                {/* Rolled letter inside */}
                <rect x="103" y="62" width="4" height="3" fill="#FFF1D0" />
                <rect x="104" y="63" width="2" height="1" fill="#FFC857" />
                {/* Highlight pixel */}
                <rect x="102" y="62" width="1" height="3" fill="#B8E7F5" />
              </g>
            </g>
          )}

          {/* STATE: PENDING — bottle idly drifting on the night sea */}
          {state === "pending" && (
            <g className="scene-bottle-drift">
              {/* Gentle water ripple */}
              <rect x="112" y="69" width="16" height="1" fill="#FFF1D0" opacity="0.4" />
              <rect x="115" y="71" width="10" height="1" fill="#7CC4D8" opacity="0.3" />
              {/* Floating bottle angled slightly */}
              <rect x="116" y="64" width="8" height="5" fill="#63ABC2" />
              <rect x="124" y="65" width="2" height="3" fill="#7CC4D8" />
              <rect x="126" y="66" width="2" height="2" fill="#C48A47" />
              {/* Letter inside */}
              <rect x="118" y="65" width="5" height="3" fill="#FFF1D0" />
              <rect x="119" y="66" width="3" height="1" fill="#FFC857" />
              {/* Glass shine */}
              <rect x="117" y="65" width="1" height="2" fill="#B8E7F5" />
            </g>
          )}

          {/* STATE: REWARDED — treasure chest rises from the sea */}
          {state === "rewarded" && (
            <g className="scene-treasure">
              {/* Golden water glow */}
              <rect x="106" y="70" width="26" height="2" fill="#FFC857" opacity="0.35" />
              <rect x="110" y="73" width="18" height="1" fill="#FFF1D0" opacity="0.35" />

              {/* Sparkles above chest */}
              <g className="scene-sparkles" fill="#FFF1D0">
                <rect x="111" y="51" width="1" height="3" />
                <rect x="110" y="52" width="3" height="1" />
                <rect x="126" y="49" width="1" height="3" fill="#FFC857" />
                <rect x="125" y="50" width="3" height="1" fill="#FFC857" />
                <rect x="119" y="46" width="2" height="2" fill="#FFC857" />
              </g>

              {/* Open Treasure Chest */}
              {/* Lid */}
              <rect x="112" y="55" width="14" height="4" fill="#7A4824" />
              <rect x="112" y="55" width="14" height="1" fill="#FFC857" />
              <rect x="114" y="55" width="2" height="4" fill="#FFC857" />
              <rect x="122" y="55" width="2" height="4" fill="#FFC857" />

              {/* Glowing amber treasure pile inside */}
              <rect x="113" y="59" width="12" height="3" fill="#FFC857" />
              <rect x="115" y="58" width="8" height="2" fill="#FFF1D0" />
              <rect x="117" y="57" width="4" height="1" fill="#FFC857" />

              {/* Chest base */}
              <rect x="112" y="62" width="14" height="8" fill="#8C542B" />
              <rect x="112" y="62" width="14" height="1" fill="#FFC857" />
              <rect x="112" y="69" width="14" height="1" fill="#5B3519" />
              <rect x="114" y="62" width="2" height="8" fill="#FFC857" />
              <rect x="122" y="62" width="2" height="8" fill="#FFC857" />
              {/* Center lock */}
              <rect x="118" y="63" width="2" height="3" fill="#FFF1D0" />
            </g>
          )}
        </svg>

        {state === "rewarded" && pointsEarned > 0 && (
          <div className="campus-scene__points-pill" aria-hidden="true">
            +{pointsEarned} pts
          </div>
        )}
      </div>

      <figcaption className="campus-scene__caption">
        <span className={`scene-status-dot scene-status-dot--${state}`} aria-hidden="true" />
        <div className="campus-scene__copy">
          <strong className="campus-scene__title">{statusInfo.title}</strong>
          <span className="campus-scene__subtitle">{statusInfo.subtitle}</span>
        </div>
      </figcaption>
    </figure>
  );
}

function getStatusCopy(
  state: CampusSceneState,
  pointsEarned: number,
  baselinePoints?: number,
  bonusPoints?: number,
  caption?: string,
) {
  switch (state) {
    case "submitted":
      return {
        title: "Report received.",
        subtitle:
          caption ??
          "Your report has been saved and placed in the review queue.",
        ariaLabel: "Report received. Your report has been saved and placed in the review queue.",
      };
    case "pending":
      return {
        title: "Pending review",
        subtitle:
          caption ??
          "Your message is drifting to campus admins for verification.",
        ariaLabel: "Pending review. Your report is waiting for admin verification.",
      };
    case "rewarded": {
      const breakdown =
        baselinePoints !== undefined && bonusPoints && bonusPoints > 0
          ? `${baselinePoints} baseline + ${bonusPoints} first-reporter bonus`
          : baselinePoints !== undefined
            ? `${baselinePoints} baseline points`
            : "Verified campus contribution";
      return {
        title:
          pointsEarned > 0
            ? `Approved and rewarded (+${pointsEarned} pts)`
            : "Approved and rewarded",
        subtitle: caption ?? breakdown,
        ariaLabel: `Approved and rewarded. You earned ${pointsEarned} points. ${breakdown}.`,
      };
    }
    case "idle":
    default:
      return {
        title: "CCS-SUMMIT Night Watch",
        subtitle:
          caption ??
          "Spot a broken campus fixture? Send a report across the bay.",
        ariaLabel: "CCS-SUMMIT campus at night beside the sea.",
      };
  }
}
