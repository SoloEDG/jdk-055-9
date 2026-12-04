// 慢放回看规划领域模型：所有时刻均为现场原始节目时间（秒，25fps 帧为 0.04 秒）

export const SPEEDS = [0.25, 0.5, 0.75, 1] as const;
export type ReplaySpeed = (typeof SPEEDS)[number];
export const speedLabel = (speed: number) => `${speed}×`;

// 声音政策：with-video 声音跟随回放画面；keep-live 保留现场声
export type AudioPolicy = "with-video" | "keep-live";
export const audioPolicyLabel: Record<AudioPolicy, string> = {
  "with-video": "声音跟随画面",
  "keep-live": "保留现场声",
};

export type MusicAnchor = { time: number; label: string };
export type PhraseBoundary = { time: number; label: string };
export type VocalAction = { start: number; end: number; label: string };

// 一段变速（同一速度连续播放的源时间区间）
export type ReplayLeg = { speed: ReplaySpeed; from: number; to: number };

export type BlockReason =
  | "窗口无效"
  | "越过音乐锚点"
  | "主唱动作未完整交代"
  | "接头重唱一句"
  | "超过节目时长"
  | "补叙时间不足";

export type CoverageKind = "live-aired" | "replay-aired" | "pending-gap" | "future-live";

export type CoverageSegment = {
  kind: CoverageKind;
  // 现场原始时刻
  from: number;
  to: number;
  // 该段实际播出对应的节目时间区间（未播段为 null）
  airedFrom: number | null;
  airedTo: number | null;
  label: string;
};

export type ReplayPlan = {
  id: string;
  legs: ReplayLeg[];
  windowFrom: number;
  windowTo: number;
  audio: AudioPolicy;
  // 回放实际占用的节目时间（播出时长）
  airtime: number;
  // 计划在哪个节目时间接回直播
  rejoinAt: number;
  // 接回直播时对应的现场原始时刻
  rejoinSourceAt: number;
  anchor: MusicAnchor | null;
  joint: { sourceAt: number; label: string; phraseBoundary: boolean }[];
  blockers: BlockReason[];
  warnings: string[];
  coverage: CoverageSegment[];
  // 待补现场的原始时段 [now, rejoinSourceAt]
  pendingGap: { from: number; to: number; duration: number } | null;
  narrationBudget: number;
  feasible: boolean;
  score: number;
};

export type PlanInput = {
  now: number;
  from: number;
  to: number;
  legs: ReplayLeg[];
  audio: AudioPolicy;
};

export function legAirtime(leg: ReplayLeg) {
  return (leg.to - leg.from) / leg.speed;
}

// 已播出的回放节目时间 -> 回放窗口内的现场原始时刻
export function sourceAtAirtime(legs: ReplayLeg[], airtime: number) {
  let remaining = Math.max(0, airtime);
  for (const leg of legs) {
    const span = legAirtime(leg);
    if (remaining <= span) {
      return leg.from + remaining * leg.speed;
    }
    remaining -= span;
  }
  return legs[legs.length - 1].to;
}
