import { describe, expect, it } from "vitest";
import { EMPTY_SUBMISSION_METRICS, type Submission } from "../domain/submission";
import { parseImportedSubmissions } from "../platforms/bundle";
import { createExportFilename } from "./export";

const submission: Submission = {
  platform: "Luogu",
  submitId: 246874350,
  submitTime: new Date("2025-11-12T12:16:19.000Z"),
  submitStatus: "AC",
  submitScore: 100,
  submitContest: null,
  metrics: EMPTY_SUBMISSION_METRICS,
  problem: {
    platform: "Luogu",
    id: "T684525",
    name: "隔墙花影旧相知",
    difficulty: 1,
    tags: [],
  },
};

describe("submission export", () => {
  it("creates a filesystem-safe filename", () => {
    expect(
      createExportFilename("luogu", "851600", new Date("2026-11-18T08:00:00.000Z")),
    ).toBe("luogu-851600-2026-11-18T08-00-00-000Z.json");
  });

  it("round-trips through the import parser for every source", () => {
    // 导出与导入是同一份格式契约的两端，必须互为验证
    for (const [source, platform] of [
      ["luogu", "Luogu"],
      ["qoj", "QOJ"],
      ["nowcoder", "NowCoder"],
    ] as const) {
      const record: Submission = {
        ...submission,
        platform,
        problem: { ...submission.problem, platform },
      };
      const json = JSON.stringify({
        source,
        handle: "851600",
        exportedAt: "2026-11-18T08:00:00.000Z",
        submissions: [record],
      });

      expect(parseImportedSubmissions(JSON.parse(json))).toStrictEqual([record]);
    }
  });
});
