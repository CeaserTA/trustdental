import { useQuery } from "@tanstack/react-query";
import { Navigate, useParams } from "react-router-dom";
import { websiteAdminApi, websiteSections } from "@/api/website-admin";
import { CatalogEditor } from "@/components/website/catalog-editor";
import { FaqEditor, MediaEditor } from "@/components/website/faq-media-editors";
import { SettingsEditor } from "@/components/website/settings-editor";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";

export function WebsiteAdminPage() {
  const { section } = useParams();
  const selection = websiteSections.find(([key]) => key === section);
  const isFaq = section === "faq";
  const isMedia = section === "media";
  const catalog = section === "services" || section === "dentists" ? section : section === "insurance" ? "insurance-providers" : undefined;
  const settings = useQuery({ queryKey: ["website", "settings"], queryFn: websiteAdminApi.settings, enabled: Boolean(selection && !isFaq && !isMedia) });
  const media = useQuery({ queryKey: ["website", "media"], queryFn: websiteAdminApi.media, enabled: Boolean(selection && !isFaq) });
  if (section === "hours") return <Navigate to="/settings" replace />;
  if (!selection) return <Navigate to="/website/clinic" replace />;
  const publicUrl = import.meta.env.VITE_PUBLIC_SITE_URL || "http://localhost:3000";
  const settingsKey = selection[0] === "search" ? "search_settings" : selection[0];
  return <>
    <PageHeader title={`Website · ${selection[1]}`} actions={
      <Button asChild variant="secondary"><a href={publicUrl} target="_blank" rel="noreferrer">View website</a></Button>
    } />
    {(settings.isLoading || media.isLoading) && <p role="status">Loading website content…</p>}
    {(settings.isError || media.isError) && <p role="alert">Could not load website content. <Button variant="secondary" onClick={() => {
      if (settings.isError) void settings.refetch();
      if (media.isError) void media.refetch();
    }}>Retry</Button></p>}
    {isFaq && <FaqEditor />}
    {isMedia && media.data && <MediaEditor media={media.data.data} />}
    {catalog && settings.data && media.data && <CatalogEditor key={catalog} catalog={catalog} rows={settings.data.data.catalogs[catalog]} media={media.data.data} />}
    {settings.data && media.data && (settingsKey === "clinic" || settingsKey === "hero"
      || settingsKey === "privacy" || settingsKey === "search_settings") && (
      <SettingsEditor key={settingsKey} section={settingsKey} initial={settings.data.data} media={media.data.data} />
    )}
  </>;
}
