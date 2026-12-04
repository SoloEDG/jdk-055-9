import { useMemo, useState } from "react";
import { showDuration, timecode } from "../../../shared/time";
import {
  audioPolicyLabel,
  type AudioPolicy,
  type CoverageSegment,
  type ReplayPlan,
  musicAnchors,
  phraseBoundaries,
  speedLabel,
  vocalActions,
  generateCandidates,
  snapFrame,
} from "../planner";
import type { ReplaySession } from "../planner";

const kindStyle: Record<CoverageSegment["kind"], { color: string; text: string }> = {
  "live-aired": { color: "#5f8f72", text: "已直播" },
  "replay-aired": { color: "#afa5f0", text: "慢放播出" },
  "pending-gap": { color: "#e0b15e", text: "待补现场" },
  "future-live": { color: "#55536a", text: "接回后直播" },
};

function legsSummary(plan: ReplayPlan) {
  if (plan.legs.length === 1) return speedLabel(plan.legs[0].speed);
  return plan.legs.map((leg) => speedLabel(leg.speed)).join(" → ");
}

export function ReplayPlannerPanel({
  now,
  session,
  sessionElapsed,
  outputTime,
  onStart,
  onAbort,
}: {
  now: number;
  session: ReplaySession | null;
  sessionElapsed: number;
  outputTime: number;
  onStart: (plan: ReplayPlan) => void;
  onAbort: () => void;
}) {
  const [from, setFrom] = useState(() => snapFrame(20));
  const [to, setTo] = useState(() => snapFrame(30));
  const [audio, setAudio] = useState<AudioPolicy>("keep-live");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const safeFrom = Math.min(from, to);
  const safeTo = Math.min(Math.max(from, to), snapFrame(now));
  const candidates = useMemo(
    () => generateCandidates(now, safeFrom, Math.max(safeFrom + 0.04, safeTo)),
    [now, safeFrom, safeTo],
  );
  const feasible = candidates.filter((plan) => plan.feasible);
  const selected =
    candidates.find((plan) => plan.id === selectedId) ?? feasible[0] ?? candidates[0];

  function applyPreset(span: number) {
    const end = snapFrame(now);
    const start = snapFrame(Math.max(0, end - span));
    setFrom(start);
    setTo(end);
  }

  if (session) {
    const progress = Math.min(1, sessionElapsed / Math.max(0.04, session.airtime));
    return (
      <section className="replay-planner">
        <h2>
          慢放回看执行中 <span>{audioPolicyLabel[session.audio]}</span>
        </h2>
        <div className="session-status">
          <div className="session-times mono">
            <span>现场 {timecode(now)}</span>
            <span>回放源 {timecode(outputTime)}</span>
            <span>
              进度 {timecode(sessionElapsed)} / {timecode(session.airtime)}
            </span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <p>
            画面按 {session.legs.map((leg) => speedLabel(leg.speed)).join(" → ")} 回放窗口
            {timecode(session.windowFrom)}–{timecode(session.windowTo)}，到 {timecode(session.rejoinAt)}{" "}
            自动接回直播；期间导播切入锁定。
          </p>
          <div className="actions">
            <button className="warning" onClick={onAbort}>
              中止回放·立即切回直播
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="replay-planner">
      <h2>
        慢放回看规划 <span>现场 {timecode(now)}</span>
      </h2>

      <div className="planner-controls">
        <label>
          回放起点（原始时刻）
          <output>{timecode(safeFrom)}</output>
          <input
            aria-label="回放起点"
            type="range"
            min="0"
            max={Math.max(0.04, snapFrame(now))}
            step="0.04"
            value={safeFrom}
            onChange={(event) => setFrom(+event.target.value)}
          />
        </label>
        <label>
          回放止点（原始时刻）
          <output>{timecode(safeTo)}</output>
          <input
            aria-label="回放止点"
            type="range"
            min="0"
            max={Math.max(0.04, snapFrame(now))}
            step="0.04"
            value={safeTo}
            onChange={(event) => setTo(+event.target.value)}
          />
        </label>
        <div className="segmented preset-row">
          {[6, 8, 12].map((span) => (
            <button key={span} onClick={() => applyPreset(span)}>
              近 {span} 秒
            </button>
          ))}
        </div>
        <div className="segmented">
          {(Object.keys(audioPolicyLabel) as AudioPolicy[]).map((policy) => (
            <button
              key={policy}
              aria-pressed={audio === policy}
              onClick={() => setAudio(policy)}
            >
              {audioPolicyLabel[policy]}
            </button>
          ))}
        </div>
      </div>

      {feasible.length === 0 ? (
        <p className="warning planner-note">
          当前窗口下无可行慢放安排（见候选阻断原因），系统保留原直播，不插入回放。
        </p>
      ) : (
        <p className="success planner-note">
          共 {feasible.length} 个可行方案，按“细节优先且余量充足”排序，已默认选中第一名。
        </p>
      )}

      <div className="candidate-table" role="table" aria-label="回放方案比较">
        <div className="candidate-row candidate-head" role="row">
          <span>方案</span>
          <span>播出时长</span>
          <span>接回 / 锚点</span>
          <span>声音接头</span>
          <span>结论</span>
        </div>
        {candidates.map((plan) => {
          const jointOk = plan.joint.every((joint) => joint.phraseBoundary);
          return (
            <button
              role="row"
              key={plan.id}
              className={`candidate-row ${selected?.id === plan.id ? "selected" : ""}`}
              aria-pressed={selected?.id === plan.id}
              onClick={() => setSelectedId(plan.id)}
              disabled={!plan.feasible}
            >
              <span>
                <strong>{legsSummary(plan)}</strong>
                {plan.legs.length > 1 && <em>变速接头</em>}
              </span>
              <span className="mono">{timecode(plan.airtime)}</span>
              <span className="mono">
                {timecode(plan.rejoinAt)}
                {plan.anchor && (
                  <em className={plan.rejoinAt <= plan.anchor.time ? "" : "warning"}>
                    {plan.anchor.label} {timecode(plan.anchor.time)}
                  </em>
                )}
              </span>
              <span className={jointOk ? "success" : "warning"}>
                {plan.audio === "with-video" ? (jointOk ? "乐句边界 ✓" : "重唱风险 ✗") : "现场声不受限"}
              </span>
              <span className={plan.feasible ? "success" : "warning"}>
                {plan.feasible ? "可行" : plan.blockers.join("、")}
              </span>
            </button>
          );
        })}
      </div>

      {selected && <PlanDetail plan={selected} now={now} onStart={onStart} />}

      <div className="show-markers">
        <h3>节目时间参考</h3>
        <ul>
          {musicAnchors.map((anchor) => (
            <li key={anchor.time} className="mono">
              ♪ {timecode(anchor.time)} {anchor.label}（必须直播）
            </li>
          ))}
        </ul>
        <ul>
          {vocalActions.map((action) => (
            <li key={action.start} className="mono">
              🎤 {timecode(action.start)}–{timecode(action.end)} {action.label}
            </li>
          ))}
        </ul>
        <p>乐句边界（声音跟随画面时的合法接头）：每 4 秒一处，共 {phraseBoundaries.length} 处。</p>
      </div>
    </section>
  );
}

function PlanDetail({
  plan,
  now,
  onStart,
}: {
  plan: ReplayPlan;
  now: number;
  onStart: (plan: ReplayPlan) => void;
}) {
  return (
    <div className="plan-detail">
      <h3>
        方案核对 <span className="mono">{timecode(plan.windowFrom)}–{timecode(plan.windowTo)}</span>
      </h3>

      <div className="coverage-bar" aria-label="播出覆盖时间轴">
        {plan.coverage.map((segment, index) => {
          const left = (segment.from / showDuration) * 100;
          const width = ((segment.to - segment.from) / showDuration) * 100;
          return (
            <div
              key={index}
              className="coverage-segment"
              style={{ left: `${left}%`, width: `${width}%`, background: kindStyle[segment.kind].color }}
              title={`${kindStyle[segment.kind].text} ${timecode(segment.from)}–${timecode(segment.to)}`}
            />
          );
        })}
      </div>
      <div className="coverage-legend">
        {Object.entries(kindStyle).map(([kind, style]) => (
          <span key={kind}>
            <i style={{ background: style.color }} />
            {style.text}
          </span>
        ))}
      </div>

      <dl>
        <div>
          <dt>回放窗口（原始时刻）</dt>
          <dd>
            {timecode(plan.windowFrom)} – {timecode(plan.windowTo)}
          </dd>
        </div>
        <div>
          <dt>实际播出时段（节目时间）</dt>
          <dd>
            {timecode(now)} – {timecode(now + plan.airtime)}
          </dd>
        </div>
        <div>
          <dt>接回直播时刻</dt>
          <dd>{timecode(plan.rejoinAt)}</dd>
        </div>
        <div>
          <dt>待补现场（主持人补叙）</dt>
          <dd>
            {plan.pendingGap
              ? `${timecode(plan.pendingGap.from)} – ${timecode(plan.pendingGap.to)}（${timecode(plan.pendingGap.duration)}）`
              : "无"}
          </dd>
        </div>
        <div>
          <dt>锚点前补叙预算</dt>
          <dd className={plan.narrationBudget >= 0 ? "" : "warning"}>
            {timecode(plan.narrationBudget)}
            {plan.anchor ? `（至「${plan.anchor.label}」）` : ""}
          </dd>
        </div>
      </dl>

      <ul className="joint-list">
        {plan.joint.map((joint, index) => (
          <li key={index} className={joint.phraseBoundary ? "success" : "warning"}>
            <span className="mono">{timecode(joint.sourceAt)}</span>
            {joint.label} {joint.phraseBoundary ? "落在乐句边界" : "不在乐句边界（会重唱半句）"}
          </li>
        ))}
      </ul>

      {plan.warnings.length > 0 && (
        <ul className="warning-list">
          {plan.warnings.map((warning, index) => (
            <li key={index} className="warning">
              {warning}
            </li>
          ))}
        </ul>
      )}

      <div className="actions">
        <button className="primary" disabled={!plan.feasible} onClick={() => onStart(plan)}>
          执行慢放回看
        </button>
      </div>
    </div>
  );
}
