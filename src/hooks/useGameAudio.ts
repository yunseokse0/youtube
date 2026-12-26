import { useEffect, useRef } from "react";
import { audioManager } from "@/lib/audioManager";
import type { GameState } from "@/types/game";

export function useGameAudio(state: GameState, effectiveTimerSeconds: number) {
  const prevPhaseRef = useRef(state.phase);
  const prevPosRef = useRef<number | null>(null);
  const prevWarnSecRef = useRef<number | null>(null);
  const stepCountRef = useRef(0);

  // 마운트 시 오디오 버퍼 프리로드 + 첫 사용자 제스처 시 resume
  useEffect(() => {
    void audioManager.preloadAll();
    const unlock = () => {
      void audioManager.preloadAll();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  // 어드민 음소거 / 볼륨 동기화
  useEffect(() => {
    audioManager.setMuted(Boolean(state.sfxMuted));
    if (typeof state.sfxVolume === "number") {
      audioManager.setVolume(state.sfxVolume);
    }
  }, [state.sfxMuted, state.sfxVolume]);

  // 1. Phase 전환 사운드
  useEffect(() => {
    const prev = prevPhaseRef.current;
    const curr = state.phase;
    if (prev === curr) return;

    if (curr === "ROLLING") {
      stepCountRef.current = 0;
      audioManager.play("DICE_ROLL");
    } else if (curr === "CARD_POPUP") {
      const activeCrew = state.crew[state.currentTurnIndex] ?? state.crew[0];
      const tileIdx = state.activeTileIndex ?? activeCrew?.position ?? 0;
      const tile = state.board[tileIdx];
      audioManager.play(tile?.type === "CHANCE" ? "CHANCE_OPEN" : "CARD_POPUP");
    } else if (curr === "RESULT" && state.resultType) {
      audioManager.play(state.resultType);
    }

    prevPhaseRef.current = curr;
  }, [state.phase, state.activeTileIndex, state.board, state.crew, state.currentTurnIndex, state.resultType]);

  // 2. 말 한 칸씩 이동 시 피치 상승 틱 사운드
  useEffect(() => {
    const activeCrew = state.crew[state.currentTurnIndex] ?? state.crew[0];
    if (!activeCrew) return;

    if (
      state.phase === "MOVING" &&
      prevPosRef.current !== null &&
      prevPosRef.current !== activeCrew.position
    ) {
      stepCountRef.current += 1;
      const pitch = 1.0 + Math.min(stepCountRef.current, 12) * 0.05;
      audioManager.play("MOVE_TICK", { playbackRate: pitch });
    }

    prevPosRef.current = activeCrew.position;
  }, [state.crew, state.currentTurnIndex, state.phase]);

  // 3. 타이머 종료 5초 전 카운트다운 틱 (초당 1회)
  useEffect(() => {
    if (
      (state.phase === "ACTIVE_DOCKED" || state.phase === "CARD_POPUP") &&
      state.timerRunning &&
      effectiveTimerSeconds > 0 &&
      effectiveTimerSeconds <= 5
    ) {
      if (prevWarnSecRef.current !== effectiveTimerSeconds) {
        prevWarnSecRef.current = effectiveTimerSeconds;
        audioManager.play("TIMER_WARN");
      }
    } else {
      prevWarnSecRef.current = null;
    }
  }, [state.phase, state.timerRunning, effectiveTimerSeconds]);
}
