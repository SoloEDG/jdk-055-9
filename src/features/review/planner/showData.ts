import { showDuration } from "../../../shared/time";
import type { MusicAnchor, PhraseBoundary, VocalAction } from "./types";

// 音乐锚点：下一次必须回到直播的强拍/段落点（错过即破坏音乐结构）
// hard=true 表示这是节目结束硬边界，而非可用于安排补叙的段落强拍
export const musicAnchors: (MusicAnchor & { hard?: boolean })[] = [
  { time: 48, label: "主歌第一拍" },
  { time: 88, label: "预副歌入口" },
  { time: 128, label: "副歌强拍" },
  { time: 168, label: "桥段入口" },
  { time: showDuration, label: "结束收束", hard: true },
];

// 乐句边界：歌词完整句的换气点。声音跟随画面时，入点与回切点都必须落在边界上，
// 否则会在接头处重唱半句。每 4 秒一处（与主唱动作起点对齐，便于在动作段内取合法接头）。
export const phraseBoundaries: PhraseBoundary[] = Array.from(
  { length: Math.floor(showDuration / 4) + 1 },
  (_, index) => ({
    time: index * 4,
    label: `乐句边界 ${index + 1}`,
  }),
);

// 主唱动作窗口：窗口内的主唱连续动作必须完整交代（已经发生的靠回放，仍在发生的靠接回直播）
export const vocalActions: VocalAction[] = [
  { start: 20, end: 52, label: "主唱俯身抬手" },
  { start: 60, end: 74, label: "主唱转身甩麦" },
  { start: 84, end: 98, label: "主唱跪地收声" },
  { start: 120, end: 134, label: "主唱跃起高音" },
  { start: 152, end: 166, label: "主唱走向台口" },
];

export function nextAnchorAt(anchors: MusicAnchor[], time: number): MusicAnchor | null {
  return anchors.find((anchor) => anchor.time >= time) ?? null;
}

export function isPhraseBoundary(time: number) {
  return phraseBoundaries.some((boundary) => Math.abs(boundary.time - time) < 0.001);
}

export function nearestBoundaryLabel(time: number) {
  const nearest = phraseBoundaries.reduce((best, current) =>
    Math.abs(current.time - time) < Math.abs(best.time - time) ? current : best,
  );
  return `${nearest.label} ${nearest.time.toFixed(2)}s`;
}

// 当前仍在发生的主唱动作：now 落在窗口内
export function ongoingVocalAction(actions: VocalAction[], now: number) {
  return actions.find((action) => now >= action.start && now <= action.end) ?? null;
}
