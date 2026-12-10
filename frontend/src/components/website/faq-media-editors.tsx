import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { websiteAdminApi, type WebsiteFaq, type WebsiteMedia } from "@/api/website-admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { CheckField, ParagraphField, SaveBar, TextField, WebsiteUpload } from "./website-fields";

function FaqForm({ faq, close }: { faq?: WebsiteFaq; close: () => void }) {
  const [values, setValues] = useState({ question: faq?.question ?? "", answer: faq?.answer ?? "", is_visible: faq?.is_visible ?? true });
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const mutation = useMutation({
    mutationFn: () => websiteAdminApi.saveFaq(values, faq?.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website", "faqs"] });
      toast({ title: "FAQ saved", variant: "success" }); close();
    },
  });
  return <Card className="p-lg">
    <h3 className="mb-md font-title text-card-title">{faq ? "Edit FAQ" : "Add FAQ"}</h3>
    <form className="grid gap-md" onSubmit={event => { event.preventDefault(); mutation.mutate(); }}>
      <TextField label="Question" required value={values.question} onChange={question => setValues({ ...values, question })} />
      <ParagraphField label="Answer" required value={values.answer} onChange={answer => setValues({ ...values, answer })} />
      <CheckField label="Show on website" checked={values.is_visible} onChange={is_visible => setValues({ ...values, is_visible })} />
      <SaveBar pending={mutation.isPending} error={mutation.error?.message}><Button variant="secondary" onClick={close}>Cancel</Button></SaveBar>
    </form>
  </Card>;
}

export function FaqEditor() {
  const query = useQuery({ queryKey: ["website", "faqs"], queryFn: websiteAdminApi.faqs });
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<number | "new">();
  const [remove, setRemove] = useState<WebsiteFaq>();
  const reorder = useMutation({
    mutationFn: websiteAdminApi.reorderFaqs,
    onSuccess: (response) => queryClient.setQueryData(["website", "faqs"], response),
  });
  const deletion = useMutation({
    mutationFn: websiteAdminApi.deleteFaq,
    onSuccess: async (_, id) => {
      if (editing === id) setEditing(undefined);
      await queryClient.invalidateQueries({ queryKey: ["website", "faqs"] });
    },
  });
  const rows = query.data?.data ?? [];
  const selected = rows.find(row => row.id === editing);
  function move(index: number, offset: number) {
    const ids = rows.map(row => row.id);
    [ids[index], ids[index + offset]] = [ids[index + offset], ids[index]];
    reorder.mutate(ids);
  }
  return <>
    <div><Button onClick={() => setEditing("new")}>Add FAQ</Button></div>
    {(reorder.error || deletion.error) && <p role="alert" className="text-alert-danger-text">{(reorder.error ?? deletion.error)?.message}</p>}
    {query.isPending && <p role="status">Loading FAQs…</p>}
    {query.isError && <p role="alert">Could not load FAQs. <Button variant="secondary" onClick={() => void query.refetch()}>Retry</Button></p>}
    <div className={`grid items-start gap-lg ${editing !== undefined ? "xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]" : "max-w-5xl"}`}>
      {!query.isPending && !query.isError && <Card className="divide-y divide-border">
        {rows.length ? rows.map((item, index) => (
          <div key={item.id} className="grid gap-sm p-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <h3 className="font-title text-card-title">{item.question}</h3>
              <Badge variant={item.is_visible ? "paid" : "neutral"}>{item.is_visible ? "Shown" : "Hidden"}</Badge>
            </div>
            <p className="whitespace-pre-line text-body-md text-text-secondary">{item.answer}</p>
            <div className="flex flex-wrap gap-xs">
              <Button size="sm" variant="secondary" aria-label={`Move up: ${item.question}`} disabled={index === 0 || reorder.isPending} onClick={() => move(index, -1)}>Move up</Button>
              <Button size="sm" variant="secondary" aria-label={`Move down: ${item.question}`} disabled={index === rows.length - 1 || reorder.isPending} onClick={() => move(index, 1)}>Move down</Button>
              <Button size="sm" variant="secondary" aria-label={`Edit FAQ: ${item.question}`} onClick={() => setEditing(item.id)}>Edit</Button>
              <Button size="sm" variant="secondary" aria-label={`Delete FAQ: ${item.question}`} onClick={() => setRemove(item)}>Delete</Button>
            </div>
          </div>
        )) : <p className="p-lg text-text-secondary">Add a question and answer to show the FAQ section.</p>}
      </Card>}
      {(selected || editing === "new") && <FaqForm key={editing} faq={selected} close={() => setEditing(undefined)} />}
    </div>
    <ConfirmDialog open={Boolean(remove)} onOpenChange={open => !open && setRemove(undefined)}
      title="Delete FAQ?" description={remove?.question ?? ""} destructive confirmLabel="Delete FAQ"
      onConfirm={() => remove && deletion.mutate(remove.id)} isLoading={deletion.isPending} />
  </>;
}

