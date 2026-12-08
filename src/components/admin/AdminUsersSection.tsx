import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import {
  deleteUserAccount,
  getUserDirectory,
  setUserPassword,
  setUserRole,
} from "@/lib/admin.functions";
import { supabase } from "@/integrations/supabase/client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRoles } from "@/hooks/useRoles";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KeyRound, UserX } from "lucide-react";
import { friendlyError } from "@/lib/utils";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";

/** Admin portal: the account directory (roles, password resets, account deletion). */
export function AdminUsersSection() {
  const { isSuperAdmin } = useRoles();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [passwordTarget, setPasswordTarget] = useState<{ id: string; label: string } | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [userToDelete, setUserToDelete] = useState<{
    id: string;
    label: string;
    notes: number;
  } | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const fetchDirectory = useServerFn(getUserDirectory);
  const changeRole = useServerFn(setUserRole);
  const changePassword = useServerFn(setUserPassword);
  const removeUser = useServerFn(deleteUserAccount);
  const stepUp = useStepUp();

  const { data: myUserId } = useQuery({
    queryKey: ["my-user-id"],
    queryFn: async () => (await supabase.auth.getUser()).data.user?.id ?? null,
  });

  const { data: directory, isPending: directoryPending } = useQuery({
    queryKey: ["admin-directory"],
    queryFn: () => fetchDirectory({ data: undefined as never }),
  });

  const roleMutation = useMutation({
    mutationFn: (vars: { userId: string; role: "admin" | "student"; grant: boolean }) =>
      stepUp(() => changeRole({ data: vars })),
    onSuccess: () => {
      toast.success("Roles updated");
      queryClient.invalidateQueries({ queryKey: ["admin-directory"] });
      queryClient.invalidateQueries({ queryKey: ["my-roles"] });
    },
    onError: (e: Error) => adminErrorToast(e, "That didn't work. Please try again."),
  });

  const passwordMutation = useMutation({
    mutationFn: (vars: { userId: string; password: string }) =>
      stepUp(() => changePassword({ data: vars })),
    onSuccess: () => {
      toast.success("Password updated");
      setPasswordTarget(null);
      setNewPassword("");
    },
    onError: (e: Error) => adminErrorToast(e, "That didn't work. Please try again."),
  });

  const deleteUserMutation = useMutation({
    mutationFn: (userId: string) => stepUp(() => removeUser({ data: { userId } })),
    onSuccess: () => {
      toast.success("Account and all of its data deleted");
      setUserToDelete(null);
      queryClient.invalidateQueries({ queryKey: ["admin-directory"] });
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
    },
    onError: (e: Error) => adminErrorToast(e, "That didn't work. Please try again."),
  });

  return (
    <>
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl">Student & account directory</h2>
            <p className="text-sm text-muted-foreground">
              Every registered account: email, sign-in method, activity and roles.
            </p>
          </div>
          <Input
            className="max-w-xs"
            placeholder="Search name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-muted/40 text-xs uppercase tracking-widest text-muted-foreground">
              <tr>
                <th className="p-3">Student</th>
                <th className="p-3">Email</th>
                <th className="p-3">Sign-in</th>
                <th className="p-3">Notes</th>

                <th className="p-3">Last sign-in</th>
                <th className="p-3">Roles</th>
                <th className="p-3">Password</th>
                <th className="p-3">Account</th>
              </tr>
            </thead>
            <tbody>
              {directory
                ?.filter((u) =>
                  `${u.full_name} ${u.email}`.toLowerCase().includes(search.trim().toLowerCase()),
                )
                .map((u) => (
                  <tr key={u.id} className="border-t border-border/60 align-top">
                    <td className="p-3">{u.full_name || "—"}</td>
                    <td className="p-3">
                      {u.email}
                      {!u.email_confirmed && (
                        <Badge variant="outline" className="ml-2">
                          unconfirmed
                        </Badge>
                      )}
                    </td>
                    <td className="p-3 text-muted-foreground">{u.provider}</td>
                    <td className="p-3 text-muted-foreground">{u.notes_count}</td>

                    <td className="p-3 text-muted-foreground">
                      {u.last_sign_in_at
                        ? new Date(u.last_sign_in_at).toLocaleDateString()
                        : "never"}
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1">
                        {u.roles.includes("super_admin") ? (
                          <Badge>super admin</Badge>
                        ) : isSuperAdmin ? (
                          (["admin", "student"] as const).map((role) => {
                            const has = u.roles.includes(role);
                            return (
                              <Button
                                key={role}
                                size="sm"
                                variant={has ? "default" : "outline"}
                                disabled={roleMutation.isPending}
                                onClick={() =>
                                  roleMutation.mutate({ userId: u.id, role, grant: !has })
                                }
                              >
                                {role}
                              </Button>
                            );
                          })
                        ) : (
                          u.roles
                            .filter((r) => r === "admin" || r === "student")
                            .map((r) => (
                              <Badge key={r} variant={r === "admin" ? "default" : "outline"}>
                                {r}
                              </Badge>
                            ))
                        )}
                      </div>
                    </td>
                    <td className="p-3">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          u.roles.includes("super_admin") ||
                          (u.roles.includes("admin") && !isSuperAdmin && u.id !== myUserId)
                        }
                        title={
                          u.roles.includes("admin") || u.roles.includes("super_admin")
                            ? "Only the super admin can manage admin accounts"
                            : "Set a new password"
                        }
                        onClick={() => {
                          setPasswordTarget({ id: u.id, label: u.full_name || u.email });
                          setNewPassword("");
                        }}
                      >
                        <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                        Reset
                      </Button>
                    </td>
                    <td className="p-3">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        disabled={
                          u.id === myUserId ||
                          u.roles.includes("super_admin") ||
                          (u.roles.includes("admin") && !isSuperAdmin)
                        }
                        title={
                          u.id === myUserId
                            ? "You cannot delete your own account"
                            : u.roles.includes("admin") || u.roles.includes("super_admin")
                              ? "Only the super admin can delete admin accounts"
                              : "Delete this account"
                        }
                        onClick={() => {
                          setUserToDelete({
                            id: u.id,
                            label: u.full_name ? `${u.full_name} (${u.email})` : u.email,
                            notes: u.notes_count,
                          });
                          setConfirmText("");
                        }}
                      >
                        <UserX className="mr-1.5 h-3.5 w-3.5" />
                        Delete
                      </Button>
                    </td>
                  </tr>
                ))}
              {!directoryPending && !directory?.length && (
                <tr>
                  <td className="p-3 text-muted-foreground" colSpan={8}>
                    No accounts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {directoryPending && <p className="p-3 text-muted-foreground">Loading accounts…</p>}
        </div>
      </section>

      <Dialog
        open={Boolean(passwordTarget)}
        onOpenChange={(open) => !open && setPasswordTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set a new password</DialogTitle>
            <DialogDescription>
              This immediately replaces the password for {passwordTarget?.label}. Share it with them
              securely.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            <Input
              id="new-password"
              type="text"
              value={newPassword}
              minLength={8}
              placeholder="At least 8 characters"
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <Button
            disabled={newPassword.trim().length < 8 || passwordMutation.isPending}
            onClick={() =>
              passwordTarget &&
              passwordMutation.mutate({ userId: passwordTarget.id, password: newPassword })
            }
          >
            {passwordMutation.isPending ? "Updating…" : "Update password"}
          </Button>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(userToDelete)}
        onOpenChange={(open) => !open && setUserToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this account permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>{userToDelete?.label}</strong> will be removed along with all of their data:{" "}
              {userToDelete?.notes ?? 0} note(s) and AI summaries, uploaded slides and handwriting,
              bookmarks, enrollments, feedback and roles. They will no longer be able to sign in.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="confirm-delete">
              Type <strong>DELETE</strong> to confirm
            </Label>
            <Input
              id="confirm-delete"
              value={confirmText}
              autoComplete="off"
              onChange={(e) => setConfirmText(e.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteUserMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={confirmText !== "DELETE" || deleteUserMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (userToDelete) deleteUserMutation.mutate(userToDelete.id);
              }}
            >
              {deleteUserMutation.isPending ? "Deleting…" : "Delete account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
