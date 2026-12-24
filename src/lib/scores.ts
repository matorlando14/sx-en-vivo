import type { LineupWithStats } from "@/types/database";

export function getScoreColorClasses(score: number | null | undefined): {
  text: string;
  bg: string;
  border: string;
  hex: string;
} {
  if (score === null || score === undefined || Number.isNaN(score)) {
    return {
      text: "text-slate-400",
      bg: "bg-slate-800/60",
      border: "border-slate-700",
      hex: "#94A3B8",
    };
  }
  if (score >= 8.0) {
    return {
      text: "text-emerald-400",
      bg: "bg-emerald-500/15",
      border: "border-emerald-500/40",
      hex: "#10B981",
    };
  }
  if (score >= 6.5) {
    return {
      text: "text-[#F5B800]",
      bg: "bg-[#F5B800]/15",
      border: "border-[#F5B800]/40",
      hex: "#F5B800",
    };
  }
  if (score >= 5.0) {
    return {
      text: "text-amber-400",
      bg: "bg-amber-500/15",
      border: "border-amber-500/40",
      hex: "#F59E0B",
    };
  }
  return {
    text: "text-red-400",
    bg: "bg-red-500/15",
    border: "border-red-500/40",
    hex: "#EF4444",
  };
}

export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined || Number.isNaN(score)) return "—";
  return Number(score).toFixed(1);
}

export function getDiffBadge(
  sangreScore: number | null,
  communityScore: number | null
): { label: string; diffText: string; isPolemic: boolean } | null {
  if (sangreScore === null || communityScore === null) return null;
  const diff = Number((sangreScore - communityScore).toFixed(1));
  const absDiff = Math.abs(diff);
  const sign = diff > 0 ? "+" : "";
  if (absDiff <= 0.5) {
    return {
      label: "COINCIDENCIA",
      diffText: `${sign}${diff.toFixed(1)} dif`,
      isPolemic: false,
    };
  }
  if (absDiff >= 1.5) {
    return {
      label: "POLÉMICA",
      diffText: `${sign}${diff.toFixed(1)} dif`,
      isPolemic: true,
    };
  }
  return {
    label: diff > 0 ? "SANGRE +ALTO" : "CHAT +ALTO",
    diffText: `${sign}${diff.toFixed(1)} dif`,
    isPolemic: false,
  };
}

export function computeTeamAverages(lineups: LineupWithStats[]): {
  communityAvg: number | null;
  sangreAvg: number | null;
  figura: LineupWithStats | null;
  aplazo: LineupWithStats | null;
  top3Community: LineupWithStats[];
} {
  const withCommunity = lineups.filter(
    (l) => l.avg_score !== null && l.votes_count > 0
  );
  const withSangre = lineups.filter((l) => l.sangre_score !== null);

  const communityAvg =
    withCommunity.length > 0
      ? Number(
          (
            withCommunity.reduce((acc, l) => acc + Number(l.avg_score ?? 0), 0) /
            withCommunity.length
          ).toFixed(1)
        )
      : null;

  const sangreAvg =
    withSangre.length > 0
      ? Number(
          (
            withSangre.reduce((acc, l) => acc + Number(l.sangre_score ?? 0), 0) /
            withSangre.length
          ).toFixed(1)
        )
      : null;

  // Para La Figura / El Aplazo usamos promedio comunidad, o nota Sangre si aún no hay votos
  const rankedPool =
    withCommunity.length > 0
      ? [...withCommunity].sort(
          (a, b) => Number(b.avg_score ?? 0) - Number(a.avg_score ?? 0)
        )
      : [...withSangre].sort(
          (a, b) => Number(b.sangre_score ?? 0) - Number(a.sangre_score ?? 0)
        );

  const figura = rankedPool.length > 0 ? rankedPool[0] : null;
  const aplazo = rankedPool.length > 1 ? rankedPool[rankedPool.length - 1] : null;
  const top3Community = [...withCommunity]
    .sort((a, b) => Number(b.avg_score ?? 0) - Number(a.avg_score ?? 0))
    .slice(0, 3);

  return { communityAvg, sangreAvg, figura, aplazo, top3Community };
}

export function positionLabel(pos: string): string {
  switch (pos) {
    case "ARQ":
      return "Arquero";
    case "DEF":
      return "Defensor";
    case "MED":
      return "Mediocampista";
    case "DEL":
      return "Delantero";
    default:
      return pos;
  }
}
