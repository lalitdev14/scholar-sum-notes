import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getAdminOverview } from "@/lib/admin.functions";
import { AdminTutorUsageCard } from "@/components/admin/AdminTutorUsageCard";

/** Admin portal: headline numbers and recent note activity. */
export function AdminOverviewSection() {
  const fetchOverview = useServerFn(getAdminOverview);
  const { data, isPending } = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () => fetchOverview({ data: undefined as never }),
  });

  return (
    <div>
      <p className="text-muted-foreground" data-testid="admin-scope">
        {data?.scope.universityName
          ? `Scoped to ${data.scope.universityName} — you manage only this university's classes and accounts.`
          : "Monitor every class and student note activity across the campus."}
      </p>
      <section className="mt-6 grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: "Classes", value: data?.stats.classes },
          { label: "Notes", value: data?.stats.notes },
          { label: "Students", value: data?.stats.students },
          { label: "Contributors", value: data?.stats.contributors },
          { label: "Feedback", value: data?.stats.feedback },
        ].map((s) => (
          <div key={s.label} className="surface-paper rounded-xl p-5">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">{s.label}</p>
            <p className="mt-2 text-3xl">{isPending ? "…" : (s.value ?? 0)}</p>
          </div>
        ))}
      </section>

      <AdminTutorUsageCard />

      <section className="mt-10">
        <h2 className="text-2xl">Recent note activity</h2>
        <div className="mt-4 grid gap-3">
          {data?.activity.map((a) => (
            <div key={a.id} className="rounded-lg border border-border/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{a.author}</span>
                <span className="text-muted-foreground">
                  {new Date(a.updated_at).toLocaleString()} · {a.length} chars
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{a.excerpt}</p>
            </div>
          ))}
          {!isPending && !data?.activity.length && (
            <p className="text-muted-foreground">No note activity yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}
