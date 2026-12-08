import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { uploadSubjects } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Upload } from "lucide-react";
import { friendlyError } from "@/lib/utils";

const PLACEHOLDER = `Data Structures, CS-221, Dr. Rao, Fall 2026
Linear Algebra, MA-104, Prof. Iyer, Fall 2026`;

/** Admin portal: bulk-add subjects to the catalogue. */
export function AdminSubjectsSection() {
  const queryClient = useQueryClient();
  const [raw, setRaw] = useState("");
  const upload = useServerFn(uploadSubjects);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      const rows = raw
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [subject, code, professor, term] = line.split(",").map((p) => (p ?? "").trim());
          if (!subject || !code || !professor) throw new Error(`Invalid line: "${line}"`);
          return { subject, code, professor, term: term ?? "" };
        });
      return upload({ data: { rows } });
    },
    onSuccess: (res) => {
      toast.success(
        `${res.inserted} subjects added${res.skipped ? `, ${res.skipped} already existed` : ""}`,
      );
      setRaw("");
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
      queryClient.invalidateQueries({ queryKey: ["classes"] });
    },
    onError: (e: Error) => toast.error(friendlyError(e, "That didn't work. Please try again.")),
  });

  return (
    <section className="surface-paper rounded-xl p-6">
      <h2 className="text-2xl">Upload subject list</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        One class per line: subject, subject code, professor, term. Duplicate codes are skipped.
      </p>
      <div className="mt-4 space-y-2">
        <Label htmlFor="bulk">Subjects</Label>
        <Textarea
          id="bulk"
          rows={6}
          value={raw}
          placeholder={PLACEHOLDER}
          onChange={(e) => setRaw(e.target.value)}
        />
      </div>
      <Button
        className="mt-4"
        disabled={!raw.trim() || uploadMutation.isPending}
        onClick={() => uploadMutation.mutate()}
      >
        <Upload className="mr-2 h-4 w-4" />
        {uploadMutation.isPending ? "Uploading…" : "Upload subjects"}
      </Button>
    </section>
  );
}
