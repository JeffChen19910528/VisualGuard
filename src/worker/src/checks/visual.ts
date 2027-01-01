import { diffImages } from '../diff.js';
import { caseKey, type Finding, type Job, type VisualResult } from '../types.js';

interface VisualCheck { visual?: VisualResult; finding?: Finding; note?: string }

/** What a baseline comparison adds to a case. */
export interface VisualTarget { findings: Finding[]; notAssessed: Map<string, string>; visual?: VisualResult }

/** Looks up the baseline of one case, compares the capture with it and records the result. */
export async function checkBaseline(job: Job, route: string, platform: string, viewport: string, screenshot: string, diffPath: string, out: VisualTarget): Promise<void> {
  const { visual, finding, note } = await compareToBaseline(job, caseKey(route, platform, viewport), screenshot, diffPath);
  out.visual = visual;
  if (finding) out.findings.push(finding);
  if (note) out.notAssessed.set('VG-VIS-001', note);
}

async function compareToBaseline(job: Job, key: string, screenshot: string, diffPath: string): Promise<VisualCheck> {
  const baseline = job.baselines?.[key];
  if (!baseline) return { visual: { status: 'NoBaseline' }, note: '尚未建立 Baseline' };
  const pixelThreshold = job.tolerance?.pixelThreshold ?? 0.1, maxDiffRatio = job.tolerance?.maxDiffRatio ?? 0.001;
  try {
    const result = await diffImages(baseline.path, screenshot, diffPath, pixelThreshold, baseline.rects ?? []);
    const different = result.diffRatio > maxDiffRatio;
    const visual: VisualResult = { status: different ? 'Different' : 'Match', diffPixels: result.diffPixels, diffRatio: result.diffRatio, diffPath, regions: result.regions, baselinePath: baseline.path };
    if (!different) return { visual };
    return { visual, finding: { ruleId: 'VG-VIS-001', confidence: 'High', confidenceReason: '超過設定的像素差異容忍度', source: 'Visual Diff', message: `畫面與 Baseline 差異 ${(result.diffRatio * 100).toFixed(3)}%`,
      measurements: { diffPixels: result.diffPixels, diffRatio: result.diffRatio, regions: result.regions.slice(0, 10) }, screenshot: diffPath } };
  } catch (e) { return { note: `比對失敗：${String(e).split('\n')[0]}` }; }
}
