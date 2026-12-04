import { useEffect, useRef, useState } from "react";
import type { CameraId, Cue, LowerThird, Mixer, OnAir } from "../shared/document";
import { showDuration } from "../shared/time";
import { initialGraphic } from "../features/graphics";
import { initialMixer } from "../features/audio";
import { commitCue, cutLabel, stateAt } from "../features/switcher";
import type { AirLogEntry, ReplayPlan, ReplaySession } from "../features/review/planner";
import { buildReplayAirLog, sourceAtAirtime } from "../features/review/planner";

const first: OnAir = {
  camera: "wide",
  graphic: { ...initialGraphic, enabled: false },
  mixer: initialMixer,
};

export function useStudio() {
  const [time, setTime] = useState(0);
  const [running, setRunning] = useState(false);
  const [preview, setPreview] = useState<CameraId>("close");
  const [graphic, setGraphic] = useState(initialGraphic);
  const [cues, setCues] = useState<Cue[]>([{ time: 0, state: first, action: "节目就绪" }]);
  const [reviewTime, setReviewTime] = useState<number | null>(null);
  const [session, setSession] = useState<ReplaySession | null>(null);
  const [airLog, setAirLog] = useState<AirLogEntry[]>([]);
  const finalizedRef = useRef<string | null>(null);
  const planCoverageRef = useRef<ReplayPlan["coverage"]>([]);

  useEffect(() => {
    if (!running) return;
    let previous = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(0.2, (now - previous) / 1000);
      previous = now;
      setTime((value) => Math.min(showDuration, value + elapsed));
    }, 40);
    return () => clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (time >= showDuration) setRunning(false);
  }, [time]);

  // 慢放会话推进：现场时钟继续走，输出画面映射回窗口内原始时刻；到点自动接回直播
  useEffect(() => {
    if (!session) return;
    const elapsed = time - session.startedAt;
    if (elapsed + 0.0001 >= session.airtime) {
      if (finalizedRef.current !== session.planId) {
        finalizedRef.current = session.planId;
        setAirLog((previous) => [
          ...previous,
          ...buildReplayAirLog(session, planCoverageRef.current),
        ]);
      }
      setSession(null);
    }
  }, [time, session]);

  const program = stateAt(cues, time);
  const sessionElapsed = session ? Math.min(session.airtime, time - session.startedAt) : 0;
  const replaySourceTime = session ? sourceAtAirtime(session.legs, sessionElapsed) : null;
  const outputTime = session ? replaySourceTime! : reviewTime ?? time;
  const output = stateAt(cues, outputTime);
  const review = reviewTime !== null || session !== null;

  // 声音政策：保留现场声 -> 始终用现场混音；跟随画面 -> 用回放时刻混音并按当前腿速收声
  const activeLeg = session?.legs.find((leg) => {
    const source = replaySourceTime ?? session.windowFrom;
    return source >= leg.from && source <= leg.to;
  });
  const audioRate = session?.audio === "with-video" ? activeLeg?.speed ?? 1 : 1;
  const audioMixer: Mixer =
    session && session.audio === "keep-live" ? program.mixer : output.mixer;

  function commit(next: OnAir, action: string) {
    setCues((previous) => commitCue(previous, next, time, action));
  }

  function startReplay(plan: ReplayPlan) {
    if (session || !plan.feasible) return;
    finalizedRef.current = null;
    planCoverageRef.current = plan.coverage;
    const nextSession: ReplaySession = {
      planId: plan.id,
      legs: plan.legs.map((leg) => ({ ...leg })),
      audio: plan.audio,
      windowFrom: plan.windowFrom,
      windowTo: plan.windowTo,
      startedAt: time,
      airtime: plan.airtime,
      rejoinAt: plan.rejoinAt,
    };
    setReviewTime(null);
    setSession(nextSession);
  }

  function abortReplay() {
    if (!session) return;
    // 中止即放弃补叙安排，直接切回当前现场；已播部分仍记录，便于回看核对
    if (finalizedRef.current !== session.planId) {
      finalizedRef.current = session.planId;
      setAirLog((previous) => [
        ...previous,
        {
          kind: "replay",
          sourceFrom: session.windowFrom,
          sourceTo: replaySourceTime ?? session.windowFrom,
          airedFrom: session.startedAt,
          airedTo: time,
          label: "慢放中止·切回直播",
          audio: session.audio,
        },
      ]);
    }
    setSession(null);
  }

  return {
    time,
    running,
    preview,
    graphic,
    cues,
    program,
    output,
    outputTime,
    review,
    session,
    sessionElapsed,
    airLog,
    audioMixer,
    audioRate,
    setPreview,
    setGraphic: (value: LowerThird) => setGraphic(value),
    toggle: () => setRunning((value) => !value),
    take: () => {
      if (session) return;
      commit(
        { ...program, camera: preview, graphic: { ...graphic } },
        cutLabel(program.camera, preview),
      );
      setPreview(program.camera);
    },
    setMixer: (mixer: Mixer, label: string) => commit({ ...program, mixer }, label + "音量调整"),
    toggleGraphic: () =>
      commit(
        {
          ...program,
          graphic: program.graphic.enabled
            ? { ...program.graphic, enabled: false }
            : { ...graphic, enabled: true },
        },
        program.graphic.enabled ? "撤下字幕" : "送出字幕",
      ),
    seek: (value: number) => {
      if (session) return;
      setReviewTime(value);
    },
    live: () => {
      if (session) return;
      setReviewTime(null);
    },
    startReplay,
    abortReplay,
  };
}