function AltTextForm({ image, close }: { image: WebsiteMedia; close: () => void }) {
  const [alt, setAlt] = useState(image.alt_text);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => websiteAdminApi.editMedia(image.id, alt),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website", "media"] });
      close();
    },
  });
  return <form className="grid gap-sm" onSubmit={event => { event.preventDefault(); mutation.mutate(); }}>
    <TextField label="Alt text" required value={alt} onChange={setAlt} />
    <SaveBar pending={mutation.isPending} error={mutation.error?.message}><Button variant="secondary" onClick={close}>Cancel</Button></SaveBar>
  </form>;
}

export function MediaEditor({ media }: { media: WebsiteMedia[] }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<number>();
  const [remove, setRemove] = useState<WebsiteMedia>();
  const deletion = useMutation({
    mutationFn: websiteAdminApi.deleteMedia,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["website", "settings"] }),
        queryClient.invalidateQueries({ queryKey: ["website", "media"] }),
      ]);
    },
  });
  return <>
    <Card className="max-w-lg p-lg">
      <h3 className="mb-sm font-title text-card-title">Upload image</h3>
      <p className="mb-md text-body-md text-text-secondary">JPEG, PNG or WebP up to 5 MB. Upload images approved for public use.</p>
      <WebsiteUpload />
    </Card>
    {deletion.error && <p role="alert" className="text-alert-danger-text">{deletion.error.message}</p>}
    <div className="grid gap-md md:grid-cols-2 xl:grid-cols-3">
      {media.map(image => <Card key={image.id} className="grid content-start gap-sm p-md">
        <img src={image.url} alt={image.alt_text} className="aspect-[4/3] w-full rounded border border-border bg-background object-contain" />
        <h3 className="break-all font-title text-card-title">{image.original_name}</h3>
        <p className="text-body-md text-text-secondary">{image.alt_text}</p>
        <p className="text-caption text-text-secondary">{image.width} × {image.height} px · {Math.ceil(image.size / 1024)} KB</p>
        {editing === image.id ? <AltTextForm image={image} close={() => setEditing(undefined)} /> : (
          <div className="flex flex-wrap gap-sm">
            <Button size="sm" variant="secondary" onClick={() => setEditing(image.id)}>Edit alt text</Button>
            <Button size="sm" variant="secondary" onClick={() => setRemove(image)}>Delete image</Button>
          </div>
        )}
      </Card>)}
    </div>
    {!media.length && <p className="text-body-md text-text-secondary">The media library is empty.</p>}
    <ConfirmDialog open={Boolean(remove)} onOpenChange={open => !open && setRemove(undefined)}
      title="Delete image?" description={`${remove?.original_name ?? "This image"} will be removed from every website section using it.`}
      destructive confirmLabel="Delete image" onConfirm={() => remove && deletion.mutate(remove.id)} isLoading={deletion.isPending} />
  </>;
}
