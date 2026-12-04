import type { AudioPolicy, CoverageSegment, ReplayLeg } from "./types";

// 一次慢放会话的运行态：现场时钟继续走，输出画面按 legs 映射回窗口内的原始时刻
export type ReplaySession = {
  planId: string;
  legs: ReplayLeg[];
  audio: AudioPolicy;
  windowFrom: number;
  windowTo: number;
  // 会话开始时的现场节目时间
  startedAt: number;
  airtime: number;
  // 接回直播的节目时间
  rejoinAt: number;
};

export type AirLogEntry = {
  kind: "live" | "replay" | "rejoin";
  // 现场原始时刻（回放段为窗口内原始时刻；直播/接回段为现场时刻）
  sourceFrom: number;
  sourceTo: number;
  // 实际播出的节目时刻
  airedFrom: number;
  airedTo: number;
  label: string;
  audio: AudioPolicy | "live";
};

export function buildReplayAirLog(
  session: ReplaySession,
  coverage: CoverageSegment[],
): AirLogEntry[] {
  const entries: AirLogEntry[] = [];
  for (const segment of coverage) {
    if (segment.kind === "live-aired") {
      entries.push({
        kind: "live",
        sourceFrom: segment.from,
        sourceTo: segment.to,
        airedFrom: segment.airedFrom ?? 0,
        airedTo: segment.airedTo ?? 0,
        label: segment.label,
        audio: "live",
      });
    } else if (segment.kind === "replay-aired") {
      entries.push({
        kind: "replay",
        sourceFrom: segment.from,
        sourceTo: segment.to,
        airedFrom: segment.airedFrom ?? session.startedAt,
        airedTo: segment.airedTo ?? session.rejoinAt,
        label: segment.label,
        audio: session.audio,
      });
    } else if (segment.kind === "future-live") {
      entries.push({
        kind: "rejoin",
        sourceFrom: segment.from,
        sourceTo: segment.to,
        airedFrom: segment.airedFrom ?? session.rejoinAt,
        airedTo: segment.airedTo ?? session.rejoinAt,
        label: segment.label,
        audio: "live",
      });
    }
  }
  return entries;
}
