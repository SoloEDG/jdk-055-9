import { showDuration } from "../../../shared/time";
import type {
  AudioPolicy,
  BlockReason,
  CoverageSegment,
  PlanInput,
  ReplayLeg,
  ReplayPlan,
  ReplaySpeed,
} from "./types";
import { legAirtime } from "./types";
import {
  isPhraseBoundary,
  musicAnchors,
  nearestBoundaryLabel,
  nextAnchorAt,
  ongoingVocalAction,
  vocalActions,
} from "./showData";

const FRAME = 0.04;
// 补叙可用时长至少要覆盖待补窗口的 40%（主持人语速折算）
const NARRATION_RATIO = 0.4;

let planSequence = 0;

function roundFrame(value: number) {
  return Math.round(value / FRAME) * FRAME;
}

export function snapFrame(value: number) {
  return Math.min(showDuration, Math.max(0, roundFrame(value)));
}

function totalAirtime(legs: ReplayLeg[]) {
  return legs.reduce((sum, leg) => sum + legAirtime(leg), 0);
}

function averageSpeed(legs: ReplayLeg[]) {
  const sourceSpan = legs.reduce((sum, leg) => sum + (leg.to - leg.from), 0);
  return sourceSpan / totalAirtime(legs);
}

function buildCoverage(
  now: number,
  plan: { windowFrom: number; windowTo: number; airtime: number; rejoinAt: number },
): CoverageSegment[] {
  const { windowFrom, windowTo, airtime, rejoinAt } = plan;
  const segments: CoverageSegment[] = [];
  // 回放开始前的现场都已直播（其中 [windowFrom, windowTo] 稍后会被再播一次）
  segments.push({
    kind: "live-aired",
    from: 0,
    to: now,
    airedFrom: 0,
    airedTo: now,
    label: "直播已播",
  });
  segments.push({
    kind: "replay-aired",
    from: windowFrom,
    to: windowTo,
    airedFrom: now,
    airedTo: now + airtime,
    label: "慢放回播（二次播出）",
  });
  // 回放占用的节目时间里，现场仍在前进：这一段原始时刻没播过，留给主持人补叙
  if (airtime > FRAME) {
    segments.push({
      kind: "pending-gap",
      from: now,
      to: rejoinAt,
      airedFrom: null,
      airedTo: null,
      label: "待补现场",
    });
  }
  if (rejoinAt < showDuration) {
    segments.push({
      kind: "future-live",
      from: rejoinAt,
      to: showDuration,
      airedFrom: rejoinAt,
      airedTo: showDuration,
      label: "接回后直播",
    });
  }
  return segments;
}

// 单段等速回放的腿
export function constantLegs(from: number, to: number, speed: ReplaySpeed): ReplayLeg[] {
  return [{ speed, from, to }];
}

// 两段变速：关键动作前用 detailSpeed 看细节，其余用 carrySpeed 抢时间
export function splitLegs(
  from: number,
  to: number,
  splitAt: number,
  carrySpeed: ReplaySpeed,
  detailSpeed: ReplaySpeed,
): ReplayLeg[] {
  return [
    { speed: carrySpeed, from, to: splitAt },
    { speed: detailSpeed, from: splitAt, to },
  ];
}

