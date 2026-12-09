import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Link2,
  Pencil,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import { usersApi, type User } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getFieldErrors, getPlainErrorMessage } from "@/lib/api-errors";
import {
  adminResetPasswordSchema,
  createUserSchema,
  editUserSchema,
  type AdminResetPasswordFormValues,
  type CreateUserFormValues,
  type EditUserFormValues,
} from "@/lib/auth-schemas";
import { formatDateTime } from "@/lib/formatters";
import { ROLE_LABELS, type Role } from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type SortState, type TableColumn } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";

const ROLE_OPTIONS: Role[] = ["admin", "dentist", "receptionist", "accountant"];

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [search, setSearch] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState<Role | "all">("all");
  const [statusFilter, setStatusFilter] = React.useState<"all" | "active" | "inactive">("all");
  const [sort, setSort] = React.useState<SortState>({ key: "name", direction: "asc" });
  const [page, setPage] = React.useState(1);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [editingUser, setEditingUser] = React.useState<User | null>(null);
  const [resettingUser, setResettingUser] = React.useState<User | null>(null);
  const [toggleUser, setToggleUser] = React.useState<User | null>(null);

  const sortParam = sort.direction === "desc" ? `-${sort.key}` : sort.key;

  const usersQuery = useQuery({
    queryKey: ["users", { search, roleFilter, statusFilter, sortParam, page }],
    queryFn: () =>
      usersApi.list({
        search: search.trim() || undefined,
        role: roleFilter,
        is_active: statusFilter,
        sort: sortParam,
        page,
        per_page: 20,
      }),
  });

  const toggleMutation = useMutation({
    mutationFn: (target: User) =>
      target.is_active ? usersApi.deactivate(target.id) : usersApi.activate(target.id),
    onSuccess: (res) => {
      const updated = res.data;
      queryClient.invalidateQueries({ queryKey: ["users"] });
      toast({
        variant: "success",
        title: updated.is_active ? "Account activated" : "Account deactivated",
        description: updated.is_active
          ? `${updated.name} can now sign in to Trust Dental.`
          : `${updated.name} has been blocked from signing in.`,
      });
      setToggleUser(null);
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Action failed",
        description: getPlainErrorMessage(err),
      });
      setToggleUser(null);
    },
  });

  const handleClearFilters = () => {
    setSearch("");
    setRoleFilter("all");
    setStatusFilter("all");
    setPage(1);
  };

  const columns: TableColumn<User>[] = [
    {
      key: "name",
      header: "Staff member",
      sortable: true,
      render: (row) => (
        <div className="flex flex-col">
          <div className="flex items-center gap-xs">
            <span className="font-body text-body-medium text-text-primary">{row.name}</span>
            {currentUser?.id === row.id ? (
              <span className="font-caption text-caption text-text-muted">(You)</span>
            ) : null}
          </div>
          <span className="font-caption text-caption text-text-secondary">{row.email}</span>
        </div>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">{row.phone}</span>
      ),
    },
    {
      key: "role",
      header: "Role",
      sortable: true,
      render: (row) => (
        <Badge variant={row.role === "admin" ? "primary" : "neutral"}>
          {ROLE_LABELS[row.role]}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge variant={row.is_active ? "paid" : "overdue"}>
          {row.is_active ? "Active" : "Inactive"}
        </Badge>
      ),
    },
    {
      key: "last_login_at",
      header: "Last sign-in",
      sortable: true,
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDateTime(row.last_login_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      className: "whitespace-nowrap",
      render: (row) => {
        const isSelf = currentUser?.id === row.id;
        return (
          <div className="inline-flex items-center justify-end gap-xs">
            <Button variant="secondary" size="sm" onClick={() => setEditingUser(row)}>
              <Pencil className="h-3.5 w-3.5 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
              <span>Edit</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setResettingUser(row)}>
              <KeyRound className="h-3.5 w-3.5 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
              <span>Reset password</span>
            </Button>
            {row.is_active ? (
              <Button
                variant="destructive"
                size="sm"
                disabled={isSelf}
                title={isSelf ? "You cannot deactivate your own account" : undefined}
                onClick={() => setToggleUser(row)}
              >
                <UserX className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Deactivate</span>
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setToggleUser(row)}>
                <UserCheck className="h-3.5 w-3.5 text-status-paid-text" strokeWidth={1.75} aria-hidden="true" />
                <span>Activate</span>
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const hasFilters = Boolean(search.trim() || roleFilter !== "all" || statusFilter !== "all");

  return (
    <div className="flex flex-col gap-lg">
      {/* Toolbar matching patients/code.html pattern */}
      <div className="flex flex-col justify-between gap-md md:flex-row md:items-center">
        <div className="flex flex-1 flex-wrap items-center gap-md">
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            label="Filter staff users"
            placeholder="Search name, email or phone"
            className="w-full sm:w-72"
          />

          <div className="w-44">
            <Select
              value={roleFilter}
              onValueChange={(val) => {
                setRoleFilter(val as Role | "all");
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by role">
                <SelectValue placeholder="All roles" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All roles</SelectItem>
                {ROLE_OPTIONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-40">
            <Select
              value={statusFilter}
              onValueChange={(val) => {
                setStatusFilter(val as "all" | "active" | "inactive");
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by status">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Button variant="primary" onClick={() => setCreateOpen(true)} className="shrink-0">
          <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>Add user</span>
        </Button>
      </div>

      {/* Error banner */}
      {usersQuery.isError ? (
        <div
          role="alert"
          className="flex items-center gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md font-body text-body-md text-alert-danger-text"
        >
          <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{getPlainErrorMessage(usersQuery.error, "Could not load staff users.")}</span>
        </div>
      ) : null}

      {/* Users table */}
      {usersQuery.isLoading ? (
        <div className="rounded border border-border bg-surface p-2xl text-center font-body text-body-md text-text-secondary">
          Loading staff accounts...
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={usersQuery.data?.data ?? []}
          rowKey={(r) => r.id}
          sort={sort}
          onSortChange={(next) => {
            setSort(next);
            setPage(1);
          }}
          dense
          pagination={
            usersQuery.data
              ? {
                  page: usersQuery.data.meta.current_page,
                  perPage: usersQuery.data.meta.per_page,
                  total: usersQuery.data.meta.total,
                  onPageChange: setPage,
                  itemLabel: "staff users",
                }
              : undefined
          }
          emptyTitle="No staff users found"
          emptyDescription={
            hasFilters
              ? "No staff accounts match your current search or filters."
              : "Add your first clinic staff account to assign roles and permissions."
          }
          emptyAction={
            hasFilters ? (
              <Button variant="secondary" onClick={handleClearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Add user</span>
              </Button>
            )
          }
        />
      )}

      {/* Modals */}
      <CreateUserModal open={createOpen} onOpenChange={setCreateOpen} />
      <EditUserModal user={editingUser} onClose={() => setEditingUser(null)} />
      <AdminResetPasswordModal user={resettingUser} onClose={() => setResettingUser(null)} />

      <ConfirmDialog
        open={Boolean(toggleUser)}
        onOpenChange={(open) => !open && setToggleUser(null)}
        title={
          toggleUser?.is_active
            ? `Deactivate ${toggleUser.name}?`
            : `Activate ${toggleUser?.name ?? "user"}?`
        }
        description={
          toggleUser?.is_active
            ? `${toggleUser.name} (${toggleUser.email}) will immediately be blocked from signing in to Trust Dental. Their historical records will remain intact.`
            : `${toggleUser?.name ?? "This staff member"} will be able to sign in again with their assigned role.`
        }
        confirmLabel={toggleUser?.is_active ? "Deactivate user" : "Activate user"}
        destructive={Boolean(toggleUser?.is_active)}
        isLoading={toggleMutation.isPending}
        onConfirm={() => {
          if (toggleUser) toggleMutation.mutate(toggleUser);
        }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Create User Modal                                                          */
/* -------------------------------------------------------------------------- */

function CreateUserModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = React.useState<{
    name: string;
    email: string;
    link: string;
    emailSent: boolean;
  } | null>(null);
  const [copied, setCopied] = React.useState(false);

  const form = useForm<CreateUserFormValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      name: "",
      email: "",
      phone: "+256 ",
      role: "receptionist",
    },
  });

  React.useEffect(() => {
    if (!open) {
      form.reset();
      setServerError(null);
      setCreatedInvite(null);
      setCopied(false);
    }
  }, [open, form]);

  const onSubmit = async (values: CreateUserFormValues) => {
    setServerError(null);
    try {
      const res = await usersApi.create(values);
      queryClient.invalidateQueries({ queryKey: ["users"] });
      toast({
        variant: "success",
        title: "Staff user created",
        description: `${res.data.name} was added as ${ROLE_LABELS[res.data.role]}.`,
      });
      if (res.invite_link) {
        setCreatedInvite({
          name: res.data.name,
          email: res.data.email,
          link: res.invite_link,
          emailSent: Boolean(res.email_sent),
        });
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      const fields = getFieldErrors(err);
      Object.entries(fields).forEach(([field, message]) => {
        if (field in values) {
          form.setError(field as keyof CreateUserFormValues, { message });
        }
      });
      setServerError(getPlainErrorMessage(err));
    }
  };

  const copyLink = async () => {
    if (!createdInvite) return;
    await navigator.clipboard.writeText(createdInvite.link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={createdInvite ? "Password setup link ready" : "Add staff user"}
        description={
          createdInvite
            ? "This one-time link is also visible on your Dashboard and expires automatically once used."
            : "Create a clinic account. A one-time password setup link will be emailed to the user and shown on your Dashboard."
        }
      >
        {createdInvite ? (
          <div className="flex flex-col gap-md">
            <div className="rounded border border-status-paid-border bg-status-paid-bg p-md font-body text-body-md text-status-paid-text">
              {createdInvite.emailSent
                ? `Invite email sent to ${createdInvite.email}.`
                : `Account created for ${createdInvite.name}. Share the one-time setup link below so they can create their password:`}
            </div>
            <div className="flex items-center gap-sm rounded border border-border bg-surface-subtle p-sm">
              <Link2 className="h-4 w-4 shrink-0 text-text-secondary" strokeWidth={1.75} />
              <input
                type="text"
                readOnly
                value={createdInvite.link}
                className="w-full bg-transparent font-caption text-caption text-text-primary focus:outline-none"
              />
              <Button type="button" variant="secondary" size="sm" onClick={copyLink}>
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Copy</span>
                  </>
                )}
              </Button>
            </div>
            <ModalFooter>
              <Button type="button" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </ModalFooter>
          </div>
        ) : (
          <>
            {serverError ? (
              <div
                role="alert"
                className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
              >
                {serverError}
              </div>
            ) : null}

            <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-md" noValidate>
              <FormField
                label="Full name"
                htmlFor="cu-name"
                required
                error={form.formState.errors.name?.message}
              >
                <Input
                  id="cu-name"
                  placeholder="e.g. Dr. Wasswa Peter"
                  error={Boolean(form.formState.errors.name)}
                  {...form.register("name")}
                />
              </FormField>

              <FormField
                label="Email address"
                htmlFor="cu-email"
                required
                error={form.formState.errors.email?.message}
              >
                <Input
                  id="cu-email"
                  type="email"
                  placeholder="name@trustdental.ug"
                  error={Boolean(form.formState.errors.email)}
                  {...form.register("email")}
                />
              </FormField>

              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                <FormField
                  label="Phone number"
                  htmlFor="cu-phone"
                  required
                  error={form.formState.errors.phone?.message}
                >
                  <Input
                    id="cu-phone"
                    placeholder="+256 772 123 456"
                    error={Boolean(form.formState.errors.phone)}
                    {...form.register("phone")}
                  />
                </FormField>

                <FormField
                  label="Role"
                  htmlFor="cu-role"
                  required
                  error={form.formState.errors.role?.message}
                >
                  <Select
                    value={form.watch("role")}
                    onValueChange={(v) => form.setValue("role", v as Role, { shouldValidate: true })}
                  >
                    <SelectTrigger id="cu-role" error={Boolean(form.formState.errors.role)}>
                      <SelectValue placeholder="Select role" />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLE_OPTIONS.map((r) => (
                        <SelectItem key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              </div>

              <p className="rounded border border-border bg-surface-subtle px-md py-sm font-caption text-caption text-text-secondary">
                No password needed here — an email with a one-time setup link will be sent to this
                user, and the link will appear on your Dashboard until used.
              </p>

              <ModalFooter>
                <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? "Creating..." : "Create & generate link"}
                </Button>
              </ModalFooter>
            </form>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Edit User Modal                                                            */
/* -------------------------------------------------------------------------- */

function EditUserModal({ user, onClose }: { user: User | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const form = useForm<EditUserFormValues>({
    resolver: zodResolver(editUserSchema),
    defaultValues: {
      name: user?.name ?? "",
      email: user?.email ?? "",
      phone: user?.phone ?? "",
      role: user?.role ?? "receptionist",
    },
  });

  React.useEffect(() => {
    if (user) {
      form.reset({
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      });
      setServerError(null);
    }
  }, [user, form]);

  const onSubmit = async (values: EditUserFormValues) => {
    if (!user) return;
    setServerError(null);
    try {
      const res = await usersApi.update(user.id, values);
      queryClient.invalidateQueries({ queryKey: ["users"] });
      toast({
        variant: "success",
        title: "Staff user updated",
        description: `${res.data.name} (${ROLE_LABELS[res.data.role]}) saved.`,
      });
      onClose();
    } catch (err) {
      const fields = getFieldErrors(err);
      Object.entries(fields).forEach(([field, message]) => {
        if (field in values) {
          form.setError(field as keyof EditUserFormValues, { message });
        }
      });
      setServerError(getPlainErrorMessage(err));
    }
  };

  return (
    <Modal open={Boolean(user)} onOpenChange={(open) => !open && onClose()}>
      <ModalContent
        title={`Edit ${user?.name ?? "staff user"}`}
        description="Update staff details or change their assigned clinic role."
      >
        {serverError ? (
          <div
            role="alert"
            className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
          >
            {serverError}
          </div>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-md" noValidate>
          <FormField
            label="Full name"
            htmlFor="eu-name"
            required
            error={form.formState.errors.name?.message}
          >
            <Input
              id="eu-name"
              error={Boolean(form.formState.errors.name)}
              {...form.register("name")}
            />
          </FormField>

          <FormField
            label="Email address"
            htmlFor="eu-email"
            required
            error={form.formState.errors.email?.message}
          >
            <Input
              id="eu-email"
              type="email"
              error={Boolean(form.formState.errors.email)}
              {...form.register("email")}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField
              label="Phone number"
              htmlFor="eu-phone"
              required
              error={form.formState.errors.phone?.message}
            >
              <Input
                id="eu-phone"
                error={Boolean(form.formState.errors.phone)}
                {...form.register("phone")}
              />
            </FormField>

            <FormField
              label="Role"
              htmlFor="eu-role"
              required
              error={form.formState.errors.role?.message}
            >
              <Select
                value={form.watch("role")}
                onValueChange={(v) => form.setValue("role", v as Role, { shouldValidate: true })}
              >
                <SelectTrigger id="eu-role" error={Boolean(form.formState.errors.role)}>
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Saving..." : "Save changes"}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Reset Password Modal                                                 */
/* -------------------------------------------------------------------------- */

function AdminResetPasswordModal({ user, onClose }: { user: User | null; onClose: () => void }) {
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const form = useForm<AdminResetPasswordFormValues>({
    resolver: zodResolver(adminResetPasswordSchema),
    defaultValues: { password: "", password_confirmation: "" },
  });

  React.useEffect(() => {
    if (!user) {
      form.reset();
      setServerError(null);
    }
  }, [user, form]);

  const onSubmit = async (values: AdminResetPasswordFormValues) => {
    if (!user) return;
    setServerError(null);
    try {
      const res = await usersApi.resetPassword(user.id, values.password);
      toast({
        variant: "success",
        title: "Password reset",
        description: res.message,
      });
      onClose();
    } catch (err) {
      setServerError(getPlainErrorMessage(err));
    }
  };

  return (
    <Modal open={Boolean(user)} onOpenChange={(open) => !open && onClose()}>
      <ModalContent
        title={`Reset password for ${user?.name ?? "user"}`}
        description="Set a temporary password and clear any active sign-in lockout."
      >
        {serverError ? (
          <div
            role="alert"
            className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
          >
            {serverError}
          </div>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-md" noValidate>
          <FormField
            label="New temporary password"
            htmlFor="arp-password"
            required
            hint="Minimum 8 characters"
            error={form.formState.errors.password?.message}
          >
            <Input
              id="arp-password"
              type="password"
              autoComplete="new-password"
              error={Boolean(form.formState.errors.password)}
              {...form.register("password")}
            />
          </FormField>

          <FormField
            label="Confirm temporary password"
            htmlFor="arp-confirm"
            required
            error={form.formState.errors.password_confirmation?.message}
          >
            <Input
              id="arp-confirm"
              type="password"
              autoComplete="new-password"
              error={Boolean(form.formState.errors.password_confirmation)}
              {...form.register("password_confirmation")}
            />
          </FormField>

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Saving..." : "Set temporary password"}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
