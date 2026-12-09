import { useEffect, useState } from 'react'
import { db } from '../storage/db'
import type { Platform } from '../../domain/platform'
import type { Submission, Verdict } from '../../domain/submission'
import { putSubmissions, readSubmissions } from '../submission-store'

function useSubmissions() {
  const [subs, setSubs] = useState<Submission[]>([]);

  useEffect(() => {
    let cancelled = false; // cancelled 只防卸载不防覆盖

    readSubmissions().then((rows) => {
      if (!cancelled) {
        setSubs(rows);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  /** 外部直接改库（如整机备份恢复）之后，用它把界面状态同步回来 */
  const refresh = async () => {
    setSubs(await readSubmissions());
  };

  const importSubmissions = async (batch: Submission[]) => {
    const result = await putSubmissions(batch);
    await refresh();

    return result;
  }

  // TODO: delete
  const handleMarkVerdict = async (
    platform: Platform,
    targetID: number,
    verdict: Verdict,
  ) => {
    const updated = subs.map((submission) => {
      if (submission.platform !== platform || submission.submitId !== targetID) {
        return submission;
      }

      const updatedSubmission = {
        ...submission,
        submitStatus: verdict,
      };

      return updatedSubmission;
    });

    await db.submissions.bulkPut(updated);
    setSubs(updated);
  }

  // TODO: delete
  const markAC = (platform: Platform, targetID: number) => {
    handleMarkVerdict(platform, targetID, "AC");
  };

  return { subs, importSubmissions, refresh, markAC };
}

export default useSubmissions;
