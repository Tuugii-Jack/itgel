export interface Job {
  name: string;
  run: () => Promise<unknown>;
}

export interface JobsReport {
  ok: boolean;
  jobs: { name: string; ok: boolean; ms: number; result?: unknown }[];
}

/**
 * Ажлуудыг дараалуулан гүйцэтгэнэ. Нэг нь унасан ч бусад нь үргэлжилнэ.
 * Алдааны дэлгэрэнгүй зөвхөн логт; хариунд аль ажил унасан нь л гарна.
 */
export async function runJobs(jobs: Job[]): Promise<JobsReport> {
  const report: JobsReport = { ok: true, jobs: [] };
  for (const job of jobs) {
    const started = Date.now();
    try {
      const result = await job.run();
      report.jobs.push({ name: job.name, ok: true, ms: Date.now() - started, result });
    } catch (error) {
      report.ok = false;
      report.jobs.push({ name: job.name, ok: false, ms: Date.now() - started });
      console.error(`[cron] ${job.name} унав:`, error);
    }
  }
  return report;
}
