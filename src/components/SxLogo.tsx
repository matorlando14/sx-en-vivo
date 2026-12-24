interface SxLogoProps {
  size?: "sm" | "md" | "lg";
  showSubtitle?: boolean;
}

export function SxLogo({ size = "md", showSubtitle = false }: SxLogoProps) {
  const iconClass =
    size === "sm" ? "h-8 w-8" : size === "lg" ? "h-12 w-12" : "h-10 w-10";
  const textClass =
    size === "sm"
      ? "text-xl"
      : size === "lg"
        ? "text-3xl"
        : "text-2xl";

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${iconClass} relative flex items-center justify-center rounded-xl bg-[#040B18] border border-[#F5B800]/50 shadow-[0_0_20px_rgba(245,184,0,0.18)] shrink-0`}
      >
        <svg
          viewBox="0 0 64 64"
          className="h-full w-full p-1"
          fill="none"
          aria-hidden="true"
        >
          {/* Tres estrellas doradas SX */}
          <polygon
            points="21,15 22.3,18.4 26,18.4 23,20.5 24.1,24 21,21.8 17.9,24 19,20.5 16,18.4 19.7,18.4"
            fill="#F5B800"
            transform="scale(0.8) translate(4, -2)"
          />
          <polygon
            points="32,8 33.8,12.5 38.6,12.5 34.7,15.3 36.1,19.8 32,17 27.9,19.8 29.3,15.3 25.4,12.5 30.2,12.5"
            fill="#F5B800"
          />
          <polygon
            points="43,15 44.3,18.4 48,18.4 45,20.5 46.1,24 43,21.8 39.9,24 41,20.5 38,18.4 41.7,18.4"
            fill="#F5B800"
            transform="scale(0.8) translate(11, -2)"
          />
          {/* Monograma SX inline */}
          <text
            x="32"
            y="49"
            textAnchor="middle"
            fill="#F5B800"
            fontFamily="Georgia, serif"
            fontWeight="700"
            fontSize="27"
            letterSpacing="1"
          >
            SX
          </text>
        </svg>
      </div>
      <div className="leading-none">
        <div
          className={`${textClass} font-display font-extrabold tracking-wide uppercase text-[#F8FAFC]`}
        >
          SX <span className="text-[#F5B800]">EN VIVO</span>
        </div>
        {showSubtitle ? (
          <div className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#94A3B8] mt-0.5">
            Sangrexeneize · Boca Juniors
          </div>
        ) : null}
      </div>
    </div>
  );
}
