"use client";

import { motion } from "framer-motion";

const PIP_POSITIONS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

// Target Euler angles so the rolled face points directly toward the camera
const FACE_TARGET_ROTATION: Record<number, { x: number; y: number }> = {
  1: { x: 0, y: 0 },
  2: { x: -90, y: 0 },
  3: { x: 0, y: -90 },
  4: { x: 0, y: 90 },
  5: { x: 90, y: 0 },
  6: { x: 0, y: 180 },
};

function DiceFace({
  value,
  isGolden,
  transform,
}: {
  value: number;
  isGolden: boolean;
  transform: string;
}) {
  const pips = PIP_POSITIONS[value] || PIP_POSITIONS[1];
  return (
    <div
      style={{
        transform,
        backfaceVisibility: "hidden",
        background: isGolden
          ? "linear-gradient(145deg, rgba(45, 32, 12, 0.96), rgba(24, 18, 8, 0.99))"
          : "linear-gradient(145deg, #ffffff 0%, #f1f5f9 65%, #e2e8f0 100%)",
        border: isGolden
          ? "1px solid rgba(251, 191, 36, 0.55)"
          : "1px solid #cbd5e1",
        boxShadow: isGolden
          ? "inset 0 0 18px rgba(251, 191, 36, 0.2)"
          : "inset 0 2px 6px rgba(255, 255, 255, 0.9), inset 0 -3px 6px rgba(148, 163, 184, 0.35)",
      }}
      className="absolute inset-0 rounded-[8px] p-3.5 grid grid-cols-3 grid-rows-3 place-items-center"
    >
      {Array.from({ length: 9 }).map((_, idx) => {
        const active = pips.includes(idx);
        const isCenterOne = value === 1 && idx === 4;
        return (
          <span
            key={idx}
            className={`rounded-full transition-opacity ${
              active ? "opacity-100" : "opacity-0"
            } ${isCenterOne ? "w-4 h-4" : "w-3 h-3"}`}
            style={{
              backgroundColor: isGolden
                ? "#fcd34d"
                : isCenterOne
                ? "#e11d48"
                : "#0f172a",
              boxShadow: active
                ? isGolden
                  ? "0 0 10px rgba(251, 191, 36, 0.65)"
                  : isCenterOne
                  ? "0 1px 4px rgba(225, 29, 72, 0.45)"
                  : "0 1px 2px rgba(15, 23, 42, 0.35)"
                : "none",
            }}
          />
        );
      })}
    </div>
  );
}

export function Dice3D({
  value,
  isGolden = false,
  tiltX = -14,
  tiltY = 18,
  isRolling = false,
  rollKey,
}: {
  value: number;
  isGolden?: boolean;
  tiltX?: number;
  tiltY?: number;
  isRolling?: boolean;
  rollKey?: string | number;
}) {
  const safeValue = value >= 1 && value <= 6 ? value : 1;
  const target = FACE_TARGET_ROTATION[safeValue];
  const half = 48; // 96px cube -> 48px translateZ

  return (
    <div
      className="relative w-24 h-24 flex items-center justify-center"
      style={{
        perspective: "900px",
        filter: "drop-shadow(0 12px 16px rgba(0, 0, 0, 0.42))",
      }}
    >
      <motion.div
        key={`cube-${safeValue}-${isGolden ? "g" : "n"}-${rollKey ?? ""}`}
        initial={
          isRolling
            ? { rotateX: 0, rotateY: 0, y: -60, scale: 0.72 }
            : { rotateX: 270, rotateY: -270, scale: 0.8 }
        }
        animate={
          isRolling
            ? {
                rotateX: [0, 540, 900, 1080 + target.x + tiltX],
                rotateY: [0, -360, -720, -1080 + target.y + tiltY],
                rotateZ: [0, 180, -90, 0],
                y: [0, -42, 10, -16, 0],
                scale: [0.85, 1.24, 0.92, 1.08, 1],
              }
            : {
                rotateX: 720 + target.x + tiltX,
                rotateY: 720 + target.y + tiltY,
                rotateZ: 0,
                y: 0,
                scale: [0.88, 1.08, 1],
              }
        }
        transition={
          isRolling
            ? {
                duration: 0.92,
                ease: [0.16, 1, 0.3, 1],
              }
            : {
                duration: 0.65,
                ease: [0.22, 1, 0.36, 1],
              }
        }
        style={{
          width: "96px",
          height: "96px",
          transformStyle: "preserve-3d",
        }}
        className="relative"
      >
        <DiceFace value={1} isGolden={isGolden} transform={`translateZ(${half}px)`} />
        <DiceFace value={6} isGolden={isGolden} transform={`rotateY(180deg) translateZ(${half}px)`} />
        <DiceFace value={3} isGolden={isGolden} transform={`rotateY(90deg) translateZ(${half}px)`} />
        <DiceFace value={4} isGolden={isGolden} transform={`rotateY(-90deg) translateZ(${half}px)`} />
        <DiceFace value={2} isGolden={isGolden} transform={`rotateX(90deg) translateZ(${half}px)`} />
        <DiceFace value={5} isGolden={isGolden} transform={`rotateX(-90deg) translateZ(${half}px)`} />
      </motion.div>
    </div>
  );
}

export function MiniDiceIcon({
  value,
  isGolden = false,
}: {
  value: number;
  isGolden?: boolean;
}) {
  const safeValue = value >= 1 && value <= 6 ? value : 1;
  const pips = PIP_POSITIONS[safeValue] || PIP_POSITIONS[1];
  return (
    <span
      className="inline-grid grid-cols-3 grid-rows-3 place-items-center w-6 h-6 rounded-md p-1 shrink-0"
      style={{
        background: isGolden ? "rgba(251, 191, 36, 0.16)" : "rgba(255, 255, 255, 0.08)",
        border: isGolden
          ? "1px solid rgba(251, 191, 36, 0.45)"
          : "1px solid rgba(255, 255, 255, 0.2)",
      }}
    >
      {Array.from({ length: 9 }).map((_, idx) => (
        <span
          key={idx}
          className={`w-1 h-1 rounded-full ${
            pips.includes(idx) ? "opacity-100" : "opacity-0"
          }`}
          style={{
            backgroundColor: isGolden ? "#fcd34d" : "#f8fafc",
          }}
        />
      ))}
    </span>
  );
}
