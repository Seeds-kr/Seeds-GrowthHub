import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/mvp3-api";

/** 지금 지원을 받는 모집 공고(설계 08). 모집·지원 화면이 같이 쓴다. */
export type OpenRecruitment = {
  id: number;
  title: string;
  kind: "regular" | "rolling";
  descriptionMd: string | null;
  opensAt: string | null;
  closesAt: string | null;
};

export function useOpenRecruitments() {
  return useQuery({
    queryKey: ["open-recruitments"],
    queryFn: () => api<{ items: OpenRecruitment[] }>("/recruitments/open"),
    staleTime: 60_000,
  });
}

export function closesLabel(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
