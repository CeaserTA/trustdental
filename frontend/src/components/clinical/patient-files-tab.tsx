import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, FileText, Image as ImageIcon, Trash2, Upload } from "lucide-react";
import { clinicalApi, type FileCategory, type PatientFile } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDate } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

const CATEGORY_LABELS: Record<FileCategory, string> = {
  xray: "X-ray",
  photo: "Clinical photo",
  document: "Document",
  consent: "Consent form",
  other: "Other",
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface PatientFilesTabProps {
  patientId: number;
  canUploadClinical: boolean;
  canUploadDocument: boolean;
  canDelete: boolean;
}

export function PatientFilesTab({
  patientId,
  canUploadClinical,
  canUploadDocument,
  canDelete,
}: PatientFilesTabProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [category, setCategory] = React.useState<FileCategory>(
    canUploadClinical ? "xray" : "document"
  );
  const [description, setDescription] = React.useState("");
  const [selectedFile, setSelectedFile] = React.useState<{
    name: string;
    type: string;
    size: number;
    previewUrl: string;
  } | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);

  const [viewingFile, setViewingFile] = React.useState<PatientFile | null>(null);
  const [deletingFile, setDeletingFile] = React.useState<PatientFile | null>(null);

  const filesQuery = useQuery({
    queryKey: ["clinical", "files", patientId],
    queryFn: () => clinicalApi.listFiles(patientId),
  });

  const uploadMutation = useMutation({
    mutationFn: () =>
      clinicalApi.uploadFile(patientId, {
        category,
        original_name: selectedFile!.name,
        mime_type: selectedFile!.type,
        size: selectedFile!.size,
        description: description || null,
        preview_url: selectedFile!.previewUrl,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clinical", "files", patientId] });
      toast({ variant: "success", title: "File uploaded", description: selectedFile?.name });
      setUploadOpen(false);
      setSelectedFile(null);
      setDescription("");
      setFileError(null);
    },
    onError: (err) => setFileError(getPlainErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => clinicalApi.deleteFile(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clinical", "files", patientId] });
      toast({ variant: "info", title: "File removed" });
      setDeletingFile(null);
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setFileError("File is larger than 10 MB. Choose a smaller file.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setSelectedFile({
        name: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
        previewUrl: file.type.startsWith("image/") ? String(reader.result ?? "") : "",
      });
    };
    reader.readAsDataURL(file);
  };

  const files = filesQuery.data?.data ?? [];
  const allowedCategories: FileCategory[] = canUploadClinical
    ? ["xray", "photo", "document", "consent", "other"]
    : ["document", "consent", "other"];

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-col gap-xs">
          <h3 className="font-title text-section-title text-text-primary">Files &amp; X-rays</h3>
          <p className="font-caption text-caption text-text-secondary">
            Private clinical files (max 10 MB · PNG, JPG, PDF).
          </p>
        </div>

        {canUploadDocument ? (
          <Button variant="primary" onClick={() => setUploadOpen(true)}>
            <Upload className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Upload file</span>
          </Button>
        ) : null}
      </div>

      {files.length === 0 ? (
        <EmptyState
          icon={<ImageIcon className="h-5 w-5" strokeWidth={1.75} />}
          title="No files uploaded"
          description="Upload X-rays, clinical photos, consent forms, or referral documents for this patient."
        />
      ) : (
        <div className="grid grid-cols-1 gap-lg sm:grid-cols-2 lg:grid-cols-3">
          {files.map((file) => {
            const isImage = file.mime_type.startsWith("image/") && Boolean(file.preview_url);
            return (
              <article
                key={file.id}
                className="flex flex-col overflow-hidden rounded border border-border bg-surface"
              >
                <div className="flex h-40 items-center justify-center border-b border-border bg-surface-subtle">
                  {isImage ? (
                    <img
                      src={file.preview_url}
                      alt={file.original_name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <FileText className="h-10 w-10 text-text-muted" strokeWidth={1.5} aria-hidden="true" />
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-sm p-lg">
                  <div className="flex items-start justify-between gap-sm">
                    <span className="truncate font-body text-body-medium text-text-primary">
                      {file.original_name}
                    </span>
                    <Badge variant={file.category === "xray" ? "primary" : "neutral"}>
                      {CATEGORY_LABELS[file.category]}
                    </Badge>
                  </div>
                  {file.description ? (
                    <p className="font-caption text-caption text-text-secondary">
                      {file.description}
                    </p>
                  ) : null}
                  <p className="mt-auto font-caption text-caption tabular-nums text-text-muted">
                    {formatFileSize(file.size)} · {formatDate(file.created_at)} ·{" "}
                    {file.uploaded_by_name}
                  </p>
                  <div className="flex items-center gap-xs border-t border-border pt-sm">
                    {isImage ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setViewingFile(file)}
                      >
                        <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>View image</span>
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => setDeletingFile(file)}
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Remove</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Upload modal */}
      <Modal open={uploadOpen} onOpenChange={setUploadOpen}>
        <ModalContent
          title="Upload patient file"
          description={
            canUploadClinical
              ? "Upload an X-ray, clinical photo, consent form, or document (max 10 MB)."
              : "Receptionists can upload consent forms and administrative documents (max 10 MB)."
          }
        >
          {fileError ? (
            <div
              role="alert"
              className="mb-md rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
            >
              {fileError}
            </div>
          ) : null}

          <div className="flex flex-col gap-md">
            <FormField label="Category" htmlFor="uf-cat" required>
              <Select value={category} onValueChange={(v) => setCategory(v as FileCategory)}>
                <SelectTrigger id="uf-cat">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {allowedCategories.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="Select file" htmlFor="uf-file" required>
              <input
                id="uf-file"
                type="file"
                accept="image/*,.pdf"
                onChange={handleFileChange}
                className="block w-full rounded border border-border bg-surface p-sm text-body-md text-text-primary"
              />
            </FormField>

            <FormField label="Description" htmlFor="uf-desc">
              <Input
                id="uf-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Periapical X-ray tooth 36"
              />
            </FormField>
          </div>

          <ModalFooter>
            <Button variant="secondary" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!selectedFile || uploadMutation.isPending}
              onClick={() => uploadMutation.mutate()}
            >
              {uploadMutation.isPending ? "Uploading..." : "Upload file"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Image Viewer Modal */}
      <Modal open={Boolean(viewingFile)} onOpenChange={(o) => !o && setViewingFile(null)}>
        <ModalContent
          title={viewingFile?.original_name ?? "Image preview"}
          description={viewingFile?.description ?? undefined}
          className="max-w-2xl"
        >
          {viewingFile?.preview_url ? (
            <img
              src={viewingFile.preview_url}
              alt={viewingFile.original_name}
              className="max-h-[65vh] w-full rounded border border-border object-contain bg-text-primary"
            />
          ) : null}
          <ModalFooter>
            <Button variant="secondary" onClick={() => setViewingFile(null)}>
              Close
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingFile)}
        onOpenChange={(o) => !o && setDeletingFile(null)}
        title={`Remove ${deletingFile?.original_name ?? "file"}?`}
        description="This file will be removed from the patient's record."
        confirmLabel="Remove file"
        destructive
        isLoading={deleteMutation.isPending}
        onConfirm={() => deletingFile && deleteMutation.mutate(deletingFile.id)}
      />
    </div>
  );
}
