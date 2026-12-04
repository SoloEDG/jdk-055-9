import { timecode } from "../../../shared/time";
import { audioPolicyLabel, type AirLogEntry } from "../planner";

const kindName: Record<AirLogEntry["kind"], string> = {
  live: "直播",
  replay: "慢放",
  rejoin: "接回",
};

export function AirLogPanel({ airLog }: { airLog: AirLogEntry[] }) {
  return (
    <section className="air-log-panel">
      <h2>
        播出核对 <span>原始时刻 ↔ 播出时刻</span>
      </h2>
      {airLog.length === 0 ? (
        <p>尚无慢放记录。执行一次慢放回看后，这里可逐段核对每段画面的原始时刻与实际播出时刻。</p>
      ) : (
        <ol className="air-log-list">
          {airLog.map((entry, index) => (
            <li key={index} className={`air-${entry.kind}`}>
              <div className="air-head">
                <strong>{kindName[entry.kind]}</strong>
                <span>
                  {entry.audio === "live" ? "现场声" : audioPolicyLabel[entry.audio]}
                </span>
              </div>
              <div className="air-times mono">
                <span>
                  原始 {timecode(entry.sourceFrom)}–{timecode(entry.sourceTo)}
                </span>
                <span>
                  播出 {timecode(entry.airedFrom)}–{timecode(entry.airedTo)}
                </span>
              </div>
              <em>{entry.label}</em>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
