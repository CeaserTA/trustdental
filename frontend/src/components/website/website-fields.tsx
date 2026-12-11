import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { websiteAdminApi, websiteIcons, type WebsiteIcon, type WebsiteMedia } from "@/api/website-admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export const websiteSelect = "h-10 w-full rounded border border-border bg-surface px-md text-body-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
export const websiteLabel = "flex min-w-0 flex-col gap-xs font-label text-label-lg";

export function TextField({ label, value, onChange, type = "text", required = false, max = 200 }: {
  label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; max?: number;
}) {
  return <label className={websiteLabel}>{label}<Input type={type} maxLength={max} required={required} value={value}
    onChange={event => onChange(event.target.value)} /></label>;
}

export function ParagraphField({ label, value, onChange, required = false, max = 2_000 }: {
  label: string; value: string; onChange: (value: string) => void; required?: boolean; max?: number;
}) {
  return <label className={websiteLabel}>{label}<Textarea rows={3} maxLength={max} required={required} value={value}
    onChange={event => onChange(event.target.value)} /></label>;
}

export function CheckField({ label, checked, onChange, disabled }: {
  label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  return <label className="flex min-h-10 items-center gap-sm text-body-md"><input type="checkbox" checked={checked}
    disabled={disabled} onChange={event => onChange(event.target.checked)} />{label}</label>;
}

export function IconField({ value, onChange }: { value: WebsiteIcon; onChange: (icon: WebsiteIcon) => void }) {
  return <label className={websiteLabel}>Icon
    <select className={websiteSelect} value={value} onChange={event => onChange(event.target.value as WebsiteIcon)}>
      {websiteIcons.map(icon => <option key={icon} value={icon}>{icon[0].toUpperCase() + icon.slice(1)}</option>)}
    </select>
  </label>;
}

export function WebsiteUpload({ onUploaded, onUploading, dentistId, label = "Upload image" }: {
  onUploaded?: (id: number) => void;
  onUploading?: (uploading: boolean) => void;
  dentistId?: number;
  label?: string;
}) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [inputKey, setInputKey] = useState(0);
  const mutation = useMutation({
    mutationFn: (values: { file: File; alt: string }) => websiteAdminApi.uploadMedia(values.file, values.alt, dentistId),
    onMutate: () => { onUploading?.(true); },
    onSuccess: ({ data }) => {
      queryClient.setQueryData<{ data: WebsiteMedia[] }>(["website", "media"], previous => ({ data: [data, ...(previous?.data ?? [])] }));
      setFile(null); setAlt(""); setInputKey(value => value + 1);
      onUploaded?.(data.id);
      if (dentistId !== undefined) void queryClient.invalidateQueries({ queryKey: ["website", "settings"] });
    },
    onSettled: () => { onUploading?.(false); },
  });
  return <div className="grid gap-sm">
    <label className={websiteLabel}>Image file
      <Input key={inputKey} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => setFile(event.target.files?.[0] ?? null)} />
    </label>
    <TextField label="Alt text" value={alt} onChange={setAlt} />
    {mutation.error && <p role="alert" className="text-alert-danger-text">{mutation.error.message}</p>}
    {dentistId !== undefined && mutation.isSuccess && <p role="status" className="text-body-md">Photo saved to this dentist.</p>}
    <div><Button type="button" disabled={!file || !alt.trim() || mutation.isPending}
      onClick={() => file && mutation.mutate({ file, alt })}>{mutation.isPending ? "Uploading…" : label}</Button></div>
  </div>;
}

export function MediaField({ label, selected, options, onChange, upload = false, dentistId, onUploading }: {
  label: string; selected: number | null; options: WebsiteMedia[]; onChange: (id: number | null) => void; upload?: boolean;
  dentistId?: number; onUploading?: (uploading: boolean) => void;
}) {
  const current = options.find(item => item.id === selected);
  return <div className="flex min-w-0 flex-col gap-sm">
    {current && <img className="h-24 w-32 rounded border border-border object-contain" src={current.url} alt={current.alt_text} />}
    <label className={websiteLabel}>{label}
      <select className={websiteSelect} value={selected ?? ""} onChange={event => onChange(event.target.value ? Number(event.target.value) : null)}>
        <option value="">No image</option>
        {options.map(row => <option key={row.id} value={row.id}>{row.original_name} · {row.alt_text}</option>)}
      </select>
    </label>
    {upload ? <details className="rounded border border-border p-sm">
      <summary className="cursor-pointer text-body-md text-primary">Upload {label.toLowerCase()}</summary>
      <div className="mt-sm"><WebsiteUpload dentistId={dentistId} onUploading={onUploading} onUploaded={onChange}
        label={dentistId === undefined ? "Upload image" : "Upload and save photo"} /></div>
    </details> : <Link className="text-body-md text-primary underline" to="/website/media">Open media library</Link>}
  </div>;
}

export function SaveBar({ pending, error, children }: { pending: boolean; error?: string; children?: ReactNode }) {
  return <div className="grid gap-sm border-t border-border pt-md">
    {error && <p role="alert" className="rounded border border-alert-danger-border bg-alert-danger-bg p-sm text-alert-danger-text">{error}</p>}
    <div className="flex flex-wrap gap-sm"><Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>{children}</div>
  </div>;
}
