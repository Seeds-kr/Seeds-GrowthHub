import { OpsProjectSelect } from "@/components/ops/OpsProjectSelect";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import ReactMarkdown from "react-markdown";
import { NotionEditor } from "@/components/editor/NotionEditor";
import { useAutosave, autosaveLabel } from "@/hooks/use-autosave";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/mvp3-api";
import {
  type DocumentDetail,
  type DocumentVersionDetail,
  DOC_TYPE_LABEL,
  DOC_VISIBILITY_LABEL,
  DOC_TYPES,
  DOC_VISIBILITIES,
} from "@/lib/documents-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import {
  Loader2,
  ArrowLeft,
  Save,
  Copy,
  Archive,
  ArchiveRestore,
  Trash2,
  History,
} from "lucide-react";

/**
 * 노션처럼 바로 쓰는 문서(2026-12-19 피드백). 운영진 누구나 들어와서 쓰면 잠깐 멈출 때마다 저장된다.
 * 같은 사람이 이어서 고치는 동안은 판을 하나로 합친다(서버, 10분). 그사이 다른 사람이 고쳤으면 묻는다.
 */
function LiveDocument({ data }: { data: DocumentDetail }) {
  const qc = useQueryClient();
  const save = useAutosave(`/admin/documents/${data.id}`, data.updatedAt);
  const [title, setTitle] = useState(data.title);
  const [content, setContent] = useState(data.contentMd);
  const [docType, setDocType] = useState(data.docType);
  const [visibility, setVisibility] = useState(data.visibility);
  const [isTemplate, setIsTemplate] = useState(data.isTemplate);

  useEffect(() => {
    if (save.status.kind === "saved") qc.invalidateQueries({ queryKey: ["admin-documents"] });
  }, [save.status, qc]);

  const takeTheirs = () => {
    if (save.status.kind !== "conflict") return;
    const c = save.status.current as unknown as DocumentDetail;
    setTitle(c.title);
    setContent(c.contentMd);
    setDocType(c.docType);
    setVisibility(c.visibility);
    setIsTemplate(c.isTemplate);
    save.acceptTheirs(c.updatedAt);
  };

  return (
    <div className="mx-auto mb-10 max-w-3xl">
      <div className="mb-1 text-right text-xs text-muted-foreground" aria-live="polite" data-testid="autosave-status">
        {autosaveLabel(save.status)}
      </div>
      {save.status.kind === "conflict" ? (
        <div className="mb-4 rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm dark:bg-amber-950/30" role="alert">
          <p className="font-medium">이 문서를 그사이 다른 사람이 고쳤습니다.</p>
          <p className="mt-1 text-xs text-muted-foreground">내가 쓴 내용은 아직 저장되지 않았습니다. 어느 쪽을 남길지 골라 주세요.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="outline" onClick={takeTheirs}>그 사람이 고친 내용 불러오기</Button>
            <Button size="sm" onClick={save.overwrite}>내 내용으로 덮기</Button>
          </div>
        </div>
      ) : null}
      <input
        value={title}
        onChange={(e) => { setTitle(e.target.value); if (e.target.value.trim()) save.change({ title: e.target.value.trim() }); }}
        className="w-full bg-transparent text-3xl font-serif font-bold outline-none placeholder:text-muted-foreground/50"
        placeholder="제목 없음"
        aria-label="문서 제목"
        data-testid="doc-title"
      />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <Select value={docType} onValueChange={(v) => { setDocType(v as typeof docType); save.change({ docType: v }); }}>
          <SelectTrigger className="h-8 w-36 text-xs" aria-label="문서 종류"><SelectValue /></SelectTrigger>
          <SelectContent>
            {DOC_TYPES.map((t) => <SelectItem key={t} value={t} className="text-xs">{DOC_TYPE_LABEL[t]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={visibility} onValueChange={(v) => { setVisibility(v as typeof visibility); save.change({ visibility: v }); }}>
          <SelectTrigger className="h-8 w-32 text-xs" aria-label="공개 범위"><SelectValue /></SelectTrigger>
          <SelectContent>
            {DOC_VISIBILITIES.map((v) => <SelectItem key={v} value={v} className="text-xs">{DOC_VISIBILITY_LABEL[v]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={isTemplate} onChange={(e) => { setIsTemplate(e.target.checked); save.change({ isTemplate: e.target.checked }); }} />
          템플릿으로 쓰기
        </Label>
        <span className="text-xs text-muted-foreground">· 최종 수정 {new Date(data.updatedAt).toLocaleString("ko-KR")}</span>
      </div>
      <hr className="my-6 border-border" />
      <NotionEditor
        value={content}
        onChange={(md) => { setContent(md); save.change({ contentMd: md }); }}
        uploadTarget={{ linkedObjectType: "document", linkedObjectId: data.id }}
        testId="doc-editor"
      />
    </div>
  );
}

export default function AdminDocumentDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const qc = useQueryClient();
  const [, setLocation] = useLocation();

  const { data, isLoading, error } = useQuery<DocumentDetail, ApiError>({
    queryKey: ["admin-document", id],
    queryFn: () => api<DocumentDetail>(`/admin/documents/${id}`),
    enabled: Number.isFinite(id),
  });

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({
    title: "",
    contentMd: "",
    docType: "general" as (typeof DOC_TYPES)[number],
    visibility: "admin_only" as (typeof DOC_VISIBILITIES)[number],
    isTemplate: false,
  });

  // Hydrate draft whenever a fresh `data` arrives and we're not actively editing
  useEffect(() => {
    if (data && !editing) {
      setDraft({
        title: data.title,
        contentMd: data.contentMd,
        docType: data.docType,
        visibility: data.visibility,
        isTemplate: data.isTemplate,
      });
    }
  }, [data, editing]);

  const linkProject = useMutation({
    mutationFn: (opsProjectId: number | null) => api(`/admin/documents/${id}`, { method: "PATCH", body: { opsProjectId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-document", id] });
      qc.invalidateQueries({ queryKey: ["admin-ops-project"] });
      toast({ title: "운영 프로젝트 연결을 바꿨습니다." });
    },
    onError: (e: any) => toast({ title: "실패", description: e?.data?.error ?? e.message, variant: "destructive" }),
  });

  const save = useMutation({
    mutationFn: () =>
      api<DocumentDetail>(`/admin/documents/${id}`, {
        method: "PATCH",
        body: draft,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-document", id] });
      qc.invalidateQueries({ queryKey: ["admin-documents"] });
      toast({ title: "저장됨" });
      setEditing(false);
    },
    onError: (e: any) =>
      // IMPORTANT: do NOT close editor on error — preserves draft content
      toast({
        title: "저장 실패",
        description: e?.data?.error ?? e.message,
        variant: "destructive",
      }),
  });

  const clone = useMutation({
    mutationFn: () =>
      api<{ id: number }>(`/admin/documents/${id}/clone`, { method: "POST" }),
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ["admin-documents"] });
      toast({ title: "복제되었습니다." });
      setLocation(`/admin/documents/${d.id}`);
    },
    onError: (e: any) =>
      toast({
        title: "복제 실패",
        description: e?.data?.error ?? e.message,
        variant: "destructive",
      }),
  });

  const toggleArchive = useMutation({
    mutationFn: (archived: boolean) =>
      api<DocumentDetail>(`/admin/documents/${id}`, {
        method: "PATCH",
        body: { archived },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-document", id] });
      qc.invalidateQueries({ queryKey: ["admin-documents"] });
    },
  });

  const remove = useMutation({
    mutationFn: () => api(`/admin/documents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-documents"] });
      setLocation("/admin/documents");
    },
    onError: (e: any) =>
      toast({
        title: "삭제 실패",
        description: e?.data?.error ?? e.message,
        variant: "destructive",
      }),
  });

  const [viewVno, setViewVno] = useState<number | null>(null);
  const versionQ = useQuery<DocumentVersionDetail, ApiError>({
    queryKey: ["admin-document-version", id, viewVno],
    queryFn: () =>
      api<DocumentVersionDetail>(`/admin/documents/${id}/versions/${viewVno}`),
    enabled: Number.isFinite(id) && viewVno !== null,
  });

  if (isLoading) {
    return (
      <>
        <Loader2 className="w-6 h-6 animate-spin" />
      </>
    );
  }
  if (error || !data) {
    return (
      <>
        <div className="text-muted-foreground">문서를 찾을 수 없습니다.</div>
        <Link
          href="/admin/documents"
          className="text-primary text-sm mt-4 inline-block"
        >
          ← 목록으로
        </Link>
      </>
    );
  }

  const isArchived = data.archivedAt !== null;

  return (
    <>
      <Link
        href="/admin/documents"
        className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-4"
      >
        <ArrowLeft className="w-4 h-4" /> 문서 목록
      </Link>

      {/* 관련 운영 프로젝트(설계 09 §8). 템플릿은 프로젝트에 묶지 않는다. */}
      {!data.isTemplate ? (
        <div className="mb-3">
          <OpsProjectSelect compact value={data.opsProjectId ?? null} onChange={(v) => linkProject.mutate(v)} testId="document-detail-ops-project" />
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        {data.isTemplate ? <Badge>템플릿</Badge> : null}
        {isArchived ? (
          <Badge variant="outline" className="text-amber-700 border-amber-500">보관됨</Badge>
        ) : null}
        <span className="mr-auto text-xs text-muted-foreground">판 {data.versions.length}개</span>
        <Button variant="outline" size="sm" onClick={() => clone.mutate()}>
          <Copy className="w-4 h-4 mr-1" /> 복제
        </Button>
        <Button variant="outline" size="sm" onClick={() => toggleArchive.mutate(!isArchived)}>
          {isArchived ? (<><ArchiveRestore className="w-4 h-4 mr-1" /> 복원</>) : (<><Archive className="w-4 h-4 mr-1" /> 보관</>)}
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label="문서 삭제"
          onClick={() => {
            if (confirm("이 문서를 영구 삭제하시겠습니까? 판 기록도 함께 삭제됩니다. (보관만 하려면 '보관' 버튼을 사용하세요.)")) {
              remove.mutate();
            }
          }}
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>

      {/* 노션처럼 바로 쓰고 자동 저장(2026-12-19). key: 다른 문서로 옮기면 편집 상태를 새로 시작한다. */}
      <LiveDocument key={data.id} data={data} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <History className="w-4 h-4" /> 버전 히스토리
            <Badge variant="secondary">{data.versions.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.versions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              버전 기록이 없습니다.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.versions.map((v) => (
                <li
                  key={v.id}
                  className="py-2 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-medium">v{v.versionNo}</span>
                    <span className="text-muted-foreground ml-2 truncate">
                      {v.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-xs text-muted-foreground">
                    <span>{v.editorName ?? v.editorEmail ?? "—"}</span>
                    <span>{new Date(v.createdAt).toLocaleString("ko-KR")}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setViewVno(v.versionNo)}
                      data-testid={`btn-view-version-${v.versionNo}`}
                    >
                      보기
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={viewVno !== null} onOpenChange={(o) => !o && setViewVno(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              v{viewVno} 미리보기
              {versionQ.data ? ` · ${versionQ.data.title}` : ""}
            </DialogTitle>
          </DialogHeader>
          {versionQ.isLoading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : versionQ.data ? (
            <Tabs defaultValue="preview">
              <TabsList>
                <TabsTrigger value="preview">미리보기</TabsTrigger>
                <TabsTrigger value="source">원본</TabsTrigger>
              </TabsList>
              <TabsContent value="preview">
                <div className="prose prose-sm max-w-none dark:prose-invert">
                  {versionQ.data.contentMd.trim() ? (
                    <ReactMarkdown>{versionQ.data.contentMd}</ReactMarkdown>
                  ) : (
                    <p className="text-muted-foreground italic">비어있음</p>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="source">
                <pre className="text-xs bg-muted p-3 rounded overflow-auto whitespace-pre-wrap font-mono">
                  {versionQ.data.contentMd}
                </pre>
              </TabsContent>
            </Tabs>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewVno(null)}>
              닫기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
