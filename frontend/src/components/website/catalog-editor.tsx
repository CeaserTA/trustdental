import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stethoscope } from "lucide-react";
import { websiteAdminApi, type WebsiteCatalogs, type WebsiteMedia } from "@/api/website-admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { CheckField, IconField, MediaField, ParagraphField, SaveBar, TextField, websiteLabel } from "./website-fields";

type CatalogName = keyof WebsiteCatalogs;
type Row = WebsiteCatalogs[CatalogName][number];

function initials(name: string) {
  return name.replace(/^Dr\.?\s+/i, "").split(/\s+/).slice(0, 2).map(word => word[0]).join("");
}

function CatalogForm({ catalog, item, media, close }: { catalog: CatalogName; item: Row; media: WebsiteMedia[]; close: () => void }) {
  const [row, setRow] = useState(item);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const mutation = useMutation({
    mutationFn: () => websiteAdminApi.saveCatalog(catalog, row.id, row),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website", "settings"] });
      toast({ title: "Website listing saved", variant: "success" });
      close();
    },
  });
  return <Card className="p-lg">
    <h3 className="mb-md font-title text-card-title">Edit {row.name}</h3>
    <form className="grid gap-md" onSubmit={event => { event.preventDefault(); if (!uploadingPhoto) mutation.mutate(); }}>
      {"public_name" in row && <>
        <TextField label="Public name" required value={row.public_name} onChange={public_name => setRow({ ...row, public_name })} />
        <ParagraphField label="Short description" value={row.public_description} onChange={public_description => setRow({ ...row, public_description })} />
        <IconField value={row.icon} onChange={icon => setRow({ ...row, icon })} />
      </>}
      {"specialty" in row && <>
        <MediaField label="Photo" options={media} selected={row.photo_media_id} upload dentistId={row.id}
          onUploading={setUploadingPhoto}
          onChange={photo_media_id => setRow(previous => ({ ...previous, photo_media_id }))} />
        <TextField label="Specialty" value={row.specialty} onChange={specialty => setRow({ ...row, specialty })} />
        <ParagraphField label="Short bio" value={row.public_bio} onChange={public_bio => setRow({ ...row, public_bio })} />
      </>}
      {"logo_media_id" in row && <MediaField label="Insurer logo" options={media} selected={row.logo_media_id}
        upload onChange={logo_media_id => setRow({ ...row, logo_media_id })} />}
      <CheckField label="Show on website" checked={row.show_on_website && row.is_active} disabled={!row.is_active}
        onChange={show_on_website => setRow({ ...row, show_on_website })} />
      {!row.is_active && <p className="text-body-md text-text-secondary">Inactive records are hidden from the public website.</p>}
      <label className={websiteLabel}>Display order
        <Input type="number" min={0} max={9999} required value={row.website_order}
          onChange={event => setRow({ ...row, website_order: Number(event.target.value) })} />
      </label>
      <SaveBar pending={mutation.isPending || uploadingPhoto} error={mutation.error?.message}>
        <Button variant="secondary" onClick={close} disabled={mutation.isPending || uploadingPhoto}>Cancel</Button>
      </SaveBar>
    </form>
  </Card>;
}

export function CatalogEditor({ catalog, rows, media }: { catalog: CatalogName; rows: Row[]; media: WebsiteMedia[] }) {
  const [editing, setEditing] = useState<number>();
  const item = rows.find(row => row.id === editing);
  return <>
    {catalog === "insurance-providers" && <div className="flex flex-wrap items-center justify-between gap-sm rounded border border-border bg-surface p-md text-body-md">
      <p>These providers come from billing. Upload insurer logos only with permission.</p>
      <Link className="text-primary underline" to="/billing?tab=insurance">Manage insurance providers</Link>
    </div>}
    <div className={`grid items-start gap-lg ${item ? "xl:grid-cols-[minmax(0,1.4fr)_minmax(330px,1fr)]" : "max-w-5xl"}`}>
      <Card className="divide-y divide-border">
        {rows.length ? [...rows].sort((a, b) => a.website_order - b.website_order).map(row => {
          const imageId = "photo_media_id" in row ? row.photo_media_id : "logo_media_id" in row ? row.logo_media_id : null;
          const image = media.find(asset => asset.id === imageId);
          return <div className="flex flex-wrap items-center gap-md p-md" key={row.id}>
            {catalog !== "services" && (image ? (
              <img src={image.url} alt={image.alt_text} className="h-10 w-12 rounded border border-border object-contain" />
            ) : catalog === "dentists" ? (
              <span aria-hidden="true" className="flex h-10 w-12 items-center justify-center rounded border border-[#C3E6C7] bg-[#EDF7EE] text-primary">
                <Stethoscope className="h-5 w-5" />
              </span>
            ) : (
              <span aria-hidden="true" className="flex h-10 w-12 items-center justify-center rounded border border-border bg-background text-label-lg">{initials(row.name)}</span>
            ))}
            <div className="min-w-0 flex-1">
              <h3 className="font-title text-card-title">{"public_name" in row ? row.public_name : row.name}</h3>
              {"specialty" in row && row.specialty && <p className="text-body-md text-text-secondary">{row.specialty}</p>}
              {"public_name" in row && row.public_name !== row.name && <p className="text-caption text-text-secondary">{row.name}</p>}
            </div>
            <span className="text-caption text-text-secondary tabular-nums">Order {row.website_order}</span>
            <Badge variant={row.is_active && row.show_on_website ? "paid" : "neutral"}>{row.is_active && row.show_on_website ? "Shown" : "Hidden"}</Badge>
            <Button size="sm" variant="secondary" aria-label={`Edit ${row.name}`} onClick={() => setEditing(row.id)}>Edit</Button>
          </div>;
        }) : <p className="p-lg text-text-secondary">There are no records in this directory.</p>}
      </Card>
      {item && <CatalogForm key={item.id} catalog={catalog} item={item} media={media} close={() => setEditing(undefined)} />}
    </div>
  </>;
}
