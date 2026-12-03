// S12 /me 서버 측(01장 1.11): MeView + 프로젝트별 시안(다듬는 중·내보냄/공유함)·최근 잡. 화면 전용 조회(새 /api 없음, ASM-153).
import { q } from "@tastefit/db";
import type { Deps } from "./api";
import { me, requireUser } from "./auth";
import type { Ctx } from "./http";

export interface MeProject {
  projectId: string;
  title: string;
  purpose: string;
  updatedAt: string;
  activeJobId: string | null;
  latestJobId: string | null;
  mockups: {
    mockupId: string;
    variant: string;
    selected: boolean;
    adopted: boolean;
    jobId: string;
  }[];
}
export interface MePage {
  me: Record<string, unknown>;
  projects: MeProject[];
}

export async function mePage(c: Ctx, d: Deps): Promise<MePage> {
  const u = await requireUser(c, d);
  const view = await me(c, d);
  const projects = await d.db.withService(async (tx) => {
    const ps = await q(
      tx,
      `select p.id, p.brand->>'name' as title, p.purpose, p.updated_at,
              (select j.id from generation_jobs j where j.project_id = p.id
                 and j.status in ('queued','running') order by j.queued_at desc limit 1) as active_job,
              (select j.id from generation_jobs j where j.project_id = p.id order by j.queued_at desc limit 1) as latest_job
         from projects p where p.owner_id = $1 order by p.updated_at desc limit 10`,
      [u.id],
    );
    const ms = await q(
      tx,
      `select id, project_id, job_id, variant, selected_at, adopted_at from mockups
        where owner_id = $1 order by created_at`,
      [u.id],
    );
    return ps.rows.map((p): MeProject => ({
      projectId: String(p.id),
      title: String(p.title ?? ""),
      purpose: String(p.purpose),
      updatedAt: new Date(String(p.updated_at)).toISOString(),
      activeJobId: p.active_job ? String(p.active_job) : null,
      latestJobId: p.latest_job ? String(p.latest_job) : null,
      mockups: ms.rows
        .filter((m) => m.project_id === p.id)
        .slice(-3)
        .map((m) => ({
          mockupId: String(m.id),
          variant: String(m.variant),
          selected: m.selected_at !== null,
          adopted: m.adopted_at !== null,
          jobId: String(m.job_id),
        })),
    }));
  });
  return { me: view, projects };
}
