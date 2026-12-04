import type { Cue } from "../../../shared/document";
import type { AirLogEntry } from "../planner";
export function downloadProgram(
  cues: Cue[],
  duration: number,
  airLog: AirLogEntry[] = [],
) {
  const blob = new Blob(
    [JSON.stringify({ version: 2, fps: 25, duration, cues, airLog }, null, 2)],
    {
      type: "application/json",
    },
  );
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = "live-program.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