export function buildPlan(input: PlanInput): ReplayPlan {
  const { now, from, to, legs, audio } = input;
  const id = `plan-${(planSequence += 1)}`;
  const blockers: BlockReason[] = [];
  const warnings: string[] = [];

  const windowFrom = Math.min(from, to);
  const windowTo = Math.max(from, to);
  const airtime = totalAirtime(legs);
  const rejoinAt = roundFrame(now + airtime);
  // 接回直播时，现场原始时刻已经走到 now + airtime（节目时钟只有一条）
  const rejoinSourceAt = rejoinAt;
  // 截止锚点（含节目结束硬边界）用于判定是否越过；补叙预算只认真实段落强拍
  const anchor = nextAnchorAt(musicAnchors, rejoinAt);
  const musicalAnchor = musicAnchors.find((item) => !item.hard && item.time >= rejoinAt) ?? null;

  // 1) 窗口有效性
  if (!(windowTo > windowFrom) || windowFrom < 0 || windowTo > now + FRAME) {
    blockers.push("窗口无效");
  }

  // 2) 接回时间不能越过下一个必须直播的音乐锚点
  if (anchor && rejoinAt > anchor.time + FRAME) {
    blockers.push("越过音乐锚点");
  }
  if (rejoinAt > showDuration + FRAME) {
    blockers.push("超过节目时长");
  }

  // 3) 正在发生的主唱动作必须完整交代：
  //    已发生部分 [action.start, now] 必须被回放窗口完整覆盖；仍在发生的部分靠在动作结束前接回直播
  const ongoing = ongoingVocalAction(vocalActions, now);
  if (ongoing) {
    const coversOccurred =
      windowFrom <= ongoing.start + FRAME && windowTo >= now - FRAME;
    const rejoinBeforeActionEnds = rejoinAt <= ongoing.end + FRAME;
    if (!coversOccurred || !rejoinBeforeActionEnds) {
      blockers.push("主唱动作未完整交代");
    }
  }

  // 4) 声音跟随画面时，入点/回切点/变速点都必须是乐句边界，否则接头重唱一句
  const joint: ReplayPlan["joint"] = [];
  if (audio === "with-video") {
    const points = [
      { sourceAt: windowFrom, label: "回放入点" },
      ...legs.slice(1).map((leg) => ({ sourceAt: leg.from, label: "变速接头" })),
      { sourceAt: windowTo, label: "接回直播点" },
    ];
    for (const point of points) {
      const phraseBoundary = isPhraseBoundary(point.sourceAt);
      joint.push({ ...point, phraseBoundary });
      if (!phraseBoundary) blockers.push("接头重唱一句");
    }
  } else {
    joint.push({ sourceAt: windowTo, label: "保留现场声·画面回切点", phraseBoundary: isPhraseBoundary(windowTo) });
  }

  // 5) 待补现场与主持人补叙预算：回放期间错过的现场原始时段 [now, rejoinAt]
  const pendingGap =
    rejoinAt - now > FRAME
      ? { from: now, to: rejoinAt, duration: roundFrame(rejoinAt - now) }
      : null;
  // 接回点正好压在音乐锚点上是允许的（硬规则只是不得越过），但锚点须立即直播、无补叙窗口
  const narrationWindow = musicalAnchor ? Math.max(0, musicalAnchor.time - rejoinAt) : 0;
  const narrationBudget = roundFrame(narrationWindow);
  const landsOnAnchor =
    musicalAnchor !== null && Math.abs(musicalAnchor.time - rejoinAt) <= FRAME;
  if (pendingGap && musicalAnchor) {
    if (landsOnAnchor) {
      warnings.push("接回点压在音乐锚点上，错过的现场只能靠字幕/画外音补叙，无独立补叙时段");
    } else if (narrationBudget < pendingGap.duration * NARRATION_RATIO) {
      blockers.push("补叙时间不足");
    }
  } else if (pendingGap && !musicalAnchor && rejoinAt <= showDuration + FRAME) {
    // 已过最后一个段落锚点：没有专门补叙窗口，提醒但不阻断（节目结束硬边界另行校验）
    warnings.push("已过最后音乐锚点，错过的现场需在收尾时以字幕/口播合并补叙");
  }

  // 警告类（不阻断）
  if (audio === "with-video" && blockers.includes("接头重唱一句")) {
    warnings.push(`可改用“保留现场声”，或把接头移到 ${nearestBoundaryLabel(windowTo)}`);
  }
  if (ongoing && rejoinAt > ongoing.end - 4 && !blockers.includes("主唱动作未完整交代")) {
    warnings.push("距主唱动作结束不足 4 秒，补叙窗口偏紧");
  }
  if (musicalAnchor && musicalAnchor.time - rejoinAt < 2 && !blockers.includes("越过音乐锚点")) {
    warnings.push(`距音乐锚点「${musicalAnchor.label}」余量不足 2 秒`);
  }

  const coverage = buildCoverage(now, { windowFrom, windowTo, airtime, rejoinAt });

  const feasible = blockers.length === 0;
  // 评分：越慢越能看细节（平均速度越低越好），警告越少越好
  const score = feasible
    ? averageSpeed(legs) * 10 + warnings.length * 2 + airtime * 0.02
    : Number.POSITIVE_INFINITY;

  return {
    id,
    legs,
    windowFrom,
    windowTo,
    audio,
    airtime: roundFrame(airtime),
    rejoinAt,
    rejoinSourceAt,
    anchor,
    joint,
    blockers,
    warnings,
    coverage,
    pendingGap,
    narrationBudget,
    feasible,
    score,
  };
}

// 生成可比较的候选方案集合：等速 × 声音政策，外加两个变速接头方案
export function generateCandidates(now: number, from: number, to: number): ReplayPlan[] {
  const speeds: ReplaySpeed[] = [0.25, 0.5, 0.75, 1];
  const policies: AudioPolicy[] = ["with-video", "keep-live"];
  const plans: ReplayPlan[] = [];
  for (const audio of policies) {
    for (const speed of speeds) {
      plans.push(buildPlan({ now, from, to, legs: constantLegs(from, to, speed), audio }));
    }
  }
  // 变速接头：前快后慢，落点放在窗口内最近的乐句边界
  const splitAt = snapFrame((from + to) / 2);
  plans.push(
    buildPlan({
      now,
      from,
      to,
      legs: splitLegs(from, to, splitAt, 0.75, 0.25),
      audio: "keep-live",
    }),
  );
  plans.push(
    buildPlan({
      now,
      from,
      to,
      legs: splitLegs(from, to, splitAt, 0.5, 0.25),
      audio: "keep-live",
    }),
  );

  const seen = new Set<string>();
  return plans
    .filter((plan) => {
      const key = `${plan.audio}|${plan.legs.map((leg) => `${leg.speed}@${leg.from}-${leg.to}`).join(",")}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => {
      if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
      return a.score - b.score;
    });
}
